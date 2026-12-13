'use client';

import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  FileSpreadsheet,
  FileText,
  Info,
  Loader2,
  Search,
} from 'lucide-react';
import { CoinGeckoAttribution } from '@/components/CoinGeckoAttribution';
import { EmptyWalletState } from '@/components/EmptyWalletState';
import { useHarvest } from '@/components/HarvestProvider';
import { StepWizardHeader } from '@/components/StepWizardHeader';
import { TokenAvatar } from '@/components/TokenAvatar';
import { formatCurrencyAmount } from '@/lib/tax/lotEngine';
import { AccountingMethod } from '@/lib/tax/types';
import { getWashSaleNotice } from '@/lib/tax/washSaleNotice';

const PAGE_SIZE = 25;

function formatQuantity(qty: number): string {
  if (qty === 0) return '0';
  const abs = Math.abs(qty);
  if (abs >= 1) return qty.toLocaleString('en-US', { maximumFractionDigits: 4 });
  if (abs >= 0.001) return qty.toFixed(4);
  return qty.toPrecision(4);
}

export default function ReportsPage() {
  const { payload, selectedMethod, setSelectedMethod, currency, harvestedMints } =
    useHarvest();
  const [searchQuery, setSearchQuery] = useState('');
  const [termFilter, setTermFilter] = useState<'ALL' | 'SHORT_TERM' | 'LONG_TERM'>('ALL');
  const [hideMicroDust, setHideMicroDust] = useState(true);
  const [page, setPage] = useState(1);
  const [downloading, setDownloading] = useState<'csv' | 'pdf' | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);

  const summary = payload?.taxResult.methods[selectedMethod] ?? null;
  const washNotice = getWashSaleNotice(currency);

  const logoBySymbol = useMemo(() => {
    const map = new Map<string, string | null>();
    if (!payload) return map;
    for (const h of payload.holdings) {
      if (h.logoUrl) map.set(h.symbol.toUpperCase(), h.logoUrl);
    }
    return map;
  }, [payload]);

  const filteredDisposals = useMemo(() => {
    if (!summary) return [];
    const q = searchQuery.trim().toLowerCase();
    return summary.disposals.filter((d) => {
      if (
        hideMicroDust &&
        d.proceedsUsd < 0.1 &&
        d.costBasisUsd < 0.1 &&
        Math.abs(d.gainLossUsd) < 0.1
      ) {
        return false;
      }
      if (termFilter !== 'ALL' && d.holdingPeriod !== termFilter) return false;
      if (!q) return true;
      return (
        d.assetSymbol.toLowerCase().includes(q) ||
        d.chain.toLowerCase().includes(q) ||
        d.cgSourceEndpoint.toLowerCase().includes(q)
      );
    });
  }, [hideMicroDust, searchQuery, summary, termFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredDisposals.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const paginatedDisposals = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return filteredDisposals.slice(start, start + PAGE_SIZE);
  }, [filteredDisposals, safePage]);

  if (!payload || !summary) {
    return <EmptyWalletState title="Generate Filing-Ready 2026 Tax Reports" />;
  }

  const remainingCount = payload.harvestPositions.filter(
    (p) => !harvestedMints.includes(p.mint)
  ).length;

  const handleDownload = async (format: 'csv' | 'pdf') => {
    setDownloading(format);
    setExportError(null);
    try {
      const res = await fetch('/api/tax/export', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          format,
          method: selectedMethod,
          currency,
          result: payload.taxResult,
          walletMeta: {
            solanaAddress: payload.solanaAddress,
            evmAddress: payload.evmAddress,
            evmNetwork: payload.evmNetwork,
          },
        }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err?.error || 'Export failed');
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download =
        format === 'csv'
          ? `harvest-form-8949-2026-${selectedMethod.toLowerCase()}.csv`
          : `harvest-capital-gains-2026-${selectedMethod.toLowerCase()}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setExportError(err instanceof Error ? err.message : 'Download failed');
    } finally {
      setDownloading(null);
    }
  };

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-4 py-8 sm:px-6">
      <StepWizardHeader
        activeStep={3}
        eventsCount={payload.transactions.length}
        harvestReadyCount={remainingCount}
        harvestedCount={harvestedMints.length}
      />

      {/* Header + Export Buttons */}
      <div className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-2xs lg:flex-row lg:items-center">
        <div>
          <div className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-800">
            <CheckCircle2 className="h-3.5 w-3.5" />
            Step 3 of 3 · Filing-Ready Audit Trail
          </div>
          <h1 className="mt-2 text-2xl font-extrabold text-slate-900">
            2026 Form 8949 &amp; Capital Gains Reports
          </h1>
          <p className="mt-1 text-xs text-slate-600">
            Every realized disposal cites its exact CoinGecko OHLCV candle timestamp and source endpoint in {currency}.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <select
            aria-label="Accounting method for export"
            value={selectedMethod}
            onChange={(e) => {
              setSelectedMethod(e.target.value as AccountingMethod);
              setPage(1);
            }}
            className="rounded-xl border border-slate-200 bg-slate-50 text-xs font-bold text-slate-800"
          >
            <option value="HIFO">Method: HIFO (Lowest Tax)</option>
            <option value="LIFO">Method: LIFO</option>
            <option value="FIFO">Method: FIFO (Standard)</option>
          </select>

          <button
            type="button"
            disabled={downloading !== null}
            onClick={() => void handleDownload('csv')}
            className="inline-flex items-center gap-2 whitespace-nowrap rounded-xl bg-slate-900 px-4 py-2.5 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-60"
          >
            {downloading === 'csv' ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <FileSpreadsheet className="h-4 w-4 text-emerald-400" />
            )}
            Download Form 8949 CSV
          </button>

          <button
            type="button"
            disabled={downloading !== null}
            onClick={() => void handleDownload('pdf')}
            className="inline-flex items-center gap-2 whitespace-nowrap rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-bold text-slate-800 hover:bg-slate-50 disabled:opacity-60"
          >
            {downloading === 'pdf' ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Download className="h-4 w-4 text-sky-600" />
            )}
            Download Capital Gains PDF
          </button>
        </div>
      </div>

      {exportError && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
          {exportError}
        </div>
      )}

      {/* Report Totals Summary */}
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs">
          <div className="text-xs text-slate-500">Total Proceeds</div>
          <div className="mt-1 tabular-nums text-lg font-extrabold text-slate-900">
            {formatCurrencyAmount(summary.totalProceedsFiat, currency)}
          </div>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs">
          <div className="text-xs text-slate-500">Total Cost Basis</div>
          <div className="mt-1 tabular-nums text-lg font-extrabold text-slate-900">
            {formatCurrencyAmount(summary.totalCostBasisFiat, currency)}
          </div>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs">
          <div className="text-xs text-slate-500">Short-Term Net</div>
          <div className="mt-1 tabular-nums text-lg font-extrabold text-slate-900">
            {formatCurrencyAmount(summary.shortTermGainFiat, currency)}
          </div>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs">
          <div className="text-xs text-slate-500">Long-Term Net</div>
          <div className="mt-1 tabular-nums text-lg font-extrabold text-slate-900">
            {formatCurrencyAmount(summary.longTermGainFiat, currency)}
          </div>
        </div>
      </div>

      {/* Audit Trail Table */}
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xs">
        <div className="flex flex-col justify-between gap-3 border-b border-slate-100 p-5 sm:flex-row sm:items-center">
          <div className="flex items-center gap-2">
            <FileText className="h-4 w-4 text-slate-600" />
            <h2 className="text-sm font-bold text-slate-900">
              Line-Item Disposal Audit Trail ({filteredDisposals.length})
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700">
              <input
                type="checkbox"
                checked={hideMicroDust}
                onChange={(e) => {
                  setHideMicroDust(e.target.checked);
                  setPage(1);
                }}
                className="h-3.5 w-3.5 rounded border-slate-300 text-sky-600"
              />
              Hide micro-dust (&lt; $0.10)
            </label>

            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setPage(1);
                }}
                placeholder="Filter token or endpoint..."
                className="rounded-lg border border-slate-200 bg-slate-50 py-1.5 pl-8 pr-3 text-xs text-slate-800 focus:border-sky-500 focus:bg-white focus:outline-none"
              />
            </div>

            <select
              aria-label="Filter holding period"
              value={termFilter}
              onChange={(e) => {
                setTermFilter(
                  e.target.value as 'ALL' | 'SHORT_TERM' | 'LONG_TERM'
                );
                setPage(1);
              }}
              className="rounded-lg border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-700"
            >
              <option value="ALL">All Terms</option>
              <option value="SHORT_TERM">Short-Term</option>
              <option value="LONG_TERM">Long-Term</option>
            </select>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full table-auto text-left text-xs">
            <thead>
              <tr className="border-b border-slate-100 bg-slate-50/70 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                <th className="py-3 pl-3 pr-2">Property</th>
                <th className="whitespace-nowrap px-2 py-3">Dates</th>
                <th className="whitespace-nowrap px-2 py-3">Term</th>
                <th className="whitespace-nowrap px-2 py-3 text-right">Proceeds</th>
                <th className="whitespace-nowrap px-2 py-3 text-right">Cost Basis</th>
                <th className="whitespace-nowrap px-2 py-3 text-right">Gain / (Loss)</th>
                <th className="py-3 pl-2 pr-3">CoinGecko Source</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {paginatedDisposals.map((d) => (
                <tr key={d.id} className="hover:bg-slate-50/70">
                  <td className="py-2.5 pl-3 pr-2 font-semibold text-slate-900">
                    <div className="flex items-center gap-2 whitespace-nowrap">
                      <TokenAvatar
                        symbol={d.assetSymbol}
                        logoUrl={logoBySymbol.get(d.assetSymbol.toUpperCase()) ?? null}
                        size="sm"
                      />
                      <div>
                        <div>
                          {formatQuantity(d.quantity)} {d.assetSymbol}
                        </div>
                        <div className="text-[10px] font-medium uppercase text-slate-400">
                          {d.chain}
                        </div>
                      </div>
                    </div>
                  </td>
                  <td className="whitespace-nowrap px-2 py-2.5 tabular-nums text-[11px] text-slate-600">
                    <div>{d.acquiredAtUtc.slice(0, 10)}</div>
                    <div className="text-[10px] text-slate-400">→ {d.disposedAtUtc.slice(0, 10)}</div>
                  </td>
                  <td className="whitespace-nowrap px-2 py-2.5">
                    <span
                      title={
                        d.holdingPeriod === 'LONG_TERM'
                          ? 'Long-Term (>365 days)'
                          : 'Short-Term (≤365 days)'
                      }
                      className={`whitespace-nowrap rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                        d.holdingPeriod === 'LONG_TERM'
                          ? 'bg-emerald-50 text-emerald-800'
                          : 'bg-slate-100 text-slate-700'
                      }`}
                    >
                      {d.holdingPeriod === 'LONG_TERM' ? 'Long' : 'Short'}
                    </span>
                  </td>
                  <td className="whitespace-nowrap px-2 py-2.5 text-right tabular-nums text-[11px] text-slate-800">
                    {formatCurrencyAmount(d.proceedsFiat, currency)}
                  </td>
                  <td className="whitespace-nowrap px-2 py-2.5 text-right tabular-nums text-[11px] text-slate-800">
                    {formatCurrencyAmount(d.costBasisFiat, currency)}
                  </td>
                  <td
                    className={`whitespace-nowrap px-2 py-2.5 text-right tabular-nums text-[11px] font-bold ${
                      d.gainLossFiat < 0 ? 'text-sky-700' : 'text-emerald-700'
                    }`}
                  >
                    {formatCurrencyAmount(d.gainLossFiat, currency)}
                  </td>
                  <td
                    title={`${d.cgSourceEndpoint} @ ${d.cgCandleTimestamp}`}
                    className="max-w-[140px] py-2.5 pl-2 pr-3 font-mono text-[10px] text-slate-500"
                  >
                    <div className="truncate">{d.cgSourceEndpoint}</div>
                    <div className="truncate text-sky-700">
                      {d.cgCandleTimestamp.slice(0, 16).replace('T', ' ')}Z
                    </div>
                  </td>
                </tr>
              ))}

              {paginatedDisposals.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-slate-500">
                    No matching disposals found.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination Controls */}
        {totalPages > 1 && (
          <div className="flex items-center justify-between border-t border-slate-100 bg-slate-50/50 px-5 py-3 text-xs text-slate-600">
            <span className="tabular-nums">
              Page <strong>{safePage}</strong> of <strong>{totalPages}</strong> (
              {filteredDisposals.length} rows)
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
                Prev
              </button>
              <button
                type="button"
                disabled={safePage >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
              >
                Next
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Wash-Sale & Re-Entry Guidance Card */}
      <div className="rounded-2xl border border-slate-200 bg-slate-50 p-5 text-xs text-slate-700">
        <div className="flex items-start gap-3">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-sky-700" />
          <div className="space-y-1.5">
            <div className="font-bold text-slate-900">
              Re-Entry &amp; Wash-Sale Awareness — {washNotice.jurisdictionLabel}
            </div>
            <p className="leading-relaxed">{washNotice.ruleSummary}</p>
            <p className="font-medium text-slate-800">{washNotice.correlatedAlternativeTip}</p>
            <p className="text-[11px] text-slate-500">{washNotice.disclaimer}</p>
          </div>
        </div>
      </div>

      <CoinGeckoAttribution />
    </div>
  );
}
