import WebSocket from 'ws';
import {
  getCoinGeckoApiKey,
  getSimpleTokenPrices,
  normalizeMintForCoinGecko,
} from '@/lib/coingecko/client';
import { recordApiTrace } from '@/lib/coingecko/apiTrace';

export interface LiveTokenTick {
  mint: string;
  normalizedMint: string;
  network: string;
  priceUsd: number;
  change24hPct: number | null;
  reserveUsd: number | null;
  poolAddress: string | null;
  updatedAtUtc: string;
  source: 'coingecko_ws_g1' | 'coingecko_rest_fallback';
}

export interface WsStatusSnapshot {
  connectionState: 'idle_sleeping' | 'connecting' | 'connected' | 'rest_fallback';
  activeSubscribers: number;
  trackedTokensCount: number;
  idleSleepMs: number;
  lastMessageAtUtc: string | null;
  reconnectAttempts: number;
}

type TickListener = (tick: LiveTokenTick) => void;

const IDLE_SLEEP_MS = 15 * 60 * 1000; // 15 minutes strict quota rule
const PING_INTERVAL_MS = 10 * 1000;
const REST_FALLBACK_INTERVAL_MS = 12 * 1000;

interface WsManagerState {
  ws: WebSocket | null;
  connectionState: WsStatusSnapshot['connectionState'];
  listeners: Map<string, { tokens: string[]; cb: TickListener }>;
  mintByNormalized: Map<string, Set<string>>;
  pingTimer: NodeJS.Timeout | null;
  idleTimer: NodeJS.Timeout | null;
  reconnectTimer: NodeJS.Timeout | null;
  fallbackTimer: NodeJS.Timeout | null;
  reconnectAttempts: number;
  lastMessageAtUtc: string | null;
  subscribedConfirmed: boolean;
}

const g = globalThis as unknown as {
  __harvestWsState?: WsManagerState;
};

function getState(): WsManagerState {
  if (!g.__harvestWsState) {
    g.__harvestWsState = {
      ws: null,
      connectionState: 'idle_sleeping',
      listeners: new Map(),
      mintByNormalized: new Map(),
      pingTimer: null,
      idleTimer: null,
      reconnectTimer: null,
      fallbackTimer: null,
      reconnectAttempts: 0,
      lastMessageAtUtc: null,
      subscribedConfirmed: false,
    };
  }
  return g.__harvestWsState;
}

function getAllTrackedPairs(state: WsManagerState): string[] {
  const normalizedSet = new Set<string>();
  state.mintByNormalized.clear();

  for (const sub of state.listeners.values()) {
    for (const rawMint of sub.tokens) {
      const clean = rawMint.trim();
      if (!clean) continue;
      const norm = normalizeMintForCoinGecko('solana', clean);
      normalizedSet.add(norm);
      if (!state.mintByNormalized.has(norm)) {
        state.mintByNormalized.set(norm, new Set());
      }
      state.mintByNormalized.get(norm)!.add(clean);
    }
  }

  return Array.from(normalizedSet).map((addr) => `solana:${addr}`);
}

function emitTick(state: WsManagerState, tick: LiveTokenTick): void {
  state.lastMessageAtUtc = tick.updatedAtUtc;
  const rawAliases = state.mintByNormalized.get(tick.normalizedMint);
  const aliases = rawAliases && rawAliases.size > 0 ? Array.from(rawAliases) : [tick.mint];

  for (const sub of state.listeners.values()) {
    for (const alias of aliases) {
      if (sub.tokens.includes(alias)) {
        sub.cb({ ...tick, mint: alias });
      }
    }
  }
}

function sendSetTokens(state: WsManagerState): void {
  if (!state.ws || state.ws.readyState !== WebSocket.OPEN) return;
  const pairs = getAllTrackedPairs(state);
  if (pairs.length === 0) return;

  state.ws.send(
    JSON.stringify({
      command: 'message',
      identifier: JSON.stringify({ channel: 'OnchainSimpleTokenPrice' }),
      data: JSON.stringify({
        'network_id:token_addresses': pairs,
        action: 'set_tokens',
      }),
    })
  );
}

function stopFallbackPolling(state: WsManagerState): void {
  if (state.fallbackTimer) {
    clearInterval(state.fallbackTimer);
    state.fallbackTimer = null;
  }
}

function startFallbackPolling(state: WsManagerState): void {
  if (state.fallbackTimer) return;
  state.connectionState = 'rest_fallback';

  const poll = async () => {
    if (state.listeners.size === 0) {
      stopFallbackPolling(state);
      return;
    }
    const rawMints = Array.from(
      new Set(Array.from(state.listeners.values()).flatMap((l) => l.tokens))
    );
    if (rawMints.length === 0) return;

    try {
      const apiKey = getCoinGeckoApiKey();
      if (!apiKey) return;
      const prices = await getSimpleTokenPrices('solana', rawMints);
      const nowIso = new Date().toISOString();
      for (const [normMint, info] of Object.entries(prices)) {
        emitTick(state, {
          mint: normMint,
          normalizedMint: normMint,
          network: 'solana',
          priceUsd: info.priceUsd,
          change24hPct: info.change24hPct,
          reserveUsd: info.reserveUsd,
          poolAddress: null,
          updatedAtUtc: nowIso,
          source: 'coingecko_rest_fallback',
        });
      }
    } catch {
      // Keep polling silently
    }
  };

  void poll();
  state.fallbackTimer = setInterval(() => {
    void poll();
  }, REST_FALLBACK_INTERVAL_MS);
}

