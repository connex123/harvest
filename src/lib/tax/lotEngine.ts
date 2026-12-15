import type { RawWalletTrade, RawWalletTransfer } from '@/lib/coingecko/client';
import { SOLANA_NATIVE_MINT, SOLANA_WRAPPED_MINT } from '@/lib/constants';
import {
  AccountingMethod,
  ChainId,
  DisposalEvent,
  FxRates,
  HarvestPosition,
  MethodTaxSummary,
  NormalizedTransaction,
  SpamDustToken,
  SupportedCurrency,
  TaxCalculationResult,
  TaxLot,
} from '@/lib/tax/types';

export const SECONDS_PER_DAY = 86400;
/** The tax year Harvest reports on. Disposals outside it still consume lots but are not reported. */
export const DEFAULT_TAX_YEAR = 2026;
export const LONG_TERM_THRESHOLD_SEC = 365 * SECONDS_PER_DAY;

const USD_STABLECOIN_MINTS = new Set<string>([
  'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', // Solana USDC
  'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB', // Solana USDT
  '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48', // ETH USDC
  '0xdac17f958d2ee523a2206206994597c13d831ec7', // ETH USDT
  '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913', // Base USDC
]);

export function safeNum(val: number | null | undefined, fallback = 0): number {
  if (val === null || val === undefined || !Number.isFinite(val)) return fallback;
  return val;
}

export function round2(val: number): number {
  const r = Math.round((safeNum(val) + Number.EPSILON) * 100) / 100;
  return Object.is(r, -0) || Math.abs(r) < 0.005 ? 0 : r;
}

export function isStablecoinMint(mint: string): boolean {
  return USD_STABLECOIN_MINTS.has(mint) || USD_STABLECOIN_MINTS.has(mint.toLowerCase());
}

export function isLikelySpamSymbolOrName(symbol: string, name?: string): boolean {
  const hay = `${symbol} ${name ?? ''}`.toLowerCase();
  return (
    /https?:\/\/|\.com\b|\.io\b|\.xyz\b|\.org\b|\.net\b/.test(hay) ||
    /\b(air-?drop|claim|voucher|reward|t\.me|free\s*drop|bonus\s*nft)\b/.test(hay)
  );
}

function normalizeLotMint(chain: ChainId, mint: string): string {
  const clean = mint.trim();
  if (chain === 'solana' && clean === SOLANA_NATIVE_MINT) {
    return SOLANA_WRAPPED_MINT;
  }
  return clean;
}

