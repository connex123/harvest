import { getCached, setCached } from '@/lib/cache/sqliteCache';
import { recordApiTrace } from '@/lib/coingecko/apiTrace';
import {
  SOLANA_NATIVE_MINT,
  SOLANA_USDC_MINT,
  SOLANA_WRAPPED_MINT,
} from '@/lib/constants';
import { ChainId, FxRates, SupportedCurrency, TokenMarketProfile } from '@/lib/tax/types';

export { SOLANA_NATIVE_MINT, SOLANA_USDC_MINT, SOLANA_WRAPPED_MINT };
export const COINGECKO_PRO_BASE_URL = 'https://pro-api.coingecko.com/api/v3';

const DEFAULT_FX_RATES: FxRates = {
  USD: 1,
  EUR: 0.92,
  GBP: 0.79,
  CAD: 1.4,
  AUD: 1.54,
  NGN: 1580,
};

export function getCoinGeckoApiKey(): string | null {
  if (typeof window !== 'undefined') {
    throw new Error('SECURITY VIOLATION: CoinGecko client cannot be imported or called in the browser.');
  }
  const key = process.env.COINGECKO_PRO_API_KEY || process.env.COINGECKO_API_KEY || '';
  const trimmed = key.trim();
  if (!trimmed || trimmed === 'your_coingecko_analyst_api_key_here') {
    return null;
  }
  return trimmed;
}

export function hasCoinGeckoApiKey(): boolean {
  return getCoinGeckoApiKey() !== null;
}

export function normalizeMintForCoinGecko(network: ChainId | string, address: string): string {
  const clean = address.trim();
  if (network === 'solana' && (clean === SOLANA_NATIVE_MINT || clean.toLowerCase() === 'sol')) {
    return SOLANA_WRAPPED_MINT;
  }
  return clean;
}

export function toNumberOrNull(val: unknown): number | null {
  if (val === null || val === undefined || val === '') return null;
  const num = typeof val === 'number' ? val : Number(val);
  return Number.isFinite(num) ? num : null;
}

export function toNumberOrZero(val: unknown): number {
  return toNumberOrNull(val) ?? 0;
}

export function parseAuthorityFlag(val: unknown): string | null {
  if (val === null || val === undefined || val === false) return null;
  const str = String(val).trim();
  if (!str) return null;
  const lower = str.toLowerCase();
  if (lower === 'no' || lower === 'none' || lower === 'null' || lower === 'false') {
    return null;
  }
  return str;
}

interface FetchCoinGeckoOptions {
  path: string;
  cacheKey?: string;
  ttlSeconds?: number;
  network?: string;
  purpose: string;
  candleTimestamp?: string;
}

export async function fetchCoinGeckoJson<T>(options: FetchCoinGeckoOptions): Promise<T> {
  const { path, cacheKey, ttlSeconds = 60, network, purpose, candleTimestamp } = options;

  if (cacheKey) {
    const cached = getCached<T>(cacheKey);
    if (cached !== null) {
      recordApiTrace({
        endpoint: path,
        network,
        cacheHit: true,
        status: 200,
        durationMs: 0,
        purpose,
        candleTimestamp,
      });
      return cached;
    }
  }

  const apiKey = getCoinGeckoApiKey();
  if (!apiKey) {
    throw new Error('COINGECKO_PRO_API_KEY is not configured on the server.');
  }

  const start = performance.now();
  const url = `${COINGECKO_PRO_BASE_URL}${path}`;
  const response = await fetch(url, {
    method: 'GET',
    headers: {
      accept: 'application/json',
      'x-cg-pro-api-key': apiKey,
    },
    cache: 'no-store',
    signal: AbortSignal.timeout(15000),
  });

  const durationMs = performance.now() - start;
  recordApiTrace({
    endpoint: path,
    network,
    cacheHit: false,
    status: response.status,
    durationMs,
    purpose,
    candleTimestamp,
  });

  if (!response.ok) {
    const bodySnippet = await response.text().catch(() => '');
    throw new Error(
      `CoinGecko API ${response.status} on ${path}: ${bodySnippet.slice(0, 220)}`
    );
  }

  const json = (await response.json()) as T;
  if (cacheKey && ttlSeconds > 0) {
    setCached(cacheKey, json, ttlSeconds);
  }
  return json;
}

