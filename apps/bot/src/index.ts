import './core/env.js';
import { ActivityType, Events, type Interaction } from 'discord.js';
import { BotClient } from './core/BotClient.js';
import {
  checkNonSlashInteractionAccess,
  executeAutocompleteWithGuards,
  executeCommandWithGuards,
  resolveComponentTarget,
  resolveContextMenuTarget,
} from './core/commandGuard.js';
import { reconcileGuildsOnReady, registerGuildSync } from './core/guildSync.js';
import { buildCommandsPayload, syncSlashCommands } from './core/registerCommands.js';
import { startScheduler } from './core/scheduler.js';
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

registerGuildSync(client);

client.once(Events.ClientReady, async (readyClient) => {
  console.log(`🤖 Connecté en tant que ${readyClient.user.tag} (${readyClient.guilds.cache.size} serveur(s))`);
  console.log(`📦 ${client.commands.size} commandes slash et ${client.contextMenus.size} menus contextuels chargés.`);
  readyClient.user.setActivity('/aide • Kaelis FR', { type: ActivityType.Watching });

  try {
    await reconcileGuildsOnReady(readyClient);
  } catch (err) {
    console.error('❌ Échec de la réconciliation des serveurs:', err);
  }

  try {
    const body = buildCommandsPayload(client);
    const configuredGuildId = process.env.DISCORD_GUILD_ID?.trim();
    const guildIds = configuredGuildId ? [configuredGuildId] : undefined;

    const result = await syncSlashCommands({
      token,
      clientId: readyClient.user.id,
      body,
      guildIds,
    });

    if (result.scope === 'guild') {
      console.log(
        `✅ ${result.commandCount} commande(s) synchronisée(s) sur le serveur ${result.guildIds.join(', ')}.`,
      );
    } else {
      console.log(`✅ ${result.commandCount} commande(s) synchronisée(s) globalement.`);
    }
  } catch (err) {
    console.error('❌ Échec de la synchronisation automatique des commandes:', err);
  }

  for (const mod of client.modules) {
    if (mod.onReady) {
      await Promise.resolve(mod.onReady(client)).catch((err) => {
        console.error(`[onReady] Erreur module ${mod.name}:`, err);
      });
    }
  }

  startScheduler(readyClient);
});

client.on(Events.InteractionCreate, async (interaction: Interaction) => {
  try {
    if (interaction.isChatInputCommand()) {
      const cmd = client.commands.get(interaction.commandName);
      if (!cmd) return;
      await executeCommandWithGuards(interaction, cmd, client);
      return;
    }

    if (interaction.isAutocomplete()) {
      const cmd = client.commands.get(interaction.commandName);
      if (!cmd) {
        await interaction.respond([]).catch(() => null);
        return;
      }
      await executeAutocompleteWithGuards(interaction, cmd, client);
      return;
    }

    if (interaction.isUserContextMenuCommand() || interaction.isMessageContextMenuCommand()) {
      const ctxMenu = client.contextMenus.get(interaction.commandName);
      if (!ctxMenu) return;
      const target = resolveContextMenuTarget(interaction.commandName);
      if (target) {
        const access = await checkNonSlashInteractionAccess(interaction, {
          moduleKey: target.moduleKey,
          commandName: target.commandName,
          checkCommandRestrictions: true,
        });
        if (!access.allowed) {
          await interaction
            .reply({ embeds: [errorEmbed(access.title, access.reason)], ephemeral: true })
            .catch(() => null);
          return;
        }
        await ctxMenu.execute(interaction, client, access.ctx);
        return;
      }
      await ctxMenu.execute(interaction, client);
      return;
    }

    if (interaction.isButton()) {
      const handler = client.buttons.find((b) => interaction.customId.startsWith(b.customIdPrefix));
      if (!handler) return;
      const target = resolveComponentTarget(interaction.customId);
      if (target) {
        const access = await checkNonSlashInteractionAccess(interaction, {
          moduleKey: target.moduleKey,
          commandName: target.commandName,
          checkCommandRestrictions: false,
        });
        if (!access.allowed) {
          await interaction
            .reply({ embeds: [errorEmbed(access.title, access.reason)], ephemeral: true })
            .catch(() => null);
          return;
        }
        await handler.execute(interaction, client, access.ctx);
        return;
      }
      await handler.execute(interaction, client);
      return;
    }

    if (interaction.isAnySelectMenu()) {
      const handler = client.selectMenus.find((s) => interaction.customId.startsWith(s.customIdPrefix));
      if (!handler) return;
      const target = resolveComponentTarget(interaction.customId);
      if (target) {
        const access = await checkNonSlashInteractionAccess(interaction, {
          moduleKey: target.moduleKey,
          commandName: target.commandName,
          checkCommandRestrictions: false,
        });
        if (!access.allowed) {
          await interaction
            .reply({ embeds: [errorEmbed(access.title, access.reason)], ephemeral: true })
            .catch(() => null);
          return;
        }
        await handler.execute(interaction, client, access.ctx);
        return;
      }
      await handler.execute(interaction, client);
      return;
    }

    if (interaction.isModalSubmit()) {
      const handler = client.modals.find((m) => interaction.customId.startsWith(m.customIdPrefix));
      if (!handler) return;
      const target = resolveComponentTarget(interaction.customId);
      if (target) {
        const access = await checkNonSlashInteractionAccess(interaction, {
          moduleKey: target.moduleKey,
          commandName: target.commandName,
          checkCommandRestrictions: false,
        });
        if (!access.allowed) {
          await interaction
            .reply({ embeds: [errorEmbed(access.title, access.reason)], ephemeral: true })
            .catch(() => null);
          return;
        }
        await handler.execute(interaction, client, access.ctx);
        return;
      }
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
