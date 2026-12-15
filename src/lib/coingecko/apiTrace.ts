import { ApiTraceEntry } from '@/lib/tax/types';

const MAX_TRACE_ENTRIES = 80;

const g = globalThis as unknown as {
  __harvestApiTraces?: ApiTraceEntry[];
  __harvestTraceSeq?: number;
};

if (!g.__harvestApiTraces) {
  g.__harvestApiTraces = [];
}
if (typeof g.__harvestTraceSeq !== 'number') {
  g.__harvestTraceSeq = 0;
}

export function recordApiTrace(entry: Omit<ApiTraceEntry, 'id' | 'timestampUtc'> & { timestampUtc?: string }): void {
  const seq = (g.__harvestTraceSeq ?? 0) + 1;
  g.__harvestTraceSeq = seq;

  // Strip any accidental query params containing sensitive keys
  // The trace feed is public, so never expose which wallets other visitors scanned.
  const sanitizedEndpoint = entry.endpoint
    .replace(/(x_cg_pro_api_key|api_key)=[^&]+/gi, '$1=[REDACTED]')
    .replace(/\/wallets\/[^/?]+/g, '/wallets/{wallet}');

  const item: ApiTraceEntry = {
    id: `trace_${seq}_${Date.now()}`,
    endpoint: sanitizedEndpoint,
    network: entry.network,
    cacheHit: entry.cacheHit,
    status: entry.status,
    durationMs: Math.round(entry.durationMs),
    timestampUtc: entry.timestampUtc ?? new Date().toISOString(),
    purpose: entry.purpose,
    candleTimestamp: entry.candleTimestamp,
  };

  const list = g.__harvestApiTraces!;
  list.unshift(item);
  if (list.length > MAX_TRACE_ENTRIES) {
    list.length = MAX_TRACE_ENTRIES;
  }
}

export function getApiTraces(): ApiTraceEntry[] {
  return [...(g.__harvestApiTraces ?? [])];
}

export function clearApiTraces(): void {
  if (g.__harvestApiTraces) {
    g.__harvestApiTraces.length = 0;
  }
}
