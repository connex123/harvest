'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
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

    source.addEventListener('price', (ev) => {
      try {
        const tick = JSON.parse((ev as MessageEvent).data) as {
          mint: string;
          priceUsd: number;
          updatedAtUtc: string;
        };
        if (tick?.mint && Number.isFinite(tick.priceUsd)) {
          // "Live prices" only once a real CoinGecko price tick has arrived
          setStreamConnected(true);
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

  // Only show a token amount when we have a real price for the target (stablecoins = $1, or
  // the wallet already holds it). Otherwise show the USD value alone.
  const heldTargetPriceUsd =
    payload?.holdings.find((h) => h.chain === 'solana' && h.mint === targetAsset.mint)?.priceUsd ?? null;
  const targetPriceUsd: number | null = isTargetStablecoin ? 1 : heldTargetPriceUsd;
  const estimatedTargetTokenQty =
    projection && targetPriceUsd !== null && targetPriceUsd > 0
      ? projection.estimatedProceedsUsd / targetPriceUsd
      : null;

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

      if (isDemoOrSim && payload.mode === 'live') {
        // A real wallet that wasn't signed for: show the projected impact only. Nothing was sold,
        // so nothing is written into the wallet's tax records or Form 8949.
        setExecMessage(
          `Preview only — nothing was sold. Selling these ${quotes.length} token(s) would realize ${formatCurrencyAmount(
            Math.abs(quoteData.totalRealizedLossUsd) * fxRate,
            currency
          )} in losses for ~${formatCurrencyAmount(
            quoteData.totalEstimatedOutUsd * fxRate,
            currency
          )} of ${targetAsset.symbol}. Your tax summary and forms are unchanged. Connect this wallet to sign the swaps for real.`
        );
        return;
      }

      if (isDemoOrSim) {
        const nowIso = new Date().toISOString();
        const receiptsOut: HarvestExecutionReceipt[] = quotes.map((q) => ({
          mint: q.inputMint,
          symbol: q.symbol,
          lossRealizedUsd: Math.min(0, q.unrealizedPnlUsd),
          estimatedOutUsd: q.estimatedOutUsd,
          outAmountUi: q.outAmountUi,
          targetSymbol: targetAsset.symbol,
          targetMint: targetAsset.mint,
          signature: null,
          explorerUrl: null,
          simulated: true,
          executedAtUtc: nowIso,
        }));
        recordCompletedHarvest(receiptsOut);
        setExecMessage(
          `Sample harvest complete (demo — nothing was sold): realized ${formatCurrencyAmount(
            Math.abs(quoteData.totalRealizedLossUsd) * fxRate,
            currency
          )} in 2026 tax losses into ${quoteData.totalEstimatedOutUi.toFixed(
            isTargetStablecoin ? 2 : 4
          )} ${targetAsset.symbol} (${formatCurrencyAmount(
            quoteData.totalEstimatedOutUsd * fxRate,
            currency
          )}). The sample 2026 Summary & Tax Packet are updated.`
        );
        return;
      }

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
              outAmountUi: matched?.outAmountUi ?? 0,
              targetSymbol: targetAsset.symbol,
              targetMint: targetAsset.mint,
              signature: r.signature,
              explorerUrl: r.explorerUrl,
              simulated: false,
              executedAtUtc: nowIso,
            };
          }
        );

      const failedCount = (execData.results ?? []).length - succeededItems.length;
      if (succeededItems.length > 0) {
        recordCompletedHarvest(succeededItems);
        setExecMessage(
          `Executed ${succeededItems.length} swap(s) on Solana mainnet via Jupiter Swap v2.`
        );
        if (failedCount > 0) {
          setExecError(
            `${failedCount} swap(s) did not go through and were not recorded. Those tokens are still in your wallet — you can try them again.`
          );
        }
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

  const receivePreviewText = isTargetStablecoin
    ? `${formatCurrencyAmount(
        (projection?.estimatedProceedsUsd ?? 0) * fxRate,
        currency
      )} ${targetAsset.symbol}`
    : estimatedTargetTokenQty !== null
      ? `${estimatedTargetTokenQty.toFixed(3)} ${targetAsset.symbol} (~${formatCurrencyAmount(
          (projection?.estimatedProceedsUsd ?? 0) * fxRate,
          currency
        )})`
      : `${formatCurrencyAmount((projection?.estimatedProceedsUsd ?? 0) * fxRate, currency)} of ${targetAsset.symbol}`;

  return (
    <div className="space-y-5">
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

      {/* Main Calm Checklist Card with Merged Controls */}
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-col justify-between gap-3 border-b border-slate-100 bg-slate-50/70 px-5 py-3.5 sm:flex-row sm:items-center">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="text-sm font-bold text-slate-900">
              {liveEnrichedReady.length} safe tokens ready
            </span>
            <span
              className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                streamConnected
                  ? 'bg-emerald-50 text-emerald-700'
                  : 'bg-slate-200/70 text-slate-600'
              }`}
            >
              <Radio className="h-3 w-3" />
              {streamConnected ? 'Live prices' : 'CoinGecko feed'}
            </span>
            <div className="flex items-center gap-2 border-l border-slate-200 pl-2.5 text-xs font-semibold">
              <button
                type="button"
                onClick={selectAllHarvestMints}
                className="text-emerald-700 hover:text-emerald-900"
              >
                Select All
              </button>
              <span className="text-slate-300">·</span>
              <button
                type="button"
                onClick={clearHarvestMints}
                className="text-slate-500 hover:text-slate-800"
              >
                Clear
              </button>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <label
              htmlFor="target-output-asset"
              className="whitespace-nowrap text-xs font-medium text-slate-500"
            >
              Receive in
            </label>
            <select
              id="target-output-asset"
              value={targetOutputMint}
              onChange={(e) => setTargetOutputMint(e.target.value)}
              className="whitespace-nowrap rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-800 focus:border-emerald-500 focus:outline-none"
            >
              {HARVEST_TARGET_ASSETS.map((a) => (
                <option key={a.mint} value={a.mint}>
                  {a.symbol} — {a.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        {liveEnrichedReady.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            {harvestedMints.length > 0
              ? 'All eligible tax-loss positions in this session have been harvested!'
              : `No liquid Solana holdings with unrealized losses below -${formatCurrencyAmount(5 * fxRate, currency)} were found for this wallet. Harvest needs a cost basis to spot a loss, so tokens with no purchase history found aren't listed.`}
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {liveEnrichedReady.map((pos) => {
              const checked = selectedHarvestMints.includes(pos.mint);
              const safetyTooltip = `GeckoTerminal GT Score: ${
                pos.gtScore !== null ? `${Math.round(pos.gtScore)}/100` : 'not scored (native SOL)'
              } · Pool Liquidity: ${formatCurrencyAmount(
                pos.topPoolReserveUsd * fxRate,
                currency
              )} · ${
                pos.safetyFlags.mintRenounced && pos.safetyFlags.freezeRenounced
                  ? 'Mint & Freeze Authorities Renounced'
                  : 'Token Authority Active'
              }`;

              return (
                <label
                  key={pos.mint}
                  className={`flex cursor-pointer flex-col justify-between gap-3 px-5 py-4 transition-colors sm:flex-row sm:items-center ${
                    checked ? 'bg-emerald-50/30' : 'hover:bg-slate-50/70'
                  }`}
                >
                  <div className="flex items-center gap-3.5">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleHarvestMint(pos.mint)}
                      className="h-4 w-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                    />
                    <TokenAvatar symbol={pos.symbol} logoUrl={pos.logoUrl} />
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-bold text-slate-900">
                          {pos.symbol}
                        </span>
                        <span className="text-xs text-slate-500">{pos.name}</span>
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
                          <ShieldCheck className="h-3 w-3" />
                          Safety checked
                          <InfoTooltip label="CoinGecko Safety Details" text={safetyTooltip} />
                        </span>
                      </div>
                      <div className="mt-1 tabular-nums text-xs text-slate-500">
                        {pos.balance.toLocaleString('en-US', { maximumFractionDigits: 4 })}{' '}
                        {pos.symbol} · Worth ~
                        {formatCurrencyAmount(pos.currentValueUsd * fxRate, currency)}
                      </div>
                    </div>
                  </div>

                  <div className="pl-7 sm:pl-0 sm:text-right">
                    <div className="tabular-nums text-sm font-bold text-emerald-700">
                      Saves +{formatCurrencyAmount(pos.estimatedTaxSavingsFiat, currency)}
                    </div>
                    <div className="mt-0.5 tabular-nums text-xs text-slate-500">
                      Loss {formatCurrencyAmount(pos.unrealizedPnlFiat, currency)}
                    </div>
                  </div>
                </label>
              );
            })}
          </div>
        )}
      </div>

      {/* Calm Action Bar */}
      {projection && selectedPositions.length > 0 && (
        <div className="space-y-2.5">
          <div className="flex flex-col justify-between gap-4 rounded-2xl bg-slate-900 p-5 text-white shadow-md sm:flex-row sm:items-center">
            <div className="min-w-0">
              <div className="text-xs font-medium text-slate-300">
                {payload.mode === 'demo'
                  ? 'Interactive Demo Preview'
                  : canSignLive
                    ? `Ready to Sign (${publicKey?.toBase58().slice(0, 4)}...${publicKey?.toBase58().slice(-4)})`
                    : publicKey
                      ? 'Read-Only Preview (Connect matching wallet to execute live)'
                      : 'Read-Only Preview (Connect Phantom / Solflare to sign live)'}
              </div>
              <div className="mt-1 tabular-nums text-base font-bold">
                {projection.projectedTaxSavingsFiat > 0.5
                  ? `Swap ${selectedPositions.length} token${selectedPositions.length > 1 ? 's' : ''} into ~${receivePreviewText} and save +${formatCurrencyAmount(projection.projectedTaxSavingsFiat, currency)} in 2026 tax`
                  : `Swap ${selectedPositions.length} token${selectedPositions.length > 1 ? 's' : ''} into ~${receivePreviewText} to lock in ${formatCurrencyAmount(Math.abs(projection.harvestedLossFiat), currency)} loss`}
              </div>
              <div className="mt-1 text-xs text-emerald-300">
                {projection.projectedTaxSavingsFiat > 0.5
                  ? `Drops your projected 2026 tax bill from ${formatCurrencyAmount(projection.baselineTaxFiat, currency)} to ${formatCurrencyAmount(projection.projectedTaxFiat, currency)}`
                  : `2026 crypto tax already at ${formatCurrencyAmount(0, currency)} — adds ${formatCurrencyAmount(Math.abs(projection.harvestedLossFiat), currency)} to your carryforward shield.`}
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
                  Preparing Swaps...
                </>
              ) : !canSignLive ? (
                <>
                  Simulate Batch Harvest
                  <ArrowRight className="h-4 w-4" />
                </>
              ) : (
                <>
                  Swap {selectedPositions.length} Tokens &amp; Lock In Savings
                  <ArrowRight className="h-4 w-4" />
                </>
              )}
            </button>
          </div>

          <div className="text-center">
            <Link
              href="/reports"
              className="text-xs font-medium text-slate-500 hover:text-slate-800 hover:underline"
            >
              Skip for now — go to Step 3: Download Tax Forms →
            </Link>
          </div>
        </div>
      )}

      {/* Persistent Completed Harvest Receipts */}
      {receipts.length > 0 && (
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50/60 p-5">
          <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
            <h3 className="text-sm font-bold text-emerald-950">
              Completed Harvest Receipts ({receipts.length})
            </h3>
            <Link
              href="/reports"
              className="inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white shadow-2xs transition-colors hover:bg-emerald-700"
            >
              Continue to Step 3: Download Updated Tax Packet
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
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

      {/* Collapsible Low-Liquidity Tokens Accordion */}
      {skippedPositions.length > 0 && (
        <div className="rounded-2xl border border-slate-200 bg-white shadow-2xs">
          <button
            type="button"
            onClick={() => setShowSkipped((s) => !s)}
            className="flex w-full items-center justify-between px-5 py-4 text-left transition-colors hover:bg-slate-50/70"
          >
            <div className="flex items-center gap-2.5">
              <ShieldAlert className="h-4 w-4 shrink-0 text-amber-500" />
              <div>
                <div className="text-sm font-semibold text-slate-900">
                  {skippedPositions.length} unsafe or low-liquidity tokens automatically hidden
                </div>
                <div className="text-xs text-slate-500">
                  Filtered by our CoinGecko liquidity (&lt; $10,000) and safety score guard
                </div>
              </div>
            </div>
            {showSkipped ? (
              <ChevronUp className="h-4 w-4 text-slate-400" />
            ) : (
              <ChevronDown className="h-4 w-4 text-slate-400" />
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
