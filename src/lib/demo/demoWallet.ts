import {
  getDefaultFxRates,
  getFiatFxRates,
  getSimpleTokenPrices,
  getTokenMarketProfile,
  getTokensMulti,
  hasCoinGeckoApiKey,
  normalizeMintForCoinGecko,
} from '@/lib/coingecko/client';
import {
  DEMO_BASE_ADDRESS,
  DEMO_MINTS,
  DEMO_SOLANA_ADDRESS,
} from '@/lib/constants';
import {
  HarvestCandidateInput,
  partitionHarvestCandidates,
} from '@/lib/harvest/eligibility';
import { compareTaxMethods } from '@/lib/tax/lotEngine';
import {
  FxRates,
  NormalizedTransaction,
  SupportedCurrency,
  WalletHoldingView,
  WalletSyncPayload,
} from '@/lib/tax/types';

export { DEMO_BASE_ADDRESS, DEMO_MINTS, DEMO_SOLANA_ADDRESS };

const FALLBACK_DEMO_PRICES: Record<
  string,
  { priceUsd: number; change24hPct: number; reserveUsd: number; logoUrl: string | null }
> = {
  [DEMO_MINTS.SOL]: {
    priceUsd: 168.4,
    change24hPct: -3.2,
    reserveUsd: 124_000_000,
    logoUrl: 'https://assets.coingecko.com/coins/images/4128/standard/solana.png',
  },
  [DEMO_MINTS.USDC]: {
    priceUsd: 1.0,
    change24hPct: 0.0,
    reserveUsd: 480_000_000,
    logoUrl: 'https://assets.coingecko.com/coins/images/6319/standard/usdc.png',
  },
  [DEMO_MINTS.JUP]: {
    priceUsd: 0.62,
    change24hPct: -4.8,
    reserveUsd: 18_400_000,
    logoUrl: 'https://assets.coingecko.com/coins/images/34188/standard/jup.png',
  },
  [DEMO_MINTS.WIF]: {
    priceUsd: 0.84,
    change24hPct: -6.1,
    reserveUsd: 12_500_000,
    logoUrl: 'https://assets.coingecko.com/coins/images/33566/standard/dogwifhat.jpg',
  },
  [DEMO_MINTS.PYTH]: {
    priceUsd: 0.19,
    change24hPct: -2.9,
    reserveUsd: 6_200_000,
    logoUrl: 'https://assets.coingecko.com/coins/images/31924/standard/pyth.png',
  },
  [DEMO_MINTS.BONK]: {
    priceUsd: 0.000016,
    change24hPct: -5.4,
    reserveUsd: 14_200_000,
    logoUrl: 'https://assets.coingecko.com/coins/images/28600/standard/bonk.jpg',
  },
  [DEMO_MINTS.JTO]: {
    priceUsd: 1.72,
    change24hPct: 2.4,
    reserveUsd: 5_400_000,
    logoUrl: 'https://assets.coingecko.com/coins/images/33228/standard/jto.png',
  },
  [DEMO_MINTS.NVDAX]: {
    priceUsd: 138.5,
    change24hPct: 1.15,
    reserveUsd: 2_850_000,
    logoUrl: null,
  },
  [DEMO_MINTS.BASE_ETH]: {
    priceUsd: 3120,
    change24hPct: 1.4,
    reserveUsd: 95_000_000,
    logoUrl: 'https://assets.coingecko.com/coins/images/279/standard/ethereum.png',
  },
};

