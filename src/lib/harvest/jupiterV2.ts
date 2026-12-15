import { normalizeMintForCoinGecko } from '@/lib/coingecko/client';
import {
  HARVEST_TARGET_ASSETS,
  type HarvestTargetAsset,
} from '@/lib/constants';

export { HARVEST_TARGET_ASSETS, type HarvestTargetAsset };
export const JUPITER_SWAP_V2_BASE = 'https://api.jup.ag/swap/v2';

export function getJupiterApiKey(): string | null {
  const raw = process.env.JUPITER_API_KEY?.trim() ?? '';
  if (!raw || raw === 'optional_jupiter_api_key') return null;
  return raw;
}

export interface JupiterOrderQuote {
  inputMint: string;
  outputMint: string;
  inAmountAtomic: string;
  outAmountAtomic: string;
  outAmountUi: number;
  estimatedOutUsd: number;
  priceImpactPct: number;
  requestId: string | null;
  transaction: string | null;
  quoteSource: 'jupiter_v2_order' | 'jupiter_v2_keyless_quote' | 'coingecko_spot_estimate';
  warning?: string;
}

export async function getJupiterOrder(params: {
  inputMint: string;
  outputMint: string;
  outputDecimals?: number;
  amountAtomic: string;
  taker?: string | null;
  fallbackInUsd?: number;
  fallbackOutPriceUsd?: number;
  simulateOnly?: boolean;
}): Promise<JupiterOrderQuote> {
  const inputMint = normalizeMintForCoinGecko('solana', params.inputMint);
  const outputMint = normalizeMintForCoinGecko('solana', params.outputMint);
  const outDecimals = params.outputDecimals ?? 6;
  const fallbackUsd = Math.max(0, params.fallbackInUsd ?? 0);
  // Unknown output price => we can still estimate USD out, but not the token amount.
  const outPriceKnown = params.fallbackOutPriceUsd !== undefined && params.fallbackOutPriceUsd > 0;
  const outPrice = outPriceKnown ? (params.fallbackOutPriceUsd as number) : 1;

  if (params.simulateOnly) {
    const outUi = outPriceKnown ? (fallbackUsd * 0.996) / outPrice : 0;
    const outAtomic = Math.max(0, Math.floor(outUi * 10 ** outDecimals)).toString();
    return {
      inputMint,
      outputMint,
      inAmountAtomic: params.amountAtomic,
      outAmountAtomic: outAtomic,
      outAmountUi: outUi,
      estimatedOutUsd: fallbackUsd * 0.996,
      priceImpactPct: 0.4,
      requestId: null,
      transaction: null,
      quoteSource: 'coingecko_spot_estimate',
      warning: 'Interactive demo preview — priced from live CoinGecko data.',
    };
  }

  const jupKey = getJupiterApiKey();
  const query = new URLSearchParams({
    inputMint,
    outputMint,
    amount: params.amountAtomic,
  });
  if (params.taker && jupKey) {
    query.set('taker', params.taker);
  }

  const headers: Record<string, string> = {
    accept: 'application/json',
  };
  if (jupKey) {
    headers['x-api-key'] = jupKey;
  }

  try {
    const res = await fetch(`${JUPITER_SWAP_V2_BASE}/order?${query.toString()}`, {
      method: 'GET',
      headers,
      cache: 'no-store',
      signal: AbortSignal.timeout(10000),
    });

    if (res.ok) {
      const data = (await res.json()) as Record<string, unknown>;
      const outAtomic = String(data.outAmount ?? '0');
      const outUi = Number(outAtomic) / 10 ** outDecimals;
      const estimatedOutUsd =
        typeof data.outUsdValue === 'number'
          ? data.outUsdValue
          : outPriceKnown
            ? outUi * outPrice
            : fallbackUsd;

      return {
        inputMint,
        outputMint,
        inAmountAtomic: params.amountAtomic,
        outAmountAtomic: outAtomic,
        outAmountUi: Number.isFinite(outUi) ? outUi : 0,
        estimatedOutUsd: Number.isFinite(estimatedOutUsd) ? estimatedOutUsd : fallbackUsd,
        priceImpactPct: Number(data.priceImpactPct ?? 0) || 0,
        requestId: typeof data.requestId === 'string' ? data.requestId : null,
        transaction: typeof data.transaction === 'string' && data.transaction ? data.transaction : null,
        quoteSource:
          typeof data.transaction === 'string' && data.transaction
            ? 'jupiter_v2_order'
            : 'jupiter_v2_keyless_quote',
        warning:
          !jupKey
            ? 'Jupiter API key not set — showing live keyless quote. Add JUPITER_API_KEY in .env.local to sign mainnet swaps.'
            : undefined,
      };
    }
  } catch {
    // Fall through to CoinGecko spot estimate
  }

  const outUi = outPriceKnown ? (fallbackUsd * 0.995) / outPrice : 0;
  const outAtomic = Math.max(0, Math.floor(outUi * 10 ** outDecimals)).toString();
  return {
    inputMint,
    outputMint,
    inAmountAtomic: params.amountAtomic,
    outAmountAtomic: outAtomic,
    outAmountUi: outUi,
    estimatedOutUsd: fallbackUsd * 0.995,
    priceImpactPct: 0.5,
    requestId: null,
    transaction: null,
    quoteSource: 'coingecko_spot_estimate',
    warning: jupKey
      ? 'Jupiter quote temporarily unavailable — using live CoinGecko pool spot estimate.'
      : 'JUPITER_API_KEY is not configured yet — showing live CoinGecko swap estimate. Add a free key from portal.jup.ag to build executable transactions.',
  };
}

export interface JupiterExecuteResult {
  status: 'Success' | 'Failed';
  signature: string | null;
  explorerUrl: string | null;
  error?: string;
}

export async function executeJupiterOrder(params: {
  signedTransaction: string;
  requestId: string;
}): Promise<JupiterExecuteResult> {
  const jupKey = getJupiterApiKey();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    accept: 'application/json',
  };
  if (jupKey) {
    headers['x-api-key'] = jupKey;
  }

  const res = await fetch(`${JUPITER_SWAP_V2_BASE}/execute`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      signedTransaction: params.signedTransaction,
      requestId: params.requestId,
    }),
    signal: AbortSignal.timeout(25000),
  });

  const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  const signature = typeof body.signature === 'string' ? body.signature : null;

  if (!res.ok || body.status === 'Failed') {
    return {
      status: 'Failed',
      signature,
      explorerUrl: signature ? `https://solscan.io/tx/${signature}` : null,
      error:
        typeof body.error === 'string'
          ? body.error
          : `Jupiter Swap v2 execute failed (HTTP ${res.status})`,
    };
  }

  return {
    status: 'Success',
    signature,
    explorerUrl: signature ? `https://solscan.io/tx/${signature}` : null,
  };
}
