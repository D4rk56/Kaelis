import './core/env.js';
import { ActivityType, Events, type Interaction } from 'discord.js';
import { BotClient } from './core/BotClient.js';
import { buildCommandsPayload, syncSlashCommands } from './core/registerCommands.js';
import { allModules } from './modules/index.js';
import { errorEmbed } from './utils/embeds.js';

const token = process.env.DISCORD_TOKEN;
if (!token) {
  console.error('❌ DISCORD_TOKEN manquant dans le fichier .env');
  process.exit(1);
}

const client = new BotClient();

for (const mod of allModules) {
  client.registerModule(mod);
  console.log(`✅ Module chargé : ${mod.name}`);
}

client.once(Events.ClientReady, async (readyClient) => {
  console.log(`🤖 Connecté en tant que ${readyClient.user.tag} (${readyClient.guilds.cache.size} serveur(s))`);
  console.log(`📦 ${client.commands.size} commandes slash et ${client.contextMenus.size} menus contextuels chargés.`);
  readyClient.user.setActivity('/aide • Kaelis FR', { type: ActivityType.Watching });

  try {
    const body = buildCommandsPayload(client);
    const configuredGuildId = process.env.DISCORD_GUILD_ID?.trim();
    const guildIds = configuredGuildId
      ? [configuredGuildId]
      : [...readyClient.guilds.cache.keys()];

    const result = await syncSlashCommands({
      token,
      clientId: readyClient.user.id,
      body,
      guildIds,
    });

    if (result.scope === 'guild') {
      console.log(`✅ ${result.commandCount} commande(s) synchronisée(s) sur ${result.guildIds.length} serveur(s) (${result.guildIds.join(', ')}).`);
    } else {
      console.log(`✅ ${result.commandCount} commande(s) synchronisée(s) globalement.`);
    }
  } catch (err) {
    console.error('❌ Échec de la synchronisation automatique des commandes:', err);
  }
});

client.on(Events.GuildCreate, async (guild) => {
  if (!client.user) return;
  try {
    const body = buildCommandsPayload(client);
    const result = await syncSlashCommands({
      token,
      clientId: client.user.id,
      body,
      guildIds: [guild.id],
    });
    console.log(`✅ ${result.commandCount} commande(s) enregistrée(s) sur le nouveau serveur ${guild.name} (${guild.id}).`);
  } catch (err) {
    console.error(`❌ Échec de l'enregistrement des commandes sur ${guild.id}:`, err);
  }
});

client.on(Events.InteractionCreate, async (interaction: Interaction) => {
  try {
    if (interaction.isChatInputCommand()) {
      const cmd = client.commands.get(interaction.commandName);
      if (!cmd) return;
      await cmd.execute(interaction, client);
      return;
    }

    if (interaction.isUserContextMenuCommand() || interaction.isMessageContextMenuCommand()) {
      const ctx = client.contextMenus.get(interaction.commandName);
      if (!ctx) return;
      await ctx.execute(interaction, client);
      return;
    }

    if (interaction.isButton()) {
      const handler = client.buttons.find((b) => interaction.customId.startsWith(b.customIdPrefix));
      if (!handler) return;
      await handler.execute(interaction, client);
      return;
    }

    if (interaction.isAnySelectMenu()) {
      const handler = client.selectMenus.find((s) => interaction.customId.startsWith(s.customIdPrefix));
      if (!handler) return;
      await handler.execute(interaction, client);
      return;
    }

    if (interaction.isModalSubmit()) {
      const handler = client.modals.find((m) => interaction.customId.startsWith(m.customIdPrefix));
      if (!handler) return;
      await handler.execute(interaction, client);
    }
  } catch (err) {
    console.error('[InteractionCreate] Erreur:', err);
    const payload = {
      embeds: [errorEmbed('Erreur interne', 'Une erreur est survenue lors de l’exécution de cette action.')],
      ephemeral: true,
    };
    if (interaction.isRepliable()) {
      if (interaction.replied || interaction.deferred) {
        await interaction.followUp(payload).catch(() => null);
      } else {
        await interaction.reply(payload).catch(() => null);
      }
    }
  }
});

void client.login(token);
