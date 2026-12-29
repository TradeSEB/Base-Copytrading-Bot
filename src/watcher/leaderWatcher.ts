import type { Address, Hash, PublicClient } from 'viem';
import type { LeaderConfig } from '../types/index.js';
import type { Logger } from '../logger.js';

export interface LeaderTx {
  leader: LeaderConfig;
  hash: Hash;
  blockNumber: bigint;
}

export class LeaderWatcher {
  private lastBlock: bigint;
  private stopped = false;

  constructor(
    private readonly client: PublicClient,
    private readonly leaders: LeaderConfig[],
    private readonly pollIntervalMs: number,
    private readonly confirmations: number,
    private readonly logger: Logger,
    startBlock: bigint,
  ) {
    this.lastBlock = startBlock;
  }

  get cursor(): bigint {
    return this.lastBlock;
  }

  stop(): void {
    this.stopped = true;
  }

  async *stream(): AsyncGenerator<LeaderTx> {
    const leaderSet = new Map(this.leaders.map((leader) => [leader.address.toLowerCase(), leader]));

    if (this.lastBlock === 0n) {
      this.lastBlock = await this.client.getBlockNumber();
      this.logger.info({ block: this.lastBlock.toString() }, 'watcher starting at chain head');
    }

    while (!this.stopped) {
      try {
        const head = await this.client.getBlockNumber();
        const safeHead = head - BigInt(this.confirmations);
        if (safeHead <= this.lastBlock) {
          await sleep(this.pollIntervalMs);
          continue;
        }

        for (let blockNumber = this.lastBlock + 1n; blockNumber <= safeHead; blockNumber += 1n) {
          const block = await this.client.getBlock({
            blockNumber,
            includeTransactions: true,
          });

          for (const tx of block.transactions) {
            if (typeof tx === 'string') continue;
            const from = tx.from.toLowerCase();
            const leader = leaderSet.get(from);
            if (!leader) continue;
            yield {
              leader,
              hash: tx.hash,
              blockNumber,
            };
          }

          this.lastBlock = blockNumber;
        }
      } catch (error) {
        this.logger.error({ err: error }, 'watcher poll failed');
        await sleep(this.pollIntervalMs);
      }
    }
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function leaderAddresses(leaders: LeaderConfig[]): Address[] {
  return leaders.map((leader) => leader.address);
}
