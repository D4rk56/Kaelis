import { prisma } from '@bot/database';
import {
  MessageFlags,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  Events,
  ModalBuilder,
  SlashCommandBuilder,
  TextInputBuilder,
  TextInputStyle,
  type Message,
} from 'discord.js';
import type { BotModule } from '../../core/BotClient.js';
import { baseEmbed, COLORS, errorEmbed, infoEmbed, successEmbed } from '../../utils/embeds.js';
import { getOrCreateProfile } from '../../utils/guild.js';
import {
  checkTicTacToeWinner,
  getBingoClue,
  HANGMAN_WORDS,
  isHangmanSolved,
  maskHangmanWord,
  normalizeHangmanChar,
  QUIZ_QUESTIONS,
  resolveRps,
  type Cell,
} from './logic.js';

interface TttState {
  guildId: string | null;
  board: Cell[];
  playerX: string;
  playerO: string;
  turn: 'X' | 'O';
  bet: number;
  rewardMultiplier: number;
}

interface PfcState {
  guildId: string | null;
  userId: string;
  bet: number;
  rewardMultiplier: number;
}

interface QuizState {
  guildId: string | null;
  userId: string;
  answerIndex: number;
  bet: number;
  rewardMultiplier: number;
}

interface HangmanState {
  guildId: string | null;
  userId: string;
  word: string;
  guessed: Set<string>;
  wrongLetters: string[];
  maxErrors: number;
  bet: number;
  rewardMultiplier: number;
}

interface BingoState {
  id: string;
  guildId: string | null;
  channelId: string;
  userId: string;
  target: number;
  max: number;
  mode: 'NORMAL' | 'CHRONO';
  attempts: number;
  bet: number;
  rewardMultiplier: number;
  expiresAt: number;
}

const tttGames = new Map<string, TttState>();
const pfcGames = new Map<string, PfcState>();
const quizGames = new Map<string, QuizState>();
const hangmanGames = new Map<string, HangmanState>();
const bingoGames = new Map<string, BingoState>();

function capMapSize<K, V>(map: Map<K, V>, max = 500): void {
  while (map.size >= max) {
    const firstKey = map.keys().next().value;
    if (firstKey === undefined) break;
    map.delete(firstKey);
  }
}

