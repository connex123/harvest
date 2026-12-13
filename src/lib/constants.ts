export const SOLANA_NATIVE_MINT = '11111111111111111111111111111111';
export const SOLANA_WRAPPED_MINT = 'So11111111111111111111111111111111111111112';
export const SOLANA_USDC_MINT = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';

export const DEMO_SOLANA_ADDRESS = 'DemoHarvest7xKz9qP2mR8vN4wL6bT3cY5jF8sW2aE9pQ';
export const DEMO_BASE_ADDRESS = '0x71C8a4E2B50f91D4e6739F20b238cC114aD90E42';

export const DEMO_MINTS = {
  SOL: SOLANA_WRAPPED_MINT,
  USDC: SOLANA_USDC_MINT,
  JUP: 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN',
  WIF: 'EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm',
  PYTH: 'HZ1JovNiVvGrGNiiYvEozEVgZ58xaU3RKwX8eACQBCt3',
  BONK: 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263',
  JTO: 'jtojtomepa8beP8AuQc6eXt5FriJwfFMwQx2v2f9mCL',
  NVDAX: 'Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh',
  RUG_LOW_LIQ: '4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R',
  RUG_LOW_GT: 'DeadRug999999999999999999999999999999999999',
  BASE_ETH: '0x4200000000000000000000000000000000000006',
};

export interface HarvestTargetAsset {
  symbol: string;
  name: string;
  mint: string;
  decimals: number;
}

export const HARVEST_TARGET_ASSETS: HarvestTargetAsset[] = [
  {
    symbol: 'USDC',
    name: 'Recommended',
    mint: SOLANA_USDC_MINT,
    decimals: 6,
  },
  {
    symbol: 'USDT',
    name: 'Tether USD',
    mint: 'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB',
    decimals: 6,
  },
  {
    symbol: 'jitoSOL',
    name: 'Staked SOL',
    mint: 'J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn',
    decimals: 9,
  },
  {
    symbol: 'mSOL',
    name: 'Marinade SOL',
    mint: 'mSoLzYCxHdYgdzU16g5QSh3i5K3z3KZK7ytfqcJm7So',
    decimals: 9,
  },
];
