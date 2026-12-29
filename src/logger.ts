import pino from 'pino';
import type { EnvConfig } from './config/env.js';

export function createLogger(env: Pick<EnvConfig, 'logLevel' | 'nodeEnv'>) {
  const pretty = env.nodeEnv !== 'production';

  return pino({
    level: env.logLevel,
    redact: {
      paths: ['privateKey', 'PRIVATE_KEY', 'authorization', 'req.headers.authorization'],
      censor: '[redacted]',
    },
    ...(pretty
      ? {
          transport: {
            target: 'pino-pretty',
            options: { colorize: true, translateTime: 'SYS:standard' },
          },
        }
      : {}),
  });
}

export type Logger = ReturnType<typeof createLogger>;
