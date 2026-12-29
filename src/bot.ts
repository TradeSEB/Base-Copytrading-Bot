import type { PublicClient } from 'viem';
import { getTokenBalance } from './chain/tokens.js';
import type { EnvConfig } from './config/env.js';
import { enabledLeaders } from './config/leaders.js';
import { decodeLeaderSwap } from './decoder/swapDecoder.js';
import { CopyExecutor } from './copy/executor.js';
import { sizeCopyTrade } from './copy/sizer.js';
import type { Store } from './db/store.js';
import type { Logger } from './logger.js';
import { TelegramNotifier } from './notify/telegram.js';
import { RiskManager, tradedToken } from './risk/manager.js';
import { assessToken } from './risk/tokenSafety.js';
import type { BotStats, LeaderConfig } from './types/index.js';
import { shorten } from './utils/amounts.js';
import { LeaderWatcher } from './watcher/leaderWatcher.js';
import type { ChainClients } from './chain/client.js';

export class CopyTradingBot {
  readonly stats: BotStats;
  private readonly watcher: LeaderWatcher;
  private readonly risk: RiskManager;
  private readonly executor: CopyExecutor;
  private readonly telegram: TelegramNotifier;
  private running = false;

  constructor(
    private readonly env: EnvConfig,
    private readonly clients: ChainClients,
    private readonly store: Store,
    private readonly leaders: LeaderConfig[],
    private readonly logger: Logger,
  ) {
    const active = enabledLeaders(leaders);
    this.risk = new RiskManager(env, store);
    this.executor = new CopyExecutor(
      env,
      clients.publicClient,
      clients.walletClient,
      clients.account,
      store,
      logger,
    );
    this.telegram = new TelegramNotifier(env.telegramBotToken, env.telegramChatId, logger);
    this.watcher = new LeaderWatcher(
      clients.publicClient,
      active,
      env.pollIntervalMs,
      env.confirmations,
      logger,
      store.getCursor(),
    );
    this.stats = {
      startedAt: Date.now(),
      leadersWatched: active.length,
      swapsSeen: 0,
      copiesAttempted: 0,
      copiesSucceeded: 0,
      copiesSkipped: 0,
      consecutiveFailures: 0,
      circuitOpen: false,
      dryRun: env.dryRun,
      lastBlock: store.getCursor(),
    };
  }

  snapshot(): BotStats {
    return {
      ...this.stats,
      consecutiveFailures: this.risk.failures,
      circuitOpen: this.risk.isCircuitOpen,
      lastBlock: this.watcher.cursor,
    };
  }

  async start(): Promise<void> {
    const active = enabledLeaders(this.leaders);
    if (active.length === 0) {
      throw new Error('No enabled leaders. Edit config/leaders.json and set enabled=true.');
    }

    this.running = true;
    this.logger.info(
      {
        dryRun: this.env.dryRun,
        leaders: active.map((leader) => ({ label: leader.label, address: leader.address })),
        wallet: this.clients.account?.address ?? null,
      },
      'copy trading bot started',
    );
    await this.telegram.send(
      `Base copy bot started (${this.env.dryRun ? 'DRY RUN' : 'LIVE'}) watching ${active.length} leader(s).`,
    );

    for await (const event of this.watcher.stream()) {
      if (!this.running) break;
      this.store.setCursor(event.blockNumber);
      this.stats.lastBlock = event.blockNumber;
      await this.handleLeaderTx(event.leader, event.hash, this.clients.publicClient);
    }
  }

  stop(): void {
    this.running = false;
    this.watcher.stop();
  }

