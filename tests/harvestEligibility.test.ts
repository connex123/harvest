import { describe, expect, it } from 'vitest';
import {
  SOLANA_NATIVE_MINT,
  SOLANA_USDC_MINT,
} from '@/lib/coingecko/client';
import {
  evaluateHarvestCandidate,
  partitionHarvestCandidates,
  toAtomicAmountString,
} from '@/lib/harvest/eligibility';

describe('Harvest Eligibility & Rug Guard', () => {
  it('marks liquid, high-GT-score loss tokens as READY_TO_HARVEST', () => {
    const res = evaluateHarvestCandidate(
      {
        mint: 'EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm',
        symbol: 'WIF',
        name: 'dogwifhat',
        decimals: 6,
        balance: 500,
        currentPriceUsd: 0.8,
        avgCostUsd: 2.0,
        topPoolReserveUsd: 1_200_000,
        gtScore: 85,
        mintAuthority: null,
        freezeAuthority: null,
      },
      { currency: 'USD', fxRate: 1, taxRate: 0.25 }
    );

    expect(res).not.toBeNull();
    expect(res!.status).toBe('READY_TO_HARVEST');
    expect(res!.unrealizedPnlUsd).toBe(-600);
    expect(res!.estimatedTaxSavingsFiat).toBe(150);
    expect(res!.balanceAtomic).toBe('500000000');
    expect(res!.safetyFlags.mintRenounced).toBe(true);
    expect(res!.safetyFlags.freezeRenounced).toBe(true);
  });

  it('skips illiquid rugs (< $10,000 reserve) and low GT score (< 40) tokens cleanly', () => {
    const { readyToHarvest, illiquidSkipped } = partitionHarvestCandidates(
      [
        {
          mint: 'LowLiqMint',
          symbol: 'DEAD',
          name: 'Dead Pool Coin',
          decimals: 6,
          balance: 10000,
          currentPriceUsd: 0.01,
          avgCostUsd: 0.1,
          topPoolReserveUsd: 4500, // < 10,000
          gtScore: 65,
        },
        {
          mint: 'LowGtMint',
          symbol: 'RUG',
          name: 'Rug Token',
          decimals: 6,
          balance: 10000,
          currentPriceUsd: 0.01,
          avgCostUsd: 0.1,
          topPoolReserveUsd: 25000,
          gtScore: 22, // < 40
          mintAuthority: 'MintAuth111',
        },
        {
          mint: 'DustOutMint',
          symbol: 'DUST',
          name: 'Dust Token',
          decimals: 6,
          balance: 100,
          currentPriceUsd: 0.005, // $0.50 output <= $1.00
          avgCostUsd: 1.0,
          topPoolReserveUsd: 50000,
          gtScore: 70,
        },
        {
          mint: SOLANA_USDC_MINT,
          symbol: 'USDC',
          name: 'USD Coin',
          decimals: 6,
          balance: 1000,
          currentPriceUsd: 0.99,
          avgCostUsd: 1.0,
          topPoolReserveUsd: 500_000_000,
          gtScore: 99,
        },
      ],
      { taxRate: 0.25 }
    );

    expect(readyToHarvest).toHaveLength(0);
    expect(illiquidSkipped).toHaveLength(3);
    expect(illiquidSkipped[0].statusReason.toLowerCase()).toContain('skipped');
  });

  it('protects 0.05 SOL gas reserve when evaluating native SOL losses', () => {
    const res = evaluateHarvestCandidate({
      mint: SOLANA_NATIVE_MINT,
      symbol: 'SOL',
      name: 'Solana',
      decimals: 9,
      balance: 1.05,
      currentPriceUsd: 140,
      avgCostUsd: 220,
      topPoolReserveUsd: 90_000_000,
      gtScore: 98,
    });

    expect(res).not.toBeNull();
    expect(res!.balance).toBeCloseTo(1.0, 6);
    expect(res!.balanceAtomic).toBe(toAtomicAmountString(1.0, 9));
  });
});
