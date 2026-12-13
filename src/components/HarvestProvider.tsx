'use client';

import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { HARVEST_TARGET_ASSETS, SOLANA_USDC_MINT } from '@/lib/constants';
import { compareTaxMethods } from '@/lib/tax/lotEngine';
import {
  AccountingMethod,
  HarvestPosition,
  SupportedCurrency,
  WalletHoldingView,
  WalletSyncPayload,
} from '@/lib/tax/types';

export interface HarvestExecutionReceipt {
  mint: string;
  symbol: string;
  lossRealizedUsd: number;
  estimatedOutUsd: number;
  targetSymbol: string;
  signature: string | null;
  explorerUrl: string | null;
  simulated: boolean;
  executedAtUtc: string;
}

interface HarvestContextValue {
  payload: WalletSyncPayload | null;
  selectedMethod: AccountingMethod;
  setSelectedMethod: (method: AccountingMethod) => void;
  currency: SupportedCurrency;
  taxRate: number;
  targetOutputMint: string;
  setTargetOutputMint: (mint: string) => void;
  selectedHarvestMints: string[];
  toggleHarvestMint: (mint: string) => void;
  selectAllHarvestMints: () => void;
  clearHarvestMints: () => void;
  harvestedMints: string[];
  receipts: HarvestExecutionReceipt[];
  isLoading: boolean;
  error: string | null;
  clearError: () => void;
  inspectorOpen: boolean;
  setInspectorOpen: (open: boolean) => void;
  syncDemoWallet: () => Promise<WalletSyncPayload | null>;
  syncWallet: (params: {
    solanaAddress: string;
    evmAddress?: string | null;
    evmNetwork?: 'base' | 'eth';
    currency?: SupportedCurrency;
    taxRate?: number;
  }) => Promise<WalletSyncPayload | null>;
  updateCurrency: (nextCurrency: SupportedCurrency) => void;
  updateTaxRate: (nextRate: number) => void;
  recordCompletedHarvest: (items: HarvestExecutionReceipt[]) => void;
  resetSession: () => void;
}

const STORAGE_KEY = 'harvest_wallet_session_v1';

const HarvestContext = createContext<HarvestContextValue | null>(null);