export interface RawWalletBalance {
  network: ChainId;
  address: string;
  symbol: string;
  name: string;
  decimals: number;
  balance: number;
  balanceRaw: string;
  priceUsd: number | null;
  valueUsd: number | null;
  priceChange24hPct: number | null;
  totalReserveUsd: number;
  logoUrl: string | null;
  coingeckoCoinId: string | null;
}

export async function getWalletBalances(
  network: ChainId,
  address: string
): Promise<RawWalletBalance[]> {
  const path = `/onchain/wallets/${encodeURIComponent(address)}/balances?networks=${encodeURIComponent(network)}`;
  const cacheKey = `cg:balances:${network}:${address}`;
  const raw = await fetchCoinGeckoJson<Record<string, unknown>>({
    path,
    cacheKey,
    ttlSeconds: 60,
    network,
    purpose: 'Fetch wallet token holdings, balances & liquidity',
  });

  const data = (raw?.data as Record<string, unknown> | undefined) ?? {};
  const attrs = (data?.attributes as Record<string, unknown> | undefined) ?? {};
  const balances = Array.isArray(attrs.balances) ? attrs.balances : [];

  return balances
    .map((entry): RawWalletBalance | null => {
      if (!entry || typeof entry !== 'object') return null;
      const b = entry as Record<string, unknown>;
      const rawAddress = String(b.address ?? '');
      const isNativeSol = network === 'solana' && rawAddress === SOLANA_NATIVE_MINT;
      const decimals = toNumberOrNull(b.decimals) ?? (isNativeSol ? 9 : 6);
      const balance = toNumberOrNull(b.balance) ?? 0;
      const priceUsd = toNumberOrNull(b.price_usd);
      const valueUsd = toNumberOrNull(b.value_usd);

      return {
        network,
        address: rawAddress,
        symbol: String(b.symbol ?? (isNativeSol ? 'SOL' : 'TOKEN')).toUpperCase(),
        name: String(b.name ?? (isNativeSol ? 'Solana' : 'Unknown Token')),
        decimals,
        balance,
        balanceRaw: String(b.balance_raw ?? '0'),
        priceUsd,
        valueUsd,
        priceChange24hPct: toNumberOrNull(b.h24_price_change_percentage),
        totalReserveUsd: toNumberOrZero(b.total_reserve_in_usd),
        logoUrl: typeof b.image_url === 'string' ? b.image_url : null,
        coingeckoCoinId: typeof b.coingecko_coin_id === 'string' ? b.coingecko_coin_id : null,
      };
    })
    .filter((item): item is RawWalletBalance => item !== null && item.balance > 0);
}

export interface WalletTokenPnlStat {
  address: string;
  symbol: string | null;
  realizedPnlUsd: number | null;
  unrealizedPnlUsd: number | null;
  avgBuyPriceUsd: number | null;
  avgSellPriceUsd: number | null;
  totalBuyAmount: number | null;
  totalSellAmount: number | null;
  totalBuyUsd: number | null;
  totalSellUsd: number | null;
}

export interface WalletPnlSummary {
  totalRealizedPnlUsd: number | null;
  totalUnrealizedPnlUsd: number | null;
  tokenStatsByAddress: Record<string, WalletTokenPnlStat>;
}

