import { NextRequest } from 'next/server';
import { subscribeToLiveTokens, getWsStatus } from '@/lib/coingecko/wsManager';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(request: NextRequest) {
  const mintsParam = request.nextUrl.searchParams.get('mints') || '';
  const mints = mintsParam
    .split(',')
    .map((m) => m.trim())
    .filter(Boolean)
    .slice(0, 25);

  const encoder = new TextEncoder();
  const listenerId = `sse_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

  let unsubscribe: (() => void) | null = null;
  let heartbeat: NodeJS.Timeout | null = null;

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const sendEvent = (event: string, data: unknown) => {
        try {
          controller.enqueue(
            encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
          );
        } catch {
          // Stream already closed
        }
      };

      sendEvent('status', {
        connected: true,
        mints,
        wsStatus: getWsStatus(),
      });

      if (mints.length > 0) {
        unsubscribe = subscribeToLiveTokens(listenerId, mints, (tick) => {
          sendEvent('price', tick);
        });
      }

      heartbeat = setInterval(() => {
        try {
          controller.enqueue(encoder.encode(`: keepalive ${Date.now()}\n\n`));
          sendEvent('status', {
            connected: true,
            mints,
            wsStatus: getWsStatus(),
          });
        } catch {
          // Stream closed
        }
      }, 15000);

      request.signal.addEventListener('abort', () => {
        if (heartbeat) clearInterval(heartbeat);
        if (unsubscribe) unsubscribe();
        try {
          controller.close();
        } catch {
          // Already closed
        }
      });
    },
    cancel() {
      if (heartbeat) clearInterval(heartbeat);
      if (unsubscribe) unsubscribe();
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
    },
  });
}
