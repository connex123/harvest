'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  BookOpen,
  ChevronDown,
  ChevronUp,
  Layers,
  Scissors,
  ShieldAlert,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { CoinGeckoAttribution } from '@/components/CoinGeckoAttribution';
import { EmptyWalletState } from '@/components/EmptyWalletState';
import { useHarvest } from '@/components/HarvestProvider';
import { InfoTooltip } from '@/components/InfoTooltip';
import { MethodComparisonCard } from '@/components/MethodComparisonCard';
import { StepWizardHeader } from '@/components/StepWizardHeader';
import { TaxSavingsWaterfall } from '@/components/TaxSavingsWaterfall';
import { TokenAvatar } from '@/components/TokenAvatar';
import { formatCurrencyAmount, formatTokenPrice } from '@/lib/tax/lotEngine';

export default function DashboardPage() {
  const {
    payload,
    selectedMethod,
    setSelectedMethod,
    currency,
    taxRate,
    updateTaxRate,
    harvestedMints,
  } = useHarvest();

  const [showSpamDust, setShowSpamDust] = useState(false);
  const [showAllHoldings, setShowAllHoldings] = useState(false);
  const [showBeginnerGuide, setShowBeginnerGuide] = useState(false);

  const remainingHarvestPositions = useMemo(() => {
    if (!payload) return [];
    const done = new Set(harvestedMints);
    return payload.harvestPositions.filter((p) => !done.has(p.mint));
  }, [harvestedMints, payload]);

  if (!payload) {
    return <EmptyWalletState title="No Wallet Loaded Yet" />;
  }

  const activeSummary = payload.taxResult.methods[selectedMethod];
  const fxRate = payload.fxRates[currency] ?? 1;

  const totalHarvestableLossFiat = remainingHarvestPositions.reduce(
    (sum, p) => sum + p.unrealizedPnlFiat,
    0
  );
  const totalHarvestTaxSavingsFiat = remainingHarvestPositions.reduce(
    (sum, p) => sum + p.estimatedTaxSavingsFiat,
    0
  );

  const termData = [
    {
      name: 'Short-Term (≤ 365d)',
      amount: activeSummary.shortTermGainFiat,
    },
    {
      name: 'Long-Term (> 365d)',
      amount: activeSummary.longTermGainFiat,
    },
  ];
  const bothNonNegative =
    activeSummary.shortTermGainFiat >= 0 && activeSummary.longTermGainFiat >= 0;

  const uniqueChains = Array.from(new Set(payload.holdings.map((h) => h.chain.toUpperCase())));
  const displayedHoldings = showAllHoldings
    ? payload.holdings
    : payload.holdings.slice(0, 12);

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-4 py-8 sm:px-6">
      {/* Mode / Demo Disclosure Banner */}
      {payload.warnings.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50/80 px-4 py-3 text-xs text-amber-900">
          <div className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0 text-amber-600" />
            <span>{payload.warnings[0]}</span>
          </div>
          <Link
            href="/"
            className="whitespace-nowrap font-semibold text-amber-950 underline underline-offset-2"
          >
            Scan a different wallet
          </Link>
        </div>
      )}

      {/* 3-Step Guided Wizard Bar */}
      <StepWizardHeader
        activeStep={1}
        eventsCount={payload.transactions.length}
        harvestReadyCount={remainingHarvestPositions.length}
        harvestedCount={harvestedMints.length}
      />

      {/* Plain-English Beginner Toggle */}
      <div className="rounded-2xl border border-slate-200 bg-white">
        <button
          type="button"
          onClick={() => setShowBeginnerGuide((s) => !s)}
          className="flex w-full items-center justify-between px-5 py-3 text-left text-xs font-semibold text-slate-700"
        >
          <span className="inline-flex items-center gap-2">
            <BookOpen className="h-4 w-4 text-sky-600" />
            New to crypto taxes? Read our 30-second plain-English guide
          </span>
          {showBeginnerGuide ? (
            <ChevronUp className="h-4 w-4 text-slate-500" />
          ) : (
            <ChevronDown className="h-4 w-4 text-slate-500" />
          )}
        </button>
        {showBeginnerGuide && (
          <div className="grid grid-cols-1 gap-4 border-t border-slate-100 px-5 py-4 text-xs text-slate-600 sm:grid-cols-3">
            <div>
              <strong className="text-slate-900">Why HIFO beats FIFO:</strong> Every time you sell crypto, you owe tax on (Sale Price − Cost Basis). Selling your most expensive purchase lots first (HIFO) keeps taxable gains smaller than oldest-first (FIFO).
            </div>
            <div>
              <strong className="text-slate-900">What Tax-Loss Harvesting does:</strong> Selling a token worth less than you paid locks in a realized loss before Dec 31, canceling out profits from winning trades dollar-for-dollar.
            </div>
            <div>
              <strong className="text-slate-900">What happens if losses exceed gains:</strong> Your 2026 crypto tax drops to $0, up to $3,000 can offset regular income, and any extra loss carries forward to future tax years.
            </div>
          </div>
        )}
      </div>

      {/* Signature 2026 Tax-Bill Savings Waterfall */}
      <TaxSavingsWaterfall
        taxResult={payload.taxResult}
        selectedMethod={selectedMethod}
        remainingHarvestPositions={remainingHarvestPositions}
        harvestedCount={harvestedMints.length}
      />

      {/* Top KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>2026 Taxable Net ({selectedMethod})</span>
            {activeSummary.netGainLossFiat >= 0 ? (
              <TrendingUp className="h-4 w-4 text-emerald-600" />
            ) : (
              <TrendingDown className="h-4 w-4 text-sky-600" />
            )}
          </div>
          <div
            className={`mt-2 tabular-nums text-2xl font-extrabold ${
              activeSummary.netGainLossFiat < 0 ? 'text-sky-700' : 'text-slate-900'
            }`}
          >
            {formatCurrencyAmount(activeSummary.netGainLossFiat, currency)}
          </div>
          <div className="mt-1 tabular-nums text-xs text-slate-500">
            Est. Tax ({Math.round(taxRate * 100)}%):{' '}
            <strong className="text-slate-800">
              {formatCurrencyAmount(activeSummary.estimatedTaxFiat, currency)}
            </strong>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Method Savings vs FIFO</span>
            <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700">
              {payload.taxResult.optimalMethod}
            </span>
          </div>
          <div className="mt-2 tabular-nums text-2xl font-extrabold text-emerald-600">
            {formatCurrencyAmount(payload.taxResult.estimatedTaxSavingsFiat, currency)}
          </div>
          <div className="mt-1 tabular-nums text-xs text-slate-500">
            Gain reduction: {formatCurrencyAmount(payload.taxResult.gainReductionVsFifoFiat, currency)}
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Harvestable Losses Ready</span>
            <Scissors className="h-4 w-4 text-sky-600" />
          </div>
          <div className="mt-2 tabular-nums text-2xl font-extrabold text-sky-700">
            {formatCurrencyAmount(totalHarvestableLossFiat, currency)}
          </div>
          <div className="mt-1 tabular-nums text-xs text-slate-500">
            Max tax shield:{' '}
            <strong className="text-emerald-700">
              {formatCurrencyAmount(totalHarvestTaxSavingsFiat, currency)}
            </strong>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Multi-Chain Coverage</span>
            <Layers className="h-4 w-4 text-slate-600" />
          </div>
          <div className="mt-2 text-2xl font-extrabold text-slate-900">
            {uniqueChains.join(' + ') || 'SOLANA'}
          </div>
          <div className="mt-1 tabular-nums text-xs text-slate-500">
            {payload.holdings.length} holdings · {activeSummary.disposalsCount} realized disposals
          </div>
        </div>
      </div>

      {/* FIFO vs LIFO vs HIFO Comparison */}
      <MethodComparisonCard
        taxResult={payload.taxResult}
        selectedMethod={selectedMethod}
        onSelectMethod={setSelectedMethod}
        taxRate={taxRate}
        onChangeTaxRate={updateTaxRate}
      />

      {/* Short-Term vs Long-Term Breakdown + Long-Tail Portfolio Holdings */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-2xs lg:col-span-5">
          <div className="flex items-center gap-1.5">
            <h3 className="text-sm font-bold text-slate-900">
              Short-Term vs. Long-Term Gains ({selectedMethod})
            </h3>
            <InfoTooltip
              label="Holding Period Split"
              text="Positions held more than 365 days qualify for Long-Term capital gains rates; 365 days or less are Short-Term."
            />
          </div>
          <p className="mt-1 text-xs text-slate-500">
            Assets held &gt; 365 days qualify as Long-Term; ≤ 365 days are Short-Term.
          </p>

          <div className="mt-4 h-48 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={termData} margin={{ top: 10, right: 12, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                <XAxis
                  dataKey="name"
                  tick={{ fontSize: 11, fill: '#475569' }}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis
                  domain={bothNonNegative ? [0, 'auto'] : ['auto', 'auto']}
                  tick={{ fontSize: 11, fill: '#64748B' }}
                  axisLine={false}
                  tickLine={false}
                  width={62}
                />
                <ReferenceLine y={0} stroke="#CBD5E1" />
                <Tooltip
                  formatter={(val) => formatCurrencyAmount(Number(val ?? 0), currency)}
                />
                <Bar dataKey="amount" radius={[6, 6, 0, 0]} maxBarSize={56}>
                  {termData.map((entry) => (
                    <Cell
                      key={entry.name}
                      fill={entry.amount >= 0 ? '#10B981' : '#0284C7'}
                    />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>

          <div className="mt-3 grid grid-cols-2 gap-3 border-t border-slate-100 pt-3 text-xs">
            <div>
              <span className="text-slate-500">Total Proceeds</span>
              <div className="tabular-nums font-bold text-slate-900">
                {formatCurrencyAmount(activeSummary.totalProceedsFiat, currency)}
              </div>
            </div>
            <div>
              <span className="text-slate-500">Total Cost Basis</span>
              <div className="tabular-nums font-bold text-slate-900">
                {formatCurrencyAmount(activeSummary.totalCostBasisFiat, currency)}
              </div>
            </div>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-2xs lg:col-span-7">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                Synced Holdings Across Long-Tail Tokens &amp; RWAs
              </h3>
              <p className="mt-0.5 text-xs text-slate-500">
                Showing {displayedHoldings.length} of {payload.holdings.length} holdings · All prices in {currency}
              </p>
            </div>
            <Link
              href="/reports"
              className="shrink-0 whitespace-nowrap text-xs font-semibold text-sky-700 hover:text-sky-900"
            >
              View Audit Trail →
            </Link>
          </div>

          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-100 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  <th className="pb-2">Asset</th>
                  <th className="pb-2">Chain</th>
                  <th className="pb-2 text-right">Balance</th>
                  <th className="pb-2 text-right">Spot ({currency})</th>
                  <th className="pb-2 text-right">Value ({currency})</th>
                  <th className="pb-2 text-right">Unrealized PnL</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {displayedHoldings.map((h) => {
                  const valFiat = (h.valueUsd ?? 0) * fxRate;
                  const pnlFiat =
                    h.unrealizedPnlUsd !== null ? h.unrealizedPnlUsd * fxRate : null;
                  return (
                    <tr key={`${h.chain}:${h.mint}`} className="hover:bg-slate-50/80">
                      <td className="py-2.5 font-semibold text-slate-900">
                        <div className="flex items-center gap-2.5">
                          <TokenAvatar symbol={h.symbol} logoUrl={h.logoUrl} size="sm" />
                          <span>{h.symbol}</span>
                          {h.isLongTailOrRwa && (
                            <span className="whitespace-nowrap rounded-full bg-sky-50 px-2 py-0.5 text-[10px] font-semibold text-sky-700">
                              Tokenized Stock
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-2.5 uppercase text-slate-500">{h.chain}</td>
                      <td className="py-2.5 text-right tabular-nums text-slate-700">
                        {h.balance.toLocaleString('en-US', { maximumFractionDigits: 4 })}
                      </td>
                      <td className="py-2.5 text-right tabular-nums whitespace-nowrap text-slate-700">
                        {formatTokenPrice(h.priceUsd, currency, fxRate)}
                      </td>
                      <td className="py-2.5 text-right tabular-nums font-semibold whitespace-nowrap text-slate-900">
                        {h.valueUsd !== null ? formatCurrencyAmount(valFiat, currency) : '—'}
                      </td>
                      <td
                        className={`py-2.5 text-right tabular-nums font-semibold whitespace-nowrap ${
                          pnlFiat === null
                            ? 'text-slate-400'
                            : pnlFiat < 0
                              ? 'text-sky-700'
                              : 'text-emerald-700'
                        }`}
                      >
                        {pnlFiat !== null ? formatCurrencyAmount(pnlFiat, currency) : '—'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {payload.holdings.length > 12 && (
            <div className="mt-3 border-t border-slate-100 pt-3 text-center">
              <button
                type="button"
                onClick={() => setShowAllHoldings((v) => !v)}
                className="text-xs font-semibold text-sky-700 hover:text-sky-900"
              >
                {showAllHoldings
                  ? 'Show Top 12 Holdings'
                  : `Show All ${payload.holdings.length} Holdings`}
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Missing Basis & Dust Filters */}
      {payload.taxResult.missingBasisTotalCount > 0 && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900">
          <strong>Missing Purchase History Note:</strong> {payload.taxResult.missingBasisTotalCount} disposal row(s) were sold without an earlier buy found inside this sync window, so Harvest conservatively assumed a $0 cost basis (meaning those rows count 100% as taxable proceeds unless you supply prior off-wallet purchase history).
        </div>
      )}

      {activeSummary.filteredDustDisposalsCount > 0 && (
        <div className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-xs text-slate-600">
          Auto-filtered <strong>{activeSummary.filteredDustDisposalsCount}</strong> micro-lamport / sub-$0.05 dust rows to keep your audit trail clean.
        </div>
      )}

      {payload.taxResult.spamDustCount > 0 && (
        <div className="rounded-2xl border border-slate-200 bg-white">
          <button
            type="button"
            onClick={() => setShowSpamDust((s) => !s)}
            className="flex w-full items-center justify-between px-5 py-3.5 text-left text-xs font-semibold text-slate-700"
          >
            <span className="inline-flex items-center gap-2">
              <ShieldAlert className="h-4 w-4 text-amber-500" />
              Filtered spam / promotional airdrops ({payload.taxResult.spamDustCount})
            </span>
            {showSpamDust ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
          </button>
          {showSpamDust && (
            <div className="border-t border-slate-100 px-5 py-3 text-xs text-slate-600">
              {payload.taxResult.spamDustTokens.map((t) => (
                <div key={`${t.chain}:${t.mint}`} className="py-1">
                  <strong>{t.symbol}</strong> ({t.chain.toUpperCase()}) — {t.reason}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      <CoinGeckoAttribution />
    </div>
  );
}
