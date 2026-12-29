import { formatEther, parseEther } from 'viem';

export function ethToWei(amount: number | string): bigint {
  return parseEther(typeof amount === 'number' ? amount.toString() : amount);
}

export function weiToEthNumber(amount: bigint): number {
  return Number(formatEther(amount));
}

export function applyBps(amount: bigint, bps: number): bigint {
  return (amount * BigInt(bps)) / 10_000n;
}

export function minOutAfterSlippage(quotedOut: bigint, slippageBps: number): bigint {
  if (quotedOut <= 0n) return 0n;
  const kept = 10_000n - BigInt(slippageBps);
  return (quotedOut * kept) / 10_000n;
}

export function clampBigint(value: bigint, min: bigint, max: bigint): bigint {
  if (value < min) return min;
  if (value > max) return max;
  return value;
}

export function percentOf(amount: bigint, percent: number): bigint {
  const scaled = BigInt(Math.round(percent * 100));
  return (amount * scaled) / 10_000n;
}

export function shorten(hash: string, size = 6): string {
  if (hash.length <= size * 2 + 2) return hash;
  return `${hash.slice(0, size + 2)}…${hash.slice(-size)}`;
}
