import {
  SOLANA_NATIVE_MINT,
  SOLANA_USDC_MINT,
  SOLANA_WRAPPED_MINT,
} from '@/lib/constants';
import { round2, safeNum } from '@/lib/tax/lotEngine';
import {
  HarvestPosition,
  SupportedCurrency,
  TokenSafetyFlags,
} from '@/lib/tax/types';

export const MIN_UNREALIZED_LOSS_USD = -5.0;
export const MIN_POOL_RESERVE_USD = 10_000;
export const MIN_GT_SCORE = 40;
export const MIN_SWAP_OUTPUT_USD = 1.0;
export const SOL_GAS_RESERVE = 0.05;
export const ESTIMATED_SOLANA_TX_FEE_USD = 0.01;

const EXCLUDED_HARVEST_MINTS = new Set<string>([
  SOLANA_USDC_MINT,
  'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB', // USDT
]);

export interface HarvestCandidateInput {
  mint: string;
  symbol: string;
  name: string;
  logoUrl?: string | null;
  decimals: number;
  balance: number;
  currentPriceUsd: number | null;
  avgCostUsd: number | null;
  unrealizedPnlUsd?: number | null;
  topPoolAddress?: string | null;
  topPoolReserveUsd: number;
  totalReserveUsd?: number;
  gtScore: number | null;
  mintAuthority?: string | null;
  freezeAuthority?: string | null;
  cgSourceEndpoint?: string;
}

export function toAtomicAmountString(uiAmount: number, decimals: number): string {
  const safeAmount = Math.max(0, safeNum(uiAmount, 0));
  const dec = Math.max(0, Math.min(18, Math.floor(decimals)));
  const fixed = safeAmount.toFixed(dec);
  const [whole, frac = ''] = fixed.split('.');
  const combined = `${whole}${frac.padEnd(dec, '0')}`.replace(/^0+/, '');
  return combined || '0';
}

