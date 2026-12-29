import { config as loadDotenv } from 'dotenv';
import { z } from 'zod';
import type { Address, Hex } from 'viem';
import type { CopyMode } from '../types/index.js';

loadDotenv();

const addressList = z
  .string()
  .optional()
  .transform((value) =>
    (value ?? '')
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean)
      .map((item) => item.toLowerCase()),
  );

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),
  BASE_RPC_URL: z.string().url(),
  BASE_WS_URL: z.string().optional().default(''),
  PRIVATE_KEY: z
    .string()
    .optional()
    .default('')
    .refine((value) => value === '' || /^0x[0-9a-fA-F]{64}$/.test(value), {
      message: 'PRIVATE_KEY must be a 0x-prefixed 32-byte hex string',
    }),
  DRY_RUN: z
    .string()
    .optional()
    .default('true')
    .transform((value) => value !== 'false' && value !== '0'),
  DATABASE_PATH: z.string().default('./data/bot.sqlite'),
  LEADERS_CONFIG_PATH: z.string().default('./config/leaders.json'),
  COPY_MODE: z.enum(['fixed', 'percent_leader', 'percent_portfolio']).default('percent_leader'),
  COPY_PERCENT: z.coerce.number().positive().max(100).default(10),
  COPY_FIXED_ETH: z.coerce.number().positive().default(0.01),
  MIN_COPY_ETH: z.coerce.number().positive().default(0.001),
  MAX_COPY_ETH: z.coerce.number().positive().default(0.25),
  MAX_SLIPPAGE_BPS: z.coerce.number().int().positive().max(5_000).default(150),
  COPY_SELLS: z
    .string()
    .optional()
    .default('true')
    .transform((value) => value !== 'false' && value !== '0'),
  FOLLOW_LEADER_EXIT_PERCENT: z
    .string()
    .optional()
    .default('true')
    .transform((value) => value !== 'false' && value !== '0'),
  CONFIRMATIONS: z.coerce.number().int().min(0).max(12).default(1),
  POLL_INTERVAL_MS: z.coerce.number().int().min(500).default(2000),
  MAX_TX_AGE_SECONDS: z.coerce.number().int().positive().default(45),
  MAX_OPEN_POSITIONS: z.coerce.number().int().positive().default(12),
  MAX_DAILY_LOSS_ETH: z.coerce.number().positive().default(0.15),
  MAX_GAS_GWEI: z.coerce.number().positive().default(2),
  MIN_LEADER_TRADE_ETH: z.coerce.number().positive().default(0.005),
  TOKEN_BLACKLIST: addressList,
  TOKEN_WHITELIST: addressList,
  REQUIRE_SELL_SIMULATION: z
    .string()
    .optional()
    .default('true')
    .transform((value) => value !== 'false' && value !== '0'),
  CIRCUIT_BREAKER_FAILURES: z.coerce.number().int().positive().default(5),
  TELEGRAM_BOT_TOKEN: z.string().optional().default(''),
  TELEGRAM_CHAT_ID: z.string().optional().default(''),
  HEALTH_PORT: z.coerce.number().int().min(0).max(65535).default(8787),
});

export type EnvConfig = {
  nodeEnv: 'development' | 'test' | 'production';
  logLevel: 'fatal' | 'error' | 'warn' | 'info' | 'debug' | 'trace';
  rpcUrl: string;
  wsUrl: string;
  privateKey: Hex | '';
  dryRun: boolean;
  databasePath: string;
  leadersConfigPath: string;
  copyMode: CopyMode;
  copyPercent: number;
  copyFixedEth: number;
  minCopyEth: number;
  maxCopyEth: number;
  maxSlippageBps: number;
  copySells: boolean;
  followLeaderExitPercent: boolean;
  confirmations: number;
  pollIntervalMs: number;
  maxTxAgeSeconds: number;
  maxOpenPositions: number;
  maxDailyLossEth: number;
  maxGasGwei: number;
  minLeaderTradeEth: number;
  tokenBlacklist: string[];
  tokenWhitelist: string[];
  requireSellSimulation: boolean;
  circuitBreakerFailures: number;
  telegramBotToken: string;
  telegramChatId: string;
  healthPort: number;
};

export function loadEnv(raw: NodeJS.ProcessEnv = process.env): EnvConfig {
  const parsed = envSchema.parse(raw);

  if (!parsed.DRY_RUN && parsed.PRIVATE_KEY === '') {
    throw new Error('PRIVATE_KEY is required when DRY_RUN=false');
  }

  if (parsed.MIN_COPY_ETH > parsed.MAX_COPY_ETH) {
    throw new Error('MIN_COPY_ETH cannot exceed MAX_COPY_ETH');
  }

  return {
    nodeEnv: parsed.NODE_ENV,
    logLevel: parsed.LOG_LEVEL,
    rpcUrl: parsed.BASE_RPC_URL,
    wsUrl: parsed.BASE_WS_URL ?? '',
    privateKey: (parsed.PRIVATE_KEY || '') as Hex | '',
    dryRun: parsed.DRY_RUN,
    databasePath: parsed.DATABASE_PATH,
    leadersConfigPath: parsed.LEADERS_CONFIG_PATH,
    copyMode: parsed.COPY_MODE,
    copyPercent: parsed.COPY_PERCENT,
    copyFixedEth: parsed.COPY_FIXED_ETH,
    minCopyEth: parsed.MIN_COPY_ETH,
    maxCopyEth: parsed.MAX_COPY_ETH,
    maxSlippageBps: parsed.MAX_SLIPPAGE_BPS,
    copySells: parsed.COPY_SELLS,
    followLeaderExitPercent: parsed.FOLLOW_LEADER_EXIT_PERCENT,
    confirmations: parsed.CONFIRMATIONS,
    pollIntervalMs: parsed.POLL_INTERVAL_MS,
    maxTxAgeSeconds: parsed.MAX_TX_AGE_SECONDS,
    maxOpenPositions: parsed.MAX_OPEN_POSITIONS,
    maxDailyLossEth: parsed.MAX_DAILY_LOSS_ETH,
    maxGasGwei: parsed.MAX_GAS_GWEI,
    minLeaderTradeEth: parsed.MIN_LEADER_TRADE_ETH,
    tokenBlacklist: parsed.TOKEN_BLACKLIST,
    tokenWhitelist: parsed.TOKEN_WHITELIST,
    requireSellSimulation: parsed.REQUIRE_SELL_SIMULATION,
    circuitBreakerFailures: parsed.CIRCUIT_BREAKER_FAILURES,
    telegramBotToken: parsed.TELEGRAM_BOT_TOKEN ?? '',
    telegramChatId: parsed.TELEGRAM_CHAT_ID ?? '',
    healthPort: parsed.HEALTH_PORT,
  };
}

export function isAddressLike(value: string): value is Address {
  return /^0x[0-9a-fA-F]{40}$/.test(value);
}
