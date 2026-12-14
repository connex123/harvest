'use client';

import React from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useWallet } from '@solana/wallet-adapter-react';
import { Activity, Leaf } from 'lucide-react';
import { ClientWalletButton } from '@/components/ClientWalletButton';
import { useHarvest } from '@/components/HarvestProvider';
import { SupportedCurrency } from '@/lib/tax/types';

const CURRENCIES: SupportedCurrency[] = ['USD', 'EUR', 'GBP', 'CAD', 'AUD', 'NGN'];

export function shortenAddress(addr: string): string {
  if (!addr || addr.length <= 12) return addr;
  return `${addr.slice(0, 4)}...${addr.slice(-4)}`;
}

export function Navbar() {
  const pathname = usePathname();
  const { publicKey } = useWallet();
  const { payload, currency, updateCurrency, setInspectorOpen, isLoading } = useHarvest();

  const navItems = [
    { href: '/dashboard', label: '1. Your Bill' },
    { href: '/harvest', label: '2. Save More' },
    { href: '/reports', label: '3. Download' },
  ];

  return (
    <header className="sticky top-0 z-30 border-b border-slate-200/80 bg-white/95 backdrop-blur-sm">
      <div className="mx-auto flex max-w-5xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
        <div className="flex min-w-0 items-center gap-5 lg:gap-7">
          <Link
            href="/"
            className="flex shrink-0 items-center gap-2 whitespace-nowrap text-slate-900"
          >
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald-600 text-white shadow-xs">
              <Leaf className="h-4 w-4" />
            </span>
            <span className="text-base font-bold tracking-tight">Harvest</span>
          </Link>

          <nav aria-label="Primary navigation" className="hidden items-center gap-1 md:flex">
            {navItems.map((item) => {
              const active = pathname === item.href;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`shrink-0 whitespace-nowrap rounded-lg px-3 py-1.5 text-sm font-medium transition-colors ${
                    active
                      ? 'bg-emerald-50 font-semibold text-emerald-900 ring-1 ring-emerald-200'
                      : 'text-slate-600 hover:bg-slate-100/80 hover:text-slate-900'
                  }`}
                >
                  {item.label}
                </Link>
              );
            })}
          </nav>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {payload && (
            <span
              className={`hidden items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-1 text-xs font-medium lg:inline-flex ${
                payload.mode === 'demo'
                  ? 'border-amber-200/80 bg-amber-50/80 text-amber-800'
                  : 'border-emerald-200/80 bg-emerald-50/80 text-emerald-800'
              }`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  payload.mode === 'demo' ? 'bg-amber-500' : 'bg-emerald-500'
                }`}
              />
              {payload.mode === 'demo' ? 'Demo' : shortenAddress(payload.solanaAddress)}
            </span>
          )}

          <label className="sr-only" htmlFor="harvest-currency-select">
            Home filing currency
          </label>
          <select
            id="harvest-currency-select"
            value={currency}
            disabled={isLoading}
            onChange={(e) => {
              updateCurrency(e.target.value as SupportedCurrency);
            }}
            className="shrink-0 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-700 shadow-2xs focus:border-emerald-500 focus:outline-none"
          >
            {CURRENCIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>

          <button
            type="button"
            aria-label="API Inspector"
            title="Open CoinGecko API & WebSocket Inspector"
            onClick={() => setInspectorOpen(true)}
            className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-slate-600 transition-colors hover:border-emerald-300 hover:bg-emerald-50/70 hover:text-emerald-900"
          >
            <Activity className="h-3.5 w-3.5 text-emerald-600" />
            <span>API</span>
          </button>

          <div className="hidden shrink-0 sm:block">
            <ClientWalletButton className="whitespace-nowrap">
              {publicKey ? shortenAddress(publicKey.toBase58()) : 'Connect Wallet'}
            </ClientWalletButton>
          </div>
        </div>
      </div>

      {/* Mobile compact navigation */}
      <div className="flex items-center justify-between border-t border-slate-100 px-4 py-2 md:hidden">
        <div className="flex items-center gap-1">
          {navItems.map((item) => {
            const active = pathname === item.href;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`whitespace-nowrap rounded-md px-2.5 py-1 text-xs font-medium ${
                  active
                    ? 'bg-emerald-50 font-semibold text-emerald-900 ring-1 ring-emerald-200'
                    : 'text-slate-600'
                }`}
              >
                {item.label}
              </Link>
            );
          })}
        </div>
      </div>
    </header>
  );
}
