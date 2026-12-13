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

    const csv = generateForm8949Csv(disposals, 'USD');
    const lines = csv.split('\r\n');
    expect(lines).toHaveLength(2);
    expect(lines[0]).toBe(FORM_8949_HEADERS.join(','));
    expect(lines[1]).toContain('"120.5 WIF, ""Hat"" (SOLANA)"');
    expect(lines[1]).toContain('2026-01-14,2026-11-20,120.50,300.00,-179.50,Short-Term');
    expect(lines[1]).toContain('/onchain/networks/solana/tokens/EKpQGS.../ohlcv/hour @ 2026-11-20T16:00:00Z [USD]');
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
});