export async function getWalletPnl(
  network: ChainId,
  address: string
): Promise<WalletPnlSummary> {
  const path = `/onchain/wallets/${encodeURIComponent(address)}/pnl?networks=${encodeURIComponent(network)}`;
  const cacheKey = `cg:pnl:${network}:${address}`;
  const raw = await fetchCoinGeckoJson<Record<string, unknown>>({
    path,
    cacheKey,
    ttlSeconds: 60,
    network,
    purpose: 'Fetch wallet realized & unrealized PnL per token',
  });

  const data = (raw?.data as Record<string, unknown> | undefined) ?? {};
  const attrs = (data?.attributes as Record<string, unknown> | undefined) ?? {};
  const tokenStatsByAddress: Record<string, WalletTokenPnlStat> = {};

  const rawStats = attrs.token_stats;
  const statsList: Array<[string, Record<string, unknown>]> = Array.isArray(rawStats)
    ? rawStats
        .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
        .map((item) => [
          String(item.token_address ?? item.address ?? item.mint ?? ''),
          item,
        ])
    : rawStats && typeof rawStats === 'object'
      ? Object.entries(rawStats as Record<string, Record<string, unknown>>)
      : [];

  for (const [keyAddr, stat] of statsList) {
    const addr = String(stat.token_address ?? stat.address ?? keyAddr ?? '').trim();
    if (!addr) continue;
    tokenStatsByAddress[addr] = {
      address: addr,
      symbol: typeof stat.symbol === 'string' ? stat.symbol : null,
      realizedPnlUsd: toNumberOrNull(stat.realized_pnl_usd),
      unrealizedPnlUsd: toNumberOrNull(stat.unrealized_pnl_usd),
      avgBuyPriceUsd: toNumberOrNull(stat.average_buy_price_usd),
      avgSellPriceUsd: toNumberOrNull(stat.average_sell_price_usd),
      totalBuyAmount: toNumberOrNull(stat.total_buy_token_amount),
      totalSellAmount: toNumberOrNull(stat.total_sell_token_amount),
      totalBuyUsd: toNumberOrNull(stat.total_buy_usd),
      totalSellUsd: toNumberOrNull(stat.total_sell_usd),
    };
  }

  return {
    totalRealizedPnlUsd: toNumberOrNull(attrs.total_realized_pnl_usd),
    totalUnrealizedPnlUsd: toNumberOrNull(attrs.total_unrealized_pnl_usd),
    tokenStatsByAddress,
  };
}

export interface PagedResult<T> {
  items: T[];
  /** True when more history exists beyond the pages fetched. */
  truncated: boolean;
}

export interface RawWalletTrade {
  id: string;
  txHash: string;
  blockTimestamp: string;
  poolAddress: string | null;
  poolDex: string | null;
  kind: string;
  volumeInUsd: number | null;
  fromTokenAddress: string;
  toTokenAddress: string;
  fromTokenAmount: number;
  toTokenAmount: number;
  fromTokenPriceUsd: number | null;
  toTokenPriceUsd: number | null;
  fromTokenSymbol: string | null;
  toTokenSymbol: string | null;
}

