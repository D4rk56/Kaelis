import type {
  AutomodConfig,
  CachedChannelInfo,
  CachedRoleInfo,
  CommandDefinitionMeta,
  EmbedTemplateConfig,
  GuildCommandConfigView,
  LogEventKey,
  ModuleDefinition,
  ModuleKey,
  ModuleSettings,
} from '@bot/database/catalog';

export class ApiError extends Error {
  status: number;
  code?: string;
  details?: unknown;

  constructor(status: number, message: string, code?: string, details?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

async function apiRequest<T>(url: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers);
  if (init?.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (!headers.has('Accept')) {
    headers.set('Accept', 'application/json');
  }

  const res = await fetch(url, {
    ...init,
    headers,
    credentials: 'include',
  });

  const contentType = res.headers.get('content-type') ?? '';
  let payload: unknown = null;
  if (contentType.includes('application/json')) {
    payload = await res.json().catch(() => null);
  } else {
    const text = await res.text().catch(() => '');
    payload = text ? { error: text } : null;
  }

  if (!res.ok) {
    const errObj = payload && typeof payload === 'object' ? (payload as Record<string, unknown>) : null;
    const msg =
      (typeof errObj?.error === 'string' && errObj.error) ||
      (typeof errObj?.message === 'string' && errObj.message) ||
      `Erreur HTTP ${res.status}`;
    const code = typeof errObj?.code === 'string' ? errObj.code : undefined;
    throw new ApiError(res.status, msg, code, payload);
  }

  return payload as T;
}

export interface AuthUser {
  id: string;
  username: string;
  globalName: string | null;
  avatar: string | null;
}

export interface AuthMeResponse {
  authenticated: boolean;
  user: AuthUser;
}

export interface GuildSummary {
  id: string;
  name: string | null;
  icon: string | null;
  owner?: boolean;
  permissions?: string;
  botInstalled?: boolean;
  modModeration?: boolean;
  modAutomod?: boolean;
  modLevels?: boolean;
  modEconomy?: boolean;
  modTickets?: boolean;
}

export interface GuildConfigView {
  id: string;
  name: string | null;
  icon: string | null;
  botInstalled: boolean;
  cachedRoles: string;
  cachedChannels: string;
  cachedRolesParsed: CachedRoleInfo[];
  cachedChannelsParsed: CachedChannelInfo[];

  modModeration: boolean;
  modAutomod: boolean;
  modLevels: boolean;
  modEconomy: boolean;
  modTickets: boolean;
  modWelcome: boolean;
  modGiveaways: boolean;
  modSuggestions: boolean;
  modBirthdays: boolean;
  modTempVoice: boolean;
  modGames: boolean;
  modSecurity: boolean;
  modReports: boolean;
  modCommunication: boolean;
  modRoles: boolean;
  modLogs: boolean;
  modUtilities: boolean;
  modEngagement: boolean;

  logChannelId: string | null;
  welcomeChannelId: string | null;
  goodbyeChannelId: string | null;
  suggestionChannelId: string | null;
  birthdayChannelId: string | null;
  tempVoiceCreatorId: string | null;
  tempVoiceCategoryId: string | null;
  ticketCategoryId: string | null;
  ticketLogChannelId: string | null;
  reportChannelId: string | null;
  captchaChannelId: string | null;
  captchaRoleId: string | null;
  captchaUnverifiedRoleId: string | null;
  rulesChannelId: string | null;
  rulesRoleId: string | null;
  levelUpChannelId: string | null;
  starboardChannelId: string | null;

  welcomeMessage: string;
  goodbyeMessage: string;
  autoRoleIds: string;
  staffRoleIds: string;
  autoRoleIdsParsed: string[];
  staffRoleIdsParsed: string[];

  automodConfig: string;
  automodConfigParsed: AutomodConfig;

  currencySymbol: string;
  currencyName: string;
  xpPerMessageMin: number;
  xpPerMessageMax: number;
  xpPerVoiceMinute: number;
  levelMultiplier: number;
  xpCooldownSeconds: number;
  dailyBaseReward: number;
  dailyStreakBonus: number;
  workMinReward: number;
  workMaxReward: number;
  workCooldownSeconds: number;

  starboardThreshold: number;
  starboardEmoji: string;
  logColor: string;
  logIgnoredChannels: string;
  logIgnoredChannelsParsed: string[];
  logEnabledEvents: string;
  logEnabledEventsParsed: Record<LogEventKey, boolean>;
  moduleSettings: string;
  moduleSettingsParsed: ModuleSettings;
}

export interface GuildConfigResponse {
  config: GuildConfigView;
  modules: ModuleDefinition[];
  catalog: CommandDefinitionMeta[];
}

export type GuildConfigPatch = Partial<
  Record<ModuleKey, boolean> & {
    logChannelId: string | null;
    welcomeChannelId: string | null;
    goodbyeChannelId: string | null;
    suggestionChannelId: string | null;
    birthdayChannelId: string | null;
    tempVoiceCreatorId: string | null;
    tempVoiceCategoryId: string | null;
    ticketCategoryId: string | null;
    ticketLogChannelId: string | null;
    reportChannelId: string | null;
    captchaChannelId: string | null;
    captchaRoleId: string | null;
    captchaUnverifiedRoleId: string | null;
    rulesChannelId: string | null;
    rulesRoleId: string | null;
    levelUpChannelId: string | null;
    starboardChannelId: string | null;
    welcomeMessage: string;
    goodbyeMessage: string;
    autoRoleIds: string[];
    staffRoleIds: string[];
    automodConfig: AutomodConfig;
    currencySymbol: string;
    currencyName: string;
    xpPerMessageMin: number;
    xpPerMessageMax: number;
    xpPerVoiceMinute: number;
    levelMultiplier: number;
    xpCooldownSeconds: number;
    dailyBaseReward: number;
    dailyStreakBonus: number;
    workMinReward: number;
    workMaxReward: number;
    workCooldownSeconds: number;
    starboardThreshold: number;
    starboardEmoji: string;
    logColor: string;
    logIgnoredChannels: string[];
    logEnabledEvents: Record<LogEventKey, boolean>;
    moduleSettings: ModuleSettings;
  }
>;

export interface CommandConfigUpdateInput {
  enabled?: boolean;
  allowedRoleIds?: string[];
  blockedRoleIds?: string[];
  allowedChannelIds?: string[];
  blockedChannelIds?: string[];
  cooldownSeconds?: number;
  customParams?: Record<string, number | boolean | string>;
  customEmbed?: EmbedTemplateConfig | null;
}

export interface BulkCommandsPatchInput {
  action: 'enable' | 'disable' | 'reset';
  category?: string;
  commandNames?: string[];
}

export interface CustomCommandItem {
  id: string;
  guildId: string;
  name: string;
  description: string;
  response: string;
  embedTitle: string | null;
  embedColor: string | null;
  allowedRoleIds: string;
  allowedChannelIds: string;
  hiddenFromHelp: boolean;
  ephemeral: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CustomCommandInput {
  name: string;
  description: string;
  response: string;
  embedTitle?: string | null;
  embedColor?: string | null;
  allowedRoleIds?: string[];
  allowedChannelIds?: string[];
  hiddenFromHelp?: boolean;
  ephemeral?: boolean;
}

export interface SnippetItem {
  id: string;
  guildId: string;
  name: string;
  title: string | null;
  content: string;
  embedColor: string | null;
  authorId: string;
  createdAt: string;
  updatedAt: string;
}

export interface SnippetInput {
  name: string;
  title?: string | null;
  content: string;
  embedColor?: string | null;
}

export interface ShopItemRow {
  id: string;
  guildId: string;
  name: string;
  description: string;
  price: number;
  roleId: string | null;
  stock: number;
  createdAt: string;
}

export interface ShopItemInput {
  name: string;
  description?: string;
  price: number;
  roleId?: string | null;
  stock?: number;
}

export interface LevelRewardItem {
  id: string;
  guildId: string;
  level: number;
  roleId: string;
}

export interface ReportItem {
  id: string;
  guildId: string;
  reporterId: string;
  reporterTag: string;
  targetType: string;
  targetUserId: string;
  targetUserTag: string;
  targetMessageId: string | null;
  channelId: string | null;
  source: string | null;
  reason: string;
  evidenceUrl: string | null;
  status: 'OPEN' | 'CLAIMED' | 'RESOLVED' | 'DISMISSED' | string;
  claimedById: string | null;
  claimedByTag: string | null;
  reportMessageId: string | null;
  createdAt: string;
  resolvedAt: string | null;
}

export interface LogItem {
  id: string;
  action: string;
  moderatorId: string;
  moderatorTag: string;
  targetId?: string | null;
  targetTag: string | null;
  channelId?: string | null;
  reason: string | null;
  createdAt: string;
}

export interface LogsResponse {
  logs: LogItem[];
  total: number;
  page: number;
  totalPages: number;
}

export interface ModeratorStat {
  moderatorId: string;
  moderatorTag: string;
  total: number;
  byAction: Record<string, number>;
  ticketsClosed: number;
  movesCount: number;
}

export interface StatsResponse {
  range: string;
  totalActions: number;
  moderators: ModeratorStat[];
  totalsByAction: Record<string, number>;
  dailySeries: Array<{
    date: string;
    total: number;
    sanctions: number;
    moves: number;
    tickets: number;
  }>;
}

export interface TicketRow {
  id: string;
  channelId: string;
  creatorId?: string;
  creatorTag: string;
  claimedById?: string | null;
  claimedTag: string | null;
  category: string;
  status: string;
  transcript: string;
  createdAt: string;
  closedAt?: string | null;
}

// Auth
export function fetchAuthMe(): Promise<AuthMeResponse> {
  return apiRequest<AuthMeResponse>('/auth/me');
}

export function logout(): Promise<{ ok: boolean }> {
  return apiRequest<{ ok: boolean }>('/auth/logout', { method: 'POST' });
}

// Guilds & Config
export function fetchGuilds(): Promise<{ guilds: GuildSummary[]; demoMode?: boolean }> {
  return apiRequest<{ guilds: GuildSummary[]; demoMode?: boolean }>('/api/guilds');
}

export function fetchGuildConfig(guildId: string): Promise<GuildConfigResponse> {
  return apiRequest<GuildConfigResponse>(`/api/guilds/${encodeURIComponent(guildId)}/config`);
}

export function patchGuildConfig(guildId: string, patch: GuildConfigPatch): Promise<GuildConfigResponse> {
  return apiRequest<GuildConfigResponse>(`/api/guilds/${encodeURIComponent(guildId)}/config`, {
    method: 'PATCH',
    body: JSON.stringify(patch),
  });
}

// Commands (R3)
export function fetchGuildCommands(guildId: string): Promise<{ commands: GuildCommandConfigView[] }> {
  return apiRequest<{ commands: GuildCommandConfigView[] }>(`/api/guilds/${encodeURIComponent(guildId)}/commands`);
}

export function updateGuildCommand(
  guildId: string,
  commandName: string,
  patch: CommandConfigUpdateInput,
): Promise<{ command: GuildCommandConfigView }> {
  return apiRequest<{ command: GuildCommandConfigView }>(
    `/api/guilds/${encodeURIComponent(guildId)}/commands/${encodeURIComponent(commandName)}`,
    {
      method: 'PUT',
      body: JSON.stringify(patch),
    },
  );
}

export function bulkUpdateGuildCommands(
  guildId: string,
  payload: BulkCommandsPatchInput,
): Promise<{ commands: GuildCommandConfigView[] }> {
  return apiRequest<{ commands: GuildCommandConfigView[] }>(
    `/api/guilds/${encodeURIComponent(guildId)}/commands/bulk`,
    {
      method: 'PATCH',
      body: JSON.stringify(payload),
    },
  );
}

export function resetGuildCommand(
  guildId: string,
  commandName: string,
): Promise<{ command: GuildCommandConfigView }> {
  return apiRequest<{ command: GuildCommandConfigView }>(
    `/api/guilds/${encodeURIComponent(guildId)}/commands/${encodeURIComponent(commandName)}`,
    { method: 'DELETE' },
  );
}

// Custom Commands
export function fetchCustomCommands(guildId: string): Promise<{ customCommands: CustomCommandItem[] }> {
  return apiRequest<{ customCommands: CustomCommandItem[] }>(
    `/api/guilds/${encodeURIComponent(guildId)}/custom-commands`,
  );
}

export function createCustomCommand(
  guildId: string,
  input: CustomCommandInput,
): Promise<{ customCommand: CustomCommandItem }> {
  return apiRequest<{ customCommand: CustomCommandItem }>(
    `/api/guilds/${encodeURIComponent(guildId)}/custom-commands`,
    { method: 'POST', body: JSON.stringify(input) },
  );
}

export function updateCustomCommand(
  guildId: string,
  id: string,
  input: Partial<CustomCommandInput>,
): Promise<{ customCommand: CustomCommandItem }> {
  return apiRequest<{ customCommand: CustomCommandItem }>(
    `/api/guilds/${encodeURIComponent(guildId)}/custom-commands/${encodeURIComponent(id)}`,
    { method: 'PATCH', body: JSON.stringify(input) },
  );
}

export function deleteCustomCommand(guildId: string, id: string): Promise<{ ok: boolean }> {
  return apiRequest<{ ok: boolean }>(
    `/api/guilds/${encodeURIComponent(guildId)}/custom-commands/${encodeURIComponent(id)}`,
    { method: 'DELETE' },
  );
}

// Snippets
export function fetchSnippets(guildId: string): Promise<{ snippets: SnippetItem[] }> {
  return apiRequest<{ snippets: SnippetItem[] }>(`/api/guilds/${encodeURIComponent(guildId)}/snippets`);
}

export function createSnippet(guildId: string, input: SnippetInput): Promise<{ snippet: SnippetItem }> {
  return apiRequest<{ snippet: SnippetItem }>(`/api/guilds/${encodeURIComponent(guildId)}/snippets`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function deleteSnippet(guildId: string, id: string): Promise<{ ok: boolean }> {
  return apiRequest<{ ok: boolean }>(
    `/api/guilds/${encodeURIComponent(guildId)}/snippets/${encodeURIComponent(id)}`,
    { method: 'DELETE' },
  );
}

// Shop Items
export function fetchShopItems(guildId: string): Promise<{ shopItems: ShopItemRow[] }> {
  return apiRequest<{ shopItems: ShopItemRow[] }>(`/api/guilds/${encodeURIComponent(guildId)}/shop-items`);
}

export function createShopItem(guildId: string, input: ShopItemInput): Promise<{ shopItem: ShopItemRow }> {
  return apiRequest<{ shopItem: ShopItemRow }>(`/api/guilds/${encodeURIComponent(guildId)}/shop-items`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function deleteShopItem(guildId: string, id: string): Promise<{ shopItem: ShopItemRow }> {
  return apiRequest<{ shopItem: ShopItemRow }>(
    `/api/guilds/${encodeURIComponent(guildId)}/shop-items/${encodeURIComponent(id)}`,
    { method: 'DELETE' },
  );
}

// Level Rewards
export function fetchLevelRewards(guildId: string): Promise<{ levelRewards: LevelRewardItem[] }> {
  return apiRequest<{ levelRewards: LevelRewardItem[] }>(`/api/guilds/${encodeURIComponent(guildId)}/level-rewards`);
}

export function createLevelReward(
  guildId: string,
  input: { level: number; roleId: string },
): Promise<{ levelReward: LevelRewardItem }> {
  return apiRequest<{ levelReward: LevelRewardItem }>(
    `/api/guilds/${encodeURIComponent(guildId)}/level-rewards`,
    { method: 'POST', body: JSON.stringify(input) },
  );
}

export function deleteLevelReward(guildId: string, id: string): Promise<{ levelReward: LevelRewardItem }> {
  return apiRequest<{ levelReward: LevelRewardItem }>(
    `/api/guilds/${encodeURIComponent(guildId)}/level-rewards/${encodeURIComponent(id)}`,
    { method: 'DELETE' },
  );
}

// Reports
export function fetchReports(
  guildId: string,
  status?: string,
): Promise<{ reports: ReportItem[] }> {
  const qs = status && status !== 'ALL' ? `?status=${encodeURIComponent(status)}` : '';
  return apiRequest<{ reports: ReportItem[] }>(`/api/guilds/${encodeURIComponent(guildId)}/reports${qs}`);
}

export function updateReportStatus(
  guildId: string,
  reportId: string,
  status: 'OPEN' | 'CLAIMED' | 'RESOLVED' | 'DISMISSED',
): Promise<{ report: ReportItem }> {
  return apiRequest<{ report: ReportItem }>(
    `/api/guilds/${encodeURIComponent(guildId)}/reports/${encodeURIComponent(reportId)}`,
    { method: 'PATCH', body: JSON.stringify({ status }) },
  );
}

// Logs, Stats, Tickets
export function fetchLogs(
  guildId: string,
  params: { action?: string; search?: string; page?: number; limit?: number },
): Promise<LogsResponse> {
  const qs = new URLSearchParams();
  if (params.action) qs.set('action', params.action);
  if (params.search) qs.set('search', params.search);
  if (params.page) qs.set('page', String(params.page));
  if (params.limit) qs.set('limit', String(params.limit));
  return apiRequest<LogsResponse>(`/api/guilds/${encodeURIComponent(guildId)}/logs?${qs.toString()}`);
}

export function fetchModeratorStats(guildId: string, range: string): Promise<StatsResponse> {
  return apiRequest<StatsResponse>(
    `/api/guilds/${encodeURIComponent(guildId)}/stats/moderators?range=${encodeURIComponent(range)}`,
  );
}

export function fetchTickets(guildId: string): Promise<{ tickets: TicketRow[] }> {
  return apiRequest<{ tickets: TicketRow[] }>(`/api/guilds/${encodeURIComponent(guildId)}/tickets`);
}

// Discord CDN Helpers
export function getDiscordAvatarUrl(user: AuthUser): string | null {
  if (!user.avatar) return null;
  const ext = user.avatar.startsWith('a_') ? 'gif' : 'png';
  return `https://cdn.discordapp.com/avatars/${user.id}/${user.avatar}.${ext}?size=128`;
}

export function getDiscordGuildIconUrl(guild: { id: string; icon?: string | null }): string | null {
  if (!guild.icon) return null;
  const ext = guild.icon.startsWith('a_') ? 'gif' : 'png';
  return `https://cdn.discordapp.com/icons/${guild.id}/${guild.icon}.${ext}?size=128`;
}
