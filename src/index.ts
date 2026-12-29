import { createChainClients } from './chain/client.js';
import { loadEnv } from './config/env.js';
import { loadLeaders } from './config/leaders.js';
import { Store } from './db/store.js';
import { startHealthServer } from './health.js';
import { createLogger } from './logger.js';
import { CopyTradingBot } from './bot.js';

async function main(): Promise<void> {
  const env = loadEnv();
  const logger = createLogger(env);
  const leaders = loadLeaders(env.leadersConfigPath);
  const clients = createChainClients(env);
  const store = new Store(env.databasePath);
  const bot = new CopyTradingBot(env, clients, store, leaders, logger);
  const health = startHealthServer(env.healthPort, () => bot.snapshot(), logger);

  const shutdown = (signal: string) => {
    logger.info({ signal }, 'shutting down');
    bot.stop();
    health?.close();
    store.close();
    process.exit(0);
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));

  await bot.start();
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
