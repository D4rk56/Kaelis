import { describe, expect, it } from 'vitest';
import { DEFAULT_AUTOMOD_CONFIG } from '@bot/database';
import { BotClient } from './core/BotClient.js';
import { buildCommandsPayload } from './core/registerCommands.js';
import { allModules } from './modules/index.js';
import { evaluateMessageRules, SpamTracker } from './modules/automod/rules.js';
import { checkTicTacToeWinner, resolveRps } from './modules/games/logic.js';
import { levelFromTotalXp, xpForLevel } from './modules/levels/xp.js';

describe('Système de niveaux (XP)', () => {
  it('calcule correctement le niveau 0 et la progression', () => {
    const res = levelFromTotalXp(0);
    expect(res.level).toBe(0);
    expect(res.currentLevelXp).toBe(0);
    expect(res.nextLevelXp).toBe(xpForLevel(1));
  });

  it('monte de niveau lorsque le seuil est atteint', () => {
    const threshold = xpForLevel(1);
    const res = levelFromTotalXp(threshold + 20);
    expect(res.level).toBe(1);
    expect(res.currentLevelXp).toBe(20);
  });
});

describe('Auto-modération', () => {
  it('détecte les invitations Discord', () => {
    const res = evaluateMessageRules('Rejoignez https://discord.gg/monserveur !', 0, DEFAULT_AUTOMOD_CONFIG);
    expect(res?.rule).toBe('ANTI_INVITES');
  });

  it('détecte les mentions excessives', () => {
    const res = evaluateMessageRules('Salut à tous', 8, DEFAULT_AUTOMOD_CONFIG);
    expect(res?.rule).toBe('ANTI_MENTIONS');
  });

  it('détecte les majuscules abusives', () => {
    const res = evaluateMessageRules('CECI EST UN MESSAGE EN MAJUSCULES', 0, DEFAULT_AUTOMOD_CONFIG);
    expect(res?.rule).toBe('ANTI_CAPS');
  });

  it('détecte le spam via SpamTracker', () => {
    const tracker = new SpamTracker();
    expect(tracker.check('u1', 3, 5000, 1000)).toBe(false);
    expect(tracker.check('u1', 3, 5000, 1500)).toBe(false);
    expect(tracker.check('u1', 3, 5000, 2000)).toBe(true);
  });
});

describe('Mini-jeux', () => {
  it('détecte une victoire au morpion', () => {
    expect(checkTicTacToeWinner(['X', 'X', 'X', null, 'O', null, 'O', null, null])).toBe('X');
  });

  it('détecte un match nul au morpion', () => {
    expect(checkTicTacToeWinner(['X', 'O', 'X', 'X', 'O', 'O', 'O', 'X', 'X'])).toBe('DRAW');
  });

  it('résout correctement Pierre-Feuille-Ciseaux', () => {
    expect(resolveRps('pierre', 'ciseaux')).toBe('A');
    expect(resolveRps('pierre', 'feuille')).toBe('B');
    expect(resolveRps('feuille', 'feuille')).toBe('DRAW');
  });
});

describe('Enregistrement des commandes slash', () => {
  it('charge /aide et sérialise toutes les commandes sans erreur', () => {
    const client = new BotClient();
    for (const mod of allModules) {
      client.registerModule(mod);
    }

    expect(client.commands.has('aide')).toBe(true);

    const payload = buildCommandsPayload(client);
    expect(payload.length).toBe(client.commands.size + client.contextMenus.size);
    expect(payload.some((cmd) => cmd.name === 'aide')).toBe(true);
  });
});