function closeSocket(state: WsManagerState): void {
  if (state.pingTimer) {
    clearInterval(state.pingTimer);
    state.pingTimer = null;
  }
  if (state.reconnectTimer) {
    clearTimeout(state.reconnectTimer);
    state.reconnectTimer = null;
  }
  stopFallbackPolling(state);
  state.subscribedConfirmed = false;

  if (state.ws) {
    try {
      state.ws.removeAllListeners();
      state.ws.close();
    } catch {
      // Ignore close error
    }
    state.ws = null;
  }
  state.connectionState = 'idle_sleeping';
}

function ensureSocketConnected(state: WsManagerState): void {
  if (state.idleTimer) {
    clearTimeout(state.idleTimer);
    state.idleTimer = null;
  }

  const apiKey = getCoinGeckoApiKey();
  if (!apiKey) {
    state.connectionState = 'rest_fallback';
    return;
  }

  if (state.ws && (state.ws.readyState === WebSocket.OPEN || state.ws.readyState === WebSocket.CONNECTING)) {
    if (state.ws.readyState === WebSocket.OPEN && state.subscribedConfirmed) {
      sendSetTokens(state);
    }
    return;
  }

  state.connectionState = 'connecting';
  recordApiTrace({
    endpoint: 'wss://stream.coingecko.com/v1 (OnchainSimpleTokenPrice G1)',
    network: 'solana',
    cacheHit: false,
    status: 101,
    durationMs: 0,
    purpose: 'Open single shared CoinGecko WebSocket stream',
  });

  const ws = new WebSocket('wss://stream.coingecko.com/v1', {
    headers: {
      'x-cg-pro-api-key': apiKey,
    },
  });
  state.ws = ws;

  ws.on('open', () => {
    state.connectionState = 'connected';
    state.reconnectAttempts = 0;
    stopFallbackPolling(state);

    ws.send(
      JSON.stringify({
        command: 'subscribe',
        identifier: JSON.stringify({ channel: 'OnchainSimpleTokenPrice' }),
      })
    );

    if (state.pingTimer) clearInterval(state.pingTimer);
    state.pingTimer = setInterval(() => {
      if (ws.readyState === WebSocket.OPEN) {
        try {
          ws.ping();
        } catch {
          // Ignore ping failure
        }
      }
    }, PING_INTERVAL_MS);
  });

  ws.on('message', (buf) => {
    try {
      const payload = JSON.parse(buf.toString()) as Record<string, unknown>;
      if (payload.type === 'confirm_subscription') {
        state.subscribedConfirmed = true;
        sendSetTokens(state);
        return;
      }

      if (payload.type === 'ping') return;

      const msg = (payload.message ?? payload) as Record<string, unknown>;
      if (msg && msg.c === 'G1' && typeof msg.ta === 'string' && typeof msg.p === 'number') {
        const tsSec = typeof msg.t === 'number' ? msg.t : Math.floor(Date.now() / 1000);
        emitTick(state, {
          mint: msg.ta,
          normalizedMint: msg.ta,
          network: typeof msg.n === 'string' ? msg.n : 'solana',
          priceUsd: msg.p,
          change24hPct: typeof msg.pp === 'number' ? msg.pp : null,
          reserveUsd: typeof msg.r === 'number' ? msg.r : null,
          poolAddress: typeof msg.pa === 'string' ? msg.pa : null,
          updatedAtUtc: new Date(tsSec * 1000).toISOString(),
          source: 'coingecko_ws_g1',
        });
      }
    } catch {
      // Ignore malformed frame
    }
  });

  ws.on('error', () => {
    startFallbackPolling(state);
  });

  ws.on('close', () => {
    if (state.pingTimer) {
      clearInterval(state.pingTimer);
      state.pingTimer = null;
    }
    state.ws = null;
    state.subscribedConfirmed = false;

    if (state.listeners.size > 0) {
      startFallbackPolling(state);
      const delayMs = Math.min(30000, 2000 * 2 ** state.reconnectAttempts);
      state.reconnectAttempts += 1;
      state.reconnectTimer = setTimeout(() => {
        if (state.listeners.size > 0) {
          ensureSocketConnected(state);
        }
      }, delayMs);
    } else {
      state.connectionState = 'idle_sleeping';
    }
  });
}

export function subscribeToLiveTokens(
  listenerId: string,
  tokens: string[],
  cb: TickListener
): () => void {
  const state = getState();
  state.listeners.set(listenerId, { tokens, cb });
  getAllTrackedPairs(state);
  ensureSocketConnected(state);

  return () => {
    state.listeners.delete(listenerId);
    getAllTrackedPairs(state);

    if (state.listeners.size === 0) {
      stopFallbackPolling(state);
      if (state.idleTimer) clearTimeout(state.idleTimer);
      state.idleTimer = setTimeout(() => {
        if (state.listeners.size === 0) {
          closeSocket(state);
        }
      }, IDLE_SLEEP_MS);
    } else if (state.ws && state.ws.readyState === WebSocket.OPEN && state.subscribedConfirmed) {
      sendSetTokens(state);
    }
  };
}

export function getWsStatus(): WsStatusSnapshot {
  const state = getState();
  const pairs = getAllTrackedPairs(state);
  return {
    connectionState: state.connectionState,
    activeSubscribers: state.listeners.size,
    trackedTokensCount: pairs.length,
    idleSleepMs: IDLE_SLEEP_MS,
    lastMessageAtUtc: state.lastMessageAtUtc,
    reconnectAttempts: state.reconnectAttempts,
  };
}
