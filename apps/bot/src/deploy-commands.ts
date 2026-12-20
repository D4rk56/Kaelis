import 'dotenv/config';
import { REST, Routes } from 'discord.js';
import { BotClient } from './core/BotClient.js';
import { allModules } from './modules/index.js';

const token = process.env.DISCORD_TOKEN;
const clientId = process.env.DISCORD_CLIENT_ID;
const guildId = process.env.DISCORD_GUILD_ID;

if (!token || !clientId) {
  console.error('❌ DISCORD_TOKEN et DISCORD_CLIENT_ID sont requis dans .env');
  process.exit(1);
}

const client = new BotClient();
for (const mod of allModules) {
  client.registerModule(mod);
}

const body = [
  ...[...client.commands.values()].map((c) => c.data.toJSON()),
  ...[...client.contextMenus.values()].map((c) => c.data.toJSON()),
];

const rest = new REST({ version: '10' }).setToken(token);

async function deploy() {
  console.log(`🚀 Déploiement de ${body.length} commande(s)...`);
  if (guildId) {
    await rest.put(Routes.applicationGuildCommands(clientId!, guildId), { body });
    console.log(`✅ Commandes enregistrées instantanément sur le serveur ${guildId}.`);
  } else {
    await rest.put(Routes.applicationCommands(clientId!), { body });
    console.log('✅ Commandes enregistrées globalement (propagation jusqu’à 1h).');
  }
}

void deploy().catch((err) => {
  console.error('❌ Échec du déploiement:', err);
  process.exit(1);
});