export async function getWalletTrades(
  network: ChainId,
  address: string,
  maxPages = 4
): Promise<PagedResult<RawWalletTrade>> {
  const cacheKey = `cg:trades:v2:${network}:${address}:p${maxPages}`;
  const cached = getCached<PagedResult<RawWalletTrade>>(cacheKey);
  if (cached !== null && Array.isArray(cached.items)) {
    recordApiTrace({
      endpoint: `/onchain/networks/${network}/wallets/${address}/trades`,
      network,
      cacheHit: true,
      status: 200,
      durationMs: 0,
      purpose: `Fetch paginated wallet swap history (${cached.items.length} trades cached)`,
    });
    return cached;
  }

  const results: RawWalletTrade[] = [];
  let cursor: string | null = null;

  for (let page = 0; page < maxPages; page += 1) {
    const query: string = cursor ? `?cursor=${encodeURIComponent(cursor)}` : '';
    const path: string = `/onchain/networks/${encodeURIComponent(network)}/wallets/${encodeURIComponent(address)}/trades${query}`;
    const raw: Record<string, unknown> = await fetchCoinGeckoJson<Record<string, unknown>>({
      path,
      network,
      purpose: `Fetch wallet DEX trades (page ${page + 1})`,
    });

    const items = Array.isArray(raw?.data) ? raw.data : [];
    for (const item of items) {
      if (!item || typeof item !== 'object') continue;
      const obj = item as Record<string, unknown>;
      const a = (obj.attributes as Record<string, unknown> | undefined) ?? {};
      const fromAmount = toNumberOrZero(a.from_token_amount ?? a.token_in_amount);
      const toAmount = toNumberOrZero(a.to_token_amount ?? a.token_out_amount);
      const volumeUsd = toNumberOrNull(a.volume_in_usd);
      const fromPriceUsd =
        toNumberOrNull(a.from_token_price_in_usd ?? a.price_from_in_usd) ??
        (volumeUsd && fromAmount > 0 ? volumeUsd / fromAmount : null);
      const toPriceUsd =
        toNumberOrNull(a.to_token_price_in_usd ?? a.price_to_in_usd) ??
        (volumeUsd && toAmount > 0 ? volumeUsd / toAmount : null);

      results.push({
        id: String(obj.id ?? `${a.tx_hash ?? 'tx'}_${results.length}`),
        txHash: String(a.tx_hash ?? ''),
        blockTimestamp: String(a.block_timestamp ?? new Date().toISOString()),
        poolAddress: typeof a.pool_address === 'string' ? a.pool_address : null,
        poolDex: typeof a.pool_dex === 'string' ? a.pool_dex : null,
        kind: String(a.kind ?? 'swap'),
        volumeInUsd: volumeUsd,
        fromTokenAddress: String(a.from_token_address ?? ''),
        toTokenAddress: String(a.to_token_address ?? ''),
        fromTokenAmount: fromAmount,
        toTokenAmount: toAmount,
        fromTokenPriceUsd: fromPriceUsd,
        toTokenPriceUsd: toPriceUsd,
        fromTokenSymbol: typeof a.from_token_symbol === 'string' ? a.from_token_symbol : null,
        toTokenSymbol: typeof a.to_token_symbol === 'string' ? a.to_token_symbol : null,
      });
    }

    const meta: Record<string, unknown> = (raw?.meta as Record<string, unknown> | undefined) ?? {};
    const nextCursor: string | null =
      typeof meta.next_cursor === 'string' && meta.next_cursor ? meta.next_cursor : null;
    if (!nextCursor || items.length === 0) {
      cursor = null;
      break;
    }
    cursor = nextCursor;
  }

  // A cursor left over after the last page means older history exists that we did not fetch.
  const paged = { items: results, truncated: cursor !== null };
  setCached(cacheKey, paged, 300);
  return paged;
}

export interface RawWalletTransfer {
  id: string;
  txHash: string;
  blockTimestamp: string;
  direction: 'in' | 'out';
  tokenAddress: string;
  amount: number;
  name: string;
  symbol: string;
  decimals: number;
}

