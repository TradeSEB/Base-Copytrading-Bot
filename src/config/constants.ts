import type { Address } from 'viem';
import { BASE_TOKENS } from './baseTokens.js';

export const BASE_CHAIN_ID = 8453;
export const NATIVE_ETH = '0xEeeeeEeeeEeEeeEeEeEeeEEEeeeeEeeeeeeeEEeE' as Address;
export const WETH = BASE_TOKENS.quoteTokens[0].address;
export const USDC = BASE_TOKENS.quoteTokens[1].address;

export const QUOTE_TOKENS = BASE_TOKENS.quoteTokens.map((token) => ({
  symbol: token.symbol,
  address: token.address,
  decimals: token.decimals,
}));

export const ROUTERS = BASE_TOKENS.routers;
export const FACTORIES = BASE_TOKENS.factories;
export const QUOTER_V2 = BASE_TOKENS.quoterV2;

export const UNISWAP_V3_FEES = [100, 500, 3000, 10000] as const;

export const KNOWN_ROUTERS = new Set(
  Object.values(ROUTERS).map((address) => address.toLowerCase()),
);
