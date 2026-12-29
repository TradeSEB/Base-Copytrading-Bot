import {
  type Account,
  type Address,
  type Hash,
  type PublicClient,
  type WalletClient,
} from 'viem';
import { erc20Abi } from '../chain/abis.js';
import { getTokenBalance, getTokenMeta } from '../chain/tokens.js';
import { WETH } from '../config/constants.js';
import type { EnvConfig } from '../config/env.js';
import type { Store } from '../db/store.js';
import type { Logger } from '../logger.js';
import { tradedToken } from '../risk/manager.js';
import type { CopyIntent, DecodedSwap, LeaderConfig } from '../types/index.js';
import { NonceManager } from '../wallet/nonce.js';
import { buildSwapCalldata, MAX_APPROVAL, quoteBestRoute } from './router.js';

export interface ExecutionResult {
  status: 'simulated' | 'confirmed' | 'failed';
  copyTx: Hash | null;
  amountOut: bigint;
  reason: string;
}

export class CopyExecutor {
  private readonly nonceManager: NonceManager | null;

  constructor(
    private readonly env: EnvConfig,
    private readonly publicClient: PublicClient,
    private readonly walletClient: WalletClient | null,
    private readonly account: Account | null,
    private readonly store: Store,
    private readonly logger: Logger,
  ) {
    this.nonceManager = account ? new NonceManager(publicClient, account.address) : null;
  }

  async execute(intent: CopyIntent): Promise<ExecutionResult> {
    const tokenIn = intent.side === 'buy' ? WETH : intent.token;
    const tokenOut = intent.side === 'buy' ? intent.token : WETH;

    const quote = await quoteBestRoute({
      client: this.publicClient,
      tokenIn,
      tokenOut,
      amountIn: intent.amountIn,
    });

    if (!quote) {
      return { status: 'failed', copyTx: null, amountOut: 0n, reason: 'no executable route quoted' };
    }

    const recipient = this.account?.address ?? ('0x0000000000000000000000000000000000000001' as Address);
    const call = buildSwapCalldata({
      quote,
      tokenIn,
      tokenOut,
      amountIn: intent.amountIn,
      slippageBps: intent.slippageBps,
      recipient,
      nativeIn: intent.side === 'buy',
      nativeOut: intent.side === 'sell',
    });

    if (this.env.dryRun || !this.walletClient || !this.account || !this.nonceManager) {
      this.logger.info(
        {
          venue: quote.venue,
          amountIn: intent.amountIn.toString(),
          quotedOut: quote.amountOut.toString(),
          minOut: call.minAmountOut.toString(),
        },
        'dry-run copy simulated',
      );
      await this.applyPosition(intent, intent.side === 'buy' ? quote.amountOut : intent.amountIn);
      return {
        status: 'simulated',
        copyTx: null,
        amountOut: quote.amountOut,
        reason: `dry-run via ${quote.venue}`,
      };
    }

    try {
      const tokenBefore =
        intent.side === 'buy'
          ? await getTokenBalance(this.publicClient, intent.token, this.account.address)
          : 0n;

      if (intent.side === 'sell') {
        await this.ensureAllowance(intent.token, call.to, intent.amountIn);
      }

      const hash = await this.nonceManager.withNonce(async (nonce) => {
        return this.walletClient!.sendTransaction({
          account: this.account!,
          chain: this.walletClient!.chain,
          to: call.to,
          data: call.data,
          value: call.value,
          nonce,
        });
      });

      const receipt = await this.publicClient.waitForTransactionReceipt({
        hash,
        confirmations: this.env.confirmations,
      });

      if (receipt.status !== 'success') {
        return { status: 'failed', copyTx: hash, amountOut: 0n, reason: 'copy transaction reverted' };
      }

      const receivedTokens =
        intent.side === 'buy'
          ? (await getTokenBalance(this.publicClient, intent.token, this.account.address)) - tokenBefore
          : intent.amountIn;
      const amountOut = intent.side === 'buy' ? receivedTokens : quote.amountOut;
      await this.applyPosition(intent, intent.side === 'buy' ? receivedTokens : intent.amountIn);

      return {
        status: 'confirmed',
        copyTx: hash,
        amountOut: amountOut > 0n ? amountOut : quote.amountOut,
        reason: `copied via ${quote.venue}`,
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : 'unknown execution error';
      this.logger.error({ err: error }, 'copy execution failed');
      return { status: 'failed', copyTx: null, amountOut: 0n, reason: message };
    }
  }

  async buildIntent(params: {
    leader: LeaderConfig;
    swap: DecodedSwap;
    amountIn: bigint;
    reason: string;
  }): Promise<CopyIntent> {
    const token = tradedToken(params.swap);
    return {
      leader: params.leader,
      swap: params.swap,
      side: params.swap.side,
      token,
      quoteToken: WETH,
      amountIn: params.amountIn,
      minAmountOut: 0n,
      slippageBps: this.env.maxSlippageBps,
      reason: params.reason,
    };
  }

  private async ensureAllowance(token: Address, spender: Address, amount: bigint): Promise<void> {
    if (!this.walletClient || !this.account || !this.nonceManager) return;

    const allowance = await this.publicClient.readContract({
      address: token,
      abi: erc20Abi,
      functionName: 'allowance',
      args: [this.account.address, spender],
    });
    if (allowance >= amount) return;

    const hash = await this.nonceManager.withNonce(async (nonce) => {
      return this.walletClient!.writeContract({
        account: this.account!,
        chain: this.walletClient!.chain,
        address: token,
        abi: erc20Abi,
        functionName: 'approve',
        args: [spender, MAX_APPROVAL],
        nonce,
      });
    });

    await this.publicClient.waitForTransactionReceipt({ hash, confirmations: this.env.confirmations });
  }

  private async applyPosition(intent: CopyIntent, tokenDelta: bigint): Promise<void> {
    const meta = await getTokenMeta(this.publicClient, intent.token);
    const existing = this.store.getPosition(intent.leader.address, intent.token);

    if (intent.side === 'buy') {
      const nextAmount = (existing?.amount ?? 0n) + tokenDelta;
      const nextCost = (existing?.costWei ?? 0n) + intent.amountIn;
      this.store.upsertPosition({
        leader: intent.leader.address,
        token: intent.token,
        tokenSymbol: meta.symbol,
        amount: nextAmount,
        costWei: nextCost,
      });
      return;
    }

    if (!existing) return;
    const remaining = existing.amount > tokenDelta ? existing.amount - tokenDelta : 0n;
    const remainingCost =
      existing.amount > 0n ? (existing.costWei * remaining) / existing.amount : 0n;
    this.store.upsertPosition({
      leader: intent.leader.address,
      token: intent.token,
      tokenSymbol: existing.tokenSymbol,
      amount: remaining,
      costWei: remainingCost,
    });
  }
}
