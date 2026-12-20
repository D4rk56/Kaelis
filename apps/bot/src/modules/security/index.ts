import { parseAutomodConfig, parseModuleSettings, prisma } from '@bot/database';
import {
  MessageFlags,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  ModalBuilder,
  PermissionFlagsBits,
  SlashCommandBuilder,
  TextInputBuilder,
  TextInputStyle,
  type GuildMember,
  type TextChannel,
} from 'discord.js';
import type { BotModule } from '../../core/BotClient.js';
import { baseEmbed, COLORS, errorEmbed, infoEmbed, successEmbed, warningEmbed } from '../../utils/embeds.js';
import { getOrCreateGuildConfig } from '../../utils/guild.js';
import { logModerationAction } from '../../utils/logger.js';
import { generateCaptchaCode, hashPin, SlidingWindowTracker, verifyPin } from './logic.js';

export interface CaptchaChallenge {
  code: string;
  attempts: number;
  maxAttempts: number;
  failAction: 'KICK' | 'TIMEOUT';
  expiresAt: number;
}

export const captchaChallenges = new Map<string, CaptchaChallenge>();
const raidJoinTracker = new SlidingWindowTracker();
const lastRaidAlertAt = new Map<string, number>();

function storeCaptchaChallenge(key: string, challenge: CaptchaChallenge): void {
  if (captchaChallenges.size >= 1000) {
    const now = Date.now();
    for (const [k, v] of captchaChallenges.entries()) {
      if (v.expiresAt <= now) captchaChallenges.delete(k);
    }
    while (captchaChallenges.size >= 1000) {
      const oldest = captchaChallenges.keys().next().value;
      if (oldest === undefined) break;
      captchaChallenges.delete(oldest);
    }
  }
  captchaChallenges.set(key, challenge);
}

