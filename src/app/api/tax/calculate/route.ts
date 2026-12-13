import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getFiatFxRates } from '@/lib/coingecko/client';
import { compareTaxMethods, simulatePostHarvestTax } from '@/lib/tax/lotEngine';
import {
  AccountingMethod,
  HarvestPosition,
  NormalizedTransaction,
  SupportedCurrency,
} from '@/lib/tax/types';

export const dynamic = 'force-dynamic';

const CalculateRequestSchema = z.object({
  transactions: z.array(z.unknown()),
  currentPricesUsd: z.record(z.number()).optional(),
  currency: z.enum(['USD', 'EUR', 'GBP', 'CAD', 'AUD', 'NGN']).default('USD'),
  taxRate: z.number().min(0).max(0.6).default(0.25),
  method: z.enum(['FIFO', 'LIFO', 'HIFO']).default('HIFO'),
  selectedHarvestPositions: z.array(z.unknown()).optional(),
});

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const parsed = CalculateRequestSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Invalid tax calculation payload', details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const {
      transactions,
      currentPricesUsd,
      currency,
      taxRate,
      method,
      selectedHarvestPositions,
    } = parsed.data;

    const fxRates = await getFiatFxRates();
    const taxResult = compareTaxMethods(transactions as NormalizedTransaction[], {
      currency: currency as SupportedCurrency,
      fxRates,
      taxRate,
      currentPricesUsd,
    });

    const projection =
      Array.isArray(selectedHarvestPositions) && selectedHarvestPositions.length > 0
        ? simulatePostHarvestTax(
            taxResult,
            selectedHarvestPositions as HarvestPosition[],
            method as AccountingMethod,
            taxRate
          )
        : null;

    return NextResponse.json({
      taxResult,
      fxRates,
      projection,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to calculate taxes' },
      { status: 500 }
    );
  }
}
