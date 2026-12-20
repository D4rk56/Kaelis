import { parseAutomodConfig, prisma } from '@bot/database';
import { PermissionFlagsBits, SlashCommandBuilder, type Message } from 'discord.js';
import type { BotModule } from '../../core/BotClient.js';
import { infoEmbed, successEmbed, warningEmbed } from '../../utils/embeds.js';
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
        .setDescription('Configurer l’auto-modération du serveur')
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
        .addSubcommand((sub) => sub.setName('statut').setDescription('Voir les règles actives'))
        .addSubcommand((sub) =>
          sub
            .setName('regler')
            .setDescription('Activer ou désactiver une règle')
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
        ),
      async execute(interaction) {
        if (!interaction.guild) return;
        const config = await getOrCreateGuildConfig(interaction.guild.id, interaction.guild.name);
        const rules = parseAutomodConfig(config.automodConfig);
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
                ].join('\n'),
              ),
            ],
            ephemeral: true,
          });
          return;
        }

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
          ephemeral: true,
        });
      },
    },
  ],
  events: [
    {
      name: 'messageCreate',
      async execute(_client, message: Message) {
        if (!message.guild || message.author.bot) return;
        if (message.member?.permissions.has(PermissionFlagsBits.ManageMessages)) return;

        const config = await prisma.guildConfig.findUnique({ where: { id: message.guild.id } });
        if (!config?.modAutomod) return;

        const rules = parseAutomodConfig(config.automodConfig);
        const mentionCount = message.mentions.users.size + message.mentions.roles.size;

        let violation = evaluateMessageRules(message.content, mentionCount, rules);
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

        if ('send' in message.channel) {
          const warnMsg = await message.channel
            .send({
              content: `<@${message.author.id}>`,
              embeds: [warningEmbed('Auto-Modération', violation.reason)],
            })
            .catch(() => null);
          if (warnMsg) setTimeout(() => void warnMsg.delete().catch(() => null), 5000);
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
          metadata: { rule: violation.rule },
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
  ],
};
