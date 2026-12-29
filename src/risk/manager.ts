import { parseEther, type Address } from 'viem';
import type { EnvConfig } from '../config/env.js';
import { isQuoteToken } from '../chain/tokens.js';
import type { Store } from '../db/store.js';
import type { DecodedSwap, LeaderConfig, RiskDecision } from '../types/index.js';
import { ethToWei } from '../utils/amounts.js';

export class RiskManager {
  private consecutiveFailures = 0;
  private circuitOpen = false;

  constructor(
    private readonly env: EnvConfig,
    private readonly store: Store,
  ) {}

  get isCircuitOpen(): boolean {
    return this.circuitOpen;
  }

  get failures(): number {
    return this.consecutiveFailures;
  }

  recordSuccess(): void {
    this.consecutiveFailures = 0;
  }

  recordFailure(): void {
    this.consecutiveFailures += 1;
    if (this.consecutiveFailures >= this.env.circuitBreakerFailures) {
      this.circuitOpen = true;
    }
  }

  resetCircuit(): void {
    this.circuitOpen = false;
    this.consecutiveFailures = 0;
  }

  evaluate(params: {
    leader: LeaderConfig;
    swap: DecodedSwap;
    nowSeconds: number;
    gasPriceWei: bigint;
  }): RiskDecision {
    const { leader, swap, nowSeconds, gasPriceWei } = params;

    if (this.circuitOpen) {
      return deny('circuit breaker is open after consecutive execution failures');
    }

    if (nowSeconds - swap.timestamp > this.env.maxTxAgeSeconds) {
      return deny(`leader transaction is older than ${this.env.maxTxAgeSeconds}s`);
    }

    const maxGas = BigInt(Math.round(this.env.maxGasGwei * 1e9));
    if (gasPriceWei > maxGas) {
      return deny(`gas price ${gasPriceWei} exceeds MAX_GAS_GWEI`);
    }

    if (swap.side === 'buy' && !leader.copyBuys) {
      return deny('leader is configured to skip buys');
    }
    if (swap.side === 'sell' && (!leader.copySells || !this.env.copySells)) {
      return deny('sell copying is disabled');
    }

    const token = swap.side === 'buy' ? swap.tokenOut : swap.tokenIn;
    const tokenKey = token.toLowerCase();

    if (isQuoteToken(token)) {
      return deny('refusing to treat a quote asset as the traded token');
    }
    if (this.env.tokenBlacklist.includes(tokenKey)) {
      return deny('token is blacklisted');
    }
    if (this.env.tokenWhitelist.length > 0 && !this.env.tokenWhitelist.includes(tokenKey)) {
      return deny('token is not on the whitelist');
    }

    if (swap.side === 'buy' && this.store.countOpenPositions() >= this.env.maxOpenPositions) {
      const existing = this.store.getPosition(leader.address, token);
      if (!existing) return deny('max open positions reached');
    }

    const startOfDay = startOfUtcDayMs();
    const pnl = this.store.realizedPnlSince(startOfDay);
    const maxLoss = parseEther(this.env.maxDailyLossEth.toString());
    if (pnl < 0n && -pnl >= maxLoss) {
      return deny('max daily loss reached');
    }

    if (swap.side === 'buy') {
      const notional = swap.tokenInSymbol === 'WETH' ? swap.amountIn : 0n;
      if (notional > 0n && notional < ethToWei(this.env.minLeaderTradeEth)) {
        return deny('leader trade is below MIN_LEADER_TRADE_ETH');
      }
    }

    return { allowed: true, reason: 'ok' };
  }
}

function deny(reason: string): RiskDecision {
  return { allowed: false, reason };
}

function startOfUtcDayMs(): number {
  const now = new Date();
  return Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
}

export function tradedToken(swap: DecodedSwap): Address {
  return swap.side === 'buy' ? swap.tokenOut : swap.tokenIn;
}
