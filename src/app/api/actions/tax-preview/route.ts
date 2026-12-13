import { NextRequest, NextResponse } from 'next/server';
import {
  getTokenMarketProfile,
  hasCoinGeckoApiKey,
  normalizeMintForCoinGecko,
  SOLANA_USDC_MINT,
  SOLANA_WRAPPED_MINT,
} from '@/lib/coingecko/client';
import { DEMO_MINTS } from '@/lib/demo/demoWallet';
import { toAtomicAmountString } from '@/lib/harvest/eligibility';
import { getJupiterOrder } from '@/lib/harvest/jupiterV2';
import { round2 } from '@/lib/tax/lotEngine';

export const dynamic = 'force-dynamic';

const ACTIONS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET,POST,PUT,OPTIONS',
  'Access-Control-Allow-Headers':
    'Content-Type, Authorization, Content-Encoding, Accept-Encoding, X-Accept-Action-Version, X-Accept-Blockchain-Ids',
  'X-Action-Version': '2.2',
  'X-Blockchain-Ids': 'solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp',
  'Cache-Control': 'no-store',
};

const KNOWN_BLINK_DEFAULTS: Record<
  string,
  { symbol: string; decimals: number; priceUsd: number; avgCostUsd: number; reserveUsd: number; gtScore: number }
> = {
  [SOLANA_WRAPPED_MINT]: {
    symbol: 'SOL',
    decimals: 9,
    priceUsd: 168.4,
    avgCostUsd: 192.4,
    reserveUsd: 124_000_000,
    gtScore: 98,
  },
  [DEMO_MINTS.WIF]: {
    symbol: 'WIF',
    decimals: 6,
    priceUsd: 0.84,
    avgCostUsd: 2.35,
    reserveUsd: 12_500_000,
    gtScore: 88,
  },
  [DEMO_MINTS.JUP]: {
    symbol: 'JUP',
    decimals: 6,
    priceUsd: 0.62,
    avgCostUsd: 1.48,
    reserveUsd: 18_400_000,
    gtScore: 95,
  },
  [DEMO_MINTS.PYTH]: {
    symbol: 'PYTH',
    decimals: 6,
    priceUsd: 0.19,
    avgCostUsd: 0.56,
    reserveUsd: 6_200_000,
    gtScore: 86,
  },
};

function getAppOrigin(request: NextRequest): string {
  const envUrl = process.env.NEXT_PUBLIC_APP_URL?.trim();
  if (envUrl && envUrl.startsWith('http')) {
    return envUrl.replace(/\/$/, '');
  }
  return request.nextUrl.origin;
}

export async function OPTIONS() {
  return new Response(null, {
    status: 204,
    headers: ACTIONS_HEADERS,
  });
}

