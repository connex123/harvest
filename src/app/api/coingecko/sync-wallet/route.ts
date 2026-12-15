import { NextRequest, NextResponse } from 'next/server';
import { PublicKey } from '@solana/web3.js';
import { z } from 'zod';
import {
  SOLANA_NATIVE_MINT,
  SOLANA_USDC_MINT,
  SOLANA_WRAPPED_MINT,
} from '@/lib/constants';
import {
  getFiatFxRatesWithStatus,
  getTokenMarketProfile,
  getTokensMulti,
  getWalletBalances,
  getWalletPnl,
  getWalletTrades,
  getWalletTransfers,
  hasCoinGeckoApiKey,
  normalizeMintForCoinGecko,
} from '@/lib/coingecko/client';
import { priceTransactionAtTimestamp } from '@/lib/coingecko/ohlcvPricer';
import { buildInteractiveDemoPayload, DEMO_SOLANA_ADDRESS } from '@/lib/demo/demoWallet';
import {
  HarvestCandidateInput,
  partitionHarvestCandidates,
} from '@/lib/harvest/eligibility';
import {
  compareTaxMethods,
  isLikelySpamSymbolOrName,
  normalizeWalletHistory,
} from '@/lib/tax/lotEngine';
import {
  ChainId,
  FxRates,
  NormalizedTransaction,
  SupportedCurrency,
  WalletHoldingView,
  WalletSyncPayload,
} from '@/lib/tax/types';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const HISTORY_MAX_PAGES = 8;

function isValidSolanaAddress(value: string): boolean {
  try {
    new PublicKey(value);
    return true;
  } catch {
    return false;
  }
}

const SyncWalletSchema = z.object({
  solanaAddress: z.string().trim().min(10).max(128).optional(),
  evmAddress: z.string().trim().max(128).optional().nullable(),
  evmNetwork: z.enum(['base', 'eth']).optional().nullable(),
  currency: z.enum(['USD', 'EUR', 'GBP', 'CAD', 'AUD', 'NGN']).default('USD'),
  taxRate: z.number().min(0).max(0.6).default(0.25),
  demo: z.boolean().optional(),
});

