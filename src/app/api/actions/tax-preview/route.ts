import { PublicKey } from '@solana/web3.js';
import { NextRequest, NextResponse } from 'next/server';
import {
  getTokenMarketProfile,
  getWalletPnl,
  hasCoinGeckoApiKey,
  normalizeMintForCoinGecko,
  SOLANA_NATIVE_MINT,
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

// Token metadata only (no prices): used to label the Blink when CoinGecko is unreachable.
const KNOWN_BLINK_TOKENS: Record<string, { symbol: string; decimals: number }> = {
  [SOLANA_WRAPPED_MINT]: { symbol: 'SOL', decimals: 9 },
  [DEMO_MINTS.WIF]: { symbol: 'WIF', decimals: 6 },
  [DEMO_MINTS.JUP]: { symbol: 'JUP', decimals: 6 },
  [DEMO_MINTS.PYTH]: { symbol: 'PYTH', decimals: 6 },
};

const ESTIMATED_TAX_RATE = 0.25;

function isValidSolanaAddress(value: string): boolean {
  try {
    new PublicKey(value);
    return true;
  } catch {
    return false;
  }
}

function formatUsd(value: number): string {
  return `$${Math.abs(value).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function describeGainLoss(amount: number, priceUsd: number, avgCostUsd: number): string {
  const gainLossUsd = round2(amount * (priceUsd - avgCostUsd));
  if (gainLossUsd < 0) {
    return `Estimated realized loss: -${formatUsd(gainLossUsd)} (~${formatUsd(gainLossUsd * ESTIMATED_TAX_RATE)} less tax at a 25% rate)`;
  }
  return `Estimated realized gain: +${formatUsd(gainLossUsd)}`;
}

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
    const avgCostUsd = Number.isFinite(avgCostParam) && avgCostParam > 0 ? avgCostParam : null;

    let symbol = KNOWN_BLINK_TOKENS[mint]?.symbol ?? 'TOKEN';
    let priceUsd: number | null = null;
    let reserveUsd: number | null = null;
    let gtScore: number | null = null;

    if (hasCoinGeckoApiKey()) {
      try {
        const profile = await getTokenMarketProfile('solana', mint);
        symbol = profile.symbol || symbol;
        if (profile.priceUsd !== null && profile.priceUsd > 0) priceUsd = profile.priceUsd;
        if (profile.topPoolReserveUsd > 0) reserveUsd = profile.topPoolReserveUsd;
        gtScore = profile.gtScore;
      } catch {
        // Leave market fields empty: never show made-up numbers
      }
    }

    // Only state a gain/loss when we have a real price AND the user's own cost basis
    // (passed in by the Harvest dashboard). Otherwise the number is computed at signing
    // time from the signer's CoinGecko wallet PnL.
    let lossText: string;
    if (priceUsd === null) {
      lossText = 'Live CoinGecko price unavailable right now — try again shortly';
    } else if (avgCostUsd !== null) {
      lossText = `${describeGainLoss(amount, priceUsd, avgCostUsd)}, using your cost of ${formatUsd(avgCostUsd)}/${symbol}`;
    } else {
      lossText = `Price ${formatUsd(priceUsd)}/${symbol}. Your gain or loss is worked out from your own wallet's CoinGecko cost basis when you continue`;
    }

    const marketText = [
      reserveUsd !== null ? `Top pool liquidity: $${Math.round(reserveUsd).toLocaleString()}` : null,
      gtScore !== null ? `GT Score: ${Math.round(gtScore)}` : null,
    ]
      .filter(Boolean)
      .join(' · ');

    const origin = getAppOrigin(request);
    const baseActionPath = `/api/actions/tax-preview?mint=${encodeURIComponent(mint)}&method=${encodeURIComponent(method)}${
      avgCostUsd !== null ? `&avgCostUsd=${encodeURIComponent(avgCostUsd.toFixed(6))}` : ''
    }`;

    return NextResponse.json(
      {
        type: 'action',
        icon: `${origin}/blink-icon.svg`,
        title: `Before You Sell ${amount} ${symbol} · Harvest Tax Preview`,
        description: `Selling ${amount} ${symbol} → USDC. ${lossText}.${marketText ? ` ${marketText}.` : ''} Estimate only, not tax advice. Data provided by CoinGecko API`,
        label: `Sell ${symbol} to USDC`,
        links: {
          actions: [
            {
              type: 'transaction',
              label: `Sell ${amount} ${symbol} → USDC`,
              href: `${baseActionPath}&amount=${encodeURIComponent(String(amount))}`,
            },
            {
              type: 'transaction',
              label: `Custom ${symbol} Amount`,
              href: `${baseActionPath}&amount={amount}`,
              parameters: [
                {
                  name: 'amount',
                  label: `Amount of ${symbol} to sell for USDC`,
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
    if (!account || !isValidSolanaAddress(account)) {
      return NextResponse.json(
        { message: 'A valid Solana wallet public key is required in the Action POST body.' },
        { status: 400, headers: ACTIONS_HEADERS }
      );
    }

    const sp = request.nextUrl.searchParams;
    const rawMint = sp.get('mint') || SOLANA_WRAPPED_MINT;
    const mint = normalizeMintForCoinGecko('solana', rawMint);
    const amountRaw = Number(sp.get('amount') || '1');
    const amount = Number.isFinite(amountRaw) && amountRaw > 0 ? amountRaw : 1;

    let decimals = KNOWN_BLINK_TOKENS[mint]?.decimals ?? null;
    let symbol = KNOWN_BLINK_TOKENS[mint]?.symbol ?? 'TOKEN';
    let priceUsd: number | null = null;

    if (hasCoinGeckoApiKey()) {
      try {
        const profile = await getTokenMarketProfile('solana', mint);
        decimals = profile.decimals || decimals;
        symbol = profile.symbol || symbol;
        if (profile.priceUsd !== null && profile.priceUsd > 0) priceUsd = profile.priceUsd;
      } catch {
        // Keep metadata fallback; price stays unknown
      }
    }

    if (decimals === null) {
      return NextResponse.json(
        { message: `Couldn't load token details for ${mint} from CoinGecko right now. Please try again.` },
        { status: 503, headers: ACTIONS_HEADERS }
      );
    }

    // Prefer the signer's own cost basis from CoinGecko wallet PnL over any URL-supplied value.
    let avgCostUsd: number | null = null;
    let costSource = '';
    if (hasCoinGeckoApiKey()) {
      try {
        const pnl = await getWalletPnl('solana', account);
        const stat =
          pnl.tokenStatsByAddress[mint] ??
          (mint === SOLANA_WRAPPED_MINT ? pnl.tokenStatsByAddress[SOLANA_NATIVE_MINT] : undefined);
        if (stat?.avgBuyPriceUsd && stat.avgBuyPriceUsd > 0) {
          avgCostUsd = stat.avgBuyPriceUsd;
          costSource = 'your CoinGecko wallet cost basis';
        }
      } catch {
        // Fall through
      }
    }
    if (avgCostUsd === null) {
      const avgCostParam = Number(sp.get('avgCostUsd'));
      if (Number.isFinite(avgCostParam) && avgCostParam > 0) {
        avgCostUsd = avgCostParam;
        costSource = 'the cost basis from your Harvest dashboard';
      }
    }

    const amountAtomic = toAtomicAmountString(amount, decimals);
    const order = await getJupiterOrder({
      inputMint: mint,
      outputMint: SOLANA_USDC_MINT,
      outputDecimals: 6,
      amountAtomic,
      taker: account,
      fallbackInUsd: priceUsd !== null ? amount * priceUsd : 0,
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
        message: `Selling ${amount} ${symbol} for ~${formatUsd(order.estimatedOutUsd)} USDC. ${
          priceUsd !== null && avgCostUsd !== null
            ? `${describeGainLoss(amount, priceUsd, avgCostUsd)}, based on ${costSource}.`
            : 'No cost basis found for this wallet, so Harvest cannot estimate your gain or loss.'
        } Estimate only, not tax advice. Data provided by CoinGecko API`,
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
