'use client';

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useWallet } from '@solana/wallet-adapter-react';
import {
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  FileSpreadsheet,
  Loader2,
  PlayCircle,
  Scissors,
  Search,
  ShieldCheck,
  Sparkles,
  Wallet,
} from 'lucide-react';
import { ClientWalletButton } from '@/components/ClientWalletButton';
import { CoinGeckoAttribution } from '@/components/CoinGeckoAttribution';
import { useHarvest } from '@/components/HarvestProvider';
import { SupportedCurrency } from '@/lib/tax/types';

const SAMPLE_MAINNET_WALLET = 'HYe4vSaEGqQKnDrxWDrk3o5H2gznv7qtij5G6NNG8WHd';

const CURRENCIES: Array<{ code: SupportedCurrency; label: string }> = [
  { code: 'USD', label: 'USD ($)' },
  { code: 'EUR', label: 'EUR (€)' },
  { code: 'GBP', label: 'GBP (£)' },
  { code: 'CAD', label: 'CAD (CA$)' },
  { code: 'AUD', label: 'AUD (A$)' },
  { code: 'NGN', label: 'NGN (₦)' },
];

const SCAN_STAGES = [
  'Fetching Solana DEX swaps & transfers via CoinGecko...',
  'Pricing historical trades with CoinGecko OHLCV candles...',
  'Running deterministic FIFO / LIFO / HIFO comparison...',
  'Checking pool liquidity & GeckoTerminal safety scores...',
];

