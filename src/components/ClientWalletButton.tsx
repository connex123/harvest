'use client';

import React, { useEffect, useState } from 'react';
import { WalletMultiButton } from '@solana/wallet-adapter-react-ui';

export function ClientWalletButton({
  children,
  className = '',
}: {
  children?: React.ReactNode;
  className?: string;
}) {
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  if (!mounted) {
    return (
      <button
        type="button"
        disabled
        className={`inline-flex h-[38px] items-center justify-center rounded-[10px] bg-[#0F172A] px-4 text-sm font-semibold text-white opacity-90 ${className}`}
      >
        {children ?? 'Connect Wallet'}
      </button>
    );
  }

  return <WalletMultiButton className={className}>{children}</WalletMultiButton>;
}