export function normalizeWalletHistory(params: {
  chain: ChainId;
  trades: RawWalletTrade[];
  transfers: RawWalletTransfer[];
}): NormalizedTransaction[] {
  const { chain, trades, transfers } = params;
  const normalized: NormalizedTransaction[] = [];
  const tradeLegKeys = new Set<string>();

  for (const trade of trades) {
    const epochSec = Math.floor((Date.parse(trade.blockTimestamp) || Date.now()) / 1000);
    const iso = new Date(epochSec * 1000).toISOString();
    const volumeUsd = safeNum(trade.volumeInUsd, 0);

    // Leg 0: Disposal of fromTokenAddress
    if (trade.fromTokenAddress && trade.fromTokenAmount > 0) {
      const fromMint = normalizeLotMint(chain, trade.fromTokenAddress);
      const unitUsd =
        trade.fromTokenPriceUsd !== null && trade.fromTokenPriceUsd > 0
          ? trade.fromTokenPriceUsd
          : volumeUsd > 0
            ? volumeUsd / trade.fromTokenAmount
            : isStablecoinMint(fromMint)
              ? 1
              : null;
      const totalUsd = unitUsd !== null ? unitUsd * trade.fromTokenAmount : volumeUsd > 0 ? volumeUsd : null;

      tradeLegKeys.add(`${trade.txHash}:out:${fromMint.toLowerCase()}`);
      normalized.push({
        id: `${trade.id}_sell`,
        txHash: trade.txHash,
        legIndex: 0,
        chain,
        type: 'SELL',
        mint: fromMint,
        symbol: (
          trade.fromTokenSymbol ||
          (fromMint === SOLANA_WRAPPED_MINT ? 'SOL' : 'TOKEN')
        ).toUpperCase(),
        quantity: trade.fromTokenAmount,
        timestampUtc: iso,
        epochSec,
        poolAddress: trade.poolAddress,
        unitPriceUsd: unitUsd,
        totalUsd,
        cgSourceEndpoint: `/onchain/networks/${chain}/wallets/{address}/trades`,
        cgCandleTimestamp: iso,
        unpriced: unitUsd === null,
      });
    }

    // Leg 1: Acquisition of toTokenAddress
    if (trade.toTokenAddress && trade.toTokenAmount > 0) {
      const toMint = normalizeLotMint(chain, trade.toTokenAddress);
      const unitUsd =
        trade.toTokenPriceUsd !== null && trade.toTokenPriceUsd > 0
          ? trade.toTokenPriceUsd
          : volumeUsd > 0
            ? volumeUsd / trade.toTokenAmount
            : isStablecoinMint(toMint)
              ? 1
              : null;
      const totalUsd = unitUsd !== null ? unitUsd * trade.toTokenAmount : volumeUsd > 0 ? volumeUsd : null;

      tradeLegKeys.add(`${trade.txHash}:in:${toMint.toLowerCase()}`);
      normalized.push({
        id: `${trade.id}_buy`,
        txHash: trade.txHash,
        legIndex: 1,
        chain,
        type: 'BUY',
        mint: toMint,
        symbol: (
          trade.toTokenSymbol ||
          (toMint === SOLANA_WRAPPED_MINT ? 'SOL' : 'TOKEN')
        ).toUpperCase(),
        quantity: trade.toTokenAmount,
        timestampUtc: iso,
        epochSec,
        poolAddress: trade.poolAddress,
        unitPriceUsd: unitUsd,
        totalUsd,
        cgSourceEndpoint: `/onchain/networks/${chain}/wallets/{address}/trades`,
        cgCandleTimestamp: iso,
        unpriced: unitUsd === null,
      });
    }
  }

  for (const tr of transfers) {
    const trMint = normalizeLotMint(chain, tr.tokenAddress);
    const key = `${tr.txHash}:${tr.direction}:${trMint.toLowerCase()}`;
    if (tr.txHash && tradeLegKeys.has(key)) {
      continue;
    }

    const epochSec = Math.floor((Date.parse(tr.blockTimestamp) || Date.now()) / 1000);
    const iso = new Date(epochSec * 1000).toISOString();
    const stableUnit = isStablecoinMint(trMint) ? 1 : null;
    const isSpam = isLikelySpamSymbolOrName(tr.symbol, tr.name);

    normalized.push({
      id: tr.id,
      txHash: tr.txHash,
      legIndex: tr.direction === 'in' ? 2 : 3,
      chain,
      type: tr.direction === 'in' ? 'TRANSFER_IN' : 'TRANSFER_OUT',
      mint: trMint,
      symbol: (trMint === SOLANA_WRAPPED_MINT ? 'SOL' : tr.symbol).toUpperCase(),
      name: tr.name,
      decimals: tr.decimals,
      quantity: tr.amount,
      timestampUtc: iso,
      epochSec,
      poolAddress: null,
      unitPriceUsd: stableUnit,
      totalUsd: stableUnit !== null ? stableUnit * tr.amount : null,
      cgSourceEndpoint: `/onchain/networks/${chain}/wallets/{address}/transfers`,
      cgCandleTimestamp: iso,
      unpriced: stableUnit === null,
      isDustOrSpam: isSpam,
      dustReason: isSpam ? 'Spam / promotional airdrop pattern filtered' : undefined,
    });
  }

  return sortTransactionsChronologically(normalized);
}

export function sortTransactionsChronologically(
  transactions: NormalizedTransaction[]
): NormalizedTransaction[] {
  return transactions.slice().sort((a, b) => {
    if (a.epochSec !== b.epochSec) return a.epochSec - b.epochSec;
    if (a.txHash !== b.txHash) return a.txHash.localeCompare(b.txHash);
    if (a.legIndex !== b.legIndex) return a.legIndex - b.legIndex;
    return a.id.localeCompare(b.id);
  });
}

