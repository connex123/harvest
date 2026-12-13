import { NextResponse } from 'next/server';
import { getCacheStats } from '@/lib/cache/sqliteCache';
import { getApiTraces } from '@/lib/coingecko/apiTrace';
import { hasCoinGeckoApiKey } from '@/lib/coingecko/client';
import { getWsStatus } from '@/lib/coingecko/wsManager';

export const dynamic = 'force-dynamic';

export async function GET() {
  const cache = getCacheStats();
  const totalLookups = cache.hits + cache.misses;
  const cacheHitRatePct =
    totalLookups > 0 ? Math.round((cache.hits / totalLookups) * 100) : 0;

  return NextResponse.json({
    hasCoinGeckoKey: hasCoinGeckoApiKey(),
    cache: {
      ...cache,
      hitRatePct: cacheHitRatePct,
    },
    wsStatus: getWsStatus(),
    traces: getApiTraces(),
  });
}
