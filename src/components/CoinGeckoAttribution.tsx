'use client';

import React from 'react';
import { ExternalLink } from 'lucide-react';

export function CoinGeckoAttribution({
  compact = false,
  className = '',
}: {
  compact?: boolean;
  className?: string;
}) {
  return (
    <div
      className={`rounded-xl border border-slate-200 bg-white px-4 py-3 text-xs text-slate-600 ${className}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span
            aria-hidden="true"
            className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-emerald-100 text-[10px] font-bold text-emerald-700"
          >
            CG
          </span>
          <span className="font-medium text-slate-800">
            Data provided by{' '}
            <a
              href="https://www.coingecko.com/en/api?utm_source=harvest&utm_medium=referral"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-0.5 font-semibold text-emerald-700 underline decoration-emerald-300 underline-offset-2 hover:text-emerald-800"
            >
              CoinGecko API
              <ExternalLink className="h-3 w-3" />
            </a>
          </span>
          {!compact && (
            <>
              <span className="text-slate-300">·</span>
              <span>
                On-chain data provided by{' '}
                <a
                  href="https://www.geckoterminal.com?utm_source=harvest&utm_medium=referral"
                  target="_blank"
                  rel="noreferrer"
                  className="font-medium text-sky-700 underline decoration-sky-200 underline-offset-2 hover:text-sky-800"
                >
                  GeckoTerminal
                </a>
              </span>
            </>
          )}
        </div>
        {!compact && (
          <span className="text-[11px] text-slate-500">
            Tax estimates &amp; eligibility labels are computed by Harvest from CoinGecko market data (not CPA advice).
          </span>
        )}
      </div>
    </div>
  );
}