export async function getWalletTransfers(
  network: ChainId,
  address: string,
  maxPages = 3
): Promise<PagedResult<RawWalletTransfer>> {
  const cacheKey = `cg:transfers:v2:${network}:${address}:p${maxPages}`;
  const cached = getCached<PagedResult<RawWalletTransfer>>(cacheKey);
  if (cached !== null && Array.isArray(cached.items)) {
    recordApiTrace({
      endpoint: `/onchain/networks/${network}/wallets/${address}/transfers`,
      network,
      cacheHit: true,
      status: 200,
      durationMs: 0,
      purpose: `Fetch wallet token transfers (${cached.items.length} transfers cached)`,
    });
    return cached;
  }

  const results: RawWalletTransfer[] = [];
  let cursor: string | null = null;

  for (let page = 0; page < maxPages; page += 1) {
    const query: string = cursor ? `?cursor=${encodeURIComponent(cursor)}` : '';
    const path: string = `/onchain/networks/${encodeURIComponent(network)}/wallets/${encodeURIComponent(address)}/transfers${query}`;
    const raw: Record<string, unknown> = await fetchCoinGeckoJson<Record<string, unknown>>({
      path,
      network,
      purpose: `Fetch wallet token transfers (page ${page + 1})`,
    });

    const items = Array.isArray(raw?.data) ? raw.data : [];
    for (const item of items) {
      if (!item || typeof item !== 'object') continue;
      const obj = item as Record<string, unknown>;
      const a = (obj.attributes as Record<string, unknown> | undefined) ?? {};
      const decimals = toNumberOrNull(a.decimals) ?? 6;
      const parsedAmount =
        toNumberOrNull(a.amount) ??
        (toNumberOrNull(a.amount_raw) !== null
          ? Number(a.amount_raw) / 10 ** decimals
          : 0);
      const direction = String(a.direction ?? '').toLowerCase() === 'out' ? 'out' : 'in';

      if (parsedAmount <= 0) continue;

      results.push({
        id: String(obj.id ?? `${a.tx_hash ?? 'tr'}_${results.length}`),
        txHash: String(a.tx_hash ?? ''),
        blockTimestamp: String(a.block_timestamp ?? new Date().toISOString()),
        direction,
        tokenAddress: String(a.token_address ?? ''),
        amount: parsedAmount,
        name: String(a.name ?? 'Token'),
        symbol: String(a.symbol ?? 'TOKEN').toUpperCase(),
        decimals,
      });
    }

    const meta: Record<string, unknown> = (raw?.meta as Record<string, unknown> | undefined) ?? {};
    const nextCursor: string | null =
      typeof meta.next_cursor === 'string' && meta.next_cursor ? meta.next_cursor : null;
    if (!nextCursor || items.length === 0) {
      cursor = null;
      break;
    }
    cursor = nextCursor;
  }

  // A cursor left over after the last page means older history exists that we did not fetch.
  const paged = { items: results, truncated: cursor !== null };
  setCached(cacheKey, paged, 300);
  return paged;
}

export type OhlcvCandle = [number, number, number, number, number, number];

export async function getPoolOhlcv(
  network: ChainId,
  poolAddress: string,
  timeframe: 'minute' | 'hour' | 'day',
  beforeTimestampSec?: number
): Promise<OhlcvCandle[]> {
  const bucketSuffix = beforeTimestampSec ? `?before_timestamp=${beforeTimestampSec}&limit=100` : '?limit=100';
  const path = `/onchain/networks/${encodeURIComponent(network)}/pools/${encodeURIComponent(poolAddress)}/ohlcv/${timeframe}${bucketSuffix}`;
  const cacheKey = `cg:pool_ohlcv:${network}:${poolAddress}:${timeframe}:${beforeTimestampSec ?? 'latest'}`;

  const raw = await fetchCoinGeckoJson<Record<string, unknown>>({
    path,
    cacheKey,
    ttlSeconds: 86400, // 24h immutable historical cache
    network,
    purpose: `Historical ${timeframe} OHLCV price lookup (pool)`,
    candleTimestamp: beforeTimestampSec ? new Date(beforeTimestampSec * 1000).toISOString() : undefined,
  });

  const data = (raw?.data as Record<string, unknown> | undefined) ?? {};
  const attrs = (data?.attributes as Record<string, unknown> | undefined) ?? {};
  const list = Array.isArray(attrs.ohlcv_list) ? attrs.ohlcv_list : [];

  return list
    .filter((row): row is number[] => Array.isArray(row) && row.length >= 5)
    .map((row) => [
      Number(row[0]),
      Number(row[1]),
      Number(row[2]),
      Number(row[3]),
      Number(row[4]),
      Number(row[5] ?? 0),
    ]);
}

