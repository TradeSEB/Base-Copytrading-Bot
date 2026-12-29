import { getAddress, type Address, type PublicClient } from 'viem';
import { erc20Abi } from './abis.js';
import { QUOTE_TOKENS, WETH } from '../config/constants.js';

export interface TokenMeta {
  address: Address;
  symbol: string;
  decimals: number;
}

const cache = new Map<string, TokenMeta>();

for (const token of QUOTE_TOKENS) {
  cache.set(token.address.toLowerCase(), token);
}

export function isQuoteToken(address: Address): boolean {
  const key = address.toLowerCase();
  return QUOTE_TOKENS.some((token) => token.address.toLowerCase() === key);
}

export function quoteTokenMeta(address: Address): TokenMeta | undefined {
  return QUOTE_TOKENS.find((token) => token.address.toLowerCase() === address.toLowerCase());
}

export async function getTokenMeta(client: PublicClient, address: Address): Promise<TokenMeta> {
  const checksum = getAddress(address);
  const key = checksum.toLowerCase();
  const cached = cache.get(key);
  if (cached) return cached;

  const [symbol, decimals] = await Promise.all([
    client.readContract({ address: checksum, abi: erc20Abi, functionName: 'symbol' }),
    client.readContract({ address: checksum, abi: erc20Abi, functionName: 'decimals' }),
  ]);

  const meta: TokenMeta = {
    address: checksum,
    symbol: String(symbol),
    decimals: Number(decimals),
  };
  cache.set(key, meta);
  return meta;
}

export async function getTokenBalance(
  client: PublicClient,
  token: Address,
  owner: Address,
): Promise<bigint> {
  return client.readContract({
    address: token,
    abi: erc20Abi,
    functionName: 'balanceOf',
    args: [owner],
  });
}

export function normalizeNative(token: Address): Address {
  return token;
}

export { WETH };
