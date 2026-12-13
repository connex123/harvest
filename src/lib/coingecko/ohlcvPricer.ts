import {
  getPoolOhlcv,
  getTokenOhlcv,
  hasCoinGeckoApiKey,
  normalizeMintForCoinGecko,
  OhlcvCandle,
  SOLANA_USDC_MINT,
} from '@/lib/coingecko/client';
import { ChainId, FxRates, SupportedCurrency } from '@/lib/tax/types';

export interface CandleMatchResult {
  priceUsd: number;
  candleTimestampSec: number;
  candleTimestampUtc: string;
  exactMatch: boolean;
}

export interface HistoricalPriceResult {
  priceUsd: number | null;
  priceFiat: number | null;
  cgSourceEndpoint: string;
  cgCandleTimestamp: string;
  unpriced: boolean;
}

/**
 * Pure deterministic matcher: finds the exact or closest prior OHLCV candle
 * to targetEpochSec. Falls back to the nearest future candle only if no prior exists.
 */
export function findClosestCandle(
  ohlcvList: OhlcvCandle[],
  targetEpochSec: number
): CandleMatchResult | null {
  if (!Array.isArray(ohlcvList) || ohlcvList.length === 0 || !Number.isFinite(targetEpochSec)) {
    return null;
  }

  const valid = ohlcvList
    .filter((c) => Array.isArray(c) && c.length >= 5 && Number.isFinite(c[0]) && Number.isFinite(c[4]) && c[4] > 0)
    .slice()
    .sort((a, b) => a[0] - b[0]);

  if (valid.length === 0) return null;

  let bestPrior: OhlcvCandle | null = null;
  for (const candle of valid) {
    if (candle[0] <= targetEpochSec) {
      bestPrior = candle;
    } else {
      break;
    }
  }

  const chosen = bestPrior ?? valid[0];
  const ts = Math.floor(chosen[0]);
  const closePrice = Number(chosen[4]);

  return {
    priceUsd: closePrice,
    candleTimestampSec: ts,
    candleTimestampUtc: new Date(ts * 1000).toISOString(),
    exactMatch: ts === Math.floor(targetEpochSec),
  };
}

export function pickOhlcvTimeframe(targetEpochSec: number, nowEpochSec = Math.floor(Date.now() / 1000)): 'minute' | 'hour' | 'day' {
  const ageSec = Math.max(0, nowEpochSec - targetEpochSec);
  if (ageSec <= 25 * 24 * 3600) {
    return 'minute';
  }
  if (ageSec <= 180 * 24 * 3600) {
    return 'hour';
  }
  return 'day';
}

/**
 * Bucket timestamps to align cache keys across nearby transactions so repeated timestamps
 * hit the 24-hour SQLite OHLCV cache instead of burning quota.
 */
export function computeBeforeTimestampBucket(
  targetEpochSec: number,
  timeframe: 'minute' | 'hour' | 'day'
): number {
  if (timeframe === 'minute') {
    const hourWindow = 3600;
    return Math.ceil((targetEpochSec + 60) / hourWindow) * hourWindow;
  }
  if (timeframe === 'hour') {
    const dayWindow = 86400;
    return Math.ceil((targetEpochSec + 3600) / dayWindow) * dayWindow;
  }
  const monthWindow = 30 * 86400;
  return Math.ceil((targetEpochSec + 86400) / monthWindow) * monthWindow;
}

export async function priceTransactionAtTimestamp(params: {
  network: ChainId;
  tokenAddress: string;
  poolAddress?: string | null;
  timestampUtc: string;
  impliedPriceUsd?: number | null;
  currency: SupportedCurrency;
  fxRates: FxRates;
}): Promise<HistoricalPriceResult> {
  const { network, tokenAddress, poolAddress, timestampUtc, impliedPriceUsd, currency, fxRates } = params;
  const normalizedMint = normalizeMintForCoinGecko(network, tokenAddress);
  const fxRate = fxRates[currency] ?? 1;
  const parsedMs = Date.parse(timestampUtc);
  const targetEpochSec = Number.isFinite(parsedMs) ? Math.floor(parsedMs / 1000) : Math.floor(Date.now() / 1000);

  // Fast deterministic pricing for USD stablecoins
  if (
    normalizedMint === SOLANA_USDC_MINT ||
    normalizedMint === 'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB'
  ) {
    return {
      priceUsd: 1,
      priceFiat: 1 * fxRate,
      cgSourceEndpoint: '/simple/price?ids=usd-coin',
      cgCandleTimestamp: new Date(targetEpochSec * 1000).toISOString(),
      unpriced: false,
    };
  }

  const timeframe = pickOhlcvTimeframe(targetEpochSec);
  const beforeBucket = computeBeforeTimestampBucket(targetEpochSec, timeframe);

  // If implied USD price already came from CoinGecko wallet trades and we want to save quota,
  // still attempt cached OHLCV for exact candle citation when API key is configured.
  if (hasCoinGeckoApiKey()) {
    if (poolAddress) {
      try {
        const candles = await getPoolOhlcv(network, poolAddress, timeframe, beforeBucket);
        const match = findClosestCandle(candles, targetEpochSec);
        if (match) {
          return {
            priceUsd: match.priceUsd,
            priceFiat: match.priceUsd * fxRate,
            cgSourceEndpoint: `/onchain/networks/${network}/pools/${poolAddress}/ohlcv/${timeframe}`,
            cgCandleTimestamp: match.candleTimestampUtc,
            unpriced: false,
          };
        }
      } catch {
        // Fall through to token OHLCV
      }
    }

    try {
      const candles = await getTokenOhlcv(network, normalizedMint, timeframe, beforeBucket);
      const match = findClosestCandle(candles, targetEpochSec);
      if (match) {
        return {
          priceUsd: match.priceUsd,
          priceFiat: match.priceUsd * fxRate,
          cgSourceEndpoint: `/onchain/networks/${network}/tokens/${normalizedMint}/ohlcv/${timeframe}`,
          cgCandleTimestamp: match.candleTimestampUtc,
          unpriced: false,
        };
      }
    } catch {
      // Fall through to implied price
    }
  }

  if (impliedPriceUsd !== null && impliedPriceUsd !== undefined && Number.isFinite(impliedPriceUsd) && impliedPriceUsd > 0) {
    return {
      priceUsd: impliedPriceUsd,
      priceFiat: impliedPriceUsd * fxRate,
      cgSourceEndpoint: `/onchain/networks/${network}/wallets/{address}/trades`,
      cgCandleTimestamp: new Date(targetEpochSec * 1000).toISOString(),
      unpriced: false,
    };
  }

  return {
    priceUsd: null,
    priceFiat: null,
    cgSourceEndpoint: `/onchain/networks/${network}/tokens/${normalizedMint}/ohlcv/${timeframe}`,
    cgCandleTimestamp: new Date(targetEpochSec * 1000).toISOString(),
    unpriced: true,
  };
}