function selectLotIndex(lots: TaxLot[], method: AccountingMethod): number {
  let chosenIdx = -1;
  for (let i = 0; i < lots.length; i += 1) {
    const lot = lots[i];
    if (lot.remainingQty <= 1e-12) continue;
    if (chosenIdx === -1) {
      chosenIdx = i;
      continue;
    }
    const best = lots[chosenIdx];
    if (method === 'FIFO') {
      if (lot.acquiredEpochSec < best.acquiredEpochSec) {
        chosenIdx = i;
      }
    } else if (method === 'LIFO') {
      if (lot.acquiredEpochSec > best.acquiredEpochSec) {
        chosenIdx = i;
      }
    } else {
      // HIFO: highest unit cost first; oldest lot breaks ties
      if (
        lot.unitCostUsd > best.unitCostUsd + 1e-12 ||
        (Math.abs(lot.unitCostUsd - best.unitCostUsd) <= 1e-12 &&
          lot.acquiredEpochSec < best.acquiredEpochSec)
      ) {
        chosenIdx = i;
      }
    }
  }
  return chosenIdx;
}

export interface TaxEngineOptions {
  currency?: SupportedCurrency;
  fxRate?: number;
  fxRates?: FxRates;
  taxRate?: number;
  currentPricesUsd?: Record<string, number>;
  taxYear?: number;
}

