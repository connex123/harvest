import { describe, expect, it } from 'vitest';
import {
  normalizeMintForCoinGecko,
  parseAuthorityFlag,
  SOLANA_NATIVE_MINT,
  SOLANA_WRAPPED_MINT,
} from '@/lib/coingecko/client';
import {
  computeBeforeTimestampBucket,
  findClosestCandle,
  pickOhlcvTimeframe,
  priceTransactionAtTimestamp,
} from '@/lib/coingecko/ohlcvPricer';
import { OhlcvCandle } from '@/lib/coingecko/client';

describe('CoinGecko OHLCV Historical Pricer', () => {
  it('selects exact or nearest prior OHLCV candle and falls back to earliest if all are future', () => {
    const candles: OhlcvCandle[] = [
      [1700003600, 100, 105, 99, 102, 5000],
      [1700000000, 95, 98, 94, 97.5, 4200],
      [1700007200, 102, 110, 101, 108.25, 7100],
    ];

    const exact = findClosestCandle(candles, 1700003600);
    expect(exact).not.toBeNull();
    expect(exact!.priceUsd).toBe(102);
    expect(exact!.exactMatch).toBe(true);

    const prior = findClosestCandle(candles, 1700005000);
    expect(prior).not.toBeNull();
    expect(prior!.candleTimestampSec).toBe(1700003600);
    expect(prior!.priceUsd).toBe(102);
    expect(prior!.exactMatch).toBe(false);

    const earlierTarget = findClosestCandle(candles, 1699990000);
    expect(earlierTarget).not.toBeNull();
    expect(earlierTarget!.candleTimestampSec).toBe(1700000000);
    expect(earlierTarget!.priceUsd).toBe(97.5);
  });

  it('normalizes Solana native SOL mint to wrapped SOL for token & OHLCV endpoints', () => {
    expect(normalizeMintForCoinGecko('solana', SOLANA_NATIVE_MINT)).toBe(SOLANA_WRAPPED_MINT);
    expect(normalizeMintForCoinGecko('solana', 'sol')).toBe(SOLANA_WRAPPED_MINT);
    expect(normalizeMintForCoinGecko('base', '0x4200000000000000000000000000000000000006')).toBe(
      '0x4200000000000000000000000000000000000006'
    );
  });

  it('chooses appropriate OHLCV timeframes and deterministic cache buckets', () => {
    const now = 1765400000;
    expect(pickOhlcvTimeframe(now - 3600, now)).toBe('minute');
    expect(pickOhlcvTimeframe(now - 60 * 86400, now)).toBe('hour');
    expect(pickOhlcvTimeframe(now - 240 * 86400, now)).toBe('day');

    const bucketA = computeBeforeTimestampBucket(1765400520, 'minute');
    const bucketB = computeBeforeTimestampBucket(1765401200, 'minute');
    expect(bucketA).toBe(bucketB);
  });

  it('prices stablecoins deterministically and falls back cleanly without NaN when unpriced', async () => {
    const usdc = await priceTransactionAtTimestamp({
      network: 'solana',
      tokenAddress: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
      timestampUtc: '2026-06-01T12:00:00Z',
      currency: 'EUR',
      fxRates: { USD: 1, EUR: 0.92, GBP: 0.79, CAD: 1.4, AUD: 1.54, NGN: 1580 },
    });
    expect(usdc.unpriced).toBe(false);
    expect(usdc.priceUsd).toBe(1);
    expect(usdc.priceFiat).toBeCloseTo(0.92, 4);

    const unknown = await priceTransactionAtTimestamp({
      network: 'solana',
      tokenAddress: 'UnknownMint11111111111111111111111111111111',
      timestampUtc: '2026-06-01T12:00:00Z',
      impliedPriceUsd: null,
      currency: 'USD',
      fxRates: { USD: 1, EUR: 0.92, GBP: 0.79, CAD: 1.4, AUD: 1.54, NGN: 1580 },
    });
    expect(unknown.unpriced).toBe(true);
    expect(unknown.priceUsd).toBeNull();
  });

  it('parses CoinGecko mint/freeze authority flags accurately (no/none -> null, yes/pubkey -> active)', () => {
    expect(parseAuthorityFlag('no')).toBeNull();
    expect(parseAuthorityFlag('No')).toBeNull();
    expect(parseAuthorityFlag('none')).toBeNull();
    expect(parseAuthorityFlag(null)).toBeNull();
    expect(parseAuthorityFlag('')).toBeNull();
    expect(parseAuthorityFlag('yes')).toBe('yes');
    expect(parseAuthorityFlag('AuthPubkey11111')).toBe('AuthPubkey11111');
  });
});
