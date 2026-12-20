import { parseAutomodConfig, parseModuleSettings, prisma } from '@bot/database';
import {
  MessageFlags,
  AutoModerationActionType,
  AutoModerationRuleEventType,
  AutoModerationRuleTriggerType,
  Events,
  PermissionFlagsBits,
  SlashCommandBuilder,
  type AutoModerationActionExecution,
  type Message,
} from 'discord.js';
import type { BotModule } from '../../core/BotClient.js';
import { errorEmbed, infoEmbed, successEmbed, warningEmbed } from '../../utils/embeds.js';
import { getOrCreateGuildConfig } from '../../utils/guild.js';
import { logModerationAction } from '../../utils/logger.js';
import { evaluateMessageRules, SpamTracker } from './rules.js';

const spamTracker = new SpamTracker();
const joinTracker = new SpamTracker();

export const automodModule: BotModule = {
  name: 'automod',
  commands: [
    {
      category: 'Auto-Mod',
      data: new SlashCommandBuilder()
        .setName('automod')
        .setDescription('Configurer les règles, mots interdits, salons ignorés et seuils d’auto-modération')
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
        .addSubcommand((sub) => sub.setName('statut').setDescription('Voir les règles et seuils actifs'))
        .addSubcommand((sub) =>
          sub
            .setName('regler')
            .setDescription('Activer ou désactiver un filtre auto-mod')
            .addStringOption((opt) =>
              opt
                .setName('regle')
                .setDescription('Règle à modifier')
                .setRequired(true)
                .addChoices(
                  { name: 'Anti-Spam', value: 'antiSpam' },
                  { name: 'Anti-Liens', value: 'antiLinks' },
                  { name: 'Anti-Invitations Discord', value: 'antiInvites' },
                  { name: 'Anti-Majuscules', value: 'antiCaps' },
                  { name: 'Anti-Mentions', value: 'antiMentions' },
                  { name: 'Anti-Raid', value: 'antiRaid' },
                ),
            )
            .addBooleanOption((opt) => opt.setName('active').setDescription('Activer ?').setRequired(true)),
        )
        .addSubcommand((sub) =>
          sub
            .setName('mots-interdits')
            .setDescription('Gérer la liste des mots interdits')
            .addStringOption((opt) =>
              opt
                .setName('action')
                .setDescription('Action à effectuer')
                .setRequired(true)
                .addChoices(
                  { name: 'Ajouter', value: 'ADD' },
                  { name: 'Retirer', value: 'REMOVE' },
                  { name: 'Lister', value: 'LIST' },
                  { name: 'Vider', value: 'CLEAR' },
                ),
            )
            .addStringOption((opt) => opt.setName('mot').setDescription('Mot ou expression')),
        )
        .addSubcommand((sub) =>
          sub
            .setName('salon-ignore')
            .setDescription('Ajouter ou retirer un salon ignoré par l’auto-modération')
            .addStringOption((opt) =>
              opt
                .setName('action')
                .setDescription('Action')
                .setRequired(true)
                .addChoices(
                  { name: 'Ajouter', value: 'ADD' },
                  { name: 'Retirer', value: 'REMOVE' },
                  { name: 'Lister', value: 'LIST' },
                ),
            )
            .addChannelOption((opt) => opt.setName('salon').setDescription('Salon concerné')),
        )
        .addSubcommand((sub) =>
          sub
            .setName('role-ignore')
            .setDescription('Ajouter ou retirer un rôle ignoré par l’auto-modération')
            .addStringOption((opt) =>
              opt
                .setName('action')
                .setDescription('Action')
                .setRequired(true)
                .addChoices(
                  { name: 'Ajouter', value: 'ADD' },
                  { name: 'Retirer', value: 'REMOVE' },
                  { name: 'Lister', value: 'LIST' },
                ),
            )
            .addRoleOption((opt) => opt.setName('role').setDescription('Rôle concerné')),
        )
        .addSubcommand((sub) =>
          sub
            .setName('seuils')
            .setDescription('Ajuster les seuils anti-spam / mentions et l’action')
            .addIntegerOption((opt) => opt.setName('max_mentions').setDescription('Mentions max par message').setMinValue(1).setMaxValue(50))
            .addIntegerOption((opt) => opt.setName('seuil_spam').setDescription('Messages déclenchant l’anti-spam').setMinValue(2).setMaxValue(30))
            .addIntegerOption((opt) => opt.setName('intervalle_secondes').setDescription('Fenêtre anti-spam (secondes)').setMinValue(1).setMaxValue(60))
            .addStringOption((opt) =>
              opt
                .setName('action')
                .setDescription('Action en cas d’infraction')
                .addChoices(
                  { name: 'Supprimer uniquement', value: 'DELETE' },
                  { name: 'Supprimer + Avertissement', value: 'WARN' },
                  { name: 'Supprimer + Timeout 10m', value: 'TIMEOUT' },
                ),
            )
            .addIntegerOption((opt) => opt.setName('seuil_escalade').setDescription('Avertissements avant timeout').setMinValue(1).setMaxValue(20)),
        )
        .addSubcommand((sub) =>
          sub
            .setName('mode-silencieux')
            .setDescription('Activer ou désactiver les réponses visibles dans le salon')
            .addBooleanOption((opt) => opt.setName('actif').setDescription('Mode silencieux actif ?').setRequired(true)),
        )
        .addSubcommand((sub) =>
          sub
            .setName('natif')
            .setDescription('Synchroniser ou gérer la règle AutoMod native Discord des mots interdits')
            .addStringOption((opt) =>
              opt
                .setName('action')
                .setDescription('Action sur l’AutoMod natif Discord')
                .setRequired(true)
                .addChoices(
                  { name: 'Synchroniser les mots interdits', value: 'SYNC' },
                  { name: 'Lister les règles natives', value: 'LIST' },
                  { name: 'Supprimer la règle Kaelis', value: 'DELETE' },
                ),
            ),
        ),
      async execute(interaction) {
        if (!interaction.guild) return;
        const config = await getOrCreateGuildConfig(interaction.guild.id, interaction.guild.name);
        const rules = parseAutomodConfig(config.automodConfig);
        const settings = parseModuleSettings(config.moduleSettings);
        const sub = interaction.options.getSubcommand();

        if (sub === 'statut') {
          const fmt = (b: boolean) => (b ? '🟢 Activé' : '🔴 Désactivé');
          await interaction.reply({
            embeds: [
              infoEmbed(
                'Configuration Auto-Modération',
                [
                  `**Anti-Spam :** ${fmt(rules.antiSpam)} (${rules.spamThreshold} msg / ${rules.spamIntervalMs / 1000}s)`,
                  `**Anti-Invitations :** ${fmt(rules.antiInvites)}`,
                  `**Anti-Liens :** ${fmt(rules.antiLinks)}`,
                  `**Anti-Majuscules :** ${fmt(rules.antiCaps)}`,
                  `**Anti-Mentions :** ${fmt(rules.antiMentions)} (max ${rules.maxMentions})`,
                  `**Anti-Raid :** ${fmt(rules.antiRaid)}`,
                  `**Action :** \`${settings.automod.action}\` • **Mode silencieux :** ${fmt(settings.automod.silentMode)}`,
                  `**Mots interdits :** ${settings.automod.forbiddenWords.length} • **Salons ignorés :** ${settings.automod.ignoredChannelIds.length} • **Rôles ignorés :** ${settings.automod.ignoredRoleIds.length}`,
                ].join('\n'),
              ),
            ],
            flags: MessageFlags.Ephemeral,
          });
          return;
        }

        if (sub === 'regler') {
          const key = interaction.options.getString('regle', true) as keyof typeof rules;
          const active = interaction.options.getBoolean('active', true);
          (rules as unknown as Record<string, unknown>)[key] = active;

          await prisma.guildConfig.update({
            where: { id: interaction.guild.id },
            data: { automodConfig: JSON.stringify(rules) },
          });

          await interaction.reply({
            embeds: [
              successEmbed('Auto-Mod mis à jour', `La règle \`${key}\` est maintenant **${active ? 'activée' : 'désactivée'}**.`),
            ],
            flags: MessageFlags.Ephemeral,
          });
          return;
        }

        if (sub === 'mots-interdits') {
          const action = interaction.options.getString('action', true);
          const word = interaction.options.getString('mot')?.trim().toLowerCase();

          if (action === 'LIST') {
            const list = settings.automod.forbiddenWords;
            await interaction.reply({
              embeds: [infoEmbed(`Mots interdits (${list.length})`, list.length ? list.map((w) => `\`${w}\``).join(', ') : 'Aucun mot interdit configuré.')],
              flags: MessageFlags.Ephemeral,
            });
            return;
          }

          if (action === 'CLEAR') {
            settings.automod.forbiddenWords = [];
            await prisma.guildConfig.update({
              where: { id: interaction.guild.id },
              data: { moduleSettings: JSON.stringify(settings) },
            });
            await interaction.reply({ embeds: [successEmbed('Liste vidée', 'Tous les mots interdits ont été supprimés.')], flags: MessageFlags.Ephemeral });
            return;
          }

          if (!word) {
            await interaction.reply({ embeds: [errorEmbed('Mot requis', 'Précisez un mot à ajouter ou retirer.')], flags: MessageFlags.Ephemeral });
            return;
          }

          if (action === 'ADD') {
            if (!settings.automod.forbiddenWords.includes(word)) {
              settings.automod.forbiddenWords.push(word);
            }
          } else if (action === 'REMOVE') {
            settings.automod.forbiddenWords = settings.automod.forbiddenWords.filter((w) => w !== word);
          }

          await prisma.guildConfig.update({
            where: { id: interaction.guild.id },
            data: { moduleSettings: JSON.stringify(settings) },
          });
          await interaction.reply({
            embeds: [successEmbed('Mots interdits mis à jour', `Liste actuelle : **${settings.automod.forbiddenWords.length}** mot(s).`)],
            flags: MessageFlags.Ephemeral,
          });
          return;
        }

        if (sub === 'salon-ignore') {
          const action = interaction.options.getString('action', true);
          const channel = interaction.options.getChannel('salon');

          if (action === 'LIST') {
            const list = settings.automod.ignoredChannelIds;
            await interaction.reply({
              embeds: [infoEmbed('Salons ignorés', list.length ? list.map((id) => `<#${id}>`).join(', ') : 'Aucun salon ignoré.')],
              flags: MessageFlags.Ephemeral,
            });
            return;
          }

          if (!channel) {
            await interaction.reply({ embeds: [errorEmbed('Salon requis', 'Sélectionnez un salon.')], flags: MessageFlags.Ephemeral });
            return;
          }

          if (action === 'ADD') {
            if (!settings.automod.ignoredChannelIds.includes(channel.id)) {
              settings.automod.ignoredChannelIds.push(channel.id);
            }
          } else {
            settings.automod.ignoredChannelIds = settings.automod.ignoredChannelIds.filter((id) => id !== channel.id);
          }

          await prisma.guildConfig.update({
            where: { id: interaction.guild.id },
            data: { moduleSettings: JSON.stringify(settings) },
          });
          await interaction.reply({
            embeds: [successEmbed('Salons ignorés mis à jour', `<#${channel.id}> a été ${action === 'ADD' ? 'ajouté' : 'retiré'}.`)],
            flags: MessageFlags.Ephemeral,
          });
          return;
        }

        if (sub === 'role-ignore') {
          const action = interaction.options.getString('action', true);
          const role = interaction.options.getRole('role');

          if (action === 'LIST') {
            const list = settings.automod.ignoredRoleIds;
            await interaction.reply({
              embeds: [infoEmbed('Rôles ignorés', list.length ? list.map((id) => `<@&${id}>`).join(', ') : 'Aucun rôle ignoré.')],
              flags: MessageFlags.Ephemeral,
            });
            return;
          }

          if (!role) {
            await interaction.reply({ embeds: [errorEmbed('Rôle requis', 'Sélectionnez un rôle.')], flags: MessageFlags.Ephemeral });
            return;
          }

          if (action === 'ADD') {
            if (!settings.automod.ignoredRoleIds.includes(role.id)) {
              settings.automod.ignoredRoleIds.push(role.id);
            }
          } else {
            settings.automod.ignoredRoleIds = settings.automod.ignoredRoleIds.filter((id) => id !== role.id);
          }

          await prisma.guildConfig.update({
            where: { id: interaction.guild.id },
            data: { moduleSettings: JSON.stringify(settings) },
          });
          await interaction.reply({
            embeds: [successEmbed('Rôles ignorés mis à jour', `<@&${role.id}> a été ${action === 'ADD' ? 'ajouté' : 'retiré'}.`)],
            flags: MessageFlags.Ephemeral,
          });
          return;
        }

        if (sub === 'seuils') {
          const maxMentions = interaction.options.getInteger('max_mentions');
          const spamThreshold = interaction.options.getInteger('seuil_spam');
          const intervalSec = interaction.options.getInteger('intervalle_secondes');
          const action = interaction.options.getString('action') as 'DELETE' | 'WARN' | 'TIMEOUT' | null;
          const escThreshold = interaction.options.getInteger('seuil_escalade');

          if (maxMentions !== null) rules.maxMentions = maxMentions;
          if (spamThreshold !== null) rules.spamThreshold = spamThreshold;
          if (intervalSec !== null) rules.spamIntervalMs = intervalSec * 1000;
          if (action !== null) settings.automod.action = action;
          if (escThreshold !== null) settings.automod.warnEscalationThreshold = escThreshold;

          await prisma.guildConfig.update({
            where: { id: interaction.guild.id },
            data: {
              automodConfig: JSON.stringify(rules),
              moduleSettings: JSON.stringify(settings),
            },
          });

          await interaction.reply({
            embeds: [successEmbed('Seuils mis à jour', 'Les paramètres d’auto-modération ont été enregistrés.')],
            flags: MessageFlags.Ephemeral,
          });
          return;
        }

        if (sub === 'mode-silencieux') {
          const actif = interaction.options.getBoolean('actif', true);
          settings.automod.silentMode = actif;
          await prisma.guildConfig.update({
            where: { id: interaction.guild.id },
            data: { moduleSettings: JSON.stringify(settings) },
          });
          await interaction.reply({
            embeds: [successEmbed('Mode silencieux', actif ? 'Les alertes publiques sont désormais masquées.' : 'Les alertes publiques sont réactivées.')],
            flags: MessageFlags.Ephemeral,
          });
          return;
        }

        if (sub === 'natif') {
          const action = interaction.options.getString('action', true);
          const NATIVE_RULE_NAME = 'Kaelis — Mots interdits';

          try {
            const existingRules = await interaction.guild.autoModerationRules.fetch();
            const kaelisRule = existingRules.find((r) => r.name === NATIVE_RULE_NAME);

            if (action === 'LIST') {
              if (existingRules.size === 0) {
                await interaction.reply({
                  embeds: [infoEmbed('AutoMod natif Discord', 'Aucune règle AutoMod native configurée sur ce serveur.')],
                  flags: MessageFlags.Ephemeral,
                });
                return;
              }
              const lines = [...existingRules.values()].map(
                (r) => `• **${r.name}** — ${r.enabled ? '✅ Active' : '⏸️ Inactive'} (ID : \`${r.id}\`)`,
              );
              await interaction.reply({
                embeds: [infoEmbed('AutoMod natif Discord', lines.join('\n').slice(0, 4000))],
                flags: MessageFlags.Ephemeral,
              });
              return;
            }

            if (action === 'DELETE') {
              if (!kaelisRule) {
                await interaction.reply({
                  embeds: [infoEmbed('Introuvable', `Aucune règle \`${NATIVE_RULE_NAME}\` à supprimer.`)],
                  flags: MessageFlags.Ephemeral,
                });
                return;
              }
              await kaelisRule.delete('Suppression demandée via /automod natif');
              await interaction.reply({
                embeds: [successEmbed('Règle native supprimée', `La règle **${NATIVE_RULE_NAME}** a été supprimée.`)],
                flags: MessageFlags.Ephemeral,
              });
              return;
            }

            const keywords = settings.automod.forbiddenWords.filter(Boolean).slice(0, 1000);
            if (keywords.length === 0) {
              await interaction.reply({
                embeds: [errorEmbed('Aucun mot interdit', 'Ajoutez d’abord des mots via `/automod mots-interdits action:Ajouter`.')],
                flags: MessageFlags.Ephemeral,
              });
              return;
            }

            if (kaelisRule) {
              await kaelisRule.edit({
                enabled: true,
                triggerMetadata: { keywordFilter: keywords },
                actions: [{ type: AutoModerationActionType.BlockMessage }],
                reason: 'Synchronisation Kaelis /automod natif',
              });
              await interaction.reply({
                embeds: [successEmbed('Règle native mise à jour', `**${NATIVE_RULE_NAME}** synchronisée avec **${keywords.length}** mot(s) interdit(s).`)],
                flags: MessageFlags.Ephemeral,
              });
            } else {
              await interaction.guild.autoModerationRules.create({
                name: NATIVE_RULE_NAME,
                eventType: AutoModerationRuleEventType.MessageSend,
                triggerType: AutoModerationRuleTriggerType.Keyword,
                triggerMetadata: { keywordFilter: keywords },
                actions: [{ type: AutoModerationActionType.BlockMessage }],
                enabled: true,
                exemptRoles: settings.automod.ignoredRoleIds.slice(0, 20),
                exemptChannels: settings.automod.ignoredChannelIds.slice(0, 50),
                reason: 'Synchronisation Kaelis /automod natif',
              });
              await interaction.reply({
                embeds: [successEmbed('Règle native créée', `**${NATIVE_RULE_NAME}** créée avec **${keywords.length}** mot(s) interdit(s).`)],
                flags: MessageFlags.Ephemeral,
              });
            }
          } catch (err) {
            await interaction.reply({
              embeds: [errorEmbed('Erreur AutoMod natif', `Impossible de gérer les règles AutoMod natives : ${(err as Error).message}`)],
              flags: MessageFlags.Ephemeral,
            });
          }
        }
      },
    },
  ],
  events: [
    {
      name: Events.MessageCreate,
      async execute(_client, message: Message) {
        if (!message.guild || message.author.bot) return;
        if (message.member?.permissions.has(PermissionFlagsBits.ManageMessages)) return;

        const config = await prisma.guildConfig.findUnique({ where: { id: message.guild.id } });
        if (!config?.modAutomod) return;

        const settings = parseModuleSettings(config.moduleSettings).automod;
        const parentId = 'parentId' in message.channel ? message.channel.parentId : null;
        if (
          settings.ignoredChannelIds.includes(message.channelId) ||
          (parentId && settings.ignoredChannelIds.includes(parentId))
        ) {
          return;
        }

        if (message.member && settings.ignoredRoleIds.some((rid) => message.member!.roles.cache.has(rid))) {
          return;
        }

        const rules = parseAutomodConfig(config.automodConfig);
        const mentionCount = message.mentions.users.size + message.mentions.roles.size;

        let violation = evaluateMessageRules(message.content, mentionCount, rules, settings.forbiddenWords);
        if (!violation && rules.antiSpam) {
          const isSpam = spamTracker.check(
            `${message.guild.id}:${message.author.id}`,
            rules.spamThreshold,
            rules.spamIntervalMs,
          );
          if (isSpam) {
            violation = { rule: 'ANTI_SPAM', reason: 'Envoi trop rapide de messages (spam).' };
            spamTracker.reset(`${message.guild.id}:${message.author.id}`);
          }
        }

        if (!violation) return;

        if (message.deletable) {
          await message.delete().catch(() => null);
        }

        if (!settings.silentMode && 'send' in message.channel) {
          const warnMsg = await message.channel
            .send({
              content: `<@${message.author.id}>`,
              embeds: [warningEmbed('Auto-Modération', violation.reason)],
            })
            .catch(() => null);
          if (warnMsg) setTimeout(() => void warnMsg.delete().catch(() => null), 5000);
        }

        if (settings.action === 'WARN') {
          await prisma.warning.create({
            data: {
              guildId: message.guild.id,
              userId: message.author.id,
              moderatorId: message.client.user.id,
              moderatorTag: 'Auto-Modération',
              reason: `[AutoMod] ${violation.reason}`,
            },
          });
          const count = await prisma.warning.count({
            where: { guildId: message.guild.id, userId: message.author.id },
          });
          if (settings.warnEscalationThreshold > 0 && count >= settings.warnEscalationThreshold && message.member?.moderatable) {
            await message.member.timeout(600_000, 'Auto-Mod : seuil d’avertissements atteint').catch(() => null);
          }
        } else if (settings.action === 'TIMEOUT' && message.member?.moderatable) {
          await message.member.timeout(600_000, `Auto-Mod : ${violation.rule}`).catch(() => null);
        }

        await logModerationAction({
          guild: message.guild,
          action: 'AUTOMOD',
          moderatorId: message.client.user.id,
          moderatorTag: 'Auto-Modération',
          targetId: message.author.id,
          targetTag: message.author.tag,
          channelId: message.channelId,
          reason: `${violation.rule} : ${violation.reason}`,
          metadata: { rule: violation.rule, action: settings.action },
        });
      },
    },
    {
      name: 'guildMemberAdd',
      async execute(_client, member) {
        const config = await prisma.guildConfig.findUnique({ where: { id: member.guild.id } });
        if (!config?.modAutomod) return;
        const rules = parseAutomodConfig(config.automodConfig);
        if (!rules.antiRaid) return;

        const isRaid = joinTracker.check(`raid:${member.guild.id}`, 6, 10_000);
        if (isRaid && member.kickable) {
          await member.kick('Auto-Mod : Protection Anti-Raid activée').catch(() => null);
          await logModerationAction({
            guild: member.guild,
            action: 'AUTOMOD',
            moderatorId: member.client.user.id,
            moderatorTag: 'Anti-Raid',
            targetId: member.id,
            targetTag: member.user.tag,
            reason: 'Arrivée massive détectée — membre expulsé par l’anti-raid.',
            metadata: { rule: 'ANTI_RAID' },
          });
        }
      },
    },
    {
      name: Events.AutoModerationActionExecution,
      async execute(_client, execution: AutoModerationActionExecution) {
        if (!execution.guild) return;
        const target = await execution.guild.client.users.fetch(execution.userId).catch(() => null);
        await logModerationAction({
          guild: execution.guild,
          action: 'AUTOMOD',
          moderatorId: execution.guild.client.user.id,
          moderatorTag: 'AutoMod Natif Discord',
          targetId: execution.userId,
          targetTag: target?.tag ?? execution.userId,
          channelId: execution.channelId ?? undefined,
          reason: execution.matchedKeyword
            ? `AutoMod natif déclenché — mot-clé : ${execution.matchedKeyword}`
            : `AutoMod natif déclenché (règle ${execution.ruleId})`,
          metadata: {
            native: true,
            ruleId: execution.ruleId,
            actionType: execution.action.type,
          },
        });
      },
    },
  ],
};
