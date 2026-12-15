'use client';

import React from 'react';
import Link from 'next/link';
import { ArrowRight, CheckCircle2, Scissors, Sparkles } from 'lucide-react';
import { InfoTooltip } from '@/components/InfoTooltip';
import { formatCurrencyAmount, simulatePostHarvestTax } from '@/lib/tax/lotEngine';
import { AccountingMethod, HarvestPosition, TaxCalculationResult } from '@/lib/tax/types';

export function TaxSavingsWaterfall({
  taxResult,
  selectedMethod,
  remainingHarvestPositions,
  harvestedCount,
}: {
  taxResult: TaxCalculationResult;
  selectedMethod: AccountingMethod;
  remainingHarvestPositions: HarvestPosition[];
  harvestedCount: number;
}) {
  const { currency, taxRate, methods } = taxResult;
  const fifoTax = methods.FIFO.estimatedTaxFiat;
  const activeMethodTax = methods[selectedMethod].estimatedTaxFiat;
  const methodSavings = Math.max(0, fifoTax - activeMethodTax);

  const projection = simulatePostHarvestTax(
    taxResult,
    remainingHarvestPositions,
    selectedMethod,
    taxRate
  );
  const projectedFinalTax = projection.projectedTaxFiat;
  const harvestSavings = projection.projectedTaxSavingsFiat;
  const totalCombinedSavings = Math.max(0, fifoTax - projectedFinalTax);

  const pctSaved =
    fifoTax > 0 ? Math.min(100, Math.round((totalCombinedSavings / fifoTax) * 100)) : 0;

  const methodDescription =
    selectedMethod === 'HIFO'
      ? 'Uses your highest-cost purchases first to keep taxable gains low.'
      : selectedMethod === 'LIFO'
        ? 'Matches your newest purchases first against each sale.'
        : 'Uses standard oldest-first accounting baseline.';

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
      {/* Top Row */}
      <div className="flex flex-col justify-between gap-4 border-b border-slate-100 pb-6 md:flex-row md:items-start">
        <div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-800">
            <Sparkles className="h-3.5 w-3.5 text-emerald-600" />
            Step 1 · 2026 Tax Summary
          </span>

          {fifoTax > 0 && totalCombinedSavings > 1 ? (
            <>
              <h1 className="mt-3 text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl">
                Lower your 2026 crypto tax bill to{' '}
                <span className="tabular-nums text-emerald-600">
                  {formatCurrencyAmount(projectedFinalTax, currency)}
                </span>
              </h1>
              <p className="mt-1.5 text-sm text-slate-500">
                Down from{' '}
                <span className="tabular-nums font-medium text-slate-700 line-through">
                  {formatCurrencyAmount(fifoTax, currency)}
                </span>{' '}
                with first-in, first-out (FIFO) cost tracking.
              </p>
              <p className="mt-1 text-[11px] text-slate-400">
                HIFO or LIFO only applies to sales where you picked those lots by the time of the sale (for example a
                standing order with your wallet or broker). Otherwise FIFO is the default. Estimate only, not tax advice.
              </p>
            </>
          ) : methods[selectedMethod].netGainLossFiat < 0 ? (
            <>
              <h1 className="mt-3 text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl">
                Your 2026 crypto tax bill is{' '}
                <span className="tabular-nums text-emerald-600">
                  {formatCurrencyAmount(0, currency)}
                </span>
              </h1>
              <p className="mt-1.5 text-sm text-slate-500">
                Up to{' '}
                <strong className="text-slate-700">
                  {formatCurrencyAmount(projection.ordinaryIncomeOffsetFiat, currency)}
                </strong>{' '}
                can offset regular income
                {projection.lossCarryforwardFiat > 0
                  ? `, with ${formatCurrencyAmount(projection.lossCarryforwardFiat, currency)} carried forward.`
                  : '.'}
              </p>
            </>
          ) : (
            <>
              <h1 className="mt-3 text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl">
                Your estimated 2026 tax bill is{' '}
                <span className="tabular-nums text-slate-900">
                  {formatCurrencyAmount(activeMethodTax, currency)}
                </span>
              </h1>
              <p className="mt-1.5 text-sm text-slate-500">
                Calculated using {selectedMethod} across {methods[selectedMethod].disposalsCount}{' '}
                taxable sales.
              </p>
            </>
          )}
        </div>

        {fifoTax > 0 && totalCombinedSavings > 1 && (
          <div className="inline-flex shrink-0 items-center gap-2 self-start rounded-full border border-emerald-200 bg-emerald-50 px-4 py-2 text-sm font-bold text-emerald-800">
            <span>
              Save {formatCurrencyAmount(totalCombinedSavings, currency)} ({pctSaved}%)
            </span>
          </div>
        )}
      </div>

      {/* Calm 3-Row Receipt / Plan Checklist */}
      <div className="divide-y divide-slate-100 py-2">
        {/* Row 1: Smart Tax Method */}
        <div className="flex items-start justify-between gap-4 py-4">
          <div className="flex items-start gap-3">
            <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" />
            <div>
              <div className="flex items-center gap-1.5 text-sm font-semibold text-slate-900">
                <span>Smart tax method applied ({selectedMethod})</span>
                <InfoTooltip
                  label="IRS Lot Method"
                  text="Highest-In, First-Out (HIFO) legally matches each sale to your highest-cost tokens first, shrinking taxable profits compared to FIFO."
                />
              </div>
              <p className="mt-0.5 text-xs text-slate-500">{methodDescription}</p>
            </div>
          </div>
          <div className="shrink-0 text-right tabular-nums text-sm font-bold text-emerald-700">
            {methodSavings > 0.5
              ? `-${formatCurrencyAmount(methodSavings, currency)}`
              : selectedMethod === taxResult.optimalMethod
                ? 'Lowest'
                : formatCurrencyAmount(0, currency)}
          </div>
        </div>

        {/* Row 2: Year-End Loss Harvest */}
        <div className="flex items-start justify-between gap-4 py-4">
          <div className="flex items-start gap-3">
            {remainingHarvestPositions.length === 0 && harvestedCount > 0 ? (
              <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" />
            ) : (
              <Scissors className="mt-0.5 h-5 w-5 shrink-0 text-sky-600" />
            )}
            <div>
              <div className="flex items-center gap-1.5 text-sm font-semibold text-slate-900">
                <span>
                  {remainingHarvestPositions.length > 0
                    ? `Year-end loss harvest (${remainingHarvestPositions.length} safe tokens)`
                    : harvestedCount > 0
                      ? `Year-end loss harvest (${harvestedCount} harvested)`
                      : 'Year-end loss harvest (none needed)'}
                </span>
                <InfoTooltip
                  label="Tax-Loss Harvesting"
                  text="Selling losing Solana tokens before Dec 31 realizes capital losses that cancel out your taxable gains dollar-for-dollar."
                />
              </div>
              <p className="mt-0.5 text-xs text-slate-500">
                {remainingHarvestPositions.length > 0
                  ? 'Swap losing Solana tokens before Dec 31 to lock in extra deductions.'
                  : harvestedCount > 0
                    ? 'Your eligible losing positions have been locked in for 2026.'
                    : 'No liquid losing Solana tokens above our safety threshold were found.'}
              </p>
            </div>
          </div>
          <div className="shrink-0 text-right tabular-nums text-sm font-bold text-sky-700">
            {harvestSavings > 0.5
              ? `-${formatCurrencyAmount(harvestSavings, currency)}`
              : harvestedCount > 0
                ? 'Done ✓'
                : formatCurrencyAmount(0, currency)}
          </div>
        </div>

        {/* Row 3: Final Projected Tax Bill */}
        <div className="flex items-center justify-between gap-4 pt-5 pb-2">
          <div>
            <div className="text-sm font-bold text-slate-900">Projected 2026 tax bill</div>
            <div className="mt-0.5 text-xs text-slate-500">
              Estimated at {Math.round(taxRate * 100)}% rate across{' '}
              {methods[selectedMethod].disposalsCount} taxable sales (net taxable gain:{' '}
              {formatCurrencyAmount(projection.projectedNetGainFiat, currency)}).
            </div>
          </div>
          <div className="shrink-0 text-right tabular-nums text-2xl font-extrabold text-slate-900">
            {formatCurrencyAmount(projectedFinalTax, currency)}
          </div>
        </div>
      </div>

      {/* Single Primary Action Bar */}
      <div className="mt-6 flex flex-wrap items-center gap-4 border-t border-slate-100 pt-6">
        {remainingHarvestPositions.length > 0 ? (
          <>
            <Link
              href="/harvest"
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-6 py-3.5 text-sm font-bold text-white shadow-sm transition-colors hover:bg-emerald-700"
            >
              {harvestSavings > 0.5
                ? `Continue to Step 2: Claim ${formatCurrencyAmount(harvestSavings, currency)} in Savings`
                : `Continue to Step 2: Review ${remainingHarvestPositions.length} Loss Positions`}
              <ArrowRight className="h-4 w-4" />
            </Link>
            <Link
              href="/reports"
              className="text-xs font-semibold text-slate-500 hover:text-slate-800 hover:underline"
            >
              Skip to downloads →
            </Link>
          </>
        ) : (
          <Link
            href="/reports"
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-6 py-3.5 text-sm font-bold text-white shadow-sm transition-colors hover:bg-emerald-700"
          >
            Continue to Step 3: Download Tax Forms
            <ArrowRight className="h-4 w-4" />
          </Link>
        )}
      </div>
    </section>
  );
}