  private async handleLeaderTx(
    leader: LeaderConfig,
    hash: `0x${string}`,
    client: PublicClient,
  ): Promise<void> {
    if (this.store.hasProcessed(hash)) return;
    this.store.markProcessed(hash, leader.address);

    try {
      const [tx, receipt] = await Promise.all([
        client.getTransaction({ hash }),
        client.getTransactionReceipt({ hash }),
      ]);
      const block = await client.getBlock({ blockNumber: receipt.blockNumber });

      const swap = await decodeLeaderSwap({
        client,
        leader: leader.address,
        txHash: hash,
        receipt,
        txValue: tx.value,
        txTo: tx.to,
        timestamp: Number(block.timestamp),
      });

      if (!swap) return;
      this.stats.swapsSeen += 1;
      this.logger.info(
        {
          leader: leader.label,
          tx: hash,
          side: swap.side,
          tokenIn: swap.tokenInSymbol,
          tokenOut: swap.tokenOutSymbol,
        },
        'decoded leader swap',
      );

      const gasPrice = tx.gasPrice ?? (await client.getGasPrice());
      const decision = this.risk.evaluate({
        leader,
        swap,
        nowSeconds: Math.floor(Date.now() / 1000),
        gasPriceWei: gasPrice,
      });
      if (!decision.allowed) {
        await this.skip(leader, swap, decision.reason);
        return;
      }

      const token = tradedToken(swap);
      if (swap.side === 'buy') {
        const safety = await assessToken({
          client,
          token,
          requireSellSimulation: this.env.requireSellSimulation,
        });
        if (!safety.ok) {
          await this.skip(leader, swap, safety.reason);
          return;
        }
      }

      const wallet = this.clients.account?.address;
      const walletEthBalance = wallet
        ? await client.getBalance({ address: wallet })
        : 10n ** 18n;
      const position = this.store.getPosition(leader.address, token);
      const leaderTokenBalanceAfter =
        swap.side === 'sell' ? await getTokenBalance(client, token, leader.address) : 0n;

      const sized = sizeCopyTrade({
        env: this.env,
        leader,
        swap,
        walletEthBalance,
        positionAmount: position?.amount ?? 0n,
        leaderTokenBalanceAfter,
      });
      if (!sized) {
        await this.skip(leader, swap, 'trade size resolved to zero or below minimum');
        return;
      }

      this.stats.copiesAttempted += 1;
      const intent = await this.executor.buildIntent({
        leader,
        swap,
        amountIn: sized.amountIn,
        reason: sized.reason,
      });
      const result = await this.executor.execute(intent);

      this.store.insertTrade({
        leaderTx: hash,
        copyTx: result.copyTx,
        leader: leader.address,
        side: swap.side,
        token,
        amountIn: sized.amountIn.toString(),
        amountOut: result.amountOut.toString(),
        status: result.status,
        reason: result.reason,
        createdAt: Date.now(),
      });

      if (result.status === 'failed') {
        this.risk.recordFailure();
        this.stats.copiesSkipped += 1;
        await this.telegram.send(
          `Copy failed for ${leader.label} ${swap.side} ${shorten(hash)}: ${result.reason}`,
        );
        return;
      }

      this.risk.recordSuccess();
      this.stats.copiesSucceeded += 1;
      await this.telegram.send(
        `${this.env.dryRun ? '[dry-run] ' : ''}Copied ${leader.label} ${swap.side} ${swap.side === 'buy' ? swap.tokenOutSymbol : swap.tokenInSymbol} (${shorten(hash)})`,
      );
    } catch (error) {
      this.risk.recordFailure();
      this.logger.error({ err: error, hash }, 'failed to process leader transaction');
    }
  }

  private async skip(
    leader: LeaderConfig,
    swap: { txHash: `0x${string}`; side: 'buy' | 'sell'; tokenIn: `0x${string}`; tokenOut: `0x${string}` },
    reason: string,
  ): Promise<void> {
    this.stats.copiesSkipped += 1;
    const token = swap.side === 'buy' ? swap.tokenOut : swap.tokenIn;
    this.store.insertTrade({
      leaderTx: swap.txHash,
      copyTx: null,
      leader: leader.address,
      side: swap.side,
      token,
      amountIn: '0',
      amountOut: '0',
      status: 'skipped',
      reason,
      createdAt: Date.now(),
    });
    this.logger.info({ leader: leader.label, tx: swap.txHash, reason }, 'copy skipped');
  }
}
