import { prisma } from '@bot/database';
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  SlashCommandBuilder,
} from 'discord.js';
import type { BotModule } from '../../core/BotClient.js';
import { baseEmbed, COLORS, errorEmbed, infoEmbed, successEmbed } from '../../utils/embeds.js';
import { getOrCreateProfile } from '../../utils/guild.js';
import { checkTicTacToeWinner, QUIZ_QUESTIONS, resolveRps, type Cell } from './logic.js';

interface TttState {
  board: Cell[];
  playerX: string;
  playerO: string;
  turn: 'X' | 'O';
}

const tttGames = new Map<string, TttState>();
const quizAnswers = new Map<string, number>();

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

export const gamesModule: BotModule = {
  name: 'games',
  commands: [
    {
      category: 'Mini-Jeux',
      data: new SlashCommandBuilder()
        .setName('jeu')
        .setDescription('Lancer un mini-jeu interactif')
        .addSubcommand((sub) =>
          sub
            .setName('morpion')
            .setDescription('Affronter un membre au morpion')
            .addUserOption((opt) => opt.setName('adversaire').setDescription('Joueur à défier').setRequired(true)),
        )
        .addSubcommand((sub) =>
          sub
            .setName('pfc')
            .setDescription('Jouer à Pierre-Feuille-Ciseaux contre le bot'),
        )
        .addSubcommand((sub) =>
          sub
            .setName('quiz')
            .setDescription('Répondre à une question de culture générale pour gagner des crédits'),
        ),
      async execute(interaction) {
        const sub = interaction.options.getSubcommand();

        if (sub === 'morpion') {
          const opponent = interaction.options.getUser('adversaire', true);
          if (opponent.id === interaction.user.id || opponent.bot) {
            await interaction.reply({ embeds: [errorEmbed('Adversaire invalide', 'Choisissez un autre membre.')], ephemeral: true });
            return;
          }
          const gameId = `${Date.now()}`;
          const state: TttState = {
            board: Array(9).fill(null),
            playerX: interaction.user.id,
            playerO: opponent.id,
            turn: 'X',
          };
          tttGames.set(gameId, state);

          await interaction.reply({
            embeds: [
              infoEmbed(
                '🎮 Morpion',
                `<@${state.playerX}> (❌) vs <@${state.playerO}> (⭕)\nC'est au tour de <@${state.playerX}> !`,
              ),
            ],
            components: renderTttRows(gameId, state.board),
          });
          return;
        }

        if (sub === 'pfc') {
          const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
            new ButtonBuilder().setCustomId('pfc:pierre').setLabel('Pierre').setEmoji('🪨').setStyle(ButtonStyle.Secondary),
            new ButtonBuilder().setCustomId('pfc:feuille').setLabel('Feuille').setEmoji('📄').setStyle(ButtonStyle.Primary),
            new ButtonBuilder().setCustomId('pfc:ciseaux').setLabel('Ciseaux').setEmoji('✂️').setStyle(ButtonStyle.Danger),
          );
          await interaction.reply({
            embeds: [infoEmbed('✊ Pierre-Feuille-Ciseaux', 'Faites votre choix !')],
            components: [row],
          });
          return;
        }

        if (sub === 'quiz') {
          const q = QUIZ_QUESTIONS[Math.floor(Math.random() * QUIZ_QUESTIONS.length)];
          const qId = `${Date.now()}`;
          quizAnswers.set(qId, q.answerIndex);

          const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
            q.options.map((opt, idx) =>
              new ButtonBuilder().setCustomId(`quiz:${qId}:${idx}`).setLabel(opt).setStyle(ButtonStyle.Primary),
            ),
          );

          await interaction.reply({
            embeds: [baseEmbed(COLORS.PRIMARY).setTitle('❓ Quiz Culture Générale').setDescription(q.question)],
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
          await interaction.reply({ embeds: [errorEmbed('Partie expirée', 'Relancez `/jeu morpion`.')], ephemeral: true });
          return;
        }
        const currentUserId = state.turn === 'X' ? state.playerX : state.playerO;
        if (interaction.user.id !== currentUserId) {
          await interaction.reply({ embeds: [errorEmbed('Pas votre tour', 'Attendez votre tour !')], ephemeral: true });
          return;
        }
        if (state.board[idx] !== null) return;

        state.board[idx] = state.turn;
        const result = checkTicTacToeWinner(state.board);

        if (result) {
          tttGames.delete(gameId);
          const text =
            result === 'DRAW'
              ? '🤝 **Match nul !** Bien joué à tous les deux.'
              : `🏆 **Victoire de <@${result === 'X' ? state.playerX : state.playerO}> !**`;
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
        const choices = ['pierre', 'feuille', 'ciseaux'] as const;
        const userChoice = interaction.customId.split(':')[1] as (typeof choices)[number];
        const botChoice = choices[Math.floor(Math.random() * choices.length)];
        const result = resolveRps(userChoice, botChoice);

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
              `Vous : **${userChoice}** • Bot : **${botChoice}**\n\n${label}`,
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
        const answer = quizAnswers.get(qId);
        if (answer === undefined) {
          await interaction.reply({ embeds: [errorEmbed('Quiz terminé', 'Cette question a déjà reçu une réponse.')], ephemeral: true });
          return;
        }
        quizAnswers.delete(qId);
        const correct = Number(idxStr) === answer;

        if (correct && interaction.guild) {
          const profile = await getOrCreateProfile(interaction.guild.id, interaction.user.id, interaction.user.tag);
          await prisma.userProfile.update({
            where: { id: profile.id },
            data: { balance: { increment: 50 }, xp: { increment: 30 } },
          });
        }

        await interaction.update({
          embeds: [
            correct
              ? successEmbed('Bonne réponse !', `<@${interaction.user.id}> remporte **+50 crédits** et **+30 XP** !`)
              : errorEmbed('Mauvaise réponse', `<@${interaction.user.id}> s’est trompé !`),
          ],
          components: [],
        });
      },
    },
  ],
};
