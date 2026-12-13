'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { VersionedTransaction } from '@solana/web3.js';
import { useWallet } from '@solana/wallet-adapter-react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Loader2,
  Radio,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { HarvestExecutionReceipt, useHarvest } from '@/components/HarvestProvider';
import { InfoTooltip } from '@/components/InfoTooltip';
import { TokenAvatar } from '@/components/TokenAvatar';
import { HARVEST_TARGET_ASSETS, SOLANA_USDC_MINT } from '@/lib/constants';
import {
  formatCurrencyAmount,
  formatTokenPrice,
  simulatePostHarvestTax,
} from '@/lib/tax/lotEngine';
import { HarvestPosition } from '@/lib/tax/types';

export function HarvestQueue() {
  const { publicKey, signTransaction, signAllTransactions } = useWallet();
  const {
    payload,
    selectedMethod,
    currency,
    taxRate,
    targetOutputMint,
    setTargetOutputMint,
    selectedHarvestMints,
    toggleHarvestMint,
    selectAllHarvestMints,
    clearHarvestMints,
    harvestedMints,
    receipts,
    recordCompletedHarvest,
  } = useHarvest();

  const [livePrices, setLivePrices] = useState<
    Record<string, { priceUsd: number; updatedAt: string }>
  >({});
  const [streamConnected, setStreamConnected] = useState(false);
  const [showSkipped, setShowSkipped] = useState(false);
  const [executing, setExecuting] = useState(false);
  const [execMessage, setExecMessage] = useState<string | null>(null);
  const [execError, setExecError] = useState<string | null>(null);

  // Reset SSE tick cache when switching wallets
  useEffect(() => {
    setLivePrices({});
  }, [payload?.solanaAddress]);

  const readyPositions = useMemo(() => {
    if (!payload) return [];
    const done = new Set(harvestedMints);
    return payload.harvestPositions.filter((p) => !done.has(p.mint));
  }, [harvestedMints, payload]);

  const skippedPositions = payload?.skippedPositions ?? [];

  // Connect to 1 shared CoinGecko WS via SSE fan-out
  useEffect(() => {
    if (readyPositions.length === 0) return;
    const mints = readyPositions.map((p) => p.mint).join(',');
    const source = new EventSource(`/api/coingecko/stream?mints=${encodeURIComponent(mints)}`);

    source.addEventListener('status', () => {
      setStreamConnected(true);
    });

    source.addEventListener('price', (ev) => {
      try {
        const tick = JSON.parse((ev as MessageEvent).data) as {
          mint: string;
          priceUsd: number;
          updatedAtUtc: string;
        };
        if (tick?.mint && Number.isFinite(tick.priceUsd)) {
          setLivePrices((prev) => ({
            ...prev,
            [tick.mint]: { priceUsd: tick.priceUsd, updatedAt: tick.updatedAtUtc },
          }));
        }
      } catch {
        // Ignore parse error
      }
    });

    source.onerror = () => {
      setStreamConnected(false);
    };

    return () => {
      source.close();
      setStreamConnected(false);
    };
  }, [readyPositions]);

  const fxRate = payload ? payload.fxRates[currency] ?? 1 : 1;

  const liveEnrichedReady: HarvestPosition[] = useMemo(() => {
    if (!payload) return [];
    return readyPositions.map((pos) => {
      const tick = livePrices[pos.mint];
      if (!tick) return pos;
      const liveValue = tick.priceUsd * pos.balance;
      const liveUnrealizedUsd = liveValue - pos.costBasisUsd;
      return {
        ...pos,
        currentPriceUsd: tick.priceUsd,
        currentValueUsd: Math.round(liveValue * 100) / 100,
        unrealizedPnlUsd: Math.round(liveUnrealizedUsd * 100) / 100,
        unrealizedPnlFiat: Math.round(liveUnrealizedUsd * fxRate * 100) / 100,
        estimatedTaxSavingsFiat:
          Math.round(Math.max(0, -liveUnrealizedUsd) * taxRate * fxRate * 100) / 100,
      };
    });
  }, [fxRate, livePrices, payload, readyPositions, taxRate]);

  const selectedPositions = useMemo(
    () => liveEnrichedReady.filter((p) => selectedHarvestMints.includes(p.mint)),
    [liveEnrichedReady, selectedHarvestMints]
  );

  const projection = useMemo(() => {
    if (!payload) return null;
    return simulatePostHarvestTax(
      payload.taxResult,
      selectedPositions,
      selectedMethod,
      taxRate
    );
  }, [payload, selectedMethod, selectedPositions, taxRate]);

  const targetAsset =
    HARVEST_TARGET_ASSETS.find((a) => a.mint === targetOutputMint) ?? HARVEST_TARGET_ASSETS[0];

  const isTargetStablecoin =
    targetAsset.mint === SOLANA_USDC_MINT || targetAsset.symbol === 'USDT';

  const solSpotUsd =
    payload?.holdings.find((h) => h.symbol === 'SOL')?.priceUsd ?? 168;
  const targetPriceUsd = isTargetStablecoin ? 1 : solSpotUsd * 1.05;
  const estimatedTargetTokenQty =
    projection && targetPriceUsd > 0
      ? projection.estimatedProceedsUsd / targetPriceUsd
      : 0;

  const canSignLive = Boolean(
    payload &&
      payload.mode === 'live' &&
      publicKey &&
      publicKey.toBase58() === payload.solanaAddress
  );

  const handleHarvestExecution = async (forceSimulation = false) => {
    if (!payload || selectedPositions.length === 0) return;
    setExecuting(true);
    setExecError(null);
    setExecMessage(null);

    const isDemoOrSim = forceSimulation || !canSignLive;

    try {
      const quoteRes = await fetch('/api/harvest/quote', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          positions: selectedPositions.map((p) => ({
            mint: p.mint,
            symbol: p.symbol,
            balanceAtomic: p.balanceAtomic,
            currentValueUsd: p.currentValueUsd,
            unrealizedPnlUsd: p.unrealizedPnlUsd,
          })),
          outputMint: targetAsset.mint,
          taker: canSignLive && !forceSimulation && publicKey ? publicKey.toBase58() : null,
          demo: isDemoOrSim,
        }),
      });

      const quoteData = await quoteRes.json();
      if (!quoteRes.ok) {
        throw new Error(quoteData?.error || 'Failed to get Jupiter Swap v2 quotes');
      }

      const quotes = (quoteData.quotes ?? []) as Array<{
        inputMint: string;
        symbol: string;
        unrealizedPnlUsd: number;
        estimatedOutUsd: number;
        outAmountUi: number;
        requestId: string | null;
        transaction: string | null;
        warning?: string;
      }>;

      if (isDemoOrSim) {
        const nowIso = new Date().toISOString();
        const receiptsOut: HarvestExecutionReceipt[] = quotes.map((q) => ({
          mint: q.inputMint,
          symbol: q.symbol,
          lossRealizedUsd: Math.min(0, q.unrealizedPnlUsd),
          estimatedOutUsd: q.estimatedOutUsd,
          targetSymbol: targetAsset.symbol,
          signature: null,
          explorerUrl: null,
          simulated: true,
          executedAtUtc: nowIso,
        }));
        recordCompletedHarvest(receiptsOut);
        setExecMessage(
          `Simulated harvest complete: realized ${formatCurrencyAmount(
            Math.abs(quoteData.totalRealizedLossUsd) * fxRate,
            currency
          )} in 2026 tax losses into ${quoteData.totalEstimatedOutUi.toFixed(
            isTargetStablecoin ? 2 : 4
          )} ${targetAsset.symbol} (${formatCurrencyAmount(
            quoteData.totalEstimatedOutUsd * fxRate,
            currency
          )}). Overview, Holdings & Tax Reports updated.`
        );
        return;
      }

      // Live wallet mode: require executable Jupiter v2 transactions
      const executable = quotes.filter((q) => q.transaction && q.requestId);
      if (executable.length === 0) {
        const warningHint =
          quotes.find((q) => q.warning)?.warning ||
          'Jupiter Swap v2 API key is not configured on the server yet for live transaction building.';
        setExecError(warningHint);
        return;
      }

      const deserialized = executable.map((q) => {
        const bytes = Uint8Array.from(atob(q.transaction!), (c) => c.charCodeAt(0));
        return VersionedTransaction.deserialize(bytes);
      });

      let signedTxs: VersionedTransaction[];
      if (signAllTransactions) {
        signedTxs = await signAllTransactions(deserialized);
      } else if (signTransaction) {
        signedTxs = [];
        for (const tx of deserialized) {
          signedTxs.push(await signTransaction(tx));
        }
      } else {
        throw new Error('Connected wallet does not support signing transactions.');
      }

      const payloadToExecute = signedTxs.map((tx, idx) => {
        const serialized = tx.serialize();
        let bin = '';
        for (let i = 0; i < serialized.length; i += 1) {
          bin += String.fromCharCode(serialized[i]);
        }
        return {
          mint: executable[idx].inputMint,
          symbol: executable[idx].symbol,
          signedTransaction: btoa(bin),
          requestId: executable[idx].requestId!,
        };
      });

      const execRes = await fetch('/api/harvest/execute', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ signedTransactions: payloadToExecute }),
      });
      const execData = await execRes.json();
      if (!execRes.ok) {
        throw new Error(execData?.error || 'Jupiter Swap v2 execution failed');
      }

      const nowIso = new Date().toISOString();
      const succeededItems: HarvestExecutionReceipt[] = (execData.results ?? [])
        .filter((r: { status: string }) => r.status === 'Success')
        .map(
          (r: {
            mint: string;
            symbol: string;
            signature: string | null;
            explorerUrl: string | null;
          }) => {
            const matched = executable.find((q) => q.inputMint === r.mint);
            return {
              mint: r.mint,
              symbol: r.symbol,
              lossRealizedUsd: Math.min(0, matched?.unrealizedPnlUsd ?? 0),
              estimatedOutUsd: matched?.estimatedOutUsd ?? 0,
              targetSymbol: targetAsset.symbol,
              signature: r.signature,
              explorerUrl: r.explorerUrl,
              simulated: false,
              executedAtUtc: nowIso,
            };
          }
        );

      if (succeededItems.length > 0) {
        recordCompletedHarvest(succeededItems);
        setExecMessage(
          `Executed ${succeededItems.length} swap(s) on Solana mainnet via Jupiter Swap v2.`
        );
      } else {
        setExecError(
          'Swap submission did not confirm on-chain. Check wallet balance and try again.'
        );
      }
    } catch (err) {
      setExecError(err instanceof Error ? err.message : 'Harvest execution failed');
    } finally {
      setExecuting(false);
    }
  };

  if (!payload) return null;

  return (
    <div className="space-y-5">
      {/* Header & Target Asset Controls */}
      <div className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs sm:flex-row sm:items-center">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-lg font-bold text-slate-900">
              Year-End Harvest Queue ({liveEnrichedReady.length} Eligible)
            </h2>
            <span
              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                streamConnected
                  ? 'bg-emerald-50 text-emerald-700'
                  : 'bg-slate-100 text-slate-600'
              }`}
            >
              <Radio className="h-3 w-3" />
              {streamConnected ? 'Live CoinGecko Stream' : 'CoinGecko Pool Feed'}
            </span>
          </div>
          <p className="mt-1 text-xs text-slate-500">
            Safety-verified by CoinGecko: pool liquidity ≥ $10,000, GeckoTerminal GT Score ≥ 40, and swap output &gt; $1.00.
          </p>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-3">
          <div>
            <label
              htmlFor="target-output-asset"
              className="block text-[11px] font-semibold text-slate-500"
            >
              Swap Harvest Proceeds Into
            </label>
            <select
              id="target-output-asset"
              value={targetOutputMint}
              onChange={(e) => setTargetOutputMint(e.target.value)}
              className="mt-1 whitespace-nowrap rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-800 focus:border-sky-500 focus:outline-none"
            >
              {HARVEST_TARGET_ASSETS.map((a) => (
                <option key={a.mint} value={a.mint}>
                  {a.symbol} — {a.name}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* Feedback Alerts */}
      {execMessage && (
        <div className="flex items-start gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">
          <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" />
          <div className="min-w-0 flex-1">
            <div className="font-semibold">{execMessage}</div>
          </div>
        </div>
      )}

      {execError && (
        <div className="flex flex-col justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900 sm:flex-row sm:items-center">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
            <div>
              <div className="font-semibold">Jupiter Live Order Note</div>
              <p className="mt-0.5 text-xs text-amber-800">{execError}</p>
            </div>
          </div>
          {payload.mode === 'live' && selectedPositions.length > 0 && (
            <button
              type="button"
              onClick={() => void handleHarvestExecution(true)}
              className="shrink-0 rounded-lg border border-amber-300 bg-white px-3 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-100"
            >
              Preview Tax-Bill Impact Anyway
            </button>
          )}
        </div>
      )}

      {/* Selectable Positions List */}
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xs">
        <div className="flex items-center justify-between border-b border-slate-100 bg-slate-50/70 px-5 py-3">
          <span className="text-xs font-semibold text-slate-600">
            {selectedPositions.length} of {liveEnrichedReady.length} selected
          </span>
          <div className="flex items-center gap-3 text-xs font-semibold">
            <button
              type="button"
              onClick={selectAllHarvestMints}
              className="text-sky-700 hover:text-sky-900"
            >
              Select All
            </button>
            <button
              type="button"
              onClick={clearHarvestMints}
              className="text-slate-500 hover:text-slate-800"
            >
              Clear
            </button>
          </div>
        </div>

        {liveEnrichedReady.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            {harvestedMints.length > 0
              ? 'All eligible tax-loss positions in this session have been harvested!'
              : 'No liquid Solana holdings with unrealized losses below -$5.00 were found for this wallet.'}
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {liveEnrichedReady.map((pos) => {
              const checked = selectedHarvestMints.includes(pos.mint);
              return (
                <label
                  key={pos.mint}
                  className={`flex cursor-pointer flex-col justify-between gap-4 px-5 py-4 transition-colors sm:flex-row sm:items-center ${
                    checked ? 'bg-sky-50/40' : 'hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center gap-3.5">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleHarvestMint(pos.mint)}
                      className="h-4 w-4 rounded border-slate-300 text-sky-600 focus:ring-sky-500"
                    />
                    <TokenAvatar symbol={pos.symbol} logoUrl={pos.logoUrl} />
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-bold text-slate-900">
                          {pos.symbol}
                        </span>
                        <span className="text-xs text-slate-500">{pos.name}</span>
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">
                          <ShieldCheck className="h-3 w-3" />
                          GT {pos.gtScore !== null ? Math.round(pos.gtScore) : 'OK'} · Liq{' '}
                          {formatCurrencyAmount(pos.topPoolReserveUsd * fxRate, currency)}
                          <InfoTooltip
                            label="CoinGecko Safety Check"
                            text="GeckoTerminal GT Score (0-100) checks pool liquidity depth, age, holder distribution, and onchain contract checks."
                          />
                        </span>
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-2.5 text-xs text-slate-500">
                        <span className="tabular-nums">
                          Qty: {pos.balance.toLocaleString('en-US', { maximumFractionDigits: 4 })}
                        </span>
                        <span>·</span>
                        <span className="tabular-nums">
                          Spot: {formatTokenPrice(pos.currentPriceUsd, currency, fxRate)}
                        </span>
                        <span>·</span>
                        <span className="inline-flex items-center gap-1">
                          {pos.safetyFlags.mintRenounced && pos.safetyFlags.freezeRenounced
                            ? 'Mint & Freeze Renounced'
                            : 'Authority Active'}
                          <InfoTooltip
                            label="Token Authorities"
                            text="Renounced mint & freeze authorities mean no developer can inflate supply or freeze your wallet tokens."
                          />
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-6 pl-7 sm:justify-end sm:pl-0">
                    <div className="text-right">
                      <div className="text-[11px] text-slate-500">Unrealized Loss</div>
                      <div className="tabular-nums text-sm font-bold text-sky-700">
                        {formatCurrencyAmount(pos.unrealizedPnlFiat, currency)}
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="text-[11px] text-slate-500">Max Tax Savings</div>
                      <div className="tabular-nums text-sm font-bold text-emerald-700">
                        +{formatCurrencyAmount(pos.estimatedTaxSavingsFiat, currency)}
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="text-[11px] text-slate-500">Est. Proceeds</div>
                      <div className="tabular-nums text-sm font-semibold text-slate-900">
                        ~{formatCurrencyAmount(pos.currentValueUsd * fxRate, currency)}
                      </div>
                    </div>
                  </div>
                </label>
              );
            })}
          </div>
        )}
      </div>

      {/* Non-overlapping Docked Batch Execution Summary Bar */}
      {projection && selectedPositions.length > 0 && (
        <div className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-900/10 bg-slate-900 p-5 text-white shadow-lg lg:flex-row lg:items-center">
          <div>
            <div className="text-xs font-medium text-slate-300">
              {payload.mode === 'demo'
                ? 'Interactive Demo Batch Preview · Jupiter Swap v2 Quote'
                : canSignLive
                  ? `Ready to Sign (${publicKey?.toBase58().slice(0, 4)}...${publicKey?.toBase58().slice(-4)})`
                  : publicKey
                    ? 'Viewing Pasted Wallet (Read-Only Simulation — Connect matching wallet to execute)'
                    : 'Connect Phantom or Solflare to sign live, or simulate tax impact'}
            </div>
            <div className="mt-1 tabular-nums text-base font-bold">
              Selling {selectedPositions.length} position{selectedPositions.length > 1 ? 's' : ''}{' '}
              → Realizing {formatCurrencyAmount(projection.harvestedLossFiat, currency)} loss →
              Receiving ~
              {isTargetStablecoin
                ? `${formatCurrencyAmount(projection.estimatedProceedsUsd * fxRate, currency)} (${estimatedTargetTokenQty.toFixed(2)} ${targetAsset.symbol})`
                : `${estimatedTargetTokenQty.toFixed(3)} ${targetAsset.symbol} (~${formatCurrencyAmount(projection.estimatedProceedsUsd * fxRate, currency)})`}
            </div>
            <div className="mt-1 text-xs text-emerald-300">
              {projection.projectedTaxSavingsFiat > 0.5 ? (
                <>
                  Est. 2026 Cash Tax Savings: +
                  {formatCurrencyAmount(projection.projectedTaxSavingsFiat, currency)} (drops 2026
                  tax from {formatCurrencyAmount(projection.baselineTaxFiat, currency)} to{' '}
                  {formatCurrencyAmount(projection.projectedTaxFiat, currency)})
                </>
              ) : (
                <>
                  2026 crypto tax already at {formatCurrencyAmount(0, currency)} — adds{' '}
                  {formatCurrencyAmount(
                    Math.abs(projection.harvestedLossFiat),
                    currency
                  )}{' '}
                  to your ordinary-income offset &amp; carryforward shield.
                </>
              )}
            </div>
          </div>

          <button
            type="button"
            disabled={executing}
            onClick={() => void handleHarvestExecution(false)}
            className="inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-xl bg-emerald-500 px-5 py-3 text-sm font-bold text-slate-950 shadow-sm transition-colors hover:bg-emerald-400 disabled:opacity-60"
          >
            {executing ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Building Jupiter v2 Orders...
              </>
            ) : !canSignLive ? (
              <>
                Simulate 1-Click Batch Harvest
                <ArrowRight className="h-4 w-4" />
              </>
            ) : (
              <>
                Harvest {selectedPositions.length} Losses to {targetAsset.symbol}
                <ArrowRight className="h-4 w-4" />
              </>
            )}
          </button>
        </div>
      )}

      {/* Persistent Completed Harvest Receipts */}
      {receipts.length > 0 && (
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50/60 p-5">
          <h3 className="text-sm font-bold text-emerald-950">
            Completed Harvest Receipts ({receipts.length})
          </h3>
          <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
            {receipts.map((r) => (
              <div
                key={`${r.mint}_${r.executedAtUtc}`}
                className="rounded-xl border border-emerald-200 bg-white p-3 text-xs"
              >
                <div className="flex items-center justify-between font-bold text-slate-900">
                  <span>
                    {r.symbol} → {r.targetSymbol}
                  </span>
                  <span className="tabular-nums text-emerald-700">
                    +{formatCurrencyAmount(r.estimatedOutUsd * fxRate, currency)}
                  </span>
                </div>
                <div className="mt-1 tabular-nums text-[11px] text-sky-700">
                  Loss locked: {formatCurrencyAmount(r.lossRealizedUsd * fxRate, currency)}
                </div>
                <div className="mt-1.5">
                  {r.explorerUrl ? (
                    <a
                      href={r.explorerUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 underline"
                    >
                      View on Solscan <ExternalLink className="h-3 w-3" />
                    </a>
                  ) : (
                    <span className="inline-block rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">
                      Simulated Demo Receipt
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Collapsible Illiquid / Rug Skipped Section */}
      {skippedPositions.length > 0 && (
        <div className="rounded-2xl border border-slate-200 bg-white shadow-2xs">
          <button
            type="button"
            onClick={() => setShowSkipped((s) => !s)}
            className="flex w-full items-center justify-between px-5 py-4 text-left"
          >
            <div className="flex items-center gap-2.5">
              <ShieldAlert className="h-5 w-5 text-amber-500" />
              <div>
                <div className="text-sm font-bold text-slate-900">
                  Illiquid &amp; Low-Safety Tokens Safely Skipped ({skippedPositions.length})
                </div>
                <div className="text-xs text-slate-500">
                  Blocked by CoinGecko liquidity (&lt; $10,000) &amp; GT Score (&lt; 40) guard so batched swaps never fail.
                </div>
              </div>
            </div>
            {showSkipped ? (
              <ChevronUp className="h-4 w-4 text-slate-500" />
            ) : (
              <ChevronDown className="h-4 w-4 text-slate-500" />
            )}
          </button>

          {showSkipped && (
            <div className="divide-y divide-slate-100 border-t border-slate-100 px-5 pb-4">
              {skippedPositions.map((pos) => (
                <div
                  key={pos.mint}
                  className="flex flex-col justify-between gap-2 py-3 text-xs sm:flex-row sm:items-center"
                >
                  <div>
                    <span className="font-bold text-slate-900">{pos.symbol}</span>{' '}
                    <span className="text-slate-500">({pos.name})</span>
                    <div className="mt-0.5 text-amber-700">{pos.statusReason}</div>
                  </div>
                  <div className="tabular-nums text-slate-500">
                    Reserve: {formatCurrencyAmount(pos.topPoolReserveUsd * fxRate, currency)} · GT
                    Score: {pos.gtScore !== null ? Math.round(pos.gtScore) : 'N/A'}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
