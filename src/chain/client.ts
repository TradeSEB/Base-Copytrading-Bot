import {
  createPublicClient,
  createWalletClient,
  fallback,
  http,
  webSocket,
  type Account,
  type PublicClient,
  type WalletClient,
} from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { base } from 'viem/chains';
import type { EnvConfig } from '../config/env.js';

export interface ChainClients {
  publicClient: PublicClient;
  walletClient: WalletClient | null;
  account: Account | null;
}

export function createChainClients(env: EnvConfig): ChainClients {
  const httpTransport = http(env.rpcUrl, {
    timeout: 20_000,
    retryCount: 3,
    retryDelay: 400,
  });

  const transport =
    env.wsUrl.trim().length > 0
      ? fallback([webSocket(env.wsUrl, { retryCount: 5, retryDelay: 500 }), httpTransport])
      : httpTransport;

  const publicClient = createPublicClient({
    chain: base,
    transport,
  });

  if (!env.privateKey) {
    return { publicClient, walletClient: null, account: null };
  }

  const account = privateKeyToAccount(env.privateKey);
  const walletClient = createWalletClient({
    account,
    chain: base,
    transport: httpTransport,
  });

  return { publicClient, walletClient, account };
}
