import { parseEther } from 'viem';
import type { EnvConfig } from '../config/env.js';
import type { CopyMode, DecodedSwap, LeaderConfig } from '../types/index.js';
import { clampBigint, ethToWei, percentOf } from '../utils/amounts.js';
import { quoteNotionalWei } from '../decoder/swapDecoder.js';

export interface SizeInput {
  env: EnvConfig;
  leader: LeaderConfig;
  swap: DecodedSwap;
  walletEthBalance: bigint;
  positionAmount: bigint;
  leaderTokenBalanceAfter: bigint;
}

export interface SizeResult {
  amountIn: bigint;
  reason: string;
}

export function sizeCopyTrade(input: SizeInput): SizeResult | null {
  const { env, leader, swap } = input;

  if (swap.side === 'buy') {
    const leaderNotional = quoteNotionalWei(swap);
    if (leaderNotional > 0n && leaderNotional < ethToWei(env.minLeaderTradeEth)) {
      return null;
    }

    let amount = buyAmount(env.copyMode, env, leaderNotional, input.walletEthBalance);
    const maxCopy = leader.maxCopyEth ? parseEther(leader.maxCopyEth) : ethToWei(env.maxCopyEth);
    amount = clampBigint(amount, ethToWei(env.minCopyEth), maxCopy);

    if (amount > input.walletEthBalance) {
      amount = input.walletEthBalance;
    }
    if (amount < ethToWei(env.minCopyEth)) return null;

    return {
      amountIn: amount,
      reason: `buy sized via ${env.copyMode}`,
    };
  }

  if (input.positionAmount <= 0n) return null;

  let sellAmount = input.positionAmount;
  if (env.followLeaderExitPercent && swap.amountIn > 0n) {
    const leaderBefore = input.leaderTokenBalanceAfter + swap.amountIn;
    if (leaderBefore > 0n) {
      sellAmount = (input.positionAmount * swap.amountIn) / leaderBefore;
    }
  }

  if (sellAmount <= 0n) return null;
  if (sellAmount > input.positionAmount) sellAmount = input.positionAmount;

  return {
    amountIn: sellAmount,
    reason: env.followLeaderExitPercent ? 'sell mirrored to leader exit percent' : 'sell full copied position',
  };
}

function buyAmount(
  mode: CopyMode,
  env: EnvConfig,
  leaderNotional: bigint,
  walletEthBalance: bigint,
): bigint {
  switch (mode) {
    case 'fixed':
      return ethToWei(env.copyFixedEth);
    case 'percent_portfolio':
      return percentOf(walletEthBalance, env.copyPercent);
    case 'percent_leader':
    default:
      if (leaderNotional > 0n) return percentOf(leaderNotional, env.copyPercent);
      return ethToWei(env.copyFixedEth);
  }
}
