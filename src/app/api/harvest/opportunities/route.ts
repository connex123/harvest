import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import {
  getFiatFxRates,
  getTokenMarketProfile,
  getWalletBalances,
  getWalletPnl,
  hasCoinGeckoApiKey,
  normalizeMintForCoinGecko,
  SOLANA_NATIVE_MINT,
  SOLANA_USDC_MINT,
} from '@/lib/coingecko/client';
import { buildInteractiveDemoPayload, DEMO_SOLANA_ADDRESS } from '@/lib/demo/demoWallet';
import {
  HarvestCandidateInput,
  partitionHarvestCandidates,
} from '@/lib/harvest/eligibility';
import { SupportedCurrency } from '@/lib/tax/types';

export const dynamic = 'force-dynamic';

const OpportunitiesSchema = z.object({
  solanaAddress: z.string().trim().min(10).max(128).optional(),
  currency: z.enum(['USD', 'EUR', 'GBP', 'CAD', 'AUD', 'NGN']).default('USD'),
  taxRate: z.number().min(0).max(0.6).default(0.25),
  demo: z.boolean().optional(),
});

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const parsed = OpportunitiesSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Invalid request', details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const { solanaAddress, currency, taxRate, demo } = parsed.data;
    if (demo || !solanaAddress || solanaAddress === DEMO_SOLANA_ADDRESS) {
      const demoData = await buildInteractiveDemoPayload({
        currency: currency as SupportedCurrency,
        taxRate,
      });
      return NextResponse.json({
        readyToHarvest: demoData.harvestPositions,
        illiquidSkipped: demoData.skippedPositions,
        currency: demoData.currency,
        fxRates: demoData.fxRates,
      });
    }

    if (!hasCoinGeckoApiKey()) {
      return NextResponse.json(
        { error: 'COINGECKO_PRO_API_KEY is missing on server' },
        { status: 503 }
      );
    }

    const [balances, pnl, fxRates] = await Promise.all([
      getWalletBalances('solana', solanaAddress),
      getWalletPnl('solana', solanaAddress),
      getFiatFxRates(),
    ]);

    const candidates = balances.filter((b) => {
      if (b.address === SOLANA_USDC_MINT || b.balance <= 0) return false;
      const norm = normalizeMintForCoinGecko('solana', b.address);
      const stat = pnl.tokenStatsByAddress[b.address] ?? pnl.tokenStatsByAddress[norm];
      const avgBuy = stat?.avgBuyPriceUsd;
      if (
        avgBuy === null ||
        avgBuy === undefined ||
        avgBuy <= 0 ||
        b.priceUsd === null ||
        avgBuy > b.priceUsd * 20
      ) {
        return false;
      }
      return (b.priceUsd - avgBuy) * b.balance < -5;
    });

    const profiles = await Promise.allSettled(
      candidates.slice(0, 12).map((b) => getTokenMarketProfile('solana', b.address))
    );

    const inputs: HarvestCandidateInput[] = candidates.slice(0, 12).map((b, idx) => {
      const profRes = profiles[idx];
      const prof = profRes.status === 'fulfilled' ? profRes.value : null;
      const norm = normalizeMintForCoinGecko('solana', b.address);
      const stat = pnl.tokenStatsByAddress[b.address] ?? pnl.tokenStatsByAddress[norm];
      const isSol = b.address === SOLANA_NATIVE_MINT;
      const priceUsd = b.priceUsd ?? prof?.priceUsd ?? 0;
      const avgCostUsd = stat?.avgBuyPriceUsd ?? null;
      const computedUnrealized =
        avgCostUsd !== null ? (priceUsd - avgCostUsd) * b.balance : null;

      return {
        mint: norm,
        symbol: b.symbol,
        name: b.name,
        logoUrl: b.logoUrl ?? prof?.logoUrl ?? null,
        decimals: b.decimals,
        balance: b.balance,
        currentPriceUsd: priceUsd,
        avgCostUsd,
        unrealizedPnlUsd: computedUnrealized,
        topPoolAddress: prof?.topPoolAddress ?? null,
        topPoolReserveUsd: prof?.topPoolReserveUsd ?? b.totalReserveUsd,
        totalReserveUsd: prof?.totalReserveUsd ?? b.totalReserveUsd,
        gtScore: prof?.gtScore ?? (isSol ? 98 : null),
        mintAuthority: prof?.mintAuthority ?? null,
        freezeAuthority: prof?.freezeAuthority ?? null,
      };
    });

    const fxRate = fxRates[currency as SupportedCurrency] ?? 1;
    const { readyToHarvest, illiquidSkipped } = partitionHarvestCandidates(inputs, {
      currency: currency as SupportedCurrency,
      fxRate,
      taxRate,
    });

    return NextResponse.json({
      readyToHarvest,
      illiquidSkipped,
      currency,
      fxRates,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to scan harvest opportunities' },
      { status: 500 }
    );
  }
}
