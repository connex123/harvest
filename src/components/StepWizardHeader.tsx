'use client';

import React from 'react';
import Link from 'next/link';
import { ArrowRight, CheckCircle2 } from 'lucide-react';

export function StepWizardHeader({
  activeStep,
  eventsCount,
  harvestReadyCount,
  harvestedCount,
}: {
  activeStep: 1 | 2 | 3;
  eventsCount: number;
  harvestReadyCount: number;
  harvestedCount: number;
}) {
  const steps = [
    {
      num: 1 as const,
      href: '/dashboard',
      title: '1. Review Tax Bill',
      subtitle: `${eventsCount} onchain events priced`,
      done: activeStep > 1,
    },
    {
      num: 2 as const,
      href: '/harvest',
      title: '2. Harvest Losses',
      subtitle:
        harvestReadyCount > 0
          ? `${harvestReadyCount} ready before Dec 31`
          : harvestedCount > 0
            ? `${harvestedCount} harvested!`
            : 'No losing bags left',
      done: activeStep > 2 || (harvestReadyCount === 0 && harvestedCount > 0),
    },
    {
      num: 3 as const,
      href: '/reports',
      title: '3. Download Tax Packet',
      subtitle: 'Form 8949 CSV & PDF',
      done: false,
    },
  ];

  const nextAction =
    activeStep === 1
      ? {
          href: harvestReadyCount > 0 ? '/harvest' : '/reports',
          label:
            harvestReadyCount > 0
              ? `Next: Harvest ${harvestReadyCount} Losses`
              : 'Next: Download Tax Packet',
        }
      : activeStep === 2
        ? { href: '/reports', label: 'Next: Export Form 8949' }
        : { href: '/dashboard', label: 'Back to Overview' };

  return (
    <div className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs lg:flex-row lg:items-center">
      <div className="grid flex-1 grid-cols-1 gap-2.5 sm:grid-cols-3">
        {steps.map((s) => {
          const isCurrent = activeStep === s.num;
          return (
            <Link
              key={s.num}
              href={s.href}
              className={`flex items-center gap-3 rounded-xl border px-3.5 py-2.5 transition-all ${
                isCurrent
                  ? 'border-sky-500 bg-sky-50/70 shadow-2xs'
                  : s.done
                    ? 'border-emerald-200 bg-emerald-50/50 hover:bg-emerald-50'
                    : 'border-slate-200 bg-slate-50/60 hover:bg-slate-100/70'
              }`}
            >
              <span
                className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold ${
                  isCurrent
                    ? 'bg-sky-600 text-white'
                    : s.done
                      ? 'bg-emerald-600 text-white'
                      : 'bg-slate-200 text-slate-700'
                }`}
              >
                {s.done && !isCurrent ? <CheckCircle2 className="h-4 w-4" /> : s.num}
              </span>
              <div className="min-w-0">
                <div className="truncate text-xs font-bold text-slate-900">{s.title}</div>
                <div className="truncate text-[11px] text-slate-500">{s.subtitle}</div>
              </div>
            </Link>
          );
        })}
      </div>

      <Link
        href={nextAction.href}
        className="inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl bg-slate-900 px-4 py-2.5 text-xs font-bold text-white shadow-2xs transition-colors hover:bg-slate-800"
      >
        {nextAction.label}
        <ArrowRight className="h-3.5 w-3.5" />
      </Link>
    </div>
  );
}