async function fetchChainHistoryAndHoldings(params: {
  chain: ChainId;
  address: string;
  currency: SupportedCurrency;
  fxRates: FxRates;
}) {
  const { chain, address, currency, fxRates } = params;
  const warnings: string[] = [];

  const [balancesRes, pnlRes, tradesRes, transfersRes] = await Promise.allSettled([
    getWalletBalances(chain, address),
    getWalletPnl(chain, address),
    getWalletTrades(chain, address, HISTORY_MAX_PAGES),
    getWalletTransfers(chain, address, HISTORY_MAX_PAGES),
  ]);

  const balances = balancesRes.status === 'fulfilled' ? balancesRes.value : [];
  if (balancesRes.status === 'rejected') {
    warnings.push(`${chain.toUpperCase()} balances unavailable: ${String(balancesRes.reason)}`);
  }

  const pnl = pnlRes.status === 'fulfilled' ? pnlRes.value : { totalRealizedPnlUsd: null, totalUnrealizedPnlUsd: null, tokenStatsByAddress: {} };
  const trades = tradesRes.status === 'fulfilled' ? tradesRes.value.items : [];
  const transfers = transfersRes.status === 'fulfilled' ? transfersRes.value.items : [];

  if (tradesRes.status === 'rejected') {
    warnings.push(`${chain.toUpperCase()} trade history unavailable: ${String(tradesRes.reason)}`);
  }
  if (transfersRes.status === 'rejected') {
    warnings.push(`${chain.toUpperCase()} transfer history unavailable: ${String(transfersRes.reason)}`);
  }
  if (
    (tradesRes.status === 'fulfilled' && tradesRes.value.truncated) ||
    (transfersRes.status === 'fulfilled' && transfersRes.value.truncated)
  ) {
    warnings.push(
      `${chain.toUpperCase()} wallet has more history than Harvest loaded. Older purchases may be missing, so some cost bases may be too low — check flagged rows before filing.`
    );
  }

  const transactions = normalizeWalletHistory({ chain, trades, transfers });

  // Resolve token symbols missing from CoinGecko /trades responses via balances, pnl, transfers, and batched /tokens/multi
  const symbolByMint = new Map<string, string>([
    [SOLANA_WRAPPED_MINT, 'SOL'],
    [SOLANA_NATIVE_MINT, 'SOL'],
    [SOLANA_USDC_MINT, 'USDC'],
    ['Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB', 'USDT'],
    ['0x4200000000000000000000000000000000000006', 'ETH'],
    ['0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48', 'USDC'],
    ['0x833589fcd6edb6e08f4c7c32d4f71b54bda02913', 'USDC'],
  ]);
  const cleanSymbol = (raw: string) => {
    const up = raw.trim().toUpperCase();
    return up.startsWith('$') && up.length > 1 ? up.slice(1) : up;
  };
  for (const b of balances) {
    if (b.symbol) {
      symbolByMint.set(b.address, cleanSymbol(b.symbol));
      symbolByMint.set(normalizeMintForCoinGecko(chain, b.address), cleanSymbol(b.symbol));
    }
  }
  for (const stat of Object.values(pnl.tokenStatsByAddress)) {
    if (stat.symbol) {
      symbolByMint.set(stat.address, cleanSymbol(stat.symbol));
      symbolByMint.set(normalizeMintForCoinGecko(chain, stat.address), cleanSymbol(stat.symbol));
    }
  }
  for (const tr of transfers) {
    if (tr.symbol && tr.symbol !== 'TOKEN') {
      symbolByMint.set(tr.tokenAddress, cleanSymbol(tr.symbol));
      symbolByMint.set(normalizeMintForCoinGecko(chain, tr.tokenAddress), cleanSymbol(tr.symbol));
    }
  }

  const unknownMints = Array.from(
    new Set(
      transactions
        .filter((tx) => tx.symbol === 'TOKEN' && !symbolByMint.has(tx.mint))
        .map((tx) => tx.mint)
    )
  ).slice(0, 60);

  if (unknownMints.length > 0) {
    try {
      const resolvedMeta = await getTokensMulti(chain, unknownMints);
      for (const [addr, info] of Object.entries(resolvedMeta)) {
        if (info.symbol && info.symbol !== 'TOKEN') {
          symbolByMint.set(addr, cleanSymbol(info.symbol));
        }
      }
    } catch {
      // Non-fatal: keep fallback labels
    }
  }

  const shortWallet =
    address.length > 12 ? `${address.slice(0, 4)}...${address.slice(-4)}` : address;
  for (const tx of transactions) {
    const resolved = symbolByMint.get(tx.mint) ?? symbolByMint.get(normalizeMintForCoinGecko(chain, tx.mint));
    if (resolved) {
      tx.symbol = resolved;
    }
    if (tx.cgSourceEndpoint.includes('{address}')) {
      tx.cgSourceEndpoint = tx.poolAddress
        ? `/onchain/networks/${chain}/pools/${tx.poolAddress.slice(0, 8)}...`
        : tx.cgSourceEndpoint.replace('{address}', shortWallet);
    }
  }

  // Deduplicate unpriced transfer pricing lookups by (mint + hour bucket), capped at 25 buckets
  const seenBuckets = new Map<string, Promise<Awaited<ReturnType<typeof priceTransactionAtTimestamp>>>>();
  for (const tx of transactions) {
    if (tx.isDustOrSpam || !tx.unpriced) continue;
    const hourBucket = Math.floor(tx.epochSec / 3600);
    const key = `${tx.chain}:${normalizeMintForCoinGecko(tx.chain, tx.mint)}:${hourBucket}`;
    if (!seenBuckets.has(key) && seenBuckets.size < 25) {
      seenBuckets.set(
        key,
        priceTransactionAtTimestamp({
          network: tx.chain,
          tokenAddress: tx.mint,
          poolAddress: tx.poolAddress,
          timestampUtc: tx.timestampUtc,
          impliedPriceUsd: tx.unitPriceUsd,
          currency,
          fxRates,
        })
      );
    }
  }

  const bucketKeys = Array.from(seenBuckets.keys());
  const bucketResults = await Promise.allSettled(Array.from(seenBuckets.values()));
  const pricedByBucket = new Map<string, Awaited<ReturnType<typeof priceTransactionAtTimestamp>>>();
  bucketKeys.forEach((k, idx) => {
    const r = bucketResults[idx];
    if (r.status === 'fulfilled') pricedByBucket.set(k, r.value);
  });

  for (const tx of transactions) {
    if (tx.isDustOrSpam || !tx.unpriced) continue;
    const hourBucket = Math.floor(tx.epochSec / 3600);
    const key = `${tx.chain}:${normalizeMintForCoinGecko(tx.chain, tx.mint)}:${hourBucket}`;
    const priced = pricedByBucket.get(key);
    if (priced && !priced.unpriced && priced.priceUsd !== null) {
      tx.unitPriceUsd = priced.priceUsd;
      tx.totalUsd = priced.priceUsd * tx.quantity;
      tx.cgSourceEndpoint = priced.cgSourceEndpoint;
      tx.cgCandleTimestamp = priced.cgCandleTimestamp;
      tx.unpriced = false;
    }
  }

  const spamHoldings: Array<{ chain: ChainId; mint: string; symbol: string; reason: string }> = [];
  const cleanBalances = balances.filter((b) => {
    if (isLikelySpamSymbolOrName(b.symbol, b.name)) {
      spamHoldings.push({
        chain,
        mint: b.address,
        symbol: cleanSymbol(b.symbol),
        reason: 'Spam / promotional airdrop token excluded from portfolio',
      });
      return false;
    }
    return true;
  });

  // Enrich logos via tokens/multi
  const missingLogoAddrs = cleanBalances
    .filter((b) => !b.logoUrl)
    .map((b) => b.address)
    .slice(0, 30);
  let multiMeta: Record<string, { logoUrl: string | null }> = {};
  if (missingLogoAddrs.length > 0) {
    try {
      multiMeta = await getTokensMulti(chain, missingLogoAddrs);
    } catch {
      multiMeta = {};
    }
  }

  const holdings: WalletHoldingView[] = cleanBalances.map((b) => {
    const normAddr = normalizeMintForCoinGecko(chain, b.address);
    const stat = pnl.tokenStatsByAddress[b.address] ?? pnl.tokenStatsByAddress[normAddr];
    const logoUrl = b.logoUrl ?? multiMeta[normAddr]?.logoUrl ?? multiMeta[b.address]?.logoUrl ?? null;

    // Guard against CoinGecko all-time historical avgBuyPrice anomalies (e.g. >20x current price from past cycles)
    const saneAvgBuy =
      stat?.avgBuyPriceUsd !== null &&
      stat?.avgBuyPriceUsd !== undefined &&
      stat.avgBuyPriceUsd > 0 &&
      b.priceUsd !== null &&
      stat.avgBuyPriceUsd <= b.priceUsd * 20
        ? stat.avgBuyPriceUsd
        : null;

    return {
      chain,
      mint: b.address,
      // Native SOL and wrapped SOL (a token account) are separate balances: label them apart
      symbol: chain === 'solana' && b.address === SOLANA_WRAPPED_MINT ? 'WSOL' : cleanSymbol(b.symbol),
      name: chain === 'solana' && b.address === SOLANA_WRAPPED_MINT ? 'Wrapped SOL' : b.name,
      decimals: b.decimals,
      logoUrl,
      balance: b.balance,
      priceUsd: b.priceUsd,
      valueUsd: b.valueUsd,
      priceChange24hPct: b.priceChange24hPct,
      avgCostUsd: saneAvgBuy,
      unrealizedPnlUsd:
        saneAvgBuy !== null && b.priceUsd !== null
          ? (b.priceUsd - saneAvgBuy) * b.balance
          : null,
      realizedPnlUsd: stat?.realizedPnlUsd ?? null,
      topPoolReserveUsd: b.totalReserveUsd,
      gtScore: null,
    };
  });

  return { holdings, transactions, warnings, spamHoldings };
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const parsed = SyncWalletSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Invalid wallet sync parameters', details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const {
      solanaAddress,
      evmAddress,
      evmNetwork,
      currency,
      taxRate,
      demo,
    } = parsed.data;

    if (demo || !solanaAddress || solanaAddress === DEMO_SOLANA_ADDRESS) {
      const demoPayload = await buildInteractiveDemoPayload({
        currency: currency as SupportedCurrency,
        taxRate,
        includeEvm: Boolean(demo || evmAddress),
      });
      return NextResponse.json(demoPayload);
    }

    if (!isValidSolanaAddress(solanaAddress)) {
      return NextResponse.json(
        { error: "That doesn't look like a Solana wallet address. Check it and try again." },
        { status: 400 }
      );
    }

    if (!hasCoinGeckoApiKey()) {
      return NextResponse.json(
        {
          error:
            'COINGECKO_PRO_API_KEY is not configured on the server. Add it to .env.local or use Interactive Demo Mode.',
        },
        { status: 503 }
      );
    }

    const { rates: fxRates, live: fxLive } = await getFiatFxRatesWithStatus();
    const fxWarnings: string[] = [];
    if (currency !== 'USD') {
      fxWarnings.push(
        fxLive
          ? `${currency} amounts use today's CoinGecko exchange rate, not the rate on each trade date. Your tax authority may require the trade-date rate.`
          : `Live ${currency} exchange rates were unavailable, so approximate built-in rates are being used. Switch to USD or retry for accurate figures.`
      );
    }
    const cleanEvm = evmAddress && evmAddress.trim().length >= 10 ? evmAddress.trim() : null;
    const targetEvmNet: 'base' | 'eth' = evmNetwork === 'eth' ? 'eth' : 'base';

    const solPromise = fetchChainHistoryAndHoldings({
      chain: 'solana',
      address: solanaAddress,
      currency: currency as SupportedCurrency,
      fxRates,
    });
    const evmPromise = cleanEvm
      ? fetchChainHistoryAndHoldings({
          chain: targetEvmNet,
          address: cleanEvm,
          currency: currency as SupportedCurrency,
          fxRates,
        })
      : Promise.resolve(null);

    const [solData, evmData] = await Promise.all([solPromise, evmPromise]);

    const allHoldings = [
      ...solData.holdings,
      ...(evmData ? evmData.holdings : []),
    ];
    const allTransactions: NormalizedTransaction[] = [
      ...solData.transactions,
      ...(evmData ? evmData.transactions : []),
    ];
    const warnings = [
      ...fxWarnings,
      ...solData.warnings,
      ...(evmData ? evmData.warnings : []),
    ];

    const currentPricesUsd: Record<string, number> = {};
    for (const h of allHoldings) {
      if (h.priceUsd !== null && Number.isFinite(h.priceUsd)) {
        currentPricesUsd[`${h.chain}:${h.mint}`] = h.priceUsd;
        currentPricesUsd[h.mint] = h.priceUsd;
      }
    }

    const taxResult = compareTaxMethods(allTransactions, {
      currency: currency as SupportedCurrency,
      fxRates,
      taxRate,
      currentPricesUsd,
    });

    // Merge spam holdings filtered from balances into spamDustTokens
    const seenSpamKeys = new Set(taxResult.spamDustTokens.map((t) => `${t.chain}:${t.mint}`));
    for (const sp of [...solData.spamHoldings, ...(evmData ? evmData.spamHoldings : [])]) {
      const k = `${sp.chain}:${sp.mint}`;
      if (!seenSpamKeys.has(k)) {
        seenSpamKeys.add(k);
        taxResult.spamDustTokens.push(sp);
      }
    }
    taxResult.spamDustCount = taxResult.spamDustTokens.length;

    // Map open-lot average cost basis and reconcile holding unrealized PnL identically across Dashboard & Harvest
    const openLotsByMint = new Map<string, { qty: number; costUsd: number }>();
    for (const lot of taxResult.methods.HIFO.openLots) {
      const key = `${lot.chain}:${lot.mint}`;
      const cur = openLotsByMint.get(key) ?? { qty: 0, costUsd: 0 };
      cur.qty += lot.remainingQty;
      cur.costUsd += lot.remainingQty * lot.unitCostUsd;
      openLotsByMint.set(key, cur);
    }

    for (const h of allHoldings) {
      const normMint = normalizeMintForCoinGecko(h.chain, h.mint);
      const lotAgg = openLotsByMint.get(`${h.chain}:${normMint}`) ?? openLotsByMint.get(`${h.chain}:${h.mint}`);
      const lotAvg = lotAgg && lotAgg.qty > 0 ? lotAgg.costUsd / lotAgg.qty : null;
      const saneLotAvg =
        lotAvg !== null && lotAvg > 0 && h.priceUsd !== null && lotAvg <= h.priceUsd * 20
          ? lotAvg
          : null;
      const effectiveAvg = saneLotAvg ?? h.avgCostUsd;
      h.avgCostUsd = effectiveAvg;
      if (effectiveAvg !== null && h.priceUsd !== null) {
        h.unrealizedPnlUsd = (h.priceUsd - effectiveAvg) * h.balance;
      } else {
        h.unrealizedPnlUsd = null;
      }
    }

    const lossHoldings = solData.holdings.filter((h) => {
      if (h.mint === SOLANA_USDC_MINT || h.balance <= 0) return false;
      return h.unrealizedPnlUsd !== null && h.unrealizedPnlUsd < -5;
    });

    const topLossCandidates = lossHoldings.slice(0, 12);
    const profilesRes = await Promise.allSettled(
      topLossCandidates.map((h) => getTokenMarketProfile('solana', h.mint))
    );

    const harvestInputs: HarvestCandidateInput[] = topLossCandidates.map((h, idx) => {
      const profRes = profilesRes[idx];
      const prof = profRes.status === 'fulfilled' ? profRes.value : null;
      const effectivePrice = h.priceUsd ?? prof?.priceUsd ?? 0;

      if (prof) {
        h.gtScore = prof.gtScore ?? null;
        h.topPoolReserveUsd = Math.max(h.topPoolReserveUsd, prof.topPoolReserveUsd);
        if (!h.logoUrl && prof.logoUrl) h.logoUrl = prof.logoUrl;
      }

      return {
        mint: normalizeMintForCoinGecko('solana', h.mint),
        symbol: h.symbol,
        name: h.name,
        logoUrl: h.logoUrl,
        decimals: h.decimals,
        balance: h.balance,
        currentPriceUsd: effectivePrice,
        avgCostUsd: h.avgCostUsd,
        unrealizedPnlUsd: h.unrealizedPnlUsd,
        topPoolAddress: prof?.topPoolAddress ?? null,
        topPoolReserveUsd: prof?.topPoolReserveUsd ?? h.topPoolReserveUsd,
        totalReserveUsd: prof?.totalReserveUsd ?? h.topPoolReserveUsd,
        gtScore: prof?.gtScore ?? null,
        mintAuthority: prof?.mintAuthority ?? null,
        freezeAuthority: prof?.freezeAuthority ?? null,
        cgSourceEndpoint: `/onchain/networks/solana/tokens/${normalizeMintForCoinGecko('solana', h.mint)}?include=top_pools`,
      };
    });

    const fxRate = fxRates[currency as SupportedCurrency] ?? 1;
    const { readyToHarvest, illiquidSkipped } = partitionHarvestCandidates(harvestInputs, {
      currency: currency as SupportedCurrency,
      fxRate,
      taxRate,
    });

    const payload: WalletSyncPayload = {
      mode: 'live',
      syncedAtUtc: new Date().toISOString(),
      solanaAddress,
      evmAddress: cleanEvm,
      evmNetwork: cleanEvm ? targetEvmNet : null,
      currency: currency as SupportedCurrency,
      fxRates,
      taxRate,
      holdings: allHoldings,
      transactions: allTransactions,
      taxResult,
      harvestPositions: readyToHarvest,
      skippedPositions: illiquidSkipped,
      warnings,
      dataSourcesUsed: [
        '/onchain/wallets/{address}/balances',
        '/onchain/wallets/{address}/pnl',
        '/onchain/networks/solana/wallets/{address}/trades',
        '/onchain/networks/solana/wallets/{address}/transfers',
        '/onchain/networks/solana/tokens/{address}/ohlcv/{timeframe}',
        '/onchain/networks/solana/tokens/{address}?include=top_pools',
        '/onchain/networks/solana/tokens/{address}/info',
        '/simple/price',
      ],
    };

    return NextResponse.json(payload);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Wallet sync failed' },
      { status: 500 }
    );
  }
}
