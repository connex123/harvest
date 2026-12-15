import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { generateCapitalGainsPdf, generateForm8949Csv } from '@/lib/tax/formatters';
import { AccountingMethod, TaxCalculationResult } from '@/lib/tax/types';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const ExportSchema = z.object({
  format: z.enum(['csv', 'pdf']),
  method: z.enum(['FIFO', 'LIFO', 'HIFO']).default('HIFO'),
  currency: z.enum(['USD', 'EUR', 'GBP', 'CAD', 'AUD', 'NGN']).default('USD'),
  result: z.unknown(),
  sample: z.boolean().optional(),
  walletMeta: z.object({
    solanaAddress: z.string().min(1),
    evmAddress: z.string().nullable().optional(),
    evmNetwork: z.string().nullable().optional(),
  }),
});

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const parsed = ExportSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Invalid export request', details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const { format, method, result, walletMeta, sample } = parsed.data;
    const taxResult = result as TaxCalculationResult;
    const methodKey = method as AccountingMethod;

    if (!taxResult?.methods?.[methodKey]) {
      return NextResponse.json(
        { error: 'Tax summary missing requested accounting method' },
        { status: 400 }
      );
    }

    if (format === 'csv') {
      const csv = generateForm8949Csv(taxResult.methods[methodKey].disposals, { sample });
      return new Response(csv, {
        status: 200,
        headers: {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': `attachment; filename="${sample ? 'SAMPLE-' : ''}harvest-form-8949-2026-${methodKey.toLowerCase()}.csv"`,
          'Cache-Control': 'no-store',
        },
      });
    }

    const pdfBytes = await generateCapitalGainsPdf(taxResult, methodKey, {
      solanaAddress: walletMeta.solanaAddress,
      evmAddress: walletMeta.evmAddress ?? null,
      evmNetwork: walletMeta.evmNetwork ?? null,
      sample,
    });

    return new Response(new Uint8Array(pdfBytes), {
      status: 200,
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `attachment; filename="${sample ? 'SAMPLE-' : ''}harvest-capital-gains-2026-${methodKey.toLowerCase()}.pdf"`,
        'Cache-Control': 'no-store',
      },
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Export failed' },
      { status: 500 }
    );
  }
}
