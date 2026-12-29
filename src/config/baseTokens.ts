import type { Address } from 'viem';

export const BASE_TOKENS = {
  chainId: 8453,
  quoteTokens: [
    {
      symbol: 'WETH',
      address: '0x4200000000000000000000000000000000000006' as Address,
      decimals: 18,
    },
    {
      symbol: 'USDC',
      address: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913' as Address,
      decimals: 6,
    },
    {
      symbol: 'USDbC',
      address: '0xd9aAEc86B65D86f6A7B5B1b0c42FFA531710b6CA' as Address,
      decimals: 6,
    },
  ],
  routers: {
    uniswapV2: '0x4752ba5DBc23f44D87826276BF6Fd6b1C372aD24' as Address,
    uniswapV3: '0x2626664c2603336E57B271c5C0b26F421741e481' as Address,
    uniswapUniversal: '0x3fC91A3afd70395Cd496C647d5a6CC9D4B2b7FAD' as Address,
    aerodrome: '0xcF77a3Ba9A5CA399B7c97c74d54e5b1Beb874E43' as Address,
    baseswap: '0x327Df1E6de05895d2ab08513aaDD9313Fe505d86' as Address,
  },
  factories: {
    uniswapV3: '0x33128a8fC17869897dcE68Ed026d694621f6FDfD' as Address,
    aerodrome: '0x420DD381b31aEf6683db6B902084cB0FFECe40Da' as Address,
  },
  quoterV2: '0x3d4e44Eb1374240CE5F1B871ab261CD16335B76a' as Address,
} as const;
