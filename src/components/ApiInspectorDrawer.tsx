'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Activity, Database, Radio, RefreshCw, ShieldCheck, X } from 'lucide-react';
import { CoinGeckoAttribution } from '@/components/CoinGeckoAttribution';
import { useHarvest } from '@/components/HarvestProvider';
import { ApiTraceEntry } from '@/lib/tax/types';

interface TraceResponse {
  hasCoinGeckoKey: boolean;
  cache: {
    backend: string;
    hits: number;
    misses: number;
    writes: number;
    entriesCount: number;
    hitRatePct: number;
  };
  wsStatus: {
    connectionState: string;
    activeSubscribers: number;
    trackedTokensCount: number;
    idleSleepMs: number;
    lastMessageAtUtc: string | null;
  };
  traces: ApiTraceEntry[];
}

export function ApiInspectorDrawer() {
  const { inspectorOpen, setInspectorOpen } = useHarvest();
  const [data, setData] = useState<TraceResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [hasLoadedOnce, setHasLoadedOnce] = useState(false);

  const loadTraces = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/coingecko/trace', { cache: 'no-store' });
      if (res.ok) {
        setData((await res.json()) as TraceResponse);
        setHasLoadedOnce(true);
      }
    } catch {
      // Ignore transient poll errors
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!inspectorOpen) return;
    void loadTraces();
    const timer = setInterval(() => {
      void loadTraces();
    }, 5000);
    return () => clearInterval(timer);
  }, [inspectorOpen, loadTraces]);

  if (!inspectorOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/30 backdrop-blur-[1px]">
      <div className="flex h-full w-full max-w-xl flex-col border-l border-slate-200 bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <Activity className="h-5 w-5 text-emerald-600" />
            <div>
              <h2 className="text-base font-bold text-slate-900">
                CoinGecko API &amp; Cache Inspector
              </h2>
              <p className="text-xs text-slate-500">
                Live server-side Analyst API audit log · Zero client-side secrets
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void loadTraces()}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
            <button
              type="button"
              onClick={() => setInspectorOpen(false)}
              aria-label="Close API Inspector"
              className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          {!hasLoadedOnce ? (
            <div className="space-y-3">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                {[1, 2, 3].map((i) => (
                  <div key={i} className="h-20 animate-pulse rounded-xl bg-slate-100" />
                ))}
              </div>
              {[1, 2, 3, 4].map((i) => (
                <div key={i} className="h-16 animate-pulse rounded-xl bg-slate-100" />
              ))}
            </div>
          ) : (
            <>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <div className="flex items-center gap-1.5 text-xs font-medium text-slate-500">
                    <ShieldCheck className="h-4 w-4 text-emerald-600" />
                    Server Key Isolation
                  </div>
                  <div className="mt-1 text-sm font-bold text-slate-900">
                    {data?.hasCoinGeckoKey ? 'Analyst Key Active' : 'Offline Fallback'}
                  </div>
                  <div className="text-[11px] text-slate-500">Server route proxy only</div>
                </div>

                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <div className="flex items-center gap-1.5 text-xs font-medium text-slate-500">
                    <Database className="h-4 w-4 text-sky-600" />
                    SQLite Cache
                  </div>
                  <div className="mt-1 tabular-nums text-sm font-bold text-slate-900">
                    {data?.cache.hitRatePct ?? 0}% Hit Rate
                  </div>
                  <div className="tabular-nums text-[11px] text-slate-500">
                    {data?.cache.entriesCount ?? 0} keys ({data?.cache.backend ?? 'node:sqlite'})
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <div className="flex items-center gap-1.5 text-xs font-medium text-slate-500">
                    <Radio className="h-4 w-4 text-emerald-600" />
                    Shared WS (G1)
                  </div>
                  <div className="mt-1 text-sm font-bold text-slate-900">
                    {data?.wsStatus.connectionState ?? 'idle_sleeping'}
                  </div>
                  <div className="text-[11px] text-slate-500">
                    {data?.wsStatus.activeSubscribers ?? 0} SSE clients · 15m idle sleep
                  </div>
                </div>
              </div>

              <div>
                <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-500">
                  Recent CoinGecko Endpoints &amp; OHLCV Timestamps ({data?.traces.length ?? 0})
                </h3>
                <div className="space-y-2">
                  {(!data || data.traces.length === 0) && (
                    <div className="rounded-xl border border-dashed border-slate-200 p-6 text-center text-xs text-slate-500">
                      Load Demo Mode or sync a wallet to inspect live CoinGecko Analyst REST &amp; WebSocket calls.
                    </div>
                  )}

              {data?.traces.map((t) => (
                <div
                  key={t.id}
                  className="rounded-xl border border-slate-200 bg-white p-3 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[11px] font-semibold text-slate-900 break-all">
                      {t.endpoint}
                    </span>
                    <span
                      className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                        t.cacheHit
                          ? 'bg-sky-100 text-sky-800'
                          : t.status >= 200 && t.status < 300
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-amber-100 text-amber-800'
                      }`}
                    >
                      {t.cacheHit ? 'CACHE HIT' : `HTTP ${t.status}`}
                    </span>
                  </div>
                  <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
                    <span>{t.purpose}</span>
                    <span className="tabular-nums">
                      {t.durationMs}ms · {t.timestampUtc.slice(11, 19)} UTC
                    </span>
                  </div>
                  {t.candleTimestamp && (
                    <div className="mt-1 font-mono text-[10px] text-sky-700">
                      OHLCV Candle: {t.candleTimestamp}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
            </>
          )}
        </div>

        <div className="border-t border-slate-200 p-4">
          <CoinGeckoAttribution compact />
        </div>
      </div>
    </div>
  );
}
