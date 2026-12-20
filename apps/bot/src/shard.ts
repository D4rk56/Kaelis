import './core/env.js';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ShardingManager } from 'discord.js';

const token = process.env.DISCORD_TOKEN;
if (!token) {
  console.error('❌ DISCORD_TOKEN manquant dans le fichier .env');
  process.exit(1);
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const botEntry = path.join(__dirname, 'index.js');

const manager = new ShardingManager(botEntry, {
  token,
  totalShards: 'auto',
  respawn: true,
});

manager.on('shardCreate', (shard) => {
  console.log(`🧩 [ShardingManager] Shard #${shard.id} lancé.`);
  shard.on('error', (err) => {
    console.error(`❌ [Shard #${shard.id}] Erreur:`, err);
  });
});

let isShuttingDown = false;
async function shutdown(signal: string): Promise<void> {
  if (isShuttingDown) return;
  isShuttingDown = true;
  console.log(`🛑 [ShardingManager] Signal ${signal} reçu — arrêt des shards...`);
  for (const shard of manager.shards.values()) {
    try {
      shard.kill();
    } catch {
      // Ignore already dead shards
    }
  }
  process.exit(0);
}

process.once('SIGINT', () => void shutdown('SIGINT'));
process.once('SIGTERM', () => void shutdown('SIGTERM'));

void manager.spawn().catch((err) => {
  console.error('❌ [ShardingManager] Échec du lancement des shards:', err);
  process.exit(1);
});
