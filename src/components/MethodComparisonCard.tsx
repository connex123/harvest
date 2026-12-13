'use client';

import React from 'react';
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
import { CheckCircle2, Sparkles } from 'lucide-react';
import { InfoTooltip } from '@/components/InfoTooltip';
import { formatCurrencyAmount } from '@/lib/tax/lotEngine';
import { AccountingMethod, TaxCalculationResult } from '@/lib/tax/types';

interface Props {
  taxResult: TaxCalculationResult;
  selectedMethod: AccountingMethod;
  onSelectMethod: (method: AccountingMethod) => void;
  taxRate: number;
  onChangeTaxRate: (rate: number) => void;
}

const METHOD_META: Record<
  AccountingMethod,
  { plainLabel: string; subtitle: string; tooltip: string; badge?: string }
> = {
  HIFO: {
    plainLabel: 'Lowest Tax Bill (HIFO)',
    subtitle: 'Sells highest-cost coins first to shrink taxable gains',
    tooltip:
      'Highest-In, First-Out matches your sales against the most expensive lots you purchased first—legally minimizing capital gains.',
    badge: 'Recommended',
  },
  LIFO: {
    plainLabel: 'Newest First (LIFO)',
    subtitle: 'Sells most recently purchased coins first',
    tooltip:
      'Last-In, First-Out disposes your newest purchases first, which helps when recent entries cost more than older ones.',
  },
  FIFO: {
    plainLabel: 'Standard (FIFO)',
    subtitle: 'Sells oldest purchased coins first (default baseline)',
    tooltip:
      'First-In, First-Out is the IRS default baseline. Selling early cheap coins often produces the largest tax bill.',
  },
};

export function MethodComparisonCard({
  taxResult,
  selectedMethod,
  onSelectMethod,
  taxRate,
  onChangeTaxRate,
}: Props) {
  const { currency, methods, optimalMethod, savingsExplanation } = taxResult;
  const order: AccountingMethod[] = ['HIFO', 'LIFO', 'FIFO'];

  const allZeroTax = order.every((m) => methods[m].estimatedTaxFiat <= 0.01);
  const chartMetric = allZeroTax ? 'netGain' : 'estimatedTax';

  const chartData = order.map((m) => ({
    name: m === 'HIFO' ? 'HIFO' : m === 'LIFO' ? 'LIFO' : 'FIFO',
    method: m,
    netGain: methods[m].netGainLossFiat,
    estimatedTax: methods[m].estimatedTaxFiat,
  }));

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-2xs">
      <div className="flex flex-col justify-between gap-4 border-b border-slate-100 pb-5 md:flex-row md:items-center">
        <div>
          <div className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700">
            <Sparkles className="h-3.5 w-3.5" />
            Accounting Method Optimizer
          </div>
          <h2 className="mt-2 text-lg font-bold text-slate-900">
            {savingsExplanation}
          </h2>
          <p className="mt-1 text-xs text-slate-500">
            All three IRS-recognized lot methods run deterministically on your CoinGecko history. Adjust your tax bracket or click any card to compare.
          </p>
        </div>

        <div className="shrink-0 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3">
          <div className="flex items-center justify-between gap-4 text-xs font-medium text-slate-700">
            <span>Estimated Tax Rate</span>
            <span className="tabular-nums font-bold text-slate-900">
              {Math.round(taxRate * 100)}%
            </span>
          </div>
          <input
            aria-label="Estimated effective tax rate"
            type="range"
            min={10}
            max={45}
            step={1}
            value={Math.round(taxRate * 100)}
            onChange={(e) => onChangeTaxRate(Number(e.target.value) / 100)}
            className="mt-2 h-1.5 w-44 cursor-pointer accent-emerald-600"
          />
        </div>
      </div>

      <div className="mt-5 grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 lg:col-span-7">
          {order.map((m) => {
            const summary = methods[m];
            const meta = METHOD_META[m];
            const isSelected = selectedMethod === m;
            const isOptimal = optimalMethod === m;
            const vsFifoTax = methods.FIFO.estimatedTaxFiat - summary.estimatedTaxFiat;

            return (
              <button
                key={m}
                type="button"
                onClick={() => onSelectMethod(m)}
                className={`flex flex-col justify-between rounded-xl border p-4 text-left transition-all ${
                  isSelected
                    ? 'border-emerald-500 bg-emerald-50/40 ring-2 ring-emerald-500/20'
                    : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50/60'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1 text-xs font-bold uppercase tracking-wide text-slate-500">
                      {m}
                      <InfoTooltip label={meta.plainLabel} text={meta.tooltip} />
                    </span>
                    {isOptimal && (
                      <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                        {meta.badge ?? 'Lowest'}
                      </span>
                    )}
                  </div>
                  <div className="mt-1.5 text-sm font-bold text-slate-900">
                    {meta.plainLabel}
                  </div>
                  <p className="mt-1 text-xs leading-relaxed text-slate-500">
                    {meta.subtitle}
                  </p>
                </div>

                <div className="mt-4 border-t border-slate-100 pt-3">
                  <div className="text-[11px] font-medium text-slate-500">
                    2026 Taxable Net
                  </div>
                  <div
                    className={`tabular-nums text-lg font-bold ${
                      summary.netGainLossFiat < 0 ? 'text-sky-700' : 'text-slate-900'
                    }`}
                  >
                    {formatCurrencyAmount(summary.netGainLossFiat, currency)}
                  </div>
                  <div className="mt-1 flex items-center justify-between text-xs">
                    <span className="text-slate-500">Est. Tax:</span>
                    <span className="tabular-nums font-semibold text-slate-800">
                      {formatCurrencyAmount(summary.estimatedTaxFiat, currency)}
                    </span>
                  </div>
                  {vsFifoTax > 1 && (
                    <div className="mt-1.5 inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700">
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Saves {formatCurrencyAmount(vsFifoTax, currency)} vs FIFO
                    </div>
                  )}
                </div>
              </button>
            );
          })}
        </div>

        <div className="flex flex-col justify-between rounded-xl border border-slate-200 bg-slate-50/60 p-4 lg:col-span-5">
          <div className="mb-2 flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-700">
              {allZeroTax
                ? `Net Gain / Loss Shield (${currency})`
                : `Estimated Tax Bill (${currency})`}
            </span>
            <span className="text-[11px] text-slate-500">
              {allZeroTax ? 'More negative = larger tax shield' : 'Lower bar = less tax'}
            </span>
          </div>
          <div className="h-44 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                <XAxis
                  dataKey="name"
                  tick={{ fontSize: 11, fill: '#475569' }}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis
                  tick={{ fontSize: 11, fill: '#64748B' }}
                  axisLine={false}
                  tickLine={false}
                  width={62}
                />
                <ReferenceLine y={0} stroke="#CBD5E1" />
                <Tooltip
                  formatter={(value) => formatCurrencyAmount(Number(value ?? 0), currency)}
                  contentStyle={{
                    borderRadius: '0.75rem',
                    borderColor: '#E5E7EB',
                    fontSize: '12px',
                  }}
                />
                <Bar dataKey={chartMetric} radius={[6, 6, 0, 0]} maxBarSize={52}>
                  {chartData.map((entry) => (
                    <Cell
                      key={entry.method}
                      fill={
                        entry.method === selectedMethod
                          ? '#10B981'
                          : entry.method === 'FIFO'
                            ? '#94A3B8'
                            : '#0284C7'
                      }
                    />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>
    </section>
  );
}
