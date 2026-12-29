import type { Address, Hash, Hex } from 'viem';

export type CopyMode = 'fixed' | 'percent_leader' | 'percent_portfolio';

export type TradeSide = 'buy' | 'sell';

export interface LeaderConfig {
  address: Address;
  label: string;
  enabled: boolean;
  copyBuys: boolean;
  copySells: boolean;
  maxCopyEth?: string;
  notes?: string;
}

export interface QuoteToken {
  symbol: string;
  address: Address;
  decimals: number;
}

export interface DecodedSwap {
  txHash: Hash;
  blockNumber: bigint;
  leader: Address;
  side: TradeSide;
  tokenIn: Address;
  tokenOut: Address;
  amountIn: bigint;
  amountOut: bigint;
  tokenInDecimals: number;
  tokenOutDecimals: number;
  tokenInSymbol: string;
  tokenOutSymbol: string;
  router?: Address;
  nativeIn: boolean;
  nativeOut: boolean;
  timestamp: number;
}

export interface CopyIntent {
  leader: LeaderConfig;
  swap: DecodedSwap;
  side: TradeSide;
  token: Address;
  quoteToken: Address;
  amountIn: bigint;
  minAmountOut: bigint;
  slippageBps: number;
  reason: string;
}

export interface Position {
  id: number;
  leader: Address;
  token: Address;
  tokenSymbol: string;
  amount: bigint;
  costWei: bigint;
  openedAt: number;
  updatedAt: number;
}

export interface TradeRecord {
  id: number;
  leaderTx: Hash;
  copyTx: Hash | null;
  leader: Address;
  side: TradeSide;
  token: Address;
  amountIn: string;
  amountOut: string;
  status: 'simulated' | 'submitted' | 'confirmed' | 'failed' | 'skipped';
  reason: string;
  createdAt: number;
}

export interface RiskDecision {
  allowed: boolean;
  reason: string;
}

export interface BotStats {
  startedAt: number;
  leadersWatched: number;
  swapsSeen: number;
  copiesAttempted: number;
  copiesSucceeded: number;
  copiesSkipped: number;
  consecutiveFailures: number;
  circuitOpen: boolean;
  dryRun: boolean;
  lastBlock: bigint;
}

export type HexData = Hex;
