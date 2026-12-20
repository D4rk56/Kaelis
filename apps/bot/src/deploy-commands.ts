import './core/env.js';
import { BotClient } from './core/BotClient.js';
import { buildCommandsPayload, syncSlashCommands } from './core/registerCommands.js';
import { allModules } from './modules/index.js';

const token = process.env.DISCORD_TOKEN;
const clientId = process.env.DISCORD_CLIENT_ID;
const guildId = process.env.DISCORD_GUILD_ID?.trim();

if (!token || !clientId) {
  console.error('❌ DISCORD_TOKEN et DISCORD_CLIENT_ID sont requis dans .env');
  process.exit(1);
}

const client = new BotClient();
for (const mod of allModules) {
  client.registerModule(mod);
}

const body = buildCommandsPayload(client);

async function deploy() {
  console.log(`🚀 Déploiement de ${body.length} commande(s)...`);
  const result = await syncSlashCommands({
    token: token!,
    clientId: clientId!,
    body,
    guildIds: guildId ? [guildId] : undefined,
  });

  if (result.scope === 'guild') {
    console.log(`✅ ${result.commandCount} commande(s) enregistrée(s) instantanément sur ${result.guildIds.length} serveur(s) : ${result.guildIds.join(', ')}.`);
  } else {
    console.log(`✅ ${result.commandCount} commande(s) enregistrée(s) globalement (propagation jusqu’à 1h).`);
  }
}

void deploy().catch((err) => {
  console.error('❌ Échec du déploiement:', err);
  process.exit(1);
});
