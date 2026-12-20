import { parseJsonArray, prisma } from '@bot/database';
import {
  MessageFlags,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  PermissionFlagsBits,
  SlashCommandBuilder,
  type Role,
} from 'discord.js';
import type { BotModule } from '../../core/BotClient.js';
import { formatDuration, parseDuration } from '../../utils/duration.js';
import { baseEmbed, COLORS, errorEmbed, infoEmbed, successEmbed } from '../../utils/embeds.js';
import { getOrCreateGuildConfig } from '../../utils/guild.js';

export const rolesModule: BotModule = {
  name: 'roles',
  commands: [
    {
      category: 'Rôles',
      data: new SlashCommandBuilder()
        .setName('roles-boutons')
        .setDescription('Créer un panneau interactif d’attribution de rôles par boutons')
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageRoles)
        .addStringOption((opt) => opt.setName('titre').setDescription('Titre du panneau').setRequired(true))
        .addRoleOption((opt) => opt.setName('role1').setDescription('Rôle 1').setRequired(true))
        .addRoleOption((opt) => opt.setName('role2').setDescription('Rôle 2'))
        .addRoleOption((opt) => opt.setName('role3').setDescription('Rôle 3'))
        .addRoleOption((opt) => opt.setName('role4').setDescription('Rôle 4'))
        .addStringOption((opt) =>
          opt
            .setName('mode')
            .setDescription('Mode d’attribution du panneau')
            .addChoices(
              { name: 'Basculer (Ajouter / Retirer)', value: 'TOGGLE' },
              { name: 'Choix unique (1 seul rôle du panneau)', value: 'UNIQUE' },
              { name: 'Ajout uniquement', value: 'ADD_ONLY' },
            ),
        )
        .addStringOption((opt) => opt.setName('description').setDescription('Description personnalisée du panneau')),
      async execute(interaction) {
        if (!interaction.guild || !interaction.channel || interaction.channel.type !== ChannelType.GuildText) return;
        const title = interaction.options.getString('titre', true);
        const mode = (interaction.options.getString('mode') ?? 'TOGGLE') as 'TOGGLE' | 'UNIQUE' | 'ADD_ONLY';
        const customDesc = interaction.options.getString('description');

        const roles = [1, 2, 3, 4]
          .map((i) => interaction.options.getRole(`role${i}`) as Role | null)
          .filter((r): r is Role => r !== null);

        const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
          roles.map((r) =>
            new ButtonBuilder().setCustomId(`rrole:${r.id}`).setLabel(r.name.slice(0, 80)).setStyle(ButtonStyle.Secondary),
          ),
        );

        const modeHint =
          mode === 'UNIQUE'
            ? 'Un seul rôle de ce panneau peut être actif à la fois.'
            : mode === 'ADD_ONLY'
              ? 'Cliquez sur un bouton pour obtenir le rôle correspondant.'
              : 'Cliquez sur un bouton ci-dessous pour ajouter ou retirer le rôle correspondant.';

        const embed = baseEmbed(COLORS.PRIMARY)
          .setTitle(`🎭 ${title}`)
          .setDescription(customDesc ? `${customDesc}\n\n${modeHint}` : modeHint);

        const msg = await interaction.channel.send({ embeds: [embed], components: [row] });
        await prisma.reactionRolePanel.create({
          data: {
            guildId: interaction.guild.id,
            channelId: interaction.channelId,
            messageId: msg.id,
            title,
            description: customDesc ?? '',
            mode,
            items: JSON.stringify(roles.map((r) => ({ roleId: r.id, label: r.name }))),
          },
        });

        await interaction.reply({
          embeds: [successEmbed('Panneau créé', `Les rôles par boutons (mode \`${mode}\`) sont actifs.`)],
          flags: MessageFlags.Ephemeral,
        });
      },
    },
    {
      category: 'Rôles',
      data: new SlashCommandBuilder()
        .setName('roles')
        .setDescription('Gérer les auto-rôles d’arrivée, rôles de masse et rôles temporaires')
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageRoles)
        .addSubcommand((sub) =>
          sub
            .setName('auto-role-ajouter')
            .setDescription('Ajouter un rôle automatique à l’arrivée')
            .addRoleOption((opt) => opt.setName('role').setDescription('Rôle à attribuer automatiquement').setRequired(true)),
        )
        .addSubcommand((sub) =>
          sub
            .setName('auto-role-retirer')
            .setDescription('Retirer un auto-rôle d’arrivée')
            .addRoleOption((opt) => opt.setName('role').setDescription('Rôle à retirer').setRequired(true)),
        )
        .addSubcommand((sub) => sub.setName('auto-role-liste').setDescription('Lister les auto-rôles d’arrivée'))
        .addSubcommand((sub) =>
          sub
            .setName('donner-tous')
            .setDescription('Attribuer un rôle à tous les membres du serveur')
            .addRoleOption((opt) => opt.setName('role').setDescription('Rôle à attribuer').setRequired(true))
            .addBooleanOption((opt) => opt.setName('exclure_bots').setDescription('Ignorer les bots ? (défaut : oui)')),
        )
        .addSubcommand((sub) =>
          sub
            .setName('retirer-tous')
            .setDescription('Retirer un rôle à tous les membres du serveur')
            .addRoleOption((opt) => opt.setName('role').setDescription('Rôle à retirer').setRequired(true))
            .addBooleanOption((opt) => opt.setName('exclure_bots').setDescription('Ignorer les bots ? (défaut : oui)')),
        )
        .addSubcommand((sub) =>
          sub
            .setName('temporaire')
            .setDescription('Donner un rôle temporairement à un membre')
            .addUserOption((opt) => opt.setName('membre').setDescription('Membre cible').setRequired(true))
            .addRoleOption((opt) => opt.setName('role').setDescription('Rôle temporaire').setRequired(true))
            .addStringOption((opt) => opt.setName('duree').setDescription('Durée (ex: 30m, 2h, 7d)').setRequired(true))
            .addStringOption((opt) => opt.setName('raison').setDescription('Raison (optionnelle)')),
        ),
      async execute(interaction) {
        if (!interaction.guild) return;
        const sub = interaction.options.getSubcommand();
        const config = await getOrCreateGuildConfig(interaction.guild.id, interaction.guild.name);
        const botMember = interaction.guild.members.me;

        if (sub === 'auto-role-liste') {
          const list = parseJsonArray<string>(config.autoRoleIds);
          await interaction.reply({
            embeds: [
              infoEmbed(
                '🎭 Auto-rôles d’arrivée',
                list.length ? list.map((id) => `• <@&${id}>`).join('\n') : 'Aucun auto-rôle configuré.',
              ),
            ],
            flags: MessageFlags.Ephemeral,
          });
          return;
        }

        if (sub === 'auto-role-ajouter' || sub === 'auto-role-retirer') {
          const role = interaction.options.getRole('role', true) as Role;
          if (role.id === interaction.guild.roles.everyone.id) {
            await interaction.reply({ embeds: [errorEmbed('Rôle invalide', 'Impossible d’utiliser `@everyone`.')], flags: MessageFlags.Ephemeral });
            return;
          }

          const current = parseJsonArray<string>(config.autoRoleIds);
          let next: string[];
          if (sub === 'auto-role-ajouter') {
            if (botMember && role.position >= botMember.roles.highest.position) {
              await interaction.reply({
                embeds: [errorEmbed('Hiérarchie insuffisante', 'Ce rôle est supérieur ou égal au rôle le plus élevé du bot.')],
                flags: MessageFlags.Ephemeral,
              });
              return;
            }
            next = current.includes(role.id) ? current : [...current, role.id];
          } else {
            next = current.filter((id) => id !== role.id);
          }

          await prisma.guildConfig.update({
            where: { id: interaction.guild.id },
            data: { autoRoleIds: JSON.stringify(next) },
          });

          await interaction.reply({
            embeds: [
              successEmbed(
                'Auto-rôles mis à jour',
                `<@&${role.id}> a été ${sub === 'auto-role-ajouter' ? 'ajouté aux' : 'retiré des'} auto-rôles.`,
              ),
            ],
            flags: MessageFlags.Ephemeral,
          });
          return;
        }

        if (sub === 'donner-tous' || sub === 'retirer-tous') {
          const role = interaction.options.getRole('role', true) as Role;
          const excludeBots = interaction.options.getBoolean('exclure_bots') ?? true;

          if (role.id === interaction.guild.roles.everyone.id || role.managed) {
            await interaction.reply({ embeds: [errorEmbed('Rôle invalide', 'Ce rôle ne peut pas être attribué manuellement.')], flags: MessageFlags.Ephemeral });
            return;
          }
          if (botMember && role.position >= botMember.roles.highest.position) {
            await interaction.reply({
              embeds: [errorEmbed('Hiérarchie insuffisante', 'Ce rôle est trop élevé pour être géré par le bot.')],
              flags: MessageFlags.Ephemeral,
            });
            return;
          }

          await interaction.deferReply({ flags: MessageFlags.Ephemeral });
          const members = await interaction.guild.members.fetch().catch(() => interaction.guild!.members.cache);
          let count = 0;

          for (const member of members.values()) {
            if (excludeBots && member.user.bot) continue;
            if (sub === 'donner-tous' && !member.roles.cache.has(role.id)) {
              const ok = await member.roles.add(role.id, `Donner-tous par ${interaction.user.tag}`).then(() => true).catch(() => false);
              if (ok) count++;
            } else if (sub === 'retirer-tous' && member.roles.cache.has(role.id)) {
              const ok = await member.roles.remove(role.id, `Retirer-tous par ${interaction.user.tag}`).then(() => true).catch(() => false);
              if (ok) count++;
            }
          }

          await interaction.editReply({
            embeds: [
              successEmbed(
                'Opération de masse terminée',
                `<@&${role.id}> ${sub === 'donner-tous' ? 'attribué à' : 'retiré de'} **${count}** membre(s).`,
              ),
            ],
          });
          return;
        }

        // temporaire
        const target = interaction.options.getUser('membre', true);
        const role = interaction.options.getRole('role', true) as Role;
        const durationRaw = interaction.options.getString('duree', true);
        const reason = interaction.options.getString('raison') ?? 'Rôle temporaire';

        const durationMs = parseDuration(durationRaw, { minMs: 60_000, maxMs: 365 * 86_400_000 });
        if (!durationMs) {
          await interaction.reply({
            embeds: [errorEmbed('Durée invalide', 'Format attendu : `30m`, `2h`, `7d`, `2w` (min 1m).')],
            flags: MessageFlags.Ephemeral,
          });
          return;
        }

        if (botMember && role.position >= botMember.roles.highest.position) {
          await interaction.reply({
            embeds: [errorEmbed('Hiérarchie insuffisante', 'Le rôle est supérieur ou égal au rôle du bot.')],
            flags: MessageFlags.Ephemeral,
          });
          return;
        }

        const member = await interaction.guild.members.fetch(target.id).catch(() => null);
        if (!member) {
          await interaction.reply({ embeds: [errorEmbed('Membre introuvable', 'Ce membre n’est pas sur le serveur.')], flags: MessageFlags.Ephemeral });
          return;
        }

        await member.roles.add(role.id, `${interaction.user.tag} : ${reason}`);
        const expiresAt = new Date(Date.now() + durationMs);
        await prisma.tempSanction.create({
          data: {
            guildId: interaction.guild.id,
            userId: target.id,
            type: 'ROLE',
            roleId: role.id,
            reason,
            expiresAt,
          },
        });

        await interaction.reply({
          embeds: [
            successEmbed(
              'Rôle temporaire attribué',
              `<@${target.id}> a reçu <@&${role.id}> pour **${formatDuration(durationMs)}** (fin <t:${Math.floor(expiresAt.getTime() / 1000)}:R>).`,
            ),
          ],
        });
      },
    },
  ],
  buttons: [
    {
      customIdPrefix: 'rrole:',
      async execute(interaction) {
        if (!interaction.guild) return;
        const roleId = interaction.customId.slice('rrole:'.length);
        const member = await interaction.guild.members.fetch(interaction.user.id).catch(() => null);
        if (!member) return;

        const panel = await prisma.reactionRolePanel.findUnique({ where: { messageId: interaction.message.id } });
        const mode = (panel?.mode ?? 'TOGGLE') as 'TOGGLE' | 'UNIQUE' | 'ADD_ONLY';
        const hasRole = member.roles.cache.has(roleId);

        try {
          if (mode === 'ADD_ONLY') {
            if (hasRole) {
              await interaction.reply({ embeds: [infoEmbed('Rôle déjà acquis', `Vous possédez déjà <@&${roleId}>.`)], flags: MessageFlags.Ephemeral });
              return;
            }
            await member.roles.add(roleId);
            await interaction.reply({ embeds: [successEmbed('Rôle ajouté', `Le rôle <@&${roleId}> vous a été attribué.`)], flags: MessageFlags.Ephemeral });
            return;
          }

          if (mode === 'UNIQUE' && panel) {
            const items = parseJsonArray<{ roleId: string }>(panel.items);
            for (const item of items) {
              if (item.roleId !== roleId && member.roles.cache.has(item.roleId)) {
                await member.roles.remove(item.roleId).catch(() => null);
              }
            }
            if (hasRole) {
              await member.roles.remove(roleId);
              await interaction.reply({ embeds: [infoEmbed('Rôle retiré', `Le rôle <@&${roleId}> vous a été retiré.`)], flags: MessageFlags.Ephemeral });
            } else {
              await member.roles.add(roleId);
              await interaction.reply({ embeds: [successEmbed('Rôle sélectionné', `Vous avez maintenant le rôle <@&${roleId}>.`)], flags: MessageFlags.Ephemeral });
            }
            return;
          }

          if (hasRole) {
            await member.roles.remove(roleId);
            await interaction.reply({ embeds: [infoEmbed('Rôle retiré', `Le rôle <@&${roleId}> vous a été retiré.`)], flags: MessageFlags.Ephemeral });
          } else {
            await member.roles.add(roleId);
            await interaction.reply({ embeds: [successEmbed('Rôle ajouté', `Le rôle <@&${roleId}> vous a été attribué.`)], flags: MessageFlags.Ephemeral });
          }
        } catch {
          await interaction.reply({
            embeds: [
              errorEmbed(
                'Modification du rôle impossible',
                `Impossible de modifier <@&${roleId}> (permissions manquantes ou rôle supérieur à celui du bot).`,
              ),
            ],
            flags: MessageFlags.Ephemeral,
          });
        }
      },
    },
  ],
};
