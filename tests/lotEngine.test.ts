import { describe, expect, it } from 'vitest';
import {
  calculateTaxForMethod,
  compareTaxMethods,
  formatCurrencyAmount,
  formatTokenPrice,
  isLikelySpamSymbolOrName,
  normalizeWalletHistory,
  round2,
  simulatePostHarvestTax,
} from '@/lib/tax/lotEngine';
import { HarvestPosition, NormalizedTransaction } from '@/lib/tax/types';

function makeTx(
  overrides: Partial<NormalizedTransaction> & Pick<NormalizedTransaction, 'id' | 'type' | 'timestampUtc' | 'quantity'>
): NormalizedTransaction {
  return {
    txHash: overrides.txHash ?? `tx_${overrides.id}`,
    legIndex: overrides.legIndex ?? 0,
    chain: overrides.chain ?? 'solana',
    mint: overrides.mint ?? 'So11111111111111111111111111111111111111112',
    symbol: overrides.symbol ?? 'SOL',
    epochSec: Math.floor(Date.parse(overrides.timestampUtc) / 1000),
    unitPriceUsd: 100,
    totalUsd: overrides.quantity * 100,
    cgSourceEndpoint: '/onchain/networks/solana/tokens/So111.../ohlcv/hour',
    cgCandleTimestamp: overrides.timestampUtc,
    ...overrides,
  };
}