export function calculateTaxForMethod(
  transactions: NormalizedTransaction[],
  method: AccountingMethod,
  options: TaxEngineOptions = {}
): MethodTaxSummary {
  const currency: SupportedCurrency = options.currency ?? 'USD';
  const fxRate = safeNum(
    options.fxRate ?? (options.fxRates ? options.fxRates[currency] : 1),
    1
  );
  const taxRate = Math.max(0, Math.min(0.6, safeNum(options.taxRate, 0.25)));
  const currentPricesUsd = options.currentPricesUsd ?? {};
  const taxYear = options.taxYear ?? DEFAULT_TAX_YEAR;
  const isInTaxYear = (epochSec: number) => new Date(epochSec * 1000).getUTCFullYear() === taxYear;

  const sorted = sortTransactionsChronologically(transactions);
  const lotsByAsset = new Map<string, TaxLot[]>();
  const disposals: DisposalEvent[] = [];
  let filteredDustDisposalsCount = 0;
  let otherYearDisposalsCount = 0;
  let unpricedDisposalsCount = 0;
  let transfersOutCount = 0;

  for (const tx of sorted) {
    if (tx.isDustOrSpam) continue;
    const qty = safeNum(tx.quantity, 0);
    if (qty <= 1e-12) continue;

    const assetKey = `${tx.chain}:${tx.mint}`;
    if (!lotsByAsset.has(assetKey)) {
      lotsByAsset.set(assetKey, []);
    }
    const assetLots = lotsByAsset.get(assetKey)!;

    const knownUnitPriceUsd: number | null =
      tx.unitPriceUsd !== null && Number.isFinite(tx.unitPriceUsd) && tx.unitPriceUsd >= 0
        ? tx.unitPriceUsd
        : tx.totalUsd !== null && Number.isFinite(tx.totalUsd) && qty > 0
          ? tx.totalUsd / qty
          : isStablecoinMint(tx.mint)
            ? 1
            : null;
    const unitPriceUsd = knownUnitPriceUsd ?? 0;

    if (tx.type === 'BUY' || tx.type === 'TRANSFER_IN') {
      // Tokens received by transfer keep whatever basis they had before (self-transfer) or
      // their market value on arrival (airdrop / payment). We can't tell which, so the lot is
      // flagged for review unless it's a USD stablecoin.
      const basisNeedsReview =
        knownUnitPriceUsd === null ||
        Boolean(tx.unpriced) ||
        (tx.type === 'TRANSFER_IN' && !isStablecoinMint(tx.mint));
      assetLots.push({
        id: `lot_${tx.id}`,
        chain: tx.chain,
        mint: tx.mint,
        symbol: tx.symbol,
        acquiredAtUtc: tx.timestampUtc,
        acquiredEpochSec: tx.epochSec,
        remainingQty: qty,
        originalQty: qty,
        unitCostUsd: unitPriceUsd,
        unitCostFiat: unitPriceUsd * fxRate,
        cgSourceEndpoint: tx.cgSourceEndpoint,
        cgCandleTimestamp: tx.cgCandleTimestamp,
        missingBasis: basisNeedsReview,
      });
      continue;
    }

    // TRANSFER_OUT is not a sale: the units (and their basis) leave this wallet without a
    // taxable event. Remove them from the lot queue but don't record a disposal.
    if (tx.type === 'TRANSFER_OUT') {
      transfersOutCount += 1;
      let remainingToMove = qty;
      while (remainingToMove > 1e-12) {
        const lotIdx = selectLotIndex(assetLots, method);
        if (lotIdx === -1) break;
        const moved = Math.min(remainingToMove, assetLots[lotIdx].remainingQty);
        assetLots[lotIdx].remainingQty -= moved;
        remainingToMove -= moved;
      }
      continue;
    }

    const reportable = isInTaxYear(tx.epochSec);
    // A sale we couldn't price can't be reported honestly: proceeds of $0 would invent a loss.
    // Consume the lots so later sales stay correct, but leave it out of the totals and flag it.
    const unpricedSale = knownUnitPriceUsd === null;
    if (reportable && unpricedSale) unpricedDisposalsCount += 1;
    if (!reportable) otherYearDisposalsCount += 1;
    const recordDisposal = reportable && !unpricedSale;

    // Disposal: SELL
    let remainingToDispose = qty;
    let sliceIndex = 0;

    while (remainingToDispose > 1e-12) {
      const lotIdx = selectLotIndex(assetLots, method);
      if (lotIdx === -1) {
        // No open lots left -> missing prior cost basis
        const isStable = isStablecoinMint(tx.mint);
        const fallbackUnitCost = isStable ? 1 : 0;
        const costUsd = remainingToDispose * fallbackUnitCost;
        const proceedsUsd = remainingToDispose * unitPriceUsd;
        const gainUsd = proceedsUsd - costUsd;

        if (!recordDisposal) {
          remainingToDispose = 0;
          break;
        }

        if (proceedsUsd < 0.05 && costUsd < 0.05 && Math.abs(gainUsd) < 0.05) {
          filteredDustDisposalsCount += 1;
          remainingToDispose = 0;
          break;
        }

        disposals.push({
          id: `disp_${tx.id}_${sliceIndex}`,
          txHash: tx.txHash,
          chain: tx.chain,
          assetSymbol: tx.symbol,
          mint: tx.mint,
          quantity: remainingToDispose,
          acquiredAtUtc: tx.timestampUtc,
          disposedAtUtc: tx.timestampUtc,
          holdingDays: 0,
          holdingPeriod: 'SHORT_TERM',
          costBasisUsd: costUsd,
          proceedsUsd,
          gainLossUsd: gainUsd,
          costBasisFiat: costUsd * fxRate,
          proceedsFiat: proceedsUsd * fxRate,
          gainLossFiat: gainUsd * fxRate,
          cgSourceEndpoint: tx.cgSourceEndpoint,
          cgCandleTimestamp: tx.cgCandleTimestamp,
          missingBasisWarning: !isStable,
        });
        remainingToDispose = 0;
        break;
      }

      const lot = assetLots[lotIdx];
      const consumedQty = Math.min(remainingToDispose, lot.remainingQty);
      lot.remainingQty -= consumedQty;
      remainingToDispose -= consumedQty;

      const deltaSec = Math.max(0, tx.epochSec - lot.acquiredEpochSec);
      const holdingDays = Math.floor(deltaSec / SECONDS_PER_DAY);
      const holdingPeriod = deltaSec > LONG_TERM_THRESHOLD_SEC ? 'LONG_TERM' : 'SHORT_TERM';

      const costUsd = consumedQty * lot.unitCostUsd;
      const proceedsUsd = consumedQty * unitPriceUsd;
      const gainUsd = proceedsUsd - costUsd;

      if (!recordDisposal) {
        sliceIndex += 1;
        continue;
      }

      if (proceedsUsd < 0.05 && costUsd < 0.05 && Math.abs(gainUsd) < 0.05) {
        filteredDustDisposalsCount += 1;
        sliceIndex += 1;
        continue;
      }

      disposals.push({
        id: `disp_${tx.id}_${sliceIndex}`,
        txHash: tx.txHash,
        chain: tx.chain,
        assetSymbol: tx.symbol,
        mint: tx.mint,
        quantity: consumedQty,
        acquiredAtUtc: lot.acquiredAtUtc,
        disposedAtUtc: tx.timestampUtc,
        holdingDays,
        holdingPeriod,
        costBasisUsd: costUsd,
        proceedsUsd,
        gainLossUsd: gainUsd,
        costBasisFiat: costUsd * fxRate,
        proceedsFiat: proceedsUsd * fxRate,
        gainLossFiat: gainUsd * fxRate,
        cgSourceEndpoint: tx.cgSourceEndpoint,
        cgCandleTimestamp: tx.cgCandleTimestamp,
        missingBasisWarning: Boolean(lot.missingBasis || tx.unpriced),
      });
      sliceIndex += 1;
    }
  }

  let totalProceedsUsd = 0;
  let totalCostBasisUsd = 0;
  let shortTermGainUsd = 0;
  let longTermGainUsd = 0;
  let missingBasisCount = 0;

  for (const d of disposals) {
    totalProceedsUsd += d.proceedsUsd;
    totalCostBasisUsd += d.costBasisUsd;
    if (d.holdingPeriod === 'LONG_TERM') {
      longTermGainUsd += d.gainLossUsd;
    } else {
      shortTermGainUsd += d.gainLossUsd;
    }
    if (d.missingBasisWarning) {
      missingBasisCount += 1;
    }
  }

  const netGainLossUsd = shortTermGainUsd + longTermGainUsd;
  const openLots: TaxLot[] = [];
  let unrealizedGainUsd = 0;
  let unrealizedLossUsd = 0;

  for (const lots of lotsByAsset.values()) {
    for (const lot of lots) {
      if (lot.remainingQty <= 1e-10) continue;
      openLots.push(lot);
      const spotUsd =
        currentPricesUsd[`${lot.chain}:${lot.mint}`] ??
        currentPricesUsd[lot.mint] ??
        (isStablecoinMint(lot.mint) ? 1 : null);
      if (spotUsd !== null && Number.isFinite(spotUsd)) {
        const diff = (spotUsd - lot.unitCostUsd) * lot.remainingQty;
        if (diff >= 0) unrealizedGainUsd += diff;
        else unrealizedLossUsd += diff;
      }
    }
  }

  const netGainLossFiat = round2(netGainLossUsd * fxRate);
  const estimatedTaxFiat = round2(Math.max(0, netGainLossFiat * taxRate));
  const ordinaryCapFiat = 3000 * fxRate;
  const ordinaryIncomeOffsetFiat =
    netGainLossFiat < 0 ? round2(Math.min(Math.abs(netGainLossFiat), ordinaryCapFiat)) : 0;
  const lossCarryforwardFiat =
    netGainLossFiat < 0 ? round2(Math.max(0, Math.abs(netGainLossFiat) - ordinaryCapFiat)) : 0;

  return {
    method,
    totalProceedsUsd: round2(totalProceedsUsd),
    totalCostBasisUsd: round2(totalCostBasisUsd),
    shortTermGainUsd: round2(shortTermGainUsd),
    longTermGainUsd: round2(longTermGainUsd),
    netGainLossUsd: round2(netGainLossUsd),
    totalProceedsFiat: round2(totalProceedsUsd * fxRate),
    totalCostBasisFiat: round2(totalCostBasisUsd * fxRate),
    shortTermGainFiat: round2(shortTermGainUsd * fxRate),
    longTermGainFiat: round2(longTermGainUsd * fxRate),
    netGainLossFiat,
    estimatedTaxFiat,
    unrealizedGainUsd: round2(unrealizedGainUsd),
    unrealizedLossUsd: round2(unrealizedLossUsd),
    unrealizedGainFiat: round2(unrealizedGainUsd * fxRate),
    unrealizedLossFiat: round2(unrealizedLossUsd * fxRate),
    disposalsCount: disposals.length,
    filteredDustDisposalsCount,
    taxYear,
    otherYearDisposalsCount,
    unpricedDisposalsCount,
    transfersOutCount,
    missingBasisCount,
    ordinaryIncomeOffsetFiat,
    lossCarryforwardFiat,
    disposals,
    openLots,
  };
}

