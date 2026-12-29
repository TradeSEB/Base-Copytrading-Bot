import { loadEnv } from './config/env.js';
import { loadLeaders } from './config/leaders.js';
import { Store } from './db/store.js';

function print(data: unknown): void {
  console.log(JSON.stringify(data, null, 2));
}

async function main(): Promise<void> {
  const command = process.argv[2] ?? 'status';
  const env = loadEnv();
  const store = new Store(env.databasePath);

  try {
    if (command === 'leaders') {
      print(loadLeaders(env.leadersConfigPath));
      return;
    }

    if (command === 'positions') {
      print(
        store.listPositions().map((position) => ({
          ...position,
          amount: position.amount.toString(),
          costWei: position.costWei.toString(),
        })),
      );
      return;
    }

    print({
      cursor: store.getCursor().toString(),
      openPositions: store.countOpenPositions(),
      recentTrades: store.listRecentTrades(20),
    });
  } finally {
    store.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
