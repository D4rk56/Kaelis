import type { BotModule } from '../core/BotClient.js';
import { automodModule } from './automod/index.js';
import { communityModule } from './community/index.js';
import { economyModule } from './economy/index.js';
import { extraModules } from './extraModules.js';
import { gamesModule } from './games/index.js';
import { levelsModule } from './levels/index.js';
import { moderationModule } from './moderation/index.js';
import { tempVoiceModule } from './tempvoice/index.js';
import { ticketsModule } from './tickets/index.js';
import { welcomeModule } from './welcome/index.js';

export const allModules: BotModule[] = [
  moderationModule,
  automodModule,
  levelsModule,
  economyModule,
  ticketsModule,
  welcomeModule,
  communityModule,
  tempVoiceModule,
  gamesModule,
  ...extraModules,
];