export const securityModule: BotModule = {
  name: 'security',
  commands: [
    // === /securite ===
    {
      category: 'Sécurité',
      data: new SlashCommandBuilder()
        .setName('securite')
        .setDescription('Protéger le serveur (anti-raid, lockdown, contacts d’urgence, rôle sécurisé)')
        .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
        .addSubcommand((sub) =>
          sub
            .setName('anti-raid')
            .setDescription('Configurer le bouclier anti-raid')
            .addBooleanOption((opt) => opt.setName('actif').setDescription('Activer la protection anti-raid ?').setRequired(true))
            .addIntegerOption((opt) =>
              opt.setName('seuil').setDescription('Nombre d’arrivées déclenchant l’alerte (3-50)').setMinValue(3).setMaxValue(50),
            )
            .addIntegerOption((opt) =>
              opt.setName('fenetre_secondes').setDescription('Fenêtre de détection en secondes (5-120)').setMinValue(5).setMaxValue(120),
            ),
        )
        .addSubcommand((sub) =>
          sub
            .setName('lockdown')
            .setDescription('Verrouiller ou déverrouiller tous les salons textuels du serveur')
            .addBooleanOption((opt) => opt.setName('actif').setDescription('Activer le lockdown ?').setRequired(true))
            .addStringOption((opt) => opt.setName('raison').setDescription('Raison du lockdown')),
        )
        .addSubcommand((sub) =>
          sub
            .setName('contacts-urgence')
            .setDescription('Définir les rôles alertés en cas d’urgence')
            .addStringOption((opt) =>
              opt
                .setName('action')
                .setDescription('Action')
                .setRequired(true)
                .addChoices(
                  { name: 'Ajouter un rôle', value: 'ADD' },
                  { name: 'Retirer un rôle', value: 'REMOVE' },
                  { name: 'Lister les rôles', value: 'LIST' },
                ),
            )
            .addRoleOption((opt) => opt.setName('role').setDescription('Rôle d’urgence')),
        )
        .addSubcommand((sub) =>
          sub
            .setName('role-securise-config')
            .setDescription('Configurer un rôle sécurisé protégé par code PIN')
            .addRoleOption((opt) => opt.setName('role_eleve').setDescription('Rôle à privilèges à activer').setRequired(true))
            .addStringOption((opt) =>
              opt.setName('pin').setDescription('Code PIN secret (4 à 16 caractères)').setRequired(true).setMinLength(4).setMaxLength(16),
            )
            .addRoleOption((opt) => opt.setName('role_visuel').setDescription('Rôle visuel affiché lorsque désactivé'))
            .addUserOption((opt) => opt.setName('membre').setDescription('Membre bénéficiaire (défaut : vous)')),
        )
        .addSubcommand((sub) =>
          sub
            .setName('role-securise-activer')
            .setDescription('Activer temporairement votre rôle sécurisé')
            .addStringOption((opt) => opt.setName('pin').setDescription('Votre code PIN').setRequired(true))
            .addIntegerOption((opt) =>
              opt.setName('duree_minutes').setDescription('Durée en minutes (1-240)').setMinValue(1).setMaxValue(240),
            ),
        )
        .addSubcommand((sub) =>
          sub.setName('role-securise-desactiver').setDescription('Désactiver immédiatement votre rôle sécurisé'),
        )
        .addSubcommand((sub) => sub.setName('statut').setDescription('Afficher l’état de sécurité du serveur')),
      async execute(interaction) {
        if (!interaction.guild) return;
        const sub = interaction.options.getSubcommand();
        const config = await getOrCreateGuildConfig(interaction.guild.id, interaction.guild.name);
        const settings = parseModuleSettings(config.moduleSettings);
        const automod = parseAutomodConfig(config.automodConfig);

        if (sub === 'anti-raid') {
          const actif = interaction.options.getBoolean('actif', true);
          const seuil = interaction.options.getInteger('seuil');
          const fenetre = interaction.options.getInteger('fenetre_secondes');

          automod.antiRaid = actif;
          if (seuil !== null) settings.security.antiRaidThreshold = seuil;
          if (fenetre !== null) settings.security.antiRaidWindowSeconds = fenetre;

          await prisma.guildConfig.update({
            where: { id: interaction.guild.id },
            data: {
              automodConfig: JSON.stringify(automod),
              moduleSettings: JSON.stringify(settings),
            },
          });

          await interaction.reply({
            embeds: [
              successEmbed(
                'Anti-Raid mis à jour',
                `Protection : **${actif ? '🟢 Activée' : '🔴 Désactivée'}**\nSeuil : **${settings.security.antiRaidThreshold}** arrivées en **${settings.security.antiRaidWindowSeconds}s**.`,
              ),
            ],
            flags: MessageFlags.Ephemeral,
          });
          return;
        }

        if (sub === 'lockdown') {
          const actif = interaction.options.getBoolean('actif', true);
          const reason = interaction.options.getString('raison') ?? (actif ? 'Lockdown d’urgence' : 'Fin du lockdown');
          await interaction.deferReply({ flags: MessageFlags.Ephemeral });

          let affected = 0;
          const channels = await interaction.guild.channels.fetch().catch(() => null);
          if (channels) {
            for (const ch of channels.values()) {
              if (!ch || ch.type !== ChannelType.GuildText) continue;
              const ok = await ch.permissionOverwrites
                .edit(interaction.guild.roles.everyone, { SendMessages: actif ? false : null })
                .then(() => true)
                .catch(() => false);
              if (ok) affected++;
            }
          }

          await logModerationAction({
            guild: interaction.guild,
            action: 'LOCKDOWN',
            moderatorId: interaction.user.id,
            moderatorTag: interaction.user.tag,
            reason: `${actif ? 'Activation' : 'Levée'} lockdown (${affected} salon(s)) : ${reason}`,
            metadata: { active: actif, affectedChannels: affected },
          });

          const emergencyMentions =
            actif && settings.security.emergencyRoleIds.length > 0
              ? `\nContacts alertés : ${settings.security.emergencyRoleIds.map((r) => `<@&${r}>`).join(' ')}`
              : '';

          await interaction.editReply({
            embeds: [
              actif
                ? warningEmbed('🚨 Serveur verrouillé (Lockdown)', `**${affected}** salon(s) verrouillé(s).\n**Raison :** ${reason}${emergencyMentions}`)
                : successEmbed('🔓 Lockdown levé', `**${affected}** salon(s) déverrouillé(s).\n**Raison :** ${reason}`),
            ],
          });
          return;
        }

        if (sub === 'contacts-urgence') {
          const action = interaction.options.getString('action', true);
          const role = interaction.options.getRole('role');

          if (action === 'LIST') {
            const list = settings.security.emergencyRoleIds;
            await interaction.reply({
              embeds: [
                infoEmbed(
                  'Contacts d’urgence',
                  list.length ? list.map((id) => `• <@&${id}>`).join('\n') : 'Aucun rôle d’urgence configuré.',
                ),
              ],
              flags: MessageFlags.Ephemeral,
            });
            return;
          }

          if (!role) {
            await interaction.reply({ embeds: [errorEmbed('Rôle requis', 'Sélectionnez un rôle à ajouter ou retirer.')], flags: MessageFlags.Ephemeral });
            return;
          }

          if (action === 'ADD') {
            if (!settings.security.emergencyRoleIds.includes(role.id)) {
              settings.security.emergencyRoleIds.push(role.id);
            }
          } else {
            settings.security.emergencyRoleIds = settings.security.emergencyRoleIds.filter((id) => id !== role.id);
          }

          await prisma.guildConfig.update({
            where: { id: interaction.guild.id },
            data: { moduleSettings: JSON.stringify(settings) },
          });
          await interaction.reply({
            embeds: [successEmbed('Contacts mis à jour', `<@&${role.id}> a été ${action === 'ADD' ? 'ajouté' : 'retiré'}.`)],
            flags: MessageFlags.Ephemeral,
          });
          return;
        }

        if (sub === 'role-securise-config') {
          const elevated = interaction.options.getRole('role_eleve', true);
          const visual = interaction.options.getRole('role_visuel');
          const pin = interaction.options.getString('pin', true);
          const targetUser = interaction.options.getUser('membre') ?? interaction.user;

          const pinHash = hashPin(pin);
          await prisma.secureRoleSession.upsert({
            where: { guildId_userId: { guildId: interaction.guild.id, userId: targetUser.id } },
            update: {
              elevatedRoleId: elevated.id,
              visualRoleId: visual?.id ?? null,
              pinHash,
              active: false,
              expiresAt: null,
            },
            create: {
              guildId: interaction.guild.id,
              userId: targetUser.id,
              elevatedRoleId: elevated.id,
              visualRoleId: visual?.id ?? null,
              pinHash,
              active: false,
            },
          });

          await interaction.reply({
            embeds: [
              successEmbed(
                'Rôle sécurisé configuré',
                `Session configurée pour <@${targetUser.id}> :\n• **Rôle élevé :** <@&${elevated.id}>\n• **Rôle visuel :** ${visual ? `<@&${visual.id}>` : '*Aucun*'}`,
              ),
            ],
            flags: MessageFlags.Ephemeral,
          });
          return;
        }

        if (sub === 'role-securise-activer') {
          const pin = interaction.options.getString('pin', true);
          const durationMin =
            interaction.options.getInteger('duree_minutes') ?? settings.security.secureRoleTimeoutMinutes;

          const session = await prisma.secureRoleSession.findUnique({
            where: { guildId_userId: { guildId: interaction.guild.id, userId: interaction.user.id } },
          });

          if (!session || !session.pinHash) {
            await interaction.reply({
              embeds: [errorEmbed('Non configuré', 'Aucun rôle sécurisé configuré pour votre compte.')],
              flags: MessageFlags.Ephemeral,
            });
            return;
          }

          if (!verifyPin(pin, session.pinHash)) {
            await interaction.reply({ embeds: [errorEmbed('Code PIN invalide', 'Le code PIN saisi est incorrect.')], flags: MessageFlags.Ephemeral });
            return;
          }

          const member = await interaction.guild.members.fetch(interaction.user.id).catch(() => null);
          if (!member) {
            await interaction.reply({ embeds: [errorEmbed('Erreur', 'Membre introuvable.')], flags: MessageFlags.Ephemeral });
            return;
          }

          const added = await member.roles
            .add(session.elevatedRoleId, 'Activation du rôle sécurisé')
            .then(() => true)
            .catch(() => false);
          if (!added) {
            await interaction.reply({
              embeds: [errorEmbed('Permissions insuffisantes', 'Impossible d’attribuer le rôle élevé (vérifiez la hiérarchie).')],
              flags: MessageFlags.Ephemeral,
            });
            return;
          }

          if (session.visualRoleId) {
            await member.roles.remove(session.visualRoleId, 'Rôle sécurisé activé').catch(() => null);
          }

          const expiresAt = new Date(Date.now() + durationMin * 60_000);
          await prisma.secureRoleSession.update({
            where: { id: session.id },
            data: { active: true, expiresAt },
          });

          await interaction.reply({
            embeds: [
              successEmbed(
                'Rôle sécurisé activé',
                `Le rôle <@&${session.elevatedRoleId}> est actif jusqu’à <t:${Math.floor(expiresAt.getTime() / 1000)}:R>.`,
              ),
            ],
            flags: MessageFlags.Ephemeral,
          });
          return;
        }

        if (sub === 'role-securise-desactiver') {
          const session = await prisma.secureRoleSession.findUnique({
            where: { guildId_userId: { guildId: interaction.guild.id, userId: interaction.user.id } },
          });
          if (!session) {
            await interaction.reply({ embeds: [infoEmbed('Aucune session', 'Aucun rôle sécurisé configuré.')], flags: MessageFlags.Ephemeral });
            return;
          }

          const member = await interaction.guild.members.fetch(interaction.user.id).catch(() => null);
          if (member) {
            await member.roles.remove(session.elevatedRoleId, 'Désactivation manuelle du rôle sécurisé').catch(() => null);
            if (session.visualRoleId) {
              await member.roles.add(session.visualRoleId, 'Restauration du rôle visuel').catch(() => null);
            }
          }

          await prisma.secureRoleSession.update({
            where: { id: session.id },
            data: { active: false, expiresAt: null },
          });

          await interaction.reply({
            embeds: [successEmbed('Rôle sécurisé désactivé', 'Vos privilèges élevés ont été retirés.')],
            flags: MessageFlags.Ephemeral,
          });
          return;
        }

        const activeSessions = await prisma.secureRoleSession.count({
          where: { guildId: interaction.guild.id, active: true },
        });

        await interaction.reply({
          embeds: [
            infoEmbed(
              '🔒 État de Sécurité du serveur',
              [
                `**Module Sécurité :** ${config.modSecurity ? '🟢 Activé' : '🔴 Désactivé'}`,
                `**Anti-Raid :** ${automod.antiRaid ? '🟢 Activé' : '🔴 Désactivé'} (${settings.security.antiRaidThreshold} / ${settings.security.antiRaidWindowSeconds}s)`,
                `**Contacts d’urgence :** ${settings.security.emergencyRoleIds.length ? settings.security.emergencyRoleIds.map((r) => `<@&${r}>`).join(', ') : '*Aucun*'}`,
                `**Captcha :** ${config.captchaChannelId ? `<#${config.captchaChannelId}>` : '*Non configuré*'} (Rôle : ${config.captchaRoleId ? `<@&${config.captchaRoleId}>` : '*Aucun*'})`,
                `**Règlement :** ${config.rulesChannelId ? `<#${config.rulesChannelId}>` : '*Non configuré*'} (Rôle : ${config.rulesRoleId ? `<@&${config.rulesRoleId}>` : '*Aucun*'})`,
                `**Sessions rôle sécurisé actives :** ${activeSessions}`,
              ].join('\n'),
            ),
          ],
          flags: MessageFlags.Ephemeral,
        });
      },
    },

    // === /captcha ===
    {
      category: 'Sécurité',
      data: new SlashCommandBuilder()
        .setName('captcha')
        .setDescription('Configurer et publier le système de vérification par captcha')
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
        .addSubcommand((sub) =>
          sub
            .setName('configurer')
            .setDescription('Configurer le salon, les rôles et la difficulté du captcha')
            .addChannelOption((opt) =>
              opt.setName('salon').setDescription('Salon de vérification').addChannelTypes(ChannelType.GuildText),
            )
            .addRoleOption((opt) => opt.setName('role_verifie').setDescription('Rôle attribué après réussite'))
            .addRoleOption((opt) => opt.setName('role_non_verifie').setDescription('Rôle retiré après réussite'))
            .addStringOption((opt) =>
              opt
                .setName('difficulte')
                .setDescription('Complexité du code')
                .addChoices(
                  { name: 'Facile (4 caractères)', value: 'EASY' },
                  { name: 'Moyen (6 caractères)', value: 'MEDIUM' },
                  { name: 'Difficile (8 caractères)', value: 'HARD' },
                ),
            )
            .addIntegerOption((opt) =>
              opt.setName('tentatives_max').setDescription('Essais autorisés (1-10)').setMinValue(1).setMaxValue(10),
            )
            .addStringOption((opt) =>
              opt
                .setName('action_echec')
                .setDescription('Action après épuisement des essais')
                .addChoices({ name: 'Expulser (Kick)', value: 'KICK' }, { name: 'Exclure 10 min (Timeout)', value: 'TIMEOUT' }),
            )
            .addIntegerOption((opt) =>
              opt.setName('timeout_secondes').setDescription('Durée max de validité du code (30-600s)').setMinValue(30).setMaxValue(600),
            ),
        )
        .addSubcommand((sub) =>
          sub
            .setName('panneau')
            .setDescription('Envoyer le panneau interactif de vérification captcha')
            .addChannelOption((opt) =>
              opt.setName('salon').setDescription('Salon cible (défaut : configuré ou actuel)').addChannelTypes(ChannelType.GuildText),
            ),
        ),
      async execute(interaction) {
        if (!interaction.guild || !interaction.channel) return;
        const sub = interaction.options.getSubcommand();
        const config = await getOrCreateGuildConfig(interaction.guild.id, interaction.guild.name);
        const settings = parseModuleSettings(config.moduleSettings);

        if (sub === 'configurer') {
          const salon = interaction.options.getChannel('salon');
          const roleVerifie = interaction.options.getRole('role_verifie');
          const roleNonVerifie = interaction.options.getRole('role_non_verifie');
          const difficulte = interaction.options.getString('difficulte') as 'EASY' | 'MEDIUM' | 'HARD' | null;
          const tentatives = interaction.options.getInteger('tentatives_max');
          const failAction = interaction.options.getString('action_echec') as 'KICK' | 'TIMEOUT' | null;
          const timeoutSec = interaction.options.getInteger('timeout_secondes');

          if (difficulte) settings.captcha.difficulty = difficulte;
          if (tentatives !== null) settings.captcha.maxAttempts = tentatives;
          if (failAction) settings.captcha.failAction = failAction;
          if (timeoutSec !== null) settings.captcha.timeoutSeconds = timeoutSec;

          await prisma.guildConfig.update({
            where: { id: interaction.guild.id },
            data: {
              ...(salon ? { captchaChannelId: salon.id } : {}),
              ...(roleVerifie ? { captchaRoleId: roleVerifie.id } : {}),
              ...(roleNonVerifie ? { captchaUnverifiedRoleId: roleNonVerifie.id } : {}),
              moduleSettings: JSON.stringify(settings),
            },
          });

          await interaction.reply({
            embeds: [successEmbed('Captcha configuré', 'Les paramètres de vérification captcha ont été enregistrés.')],
            flags: MessageFlags.Ephemeral,
          });
          return;
        }

        const optChannel = interaction.options.getChannel('salon') as TextChannel | null;
        const targetChannel =
          optChannel ??
          (config.captchaChannelId
            ? ((await interaction.guild.channels.fetch(config.captchaChannelId).catch(() => null)) as TextChannel | null)
            : null) ??
          (interaction.channel as TextChannel);

        if (!targetChannel || targetChannel.type !== ChannelType.GuildText) {
          await interaction.reply({ embeds: [errorEmbed('Salon invalide', 'Sélectionnez un salon textuel.')], flags: MessageFlags.Ephemeral });
          return;
        }

        const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
          new ButtonBuilder()
            .setCustomId('captcha:start')
            .setLabel('Vérifier mon compte')
            .setEmoji('🛡️')
            .setStyle(ButtonStyle.Success),
        );

        await targetChannel.send({
          embeds: [
            baseEmbed(COLORS.PRIMARY)
              .setTitle('🛡️ Vérification Captcha')
              .setDescription(
                `Bienvenue sur **${interaction.guild.name}** !\nCliquez sur le bouton ci-dessous pour prouver que vous n’êtes pas un robot et débloquer l’accès au serveur.`,
              ),
          ],
          components: [row],
        });

        await interaction.reply({
          embeds: [successEmbed('Panneau captcha envoyé', `Le panneau a été publié dans <#${targetChannel.id}>.`)],
          flags: MessageFlags.Ephemeral,
        });
      },
    },

    // === /reglement ===
    {
      category: 'Sécurité',
      data: new SlashCommandBuilder()
        .setName('reglement')
        .setDescription('Configurer et publier le règlement interactif du serveur')
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
        .addSubcommand((sub) =>
          sub
            .setName('configurer')
            .setDescription('Configurer le titre, le contenu et le rôle du règlement')
            .addChannelOption((opt) =>
              opt.setName('salon').setDescription('Salon du règlement').addChannelTypes(ChannelType.GuildText),
            )
            .addRoleOption((opt) => opt.setName('role').setDescription('Rôle attribué après acceptation'))
            .addStringOption((opt) => opt.setName('titre').setDescription('Titre du règlement').setMaxLength(100))
            .addStringOption((opt) => opt.setName('contenu').setDescription('Texte du règlement'))
            .addStringOption((opt) => opt.setName('bouton').setDescription('Texte du bouton d’acceptation').setMaxLength(80)),
        )
        .addSubcommand((sub) =>
          sub
            .setName('publier')
            .setDescription('Publier le règlement avec le bouton d’acceptation')
            .addChannelOption((opt) =>
              opt.setName('salon').setDescription('Salon cible (défaut : configuré ou actuel)').addChannelTypes(ChannelType.GuildText),
            ),
        ),
      async execute(interaction) {
        if (!interaction.guild || !interaction.channel) return;
        const sub = interaction.options.getSubcommand();
        const config = await getOrCreateGuildConfig(interaction.guild.id, interaction.guild.name);
        const settings = parseModuleSettings(config.moduleSettings);

        if (sub === 'configurer') {
          const salon = interaction.options.getChannel('salon');
          const role = interaction.options.getRole('role');
          const titre = interaction.options.getString('titre');
          const contenu = interaction.options.getString('contenu');
          const bouton = interaction.options.getString('bouton');

          if (titre !== null) settings.rules.title = titre;
          if (contenu !== null) settings.rules.body = contenu;
          if (bouton !== null) settings.rules.buttonLabel = bouton;

          await prisma.guildConfig.update({
            where: { id: interaction.guild.id },
            data: {
              ...(salon ? { rulesChannelId: salon.id } : {}),
              ...(role ? { rulesRoleId: role.id } : {}),
              moduleSettings: JSON.stringify(settings),
            },
          });

          await interaction.reply({
            embeds: [successEmbed('Règlement configuré', 'Les paramètres du règlement interactif ont été enregistrés.')],
            flags: MessageFlags.Ephemeral,
          });
          return;
        }

        const optChannel = interaction.options.getChannel('salon') as TextChannel | null;
        const targetChannel =
          optChannel ??
          (config.rulesChannelId
            ? ((await interaction.guild.channels.fetch(config.rulesChannelId).catch(() => null)) as TextChannel | null)
            : null) ??
          (interaction.channel as TextChannel);

        if (!targetChannel || targetChannel.type !== ChannelType.GuildText) {
          await interaction.reply({ embeds: [errorEmbed('Salon invalide', 'Sélectionnez un salon textuel.')], flags: MessageFlags.Ephemeral });
          return;
        }

        const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
          new ButtonBuilder()
            .setCustomId('reglement:accept')
            .setLabel(settings.rules.buttonLabel || 'J’accepte le règlement')
            .setEmoji('✅')
            .setStyle(ButtonStyle.Success),
        );

        await targetChannel.send({
          embeds: [
            baseEmbed(COLORS.PRIMARY)
              .setTitle(`📜 ${settings.rules.title}`)
              .setDescription(settings.rules.body),
          ],
          components: [row],
        });

        await interaction.reply({
          embeds: [successEmbed('Règlement publié', `Le règlement a été envoyé dans <#${targetChannel.id}>.`)],
          flags: MessageFlags.Ephemeral,
        });
      },
    },
  ],
  buttons: [
    {
      customIdPrefix: 'captcha:start',
      async execute(interaction) {
        if (!interaction.guild) return;
        const config = await getOrCreateGuildConfig(interaction.guild.id, interaction.guild.name);
        const settings = parseModuleSettings(config.moduleSettings).captcha;
        const code = generateCaptchaCode(settings.difficulty);
        const key = `${interaction.guild.id}:${interaction.user.id}`;

        storeCaptchaChallenge(key, {
          code,
          attempts: 0,
          maxAttempts: Math.max(1, settings.maxAttempts),
          failAction: settings.failAction,
          expiresAt: Date.now() + Math.max(30, settings.timeoutSeconds) * 1000,
        });

        const modal = new ModalBuilder()
          .setCustomId('captcha:verify')
          .setTitle(`Vérification : ${code}`);
        modal.addComponents(
          new ActionRowBuilder<TextInputBuilder>().addComponents(
            new TextInputBuilder()
              .setCustomId('code')
              .setLabel(`Recopiez ce code exact : ${code}`)
              .setPlaceholder(code)
              .setStyle(TextInputStyle.Short)
              .setRequired(true)
              .setMaxLength(16),
          ),
        );
        await interaction.showModal(modal);
      },
    },
    {
      customIdPrefix: 'reglement:accept',
      async execute(interaction) {
        if (!interaction.guild) return;
        const config = await prisma.guildConfig.findUnique({ where: { id: interaction.guild.id } });
        if (!config?.rulesRoleId) {
          await interaction.reply({
            embeds: [errorEmbed('Configuration incomplète', 'Aucun rôle de règlement n’est configuré sur ce serveur.')],
            flags: MessageFlags.Ephemeral,
          });
          return;
        }
        const member = await interaction.guild.members.fetch(interaction.user.id).catch(() => null);
        if (!member) return;

        if (member.roles.cache.has(config.rulesRoleId)) {
          await interaction.reply({
            embeds: [infoEmbed('Déjà accepté', 'Vous avez déjà accepté le règlement du serveur.')],
            flags: MessageFlags.Ephemeral,
          });
          return;
        }

        const added = await member.roles
          .add(config.rulesRoleId, 'Acceptation du règlement')
          .then(() => true)
          .catch(() => false);
        if (!added) {
          await interaction.reply({
            embeds: [errorEmbed('Erreur', 'Impossible de vous attribuer le rôle (permissions insuffisantes).')],
            flags: MessageFlags.Ephemeral,
          });
          return;
        }

        await interaction.reply({
          embeds: [successEmbed('Règlement accepté', `Bienvenue ! Le rôle <@&${config.rulesRoleId}> vous a été attribué.`)],
          flags: MessageFlags.Ephemeral,
        });
      },
    },
  ],
  modals: [
    {
      customIdPrefix: 'captcha:verify',
      async execute(interaction) {
        if (!interaction.guild) return;
        const key = `${interaction.guild.id}:${interaction.user.id}`;
        const challenge = captchaChallenges.get(key);

        if (!challenge || Date.now() > challenge.expiresAt) {
          captchaChallenges.delete(key);
          await interaction.reply({
            embeds: [errorEmbed('Captcha expiré', 'Cliquez à nouveau sur **Vérifier mon compte** pour obtenir un nouveau code.')],
            flags: MessageFlags.Ephemeral,
          });
          return;
        }

        const input = interaction.fields.getTextInputValue('code').trim().toUpperCase();
        if (input === challenge.code) {
          captchaChallenges.delete(key);
          const config = await prisma.guildConfig.findUnique({ where: { id: interaction.guild.id } });
          const member = await interaction.guild.members.fetch(interaction.user.id).catch(() => null);
          if (member) {
            if (config?.captchaRoleId) {
              await member.roles.add(config.captchaRoleId, 'Captcha réussi').catch(() => null);
            }
            if (config?.captchaUnverifiedRoleId) {
              await member.roles.remove(config.captchaUnverifiedRoleId, 'Captcha réussi').catch(() => null);
            }
          }
          await interaction.reply({
            embeds: [successEmbed('Vérification réussie !', 'Vous êtes désormais vérifié et avez accès au serveur.')],
            flags: MessageFlags.Ephemeral,
          });
          return;
        }

        challenge.attempts += 1;
        const remaining = challenge.maxAttempts - challenge.attempts;
        if (remaining <= 0) {
          captchaChallenges.delete(key);
          const member = await interaction.guild.members.fetch(interaction.user.id).catch(() => null);
          if (member) {
            if (challenge.failAction === 'KICK' && member.kickable) {
              await member.kick('Échec vérification Captcha (tentatives dépassées)').catch(() => null);
            } else if (member.moderatable) {
              await member.timeout(600_000, 'Échec vérification Captcha').catch(() => null);
            }
          }
          await interaction.reply({
            embeds: [errorEmbed('Échec du captcha', 'Nombre maximal de tentatives atteint. Une mesure de sécurité a été appliquée.')],
            flags: MessageFlags.Ephemeral,
          });
          return;
        }

        await interaction.reply({
          embeds: [errorEmbed('Code incorrect', `Le code saisi ne correspond pas. Il vous reste **${remaining}** essai(s).`)],
          flags: MessageFlags.Ephemeral,
        });
      },
    },
  ],
  events: [
    {
      name: 'guildMemberAdd',
      async execute(_client, member: GuildMember) {
        const config = await prisma.guildConfig.findUnique({ where: { id: member.guild.id } });
        if (!config || !config.modSecurity) return;

        if (config.captchaUnverifiedRoleId) {
          await member.roles.add(config.captchaUnverifiedRoleId, 'En attente de captcha').catch(() => null);
        }

        const automod = parseAutomodConfig(config.automodConfig);
        if (!automod.antiRaid) return;

        const sec = parseModuleSettings(config.moduleSettings).security;
        const threshold = Math.max(3, sec.antiRaidThreshold);
        const windowMs = Math.max(5, sec.antiRaidWindowSeconds) * 1000;

        const isRaid = raidJoinTracker.recordAndCheck(`sec-raid:${member.guild.id}`, threshold, windowMs);
        if (!isRaid) return;

        if (member.kickable) {
          await member.kick('Sécurité Anti-Raid : arrivée massive détectée').catch(() => null);
        }

        const lastAlert = lastRaidAlertAt.get(member.guild.id) ?? 0;
        if (Date.now() - lastAlert > 60_000) {
          lastRaidAlertAt.set(member.guild.id, Date.now());
          await logModerationAction({
            guild: member.guild,
            action: 'AUTOMOD',
            moderatorId: member.client.user.id,
            moderatorTag: 'Sécurité Anti-Raid',
            targetId: member.id,
            targetTag: member.user.tag,
            reason: `Raid détecté (${threshold}+ arrivées en ${sec.antiRaidWindowSeconds}s).`,
            metadata: { rule: 'SECURITY_ANTI_RAID' },
          });

          if (config.logChannelId) {
            const ch = await member.guild.channels.fetch(config.logChannelId).catch(() => null);
            if (ch && ch.type === ChannelType.GuildText && sec.emergencyRoleIds.length > 0) {
              await ch
                .send({
                  content: sec.emergencyRoleIds.map((r) => `<@&${r}>`).join(' '),
                  embeds: [
                    warningEmbed(
                      '🚨 Alerte Anti-Raid',
                      `Une vague d’arrivées suspecte a été détectée (**${threshold}+** membres en **${sec.antiRaidWindowSeconds}s**).`,
                    ),
                  ],
                })
                .catch(() => null);
            }
          }
        }
      },
    },
  ],
};