export async function getTokenOhlcv(
  network: ChainId,
  tokenAddress: string,
  timeframe: 'minute' | 'hour' | 'day',
  beforeTimestampSec?: number
): Promise<OhlcvCandle[]> {
  const normalized = normalizeMintForCoinGecko(network, tokenAddress);
  const bucketSuffix = beforeTimestampSec ? `?before_timestamp=${beforeTimestampSec}&limit=100` : '?limit=100';
  const path = `/onchain/networks/${encodeURIComponent(network)}/tokens/${encodeURIComponent(normalized)}/ohlcv/${timeframe}${bucketSuffix}`;
  const cacheKey = `cg:token_ohlcv:${network}:${normalized}:${timeframe}:${beforeTimestampSec ?? 'latest'}`;

  const raw = await fetchCoinGeckoJson<Record<string, unknown>>({
    path,
    cacheKey,
    ttlSeconds: 86400, // 24h immutable historical cache
    network,
    purpose: `Historical ${timeframe} OHLCV price lookup (token)`,
    candleTimestamp: beforeTimestampSec ? new Date(beforeTimestampSec * 1000).toISOString() : undefined,
  });

  const data = (raw?.data as Record<string, unknown> | undefined) ?? {};
  const attrs = (data?.attributes as Record<string, unknown> | undefined) ?? {};
  const list = Array.isArray(attrs.ohlcv_list) ? attrs.ohlcv_list : [];

  return list
    .filter((row): row is number[] => Array.isArray(row) && row.length >= 5)
    .map((row) => [
      Number(row[0]),
      Number(row[1]),
      Number(row[2]),
      Number(row[3]),
      Number(row[4]),
      Number(row[5] ?? 0),
    ]);
}

export async function getTokenMarketProfile(
  network: ChainId,
  tokenAddress: string
): Promise<TokenMarketProfile> {
  const normalized = normalizeMintForCoinGecko(network, tokenAddress);
  const cacheKey = `cg:token_profile:${network}:${normalized}`;
  const cached = getCached<TokenMarketProfile>(cacheKey);
  if (cached !== null) {
    recordApiTrace({
      endpoint: `/onchain/networks/${network}/tokens/${normalized}?include=top_pools`,
      network,
      cacheHit: true,
      status: 200,
      durationMs: 0,
      purpose: 'Fetch token top pool liquidity & safety score (cached)',
    });
    return cached;
  }

  const [tokenRes, infoRes] = await Promise.allSettled([
    fetchCoinGeckoJson<Record<string, unknown>>({
      path: `/onchain/networks/${encodeURIComponent(network)}/tokens/${encodeURIComponent(normalized)}?include=top_pools`,
      network,
      purpose: 'Fetch token market price & top pools reserve',
    }),
    fetchCoinGeckoJson<Record<string, unknown>>({
      path: `/onchain/networks/${encodeURIComponent(network)}/tokens/${encodeURIComponent(normalized)}/info`,
      network,
      purpose: 'Fetch token GT score, mint & freeze authority safety checks',
    }),
  ]);

  const tokenData =
    tokenRes.status === 'fulfilled'
      ? ((tokenRes.value?.data as Record<string, unknown> | undefined)?.attributes as Record<string, unknown> | undefined) ?? {}
      : {};
  const includedPools =
    tokenRes.status === 'fulfilled' && Array.isArray(tokenRes.value?.included)
      ? (tokenRes.value.included as Array<Record<string, unknown>>)
      : [];

  let topPoolAddress: string | null = null;
  let topPoolReserveUsd = 0;

  for (const pool of includedPools) {
    const poolAttrs = (pool?.attributes as Record<string, unknown> | undefined) ?? {};
    const reserve = toNumberOrZero(poolAttrs.reserve_in_usd);
    if (reserve >= topPoolReserveUsd) {
      topPoolReserveUsd = reserve;
      topPoolAddress =
        typeof poolAttrs.address === 'string'
          ? poolAttrs.address
          : typeof pool?.id === 'string'
            ? pool.id.replace(`${network}_`, '')
            : null;
    }
  }

  const infoAttrs =
    infoRes.status === 'fulfilled'
      ? ((infoRes.value?.data as Record<string, unknown> | undefined)?.attributes as Record<string, unknown> | undefined) ?? {}
      : {};

  const totalReserveUsd = toNumberOrZero(tokenData.total_reserve_in_usd);
  if (topPoolReserveUsd === 0 && totalReserveUsd > 0) {
    topPoolReserveUsd = totalReserveUsd;
  }

  const rawGt = toNumberOrNull(infoAttrs.gt_score);
  const roundedGt = rawGt !== null ? Math.round(rawGt * 10) / 10 : null;
  const rawSym = String(infoAttrs.symbol ?? tokenData.symbol ?? 'TOKEN').toUpperCase();
  const cleanSym = rawSym.startsWith('$') && rawSym.length > 1 ? rawSym.slice(1) : rawSym;

  const profile: TokenMarketProfile = {
    chain: network,
    mint: tokenAddress,
    symbol: cleanSym,
    name: String(infoAttrs.name ?? tokenData.name ?? 'Unknown Token'),
    decimals: toNumberOrNull(infoAttrs.decimals ?? tokenData.decimals) ?? 6,
    logoUrl:
      typeof infoAttrs.image_url === 'string'
        ? infoAttrs.image_url
        : typeof tokenData.image_url === 'string'
          ? tokenData.image_url
          : null,
    priceUsd: toNumberOrNull(tokenData.price_usd),
    priceChange24hPct: toNumberOrNull(tokenData.price_change_percentage_24h),
    topPoolAddress,
    topPoolReserveUsd,
    totalReserveUsd,
    gtScore: roundedGt,
    mintAuthority: parseAuthorityFlag(infoAttrs.mint_authority),
    freezeAuthority: parseAuthorityFlag(infoAttrs.freeze_authority),
  };

  setCached(cacheKey, profile, 300);
  return profile;
}

