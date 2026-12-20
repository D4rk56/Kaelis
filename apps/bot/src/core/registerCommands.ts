import { REST, Routes, type RESTPostAPIApplicationCommandsJSONBody } from 'discord.js';
import type { BotClient } from './BotClient.js';

export function buildCommandsPayload(client: BotClient): RESTPostAPIApplicationCommandsJSONBody[] {
  return [
    ...[...client.commands.values()].map((c) => c.data.toJSON()),
    ...[...client.contextMenus.values()].map((c) => c.data.toJSON()),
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

  let targetGuildIds = (options.guildIds ?? []).map((id) => id.trim()).filter(Boolean);

  if (targetGuildIds.length === 0) {
    const guilds = (await rest.get(Routes.userGuilds())) as Array<{ id: string }>;
    targetGuildIds = guilds.map((g) => g.id);
  }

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

  await rest.put(Routes.applicationCommands(clientId), { body });
  return {
    scope: 'global',
    guildIds: [],
    commandCount: body.length,
  };
}
