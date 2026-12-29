import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseEther } from 'viem';
import { afterEach, describe, expect, it } from 'vitest';
import { Store } from '../src/db/store.js';
import { RiskManager } from '../src/risk/manager.js';
import type { EnvConfig } from '../src/config/env.js';
import type { DecodedSwap, LeaderConfig } from '../src/types/index.js';
import { WETH } from '../src/config/constants.js';

const stores: Store[] = [];

afterEach(() => {
  while (stores.length > 0) {
    stores.pop()?.close();
  }
});

function makeStore(): Store {
  const dir = mkdtempSync(join(tmpdir(), 'copybot-'));
  const store = new Store(join(dir, 'bot.sqlite'));
  stores.push(store);
  return store;
}

const env = {
  maxTxAgeSeconds: 45,
  maxGasGwei: 2,
  copySells: true,
  tokenBlacklist: [],
  tokenWhitelist: [],
  maxOpenPositions: 12,
  maxDailyLossEth: 0.15,
  minLeaderTradeEth: 0.005,
  circuitBreakerFailures: 2,
} as unknown as EnvConfig;

const leader: LeaderConfig = {
  address: '0x0000000000000000000000000000000000000001',
  label: 'leader',
  enabled: true,
  copyBuys: true,
  copySells: true,
};

const swap: DecodedSwap = {
  txHash: '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
  blockNumber: 1n,
  leader: leader.address,
  side: 'buy',
  tokenIn: WETH,
  tokenOut: '0x00000000000000000000000000000000000000aa',
  amountIn: parseEther('0.2'),
  amountOut: 1000n,
  tokenInDecimals: 18,
  tokenOutDecimals: 18,
  tokenInSymbol: 'WETH',
  tokenOutSymbol: 'MEME',
  nativeIn: true,
  nativeOut: false,
  timestamp: Math.floor(Date.now() / 1000),
};

describe('RiskManager', () => {
  it('allows a fresh buy within limits', () => {
    const risk = new RiskManager(env, makeStore());
    const decision = risk.evaluate({
      leader,
      swap,
      nowSeconds: Math.floor(Date.now() / 1000),
      gasPriceWei: 100_000_000n,
    });
    expect(decision.allowed).toBe(true);
  });

  it('opens the circuit after consecutive failures', () => {
    const risk = new RiskManager(env, makeStore());
    risk.recordFailure();
    risk.recordFailure();
    expect(risk.isCircuitOpen).toBe(true);
    const decision = risk.evaluate({
      leader,
      swap,
      nowSeconds: Math.floor(Date.now() / 1000),
      gasPriceWei: 100_000_000n,
    });
    expect(decision.allowed).toBe(false);
  });
});
