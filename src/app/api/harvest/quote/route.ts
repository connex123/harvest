import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getSimpleTokenPrices, hasCoinGeckoApiKey, SOLANA_USDC_MINT } from '@/lib/coingecko/client';
import { getJupiterOrder, HARVEST_TARGET_ASSETS } from '@/lib/harvest/jupiterV2';

export const dynamic = 'force-dynamic';

const QuoteSchema = z.object({
  positions: z
    .array(
      z.object({
        mint: z.string().min(1),
        symbol: z.string().min(1),
        balanceAtomic: z.string().min(1),
        currentValueUsd: z.number().nonnegative(),
        unrealizedPnlUsd: z.number(),
      })
    )
    .min(1)
    .max(10),
  outputMint: z.string().default(SOLANA_USDC_MINT),
  taker: z.string().optional().nullable(),
  demo: z.boolean().optional(),
});

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const parsed = QuoteSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Invalid harvest quote payload', details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const { positions, outputMint, taker, demo } = parsed.data;
    const targetAsset =
      HARVEST_TARGET_ASSETS.find((a) => a.mint === outputMint) ?? HARVEST_TARGET_ASSETS[0];

    // USD stablecoins are $1; for staked-SOL targets use the live CoinGecko price.
    // If it can't be fetched, quotes still come from Jupiter but no USD fallback estimate is invented.
    let outputPriceUsd: number | undefined = targetAsset.mint === SOLANA_USDC_MINT || targetAsset.symbol === 'USDT' ? 1 : undefined;
    if (outputPriceUsd === undefined && hasCoinGeckoApiKey()) {
      try {
        const prices = await getSimpleTokenPrices('solana', [targetAsset.mint]);
        const p = prices[targetAsset.mint]?.priceUsd;
        if (p && p > 0) outputPriceUsd = p;
      } catch {
        // leave undefined
      }
    }

    const quotes = await Promise.all(
      positions.map(async (pos) => {
        const order = await getJupiterOrder({
          inputMint: pos.mint,
          outputMint: targetAsset.mint,
          outputDecimals: targetAsset.decimals,
          amountAtomic: pos.balanceAtomic,
          taker,
          fallbackInUsd: pos.currentValueUsd,
          fallbackOutPriceUsd: outputPriceUsd,
          simulateOnly: Boolean(demo),
        });
        return {
          symbol: pos.symbol,
          unrealizedPnlUsd: pos.unrealizedPnlUsd,
          ...order,
        };
      })
    );

    const totalRealizedLossUsd = positions.reduce(
      (sum, p) => sum + Math.min(0, p.unrealizedPnlUsd),
      0
    );
    const totalEstimatedOutUsd = quotes.reduce((sum, q) => sum + q.estimatedOutUsd, 0);
    const totalEstimatedOutUi = quotes.reduce((sum, q) => sum + q.outAmountUi, 0);
    const executableCount = quotes.filter((q) => Boolean(q.transaction && q.requestId)).length;

    return NextResponse.json({
      targetSymbol: targetAsset.symbol,
      targetMint: targetAsset.mint,
      totalPositions: quotes.length,
      executableCount,
      totalRealizedLossUsd,
      totalEstimatedOutUsd,
      totalEstimatedOutUi,
      quotes,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to build harvest quotes' },
      { status: 500 }
    );
  }
}
