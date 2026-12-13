'use client';

import React from 'react';
import Link from 'next/link';
import { ArrowRight, CheckCircle2, Sparkles, TrendingDown } from 'lucide-react';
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
  const maxAnchor = Math.max(fifoTax, activeMethodTax, 1);

  const pctSaved =
    fifoTax > 0 ? Math.min(100, Math.round((totalCombinedSavings / fifoTax) * 100)) : 0;

  return (
    <section className="rounded-2xl border border-slate-200 bg-gradient-to-br from-white via-white to-emerald-50/40 p-6 shadow-2xs">
      <div className="flex flex-col justify-between gap-4 md:flex-row md:items-center">
        <div>
          <div className="inline-flex items-center gap-1.5 rounded-full bg-emerald-100 px-3 py-1 text-xs font-bold text-emerald-800">
            <Sparkles className="h-3.5 w-3.5" />
            Your 2026 Tax-Bill Savings Plan
          </div>
          <h2 className="mt-2 text-xl font-extrabold tracking-tight text-slate-900">
            {fifoTax > 0 && totalCombinedSavings > 1
              ? `Cut your estimated 2026 tax bill from ${formatCurrencyAmount(fifoTax, currency)} down to ${formatCurrencyAmount(projectedFinalTax, currency)}`
              : methods[selectedMethod].netGainLossFiat < 0
                ? 'Your 2026 crypto tax bill is $0 — plus you have a tax-loss shield'
                : `Your estimated 2026 tax bill under ${selectedMethod} is ${formatCurrencyAmount(activeMethodTax, currency)}`}
          </h2>
          <p className="mt-1 text-xs text-slate-600">
            See how switching accounting methods and harvesting underwater Solana bags before Dec 31 stack together.
          </p>
        </div>

        {fifoTax > 0 && totalCombinedSavings > 1 ? (
          <div className="flex shrink-0 items-center gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 px-5 py-3">
            <TrendingDown className="h-6 w-6 text-emerald-600" />
            <div>
              <div className="text-[11px] font-semibold uppercase tracking-wide text-emerald-800">
                Total Potential Savings ({pctSaved}% off)
              </div>
              <div className="tabular-nums text-2xl font-extrabold text-emerald-700">
                {formatCurrencyAmount(totalCombinedSavings, currency)}
              </div>
            </div>
          </div>
        ) : (
          <div className="flex shrink-0 items-center gap-2 rounded-2xl border border-sky-200 bg-sky-50 px-4 py-3 text-xs font-semibold text-sky-900">
            <CheckCircle2 className="h-5 w-5 text-sky-600" />
            <div>
              <div>
                Ordinary Offset:{' '}
                {formatCurrencyAmount(projection.ordinaryIncomeOffsetFiat, currency)}
              </div>
              {projection.lossCarryforwardFiat > 0 && (
                <div className="text-[11px] font-normal text-sky-700">
                  Carryforward Shield:{' '}
                  {formatCurrencyAmount(projection.lossCarryforwardFiat, currency)}
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* 4-Stage Visual Progress Waterfall */}
      <div className="mt-6 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="flex items-center justify-between text-[11px] font-semibold text-slate-500">
            <span>1. Standard Baseline (FIFO)</span>
          </div>
          <div className="mt-1.5 tabular-nums text-lg font-extrabold text-slate-900">
            {formatCurrencyAmount(fifoTax, currency)}
          </div>
          <div className="mt-2.5 h-2 w-full overflow-hidden rounded-full bg-slate-100">
            <div
              className="h-full rounded-full bg-slate-400 transition-all duration-300"
              style={{ width: fifoTax > 0 ? '100%' : '8%' }}
            />
          </div>
          <div className="mt-1.5 text-[11px] text-slate-500">
            Default exchange tax method
          </div>
        </div>

        <div className="rounded-xl border border-emerald-200 bg-white p-4">
          <div className="flex items-center justify-between text-[11px] font-semibold text-emerald-700">
            <span className="inline-flex items-center gap-1">
              2. Method Switch ({selectedMethod})
              <InfoTooltip
                label="Method Switch"
                text="Using HIFO sells your highest-cost lots first instead of oldest-first (FIFO), legally reducing taxable gain."
              />
            </span>
          </div>
          <div className="mt-1.5 tabular-nums text-lg font-extrabold text-emerald-700">
            {methodSavings > 0.5
              ? `-${formatCurrencyAmount(methodSavings, currency)}`
              : formatCurrencyAmount(0, currency)}
          </div>
          <div className="mt-2.5 h-2 w-full overflow-hidden rounded-full bg-slate-100">
            <div
              className="h-full rounded-full bg-emerald-500 transition-all duration-300"
              style={{
                width: `${Math.max(6, Math.round((activeMethodTax / maxAnchor) * 100))}%`,
              }}
            />
          </div>
          <div className="mt-1.5 text-[11px] text-slate-500">
            Tax drops to {formatCurrencyAmount(activeMethodTax, currency)}
          </div>
        </div>

        <div className="rounded-xl border border-sky-200 bg-white p-4">
          <div className="flex items-center justify-between text-[11px] font-semibold text-sky-700">
            <span className="inline-flex items-center gap-1">
              3. Dec 31 Loss Harvest
              <InfoTooltip
                label="Tax-Loss Harvesting"
                text="Selling underwater Solana tokens before Dec 31 turns paper losses into real tax deductions against your gains."
              />
            </span>
          </div>
          <div className="mt-1.5 tabular-nums text-lg font-extrabold text-sky-700">
            {harvestSavings > 0.5
              ? `-${formatCurrencyAmount(harvestSavings, currency)}`
              : harvestedCount > 0
                ? 'Already Applied'
                : formatCurrencyAmount(0, currency)}
          </div>
          <div className="mt-2.5 h-2 w-full overflow-hidden rounded-full bg-slate-100">
            <div
              className="h-full rounded-full bg-sky-500 transition-all duration-300"
              style={{
                width: `${Math.max(
                  6,
                  Math.round((Math.abs(projection.harvestedLossFiat) * taxRate / maxAnchor) * 100)
                )}%`,
              }}
            />
          </div>
          <div className="mt-1.5 flex items-center justify-between text-[11px] text-slate-500">
            <span>
              {remainingHarvestPositions.length > 0
                ? `${remainingHarvestPositions.length} liquid losses ready`
                : 'Queue cleared'}
            </span>
            {remainingHarvestPositions.length > 0 && (
              <Link href="/harvest" className="inline-flex items-center gap-0.5 font-semibold text-sky-700 hover:underline">
                Harvest <ArrowRight className="h-3 w-3" />
              </Link>
            )}
          </div>
        </div>

        <div className="rounded-xl border border-slate-900 bg-slate-900 p-4 text-white">
          <div className="text-[11px] font-semibold text-slate-300">
            4. Final Projected Tax Bill
          </div>
          <div className="mt-1.5 tabular-nums text-lg font-extrabold text-emerald-400">
            {formatCurrencyAmount(projectedFinalTax, currency)}
          </div>
          <div className="mt-2.5 h-2 w-full overflow-hidden rounded-full bg-slate-800">
            <div
              className="h-full rounded-full bg-emerald-400 transition-all duration-300"
              style={{
                width: `${Math.max(4, Math.round((projectedFinalTax / maxAnchor) * 100))}%`,
              }}
            />
          </div>
          <div className="mt-1.5 text-[11px] text-slate-300">
            {projection.ordinaryIncomeOffsetFiat > 0
              ? `Includes ${formatCurrencyAmount(projection.ordinaryIncomeOffsetFiat, currency)} income offset`
              : `Net taxable gain: ${formatCurrencyAmount(projection.projectedNetGainFiat, currency)}`}
          </div>
        </div>
      </div>
    </section>
  );
}
