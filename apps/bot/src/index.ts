import './core/env.js';
import { prisma } from '@bot/database';
import { MessageFlags, ActivityType, Events, type Interaction } from 'discord.js';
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

let schedulerTimer: NodeJS.Timeout | null = null;
let isShuttingDown = false;

async function shutdown(signal: string): Promise<void> {
  if (isShuttingDown) return;
  isShuttingDown = true;
  console.log(`🛑 Signal ${signal} reçu — arrêt propre de Kaelis...`);
  if (schedulerTimer) {
    clearInterval(schedulerTimer);
    schedulerTimer = null;
  }
  client.destroy();
  await prisma.$disconnect().catch(() => null);
  process.exit(0);
}

client.on(Events.Error, (err) => {
  console.error('[Discord Error]', err);
});

client.on(Events.ShardError, (err, shardId) => {
  console.error(`[Shard ${shardId} Error]`, err);
});

client.on(Events.Warn, (info) => {
  console.warn('[Discord Warn]', info);
});

process.on('unhandledRejection', (reason) => {
  console.error('[UnhandledRejection]', reason);
});

process.on('uncaughtException', (err) => {
  console.error('[UncaughtException]', err);
});

process.once('SIGINT', () => void shutdown('SIGINT'));
process.once('SIGTERM', () => void shutdown('SIGTERM'));

client.once(Events.ClientReady, async (readyClient) => {
  console.log(`🤖 Connecté en tant que ${readyClient.user.tag} (${readyClient.guilds.cache.size} serveur(s))`);
  console.log(`📦 ${client.commands.size} commandes slash et ${client.contextMenus.size} menus contextuels chargés.`);
  readyClient.user.setActivity('/aide • Kaelis FR', { type: ActivityType.Watching });

  try {
    await reconcileGuildsOnReady(readyClient);
  } catch (err) {
    console.error('❌ Échec de la réconciliation des serveurs:', err);
  }

  if (process.env.AUTO_SYNC_COMMANDS !== 'false') {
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
  } else {
    console.log('⏭️ Synchronisation automatique des commandes désactivée (AUTO_SYNC_COMMANDS=false).');
  }

  for (const mod of client.modules) {
    if (mod.onReady) {
      await Promise.resolve(mod.onReady(client)).catch((err) => {
        console.error(`[onReady] Erreur module ${mod.name}:`, err);
      });
    }
  }

  schedulerTimer = startScheduler(readyClient);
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
            .reply({ embeds: [errorEmbed(access.title, access.reason)], flags: MessageFlags.Ephemeral })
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
            .reply({ embeds: [errorEmbed(access.title, access.reason)], flags: MessageFlags.Ephemeral })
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
            .reply({ embeds: [errorEmbed(access.title, access.reason)], flags: MessageFlags.Ephemeral })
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
            .reply({ embeds: [errorEmbed(access.title, access.reason)], flags: MessageFlags.Ephemeral })
            .catch(() => null);
          return;
        }
        await handler.execute(interaction, client, access.ctx);
        return;
      }
      await handler.execute(interaction, client);
    }
  } catch (err) {
    const interactionType = interaction.type;
    const interactionName =
      'commandName' in interaction
        ? interaction.commandName
        : 'customId' in interaction
          ? interaction.customId
          : interactionType;
    const guildId = interaction.guildId ?? 'DM';
    const stack = err instanceof Error ? err.stack ?? err.message : String(err);
    console.error('[InteractionCreate] Erreur:', {
      type: interactionType,
      name: interactionName,
      guildId,
      error: stack,
    });
    const embed = errorEmbed('Erreur interne', 'Une erreur est survenue lors de l’exécution de cette action.');
    if (interaction.isRepliable()) {
      if (interaction.replied || interaction.deferred) {
        await interaction.followUp({ embeds: [embed], flags: MessageFlags.Ephemeral }).catch(() => null);
      } else {
        await interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral }).catch(() => null);
      }
    } else if (interaction.isAutocomplete() && !interaction.responded) {
      await interaction.respond([]).catch(() => null);
    }
  }
});

void client.login(token);
