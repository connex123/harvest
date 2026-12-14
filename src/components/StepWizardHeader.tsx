'use client';

import React from 'react';
import Link from 'next/link';
import { Check } from 'lucide-react';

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
      title: '1. Your Bill',
      subtitle: `${eventsCount} events`,
      done: activeStep > 1,
    },
    {
      num: 2 as const,
      href: '/harvest',
      title: '2. Save More',
      subtitle:
        harvestReadyCount > 0
          ? `${harvestReadyCount} losses ready`
          : harvestedCount > 0
            ? 'Done'
            : '0 losses',
      done: activeStep > 2 || (harvestReadyCount === 0 && harvestedCount > 0),
    },
    {
      num: 3 as const,
      href: '/reports',
      title: '3. Download',
      subtitle: 'CSV & PDF',
      done: false,
    },
  ];

  return (
    <nav aria-label="Filing steps" className="mx-auto max-w-3xl">
      <ol className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
        {steps.map((s, idx) => {
          const isCurrent = activeStep === s.num;
          return (
            <React.Fragment key={s.num}>
              <li className="min-w-0 flex-1">
                <Link
                  href={s.href}
                  aria-current={isCurrent ? 'step' : undefined}
                  className={`flex items-center gap-2.5 rounded-xl px-3 py-2 transition-colors ${
                    isCurrent
                      ? 'bg-white shadow-2xs ring-1 ring-emerald-500/40'
                      : 'hover:bg-white/70'
                  }`}
                >
                  <span
                    className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11px] font-bold ${
                      isCurrent
                        ? 'bg-emerald-600 text-white'
                        : s.done
                          ? 'bg-emerald-100 text-emerald-700'
                          : 'bg-slate-200/80 text-slate-600'
                    }`}
                  >
                    {s.done && !isCurrent ? <Check className="h-3.5 w-3.5" /> : s.num}
                  </span>
                  <div className="min-w-0">
                    <div
                      className={`truncate text-xs font-semibold ${
                        isCurrent ? 'text-slate-900' : 'text-slate-600'
                      }`}
                    >
                      {s.title}
                    </div>
                    <div className="truncate text-[11px] text-slate-400">{s.subtitle}</div>
                  </div>
                </Link>
              </li>

              {idx < steps.length - 1 && (
                <li
                  aria-hidden="true"
                  className="hidden h-px w-6 shrink-0 bg-slate-200 sm:block"
                />
              )}
            </React.Fragment>
          );
        })}
      </ol>
    </nav>
  );
}