export function formatCurrencyAmount(amount: number, currency: SupportedCurrency): string {
  const safe = safeNum(amount, 0);
  const clean = Math.abs(safe) < 0.005 ? 0 : safe;
  const abs = Math.abs(clean);
  try {
    const formattedAbs = new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency,
      maximumFractionDigits: currency === 'NGN' ? 0 : 2,
    }).format(abs);
    return clean < 0 ? `-${formattedAbs}` : formattedAbs;
  } catch {
    return `${clean < 0 ? '-' : ''}${currency} ${abs.toFixed(2)}`;
  }
}

export function formatTokenPrice(
  priceUsd: number | null | undefined,
  currency: SupportedCurrency = 'USD',
  fxRate = 1
): string {
  if (priceUsd === null || priceUsd === undefined || !Number.isFinite(priceUsd)) {
    return 'Unvalued';
  }
  const fiat = priceUsd * safeNum(fxRate, 1);
  const abs = Math.abs(fiat);
  const decimals = abs >= 1 ? 2 : abs >= 0.01 ? 4 : 6;
  try {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency,
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    }).format(fiat);
  } catch {
    return `${currency} ${fiat.toFixed(decimals)}`;
  }
}

export function compareTaxMethods(
  transactions: NormalizedTransaction[],
  options: TaxEngineOptions = {}
): TaxCalculationResult {
  const currency: SupportedCurrency = options.currency ?? 'USD';
  const fxRate = safeNum(
    options.fxRate ?? (options.fxRates ? options.fxRates[currency] : 1),
    1
  );
  const taxRate = Math.max(0, Math.min(0.6, safeNum(options.taxRate, 0.25)));

  const spamDustTokens: SpamDustToken[] = [];
  const seenSpam = new Set<string>();
  for (const tx of transactions) {
    if (!tx.isDustOrSpam) continue;
    const key = `${tx.chain}:${tx.mint}`;
    if (seenSpam.has(key)) continue;
    seenSpam.add(key);
    spamDustTokens.push({
      chain: tx.chain,
      mint: tx.mint,
      symbol: tx.symbol,
      reason: tx.dustReason || 'Low-value spam / illiquid airdrop excluded',
    });
  }

  const fifo = calculateTaxForMethod(transactions, 'FIFO', { ...options, currency, fxRate, taxRate });
  const lifo = calculateTaxForMethod(transactions, 'LIFO', { ...options, currency, fxRate, taxRate });
  const hifo = calculateTaxForMethod(transactions, 'HIFO', { ...options, currency, fxRate, taxRate });

  const methods: Record<AccountingMethod, MethodTaxSummary> = {
    FIFO: fifo,
    LIFO: lifo,
    HIFO: hifo,
  };

  // Pick method yielding lowest taxable net gain (or largest tax-loss cushion)
  const ordered: AccountingMethod[] = ['HIFO', 'LIFO', 'FIFO'];
  let optimalMethod: AccountingMethod = 'FIFO';
  for (const m of ordered) {
    if (methods[m].netGainLossFiat < methods[optimalMethod].netGainLossFiat - 0.005) {
      optimalMethod = m;
    }
  }

  const gainReductionVsFifoFiat = round2(
    Math.max(0, fifo.netGainLossFiat - methods[optimalMethod].netGainLossFiat)
  );
  const estimatedTaxSavingsFiat = round2(
    Math.max(0, fifo.estimatedTaxFiat - methods[optimalMethod].estimatedTaxFiat)
  );

  const pct = Math.round(taxRate * 100);
  const optimalSummary = methods[optimalMethod];
  let savingsExplanation: string;
  if (gainReductionVsFifoFiat > 0.5 && estimatedTaxSavingsFiat > 0.5) {
    savingsExplanation = `Using ${optimalMethod} instead of FIFO lowers your 2026 taxable gains by ${formatCurrencyAmount(
      gainReductionVsFifoFiat,
      currency
    )} (saving ~${formatCurrencyAmount(estimatedTaxSavingsFiat, currency)} at a ${pct}% estimated rate).`;
  } else if (gainReductionVsFifoFiat > 0.5 && optimalSummary.netGainLossFiat < 0) {
    savingsExplanation = `Using ${optimalMethod} instead of FIFO shifts your 2026 net position by ${formatCurrencyAmount(
      gainReductionVsFifoFiat,
      currency
    )}, leaving $0 crypto tax owed plus ${formatCurrencyAmount(
      optimalSummary.ordinaryIncomeOffsetFiat,
      currency
    )} in ordinary-income offset${
      optimalSummary.lossCarryforwardFiat > 0
        ? ` and ${formatCurrencyAmount(optimalSummary.lossCarryforwardFiat, currency)} carried forward`
        : ''
    }.`;
  } else if (optimalSummary.netGainLossFiat < 0) {
    savingsExplanation = `Your 2026 disposals show a net loss of ${formatCurrencyAmount(
      Math.abs(optimalSummary.netGainLossFiat),
      currency
    )} — $0 crypto tax owed, with up to ${formatCurrencyAmount(
      optimalSummary.ordinaryIncomeOffsetFiat,
      currency
    )} usable against ordinary income.`;
  } else {
    savingsExplanation = `Your synced disposals yield identical 2026 results across FIFO, LIFO, and HIFO (single-lot holdings or missing prior basis).`;
  }

  return {
    currency,
    fxRate,
    taxRate,
    methods,
    optimalMethod,
    gainReductionVsFifoFiat,
    estimatedTaxSavingsFiat,
    savingsExplanation,
    missingBasisTotalCount: methods[optimalMethod].missingBasisCount,
    spamDustCount: spamDustTokens.length,
    spamDustTokens,
  };
}