export function evaluateHarvestCandidate(
  input: HarvestCandidateInput,
  options: { currency?: SupportedCurrency; fxRate?: number; taxRate?: number } = {}
): HarvestPosition | null {
  const fxRate = safeNum(options.fxRate, 1);
  const taxRate = Math.max(0, Math.min(0.6, safeNum(options.taxRate, 0.25)));

  if (!input.mint || EXCLUDED_HARVEST_MINTS.has(input.mint)) {
    return null;
  }

  const priceUsd = safeNum(input.currentPriceUsd, 0);
  const totalBalance = Math.max(0, safeNum(input.balance, 0));
  if (totalBalance <= 0) return null;

  const isSol = input.mint === SOLANA_NATIVE_MINT || input.mint === SOLANA_WRAPPED_MINT;
  const sellableBalance = isSol
    ? Math.max(0, totalBalance - SOL_GAS_RESERVE)
    : totalBalance;

  const currentValueUsd = sellableBalance * priceUsd;
  const avgCostUsd = safeNum(input.avgCostUsd, 0);
  const computedUnrealizedUsd =
    input.unrealizedPnlUsd !== null && input.unrealizedPnlUsd !== undefined
      ? safeNum(input.unrealizedPnlUsd, 0)
      : avgCostUsd > 0
        ? (priceUsd - avgCostUsd) * sellableBalance
        : 0;

  // Scale unrealized loss proportionally if SOL gas reserve trimmed sellableBalance
  const ratio = totalBalance > 0 ? sellableBalance / totalBalance : 1;
  const scaledUnrealizedUsd =
    input.unrealizedPnlUsd !== null && input.unrealizedPnlUsd !== undefined
      ? computedUnrealizedUsd * ratio
      : computedUnrealizedUsd;

  if (scaledUnrealizedUsd >= MIN_UNREALIZED_LOSS_USD) {
    return null;
  }

  const topReserve = Math.max(0, safeNum(input.topPoolReserveUsd, 0));
  const totalReserve = Math.max(topReserve, safeNum(input.totalReserveUsd, topReserve));
  const gtScore = input.gtScore !== null && input.gtScore !== undefined ? safeNum(input.gtScore, 0) : null;

  const liquidPool = topReserve >= MIN_POOL_RESERVE_USD;
  // Native SOL is the chain's base asset: it has no rug risk to score, so it skips the GT check
  // instead of being given a made-up score.
  const healthyGtScore = isSol || (gtScore !== null && gtScore >= MIN_GT_SCORE);
  const meaningfulOutput = currentValueUsd > MIN_SWAP_OUTPUT_USD;
  const estimatedTaxSavingsUsd = Math.abs(scaledUnrealizedUsd) * taxRate;
  const worthGasFee = estimatedTaxSavingsUsd > ESTIMATED_SOLANA_TX_FEE_USD;

  const safetyFlags: TokenSafetyFlags = {
    mintRenounced: !input.mintAuthority,
    freezeRenounced: !input.freezeAuthority,
    liquidPool,
    healthyGtScore,
  };

  let status: 'READY_TO_HARVEST' | 'ILLIQUID_SKIPPED' = 'READY_TO_HARVEST';
  let statusReason = 'Liquid pool & CoinGecko safety checks passed — ready to harvest';

  if (!liquidPool) {
    status = 'ILLIQUID_SKIPPED';
    statusReason = `Too illiquid to sell cleanly (pool reserve $${Math.round(topReserve).toLocaleString()} < $10,000) — skipped`;
  } else if (!healthyGtScore) {
    status = 'ILLIQUID_SKIPPED';
    statusReason = `CoinGecko GT safety score too low (${gtScore ?? 'N/A'} < ${MIN_GT_SCORE}) — skipped`;
  } else if (!meaningfulOutput) {
    status = 'ILLIQUID_SKIPPED';
    statusReason = 'Estimated swap output is <= $1.00 — too small to harvest cleanly — skipped';
  } else if (!worthGasFee) {
    status = 'ILLIQUID_SKIPPED';
    statusReason = 'Estimated tax savings do not exceed Solana network fee — skipped';
  }

  const costBasisUsd =
    avgCostUsd > 0
      ? avgCostUsd * sellableBalance
      : Math.max(0, currentValueUsd - scaledUnrealizedUsd);

  return {
    mint: input.mint,
    symbol: input.symbol.toUpperCase(),
    name: input.name,
    logoUrl: input.logoUrl ?? null,
    decimals: input.decimals,
    balance: sellableBalance,
    balanceAtomic: toAtomicAmountString(sellableBalance, input.decimals),
    currentPriceUsd: priceUsd,
    currentValueUsd: round2(currentValueUsd),
    avgCostUsd,
    costBasisUsd: round2(costBasisUsd),
    unrealizedPnlUsd: round2(scaledUnrealizedUsd),
    unrealizedPnlFiat: round2(scaledUnrealizedUsd * fxRate),
    estimatedTaxSavingsFiat: round2(estimatedTaxSavingsUsd * fxRate),
    topPoolAddress: input.topPoolAddress ?? null,
    topPoolReserveUsd: round2(topReserve),
    totalReserveUsd: round2(totalReserve),
    gtScore,
    mintAuthority: input.mintAuthority ?? null,
    freezeAuthority: input.freezeAuthority ?? null,
    status,
    statusReason,
    safetyFlags,
    cgSourceEndpoint:
      input.cgSourceEndpoint ??
      `/onchain/networks/solana/tokens/${input.mint}?include=top_pools`,
  };
}

export function partitionHarvestCandidates(
  inputs: HarvestCandidateInput[],
  options: { currency?: SupportedCurrency; fxRate?: number; taxRate?: number } = {}
): {
  readyToHarvest: HarvestPosition[];
  illiquidSkipped: HarvestPosition[];
} {
  const readyToHarvest: HarvestPosition[] = [];
  const illiquidSkipped: HarvestPosition[] = [];

  for (const item of inputs) {
    const evaluated = evaluateHarvestCandidate(item, options);
    if (!evaluated) continue;
    if (evaluated.status === 'READY_TO_HARVEST') {
      readyToHarvest.push(evaluated);
    } else {
      illiquidSkipped.push(evaluated);
    }
  }

  readyToHarvest.sort((a, b) => a.unrealizedPnlUsd - b.unrealizedPnlUsd);
  illiquidSkipped.sort((a, b) => a.unrealizedPnlUsd - b.unrealizedPnlUsd);

  return { readyToHarvest, illiquidSkipped };
}
