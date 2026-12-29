import { parseEther } from 'viem';
import { describe, expect, it } from 'vitest';
import { sizeCopyTrade } from '../src/copy/sizer.js';
import type { EnvConfig } from '../src/config/env.js';
import type { DecodedSwap, LeaderConfig } from '../src/types/index.js';
import { WETH } from '../src/config/constants.js';

const env = {
  copyMode: 'percent_leader',
  copyPercent: 10,
  copyFixedEth: 0.01,
  minCopyEth: 0.001,
  maxCopyEth: 0.25,
  minLeaderTradeEth: 0.005,
  followLeaderExitPercent: true,
} as EnvConfig;

const leader: LeaderConfig = {
  address: '0x0000000000000000000000000000000000000001',
  label: 'leader',
  enabled: true,
  copyBuys: true,
  copySells: true,
};

function buySwap(amountInEth: string): DecodedSwap {
  return {
    txHash: '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
    blockNumber: 1n,
    leader: leader.address,
    side: 'buy',
    tokenIn: WETH,
    tokenOut: '0x00000000000000000000000000000000000000aa',
    amountIn: parseEther(amountInEth),
    amountOut: 1000n,
    tokenInDecimals: 18,
    tokenOutDecimals: 18,
    tokenInSymbol: 'WETH',
    tokenOutSymbol: 'MEME',
    nativeIn: true,
    nativeOut: false,
    timestamp: 1,
  };
}

describe('sizeCopyTrade', () => {
  it('sizes a buy as a percent of the leader notional', () => {
    const sized = sizeCopyTrade({
      env,
      leader,
      swap: buySwap('1'),
      walletEthBalance: parseEther('2'),
      positionAmount: 0n,
      leaderTokenBalanceAfter: 0n,
    });
    expect(sized?.amountIn).toBe(parseEther('0.1'));
  });

  it('sells the same percent the leader exited', () => {
    const swap: DecodedSwap = {
      ...buySwap('1'),
      side: 'sell',
      tokenIn: '0x00000000000000000000000000000000000000aa',
      tokenOut: WETH,
      tokenInSymbol: 'MEME',
      tokenOutSymbol: 'WETH',
      amountIn: 50n,
      amountOut: parseEther('0.4'),
      nativeIn: false,
      nativeOut: true,
    };

    const sized = sizeCopyTrade({
      env,
      leader,
      swap,
      walletEthBalance: parseEther('2'),
      positionAmount: 200n,
      leaderTokenBalanceAfter: 50n,
    });
    expect(sized?.amountIn).toBe(100n);
  });
});
