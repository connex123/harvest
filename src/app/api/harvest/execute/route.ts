import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { executeJupiterOrder } from '@/lib/harvest/jupiterV2';

export const dynamic = 'force-dynamic';

const ExecuteSchema = z.object({
  signedTransactions: z
    .array(
      z.object({
        mint: z.string().min(1),
        symbol: z.string().optional(),
        signedTransaction: z.string().min(10),
        requestId: z.string().min(1),
      })
    )
    .min(1)
    .max(10),
});

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const parsed = ExecuteSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Invalid execute payload', details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    // Submit all signed swaps at once (their blockhashes expire quickly) and never let one
    // failure hide the results of swaps that already landed on-chain.
    const results = await Promise.all(
      parsed.data.signedTransactions.map(async (item) => {
        try {
          const res = await executeJupiterOrder({
            signedTransaction: item.signedTransaction,
            requestId: item.requestId,
          });
          return { mint: item.mint, symbol: item.symbol ?? 'TOKEN', ...res };
        } catch (err) {
          return {
            mint: item.mint,
            symbol: item.symbol ?? 'TOKEN',
            status: 'Failed' as const,
            signature: null,
            explorerUrl: null,
            error: err instanceof Error ? err.message : 'Swap submission failed',
          };
        }
      })
    );

    const succeeded = results.filter((r) => r.status === 'Success').length;
    return NextResponse.json({
      succeeded,
      failed: results.length - succeeded,
      results,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Jupiter swap execution failed' },
      { status: 500 }
    );
  }
}
