import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { getAddress, isAddress } from 'viem';
import { z } from 'zod';
import type { LeaderConfig } from '../types/index.js';

const leaderSchema = z.object({
  address: z.string().refine(isAddress, 'Invalid leader address'),
  label: z.string().min(1),
  enabled: z.boolean().default(true),
  copyBuys: z.boolean().default(true),
  copySells: z.boolean().default(true),
  maxCopyEth: z.string().optional(),
  notes: z.string().optional(),
});

const fileSchema = z.object({
  leaders: z.array(leaderSchema).min(1),
});

export function loadLeaders(configPath: string): LeaderConfig[] {
  const absolute = resolve(configPath);
  if (!existsSync(absolute)) {
    throw new Error(
      `Leaders config not found at ${absolute}. Copy config/leaders.example.json to config/leaders.json.`,
    );
  }

  const parsed = fileSchema.parse(JSON.parse(readFileSync(absolute, 'utf8')));
  const seen = new Set<string>();

  return parsed.leaders.map((leader) => {
    const address = getAddress(leader.address);
    const key = address.toLowerCase();
    if (seen.has(key)) {
      throw new Error(`Duplicate leader address in config: ${address}`);
    }
    seen.add(key);

    return {
      address,
      label: leader.label,
      enabled: leader.enabled,
      copyBuys: leader.copyBuys,
      copySells: leader.copySells,
      ...(leader.maxCopyEth ? { maxCopyEth: leader.maxCopyEth } : {}),
      ...(leader.notes ? { notes: leader.notes } : {}),
    };
  });
}

export function enabledLeaders(leaders: LeaderConfig[]): LeaderConfig[] {
  return leaders.filter((leader) => leader.enabled);
}