export async function getTokensMulti(
  network: ChainId,
  addresses: string[]
): Promise<Record<string, { symbol: string; name: string; logoUrl: string | null; priceUsd: number | null; reserveUsd: number }>> {
  const unique = Array.from(new Set(addresses.map((a) => normalizeMintForCoinGecko(network, a)).filter(Boolean)));
  if (unique.length === 0) return {};

  const out: Record<string, { symbol: string; name: string; logoUrl: string | null; priceUsd: number | null; reserveUsd: number }> = {};
  const chunkSize = 30;

  for (let i = 0; i < unique.length; i += chunkSize) {
    const chunk = unique.slice(i, i + chunkSize);
    const joined = chunk.join(',');
    const path = `/onchain/networks/${encodeURIComponent(network)}/tokens/multi/${encodeURIComponent(joined)}`;
    const cacheKey = `cg:tokens_multi:${network}:${joined}`;

    const raw = await fetchCoinGeckoJson<Record<string, unknown>>({
      path,
      cacheKey,
      ttlSeconds: 300,
      network,
      purpose: `Batch fetch logos & metadata for ${chunk.length} tokens`,
    });

    const list = Array.isArray(raw?.data) ? raw.data : [];
    for (const item of list) {
      if (!item || typeof item !== 'object') continue;
      const obj = item as Record<string, unknown>;
      const a = (obj.attributes as Record<string, unknown> | undefined) ?? {};
      const addr = String(a.address ?? '').trim();
      if (!addr) continue;
      out[addr] = {
        symbol: String(a.symbol ?? 'TOKEN').toUpperCase(),
        name: String(a.name ?? 'Token'),
        logoUrl: typeof a.image_url === 'string' ? a.image_url : null,
        priceUsd: toNumberOrNull(a.price_usd),
        reserveUsd: toNumberOrZero(a.total_reserve_in_usd),
      };
    }
  }

  return out;
}

