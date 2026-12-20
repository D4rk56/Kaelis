import {
  ApplicationIntegrationType,
  InteractionContextType,
  REST,
  Routes,
  type RESTPostAPIApplicationCommandsJSONBody,
} from 'discord.js';
import type { BotClient } from './BotClient.js';
import { applyCommandLocalizations } from './i18n.js';

function normalizeCommandPayload(
  raw: RESTPostAPIApplicationCommandsJSONBody,
): RESTPostAPIApplicationCommandsJSONBody {
  const withDefaults: RESTPostAPIApplicationCommandsJSONBody = {
    ...raw,
    contexts: raw.contexts ?? [InteractionContextType.Guild],
    integration_types: raw.integration_types ?? [ApplicationIntegrationType.GuildInstall],
  };
  return applyCommandLocalizations(withDefaults);
}

export function buildCommandsPayload(client: BotClient): RESTPostAPIApplicationCommandsJSONBody[] {
  return [
    ...[...client.commands.values()].map((c) => normalizeCommandPayload(c.data.toJSON())),
    ...[...client.contextMenus.values()].map((c) => normalizeCommandPayload(c.data.toJSON())),
  ];
}

export interface SyncCommandsOptions {
  token: string;
  clientId: string;
  body: RESTPostAPIApplicationCommandsJSONBody[];
  guildIds?: string[];
}

export interface SyncCommandsResult {
  scope: 'guild' | 'global';
  guildIds: string[];
  commandCount: number;
}

export async function syncSlashCommands(options: SyncCommandsOptions): Promise<SyncCommandsResult> {
  const { token, clientId, body } = options;
  const rest = new REST({ version: '10' }).setToken(token);

  const targetGuildIds = (options.guildIds ?? []).map((id) => id.trim()).filter(Boolean);

  if (targetGuildIds.length > 0) {
    for (const guildId of targetGuildIds) {
      await rest.put(Routes.applicationGuildCommands(clientId, guildId), { body });
    }
    return {
      scope: 'guild',
      guildIds: targetGuildIds,
      commandCount: body.length,
    };
  }

  // Global deployment when DISCORD_GUILD_ID is unset (avoids per-guild PUT loops and duplicates)
  await rest.put(Routes.applicationCommands(clientId), { body });
  return {
    scope: 'global',
    guildIds: [],
    commandCount: body.length,
  };
}
