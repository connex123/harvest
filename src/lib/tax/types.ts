export type SupportedCurrency = 'USD' | 'EUR' | 'GBP' | 'CAD' | 'AUD' | 'NGN';

export type AccountingMethod = 'FIFO' | 'LIFO' | 'HIFO';

export type ChainId = 'solana' | 'base' | 'eth';

export type HoldingPeriod = 'SHORT_TERM' | 'LONG_TERM';

export type FxRates = Record<SupportedCurrency, number>;

export const CURRENCY_SYMBOLS: Record<SupportedCurrency, string> = {
  USD: '$',
  EUR: '€',
  GBP: '£',
  CAD: 'CA$',
  AUD: 'A$',
  NGN: '₦',
};

export interface TokenSafetyFlags {
  mintRenounced: boolean;
  freezeRenounced: boolean;
  liquidPool: boolean;
  healthyGtScore: boolean;
}

export interface TokenMarketProfile {
  chain: ChainId;
  mint: string;
  symbol: string;
  name: string;
  decimals: number;
  logoUrl: string | null;
  priceUsd: number | null;
  priceChange24hPct: number | null;
  topPoolAddress: string | null;
  topPoolReserveUsd: number;
  totalReserveUsd: number;
  gtScore: number | null;
  mintAuthority: string | null;
  freezeAuthority: string | null;
}

export interface NormalizedTransaction {
  id: string;
  txHash: string;
  legIndex: number;
  chain: ChainId;
  type: 'BUY' | 'SELL' | 'TRANSFER_IN' | 'TRANSFER_OUT';
  mint: string;
  symbol: string;
  name?: string;
  decimals?: number;
  quantity: number;
  timestampUtc: string;
  epochSec: number;
  poolAddress?: string | null;
  unitPriceUsd: number | null;
  totalUsd: number | null;
  cgSourceEndpoint: string;
  cgCandleTimestamp: string;
  unpriced?: boolean;
  isDustOrSpam?: boolean;
  dustReason?: string;
}

export interface TaxLot {
  id: string;
  chain: ChainId;
  mint: string;
  symbol: string;
  acquiredAtUtc: string;
  acquiredEpochSec: number;
  remainingQty: number;
  originalQty: number;
  unitCostUsd: number;
  unitCostFiat: number;
  cgSourceEndpoint: string;
  cgCandleTimestamp: string;
  missingBasis?: boolean;
}

export interface DisposalEvent {
  id: string;
  txHash: string;
  chain: ChainId;
  assetSymbol: string;
  mint: string;
  quantity: number;
  acquiredAtUtc: string;
  disposedAtUtc: string;
  holdingDays: number;
  holdingPeriod: HoldingPeriod;
  costBasisUsd: number;
  proceedsUsd: number;
  gainLossUsd: number;
  costBasisFiat: number;
  proceedsFiat: number;
  gainLossFiat: number;
  cgSourceEndpoint: string;
  cgCandleTimestamp: string;
  missingBasisWarning: boolean;
}

export interface MethodTaxSummary {
  method: AccountingMethod;
  totalProceedsUsd: number;
  totalCostBasisUsd: number;
  shortTermGainUsd: number;
  longTermGainUsd: number;
  netGainLossUsd: number;
  totalProceedsFiat: number;
  totalCostBasisFiat: number;
  shortTermGainFiat: number;
  longTermGainFiat: number;
  netGainLossFiat: number;
  estimatedTaxFiat: number;
  unrealizedGainUsd: number;
  unrealizedLossUsd: number;
  unrealizedGainFiat: number;
  unrealizedLossFiat: number;
  disposalsCount: number;
  filteredDustDisposalsCount: number;
  /** Calendar year (UTC) whose disposals are reported. */
  taxYear: number;
  /** Sales outside the tax year: used to consume lots, not reported. */
  otherYearDisposalsCount: number;
  /** Tax-year sales with no price available: excluded from totals, need manual review. */
  unpricedDisposalsCount: number;
  /** Transfers out of the wallet, treated as non-taxable moves. */
  transfersOutCount: number;
  missingBasisCount: number;
  ordinaryIncomeOffsetFiat: number;
  lossCarryforwardFiat: number;
  disposals: DisposalEvent[];
  openLots: TaxLot[];
}

export interface SpamDustToken {
  chain: ChainId;
  mint: string;
  symbol: string;
  reason: string;
}

export interface TaxCalculationResult {
  currency: SupportedCurrency;
  fxRate: number;
  taxRate: number;
  methods: Record<AccountingMethod, MethodTaxSummary>;
  optimalMethod: AccountingMethod;
  gainReductionVsFifoFiat: number;
  estimatedTaxSavingsFiat: number;
  savingsExplanation: string;
  missingBasisTotalCount: number;
  spamDustCount: number;
  spamDustTokens: SpamDustToken[];
}

export type HarvestEligibilityStatus = 'READY_TO_HARVEST' | 'ILLIQUID_SKIPPED';

export interface HarvestPosition {
  mint: string;
  symbol: string;
  name: string;
  logoUrl: string | null;
  decimals: number;
  balance: number;
  balanceAtomic: string;
  currentPriceUsd: number;
  currentValueUsd: number;
  avgCostUsd: number;
  costBasisUsd: number;
  unrealizedPnlUsd: number;
  unrealizedPnlFiat: number;
  estimatedTaxSavingsFiat: number;
  topPoolAddress: string | null;
  topPoolReserveUsd: number;
  totalReserveUsd: number;
  gtScore: number | null;
  mintAuthority: string | null;
  freezeAuthority: string | null;
  status: HarvestEligibilityStatus;
  statusReason: string;
  safetyFlags: TokenSafetyFlags;
  cgSourceEndpoint: string;
}

export interface ApiTraceEntry {
  id: string;
  endpoint: string;
  network?: string;
  cacheHit: boolean;
  status: number;
  durationMs: number;
  timestampUtc: string;
  purpose: string;
  candleTimestamp?: string;
}

export interface WalletHoldingView {
  chain: ChainId;
  mint: string;
  symbol: string;
  name: string;
  decimals: number;
  logoUrl: string | null;
  balance: number;
  priceUsd: number | null;
  valueUsd: number | null;
  priceChange24hPct: number | null;
  avgCostUsd: number | null;
  unrealizedPnlUsd: number | null;
  realizedPnlUsd: number | null;
  topPoolReserveUsd: number;
  gtScore: number | null;
  isLongTailOrRwa?: boolean;
}

export interface WalletSyncPayload {
  mode: 'demo' | 'live';
  syncedAtUtc: string;
  solanaAddress: string;
  evmAddress: string | null;
  evmNetwork: 'base' | 'eth' | null;
  currency: SupportedCurrency;
  fxRates: FxRates;
  taxRate: number;
  holdings: WalletHoldingView[];
  transactions: NormalizedTransaction[];
  taxResult: TaxCalculationResult;
  harvestPositions: HarvestPosition[];
  skippedPositions: HarvestPosition[];
  warnings: string[];
  dataSourcesUsed: string[];
}