function buildDemoTransactions(): NormalizedTransaction[] {
  const txs: NormalizedTransaction[] = [
    // SOL 3-lot setup so FIFO, LIFO, and HIFO produce 3 clearly distinct tax outcomes:
    // Oldest low lot ($64), middle highest lot ($228), newest medium lot ($132)
    {
      id: 'demo_sol_buy_2025_lt',
      txHash: '5xDemoSolLtBuy2025',
      legIndex: 0,
      chain: 'solana',
      type: 'BUY',
      mint: DEMO_MINTS.SOL,
      symbol: 'SOL',
      name: 'Solana',
      decimals: 9,
      quantity: 40,
      timestampUtc: '2025-04-12T14:20:00Z',
      epochSec: Math.floor(Date.parse('2025-04-12T14:20:00Z') / 1000),
      poolAddress: '58oQChx4yWmvKdwLLZzBi4ChoCc2fqCUWBkwMihLYQo2',
      unitPriceUsd: 64.0,
      totalUsd: 2560.0,
      cgSourceEndpoint: '/onchain/networks/solana/pools/58oQChx4yWmv/ohlcv/hour',
      cgCandleTimestamp: '2025-04-12T14:00:00Z',
    },
    {
      id: 'demo_sol_buy_2026_high',
      txHash: '5xDemoSolHighBuy2026',
      legIndex: 0,
      chain: 'solana',
      type: 'BUY',
      mint: DEMO_MINTS.SOL,
      symbol: 'SOL',
      name: 'Solana',
      decimals: 9,
      quantity: 35,
      timestampUtc: '2026-01-24T17:10:00Z',
      epochSec: Math.floor(Date.parse('2026-01-24T17:10:00Z') / 1000),
      poolAddress: '58oQChx4yWmvKdwLLZzBi4ChoCc2fqCUWBkwMihLYQo2',
      unitPriceUsd: 228.0,
      totalUsd: 7980.0,
      cgSourceEndpoint: '/onchain/networks/solana/pools/58oQChx4yWmv/ohlcv/hour',
      cgCandleTimestamp: '2026-01-24T17:00:00Z',
    },
    {
      id: 'demo_sol_buy_2026_mid',
      txHash: '5xDemoSolMidBuy2026',
      legIndex: 0,
      chain: 'solana',
      type: 'BUY',
      mint: DEMO_MINTS.SOL,
      symbol: 'SOL',
      name: 'Solana',
      decimals: 9,
      quantity: 25,
      timestampUtc: '2026-05-18T12:15:00Z',
      epochSec: Math.floor(Date.parse('2026-05-18T12:15:00Z') / 1000),
      poolAddress: '58oQChx4yWmvKdwLLZzBi4ChoCc2fqCUWBkwMihLYQo2',
      unitPriceUsd: 132.0,
      totalUsd: 3300.0,
      cgSourceEndpoint: '/onchain/networks/solana/pools/58oQChx4yWmv/ohlcv/hour',
      cgCandleTimestamp: '2026-05-18T12:00:00Z',
    },
    {
      id: 'demo_sol_sell_2026_rally',
      txHash: '5xDemoSolSell2026',
      legIndex: 0,
      chain: 'solana',
      type: 'SELL',
      mint: DEMO_MINTS.SOL,
      symbol: 'SOL',
      name: 'Solana',
      decimals: 9,
      quantity: 35,
      timestampUtc: '2026-08-19T11:35:00Z',
      epochSec: Math.floor(Date.parse('2026-08-19T11:35:00Z') / 1000),
      poolAddress: '58oQChx4yWmvKdwLLZzBi4ChoCc2fqCUWBkwMihLYQo2',
      unitPriceUsd: 196.0,
      totalUsd: 6860.0,
      cgSourceEndpoint: '/onchain/networks/solana/pools/58oQChx4yWmv/ohlcv/hour',
      cgCandleTimestamp: '2026-08-19T11:00:00Z',
    },
    // Long-tail tokenized equity on Solana (NVDAx) — profitable swing (+$3,840)
    {
      id: 'demo_nvdax_buy_2026',
      txHash: '4nDemoNvdaxBuy2026',
      legIndex: 0,
      chain: 'solana',
      type: 'BUY',
      mint: DEMO_MINTS.NVDAX,
      symbol: 'NVDAX',
      name: 'NVIDIA xStock (Solana RWA)',
      decimals: 8,
      quantity: 60,
      timestampUtc: '2026-02-10T15:05:00Z',
      epochSec: Math.floor(Date.parse('2026-02-10T15:05:00Z') / 1000),
      unitPriceUsd: 108.0,
      totalUsd: 6480.0,
      cgSourceEndpoint: `/onchain/networks/solana/tokens/${DEMO_MINTS.NVDAX.slice(0, 12)}.../ohlcv/hour`,
      cgCandleTimestamp: '2026-02-10T15:00:00Z',
    },
    {
      id: 'demo_nvdax_sell_2026',
      txHash: '4nDemoNvdaxSell2026',
      legIndex: 0,
      chain: 'solana',
      type: 'SELL',
      mint: DEMO_MINTS.NVDAX,
      symbol: 'NVDAX',
      name: 'NVIDIA xStock (Solana RWA)',
      decimals: 8,
      quantity: 48,
      timestampUtc: '2026-09-12T16:40:00Z',
      epochSec: Math.floor(Date.parse('2026-09-12T16:40:00Z') / 1000),
      unitPriceUsd: 188.0,
      totalUsd: 9024.0,
      cgSourceEndpoint: `/onchain/networks/solana/tokens/${DEMO_MINTS.NVDAX.slice(0, 12)}.../ohlcv/hour`,
      cgCandleTimestamp: '2026-09-12T16:00:00Z',
    },
    // JTO Long-Term profit disposal (+$5,610)
    {
      id: 'demo_jto_buy_2025',
      txHash: '3jDemoJtoBuy2025',
      legIndex: 0,
      chain: 'solana',
      type: 'BUY',
      mint: DEMO_MINTS.JTO,
      symbol: 'JTO',
      name: 'Jito',
      decimals: 9,
      quantity: 4000,
      timestampUtc: '2025-05-10T09:15:00Z',
      epochSec: Math.floor(Date.parse('2025-05-10T09:15:00Z') / 1000),
      unitPriceUsd: 1.2,
      totalUsd: 4800.0,
      cgSourceEndpoint: `/onchain/networks/solana/tokens/${DEMO_MINTS.JTO.slice(0, 12)}.../ohlcv/hour`,
      cgCandleTimestamp: '2025-05-10T09:00:00Z',
    },
    {
      id: 'demo_jto_sell_2026',
      txHash: '3jDemoJtoSell2026',
      legIndex: 0,
      chain: 'solana',
      type: 'SELL',
      mint: DEMO_MINTS.JTO,
      symbol: 'JTO',
      name: 'Jito',
      decimals: 9,
      quantity: 3400,
      timestampUtc: '2026-07-22T18:05:00Z',
      epochSec: Math.floor(Date.parse('2026-07-22T18:05:00Z') / 1000),
      unitPriceUsd: 2.85,
      totalUsd: 9690.0,
      cgSourceEndpoint: `/onchain/networks/solana/tokens/${DEMO_MINTS.JTO.slice(0, 12)}.../ohlcv/hour`,
      cgCandleTimestamp: '2026-07-22T18:00:00Z',
    },
    // Base EVM cross-chain ETH 3-lot activity
    {
      id: 'demo_base_eth_buy_lt',
      txHash: '0xDemoBaseEthBuy1',
      legIndex: 0,
      chain: 'base',
      type: 'BUY',
      mint: DEMO_MINTS.BASE_ETH,
      symbol: 'ETH',
      name: 'Ethereum (Base)',
      decimals: 18,
      quantity: 2.0,
      timestampUtc: '2025-07-08T10:00:00Z',
      epochSec: Math.floor(Date.parse('2025-07-08T10:00:00Z') / 1000),
      unitPriceUsd: 2200,
      totalUsd: 4400,
      cgSourceEndpoint: `/onchain/networks/base/tokens/${DEMO_MINTS.BASE_ETH.slice(0, 12)}.../ohlcv/hour`,
      cgCandleTimestamp: '2025-07-08T10:00:00Z',
    },
    {
      id: 'demo_base_eth_buy_high',
      txHash: '0xDemoBaseEthBuy2',
      legIndex: 0,
      chain: 'base',
      type: 'BUY',
      mint: DEMO_MINTS.BASE_ETH,
      symbol: 'ETH',
      name: 'Ethereum (Base)',
      decimals: 18,
      quantity: 1.5,
      timestampUtc: '2026-01-18T12:00:00Z',
      epochSec: Math.floor(Date.parse('2026-01-18T12:00:00Z') / 1000),
      unitPriceUsd: 3850,
      totalUsd: 5775,
      cgSourceEndpoint: `/onchain/networks/base/tokens/${DEMO_MINTS.BASE_ETH.slice(0, 12)}.../ohlcv/hour`,
      cgCandleTimestamp: '2026-01-18T12:00:00Z',
    },
    {
      id: 'demo_base_eth_buy_mid',
      txHash: '0xDemoBaseEthBuy3',
      legIndex: 0,
      chain: 'base',
      type: 'BUY',
      mint: DEMO_MINTS.BASE_ETH,
      symbol: 'ETH',
      name: 'Ethereum (Base)',
      decimals: 18,
      quantity: 1.5,
      timestampUtc: '2026-04-14T15:30:00Z',
      epochSec: Math.floor(Date.parse('2026-04-14T15:30:00Z') / 1000),
      unitPriceUsd: 2950,
      totalUsd: 4425,
      cgSourceEndpoint: `/onchain/networks/base/tokens/${DEMO_MINTS.BASE_ETH.slice(0, 12)}.../ohlcv/hour`,
      cgCandleTimestamp: '2026-04-14T15:00:00Z',
    },
    {
      id: 'demo_base_eth_sell_2026',
      txHash: '0xDemoBaseEthSell',
      legIndex: 0,
      chain: 'base',
      type: 'SELL',
      mint: DEMO_MINTS.BASE_ETH,
      symbol: 'ETH',
      name: 'Ethereum (Base)',
      decimals: 18,
      quantity: 1.5,
      timestampUtc: '2026-10-03T13:20:00Z',
      epochSec: Math.floor(Date.parse('2026-10-03T13:20:00Z') / 1000),
      unitPriceUsd: 3350,
      totalUsd: 5025,
      cgSourceEndpoint: `/onchain/networks/base/tokens/${DEMO_MINTS.BASE_ETH.slice(0, 12)}.../ohlcv/hour`,
      cgCandleTimestamp: '2026-10-03T13:00:00Z',
    },
    // Open losing positions calibrated so total harvestable losses (~$5,600) cleanly slash the $7,580 HIFO gain
    {
      id: 'demo_wif_buy_loss',
      txHash: '6wDemoWifBuy2026',
      legIndex: 0,
      chain: 'solana',
      type: 'BUY',
      mint: DEMO_MINTS.WIF,
      symbol: 'WIF',
      name: 'dogwifhat',
      decimals: 6,
      quantity: 1400,
      timestampUtc: '2026-02-18T19:45:00Z',
      epochSec: Math.floor(Date.parse('2026-02-18T19:45:00Z') / 1000),
      unitPriceUsd: 1.32,
      totalUsd: 1848.0,
      cgSourceEndpoint: `/onchain/networks/solana/tokens/${DEMO_MINTS.WIF.slice(0, 12)}.../ohlcv/hour`,
      cgCandleTimestamp: '2026-02-18T19:00:00Z',
    },
    {
      id: 'demo_jup_buy_loss',
      txHash: '6jDemoJupBuy2026',
      legIndex: 0,
      chain: 'solana',
      type: 'BUY',
      mint: DEMO_MINTS.JUP,
      symbol: 'JUP',
      name: 'Jupiter',
      decimals: 6,
      quantity: 2200,
      timestampUtc: '2026-04-02T11:25:00Z',
      epochSec: Math.floor(Date.parse('2026-04-02T11:25:00Z') / 1000),
      unitPriceUsd: 0.96,
      totalUsd: 2112.0,
      cgSourceEndpoint: `/onchain/networks/solana/tokens/${DEMO_MINTS.JUP.slice(0, 12)}.../ohlcv/hour`,
      cgCandleTimestamp: '2026-04-02T11:00:00Z',
    },
    {
      id: 'demo_pyth_buy_loss',
      txHash: '6pDemoPythBuy2026',
      legIndex: 0,
      chain: 'solana',
      type: 'BUY',
      mint: DEMO_MINTS.PYTH,
      symbol: 'PYTH',
      name: 'Pyth Network',
      decimals: 6,
      quantity: 5200,
      timestampUtc: '2026-03-17T08:50:00Z',
      epochSec: Math.floor(Date.parse('2026-03-17T08:50:00Z') / 1000),
      unitPriceUsd: 0.28,
      totalUsd: 1456.0,
      cgSourceEndpoint: `/onchain/networks/solana/tokens/${DEMO_MINTS.PYTH.slice(0, 12)}.../ohlcv/hour`,
      cgCandleTimestamp: '2026-03-17T08:00:00Z',
    },
    {
      id: 'demo_bonk_buy_loss',
      txHash: '6bDemoBonkBuy2026',
      legIndex: 0,
      chain: 'solana',
      type: 'BUY',
      mint: DEMO_MINTS.BONK,
      symbol: 'BONK',
      name: 'Bonk',
      decimals: 5,
      quantity: 48_000_000,
      timestampUtc: '2026-05-09T21:10:00Z',
      epochSec: Math.floor(Date.parse('2026-05-09T21:10:00Z') / 1000),
      unitPriceUsd: 0.000028,
      totalUsd: 1344.0,
      cgSourceEndpoint: `/onchain/networks/solana/tokens/${DEMO_MINTS.BONK.slice(0, 12)}.../ohlcv/hour`,
      cgCandleTimestamp: '2026-05-09T21:00:00Z',
    },
    // Spam dust airdrop filtered automatically
    {
      id: 'demo_spam_airdrop',
      txHash: '9zSpamAirdrop',
      legIndex: 2,
      chain: 'solana',
      type: 'TRANSFER_IN',
      mint: 'SpamDrop11111111111111111111111111111111111',
      symbol: 'CLAIM-SOL.IO',
      name: 'Free Voucher claim-sol.io',
      decimals: 6,
      quantity: 5000,
      timestampUtc: '2026-09-01T04:00:00Z',
      epochSec: Math.floor(Date.parse('2026-09-01T04:00:00Z') / 1000),
      unitPriceUsd: null,
      totalUsd: null,
      cgSourceEndpoint: '/onchain/networks/solana/wallets/Demo...E9pQ/transfers',
      cgCandleTimestamp: '2026-09-01T04:00:00Z',
      unpriced: true,
      isDustOrSpam: true,
      dustReason: 'Spam / promotional airdrop pattern filtered',
    },
  ];

  return txs;
}