export async function getSimpleTokenPrices(
  network: ChainId,
  addresses: string[]
): Promise<Record<string, { priceUsd: number; change24hPct: number | null; reserveUsd: number }>> {
  const normalized = Array.from(new Set(addresses.map((a) => normalizeMintForCoinGecko(network, a)).filter(Boolean)));
  if (normalized.length === 0) return {};

  const joined = normalized.slice(0, 30).join(',');
  const path = `/onchain/simple/networks/${encodeURIComponent(network)}/token_price/${encodeURIComponent(joined)}?include_24hr_price_change=true&include_total_reserve_in_usd=true`;
  const cacheKey = `cg:simple_token_price:${network}:${joined}`;

  const raw = await fetchCoinGeckoJson<Record<string, unknown>>({
    path,
    cacheKey,
    ttlSeconds: 30,
    network,
    purpose: 'Fetch live onchain spot prices for selected tokens',
  });

  const data = (raw?.data as Record<string, unknown> | undefined) ?? {};
  const attrs = (data?.attributes as Record<string, unknown> | undefined) ?? {};
  const pricesMap = (attrs.token_prices as Record<string, unknown> | undefined) ?? {};
  const changesMap = (attrs.h24_price_change_percentage as Record<string, unknown> | undefined) ?? {};
  const reservesMap = (attrs.total_reserve_in_usd as Record<string, unknown> | undefined) ?? {};

  const result: Record<string, { priceUsd: number; change24hPct: number | null; reserveUsd: number }> = {};
  for (const [addr, rawPrice] of Object.entries(pricesMap)) {
    const price = toNumberOrNull(rawPrice);
    if (price === null) continue;
    result[addr] = {
      priceUsd: price,
      change24hPct: toNumberOrNull(changesMap[addr]),
      reserveUsd: toNumberOrZero(reservesMap[addr]),
    };
  }
  return result;
}

/** Like getFiatFxRates, but also says whether the rates are live CoinGecko data or built-in fallbacks. */
export async function getFiatFxRatesWithStatus(): Promise<{ rates: FxRates; live: boolean }> {
  const live = { value: true };
  const rates = await getFiatFxRates(live);
  return { rates, live: live.value };
}

export async function getFiatFxRates(liveFlag?: { value: boolean }): Promise<FxRates> {
  if (!hasCoinGeckoApiKey()) {
    if (liveFlag) liveFlag.value = false;
    return { ...DEFAULT_FX_RATES };
  }

  try {
    const path = '/simple/price?ids=usd-coin,solana&vs_currencies=usd,eur,gbp,cad,aud,ngn';
    const raw = await fetchCoinGeckoJson<Record<string, Record<string, number>>>({
      path,
      cacheKey: 'cg:fiat_fx_rates',
      ttlSeconds: 300,
      purpose: 'Fetch local fiat FX rates via CoinGecko simple/price',
    });

    const usdc = raw?.['usd-coin'] ?? {};
    const usdBase = toNumberOrNull(usdc.usd) ?? 1;
    const norm = usdBase > 0 ? usdBase : 1;

    const rates: FxRates = {
      USD: 1,
      EUR: (toNumberOrNull(usdc.eur) ?? DEFAULT_FX_RATES.EUR) / norm,
      GBP: (toNumberOrNull(usdc.gbp) ?? DEFAULT_FX_RATES.GBP) / norm,
      CAD: (toNumberOrNull(usdc.cad) ?? DEFAULT_FX_RATES.CAD) / norm,
      AUD: (toNumberOrNull(usdc.aud) ?? DEFAULT_FX_RATES.AUD) / norm,
      NGN: (toNumberOrNull(usdc.ngn) ?? DEFAULT_FX_RATES.NGN) / norm,
    };
    return rates;
  } catch {
    if (liveFlag) liveFlag.value = false;
    return { ...DEFAULT_FX_RATES };
  }
}

export function getDefaultFxRates(): FxRates {
  return { ...DEFAULT_FX_RATES };
}

export function convertUsdToCurrency(usd: number, currency: SupportedCurrency, fxRates: FxRates): number {
  const rate = fxRates[currency] ?? 1;
  return usd * rate;
}
