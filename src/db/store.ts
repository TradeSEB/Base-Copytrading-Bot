import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import Database from 'better-sqlite3';
import type { Address, Hash } from 'viem';
import type { Position, TradeRecord, TradeSide } from '../types/index.js';

export class Store {
  private readonly db: Database.Database;

  constructor(path: string) {
    mkdirSync(dirname(path), { recursive: true });
    this.db = new Database(path);
    this.db.pragma('journal_mode = WAL');
    this.db.pragma('foreign_keys = ON');
    this.migrate();
  }

  private migrate(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS processed_txs (
        tx_hash TEXT PRIMARY KEY,
        leader TEXT NOT NULL,
        processed_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS trades (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        leader_tx TEXT NOT NULL,
        copy_tx TEXT,
        leader TEXT NOT NULL,
        side TEXT NOT NULL,
        token TEXT NOT NULL,
        amount_in TEXT NOT NULL,
        amount_out TEXT NOT NULL,
        status TEXT NOT NULL,
        reason TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS positions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        leader TEXT NOT NULL,
        token TEXT NOT NULL,
        token_symbol TEXT NOT NULL,
        amount TEXT NOT NULL,
        cost_wei TEXT NOT NULL,
        opened_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        UNIQUE(leader, token)
      );

      CREATE TABLE IF NOT EXISTS kv (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_trades_created ON trades(created_at);
      CREATE INDEX IF NOT EXISTS idx_positions_leader ON positions(leader);
    `);
  }

  hasProcessed(txHash: Hash): boolean {
    const row = this.db.prepare('SELECT 1 FROM processed_txs WHERE tx_hash = ?').get(txHash);
    return Boolean(row);
  }

  markProcessed(txHash: Hash, leader: Address): void {
    this.db
      .prepare(
        'INSERT OR IGNORE INTO processed_txs (tx_hash, leader, processed_at) VALUES (?, ?, ?)',
      )
      .run(txHash, leader.toLowerCase(), Date.now());
  }

  insertTrade(input: Omit<TradeRecord, 'id'>): number {
    const result = this.db
      .prepare(
        `INSERT INTO trades
          (leader_tx, copy_tx, leader, side, token, amount_in, amount_out, status, reason, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        input.leaderTx,
        input.copyTx,
        input.leader.toLowerCase(),
        input.side,
        input.token.toLowerCase(),
        input.amountIn,
        input.amountOut,
        input.status,
        input.reason,
        input.createdAt,
      );
    return Number(result.lastInsertRowid);
  }

  listRecentTrades(limit = 50): TradeRecord[] {
    const rows = this.db
      .prepare('SELECT * FROM trades ORDER BY id DESC LIMIT ?')
      .all(limit) as Array<Record<string, unknown>>;
    return rows.map(mapTrade);
  }

  upsertPosition(input: {
    leader: Address;
    token: Address;
    tokenSymbol: string;
    amount: bigint;
    costWei: bigint;
  }): void {
    const now = Date.now();
    if (input.amount <= 0n) {
      this.db
        .prepare('DELETE FROM positions WHERE leader = ? AND token = ?')
        .run(input.leader.toLowerCase(), input.token.toLowerCase());
      return;
    }

    this.db
      .prepare(
        `INSERT INTO positions (leader, token, token_symbol, amount, cost_wei, opened_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(leader, token) DO UPDATE SET
           amount = excluded.amount,
           cost_wei = excluded.cost_wei,
           token_symbol = excluded.token_symbol,
           updated_at = excluded.updated_at`,
      )
      .run(
        input.leader.toLowerCase(),
        input.token.toLowerCase(),
        input.tokenSymbol,
        input.amount.toString(),
        input.costWei.toString(),
        now,
        now,
      );
  }

  getPosition(leader: Address, token: Address): Position | null {
    const row = this.db
      .prepare('SELECT * FROM positions WHERE leader = ? AND token = ?')
      .get(leader.toLowerCase(), token.toLowerCase()) as Record<string, unknown> | undefined;
    return row ? mapPosition(row) : null;
  }

  listPositions(): Position[] {
    const rows = this.db.prepare('SELECT * FROM positions ORDER BY updated_at DESC').all() as Array<
      Record<string, unknown>
    >;
    return rows.map(mapPosition);
  }

  countOpenPositions(): number {
    const row = this.db.prepare('SELECT COUNT(*) AS count FROM positions').get() as { count: number };
    return row.count;
  }

  realizedPnlSince(sinceMs: number): bigint {
    const rows = this.db
      .prepare(
        `SELECT side, amount_in, amount_out, status FROM trades
         WHERE created_at >= ? AND status IN ('confirmed', 'simulated')`,
      )
      .all(sinceMs) as Array<{ side: TradeSide; amount_in: string; amount_out: string }>;

    // Buys spend quote (negative), sells receive quote (positive). Token amounts are ignored here;
    // daily loss uses quote-side ETH notionals recorded by the executor.
    let pnl = 0n;
    for (const row of rows) {
      if (row.side === 'buy') pnl -= BigInt(row.amount_in);
      if (row.side === 'sell') pnl += BigInt(row.amount_out);
    }
    return pnl;
  }

  getCursor(): bigint {
    const row = this.db.prepare('SELECT value FROM kv WHERE key = ?').get('last_block') as
      | { value: string }
      | undefined;
    return row ? BigInt(row.value) : 0n;
  }

  setCursor(block: bigint): void {
    this.db
      .prepare(
        `INSERT INTO kv (key, value) VALUES ('last_block', ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
      )
      .run(block.toString());
  }

  close(): void {
    this.db.close();
  }
}

function mapTrade(row: Record<string, unknown>): TradeRecord {
  return {
    id: Number(row.id),
    leaderTx: row.leader_tx as Hash,
    copyTx: (row.copy_tx as Hash | null) ?? null,
    leader: row.leader as Address,
    side: row.side as TradeSide,
    token: row.token as Address,
    amountIn: String(row.amount_in),
    amountOut: String(row.amount_out),
    status: row.status as TradeRecord['status'],
    reason: String(row.reason),
    createdAt: Number(row.created_at),
  };
}

function mapPosition(row: Record<string, unknown>): Position {
  return {
    id: Number(row.id),
    leader: row.leader as Address,
    token: row.token as Address,
    tokenSymbol: String(row.token_symbol),
    amount: BigInt(String(row.amount)),
    costWei: BigInt(String(row.cost_wei)),
    openedAt: Number(row.opened_at),
    updatedAt: Number(row.updated_at),
  };
}
