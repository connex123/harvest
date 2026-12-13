'use client';

import React, { useState } from 'react';

function isUsableLogoUrl(url?: string | null): url is string {
  if (!url) return false;
  const trimmed = url.trim();
  if (!trimmed.startsWith('http')) return false;
  if (/missing(\.|_)/i.test(trimmed) || /placeholder/i.test(trimmed)) return false;
  return true;
}

export function TokenAvatar({
  symbol,
  logoUrl,
  size = 'md',
}: {
  symbol: string;
  logoUrl?: string | null;
  size?: 'sm' | 'md';
}) {
  const [imgFailed, setImgFailed] = useState(false);
  const dim = size === 'sm' ? 'h-6 w-6 text-[10px]' : 'h-9 w-9 text-xs';

  if (isUsableLogoUrl(logoUrl) && !imgFailed) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={logoUrl}
        alt={symbol}
        onLoad={(e) => {
          if (e.currentTarget.naturalWidth <= 2) setImgFailed(true);
        }}
        onError={() => setImgFailed(true)}
        className={`${dim} shrink-0 rounded-full border border-slate-200 bg-slate-100 object-cover`}
      />
    );
  }

  return (
    <div
      className={`${dim} flex shrink-0 items-center justify-center rounded-full border border-slate-200 bg-slate-100 font-bold text-slate-700`}
    >
      {symbol.slice(0, 3)}
    </div>
  );
}
