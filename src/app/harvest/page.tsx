'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { Check, ChevronDown, ChevronUp, Copy, ExternalLink, Zap } from 'lucide-react';
import { CoinGeckoAttribution } from '@/components/CoinGeckoAttribution';
import { EmptyWalletState } from '@/components/EmptyWalletState';
import { HarvestQueue } from '@/components/HarvestQueue';
import { useHarvest } from '@/components/HarvestProvider';
import { InfoTooltip } from '@/components/InfoTooltip';
import { StepWizardHeader } from '@/components/StepWizardHeader';
import { DEMO_MINTS, SOLANA_NATIVE_MINT, SOLANA_WRAPPED_MINT } from '@/lib/constants';

interface BlinkPreviewData {
  title: string;
  description: string;
  label: string;
  icon: string;
}

interface BlinkTokenOption {
  mint: string;
  symbol: string;
  defaultAmount: string;
  avgCostUsd?: number | null;
}

export default function HarvestPage() {
  const { payload, selectedMethod, harvestedMints } = useHarvest();

  const blinkTokenOptions: BlinkTokenOption[] = useMemo(() => {
    if (!payload) {
      return [
        { mint: DEMO_MINTS.WIF, symbol: 'WIF', defaultAmount: '250' },
        { mint: DEMO_MINTS.JUP, symbol: 'JUP', defaultAmount: '500' },
        { mint: SOLANA_WRAPPED_MINT, symbol: 'SOL', defaultAmount: '10' },
      ];
    }

    const fromHarvest = payload.harvestPositions.map((p) => ({
      mint: p.mint,
      symbol: p.symbol,
      defaultAmount: String(
        p.balance >= 100
          ? Math.round(p.balance * 0.5)
          : Number(p.balance.toFixed(2)) || 1
      ),
      avgCostUsd: p.avgCostUsd > 0 ? p.avgCostUsd : null,
    }));

    const seen = new Set(fromHarvest.map((o) => o.mint));
    const fromHoldings = payload.holdings
      .filter((h) => h.chain === 'solana' && h.balance > 0 && h.symbol !== 'USDC')
      .map((h) => {
        const normMint = h.mint === SOLANA_NATIVE_MINT ? SOLANA_WRAPPED_MINT : h.mint;
        return {
          mint: normMint,
          symbol: h.symbol,
          defaultAmount: String(
            h.balance >= 100
              ? Math.round(h.balance * 0.25)
              : Number(Math.min(h.balance, 10).toFixed(2)) || 1
          ),
          avgCostUsd: h.avgCostUsd && h.avgCostUsd > 0 ? h.avgCostUsd : null,
        };
      })
      .filter((o) => {
        if (seen.has(o.mint)) return false;
        seen.add(o.mint);
        return true;
      });

    const combined = [...fromHarvest, ...fromHoldings].slice(0, 6);
    return combined.length > 0
      ? combined
      : [{ mint: SOLANA_WRAPPED_MINT, symbol: 'SOL', defaultAmount: '5' }];
  }, [payload]);

  const [showBlinkDrawer, setShowBlinkDrawer] = useState(false);
  const [blinkMint, setBlinkMint] = useState<string>('');
  const [blinkAmount, setBlinkAmount] = useState<string>('250');
  const [blinkData, setBlinkData] = useState<BlinkPreviewData | null>(null);
  const [copied, setCopied] = useState(false);

  // Sync default Blink token to active wallet's first holding/harvest candidate
  useEffect(() => {
    if (blinkTokenOptions.length === 0) return;
    const exists = blinkTokenOptions.some((o) => o.mint === blinkMint);
    if (!exists) {
      setBlinkMint(blinkTokenOptions[0].mint);
      setBlinkAmount(blinkTokenOptions[0].defaultAmount);
    }
  }, [blinkMint, blinkTokenOptions]);

  const selectedBlinkOpt =
    blinkTokenOptions.find((o) => o.mint === blinkMint) ?? blinkTokenOptions[0];

  const blinkRelativePath = selectedBlinkOpt
    ? `/api/actions/tax-preview?mint=${encodeURIComponent(
        selectedBlinkOpt.mint
      )}&amount=${encodeURIComponent(blinkAmount || '1')}&method=${selectedMethod}${
        selectedBlinkOpt.avgCostUsd
          ? `&avgCostUsd=${encodeURIComponent(selectedBlinkOpt.avgCostUsd.toFixed(6))}`
          : ''
      }`
    : '';

  useEffect(() => {
    if (!blinkRelativePath || !showBlinkDrawer) return;
    let active = true;
    const loadBlink = async () => {
      try {
        const res = await fetch(blinkRelativePath, { cache: 'no-store' });
        if (res.ok && active) {
          setBlinkData((await res.json()) as BlinkPreviewData);
        }
      } catch {
        // Ignore transient preview error
      }
    };
    void loadBlink();
    return () => {
      active = false;
    };
  }, [blinkRelativePath, showBlinkDrawer]);

  if (!payload) {
    return <EmptyWalletState title="Scan a Wallet to Lower Your Tax Bill" />;
  }

  const remainingCount = payload.harvestPositions.filter(
    (p) => !harvestedMints.includes(p.mint)
  ).length;

  const cleanBlinkDescription = blinkData?.description
    ? blinkData.description.replace(/\s*·\s*Data provided by CoinGecko API\s*$/i, '')
    : 'Fetching live CoinGecko price, pool liquidity & tax impact...';

  const handleCopyBlink = async () => {
    const fullUrl =
      typeof window !== 'undefined'
        ? `${window.location.origin}${blinkRelativePath}`
        : blinkRelativePath;
    const dialUrl = `https://dial.to/?action=solana-action:${encodeURIComponent(fullUrl)}`;
    try {
      await navigator.clipboard.writeText(dialUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      // Ignore clipboard failure
    }
  };

  return (
    <div className="mx-auto max-w-4xl space-y-5 px-4 py-8 sm:px-6">
      <StepWizardHeader
        activeStep={2}
        eventsCount={payload.transactions.length}
        harvestReadyCount={remainingCount}
        harvestedCount={harvestedMints.length}
      />

      {/* Calm Typographic Page Header */}
      <div className="pt-2">
        <h1 className="text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl">
          Lower your 2026 bill before Dec 31
        </h1>
        <p className="mt-1.5 text-sm text-slate-500">
          Select any losing tokens below to swap into USDC or staked SOL. Every token shown passed our CoinGecko safety &amp; liquidity checks.
        </p>
      </div>

      {/* Main Guided Checklist */}
      <HarvestQueue />

      {/* Closed-by-default Optional Solana Blink Drawer */}
      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xs">
        <button
          type="button"
          onClick={() => setShowBlinkDrawer((v) => !v)}
          className="flex w-full items-center justify-between gap-3 px-5 py-4 text-left transition-colors hover:bg-slate-50/70"
        >
          <div className="flex items-center gap-3">
            <Zap className="h-4 w-4 shrink-0 text-emerald-600" />
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-semibold text-slate-900">
                Optional tool: Preview a single trade on X / Phantom (Solana Blink)
              </span>
              <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                Actions v2.2
              </span>
            </div>
          </div>
          {showBlinkDrawer ? (
            <ChevronUp className="h-4 w-4 shrink-0 text-slate-400" />
          ) : (
            <ChevronDown className="h-4 w-4 shrink-0 text-slate-400" />
          )}
        </button>

        {showBlinkDrawer && (
          <div className="border-t border-slate-100 p-6">
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
              <div className="lg:col-span-6">
                <div className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700">
                  <Zap className="h-3.5 w-3.5" />
                  Shareable Solana Blink
                  <InfoTooltip
                    label="Solana Blink (Actions)"
                    text="A Solana Blink turns any URL into an interactive swap card inside X (Twitter) or Phantom wallet so you can check tax impact right before selling."
                  />
                </div>
                <h2 className="mt-2 text-lg font-bold text-slate-900">
                  &ldquo;Before You Sell&rdquo; Pre-Sell Tax Impact Blink
                </h2>
                <p className="mt-1 text-xs leading-relaxed text-slate-600">
                  Preview the exact realized gain or loss for any holding in your wallet before selling. Powered by{' '}
                  <code className="rounded bg-slate-100 px-1 py-0.5">/api/actions/tax-preview</code> and{' '}
                  <code className="rounded bg-slate-100 px-1 py-0.5">/actions.json</code>.
                </p>

                <div className="mt-4 grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600">
                      Wallet Token
                    </label>
                    <select
                      value={selectedBlinkOpt?.mint ?? ''}
                      onChange={(e) => {
                        const nextOpt = blinkTokenOptions.find(
                          (o) => o.mint === e.target.value
                        );
                        setBlinkMint(e.target.value);
                        if (nextOpt) setBlinkAmount(nextOpt.defaultAmount);
                      }}
                      className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-800"
                    >
                      {blinkTokenOptions.map((opt) => (
                        <option key={opt.mint} value={opt.mint}>
                          {opt.symbol}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600">
                      Sell Amount
                    </label>
                    <input
                      type="number"
                      min={0.01}
                      step="any"
                      value={blinkAmount}
                      onChange={(e) => setBlinkAmount(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-800"
                    />
                  </div>
                </div>

                <div className="mt-4 flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => void handleCopyBlink()}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50"
                  >
                    {copied ? (
                      <Check className="h-3.5 w-3.5 text-emerald-600" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                    {copied ? 'Copied dial.to Blink URL' : 'Copy dial.to Blink URL'}
                  </button>
                  <a
                    href={blinkRelativePath}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-lg bg-slate-100 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-200"
                  >
                    Inspect Action JSON
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                </div>
              </div>

              {/* Authentic Blink / X Social Card Frame */}
              <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 lg:col-span-6">
                <div className="mb-2.5 flex items-center justify-between text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  <span>X / Phantom Blink Card Preview</span>
                  <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                    Actions v2.2
                  </span>
                </div>

                <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
                  <div className="flex items-center justify-between bg-gradient-to-r from-emerald-600 via-teal-600 to-sky-600 px-4 py-3 text-white">
                    <div className="flex items-center gap-2">
                      <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-white/20 text-xs font-bold">
                        H
                      </span>
                      <div>
                        <div className="text-xs font-bold">HARVEST PRE-SELL GUARD</div>
                        <div className="text-[10px] text-emerald-100">
                          Exact OHLCV Tax Check · Jupiter Swap v2
                        </div>
                      </div>
                    </div>
                    <span className="rounded-full bg-white/15 px-2.5 py-0.5 text-[10px] font-semibold">
                      Solana Mainnet
                    </span>
                  </div>

                  <div className="p-4">
                    <div className="text-sm font-bold text-slate-900">
                      {blinkData?.title ?? 'Loading live CoinGecko Blink preview...'}
                    </div>
                    <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
                      {cleanBlinkDescription}
                    </p>

                    <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
                      <span className="inline-flex items-center rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white shadow-2xs">
                        {blinkData?.label ?? 'Harvest Loss to USDC'}
                      </span>
                      <span className="text-[11px] font-medium text-slate-500">
                        Data provided by CoinGecko API
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}
      </section>

      <CoinGeckoAttribution />
    </div>
  );
}