export async function GET(request: NextRequest) {
  try {
    const sp = request.nextUrl.searchParams;
    const rawMint = sp.get('mint') || SOLANA_WRAPPED_MINT;
    const mint = normalizeMintForCoinGecko('solana', rawMint);
    const amountRaw = Number(sp.get('amount') || '10');
    const amount = Number.isFinite(amountRaw) && amountRaw > 0 ? amountRaw : 10;
    const methodParam = (sp.get('method') || 'HIFO').toUpperCase();
    const method = ['FIFO', 'LIFO', 'HIFO'].includes(methodParam) ? methodParam : 'HIFO';
    const avgCostParam = Number(sp.get('avgCostUsd'));

    const defaults = KNOWN_BLINK_DEFAULTS[mint] ?? {
      symbol: 'TOKEN',
      decimals: 6,
      priceUsd: 1,
      avgCostUsd: 1.4,
      reserveUsd: 150_000,
      gtScore: 75,
    };

    let symbol = defaults.symbol;
    let priceUsd = defaults.priceUsd;
    let reserveUsd = defaults.reserveUsd;
    let gtScore: number | null = defaults.gtScore;

    if (hasCoinGeckoApiKey()) {
      try {
        const profile = await getTokenMarketProfile('solana', mint);
        symbol = profile.symbol || symbol;
        if (profile.priceUsd !== null && profile.priceUsd > 0) {
          priceUsd = profile.priceUsd;
        }
        if (profile.topPoolReserveUsd > 0) {
          reserveUsd = profile.topPoolReserveUsd;
        }
        if (profile.gtScore !== null) {
          gtScore = profile.gtScore;
        }
      } catch {
        // Use fallback metadata if CoinGecko call fails
      }
    }

    const avgCostUsd =
      Number.isFinite(avgCostParam) && avgCostParam > 0
        ? avgCostParam
        : Math.max(defaults.avgCostUsd, priceUsd * 1.18);

    const proceedsUsd = round2(amount * priceUsd);
    const costBasisUsd = round2(amount * avgCostUsd);
    const realizedGainLossUsd = round2(proceedsUsd - costBasisUsd);
    const estSavingsUsd = realizedGainLossUsd < 0 ? round2(Math.abs(realizedGainLossUsd) * 0.25) : 0;

    const lossText =
      realizedGainLossUsd < 0
        ? `Estimated Realized Loss: -$${Math.abs(realizedGainLossUsd).toFixed(2)} (saves ~$${estSavingsUsd.toFixed(2)} in taxes)`
        : `Estimated Realized Gain: +$${realizedGainLossUsd.toFixed(2)}`;

    const origin = getAppOrigin(request);
    const baseActionPath = `/api/actions/tax-preview?mint=${encodeURIComponent(mint)}&method=${encodeURIComponent(method)}&avgCostUsd=${encodeURIComponent(avgCostUsd.toFixed(4))}`;

    return NextResponse.json(
      {
        type: 'action',
        icon: `${origin}/blink-icon.svg`,
        title: `Before You Sell ${amount} ${symbol} · Harvest Tax Preview`,
        description: `Selling ${amount} ${symbol} right now -> ${lossText} (${method}) · Top pool liquidity: $${Math.round(reserveUsd).toLocaleString()} · GT Score: ${gtScore !== null ? Math.round(gtScore) : 'N/A'} · Data provided by CoinGecko API`,
        label: `Harvest ${symbol} Loss to USDC`,
        links: {
          actions: [
            {
              type: 'transaction',
              label: `Harvest ${amount} ${symbol} -> USDC`,
              href: `${baseActionPath}&amount=${encodeURIComponent(String(amount))}`,
            },
            {
              type: 'transaction',
              label: `Custom ${symbol} Amount`,
              href: `${baseActionPath}&amount={amount}`,
              parameters: [
                {
                  name: 'amount',
                  label: `Amount of ${symbol} to harvest to USDC`,
                  required: true,
                },
              ],
            },
          ],
        },
      },
      { headers: ACTIONS_HEADERS }
    );
  } catch (err) {
    return NextResponse.json(
      { message: err instanceof Error ? err.message : 'Failed to build tax preview Blink' },
      { status: 500, headers: ACTIONS_HEADERS }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json().catch(() => ({}))) as { account?: string };
    const account = body?.account?.trim();
    if (!account) {
      return NextResponse.json(
        { message: 'Wallet account public key is required in Solana Action POST body.' },
        { status: 400, headers: ACTIONS_HEADERS }
      );
    }

    const sp = request.nextUrl.searchParams;
    const rawMint = sp.get('mint') || SOLANA_WRAPPED_MINT;
    const mint = normalizeMintForCoinGecko('solana', rawMint);
    const amountRaw = Number(sp.get('amount') || '1');
    const amount = Number.isFinite(amountRaw) && amountRaw > 0 ? amountRaw : 1;

    let decimals = KNOWN_BLINK_DEFAULTS[mint]?.decimals ?? 6;
    let symbol = KNOWN_BLINK_DEFAULTS[mint]?.symbol ?? 'TOKEN';
    let priceUsd = KNOWN_BLINK_DEFAULTS[mint]?.priceUsd ?? 1;

    if (hasCoinGeckoApiKey()) {
      try {
        const profile = await getTokenMarketProfile('solana', mint);
        decimals = profile.decimals || decimals;
        symbol = profile.symbol || symbol;
        if (profile.priceUsd !== null) priceUsd = profile.priceUsd;
      } catch {
        // Keep fallback
      }
    }

    const amountAtomic = toAtomicAmountString(amount, decimals);
    const order = await getJupiterOrder({
      inputMint: mint,
      outputMint: SOLANA_USDC_MINT,
      outputDecimals: 6,
      amountAtomic,
      taker: account,
      fallbackInUsd: amount * priceUsd,
      fallbackOutPriceUsd: 1,
      simulateOnly: false,
    });

    if (!order.transaction) {
      return NextResponse.json(
        {
          message:
            order.warning ||
            'Unable to construct Jupiter Swap v2 transaction for this wallet right now. Configure JUPITER_API_KEY and ensure the wallet holds sufficient balance.',
        },
        { status: 400, headers: ACTIONS_HEADERS }
      );
    }

    return NextResponse.json(
      {
        type: 'transaction',
        transaction: order.transaction,
        message: `Harvesting ${amount} ${symbol} (~$${order.estimatedOutUsd.toFixed(2)} USDC) · Data provided by CoinGecko API`,
      },
      { headers: ACTIONS_HEADERS }
    );
  } catch (err) {
    return NextResponse.json(
      { message: err instanceof Error ? err.message : 'Failed to build Blink swap transaction' },
      { status: 500, headers: ACTIONS_HEADERS }
    );
  }
}
