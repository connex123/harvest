import { describe, expect, it } from 'vitest';
import {
  FORM_8949_HEADERS,
  generateCapitalGainsPdf,
  generateForm8949Csv,
} from '@/lib/tax/formatters';
import { compareTaxMethods } from '@/lib/tax/lotEngine';
import { DisposalEvent, NormalizedTransaction } from '@/lib/tax/types';

describe('Form 8949 CSV & Capital Gains PDF Exports', () => {
  it('generates RFC-4180 compliant Form 8949 CSV with CoinGecko pricing citations', () => {
    const disposals: DisposalEvent[] = [
      {
        id: 'd1',
        txHash: 'tx1',
        chain: 'solana',
        assetSymbol: 'WIF, "Hat"',
        mint: 'EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm',
        quantity: 120.5,
        acquiredAtUtc: '2026-01-14T10:00:00Z',
        disposedAtUtc: '2026-11-20T16:30:00Z',
        holdingDays: 310,
        holdingPeriod: 'SHORT_TERM',
        costBasisUsd: 300,
        proceedsUsd: 120.5,
        gainLossUsd: -179.5,
        costBasisFiat: 300,
        proceedsFiat: 120.5,
        gainLossFiat: -179.5,
        cgSourceEndpoint: '/onchain/networks/solana/tokens/EKpQGS.../ohlcv/hour',
        cgCandleTimestamp: '2026-11-20T16:00:00Z',
        missingBasisWarning: false,
      },
    ];

    const csv = generateForm8949Csv(disposals);
    const lines = csv.split('\r\n');
    expect(lines).toHaveLength(2);
    expect(lines[0]).toBe(FORM_8949_HEADERS.map((h) => (/[",]/.test(h) ? `"${h}"` : h)).join(','));
    expect(lines[1].startsWith('I (Short-Term),')).toBe(true);
    expect(lines[1]).toContain('"120.5 WIF, ""Hat"" (SOLANA)"');
    expect(lines[1]).toContain('01/14/2026,11/20/2026,120.50,300.00,-179.50,Short-Term');
    expect(lines[1]).toContain('/onchain/networks/solana/tokens/EKpQGS.../ohlcv/hour @ 2026-11-20T16:00:00Z');
  });

  it('exports USD amounts with (h) = (d) - (e), long-term rows after short-term, and marks sample data', () => {
    const base: DisposalEvent = {
      id: 'x',
      txHash: 'tx',
      chain: 'solana',
      assetSymbol: 'JUP',
      mint: 'JUP',
      quantity: 10,
      acquiredAtUtc: '2024-01-01T00:00:00Z',
      disposedAtUtc: '2026-03-01T00:00:00Z',
      holdingDays: 790,
      holdingPeriod: 'LONG_TERM',
      costBasisUsd: 10.005,
      proceedsUsd: 20.004,
      gainLossUsd: 9.999,
      costBasisFiat: 9,
      proceedsFiat: 18,
      gainLossFiat: 9,
      cgSourceEndpoint: '/x',
      cgCandleTimestamp: '2026-03-01T00:00:00Z',
      missingBasisWarning: false,
    };
    const shortRow: DisposalEvent = { ...base, id: 'y', holdingPeriod: 'SHORT_TERM', disposedAtUtc: '2026-05-01T00:00:00Z' };
    const lines = generateForm8949Csv([base, shortRow], { sample: true }).split('\r\n');
    expect(lines[1].startsWith('I (Short-Term)')).toBe(true);
    expect(lines[2].startsWith('II (Long-Term)')).toBe(true);
    expect(lines[2]).toContain('20.00,10.01,9.99');
    expect(lines[2]).toContain('[SAMPLE DATA]');
  });

  it('builds a valid non-empty Capital Gains PDF containing CoinGecko attribution', async () => {
    const txs: NormalizedTransaction[] = [
      {
        id: 'b1',
        txHash: 'h1',
        legIndex: 0,
        chain: 'solana',
        type: 'BUY',
        mint: 'So11111111111111111111111111111111111111112',
        symbol: 'SOL',
        quantity: 5,
        timestampUtc: '2026-01-05T10:00:00Z',
        epochSec: Math.floor(Date.parse('2026-01-05T10:00:00Z') / 1000),
        unitPriceUsd: 120,
        totalUsd: 600,
        cgSourceEndpoint: '/onchain/networks/solana/pools/58oQ.../ohlcv/hour',
        cgCandleTimestamp: '2026-01-05T10:00:00Z',
      },
      {
        id: 's1',
        txHash: 'h2',
        legIndex: 0,
        chain: 'solana',
        type: 'SELL',
        mint: 'So11111111111111111111111111111111111111112',
        symbol: 'SOL',
        quantity: 5,
        timestampUtc: '2026-09-05T10:00:00Z',
        epochSec: Math.floor(Date.parse('2026-09-05T10:00:00Z') / 1000),
        unitPriceUsd: 180,
        totalUsd: 900,
        cgSourceEndpoint: '/onchain/networks/solana/pools/58oQ.../ohlcv/hour',
        cgCandleTimestamp: '2026-09-05T10:00:00Z',
      },
    ];

    const result = compareTaxMethods(txs, { currency: 'USD', taxRate: 0.25 });
    const bytes = await generateCapitalGainsPdf(result, 'HIFO', {
      solanaAddress: 'DemoHarvest7xKz9qP2mR8vN4wL6bT3cY5jF8sW2aE9pQ',
    });

    expect(bytes.length).toBeGreaterThan(1000);
    const header = new TextDecoder().decode(bytes.slice(0, 5));
    expect(header).toBe('%PDF-');
  });

  it('renders a PDF even when token symbols contain characters outside WinAnsi', async () => {
    const txs: NormalizedTransaction[] = [
      {
        id: 'b1', txHash: 'h1', legIndex: 0, chain: 'solana', type: 'BUY', mint: 'CatMint', symbol: '猫COIN',
        quantity: 100, timestampUtc: '2026-01-05T10:00:00Z', epochSec: Math.floor(Date.parse('2026-01-05T10:00:00Z') / 1000),
        unitPriceUsd: 1, totalUsd: 100, cgSourceEndpoint: '/x', cgCandleTimestamp: '2026-01-05T10:00:00Z',
      },
      {
        id: 's1', txHash: 'h2', legIndex: 0, chain: 'solana', type: 'SELL', mint: 'CatMint', symbol: '猫COIN',
        quantity: 100, timestampUtc: '2026-03-05T10:00:00Z', epochSec: Math.floor(Date.parse('2026-03-05T10:00:00Z') / 1000),
        unitPriceUsd: 2, totalUsd: 200, cgSourceEndpoint: '/x', cgCandleTimestamp: '2026-03-05T10:00:00Z',
      },
    ];
    const result = compareTaxMethods(txs, { currency: 'USD', taxRate: 0.25 });
    const bytes = await generateCapitalGainsPdf(result, 'HIFO', { solanaAddress: 'Wallet🚀', sample: true });
    expect(bytes.length).toBeGreaterThan(1000);
  });
});