export default function LandingPage() {
  const router = useRouter();
  const { publicKey } = useWallet();
  const {
    currency,
    updateCurrency,
    syncDemoWallet,
    syncWallet,
    isLoading,
    error,
    clearError,
  } = useHarvest();

  const [solanaAddress, setSolanaAddress] = useState('');
  const [showEvm, setShowEvm] = useState(false);
  const [evmAddress, setEvmAddress] = useState('');
  const [evmNetwork, setEvmNetwork] = useState<'base' | 'eth'>('base');
  const [daysUntilCutoff, setDaysUntilCutoff] = useState<number | null>(null);
  const [scanStageIdx, setScanStageIdx] = useState(0);

  useEffect(() => {
    const cutoff = Date.UTC(2026, 11, 31, 23, 59, 59);
    const diffDays = Math.max(0, Math.ceil((cutoff - Date.now()) / 86400000));
    setDaysUntilCutoff(diffDays);
  }, []);

  useEffect(() => {
    if (!isLoading) {
      setScanStageIdx(0);
      return;
    }
    const timer = setInterval(() => {
      setScanStageIdx((prev) => Math.min(SCAN_STAGES.length - 1, prev + 1));
    }, 1800);
    return () => clearInterval(timer);
  }, [isLoading]);

  const handleTryDemo = async () => {
    const res = await syncDemoWallet();
    if (res) {
      router.push('/dashboard');
    }
  };

  const runLiveScan = async (targetAddr: string) => {
    if (!targetAddr) return;
    const res = await syncWallet({
      solanaAddress: targetAddr,
      evmAddress: showEvm && evmAddress.trim() ? evmAddress.trim() : null,
      evmNetwork,
      currency,
    });
    if (res) {
      router.push('/dashboard');
    }
  };

  const handleScanWallet = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetAddr = solanaAddress.trim() || publicKey?.toBase58() || '';
    await runLiveScan(targetAddr);
  };

  const connectedShort = publicKey
    ? `${publicKey.toBase58().slice(0, 4)}...${publicKey.toBase58().slice(-4)}`
    : null;

  return (
    <div className="bg-gradient-to-b from-emerald-50/50 via-[#FAFAFA] to-[#FAFAFA]">
      <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 sm:py-12">
        {/* Year-end tax-loss cutoff banner */}
        <div className="mb-8 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-sky-200 bg-white/90 px-4 py-3 text-xs text-sky-900 shadow-2xs">
          <div className="flex items-center gap-2 font-medium">
            <CalendarClock className="h-4 w-4 shrink-0 text-sky-700" />
            <span>
              <strong>2026 Tax-Loss Harvesting Window:</strong> Lock in realized losses on Solana before{' '}
              <strong>December 31, 2026</strong>
              {daysUntilCutoff !== null ? ` (${daysUntilCutoff} days left)` : ''}.
            </span>
          </div>
          <span className="rounded-full bg-sky-50 px-2.5 py-0.5 text-[11px] font-semibold text-sky-800">
            Zero Spreadsheets · Pure Deterministic Math
          </span>
        </div>

        {/* Hero Grid */}
        <div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-12">
          <div className="lg:col-span-7">
            <div className="inline-flex items-center gap-2 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-800">
              <ShieldCheck className="h-3.5 w-3.5" />
              Consumer-Simple Solana + EVM Crypto Tax App
            </div>

            <h1 className="mt-4 text-3xl font-extrabold tracking-tight text-slate-900 sm:text-5xl sm:leading-[1.08]">
              Pay less crypto tax in 2026—without spreadsheets.
            </h1>

            <p className="mt-4 max-w-2xl text-base leading-relaxed text-slate-600">
              Harvest reads your Solana (and optional Base or Ethereum) history with exact CoinGecko candle pricing, automatically finds the IRS-approved lot method that lowers your bill, and lets you swap losing bags into USDC before Dec 31 in one click.
            </p>

            {/* Mandatory Prominent Demo CTA + Wallet Actions */}
            <div className="mt-7 flex flex-wrap items-center gap-3">
              <button
                type="button"
                disabled={isLoading}
                onClick={() => void handleTryDemo()}
                className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-6 py-3.5 text-sm font-bold text-white shadow-sm transition-colors hover:bg-emerald-700 disabled:opacity-60"
              >
                {isLoading ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <PlayCircle className="h-4 w-4" />
                )}
                Try Live Interactive Demo
              </button>

              {publicKey ? (
                <button
                  type="button"
                  disabled={isLoading}
                  onClick={() => void runLiveScan(publicKey.toBase58())}
                  className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-5 py-3.5 text-sm font-bold text-white shadow-sm transition-colors hover:bg-slate-800 disabled:opacity-60"
                >
                  <Wallet className="h-4 w-4 text-emerald-400" />
                  Scan Connected Wallet ({connectedShort})
                </button>
              ) : (
                <ClientWalletButton>Connect Phantom / Solflare</ClientWalletButton>
              )}
            </div>

            {/* Standout Visual Preview Strip */}
            <div className="mt-7 grid grid-cols-3 gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs">
              <div>
                <div className="text-[11px] font-medium text-slate-500">Standard FIFO Bill</div>
                <div className="mt-0.5 tabular-nums text-base font-bold text-slate-500 line-through">
                  $3,948.75
                </div>
              </div>
              <div>
                <div className="text-[11px] font-medium text-emerald-700">HIFO + Loss Harvest</div>
                <div className="mt-0.5 tabular-nums text-base font-extrabold text-emerald-600">
                  $495.00
                </div>
              </div>
              <div className="border-l border-slate-100 pl-3">
                <div className="inline-flex items-center gap-1 text-[11px] font-semibold text-sky-700">
                  <Sparkles className="h-3 w-3" />
                  Sample Savings
                </div>
                <div className="mt-0.5 tabular-nums text-base font-extrabold text-slate-900">
                  $3,453.75 (87%)
                </div>
              </div>
            </div>

            <div className="mt-5 flex flex-wrap items-center gap-x-6 gap-y-2 text-xs text-slate-500">
              <span className="inline-flex items-center gap-1.5">
                <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                Beginner-friendly 3-step flow
              </span>
              <span className="inline-flex items-center gap-1.5">
                <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                Rug &amp; illiquid pool guard
              </span>
              <span className="inline-flex items-center gap-1.5">
                <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                Form 8949 CSV &amp; PDF packet
              </span>
            </div>
          </div>

          {/* Right Wallet Scan Card */}
          <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm lg:col-span-5">
            <h2 className="text-base font-bold text-slate-900">
              Scan Any Solana Wallet
            </h2>
            <p className="mt-1 text-xs text-slate-500">
              Read-only scan of public onchain activity. Nothing moves without your explicit wallet signature.
            </p>

            <form onSubmit={(e) => void handleScanWallet(e)} className="mt-5 space-y-4">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="solana-address-input"
                    className="block text-xs font-semibold text-slate-700"
                  >
                    Solana Wallet Address
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      clearError();
                      setSolanaAddress(SAMPLE_MAINNET_WALLET);
                    }}
                    className="text-[11px] font-semibold text-sky-700 hover:text-sky-900 hover:underline"
                  >
                    Try sample mainnet wallet
                  </button>
                </div>
                <input
                  id="solana-address-input"
                  type="text"
                  value={solanaAddress}
                  onChange={(e) => {
                    if (error) clearError();
                    setSolanaAddress(e.target.value);
                  }}
                  placeholder="Paste any Solana address (or connect Phantom)"
                  className="mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-sky-500 focus:bg-white focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="landing-currency-select"
                    className="block text-xs font-semibold text-slate-700"
                  >
                    Home Currency
                  </label>
                  <select
                    id="landing-currency-select"
                    value={currency}
                    onChange={(e) => updateCurrency(e.target.value as SupportedCurrency)}
                    className="mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50 text-sm font-medium text-slate-900 focus:border-sky-500 focus:bg-white focus:outline-none"
                  >
                    {CURRENCIES.map((c) => (
                      <option key={c.code} value={c.code}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex items-end">
                  <button
                    type="button"
                    onClick={() => setShowEvm((v) => !v)}
                    className="inline-flex w-full items-center justify-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    + Add EVM Wallet
                    {showEvm ? (
                      <ChevronUp className="h-3.5 w-3.5" />
                    ) : (
                      <ChevronDown className="h-3.5 w-3.5" />
                    )}
                  </button>
                </div>
              </div>

              {showEvm && (
                <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-slate-700">
                      Optional EVM Consolidation
                    </span>
                    <div className="flex gap-1.5">
                      {(['base', 'eth'] as const).map((net) => (
                        <button
                          key={net}
                          type="button"
                          onClick={() => setEvmNetwork(net)}
                          className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold uppercase ${
                            evmNetwork === net
                              ? 'bg-slate-900 text-white'
                              : 'border border-slate-200 bg-white text-slate-600'
                          }`}
                        >
                          {net === 'eth' ? 'Ethereum' : 'Base'}
                        </button>
                      ))}
                    </div>
                  </div>
                  <input
                    type="text"
                    value={evmAddress}
                    onChange={(e) => setEvmAddress(e.target.value)}
                    placeholder="0x... EVM wallet address"
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-sky-500 focus:outline-none"
                  />
                </div>
              )}

              {error && (
                <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                  {error}
                </div>
              )}

              {isLoading && (
                <div className="rounded-xl border border-sky-200 bg-sky-50 p-3 text-xs text-sky-900">
                  <div className="flex items-center gap-2 font-semibold">
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-sky-700" />
                    {SCAN_STAGES[scanStageIdx]}
                  </div>
                  <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-sky-100">
                    <div
                      className="h-full rounded-full bg-sky-600 transition-all duration-500"
                      style={{
                        width: `${((scanStageIdx + 1) / SCAN_STAGES.length) * 100}%`,
                      }}
                    />
                  </div>
                </div>
              )}

              <button
                type="submit"
                disabled={isLoading || (!solanaAddress.trim() && !publicKey)}
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-3 text-sm font-bold text-white transition-colors hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {isLoading ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Analyzing Wallet...
                  </>
                ) : (
                  <>
                    Analyze Wallet &amp; Find Savings
                    <ArrowRight className="h-4 w-4" />
                  </>
                )}
              </button>
            </form>
          </div>
        </div>

        {/* 3-Step Clear Beginner Walkthrough */}
        <div className="mt-12 grid grid-cols-1 gap-4 md:grid-cols-3">
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-sky-50 text-sky-700">
              <Search className="h-5 w-5" />
            </div>
            <h3 className="mt-3 text-sm font-bold text-slate-900">
              1. Scan &amp; Pick Lowest Tax Method
            </h3>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
              Every swap and transfer across Solana (plus Base or Ethereum) is priced at its exact timestamp using CoinGecko OHLCV candles, then checked across FIFO, LIFO, and HIFO.
            </p>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
              <Scissors className="h-5 w-5" />
            </div>
            <h3 className="mt-3 text-sm font-bold text-slate-900">
              2. Harvest Losing Bags Safely
            </h3>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
              Dead or illiquid rugs are blocked automatically. Select healthy underwater tokens and batch-swap into USDC via Jupiter Swap v2 before Dec 31.
            </p>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-100 text-slate-800">
              <FileSpreadsheet className="h-5 w-5" />
            </div>
            <h3 className="mt-3 text-sm font-bold text-slate-900">
              3. Download Filing-Ready Packet
            </h3>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
              Export an IRS Form 8949 CSV and a clean Capital Gains PDF in your home currency—every row cites the exact CoinGecko timestamp.
            </p>
          </div>
        </div>

        <CoinGeckoAttribution className="mt-10" />
      </div>
    </div>
  );
}