async function validateAndPlaceBet(options: {
  guildId: string | null;
  userId: string;
  username: string;
  bet: number;
  minBet: number;
  maxBet: number;
  modEconomyEnabled: boolean;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  const { guildId, userId, username, bet, minBet, maxBet, modEconomyEnabled } = options;
  if (bet <= 0) return { ok: true };

  if (!guildId || !modEconomyEnabled) {
    return { ok: false, error: 'Le module Économie doit être activé pour parier des crédits.' };
  }
  if (minBet > 0 && bet < minBet) {
    return { ok: false, error: `La mise minimale configurée est de **${minBet}** crédits.` };
  }
  if (maxBet > 0 && bet > maxBet) {
    return { ok: false, error: `La mise maximale configurée est de **${maxBet}** crédits.` };
  }

  const profile = await getOrCreateProfile(guildId, userId, username);
  const ok = await prisma.$transaction(async (tx) => {
    const res = await tx.userProfile.updateMany({
      where: { id: profile.id, balance: { gte: bet } },
      data: { balance: { decrement: bet } },
    });
    return res.count === 1;
  });

  if (!ok) {
    return { ok: false, error: `Solde insuffisant pour miser **${bet}** crédits.` };
  }

  return { ok: true };
}

async function creditBalance(guildId: string | null, userId: string, amount: number): Promise<void> {
  if (!guildId || amount <= 0) return;
  const profile = await getOrCreateProfile(guildId, userId);
  await prisma.userProfile.update({
    where: { id: profile.id },
    data: { balance: { increment: amount } },
  });
}

function renderTttRows(gameId: string, board: Cell[], disabled = false) {
  const rows: ActionRowBuilder<ButtonBuilder>[] = [];
  for (let r = 0; r < 3; r++) {
    const row = new ActionRowBuilder<ButtonBuilder>();
    for (let c = 0; c < 3; c++) {
      const idx = r * 3 + c;
      const cell = board[idx];
      row.addComponents(
        new ButtonBuilder()
          .setCustomId(`ttt:${gameId}:${idx}`)
          .setLabel(cell === 'X' ? 'X' : cell === 'O' ? 'O' : '\u200b')
          .setStyle(cell === 'X' ? ButtonStyle.Danger : cell === 'O' ? ButtonStyle.Primary : ButtonStyle.Secondary)
          .setDisabled(disabled || cell !== null),
      );
    }
    rows.push(row);
  }
  return rows;
}

function renderHangmanEmbed(state: HangmanState) {
  const masked = maskHangmanWord(state.word, state.guessed);
  return infoEmbed(
    '🪢 Jeu du Pendu',
    [
      `**Mot :** \`${masked}\``,
      `**Erreurs :** ${state.wrongLetters.length} / ${state.maxErrors}`,
      `**Lettres ratées :** ${state.wrongLetters.length ? state.wrongLetters.join(', ') : 'Aucune'}`,
      ...(state.bet > 0 ? [`**Mise :** ${state.bet} crédits`] : []),
    ].join('\n'),
  );
}

export const gamesModule: BotModule = {
  name: 'games',
  commands: [
    {
      category: 'Mini-Jeux',
      data: new SlashCommandBuilder()
        .setName('jeu')
        .setDescription('Lancer un mini-jeu interactif (avec mise optionnelle)')
        .addSubcommand((sub) =>
          sub
            .setName('morpion')
            .setDescription('Affronter un membre au morpion')
            .addUserOption((opt) => opt.setName('adversaire').setDescription('Joueur à défier').setRequired(true))
            .addIntegerOption((opt) => opt.setName('mise').setDescription('Mise en crédits (optionnelle)').setMinValue(1)),
        )
        .addSubcommand((sub) =>
          sub
            .setName('pfc')
            .setDescription('Jouer à Pierre-Feuille-Ciseaux contre le bot')
            .addIntegerOption((opt) => opt.setName('mise').setDescription('Mise en crédits (optionnelle)').setMinValue(1)),
        )
        .addSubcommand((sub) =>
          sub
            .setName('quiz')
            .setDescription('Répondre à une question de culture générale')
            .addIntegerOption((opt) => opt.setName('mise').setDescription('Mise en crédits (optionnelle)').setMinValue(1)),
        )
        .addSubcommand((sub) =>
          sub
            .setName('pendu')
            .setDescription('Deviner un mot secret lettre par lettre')
            .addIntegerOption((opt) => opt.setName('mise').setDescription('Mise en crédits (optionnelle)').setMinValue(1)),
        )
        .addSubcommand((sub) =>
          sub
            .setName('bingo')
            .setDescription('Trouver le nombre secret (Normal ou Chrono avec indices)')
            .addStringOption((opt) =>
              opt
                .setName('mode')
                .setDescription('Mode de jeu')
                .addChoices({ name: 'Normal', value: 'NORMAL' }, { name: 'Chrono (45s + indices)', value: 'CHRONO' }),
            )
            .addIntegerOption((opt) =>
              opt.setName('max').setDescription('Nombre maximal (défaut : 100)').setMinValue(10).setMaxValue(10000),
            )
            .addIntegerOption((opt) => opt.setName('mise').setDescription('Mise en crédits (optionnelle)').setMinValue(1)),
        ),
      async execute(interaction, _client, ctx) {
        const sub = interaction.options.getSubcommand();
        const bet = interaction.options.getInteger('mise') ?? 0;
        const minBet = Number(ctx?.customParams.minBet ?? 10);
        const maxBet = Number(ctx?.customParams.maxBet ?? 5000);
        const rewardMultiplier = Number(ctx?.customParams.rewardMultiplier ?? 2);
        const modEconomyEnabled = ctx?.guildConfig ? ctx.guildConfig.modEconomy : true;

        if (sub === 'morpion') {
          const opponent = interaction.options.getUser('adversaire', true);
          if (opponent.id === interaction.user.id || opponent.bot) {
            await interaction.reply({ embeds: [errorEmbed('Adversaire invalide', 'Choisissez un autre membre.')], flags: MessageFlags.Ephemeral });
            return;
          }

          if (bet > 0) {
            if (!interaction.guildId || !modEconomyEnabled) {
              await interaction.reply({ embeds: [errorEmbed('Économie désactivée', 'Les mises nécessitent le module Économie actif.')], flags: MessageFlags.Ephemeral });
              return;
            }
            if ((minBet > 0 && bet < minBet) || (maxBet > 0 && bet > maxBet)) {
              await interaction.reply({ embeds: [errorEmbed('Mise hors limites', `La mise doit être comprise entre **${minBet}** et **${maxBet}**.`)], flags: MessageFlags.Ephemeral });
              return;
            }
            const p1 = await getOrCreateProfile(interaction.guildId, interaction.user.id, interaction.user.tag);
            const p2 = await getOrCreateProfile(interaction.guildId, opponent.id, opponent.tag);
            const ok = await prisma.$transaction(async (tx) => {
              const d1 = await tx.userProfile.updateMany({ where: { id: p1.id, balance: { gte: bet } }, data: { balance: { decrement: bet } } });
              if (d1.count !== 1) return 'P1';
              const d2 = await tx.userProfile.updateMany({ where: { id: p2.id, balance: { gte: bet } }, data: { balance: { decrement: bet } } });
              if (d2.count !== 1) {
                throw new Error('P2_INSUFFICIENT');
              }
              return 'OK';
            }).catch((err: Error) => (err.message === 'P2_INSUFFICIENT' ? 'P2' : 'ERR'));

            if (ok !== 'OK') {
              await interaction.reply({
                embeds: [
                  errorEmbed(
                    'Solde insuffisant',
                    ok === 'P2'
                      ? `**${opponent.tag}** n’a pas **${bet}** crédits pour suivre cette mise.`
                      : `Vous n’avez pas **${bet}** crédits.`,
                  ),
                ],
                flags: MessageFlags.Ephemeral,
              });
              return;
            }
          }

          const gameId = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
          const state: TttState = {
            guildId: interaction.guildId,
            board: Array(9).fill(null),
            playerX: interaction.user.id,
            playerO: opponent.id,
            turn: 'X',
            bet,
            rewardMultiplier,
          };
          capMapSize(tttGames);
          tttGames.set(gameId, state);

          await interaction.reply({
            embeds: [
              infoEmbed(
                '🎮 Morpion',
                `<@${state.playerX}> (❌) vs <@${state.playerO}> (⭕)${bet > 0 ? `\n💰 **Mise :** ${bet} crédits chacun` : ''}\nC'est au tour de <@${state.playerX}> !`,
              ),
            ],
            components: renderTttRows(gameId, state.board),
          });
          return;
        }

        const betCheck = await validateAndPlaceBet({
          guildId: interaction.guildId,
          userId: interaction.user.id,
          username: interaction.user.tag,
          bet,
          minBet,
          maxBet,
          modEconomyEnabled,
        });
        if (!betCheck.ok) {
          await interaction.reply({ embeds: [errorEmbed('Mise invalide', betCheck.error)], flags: MessageFlags.Ephemeral });
          return;
        }

        if (sub === 'pfc') {
          const gameId = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
          capMapSize(pfcGames);
          pfcGames.set(gameId, { guildId: interaction.guildId, userId: interaction.user.id, bet, rewardMultiplier });

          const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
            new ButtonBuilder().setCustomId(`pfc:${gameId}:pierre`).setLabel('Pierre').setEmoji('🪨').setStyle(ButtonStyle.Secondary),
            new ButtonBuilder().setCustomId(`pfc:${gameId}:feuille`).setLabel('Feuille').setEmoji('📄').setStyle(ButtonStyle.Primary),
            new ButtonBuilder().setCustomId(`pfc:${gameId}:ciseaux`).setLabel('Ciseaux').setEmoji('✂️').setStyle(ButtonStyle.Danger),
          );
          await interaction.reply({
            embeds: [infoEmbed('✊ Pierre-Feuille-Ciseaux', `Faites votre choix !${bet > 0 ? `\n💰 **Mise :** ${bet} crédits` : ''}`)],
            components: [row],
          });
          return;
        }

        if (sub === 'quiz') {
          const q = QUIZ_QUESTIONS[Math.floor(Math.random() * QUIZ_QUESTIONS.length)];
          const qId = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
          capMapSize(quizGames);
          quizGames.set(qId, {
            guildId: interaction.guildId,
            userId: interaction.user.id,
            answerIndex: q.answerIndex,
            bet,
            rewardMultiplier,
          });

          const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
            q.options.map((opt, idx) =>
              new ButtonBuilder().setCustomId(`quiz:${qId}:${idx}`).setLabel(opt).setStyle(ButtonStyle.Primary),
            ),
          );

          await interaction.reply({
            embeds: [
              baseEmbed(COLORS.PRIMARY)
                .setTitle('❓ Quiz Culture Générale')
                .setDescription(`${q.question}${bet > 0 ? `\n\n💰 **Mise :** ${bet} crédits` : ''}`),
            ],
            components: [row],
          });
          return;
        }

        if (sub === 'pendu') {
          const word = HANGMAN_WORDS[Math.floor(Math.random() * HANGMAN_WORDS.length)];
          const gameId = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
          const state: HangmanState = {
            guildId: interaction.guildId,
            userId: interaction.user.id,
            word,
            guessed: new Set<string>(),
            wrongLetters: [],
            maxErrors: 6,
            bet,
            rewardMultiplier,
          };
          capMapSize(hangmanGames);
          hangmanGames.set(gameId, state);

          const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
            new ButtonBuilder().setCustomId(`pendu:guess:${gameId}`).setLabel('Proposer une lettre / mot').setEmoji('🔤').setStyle(ButtonStyle.Primary),
          );

          await interaction.reply({
            embeds: [renderHangmanEmbed(state)],
            components: [row],
          });
          return;
        }

        if (sub === 'bingo') {
          const mode = (interaction.options.getString('mode') as 'NORMAL' | 'CHRONO' | null) ?? 'NORMAL';
          const max = interaction.options.getInteger('max') ?? 100;
          const target = Math.floor(Math.random() * max) + 1;
          const gameId = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
          const durationMs = mode === 'CHRONO' ? 45_000 : 120_000;

          const state: BingoState = {
            id: gameId,
            guildId: interaction.guildId,
            channelId: interaction.channelId,
            userId: interaction.user.id,
            target,
            max,
            mode,
            attempts: 0,
            bet,
            rewardMultiplier,
            expiresAt: Date.now() + durationMs,
          };
          capMapSize(bingoGames);
          bingoGames.set(gameId, state);

          setTimeout(() => {
            const active = bingoGames.get(gameId);
            if (active) {
              bingoGames.delete(gameId);
              void interaction.followUp({
                embeds: [errorEmbed('⏰ Temps écoulé (Bingo)', `Le nombre secret était **${active.target}** !`)],
              }).catch(() => null);
            }
          }, durationMs);

          const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
            new ButtonBuilder().setCustomId(`bingo:guess:${gameId}`).setLabel('Proposer un nombre').setEmoji('🔢').setStyle(ButtonStyle.Primary),
          );

          await interaction.reply({
            embeds: [
              infoEmbed(
                `🎯 Bingo — Mode ${mode === 'CHRONO' ? 'Chrono (45s)' : 'Normal'}`,
                `Devinez le nombre entre **1** et **${max}** !\nTapez directement un nombre dans le salon ou cliquez sur le bouton ci-dessous.${
                  bet > 0 ? `\n💰 **Mise :** ${bet} crédits` : ''
                }`,
              ),
            ],
            components: [row],
          });
        }
      },
    },
  ],
  buttons: [
    {
      customIdPrefix: 'ttt:',
      async execute(interaction) {
        const [, gameId, idxStr] = interaction.customId.split(':');
        const idx = Number(idxStr);
        const state = tttGames.get(gameId);
        if (!state) {
          await interaction.reply({ embeds: [errorEmbed('Partie expirée', 'Relancez `/jeu morpion`.')], flags: MessageFlags.Ephemeral });
          return;
        }
        const currentUserId = state.turn === 'X' ? state.playerX : state.playerO;
        if (interaction.user.id !== currentUserId) {
          await interaction.reply({ embeds: [errorEmbed('Pas votre tour', 'Attendez votre tour !')], flags: MessageFlags.Ephemeral });
          return;
        }
        if (state.board[idx] !== null) return;

        state.board[idx] = state.turn;
        const result = checkTicTacToeWinner(state.board);

        if (result) {
          tttGames.delete(gameId);
          let text: string;
          if (result === 'DRAW') {
            await creditBalance(state.guildId, state.playerX, state.bet);
            await creditBalance(state.guildId, state.playerO, state.bet);
            text = `🤝 **Match nul !**${state.bet > 0 ? ` Les mises (${state.bet}) ont été remboursées.` : ''}`;
          } else {
            const winnerId = result === 'X' ? state.playerX : state.playerO;
            const payout = Math.round(state.bet * state.rewardMultiplier);
            await creditBalance(state.guildId, winnerId, payout);
            text = `🏆 **Victoire de <@${winnerId}> !**${payout > 0 ? `\n💰 Gain : **+${payout}** crédits !` : ''}`;
          }
          await interaction.update({
            embeds: [successEmbed('🎮 Morpion terminé', text)],
            components: renderTttRows(gameId, state.board, true),
          });
          return;
        }

        state.turn = state.turn === 'X' ? 'O' : 'X';
        const nextUserId = state.turn === 'X' ? state.playerX : state.playerO;
        await interaction.update({
          embeds: [
            infoEmbed(
              '🎮 Morpion',
              `<@${state.playerX}> (❌) vs <@${state.playerO}> (⭕)\nC'est au tour de <@${nextUserId}> !`,
            ),
          ],
          components: renderTttRows(gameId, state.board),
        });
      },
    },
    {
      customIdPrefix: 'pfc:',
      async execute(interaction) {
        const parts = interaction.customId.split(':');
        const choices = ['pierre', 'feuille', 'ciseaux'] as const;
        // Support both `pfc:<gameId>:<choice>` and legacy `pfc:<choice>`
        const isLegacy = parts.length === 2;
        const gameId = isLegacy ? '' : parts[1];
        const userChoice = (isLegacy ? parts[1] : parts[2]) as (typeof choices)[number];
        const state = gameId ? pfcGames.get(gameId) : undefined;

        if (state && state.userId !== interaction.user.id) {
          await interaction.reply({ embeds: [errorEmbed('Partie privée', 'Ce jeu appartient à un autre joueur.')], flags: MessageFlags.Ephemeral });
          return;
        }
        if (gameId) pfcGames.delete(gameId);

        const botChoice = choices[Math.floor(Math.random() * choices.length)];
        const result = resolveRps(userChoice, botChoice);

        let payoutMsg = '';
        if (state && state.bet > 0) {
          if (result === 'A') {
            const payout = Math.round(state.bet * state.rewardMultiplier);
            await creditBalance(state.guildId, state.userId, payout);
            payoutMsg = `\n💰 Gain : **+${payout}** crédits !`;
          } else if (result === 'DRAW') {
            await creditBalance(state.guildId, state.userId, state.bet);
            payoutMsg = `\n💰 Mise remboursée (**${state.bet}** crédits).`;
          }
        }

        const label =
          result === 'DRAW'
            ? '🤝 Égalité !'
            : result === 'A'
              ? '🎉 Vous avez gagné !'
              : '😔 Le bot a gagné !';

        await interaction.update({
          embeds: [
            infoEmbed(
              '✊ Pierre-Feuille-Ciseaux',
              `Vous : **${userChoice}** • Bot : **${botChoice}**\n\n${label}${payoutMsg}`,
            ),
          ],
          components: [],
        });
      },
    },
    {
      customIdPrefix: 'quiz:',
      async execute(interaction) {
        const [, qId, idxStr] = interaction.customId.split(':');
        const state = quizGames.get(qId);
        if (!state) {
          await interaction.reply({ embeds: [errorEmbed('Quiz terminé', 'Cette question a déjà reçu une réponse.')], flags: MessageFlags.Ephemeral });
          return;
        }
        if (state.bet > 0 && state.userId !== interaction.user.id) {
          await interaction.reply({ embeds: [errorEmbed('Partie privée', 'Ce quiz avec mise appartient à son lanceur.')], flags: MessageFlags.Ephemeral });
          return;
        }
        quizGames.delete(qId);
        const correct = Number(idxStr) === state.answerIndex;

        let rewardText = '';
        if (correct && interaction.guild) {
          const payout = state.bet > 0 ? Math.round(state.bet * state.rewardMultiplier) : 50;
          const profile = await getOrCreateProfile(interaction.guild.id, interaction.user.id, interaction.user.tag);
          await prisma.userProfile.update({
            where: { id: profile.id },
            data: { balance: { increment: payout }, xp: { increment: 30 } },
          });
          rewardText = ` remporte **+${payout} crédits** et **+30 XP** !`;
        }

        await interaction.update({
          embeds: [
            correct
              ? successEmbed('Bonne réponse !', `<@${interaction.user.id}>${rewardText || ' a trouvé la bonne réponse !'}`)
              : errorEmbed('Mauvaise réponse', `<@${interaction.user.id}> s’est trompé !`),
          ],
          components: [],
        });
      },
    },
    {
      customIdPrefix: 'pendu:guess:',
      async execute(interaction) {
        const gameId = interaction.customId.split(':')[2];
        const state = hangmanGames.get(gameId);
        if (!state) {
          await interaction.reply({ embeds: [errorEmbed('Partie terminée', 'Relancez `/jeu pendu`.')], flags: MessageFlags.Ephemeral });
          return;
        }
        if (state.userId !== interaction.user.id) {
          await interaction.reply({ embeds: [errorEmbed('Partie privée', 'Ce pendu appartient à un autre joueur.')], flags: MessageFlags.Ephemeral });
          return;
        }

        const modal = new ModalBuilder().setCustomId(`pendu:modal:${gameId}`).setTitle('Proposer une lettre ou le mot');
        modal.addComponents(
          new ActionRowBuilder<TextInputBuilder>().addComponents(
            new TextInputBuilder()
              .setCustomId('guess')
              .setLabel('Une lettre (A-Z) ou le mot complet')
              .setStyle(TextInputStyle.Short)
              .setRequired(true)
              .setMaxLength(32),
          ),
        );
        await interaction.showModal(modal);
      },
    },
    {
      customIdPrefix: 'bingo:guess:',
      async execute(interaction) {
        const gameId = interaction.customId.split(':')[2];
        const state = bingoGames.get(gameId);
        if (!state || Date.now() > state.expiresAt) {
          bingoGames.delete(gameId);
          await interaction.reply({ embeds: [errorEmbed('Bingo terminé', 'La partie de bingo est terminée.')], flags: MessageFlags.Ephemeral });
          return;
        }

        const modal = new ModalBuilder().setCustomId(`bingo:modal:${gameId}`).setTitle(`Bingo (1 à ${state.max})`);
        modal.addComponents(
          new ActionRowBuilder<TextInputBuilder>().addComponents(
            new TextInputBuilder()
              .setCustomId('number')
              .setLabel(`Nombre entre 1 et ${state.max}`)
              .setStyle(TextInputStyle.Short)
              .setRequired(true)
              .setMaxLength(6),
          ),
        );
        await interaction.showModal(modal);
      },
    },
  ],
  modals: [
    {
      customIdPrefix: 'pendu:modal:',
      async execute(interaction) {
        const gameId = interaction.customId.split(':')[2];
        const state = hangmanGames.get(gameId);
        if (!state) {
          await interaction.reply({ embeds: [errorEmbed('Partie expirée', 'Relancez `/jeu pendu`.')], flags: MessageFlags.Ephemeral });
          return;
        }

        const raw = normalizeHangmanChar(interaction.fields.getTextInputValue('guess'));
        if (!raw) {
          await interaction.reply({ embeds: [errorEmbed('Entrée invalide', 'Entrez une lettre (A-Z) ou un mot.')], flags: MessageFlags.Ephemeral });
          return;
        }

        let won = false;
        let lost = false;

        if (raw.length > 1) {
          if (raw === state.word) {
            for (const ch of state.word) state.guessed.add(ch);
            won = true;
          } else {
            state.wrongLetters.push(raw);
            if (state.wrongLetters.length >= state.maxErrors) lost = true;
          }
        } else {
          if (state.guessed.has(raw) || state.wrongLetters.includes(raw)) {
            await interaction.reply({ embeds: [errorEmbed('Déjà proposé', `La lettre \`${raw}\` a déjà été essayée.`)], flags: MessageFlags.Ephemeral });
            return;
          }
          if (state.word.includes(raw)) {
            state.guessed.add(raw);
            if (isHangmanSolved(state.word, state.guessed)) won = true;
          } else {
            state.wrongLetters.push(raw);
            if (state.wrongLetters.length >= state.maxErrors) lost = true;
          }
        }

        if (won) {
          hangmanGames.delete(gameId);
          const payout = state.bet > 0 ? Math.round(state.bet * state.rewardMultiplier) : 40;
          await creditBalance(state.guildId, state.userId, payout);
          await interaction.reply({
            embeds: [
              successEmbed(
                '🎉 Pendu gagné !',
                `Bravo <@${state.userId}> ! Le mot était **${state.word}**.\n💰 Gain : **+${payout}** crédits !`,
              ),
            ],
          });
          return;
        }

        if (lost) {
          hangmanGames.delete(gameId);
          await interaction.reply({
            embeds: [errorEmbed('💀 Pendu perdu', `Dommage ! Le mot secret était **${state.word}**.`)],
          });
          return;
        }

        const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
          new ButtonBuilder().setCustomId(`pendu:guess:${gameId}`).setLabel('Proposer une lettre / mot').setEmoji('🔤').setStyle(ButtonStyle.Primary),
        );
        await interaction.reply({ embeds: [renderHangmanEmbed(state)], components: [row] });
      },
    },
    {
      customIdPrefix: 'bingo:modal:',
      async execute(interaction) {
        const gameId = interaction.customId.split(':')[2];
        const state = bingoGames.get(gameId);
        if (!state || Date.now() > state.expiresAt) {
          bingoGames.delete(gameId);
          await interaction.reply({ embeds: [errorEmbed('Bingo terminé', 'Cette partie est terminée.')], flags: MessageFlags.Ephemeral });
          return;
        }

        const guess = Number.parseInt(interaction.fields.getTextInputValue('number').trim(), 10);
        if (!Number.isInteger(guess) || guess < 1 || guess > state.max) {
          await interaction.reply({ embeds: [errorEmbed('Nombre invalide', `Entrez un entier entre 1 et ${state.max}.`)], flags: MessageFlags.Ephemeral });
          return;
        }

        state.attempts += 1;
        if (guess === state.target) {
          bingoGames.delete(gameId);
          const payout = state.bet > 0 ? Math.round(state.bet * state.rewardMultiplier) : 50;
          await creditBalance(state.guildId, interaction.user.id, payout);
          await interaction.reply({
            embeds: [
              successEmbed(
                '🎯 BINGO !',
                `<@${interaction.user.id}> a trouvé le nombre secret **${state.target}** en **${state.attempts}** essai(s) !\n💰 Gain : **+${payout}** crédits !`,
              ),
            ],
          });
          return;
        }

        const clue = getBingoClue(guess, state.target, state.mode);
        await interaction.reply({
          embeds: [infoEmbed(`🎯 Essai : ${guess}`, clue)],
          flags: MessageFlags.Ephemeral,
        });
      },
    },
  ],
  events: [
    {
      name: Events.MessageCreate,
      async execute(_client, message: Message) {
        if (!message.guild || message.author.bot) return;
        const val = Number.parseInt(message.content.trim(), 10);
        if (!Number.isInteger(val)) return;

        for (const [gameId, state] of bingoGames.entries()) {
          if (state.channelId !== message.channelId) continue;
          if (Date.now() > state.expiresAt) {
            bingoGames.delete(gameId);
            continue;
          }
          if (val < 1 || val > state.max) continue;

          const guildConfig = await prisma.guildConfig.findUnique({
            where: { id: message.guild.id },
            select: { modGames: true },
          });
          if (guildConfig && !guildConfig.modGames) return;

          state.attempts += 1;
          if (val === state.target) {
            bingoGames.delete(gameId);
            const payout = state.bet > 0 ? Math.round(state.bet * state.rewardMultiplier) : 50;
            await creditBalance(state.guildId, message.author.id, payout);
            await message.reply({
              embeds: [
                successEmbed(
                  '🎯 BINGO !',
                  `<@${message.author.id}> a trouvé le nombre secret **${state.target}** en **${state.attempts}** essai(s) !\n💰 Gain : **+${payout}** crédits !`,
                ),
              ],
            });
          } else {
            const clue = getBingoClue(val, state.target, state.mode);
            await message.reply({ embeds: [infoEmbed(`🎯 ${val}`, clue)] }).catch(() => null);
          }
          return;
        }
      },
    },
  ],
};
