import dotenv from 'dotenv';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Load from current working directory first (e.g. Docker or root execution)
dotenv.config();

// When executed via npm workspaces (cwd = apps/bot), fall back to the monorepo root .env
if (!process.env.DISCORD_TOKEN || !process.env.DISCORD_CLIENT_ID) {
  const dirname = path.dirname(fileURLToPath(import.meta.url));
  const rootEnvPath = path.resolve(dirname, '../../../../.env');
  const altRootEnvPath = path.resolve(dirname, '../../../.env');

  for (const candidate of [altRootEnvPath, rootEnvPath]) {
    if (existsSync(candidate)) {
      dotenv.config({ path: candidate, override: false });
      if (process.env.DISCORD_TOKEN && process.env.DISCORD_CLIENT_ID) {
        break;
      }
    }
  }
}
