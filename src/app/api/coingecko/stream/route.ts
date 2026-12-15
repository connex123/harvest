import { NextRequest } from 'next/server';
import { subscribeToLiveTokens, getWsStatus } from '@/lib/coingecko/wsManager';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const SOLANA_MINT_PATTERN = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const MAX_ACTIVE_STREAMS = 200;
let activeStreams = 0;

export async function GET(request: NextRequest) {
  const mintsParam = request.nextUrl.searchParams.get('mints') || '';
  const mints = Array.from(
    new Set(
      mintsParam
        .split(',')
        .map((m) => m.trim())
        .filter((m) => SOLANA_MINT_PATTERN.test(m))
    )
  ).slice(0, 25);

  if (activeStreams >= MAX_ACTIVE_STREAMS) {
    return new Response('Too many live price streams right now. Please retry shortly.', { status: 503 });
  }
  activeStreams += 1;
  let released = false;
  const release = () => {
    if (!released) {
      released = true;
      activeStreams = Math.max(0, activeStreams - 1);
    }
  };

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
        release();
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
      release();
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
