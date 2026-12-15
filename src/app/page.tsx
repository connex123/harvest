'use client';

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useWallet } from '@solana/wallet-adapter-react';
import {
  ArrowRight,
  CalendarClock,
  ChevronDown,
  ChevronUp,
  FileSpreadsheet,
  Loader2,
  PlayCircle,
  Scissors,
  Search,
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
  'Reading Solana activity via CoinGecko...',
  'Checking historical prices at each trade time...',
  'Comparing tax methods to find your lowest bill...',
  'Verifying safe tokens you can harvest before Dec 31...',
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
    <div className="bg-gradient-to-b from-emerald-50/40 via-[#FAFAFA] to-[#FAFAFA]">
      <div className="mx-auto max-w-5xl px-4 py-10 sm:px-6 sm:py-16">
        {/* Hero Grid */}
        <div className="grid grid-cols-1 items-start gap-10 lg:grid-cols-12">
          <div className="lg:col-span-7">
            <div className="inline-flex items-center gap-2 rounded-full border border-emerald-200 bg-white px-3.5 py-1.5 text-xs font-semibold text-emerald-800 shadow-2xs">
              <CalendarClock className="h-3.5 w-3.5 text-emerald-600" />
              <span>
                2026 Tax Window
                {daysUntilCutoff !== null
                  ? ` · ${daysUntilCutoff} days left before Dec 31`
                  : ' · Lock in savings before Dec 31'}
              </span>
            </div>

            <h1 className="mt-5 text-3xl font-extrabold tracking-tight text-slate-900 sm:text-5xl sm:leading-[1.08]">
              Do your 2026 crypto taxes in minutes—and pay less.
            </h1>

            <p className="mt-4 max-w-xl text-base leading-relaxed text-slate-600">
              See what you owe, legally lower your bill before Dec 31, and download forms ready for TurboTax or your accountant.
            </p>

            {/* Primary Demo CTA + Wallet Actions */}
            <div className="mt-8 flex flex-wrap items-center gap-3">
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

            {/* Single Clean Before -> After Example Pill */}
            <div className="mt-6 inline-flex flex-wrap items-center gap-2 rounded-full border border-slate-200 bg-white px-4 py-2 text-xs shadow-2xs">
              <Sparkles className="h-3.5 w-3.5 text-emerald-600" />
              <span className="font-medium text-slate-500">Sample demo portfolio:</span>
              <span className="tabular-nums text-slate-500">
                FIFO bill <span className="line-through">$3,948.75</span>
              </span>
              <span className="text-slate-400">→</span>
              <span className="tabular-nums font-bold text-emerald-700">
                With Harvest $495.00
              </span>
              <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-bold text-emerald-700">
                Save 87%
              </span>
            </div>
          </div>

          {/* Right Wallet Check Card */}
          <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm lg:col-span-5">
            <h2 className="text-base font-bold text-slate-900">
              Check Your Wallet (Read-Only)
            </h2>
            <p className="mt-1 text-xs text-slate-500">
              No signup required. Enter a public Solana address to calculate your 2026 summary.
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
                    className="text-[11px] font-semibold text-emerald-700 hover:text-emerald-900 hover:underline"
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
                  placeholder="Paste any Solana address"
                  className="mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-500 focus:bg-white focus:outline-none"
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
                    className="mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50 text-sm font-medium text-slate-900 focus:border-emerald-500 focus:bg-white focus:outline-none"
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
                    className="inline-flex w-full items-center justify-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-2.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
                  >
                    <span className="truncate">+ Add Base or ETH</span>
                    {showEvm ? (
                      <ChevronUp className="h-3.5 w-3.5 shrink-0" />
                    ) : (
                      <ChevronDown className="h-3.5 w-3.5 shrink-0" />
                    )}
                  </button>
                </div>
              </div>

              {showEvm && (
                <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-slate-700">
                      Include Base or Ethereum wallet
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
                    placeholder="0x... wallet address"
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-emerald-500 focus:outline-none"
                  />
                </div>
              )}

              {error && (
                <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                  {error}
                </div>
              )}

              {isLoading && (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3 text-xs text-emerald-900">
                  <div className="flex items-center gap-2 font-semibold">
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-emerald-700" />
                    {SCAN_STAGES[scanStageIdx]}
                  </div>
                  <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-emerald-100">
                    <div
                      className="h-full rounded-full bg-emerald-600 transition-all duration-500"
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
                    Checking 2026 Taxes...
                  </>
                ) : (
                  <>
                    Check My 2026 Taxes
                    <ArrowRight className="h-4 w-4" />
                  </>
                )}
              </button>

              <p className="text-center text-[11px] text-slate-400">
                Read-only scan. Nothing moves without your wallet signature.
              </p>
            </form>
          </div>
        </div>

        {/* 3 Ultra-Clean Calm Step Cards */}
        <div className="mt-14 grid grid-cols-1 gap-4 md:grid-cols-3">
          <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-2xs">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
              <Search className="h-4 w-4" />
            </div>
            <h3 className="mt-3 text-sm font-bold text-slate-900">
              1. See your bill in plain English
            </h3>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-500">
              We price every trade with CoinGecko data and compare FIFO, LIFO and HIFO so you can see which lowers your 2026 bill.
            </p>
          </div>

          <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-2xs">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-sky-50 text-sky-700">
              <Scissors className="h-4 w-4" />
            </div>
            <h3 className="mt-3 text-sm font-bold text-slate-900">
              2. Lower it safely before Dec 31
            </h3>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-500">
              Swap verified losing tokens into USDC in one step to lock in deductions—bad or illiquid tokens are filtered out.
            </p>
          </div>

          <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-2xs">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-slate-100 text-slate-700">
              <FileSpreadsheet className="h-4 w-4" />
            </div>
            <h3 className="mt-3 text-sm font-bold text-slate-900">
              3. Download &amp; file
            </h3>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-500">
              Get a Form 8949 spreadsheet and printable PDF summary backed by CoinGecko price timestamps.
            </p>
          </div>
        </div>

        <CoinGeckoAttribution className="mt-12" />
      </div>
    </div>
  );
}