export function HarvestProvider({ children }: { children: React.ReactNode }) {
  const [payload, setPayload] = useState<WalletSyncPayload | null>(null);
  const [selectedMethod, setSelectedMethod] = useState<AccountingMethod>('HIFO');
  const [currency, setCurrency] = useState<SupportedCurrency>('USD');
  const [taxRate, setTaxRate] = useState<number>(0.25);
  const [targetOutputMint, setTargetOutputMint] = useState<string>(
    HARVEST_TARGET_ASSETS[0].mint
  );
  const [selectedHarvestMints, setSelectedHarvestMints] = useState<string[]>([]);
  const [harvestedMints, setHarvestedMints] = useState<string[]>([]);
  const [receipts, setReceipts] = useState<HarvestExecutionReceipt[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [inspectorOpen, setInspectorOpen] = useState<boolean>(false);

  // Restore session across page reloads
  useEffect(() => {
    try {
      const saved = window.sessionStorage.getItem(STORAGE_KEY);
      if (!saved) return;
      const parsed = JSON.parse(saved) as {
        payload?: WalletSyncPayload;
        selectedMethod?: AccountingMethod;
        harvestedMints?: string[];
        receipts?: HarvestExecutionReceipt[];
      };
      if (parsed.payload) {
        setPayload(parsed.payload);
        setCurrency(parsed.payload.currency);
        setTaxRate(parsed.payload.taxRate);
        setSelectedMethod(parsed.selectedMethod ?? parsed.payload.taxResult.optimalMethod);
        const alreadyDone = new Set(parsed.harvestedMints ?? []);
        setHarvestedMints(parsed.harvestedMints ?? []);
        setReceipts(parsed.receipts ?? []);
        setSelectedHarvestMints(
          parsed.payload.harvestPositions
            .filter((p) => !alreadyDone.has(p.mint))
            .map((p) => p.mint)
        );
      }
    } catch {
      // Ignore corrupt sessionStorage
    }
  }, []);

  const persistSession = useCallback(
    (
      nextPayload: WalletSyncPayload | null,
      method: AccountingMethod,
      doneMints: string[],
      doneReceipts: HarvestExecutionReceipt[]
    ) => {
      try {
        if (!nextPayload) {
          window.sessionStorage.removeItem(STORAGE_KEY);
          return;
        }
        window.sessionStorage.setItem(
          STORAGE_KEY,
          JSON.stringify({
            payload: nextPayload,
            selectedMethod: method,
            harvestedMints: doneMints,
            receipts: doneReceipts,
          })
        );
      } catch {
        // Ignore storage quota errors
      }
    },
    []
  );

  const applyPayload = useCallback(
    (data: WalletSyncPayload) => {
      setPayload(data);
      setCurrency(data.currency);
      setTaxRate(data.taxRate);
      setSelectedMethod(data.taxResult.optimalMethod);
      setSelectedHarvestMints(data.harvestPositions.map((p) => p.mint));
      setHarvestedMints([]);
      setReceipts([]);
      persistSession(data, data.taxResult.optimalMethod, [], []);
    },
    [persistSession]
  );

  const syncDemoWallet = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/coingecko/sync-wallet', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          demo: true,
          currency,
          taxRate,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json?.error || 'Failed to load interactive demo wallet');
      }
      const data = json as WalletSyncPayload;
      applyPayload(data);
      return data;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load demo wallet');
      return null;
    } finally {
      setIsLoading(false);
    }
  }, [applyPayload, currency, taxRate]);

  const syncWallet = useCallback(
    async (params: {
      solanaAddress: string;
      evmAddress?: string | null;
      evmNetwork?: 'base' | 'eth';
      currency?: SupportedCurrency;
      taxRate?: number;
    }) => {
      setIsLoading(true);
      setError(null);
      try {
        const res = await fetch('/api/coingecko/sync-wallet', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            solanaAddress: params.solanaAddress,
            evmAddress: params.evmAddress ?? null,
            evmNetwork: params.evmNetwork ?? 'base',
            currency: params.currency ?? currency,
            taxRate: params.taxRate ?? taxRate,
            demo: false,
          }),
        });
        const json = await res.json();
        if (!res.ok) {
          throw new Error(json?.error || 'Failed to sync wallet');
        }
        const data = json as WalletSyncPayload;
        applyPayload(data);
        return data;
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Wallet sync failed');
        return null;
      } finally {
        setIsLoading(false);
      }
    },
    [applyPayload, currency, taxRate]
  );

  const clearError = useCallback(() => {
    setError(null);
  }, []);

  const recalculateLocally = useCallback(
    (nextCurrency: SupportedCurrency, nextTaxRate: number) => {
      if (!payload) {
        setCurrency(nextCurrency);
        setTaxRate(nextTaxRate);
        return;
      }

      const currentPricesUsd: Record<string, number> = {};
      for (const h of payload.holdings) {
        if (h.priceUsd !== null) {
          currentPricesUsd[`${h.chain}:${h.mint}`] = h.priceUsd;
          currentPricesUsd[h.mint] = h.priceUsd;
        }
      }

      const nextTaxResult = compareTaxMethods(payload.transactions, {
        currency: nextCurrency,
        fxRates: payload.fxRates,
        taxRate: nextTaxRate,
        currentPricesUsd,
      });

      const newFx = payload.fxRates[nextCurrency] ?? 1;
      const updatedPositions: HarvestPosition[] = payload.harvestPositions.map((p) => ({
        ...p,
        unrealizedPnlFiat: Math.round(p.unrealizedPnlUsd * newFx * 100) / 100,
        estimatedTaxSavingsFiat:
          Math.round(Math.max(0, -p.unrealizedPnlUsd) * nextTaxRate * newFx * 100) / 100,
      }));
      const updatedSkipped: HarvestPosition[] = payload.skippedPositions.map((p) => ({
        ...p,
        unrealizedPnlFiat: Math.round(p.unrealizedPnlUsd * newFx * 100) / 100,
        estimatedTaxSavingsFiat:
          Math.round(Math.max(0, -p.unrealizedPnlUsd) * nextTaxRate * newFx * 100) / 100,
      }));

      const updatedPayload: WalletSyncPayload = {
        ...payload,
        currency: nextCurrency,
        taxRate: nextTaxRate,
        taxResult: nextTaxResult,
        harvestPositions: updatedPositions,
        skippedPositions: updatedSkipped,
      };
      setPayload(updatedPayload);
      setCurrency(nextCurrency);
      setTaxRate(nextTaxRate);
      persistSession(updatedPayload, selectedMethod, harvestedMints, receipts);
    },
    [harvestedMints, payload, persistSession, receipts, selectedMethod]
  );

  const updateCurrency = useCallback(
    (nextCurrency: SupportedCurrency) => {
      recalculateLocally(nextCurrency, taxRate);
    },
    [recalculateLocally, taxRate]
  );

  const updateTaxRate = useCallback(
    (nextRate: number) => {
      recalculateLocally(currency, nextRate);
    },
    [currency, recalculateLocally]
  );

  const toggleHarvestMint = useCallback((mint: string) => {
    setSelectedHarvestMints((prev) =>
      prev.includes(mint) ? prev.filter((m) => m !== mint) : [...prev, mint]
    );
  }, []);

  const selectAllHarvestMints = useCallback(() => {
    if (!payload) return;
    const done = new Set(harvestedMints);
    setSelectedHarvestMints(
      payload.harvestPositions.filter((p) => !done.has(p.mint)).map((p) => p.mint)
    );
  }, [harvestedMints, payload]);

  const clearHarvestMints = useCallback(() => {
    setSelectedHarvestMints([]);
  }, []);

  const recordCompletedHarvest = useCallback(
    (items: HarvestExecutionReceipt[]) => {
      if (!payload || items.length === 0) return;

      const newlyHarvestedMints = items.map((i) => i.mint);
      const nextDoneMints = Array.from(new Set([...harvestedMints, ...newlyHarvestedMints]));
      const nextReceipts = [...items, ...receipts];

      // Append realized SELL disposal transactions + BUY of target asset so Overview,
      // Synced Holdings, MethodComparisonCard, and Tax Reports stay 100% synchronized.
      const extraTxs = items
        .map((item, idx) => {
          const pos = payload.harvestPositions.find((p) => p.mint === item.mint);
          if (!pos) return null;
          const nowIso = item.executedAtUtc;
          return {
            id: `harvest_sell_${item.mint}_${Date.now()}_${idx}`,
            txHash: item.signature || `harvest_sim_${item.mint.slice(0, 8)}`,
            legIndex: 0,
            chain: 'solana' as const,
            type: 'SELL' as const,
            mint: pos.mint,
            symbol: pos.symbol,
            name: pos.name,
            decimals: pos.decimals,
            quantity: pos.balance,
            timestampUtc: nowIso,
            epochSec: Math.floor(Date.parse(nowIso) / 1000),
            poolAddress: pos.topPoolAddress,
            unitPriceUsd: pos.currentPriceUsd,
            totalUsd: pos.currentValueUsd,
            cgSourceEndpoint: pos.cgSourceEndpoint,
            cgCandleTimestamp: nowIso,
          };
        })
        .filter((tx): tx is NonNullable<typeof tx> => tx !== null);

      const updatedTransactions = [...payload.transactions, ...extraTxs];

      // Update holdings: remove/reduce sold Solana loss positions and credit received target asset
      const soldByMint = new Map<string, number>();
      for (const item of items) {
        const pos = payload.harvestPositions.find((p) => p.mint === item.mint);
        if (pos) soldByMint.set(item.mint, (soldByMint.get(item.mint) ?? 0) + pos.balance);
      }

      const updatedHoldings: WalletHoldingView[] = [];
      for (const h of payload.holdings) {
        const soldQty = h.chain === 'solana' ? soldByMint.get(h.mint) ?? 0 : 0;
        if (soldQty > 0) {
          const remaining = Math.max(0, h.balance - soldQty);
          if (remaining > 0.0001) {
            updatedHoldings.push({
              ...h,
              balance: remaining,
              valueUsd: h.priceUsd !== null ? remaining * h.priceUsd : h.valueUsd,
              unrealizedPnlUsd:
                h.avgCostUsd !== null && h.priceUsd !== null
                  ? (h.priceUsd - h.avgCostUsd) * remaining
                  : h.unrealizedPnlUsd,
            });
          }
          continue;
        }
        updatedHoldings.push(h);
      }

      const totalProceedsUsd = items.reduce((sum, r) => sum + r.estimatedOutUsd, 0);
      const targetSym = items[0]?.targetSymbol || 'USDC';
      const targetMeta =
        HARVEST_TARGET_ASSETS.find((a) => a.symbol === targetSym) ?? HARVEST_TARGET_ASSETS[0];
      const solHolding = payload.holdings.find((h) => h.symbol === 'SOL');
      const solPriceUsd = solHolding?.priceUsd ?? 168;
      const targetPriceUsd =
        targetMeta.mint === SOLANA_USDC_MINT || targetMeta.symbol === 'USDT'
          ? 1
          : solPriceUsd * 1.05;
      const receivedQty = totalProceedsUsd / targetPriceUsd;

      const existingTargetIdx = updatedHoldings.findIndex(
        (h) => h.chain === 'solana' && h.mint === targetMeta.mint
      );
      if (existingTargetIdx >= 0) {
        const prev = updatedHoldings[existingTargetIdx];
        const nextBal = prev.balance + receivedQty;
        updatedHoldings[existingTargetIdx] = {
          ...prev,
          balance: nextBal,
          priceUsd: targetPriceUsd,
          valueUsd: nextBal * targetPriceUsd,
        };
      } else if (receivedQty > 0) {
        updatedHoldings.push({
          chain: 'solana',
          mint: targetMeta.mint,
          symbol: targetMeta.symbol,
          name: targetMeta.name.split(' (')[0],
          decimals: targetMeta.decimals,
          logoUrl:
            targetMeta.symbol === 'USDC'
              ? 'https://assets.coingecko.com/coins/images/6319/standard/usdc.png'
              : null,
          balance: receivedQty,
          priceUsd: targetPriceUsd,
          valueUsd: totalProceedsUsd,
          priceChange24hPct: 0,
          avgCostUsd: targetPriceUsd,
          unrealizedPnlUsd: 0,
          realizedPnlUsd: 0,
          topPoolReserveUsd: 480_000_000,
          gtScore: 99,
        });
      }

      const currentPricesUsd: Record<string, number> = {};
      for (const h of updatedHoldings) {
        if (h.priceUsd !== null) {
          currentPricesUsd[`${h.chain}:${h.mint}`] = h.priceUsd;
          currentPricesUsd[h.mint] = h.priceUsd;
        }
      }

      const nextTaxResult = compareTaxMethods(updatedTransactions, {
        currency,
        fxRates: payload.fxRates,
        taxRate,
        currentPricesUsd,
      });

      const updatedPayload: WalletSyncPayload = {
        ...payload,
        holdings: updatedHoldings,
        transactions: updatedTransactions,
        taxResult: nextTaxResult,
      };
      setPayload(updatedPayload);
      setHarvestedMints(nextDoneMints);
      setReceipts(nextReceipts);
      setSelectedHarvestMints((prev) =>
        prev.filter((m) => !newlyHarvestedMints.includes(m))
      );
      persistSession(updatedPayload, selectedMethod, nextDoneMints, nextReceipts);
    },
    [currency, harvestedMints, payload, persistSession, receipts, selectedMethod, taxRate]
  );

  const handleSetMethod = useCallback(
    (m: AccountingMethod) => {
      setSelectedMethod(m);
      persistSession(payload, m, harvestedMints, receipts);
    },
    [harvestedMints, payload, persistSession, receipts]
  );

  const resetSession = useCallback(() => {
    setPayload(null);
    setHarvestedMints([]);
    setReceipts([]);
    setSelectedHarvestMints([]);
    setError(null);
    persistSession(null, 'HIFO', [], []);
  }, [persistSession]);

  const value = useMemo<HarvestContextValue>(
    () => ({
      payload,
      selectedMethod,
      setSelectedMethod: handleSetMethod,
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
      isLoading,
      error,
      clearError,
      inspectorOpen,
      setInspectorOpen,
      syncDemoWallet,
      syncWallet,
      updateCurrency,
      updateTaxRate,
      recordCompletedHarvest,
      resetSession,
    }),
    [
      clearError,
      clearHarvestMints,
      currency,
      error,
      handleSetMethod,
      harvestedMints,
      inspectorOpen,
      isLoading,
      payload,
      receipts,
      recordCompletedHarvest,
      resetSession,
      selectAllHarvestMints,
      selectedHarvestMints,
      selectedMethod,
      syncDemoWallet,
      syncWallet,
      targetOutputMint,
      taxRate,
      toggleHarvestMint,
      updateCurrency,
      updateTaxRate,
    ]
  );

  return <HarvestContext.Provider value={value}>{children}</HarvestContext.Provider>;
}

export function useHarvest() {
  const ctx = useContext(HarvestContext);
  if (!ctx) {
    throw new Error('useHarvest must be used inside HarvestProvider');
  }
  return ctx;
}
