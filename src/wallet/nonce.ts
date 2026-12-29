import type { Address, PublicClient } from 'viem';

export class NonceManager {
  private nextNonce: number | null = null;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly client: PublicClient,
    private readonly address: Address,
  ) {}

  async withNonce<T>(fn: (nonce: number) => Promise<T>): Promise<T> {
    const run = this.queue.then(async () => {
      if (this.nextNonce === null) {
        this.nextNonce = await this.client.getTransactionCount({
          address: this.address,
          blockTag: 'pending',
        });
      }
      const nonce = this.nextNonce;
      this.nextNonce += 1;
      try {
        return await fn(nonce);
      } catch (error) {
        this.nextNonce = null;
        throw error;
      }
    });

    this.queue = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  reset(): void {
    this.nextNonce = null;
  }
}
