import { createServer, type Server } from 'node:http';
import type { BotStats } from './types/index.js';
import type { Logger } from './logger.js';

export function startHealthServer(port: number, getStats: () => BotStats, logger: Logger): Server | null {
  if (port <= 0) return null;

  const server = createServer((req, res) => {
    if (req.url === '/health' || req.url === '/ready') {
      const stats = getStats();
      const body = JSON.stringify({
        ok: !stats.circuitOpen,
        ...stats,
        lastBlock: stats.lastBlock.toString(),
      });
      res.writeHead(stats.circuitOpen ? 503 : 200, { 'content-type': 'application/json' });
      res.end(body);
      return;
    }

    res.writeHead(404, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ error: 'not found' }));
  });

  server.listen(port, () => {
    logger.info({ port }, 'health server listening');
  });

  return server;
}
