import type { Metadata } from 'next';
import { Inter } from 'next/font/google';
import React from 'react';
import { ApiInspectorDrawer } from '@/components/ApiInspectorDrawer';
import { HarvestProvider } from '@/components/HarvestProvider';
import { Navbar } from '@/components/Navbar';
import { SolanaWalletProvider } from '@/components/SolanaWalletProvider';
import './globals.css';

const inter = Inter({
  subsets: ['latin'],
  variable: '--font-inter',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'Harvest — Crypto Tax Filing & Year-End Solana Tax-Loss Harvesting',
  description:
    'Instant multi-chain FIFO/LIFO/HIFO cost basis, 1-click batched Solana tax-loss harvesting via Jupiter Swap v2, and Form 8949 exports powered by CoinGecko API.',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={inter.variable}>
      <body className="min-h-screen bg-[#FAFAFA] text-[#0F172A] antialiased">
        <SolanaWalletProvider>
          <HarvestProvider>
            <div className="flex min-h-screen flex-col">
              <Navbar />
              <main className="flex-1">{children}</main>
              <ApiInspectorDrawer />
            </div>
          </HarvestProvider>
        </SolanaWalletProvider>
      </body>
    </html>
  );
}
