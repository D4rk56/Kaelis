import dotenv from 'dotenv';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'prisma/config';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const prismaDir = path.join(__dirname, 'prisma');

for (const candidate of [path.join(__dirname, '.env'), path.resolve(__dirname, '../../.env')]) {
  if (existsSync(candidate)) {
    dotenv.config({ path: candidate, override: false });
  }
}

function resolveDatasourceUrl(): string {
  const rawUrl = process.env.DATABASE_URL ?? 'file:./dev.db';
  const [urlWithoutQuery] = rawUrl.split('?');

  if (!urlWithoutQuery.startsWith('file:')) {
    return urlWithoutQuery;
  }

  const filePath = urlWithoutQuery.slice('file:'.length);
  if (filePath === ':memory:') {
    return 'file::memory:';
  }

  if (path.isAbsolute(filePath) || /^[a-zA-Z]:[\\/]/.test(filePath) || filePath.startsWith('/')) {
    return `file:${filePath.replace(/\\/g, '/')}`;
  }

  const absolutePath = path.resolve(prismaDir, filePath);
  return `file:${absolutePath.replace(/\\/g, '/')}`;
}

export default defineConfig({
  schema: path.join(prismaDir, 'schema.prisma'),
  datasource: {
    url: resolveDatasourceUrl(),
  },
});
