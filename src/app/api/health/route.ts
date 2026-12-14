import { NextResponse } from 'next/server';
import { getCacheStats } from '@/lib/cache/sqliteCache';
import { hasCoinGeckoApiKey } from '@/lib/coingecko/client';
import { getWsStatus } from '@/lib/coingecko/wsManager';
import { getJupiterApiKey } from '@/lib/harvest/jupiterV2';

export const dynamic = 'force-dynamic';

export async function HEAD() {
  return new NextResponse(null, {
    status: 200,
    headers: { 'Cache-Control': 'no-store' },
  });
}

export async function GET() {
  return NextResponse.json({
    status: 'ok',
    service: 'harvest-solana-tax',
    timestampUtc: new Date().toISOString(),
    hasCoinGeckoKey: hasCoinGeckoApiKey(),
    hasJupiterKey: getJupiterApiKey() !== null,
    cacheStats: getCacheStats(),
    wsStatus: getWsStatus(),
  });
}
