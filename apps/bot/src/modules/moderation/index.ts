import type { BotModule } from '../../core/BotClient.js';
import { moderationCommands } from './sanctions.js';
import { messageMoveCommands, messageMoveContextMenus, messageMoveSelectMenus } from './messageMove.js';
import { voiceMoveCommands, voiceMoveContextMenus, voiceMoveSelectMenus } from './voiceMove.js';

export const moderationModule: BotModule = {
  name: 'moderation',
  commands: [...moderationCommands, ...voiceMoveCommands, ...messageMoveCommands],
  contextMenus: [...voiceMoveContextMenus, ...messageMoveContextMenus],
  selectMenus: [...voiceMoveSelectMenus, ...messageMoveSelectMenus],
};