export async function buildInteractiveDemoPayload(options: {
  currency?: SupportedCurrency;
  taxRate?: number;
  includeEvm?: boolean;
} = {}): Promise<WalletSyncPayload> {
  const currency: SupportedCurrency = options.currency ?? 'USD';
  const taxRate = options.taxRate ?? 0.25;
  const includeEvm = options.includeEvm ?? true;

  let fxRates: FxRates = getDefaultFxRates();
  const livePricesByMint: Record<
    string,
    { priceUsd: number; change24hPct: number | null; reserveUsd: number; logoUrl: string | null }
  > = { ...FALLBACK_DEMO_PRICES };

  const solanaMints = [
    DEMO_MINTS.SOL,
    DEMO_MINTS.USDC,
    DEMO_MINTS.JUP,
    DEMO_MINTS.WIF,
    DEMO_MINTS.PYTH,
    DEMO_MINTS.BONK,
    DEMO_MINTS.JTO,
    DEMO_MINTS.NVDAX,
  ];

  const liveProfiles: Record<string, Awaited<ReturnType<typeof getTokenMarketProfile>>> = {};

  if (hasCoinGeckoApiKey()) {
    const [fxRes, simpleRes, multiRes] = await Promise.allSettled([
      getFiatFxRates(),
      getSimpleTokenPrices('solana', solanaMints),
      getTokensMulti('solana', solanaMints),
    ]);

    if (fxRes.status === 'fulfilled') fxRates = fxRes.value;
    if (simpleRes.status === 'fulfilled') {
      for (const [mint, info] of Object.entries(simpleRes.value)) {
        const existing = livePricesByMint[mint];
        livePricesByMint[mint] = {
          priceUsd: info.priceUsd,
          change24hPct: info.change24hPct ?? existing?.change24hPct ?? null,
          reserveUsd: info.reserveUsd || existing?.reserveUsd || 0,
          logoUrl: existing?.logoUrl ?? null,
        };
      }
    }
    if (multiRes.status === 'fulfilled') {
      for (const [mint, info] of Object.entries(multiRes.value)) {
        const existing = livePricesByMint[mint];
        if (existing) {
          existing.logoUrl = info.logoUrl ?? existing.logoUrl;
          if (info.priceUsd !== null) existing.priceUsd = info.priceUsd;
          if (info.reserveUsd > 0) existing.reserveUsd = info.reserveUsd;
        }
      }
    }

    // Fetch top pools & GT safety scores for harvest candidates in parallel
    const lossMints = [DEMO_MINTS.WIF, DEMO_MINTS.JUP, DEMO_MINTS.PYTH, DEMO_MINTS.BONK];
    const profileResults = await Promise.allSettled(
      lossMints.map((mint) => getTokenMarketProfile('solana', mint))
    );
    profileResults.forEach((res, idx) => {
      if (res.status === 'fulfilled') {
        liveProfiles[lossMints[idx]] = res.value;
      }
    });
  }

  let transactions = buildDemoTransactions();
  if (!includeEvm) {
    transactions = transactions.filter((t) => t.chain === 'solana');
  }

  // Calibrate the 4 demo loss positions to realistic ~$950-$1,850 underwater losses each
  // (totaling ~$5,600) relative to live CoinGecko market prices so HIFO remains positive and
  // harvesting clearly shows real cash tax savings with zero carryforward confusion.
  const demoLossTargetLossUsd: Record<string, number> = {
    [DEMO_MINTS.WIF]: 1420,
    [DEMO_MINTS.JUP]: 1680,
    [DEMO_MINTS.PYTH]: 1280,
    [DEMO_MINTS.BONK]: 1220,
  };
  for (const tx of transactions) {
    const targetLoss = demoLossTargetLossUsd[tx.mint];
    if (targetLoss && tx.type === 'BUY') {
      const liveP = livePricesByMint[tx.mint]?.priceUsd ?? tx.unitPriceUsd ?? 1;
      const adjustedUnit = liveP + targetLoss / tx.quantity;
      tx.unitPriceUsd = adjustedUnit;
      tx.totalUsd = adjustedUnit * tx.quantity;
    }
  }

  // Sample trades were never priced from these endpoints: label their citations as sample data.
  for (const tx of transactions) {
    if (!tx.cgSourceEndpoint.startsWith('[sample]')) {
      tx.cgSourceEndpoint = `[sample] ${tx.cgSourceEndpoint}`;
    }
  }

  const currentPricesUsd: Record<string, number> = {};
  for (const [mint, info] of Object.entries(livePricesByMint)) {
    currentPricesUsd[`solana:${mint}`] = info.priceUsd;
    currentPricesUsd[`base:${mint}`] = info.priceUsd;
    currentPricesUsd[mint] = info.priceUsd;
  }

  const taxResult = compareTaxMethods(transactions, {
    currency,
    fxRates,
    taxRate,
    currentPricesUsd,
  });

  const fxRate = fxRates[currency] ?? 1;

  const solOpenQty = 65; // 40 + 35 + 25 - 35
  const solAvgCost = (40 * 64 + 25 * 132) / 65;
  const ethOpenQty = 3.5; // 2.0 + 1.5 + 1.5 - 1.5
  const ethAvgCost = (2.0 * 2200 + 1.5 * 2950) / 3.5;

  const holdings: WalletHoldingView[] = [
    {
      chain: 'solana',
      mint: DEMO_MINTS.SOL,
      symbol: 'SOL',
      name: 'Solana',
      decimals: 9,
      logoUrl: livePricesByMint[DEMO_MINTS.SOL].logoUrl,
      balance: solOpenQty,
      priceUsd: livePricesByMint[DEMO_MINTS.SOL].priceUsd,
      valueUsd: solOpenQty * livePricesByMint[DEMO_MINTS.SOL].priceUsd,
      priceChange24hPct: livePricesByMint[DEMO_MINTS.SOL].change24hPct,
      avgCostUsd: solAvgCost,
      unrealizedPnlUsd: (livePricesByMint[DEMO_MINTS.SOL].priceUsd - solAvgCost) * solOpenQty,
      realizedPnlUsd: -1120,
      topPoolReserveUsd: livePricesByMint[DEMO_MINTS.SOL].reserveUsd,
      gtScore: 98,
    },
    {
      chain: 'solana',
      mint: DEMO_MINTS.NVDAX,
      symbol: 'NVDAX',
      name: 'NVIDIA xStock (Solana RWA)',
      decimals: 8,
      logoUrl: livePricesByMint[DEMO_MINTS.NVDAX].logoUrl,
      balance: 12,
      priceUsd: livePricesByMint[DEMO_MINTS.NVDAX].priceUsd,
      valueUsd: 12 * livePricesByMint[DEMO_MINTS.NVDAX].priceUsd,
      priceChange24hPct: livePricesByMint[DEMO_MINTS.NVDAX].change24hPct,
      avgCostUsd: 108,
      unrealizedPnlUsd: (livePricesByMint[DEMO_MINTS.NVDAX].priceUsd - 108) * 12,
      realizedPnlUsd: 3840,
      topPoolReserveUsd: livePricesByMint[DEMO_MINTS.NVDAX].reserveUsd,
      gtScore: 82,
      isLongTailOrRwa: true,
    },
    {
      chain: 'solana',
      mint: DEMO_MINTS.JTO,
      symbol: 'JTO',
      name: 'Jito',
      decimals: 9,
      logoUrl: livePricesByMint[DEMO_MINTS.JTO].logoUrl,
      balance: 600,
      priceUsd: livePricesByMint[DEMO_MINTS.JTO].priceUsd,
      valueUsd: 600 * livePricesByMint[DEMO_MINTS.JTO].priceUsd,
      priceChange24hPct: livePricesByMint[DEMO_MINTS.JTO].change24hPct,
      avgCostUsd: 1.2,
      unrealizedPnlUsd: (livePricesByMint[DEMO_MINTS.JTO].priceUsd - 1.2) * 600,
      realizedPnlUsd: 5610,
      topPoolReserveUsd: livePricesByMint[DEMO_MINTS.JTO].reserveUsd,
      gtScore: 89,
    },
    {
      chain: 'solana',
      mint: DEMO_MINTS.WIF,
      symbol: 'WIF',
      name: 'dogwifhat',
      decimals: 6,
      logoUrl: liveProfiles[DEMO_MINTS.WIF]?.logoUrl ?? livePricesByMint[DEMO_MINTS.WIF].logoUrl,
      balance: 1400,
      priceUsd: livePricesByMint[DEMO_MINTS.WIF].priceUsd,
      valueUsd: 1400 * livePricesByMint[DEMO_MINTS.WIF].priceUsd,
      priceChange24hPct: livePricesByMint[DEMO_MINTS.WIF].change24hPct,
      avgCostUsd: transactions.find((t) => t.mint === DEMO_MINTS.WIF)?.unitPriceUsd ?? 1.32,
      unrealizedPnlUsd:
        (livePricesByMint[DEMO_MINTS.WIF].priceUsd -
          (transactions.find((t) => t.mint === DEMO_MINTS.WIF)?.unitPriceUsd ?? 1.32)) *
        1400,
      realizedPnlUsd: 0,
      topPoolReserveUsd:
        liveProfiles[DEMO_MINTS.WIF]?.topPoolReserveUsd ??
        livePricesByMint[DEMO_MINTS.WIF].reserveUsd,
      gtScore: liveProfiles[DEMO_MINTS.WIF]?.gtScore ?? 88,
    },
    {
      chain: 'solana',
      mint: DEMO_MINTS.JUP,
      symbol: 'JUP',
      name: 'Jupiter',
      decimals: 6,
      logoUrl: liveProfiles[DEMO_MINTS.JUP]?.logoUrl ?? livePricesByMint[DEMO_MINTS.JUP].logoUrl,
      balance: 2200,
      priceUsd: livePricesByMint[DEMO_MINTS.JUP].priceUsd,
      valueUsd: 2200 * livePricesByMint[DEMO_MINTS.JUP].priceUsd,
      priceChange24hPct: livePricesByMint[DEMO_MINTS.JUP].change24hPct,
      avgCostUsd: transactions.find((t) => t.mint === DEMO_MINTS.JUP)?.unitPriceUsd ?? 0.96,
      unrealizedPnlUsd:
        (livePricesByMint[DEMO_MINTS.JUP].priceUsd -
          (transactions.find((t) => t.mint === DEMO_MINTS.JUP)?.unitPriceUsd ?? 0.96)) *
        2200,
      realizedPnlUsd: 0,
      topPoolReserveUsd:
        liveProfiles[DEMO_MINTS.JUP]?.topPoolReserveUsd ??
        livePricesByMint[DEMO_MINTS.JUP].reserveUsd,
      gtScore: liveProfiles[DEMO_MINTS.JUP]?.gtScore ?? 95,
    },
    {
      chain: 'solana',
      mint: DEMO_MINTS.PYTH,
      symbol: 'PYTH',
      name: 'Pyth Network',
      decimals: 6,
      logoUrl: liveProfiles[DEMO_MINTS.PYTH]?.logoUrl ?? livePricesByMint[DEMO_MINTS.PYTH].logoUrl,
      balance: 5200,
      priceUsd: livePricesByMint[DEMO_MINTS.PYTH].priceUsd,
      valueUsd: 5200 * livePricesByMint[DEMO_MINTS.PYTH].priceUsd,
      priceChange24hPct: livePricesByMint[DEMO_MINTS.PYTH].change24hPct,
      avgCostUsd: transactions.find((t) => t.mint === DEMO_MINTS.PYTH)?.unitPriceUsd ?? 0.28,
      unrealizedPnlUsd:
        (livePricesByMint[DEMO_MINTS.PYTH].priceUsd -
          (transactions.find((t) => t.mint === DEMO_MINTS.PYTH)?.unitPriceUsd ?? 0.28)) *
        5200,
      realizedPnlUsd: 0,
      topPoolReserveUsd:
        liveProfiles[DEMO_MINTS.PYTH]?.topPoolReserveUsd ??
        livePricesByMint[DEMO_MINTS.PYTH].reserveUsd,
      gtScore: liveProfiles[DEMO_MINTS.PYTH]?.gtScore ?? 86,
    },
    {
      chain: 'solana',
      mint: DEMO_MINTS.BONK,
      symbol: 'BONK',
      name: 'Bonk',
      decimals: 5,
      logoUrl: liveProfiles[DEMO_MINTS.BONK]?.logoUrl ?? livePricesByMint[DEMO_MINTS.BONK].logoUrl,
      balance: 48_000_000,
      priceUsd: livePricesByMint[DEMO_MINTS.BONK].priceUsd,
      valueUsd: 48_000_000 * livePricesByMint[DEMO_MINTS.BONK].priceUsd,
      priceChange24hPct: livePricesByMint[DEMO_MINTS.BONK].change24hPct,
      avgCostUsd: transactions.find((t) => t.mint === DEMO_MINTS.BONK)?.unitPriceUsd ?? 0.000028,
      unrealizedPnlUsd:
        (livePricesByMint[DEMO_MINTS.BONK].priceUsd -
          (transactions.find((t) => t.mint === DEMO_MINTS.BONK)?.unitPriceUsd ?? 0.000028)) *
        48_000_000,
      realizedPnlUsd: 0,
      topPoolReserveUsd:
        liveProfiles[DEMO_MINTS.BONK]?.topPoolReserveUsd ??
        livePricesByMint[DEMO_MINTS.BONK].reserveUsd,
      gtScore: liveProfiles[DEMO_MINTS.BONK]?.gtScore ?? 92,
    },
  ];

  if (includeEvm) {
    holdings.push({
      chain: 'base',
      mint: DEMO_MINTS.BASE_ETH,
      symbol: 'ETH',
      name: 'Ethereum (Base)',
      decimals: 18,
      logoUrl: livePricesByMint[DEMO_MINTS.BASE_ETH].logoUrl,
      balance: ethOpenQty,
      priceUsd: livePricesByMint[DEMO_MINTS.BASE_ETH].priceUsd,
      valueUsd: ethOpenQty * livePricesByMint[DEMO_MINTS.BASE_ETH].priceUsd,
      priceChange24hPct: livePricesByMint[DEMO_MINTS.BASE_ETH].change24hPct,
      avgCostUsd: ethAvgCost,
      unrealizedPnlUsd: (livePricesByMint[DEMO_MINTS.BASE_ETH].priceUsd - ethAvgCost) * ethOpenQty,
      realizedPnlUsd: -750,
      topPoolReserveUsd: 95_000_000,
      gtScore: 99,
    });
  }

  // Build Harvest candidates including 2 illiquid/low-safety tokens so judges see the Rug Guard working
  const candidates: HarvestCandidateInput[] = [
    ...[DEMO_MINTS.WIF, DEMO_MINTS.JUP, DEMO_MINTS.PYTH, DEMO_MINTS.BONK].map((mint) => {
      const h = holdings.find((item) => item.mint === mint)!;
      const prof = liveProfiles[mint];
      return {
        mint: normalizeMintForCoinGecko('solana', mint),
        symbol: h.symbol,
        name: h.name,
        logoUrl: h.logoUrl,
        decimals: h.decimals,
        balance: h.balance,
        currentPriceUsd: h.priceUsd,
        avgCostUsd: h.avgCostUsd,
        unrealizedPnlUsd: h.unrealizedPnlUsd,
        topPoolAddress: prof?.topPoolAddress ?? null,
        topPoolReserveUsd: prof?.topPoolReserveUsd ?? h.topPoolReserveUsd,
        totalReserveUsd: prof?.totalReserveUsd ?? h.topPoolReserveUsd,
        gtScore: prof?.gtScore ?? h.gtScore ?? 85,
        mintAuthority: prof?.mintAuthority ?? null,
        freezeAuthority: prof?.freezeAuthority ?? null,
        cgSourceEndpoint: `/onchain/networks/solana/tokens/${mint}?include=top_pools`,
      };
    }),
    {
      mint: DEMO_MINTS.RUG_LOW_LIQ,
      symbol: 'MOONCAT',
      name: 'MoonCat Microcap (Illiquid)',
      logoUrl: null,
      decimals: 6,
      balance: 120_000,
      currentPriceUsd: 0.0021,
      avgCostUsd: 0.011,
      unrealizedPnlUsd: -1068,
      topPoolAddress: null,
      topPoolReserveUsd: 1_850,
      totalReserveUsd: 1_850,
      gtScore: 48,
      mintAuthority: 'ActiveMintAuth11111111',
      freezeAuthority: null,
      cgSourceEndpoint: `/onchain/networks/solana/tokens/${DEMO_MINTS.RUG_LOW_LIQ}?include=top_pools`,
    },
    {
      mint: DEMO_MINTS.RUG_LOW_GT,
      symbol: 'ZOMBIE',
      name: 'Zombie Rug Token',
      logoUrl: null,
      decimals: 6,
      balance: 85_000,
      currentPriceUsd: 0.0005,
      avgCostUsd: 0.006,
      unrealizedPnlUsd: -467.5,
      topPoolAddress: null,
      topPoolReserveUsd: 14_200,
      totalReserveUsd: 14_200,
      gtScore: 18,
      mintAuthority: 'ActiveMintAuth22222222',
      freezeAuthority: 'ActiveFreezeAuth22222',
      cgSourceEndpoint: `/onchain/networks/solana/tokens/${DEMO_MINTS.RUG_LOW_GT}/info`,
    },
  ];

  const { readyToHarvest, illiquidSkipped } = partitionHarvestCandidates(candidates, {
    currency,
    fxRate,
    taxRate,
  });

  return {
    mode: 'demo',
    syncedAtUtc: new Date().toISOString(),
    solanaAddress: DEMO_SOLANA_ADDRESS,
    evmAddress: includeEvm ? DEMO_BASE_ADDRESS : null,
    evmNetwork: includeEvm ? 'base' : null,
    currency,
    fxRates,
    taxRate,
    holdings,
    transactions,
    taxResult,
    harvestPositions: readyToHarvest,
    skippedPositions: illiquidSkipped,
    warnings: [
      'Interactive Demo Mode — Live CoinGecko market pricing & safety metrics paired with a sample 2026 Solana + Base portfolio ledger. Connect Phantom/Solflare or paste any wallet address for live onchain sync.',
    ],
    dataSourcesUsed: [
      '/simple/price',
      '/onchain/simple/networks/solana/token_price/{addresses}',
      '/onchain/networks/solana/tokens/multi/{addresses}',
      '/onchain/networks/solana/tokens/{address}?include=top_pools',
      '/onchain/networks/solana/tokens/{address}/info',
    ],
  };
}