export interface PostHarvestProjection {
  method: AccountingMethod;
  currency: SupportedCurrency;
  baselineNetGainFiat: number;
  projectedNetGainFiat: number;
  harvestedLossFiat: number;
  baselineTaxFiat: number;
  projectedTaxFiat: number;
  projectedTaxSavingsFiat: number;
  ordinaryIncomeOffsetFiat: number;
  lossCarryforwardFiat: number;
  estimatedProceedsUsd: number;
}

export function simulatePostHarvestTax(
  currentResult: TaxCalculationResult,
  selectedPositions: HarvestPosition[],
  method: AccountingMethod,
  taxRate = currentResult.taxRate
): PostHarvestProjection {
  const base = currentResult.methods[method];
  const fxRate = currentResult.fxRate || 1;
  const harvestedLossUsd = selectedPositions.reduce(
    (sum, p) => sum + Math.min(0, safeNum(p.unrealizedPnlUsd, 0)),
    0
  );
  const harvestedLossFiat = round2(harvestedLossUsd * fxRate);
  const estimatedProceedsUsd = round2(
    selectedPositions.reduce((sum, p) => sum + safeNum(p.currentValueUsd, 0), 0)
  );

  const baselineNetGainFiat = base.netGainLossFiat;
  const projectedNetGainFiat = round2(baselineNetGainFiat + harvestedLossFiat);
  const baselineTaxFiat = round2(Math.max(0, baselineNetGainFiat * taxRate));
  const projectedTaxFiat = round2(Math.max(0, projectedNetGainFiat * taxRate));
  const projectedTaxSavingsFiat = round2(Math.max(0, baselineTaxFiat - projectedTaxFiat));
  const ordinaryCapFiat = 3000 * fxRate;
  const ordinaryIncomeOffsetFiat =
    projectedNetGainFiat < 0
      ? round2(Math.min(Math.abs(projectedNetGainFiat), ordinaryCapFiat))
      : 0;
  const lossCarryforwardFiat =
    projectedNetGainFiat < 0
      ? round2(Math.max(0, Math.abs(projectedNetGainFiat) - ordinaryCapFiat))
      : 0;

  return {
    method,
    currency: currentResult.currency,
    baselineNetGainFiat,
    projectedNetGainFiat,
    harvestedLossFiat,
    baselineTaxFiat,
    projectedTaxFiat,
    projectedTaxSavingsFiat,
    ordinaryIncomeOffsetFiat,
    lossCarryforwardFiat,
    estimatedProceedsUsd,
  };
}