describe('Deterministic Tax-Lot Engine (FIFO / LIFO / HIFO)', () => {
  it('computes distinct deterministic gains across FIFO, LIFO, and HIFO with partial lot splits', () => {
    const txs: NormalizedTransaction[] = [
      makeTx({
        id: 'buy_1',
        type: 'BUY',
        timestampUtc: '2025-01-10T10:00:00Z',
        quantity: 10,
        unitPriceUsd: 50,
        totalUsd: 500,
      }),
      makeTx({
        id: 'buy_2',
        type: 'BUY',
        timestampUtc: '2026-02-01T10:00:00Z',
        quantity: 10,
        unitPriceUsd: 200,
        totalUsd: 2000,
      }),
      makeTx({
        id: 'buy_3',
        type: 'BUY',
        timestampUtc: '2026-04-01T10:00:00Z',
        quantity: 10,
        unitPriceUsd: 120,
        totalUsd: 1200,
      }),
      makeTx({
        id: 'sell_1',
        type: 'SELL',
        timestampUtc: '2026-08-15T10:00:00Z',
        quantity: 15,
        unitPriceUsd: 150,
        totalUsd: 2250,
      }),
    ];

    const result = compareTaxMethods(txs, {
      currency: 'USD',
      taxRate: 0.25,
    });

    // FIFO: 10 @ $50 + 5 @ $200 = $1,500 cost; proceeds $2,250 => +$750
    expect(result.methods.FIFO.totalCostBasisUsd).toBe(1500);
    expect(result.methods.FIFO.netGainLossUsd).toBe(750);
    expect(result.methods.FIFO.shortTermGainUsd).toBe(-250); // 5*(150-200)
    expect(result.methods.FIFO.longTermGainUsd).toBe(1000); // 10*(150-50)

    // LIFO: 10 @ $120 + 5 @ $200 = $2,200 cost; proceeds $2,250 => +$50
    expect(result.methods.LIFO.totalCostBasisUsd).toBe(2200);
    expect(result.methods.LIFO.netGainLossUsd).toBe(50);

    // HIFO: 10 @ $200 + 5 @ $120 = $2,600 cost; proceeds $2,250 => -$350
    expect(result.methods.HIFO.totalCostBasisUsd).toBe(2600);
    expect(result.methods.HIFO.netGainLossUsd).toBe(-350);

    expect(result.optimalMethod).toBe('HIFO');
    expect(result.gainReductionVsFifoFiat).toBe(1100);
    expect(result.estimatedTaxSavingsFiat).toBe(187.5);
  });

  it('classifies holding periods strictly around the 365-day boundary', () => {
    const txs: NormalizedTransaction[] = [
      makeTx({
        id: 'buy_exact_365',
        type: 'BUY',
        timestampUtc: '2025-06-01T00:00:00Z',
        quantity: 2,
        unitPriceUsd: 100,
      }),
      makeTx({
        id: 'sell_exact_365',
        type: 'SELL',
        timestampUtc: '2026-06-01T00:00:00Z', // exactly 365 days => SHORT_TERM
        quantity: 1,
        unitPriceUsd: 140,
      }),
      makeTx({
        id: 'sell_366',
        type: 'SELL',
        timestampUtc: '2026-06-02T00:00:01Z', // > 365 days => LONG_TERM
        quantity: 1,
        unitPriceUsd: 140,
      }),
    ];

    const fifo = calculateTaxForMethod(txs, 'FIFO');
    expect(fifo.disposals).toHaveLength(2);
    expect(fifo.disposals[0].holdingPeriod).toBe('SHORT_TERM');
    expect(fifo.disposals[1].holdingPeriod).toBe('LONG_TERM');
  });

  it('handles missing cost basis without NaN and deduplicates trade/transfer pairs', () => {
    const normalized = normalizeWalletHistory({
      chain: 'solana',
      trades: [
        {
          id: 'tr_1',
          txHash: 'hash_abc',
          blockTimestamp: '2026-05-01T12:00:00Z',
          poolAddress: 'pool_1',
          poolDex: 'raydium',
          kind: 'buy',
          volumeInUsd: 500,
          fromTokenAddress: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
          toTokenAddress: 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN',
          fromTokenAmount: 500,
          toTokenAmount: 1000,
          fromTokenPriceUsd: 1,
          toTokenPriceUsd: 0.5,
          fromTokenSymbol: 'USDC',
          toTokenSymbol: 'JUP',
        },
      ],
      transfers: [
        // Duplicate transfer leg for the exact same trade hash should be deduplicated
        {
          id: 'xfer_dup',
          txHash: 'hash_abc',
          blockTimestamp: '2026-05-01T12:00:00Z',
          direction: 'in',
          tokenAddress: 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN',
          amount: 1000,
          name: 'Jupiter',
          symbol: 'JUP',
          decimals: 6,
        },
        // Spam airdrop pattern should be flagged
        {
          id: 'xfer_spam',
          txHash: 'hash_spam',
          blockTimestamp: '2026-05-02T12:00:00Z',
          direction: 'in',
          tokenAddress: 'Spam111',
          amount: 9999,
          name: 'Claim Voucher free.io',
          symbol: 'CLAIM.IO',
          decimals: 6,
        },
      ],
    });

    // Only the 2 trade legs + 1 spam transfer remain (dup transfer skipped)
    expect(normalized.filter((t) => !t.isDustOrSpam)).toHaveLength(2);
    expect(normalized.filter((t) => t.isDustOrSpam)).toHaveLength(1);

    // Stablecoin USDC missing prior lot uses $1 peg (0 gain instead of inflated $500 gain)
    const summary = calculateTaxForMethod(normalized, 'FIFO');
    expect(Number.isNaN(summary.netGainLossUsd)).toBe(false);
    expect(summary.netGainLossUsd).toBe(0);
    expect(summary.openLots).toHaveLength(1);
    expect(summary.openLots[0].symbol).toBe('JUP');
  });

  it('simulates post-harvest tax reduction accurately in fiat currency', () => {
    const txs: NormalizedTransaction[] = [
      makeTx({
        id: 'b1',
        type: 'BUY',
        timestampUtc: '2026-01-05T00:00:00Z',
        quantity: 10,
        unitPriceUsd: 100,
      }),
      makeTx({
        id: 's1',
        type: 'SELL',
        timestampUtc: '2026-07-05T00:00:00Z',
        quantity: 10,
        unitPriceUsd: 300,
      }),
    ];

    const taxResult = compareTaxMethods(txs, {
      currency: 'EUR',
      fxRate: 0.9,
      taxRate: 0.25,
    });

    const mockHarvest: HarvestPosition[] = [
      {
        mint: 'WIF',
        symbol: 'WIF',
        name: 'dogwifhat',
        logoUrl: null,
        decimals: 6,
        balance: 500,
        balanceAtomic: '500000000',
        currentPriceUsd: 1,
        currentValueUsd: 500,
        avgCostUsd: 3,
        costBasisUsd: 1500,
        unrealizedPnlUsd: -1000,
        unrealizedPnlFiat: -900,
        estimatedTaxSavingsFiat: 225,
        topPoolAddress: 'pool',
        topPoolReserveUsd: 1_000_000,
        totalReserveUsd: 1_000_000,
        gtScore: 88,
        mintAuthority: null,
        freezeAuthority: null,
        status: 'READY_TO_HARVEST',
        statusReason: 'Ready',
        safetyFlags: {
          mintRenounced: true,
          freezeRenounced: true,
          liquidPool: true,
          healthyGtScore: true,
        },
        cgSourceEndpoint: '/onchain/networks/solana/tokens/WIF',
      },
    ];

    const projection = simulatePostHarvestTax(taxResult, mockHarvest, 'HIFO', 0.25);
    expect(projection.baselineNetGainFiat).toBe(1800);
    expect(projection.projectedNetGainFiat).toBe(900);
    expect(projection.baselineTaxFiat).toBe(450);
    expect(projection.projectedTaxFiat).toBe(225);
    expect(projection.projectedTaxSavingsFiat).toBe(225);
  });

  it('consolidates native SOL transfers and wrapped SOL DEX trades into a single lot queue', () => {
    const normalized = normalizeWalletHistory({
      chain: 'solana',
      trades: [
        {
          id: 't_sol_sell',
          txHash: 'hash_sol_swap',
          blockTimestamp: '2026-08-01T12:00:00Z',
          poolAddress: 'pool_sol',
          poolDex: 'raydium',
          kind: 'sell',
          volumeInUsd: 300,
          fromTokenAddress: 'So11111111111111111111111111111111111111112',
          toTokenAddress: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
          fromTokenAmount: 2,
          toTokenAmount: 300,
          fromTokenPriceUsd: 150,
          toTokenPriceUsd: 1,
          fromTokenSymbol: null,
          toTokenSymbol: null,
        },
      ],
      transfers: [
        {
          id: 'tr_sol_in',
          txHash: 'hash_sol_deposit',
          blockTimestamp: '2026-02-01T12:00:00Z',
          direction: 'in',
          tokenAddress: '11111111111111111111111111111111',
          amount: 5,
          name: 'Solana',
          symbol: 'SOL',
          decimals: 9,
        },
      ],
    });

    // Hydrate transfer cost basis on normalized SOL lot
    const transferIn = normalized.find((t) => t.type === 'TRANSFER_IN')!;
    expect(transferIn.mint).toBe('So11111111111111111111111111111111111111112');
    transferIn.unitPriceUsd = 100;
    transferIn.totalUsd = 500;
    transferIn.unpriced = false;

    const fifo = calculateTaxForMethod(normalized, 'FIFO');
    expect(fifo.disposals).toHaveLength(1);
    // Basis of transferred-in tokens can't be known for sure (self-transfer vs airdrop), so it is flagged for review
    expect(fifo.disposals[0].missingBasisWarning).toBe(true);
    expect(fifo.disposals[0].costBasisUsd).toBe(200);
    expect(fifo.disposals[0].proceedsUsd).toBe(300);
    expect(fifo.disposals[0].gainLossUsd).toBe(100);
    expect(fifo.openLots).toHaveLength(2); // 3 SOL remaining + 300 USDC
  });

  it('normalizes -0, formats negative currency cleanly without space, filters micro-dust, and computes carryforward', () => {
    expect(Object.is(round2(-0.0001), 0)).toBe(true);
    expect(formatCurrencyAmount(-0.001, 'USD')).toBe('$0.00');
    expect(formatCurrencyAmount(-1240.5, 'USD')).toBe('-$1,240.50');
    expect(formatTokenPrice(3120, 'EUR', 0.9)).toBe('€2,808.00');
    expect(isLikelySpamSymbolOrName('AIR-DROP', 'AIR-DROP Token')).toBe(true);

    const txs: NormalizedTransaction[] = [
      makeTx({
        id: 'dust_buy',
        type: 'BUY',
        mint: 'DustMint111',
        symbol: 'DUST',
        timestampUtc: '2026-01-01T00:00:00Z',
        quantity: 0.0001,
        unitPriceUsd: 50,
      }),
      makeTx({
        id: 'dust_sell',
        type: 'SELL',
        mint: 'DustMint111',
        symbol: 'DUST',
        timestampUtc: '2026-02-01T00:00:00Z',
        quantity: 0.0001,
        unitPriceUsd: 55, // ~$0.0055 proceeds (< $0.05 dust filter)
      }),
      makeTx({
        id: 'loss_buy',
        type: 'BUY',
        timestampUtc: '2026-01-02T00:00:00Z',
        quantity: 100,
        unitPriceUsd: 100,
      }),
      makeTx({
        id: 'loss_sell',
        type: 'SELL',
        timestampUtc: '2026-06-02T00:00:00Z',
        quantity: 100,
        unitPriceUsd: 45, // -$5,500 loss -> $3,000 ordinary offset + $2,500 carryforward
      }),
    ];

    const res = compareTaxMethods(txs, { currency: 'USD', taxRate: 0.25 });
    expect(res.methods.HIFO.filteredDustDisposalsCount).toBe(1);
    expect(res.methods.HIFO.disposalsCount).toBe(1);
    expect(res.methods.HIFO.netGainLossFiat).toBe(-5500);
    expect(res.methods.HIFO.ordinaryIncomeOffsetFiat).toBe(3000);
    expect(res.methods.HIFO.lossCarryforwardFiat).toBe(2500);
    expect(res.savingsExplanation).toContain('$0 crypto tax owed');
  });

  it('reports only disposals inside the tax year but still consumes earlier lots', () => {
    const txs: NormalizedTransaction[] = [
      makeTx({ id: 'b1', type: 'BUY', timestampUtc: '2025-01-05T00:00:00Z', quantity: 10, unitPriceUsd: 50 }),
      makeTx({ id: 'b2', type: 'BUY', timestampUtc: '2025-03-05T00:00:00Z', quantity: 10, unitPriceUsd: 80 }),
      // 2025 sale: consumes the $50 lot under FIFO but is not a 2026 event
      makeTx({ id: 's2025', type: 'SELL', timestampUtc: '2025-06-01T00:00:00Z', quantity: 10, unitPriceUsd: 200 }),
      makeTx({ id: 's2026', type: 'SELL', timestampUtc: '2026-04-01T00:00:00Z', quantity: 10, unitPriceUsd: 100 }),
    ];
    const fifo = calculateTaxForMethod(txs, 'FIFO', { taxYear: 2026 });
    expect(fifo.disposals).toHaveLength(1);
    expect(fifo.otherYearDisposalsCount).toBe(1);
    expect(fifo.disposals[0].costBasisUsd).toBe(800);
    expect(fifo.netGainLossUsd).toBe(200);
  });

  it('treats transfers out as non-taxable moves that carry lots away', () => {
    const txs: NormalizedTransaction[] = [
      makeTx({ id: 'b1', type: 'BUY', timestampUtc: '2026-01-05T00:00:00Z', quantity: 10, unitPriceUsd: 50 }),
      makeTx({ id: 'out', type: 'TRANSFER_OUT', timestampUtc: '2026-02-05T00:00:00Z', quantity: 4, unitPriceUsd: 300 }),
      makeTx({ id: 's1', type: 'SELL', timestampUtc: '2026-03-05T00:00:00Z', quantity: 6, unitPriceUsd: 60 }),
    ];
    const fifo = calculateTaxForMethod(txs, 'FIFO', { taxYear: 2026 });
    expect(fifo.transfersOutCount).toBe(1);
    expect(fifo.disposals).toHaveLength(1);
    expect(fifo.netGainLossUsd).toBe(60);
    expect(fifo.openLots).toHaveLength(0);
  });

  it('excludes unpriced sales from totals instead of inventing a $0-proceeds loss', () => {
    const txs: NormalizedTransaction[] = [
      makeTx({ id: 'b1', type: 'BUY', mint: 'MemeMint', symbol: 'MEME', timestampUtc: '2026-01-05T00:00:00Z', quantity: 1000, unitPriceUsd: 2 }),
      makeTx({
        id: 's1',
        type: 'SELL',
        mint: 'MemeMint',
        symbol: 'MEME',
        timestampUtc: '2026-03-05T00:00:00Z',
        quantity: 1000,
        unitPriceUsd: null,
        totalUsd: null,
        unpriced: true,
      }),
    ];
    const fifo = calculateTaxForMethod(txs, 'FIFO', { taxYear: 2026 });
    expect(fifo.unpricedDisposalsCount).toBe(1);
    expect(fifo.disposals).toHaveLength(0);
    expect(fifo.netGainLossUsd).toBe(0);
    expect(fifo.openLots).toHaveLength(0);
  });
});
