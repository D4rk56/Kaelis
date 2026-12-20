/**
 * Browser-safe shared command catalog, module definitions, and validation helpers.
 * ZERO Node.js or Prisma imports so this module can be bundled in Vite/React.
 */

export type ModuleKey =
  | 'modUtilities'
  | 'modModeration'
  | 'modAutomod'
  | 'modSecurity'
  | 'modReports'
  | 'modCommunication'
  | 'modRoles'
  | 'modWelcome'
  | 'modLevels'
  | 'modEconomy'
  | 'modTickets'
  | 'modGiveaways'
  | 'modSuggestions'
  | 'modBirthdays'
  | 'modEngagement'
  | 'modTempVoice'
  | 'modGames'
  | 'modLogs';

export type CommandCategory =
  | 'Utilitaires'
  | 'Modération'
  | 'Déplacement'
  | 'Auto-Mod'
  | 'Sécurité'
  | 'Signalements'
  | 'Communication'
  | 'Rôles'
  | 'Bienvenue'
  | 'Niveaux'
  | 'Économie'
  | 'Tickets'
  | 'Communauté'
  | 'Vocaux Temp.'
  | 'Mini-Jeux'
  | 'Logs';

export type CommandParamType = 'number' | 'boolean' | 'string' | 'select';

export interface CommandParamOption {
  value: string;
  label: string;
}

export interface CommandParamSchema {
  key: string;
  label: string;
  description: string;
  type: CommandParamType;
  default: number | boolean | string;
  min?: number;
  max?: number;
  maxLength?: number;
  options?: CommandParamOption[];
}

export interface CommandSubcommandMeta {
  name: string;
  description: string;
}

export interface CommandDefinitionMeta {
  name: string;
  category: CommandCategory;
  moduleKey: ModuleKey;
  description: string;
  defaultEnabled: boolean;
  defaultCooldownSeconds: number;
  adminOnly?: boolean;
  params: CommandParamSchema[];
  defaultParams: Record<string, number | boolean | string>;
  subcommands: CommandSubcommandMeta[];
}

export interface ContextMenuDefinitionMeta {
  name: string;
  type: 'USER' | 'MESSAGE';
  category: CommandCategory;
  moduleKey: ModuleKey;
  description: string;
}

export interface ModuleDefinition {
  key: ModuleKey;
  name: string;
  description: string;
  category: CommandCategory;
  emoji: string;
  defaultEnabled: boolean;
}

export interface EmbedFieldConfig {
  name: string;
  value: string;
  inline: boolean;
}

export interface EmbedTemplateConfig {
  enabled: boolean;
  content?: string;
  color?: string;
  title?: string;
  description?: string;
  authorName?: string;
  authorIconUrl?: string;
  thumbnailUrl?: string;
  imageUrl?: string;
  footerText?: string;
  footerIconUrl?: string;
  timestamp?: boolean;
  fields?: EmbedFieldConfig[];
}

export interface TemplateVariableDefinition {
  token: string;
  label: string;
  description: string;
  kind: 'text' | 'image';
  example: string;
}

export const TEMPLATE_VARIABLES: TemplateVariableDefinition[] = [
  { token: '{mention}', label: 'Mention', description: 'Mention Discord du membre (@pseudo)', kind: 'text', example: '@Alex' },
  { token: '{membre}', label: 'Pseudo', description: 'Nom d’utilisateur du membre', kind: 'text', example: 'Alex' },
  { token: '{user}', label: 'User', description: 'Alias anglais de {membre}', kind: 'text', example: 'Alex' },
  { token: '{tag}', label: 'Tag', description: 'Tag complet du membre', kind: 'text', example: 'alex#0' },
  { token: '{id}', label: 'ID', description: 'Identifiant Discord du membre', kind: 'text', example: '123456789012345678' },
  { token: '{avatar}', label: 'Avatar / Logo', description: 'URL de l’avatar (logo) Discord du membre', kind: 'image', example: 'https://cdn.discordapp.com/embed/avatars/0.png' },
  { token: '{serveur}', label: 'Serveur', description: 'Nom du serveur Discord', kind: 'text', example: 'Kaelis Community' },
  { token: '{server}', label: 'Server', description: 'Alias anglais de {serveur}', kind: 'text', example: 'Kaelis Community' },
  { token: '{serveur_icone}', label: 'Icône serveur', description: 'URL de l’icône du serveur Discord', kind: 'image', example: 'https://cdn.discordapp.com/embed/avatars/1.png' },
  { token: '{server_icon}', label: 'Server icon', description: 'Alias anglais de {serveur_icone}', kind: 'image', example: 'https://cdn.discordapp.com/embed/avatars/1.png' },
  { token: '{compteur}', label: 'Membres', description: 'Nombre total de membres du serveur', kind: 'text', example: '128' },
  { token: '{member_count}', label: 'Member count', description: 'Alias anglais de {compteur}', kind: 'text', example: '128' },
  { token: '{date}', label: 'Date', description: 'Date actuelle (format FR)', kind: 'text', example: '20/12/2026' },
  { token: '{salon}', label: 'Salon', description: 'Nom du salon actuel', kind: 'text', example: '#général' },
  { token: '{commande}', label: 'Commande', description: 'Nom de la commande exécutée', kind: 'text', example: '/bienvenue' },
];

export interface TemplateVariableContext {
  username: string;
  mention: string;
  tag: string;
  userId: string;
  avatarUrl: string;
  serverName: string;
  serverIconUrl?: string;
  memberCount: number;
  channelName?: string;
  commandName?: string;
  date?: string;
}

const IMAGE_VARIABLE_TOKENS = new Set(['{avatar}', '{serveur_icone}', '{server_icon}']);
const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

export function resolveTemplateVariables(template: string, ctx: TemplateVariableContext): string {
  const dateStr = ctx.date ?? new Date().toLocaleDateString('fr-FR');
  return template
    .replaceAll('{mention}', ctx.mention)
    .replaceAll('{membre}', ctx.username)
    .replaceAll('{user}', ctx.username)
    .replaceAll('{tag}', ctx.tag)
    .replaceAll('{id}', ctx.userId)
    .replaceAll('{avatar}', ctx.avatarUrl)
    .replaceAll('{serveur}', ctx.serverName)
    .replaceAll('{server}', ctx.serverName)
    .replaceAll('{serveur_icone}', ctx.serverIconUrl ?? '')
    .replaceAll('{server_icon}', ctx.serverIconUrl ?? '')
    .replaceAll('{compteur}', String(ctx.memberCount))
    .replaceAll('{member_count}', String(ctx.memberCount))
    .replaceAll('{date}', dateStr)
    .replaceAll('{salon}', ctx.channelName ?? '')
    .replaceAll('{commande}', ctx.commandName ? `/${ctx.commandName.replace(/^\//, '')}` : '');
}

function validateEmbedUrlField(field: string, value: unknown): { ok: true; value?: string } | { ok: false; error: string } {
  if (value === undefined || value === null) return { ok: true, value: undefined };
  if (typeof value !== 'string') {
    return { ok: false, error: `Le champ "${field}" doit être une chaîne de caractères.` };
  }
  const trimmed = value.trim();
  if (!trimmed) return { ok: true, value: '' };
  if (trimmed.length > 1000) {
    return { ok: false, error: `Le champ "${field}" ne doit pas dépasser 1000 caractères.` };
  }
  if (IMAGE_VARIABLE_TOKENS.has(trimmed)) {
    return { ok: true, value: trimmed };
  }
  if (/^https?:\/\//i.test(trimmed)) {
    return { ok: true, value: trimmed };
  }
  return {
    ok: false,
    error: `Le champ "${field}" doit être une URL http(s) valide ou une variable d’image ({avatar}, {serveur_icone}).`,
  };
}

export function validateEmbedTemplate(
  raw: unknown,
): { ok: true; value: EmbedTemplateConfig } | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, error: 'Le modèle d’embed doit être un objet JSON.' };
  }
  const obj = raw as Record<string, unknown>;
  if (typeof obj.enabled !== 'boolean') {
    return { ok: false, error: 'Le champ "enabled" de l’embed doit être un booléen.' };
  }

  const out: EmbedTemplateConfig = { enabled: obj.enabled };

  const stringLimits: Array<[keyof EmbedTemplateConfig, number]> = [
    ['content', 2000],
    ['title', 256],
    ['description', 4096],
    ['authorName', 256],
    ['footerText', 2048],
  ];

  for (const [key, maxLen] of stringLimits) {
    const val = obj[key];
    if (val === undefined || val === null) continue;
    if (typeof val !== 'string') {
      return { ok: false, error: `Le champ "${key}" de l’embed doit être une chaîne.` };
    }
    if (val.length > maxLen) {
      return { ok: false, error: `Le champ "${key}" de l’embed ne doit pas dépasser ${maxLen} caractères.` };
    }
    (out as unknown as Record<string, unknown>)[key] = val;
  }

  if (obj.color !== undefined && obj.color !== null && obj.color !== '') {
    if (typeof obj.color !== 'string' || !HEX_COLOR_RE.test(obj.color.trim())) {
      return { ok: false, error: 'La couleur de l’embed doit être au format hexadécimal (#RRGGBB).' };
    }
    out.color = obj.color.trim();
  }

  const urlFields: Array<keyof EmbedTemplateConfig> = [
    'authorIconUrl',
    'thumbnailUrl',
    'imageUrl',
    'footerIconUrl',
  ];
  for (const field of urlFields) {
    const check = validateEmbedUrlField(String(field), obj[field]);
    if (!check.ok) return check;
    if (check.value !== undefined) {
      (out as unknown as Record<string, unknown>)[field] = check.value;
    }
  }

  if (obj.timestamp !== undefined) {
    if (typeof obj.timestamp !== 'boolean') {
      return { ok: false, error: 'Le champ "timestamp" de l’embed doit être un booléen.' };
    }
    out.timestamp = obj.timestamp;
  }

  if (obj.fields !== undefined) {
    if (!Array.isArray(obj.fields)) {
      return { ok: false, error: 'Le champ "fields" de l’embed doit être un tableau.' };
    }
    if (obj.fields.length > 25) {
      return { ok: false, error: 'Un embed ne peut pas dépasser 25 champs.' };
    }
    const validatedFields: EmbedFieldConfig[] = [];
    for (const f of obj.fields) {
      if (!f || typeof f !== 'object' || Array.isArray(f)) {
        return { ok: false, error: 'Chaque champ de l’embed doit être un objet.' };
      }
      const fo = f as Record<string, unknown>;
      const name = typeof fo.name === 'string' ? fo.name : '';
      const value = typeof fo.value === 'string' ? fo.value : '';
      const inline = typeof fo.inline === 'boolean' ? fo.inline : false;
      if (name.length > 256) {
        return { ok: false, error: 'Le nom d’un champ ne doit pas dépasser 256 caractères.' };
      }
      if (value.length > 1024) {
        return { ok: false, error: 'La valeur d’un champ ne doit pas dépasser 1024 caractères.' };
      }
      validatedFields.push({ name, value, inline });
    }
    out.fields = validatedFields;
  }

  return { ok: true, value: out };
}

export function parseEmbedTemplate(raw?: string | null): EmbedTemplateConfig | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    if (Object.keys(parsed).length === 0) return null;
    const check = validateEmbedTemplate(parsed);
    return check.ok ? check.value : null;
  } catch {
    return null;
  }
}

export interface GuildCommandConfigView {
  commandName: string;
  enabled: boolean;
  allowedRoleIds: string[];
  blockedRoleIds: string[];
  allowedChannelIds: string[];
  blockedChannelIds: string[];
  cooldownSeconds: number;
  customParams: Record<string, number | boolean | string>;
  customEmbed: EmbedTemplateConfig | null;
  meta: CommandDefinitionMeta;
}

export interface CachedRoleInfo {
  id: string;
  name: string;
  color: number;
  position: number;
  managed: boolean;
}

export interface CachedChannelInfo {
  id: string;
  name: string;
  type: number;
  parentId: string | null;
  position: number;
}

export interface AutomodConfig {
  antiSpam: boolean;
  antiLinks: boolean;
  antiInvites: boolean;
  antiCaps: boolean;
  antiMentions: boolean;
  antiRaid: boolean;
  maxMentions: number;
  spamThreshold: number;
  spamIntervalMs: number;
}

export const DEFAULT_AUTOMOD_CONFIG: AutomodConfig = {
  antiSpam: true,
  antiLinks: false,
  antiInvites: true,
  antiCaps: true,
  antiMentions: true,
  antiRaid: false,
  maxMentions: 5,
  spamThreshold: 5,
  spamIntervalMs: 5000,
};

export function parseAutomodConfig(raw?: string | null): AutomodConfig {
  if (!raw) return { ...DEFAULT_AUTOMOD_CONFIG };
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { ...DEFAULT_AUTOMOD_CONFIG };
    }
    return { ...DEFAULT_AUTOMOD_CONFIG, ...parsed };
  } catch {
    return { ...DEFAULT_AUTOMOD_CONFIG };
  }
}

export function parseJsonArray<T = string>(raw?: string | null): T[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

export type LogEventKey =
  | 'messageDelete'
  | 'messageUpdate'
  | 'memberJoin'
  | 'memberLeave'
  | 'voiceUpdate'
  | 'roleUpdate'
  | 'channelUpdate'
  | 'moderation';

export const DEFAULT_LOG_ENABLED_EVENTS: Record<LogEventKey, boolean> = {
  messageDelete: true,
  messageUpdate: true,
  memberJoin: true,
  memberLeave: true,
  voiceUpdate: true,
  roleUpdate: true,
  channelUpdate: true,
  moderation: true,
};

export function parseLogEnabledEvents(raw?: string | null): Record<LogEventKey, boolean> {
  if (!raw) return { ...DEFAULT_LOG_ENABLED_EVENTS };
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const out = { ...DEFAULT_LOG_ENABLED_EVENTS };
    for (const key of Object.keys(DEFAULT_LOG_ENABLED_EVENTS) as LogEventKey[]) {
      if (typeof parsed[key] === 'boolean') {
        out[key] = parsed[key] as boolean;
      }
    }
    return out;
  } catch {
    return { ...DEFAULT_LOG_ENABLED_EVENTS };
  }
}

export interface ModuleSettings {
  automod: {
    forbiddenWords: string[];
    ignoredRoleIds: string[];
    ignoredChannelIds: string[];
    silentMode: boolean;
    action: 'DELETE' | 'WARN' | 'TIMEOUT';
    warnEscalationThreshold: number;
  };
  levels: {
    ignoredRoleIds: string[];
    ignoredChannelIds: string[];
    announceInCurrentChannel: boolean;
  };
  captcha: {
    timeoutSeconds: number;
    difficulty: 'EASY' | 'MEDIUM' | 'HARD';
    maxAttempts: number;
    failAction: 'KICK' | 'TIMEOUT';
  };
  rules: {
    title: string;
    body: string;
    buttonLabel: string;
  };
  tickets: {
    maxOpenPerUser: number;
    autoDeleteOnClose: boolean;
    welcomeMessage: string;
  };
  tempVoice: {
    defaultName: string;
    defaultLimit: number;
    blockedUserIds: string[];
  };
  security: {
    antiRaidThreshold: number;
    antiRaidWindowSeconds: number;
    emergencyRoleIds: string[];
    secureRoleTimeoutMinutes: number;
  };
  welcome: {
    embedEnabled: boolean;
    dmEnabled: boolean;
    dmMessage: string;
    goodbyeEmbedEnabled: boolean;
    welcomeEmbed?: EmbedTemplateConfig | null;
    goodbyeEmbed?: EmbedTemplateConfig | null;
  };
  economy: {
    dropAmount: number;
    workCooldownSeconds: number;
  };
  starboard: {
    autoStar: boolean;
    selfStar: boolean;
  };
  autoThread: {
    enabled: boolean;
    allowedChannelIds: string[];
    ignoredChannelIds: string[];
    ignoredRoleIds: string[];
    autoArchiveDuration: 60 | 1440 | 4320 | 10080;
    deleteOriginal: boolean;
    useWebhook: boolean;
    threadNamePrefix: string;
  };
}

export const DEFAULT_MODULE_SETTINGS: ModuleSettings = {
  automod: {
    forbiddenWords: [],
    ignoredRoleIds: [],
    ignoredChannelIds: [],
    silentMode: false,
    action: 'DELETE',
    warnEscalationThreshold: 3,
  },
  levels: {
    ignoredRoleIds: [],
    ignoredChannelIds: [],
    announceInCurrentChannel: true,
  },
  captcha: {
    timeoutSeconds: 180,
    difficulty: 'MEDIUM',
    maxAttempts: 3,
    failAction: 'KICK',
  },
  rules: {
    title: 'Règlement du serveur',
    body: 'Merci de lire et d’accepter le règlement pour accéder au serveur.',
    buttonLabel: 'J’accepte le règlement',
  },
  tickets: {
    maxOpenPerUser: 3,
    autoDeleteOnClose: false,
    welcomeMessage: 'Un membre du staff va prendre en charge votre ticket sous peu.',
  },
  tempVoice: {
    defaultName: 'Salon de {membre}',
    defaultLimit: 0,
    blockedUserIds: [],
  },
  security: {
    antiRaidThreshold: 10,
    antiRaidWindowSeconds: 15,
    emergencyRoleIds: [],
    secureRoleTimeoutMinutes: 30,
  },
  welcome: {
    embedEnabled: true,
    dmEnabled: false,
    dmMessage: 'Bienvenue sur **{serveur}** !',
    goodbyeEmbedEnabled: true,
    welcomeEmbed: null,
    goodbyeEmbed: null,
  },
  economy: {
    dropAmount: 100,
    workCooldownSeconds: 3600,
  },
  starboard: {
    autoStar: false,
    selfStar: false,
  },
  autoThread: {
    enabled: false,
    allowedChannelIds: [],
    ignoredChannelIds: [],
    ignoredRoleIds: [],
    autoArchiveDuration: 1440,
    deleteOriginal: true,
    useWebhook: true,
    threadNamePrefix: '',
  },
};

export function parseModuleSettings(raw?: string | null): ModuleSettings {
  const defaults = structuredClone(DEFAULT_MODULE_SETTINGS);
  if (!raw) return defaults;
  try {
    const parsed = JSON.parse(raw) as Partial<Record<keyof ModuleSettings, Record<string, unknown>>>;
    if (!parsed || typeof parsed !== 'object') return defaults;
    return {
      automod: { ...defaults.automod, ...(parsed.automod ?? {}) },
      levels: { ...defaults.levels, ...(parsed.levels ?? {}) },
      captcha: { ...defaults.captcha, ...(parsed.captcha ?? {}) },
      rules: { ...defaults.rules, ...(parsed.rules ?? {}) },
      tickets: { ...defaults.tickets, ...(parsed.tickets ?? {}) },
      tempVoice: { ...defaults.tempVoice, ...(parsed.tempVoice ?? {}) },
      security: { ...defaults.security, ...(parsed.security ?? {}) },
      welcome: { ...defaults.welcome, ...(parsed.welcome ?? {}) },
      economy: { ...defaults.economy, ...(parsed.economy ?? {}) },
      starboard: { ...defaults.starboard, ...(parsed.starboard ?? {}) },
      autoThread: { ...defaults.autoThread, ...(parsed.autoThread ?? {}) },
    };
  } catch {
    return defaults;
  }
}

export const MODULE_DEFINITIONS: ModuleDefinition[] = [
  {
    key: 'modUtilities',
    name: 'Utilitaires & Paramètres',
    description: 'Aide interactive, ping, configuration, informations, rappels et commandes personnalisées.',
    category: 'Utilitaires',
    emoji: '⚙️',
    defaultEnabled: true,
  },
  {
    key: 'modModeration',
    name: 'Modération & Déplacement',
    description: 'Sanctions, avertissements, notes, casier judiciaire, nettoyage et déplacement vocal/messages.',
    category: 'Modération',
    emoji: '🛡️',
    defaultEnabled: true,
  },
  {
    key: 'modAutomod',
    name: 'Auto-Modération',
    description: 'Protection automatique anti-spam, anti-liens, anti-invites, anti-majuscules et mots interdits.',
    category: 'Auto-Mod',
    emoji: '🤖',
    defaultEnabled: true,
  },
  {
    key: 'modSecurity',
    name: 'Sécurité & Captcha',
    description: 'Protection anti-raid, lockdown d’urgence, rôle sécurisé, captcha et règlement interactif.',
    category: 'Sécurité',
    emoji: '🔒',
    defaultEnabled: true,
  },
  {
    key: 'modReports',
    name: 'Signalements',
    description: 'Signalements de membres ou de messages avec file de traitement modérateur.',
    category: 'Signalements',
    emoji: '🚨',
    defaultEnabled: true,
  },
  {
    key: 'modCommunication',
    name: 'Communication & Flux',
    description: 'Messages bot, embeds, snippets, messages récurrents, salons stats, alertes sociales et interserveur.',
    category: 'Communication',
    emoji: '📢',
    defaultEnabled: true,
  },
  {
    key: 'modRoles',
    name: 'Gestion des Rôles',
    description: 'Panneaux de rôles à boutons, auto-rôles d’arrivée, attributions de masse et rôles temporaires.',
    category: 'Rôles',
    emoji: '🎭',
    defaultEnabled: true,
  },
  {
    key: 'modWelcome',
    name: 'Bienvenue & Départ',
    description: 'Messages personnalisés à l’arrivée et au départ des membres avec variables dynamiques.',
    category: 'Bienvenue',
    emoji: '👋',
    defaultEnabled: true,
  },
  {
    key: 'modLevels',
    name: 'Niveaux & XP',
    description: 'Système d’expérience textuelle et vocale, classements et récompenses de rôles.',
    category: 'Niveaux',
    emoji: '📈',
    defaultEnabled: true,
  },
  {
    key: 'modEconomy',
    name: 'Économie & Boutique',
    description: 'Monnaie du serveur, récompenses journalières, travail, boutique d’articles et inventaire.',
    category: 'Économie',
    emoji: '🪙',
    defaultEnabled: true,
  },
  {
    key: 'modTickets',
    name: 'Tickets Support',
    description: 'Panneaux d’ouverture de tickets, prise en charge staff et transcriptions complètes.',
    category: 'Tickets',
    emoji: '🎫',
    defaultEnabled: true,
  },
  {
    key: 'modGiveaways',
    name: 'Concours (Giveaways)',
    description: 'Tirages au sort avec durée, conditions de rôle/niveau et relance des gagnants.',
    category: 'Communauté',
    emoji: '🎉',
    defaultEnabled: true,
  },
  {
    key: 'modSuggestions',
    name: 'Suggestions',
    description: 'Boîte à idées communautaire avec votes et réponses officielles du staff.',
    category: 'Communauté',
    emoji: '💡',
    defaultEnabled: true,
  },
  {
    key: 'modBirthdays',
    name: 'Anniversaires',
    description: 'Enregistrement des dates d’anniversaire et annonces automatiques quotidiennes.',
    category: 'Communauté',
    emoji: '🎂',
    defaultEnabled: true,
  },
  {
    key: 'modEngagement',
    name: 'Engagement Communautaire',
    description: 'Sondages avancés, Route de l’Infini, Calendrier de l’Avent et Starboard.',
    category: 'Communauté',
    emoji: '⭐',
    defaultEnabled: true,
  },
  {
    key: 'modTempVoice',
    name: 'Vocaux Temporaires',
    description: 'Création automatique de salons vocaux privés et panneau de gestion pour le propriétaire.',
    category: 'Vocaux Temp.',
    emoji: '🔊',
    defaultEnabled: true,
  },
  {
    key: 'modGames',
    name: 'Mini-Jeux & Fun',
    description: 'Morpion, PFC, Quiz, Pendu, Bingo avec mises optionnelles, commandes fun et émotions.',
    category: 'Mini-Jeux',
    emoji: '🎮',
    defaultEnabled: true,
  },
  {
    key: 'modLogs',
    name: 'Journaux (Logs)',
    description: 'Journalisation détaillée des messages, membres, vocaux, rôles et actions de modération.',
    category: 'Logs',
    emoji: '📜',
    defaultEnabled: true,
  },
];

type RawCommandSeed = Omit<CommandDefinitionMeta, 'defaultParams' | 'defaultEnabled' | 'defaultCooldownSeconds'> & {
  defaultEnabled?: boolean;
  defaultCooldownSeconds?: number;
};

function defineCommand(seed: RawCommandSeed): CommandDefinitionMeta {
  const defaultParams: Record<string, number | boolean | string> = {};
  for (const param of seed.params) {
    defaultParams[param.key] = param.default;
  }
  return {
    name: seed.name,
    category: seed.category,
    moduleKey: seed.moduleKey,
    description: seed.description,
    defaultEnabled: seed.defaultEnabled ?? true,
    defaultCooldownSeconds: seed.defaultCooldownSeconds ?? 0,
    adminOnly: seed.adminOnly ?? false,
    params: seed.params,
    defaultParams,
    subcommands: seed.subcommands,
  };
}

export const COMMAND_CATALOG: CommandDefinitionMeta[] = [
  // =========================================================================
  // 1. UTILITAIRES / PARAMÈTRES (modUtilities) — 7 commandes
  // =========================================================================
  defineCommand({
    name: 'aide',
    category: 'Utilitaires',
    moduleKey: 'modUtilities',
    description: 'Afficher le menu d’aide interactif de Kaelis ou le détail d’une commande.',
    params: [],
    subcommands: [],
  }),
  defineCommand({
    name: 'ping',
    category: 'Utilitaires',
    moduleKey: 'modUtilities',
    description: 'Afficher la latence Discord, base de données et le temps de fonctionnement.',
    params: [],
    subcommands: [],
  }),
  defineCommand({
    name: 'config',
    category: 'Utilitaires',
    moduleKey: 'modUtilities',
    description: 'Configurer les modules, salons et commandes du serveur Kaelis.',
    adminOnly: true,
    params: [],
    subcommands: [
      { name: 'vue', description: 'Afficher un résumé complet de la configuration' },
      { name: 'salon-logs', description: 'Définir le salon des logs' },
      { name: 'bienvenue', description: 'Configurer le salon de bienvenue' },
      { name: 'au-revoir', description: 'Configurer le salon de départ' },
      { name: 'automod', description: 'Activer ou désactiver l’auto-modération' },
      { name: 'economie', description: 'Configurer la monnaie du serveur' },
      { name: 'niveaux', description: 'Configurer les paramètres d’XP et de niveaux' },
      { name: 'tickets', description: 'Configurer la catégorie et les logs des tickets' },
      { name: 'vocaux-temp', description: 'Configurer les salons vocaux temporaires' },
      { name: 'suggestions', description: 'Définir le salon des suggestions' },
      { name: 'anniversaires', description: 'Définir le salon des anniversaires' },
      { name: 'signalements', description: 'Définir le salon des signalements' },
      { name: 'captcha', description: 'Configurer la vérification captcha' },
      { name: 'reglement', description: 'Configurer le règlement interactif' },
      { name: 'starboard', description: 'Configurer le starboard' },
      { name: 'commande', description: 'Activer ou désactiver une commande slash' },
    ],
  }),
  defineCommand({
    name: 'info',
    category: 'Utilitaires',
    moduleKey: 'modUtilities',
    description: 'Afficher des informations sur le serveur, un membre, un rôle, un salon ou le bot.',
    params: [],
    subcommands: [
      { name: 'serveur', description: 'Informations détaillées sur le serveur' },
      { name: 'membre', description: 'Informations sur un membre' },
      { name: 'role', description: 'Informations sur un rôle' },
      { name: 'salon', description: 'Informations sur un salon' },
      { name: 'avatar', description: 'Afficher l’avatar d’un membre' },
      { name: 'bot', description: 'Statistiques et version de Kaelis' },
    ],
  }),
  defineCommand({
    name: 'rappel',
    category: 'Utilitaires',
    moduleKey: 'modUtilities',
    description: 'Créer, consulter, modifier ou supprimer des rappels personnels.',
    params: [
      {
        key: 'maxReminders',
        label: 'Rappels actifs max par utilisateur',
        description: 'Nombre maximal de rappels en attente par utilisateur.',
        type: 'number',
        default: 15,
        min: 1,
        max: 50,
      },
      {
        key: 'allowDm',
        label: 'Autoriser les rappels en MP',
        description: 'Permet de recevoir les rappels par message privé.',
        type: 'boolean',
        default: true,
      },
    ],
    subcommands: [
      { name: 'creer', description: 'Créer un nouveau rappel (max 90 jours)' },
      { name: 'liste', description: 'Lister vos rappels en attente' },
      { name: 'modifier', description: 'Modifier un rappel existant' },
      { name: 'supprimer', description: 'Supprimer un rappel' },
    ],
  }),
  defineCommand({
    name: 'commandes-perso',
    category: 'Utilitaires',
    moduleKey: 'modUtilities',
    description: 'Gérer les commandes personnalisées du serveur.',
    adminOnly: true,
    params: [
      {
        key: 'maxCustomCommands',
        label: 'Commandes perso max',
        description: 'Nombre maximal de commandes personnalisées sur le serveur.',
        type: 'number',
        default: 50,
        min: 1,
        max: 200,
      },
    ],
    subcommands: [
      { name: 'creer', description: 'Créer une commande personnalisée' },
      { name: 'modifier', description: 'Modifier une commande personnalisée' },
      { name: 'supprimer', description: 'Supprimer une commande personnalisée' },
      { name: 'liste', description: 'Lister les commandes personnalisées' },
    ],
  }),
  defineCommand({
    name: 'perso',
    category: 'Utilitaires',
    moduleKey: 'modUtilities',
    description: 'Exécuter une commande personnalisée définie sur le serveur.',
    params: [],
    subcommands: [],
  }),

  // =========================================================================
  // 2. MODÉRATION (modModeration) — 12 commandes
  // =========================================================================
  defineCommand({
    name: 'ban',
    category: 'Modération',
    moduleKey: 'modModeration',
    description: 'Bannir un membre définitivement ou temporairement.',
    adminOnly: true,
    params: [
      {
        key: 'defaultReason',
        label: 'Raison par défaut',
        description: 'Raison appliquée lorsqu’aucune raison n’est précisée.',
        type: 'string',
        default: 'Aucune raison fournie',
        maxLength: 200,
      },
      {
        key: 'dmTarget',
        label: 'Notifier en message privé',
        description: 'Envoie un MP au membre avant le bannissement.',
        type: 'boolean',
        default: true,
      },
      {
        key: 'defaultDeleteDays',
        label: 'Jours de messages supprimés par défaut',
        description: 'Nombre de jours d’historique supprimés (0 à 7).',
        type: 'number',
        default: 0,
        min: 0,
        max: 7,
      },
    ],
    subcommands: [],
  }),
  defineCommand({
    name: 'deban',
    category: 'Modération',
    moduleKey: 'modModeration',
    description: 'Débannir un utilisateur via son identifiant Discord.',
    adminOnly: true,
    params: [],
    subcommands: [],
  }),
  defineCommand({
    name: 'expulser',
    category: 'Modération',
    moduleKey: 'modModeration',
    description: 'Expulser un membre du serveur.',
    adminOnly: true,
    params: [
      {
        key: 'dmTarget',
        label: 'Notifier en message privé',
        description: 'Envoie un MP au membre avant l’expulsion.',
        type: 'boolean',
        default: true,
      },
    ],
    subcommands: [],
  }),
  defineCommand({
    name: 'exclure',
    category: 'Modération',
    moduleKey: 'modModeration',
    description: 'Exclure temporairement (timeout / mute) un membre.',
    adminOnly: true,
    params: [
      {
        key: 'defaultMinutes',
        label: 'Durée par défaut (minutes)',
        description: 'Durée par défaut si aucune durée n’est spécifiée.',
        type: 'number',
        default: 10,
        min: 1,
        max: 40320,
      },
      {
        key: 'dmTarget',
        label: 'Notifier en message privé',
        description: 'Envoie un MP au membre lors de son exclusion.',
        type: 'boolean',
        default: true,
      },
    ],
    subcommands: [],
  }),
  defineCommand({
    name: 'avertir',
    category: 'Modération',
    moduleKey: 'modModeration',
    description: 'Donner un avertissement officiel à un membre.',
    adminOnly: true,
    params: [
      {
        key: 'autoEscalateThreshold',
        label: 'Seuil d’escalade auto (0 = désactivé)',
        description: 'Nombre d’avertissements déclenchant une sanction automatique.',
        type: 'number',
        default: 3,
        min: 0,
        max: 20,
      },
      {
        key: 'escalationAction',
        label: 'Action d’escalade automatique',
        description: 'Sanction appliquée lorsque le seuil est atteint.',
        type: 'select',
        default: 'TIMEOUT_1H',
        options: [
          { value: 'NONE', label: 'Aucune' },
          { value: 'TIMEOUT_1H', label: 'Exclusion 1 heure' },
          { value: 'KICK', label: 'Expulsion' },
          { value: 'BAN', label: 'Bannissement' },
        ],
      },
    ],
    subcommands: [],
  }),
  defineCommand({
    name: 'avertissements',
    category: 'Modération',
    moduleKey: 'modModeration',
    description: 'Consulter, supprimer ou réinitialiser les avertissements d’un membre.',
    adminOnly: true,
    params: [],
    subcommands: [],
  }),
  defineCommand({
    name: 'effacer',
    category: 'Modération',
    moduleKey: 'modModeration',
    description: 'Supprimer rapidement plusieurs messages avec filtres optionnels.',
    adminOnly: true,
    params: [
      {
        key: 'maxMessages',
        label: 'Limite maximale de messages',
        description: 'Plafond autorisé par exécution (1 à 100).',
        type: 'number',
        default: 100,
        min: 1,
        max: 100,
      },
    ],
    subcommands: [],
  }),
  defineCommand({
    name: 'verrouiller',
    category: 'Modération',
    moduleKey: 'modModeration',
    description: 'Verrouiller un salon pour empêcher l’envoi de messages.',
    adminOnly: true,
    params: [],
    subcommands: [],
  }),
  defineCommand({
    name: 'deverrouiller',
    category: 'Modération',
    moduleKey: 'modModeration',
    description: 'Déverrouiller un salon précédemment verrouillé.',
    adminOnly: true,
    params: [],
    subcommands: [],
  }),
  defineCommand({
    name: 'mode-lent',
    category: 'Modération',
    moduleKey: 'modModeration',
    description: 'Définir un délai (slowmode) sur un salon textuel.',
    adminOnly: true,
    params: [],
    subcommands: [],
  }),
  defineCommand({
    name: 'note',
    category: 'Modération',
    moduleKey: 'modModeration',
    description: 'Ajouter, consulter ou supprimer des notes de modération privées sur un membre.',
    adminOnly: true,
    params: [],
    subcommands: [
      { name: 'ajouter', description: 'Ajouter une note de modération' },
      { name: 'liste', description: 'Lister les notes d’un membre' },
      { name: 'supprimer', description: 'Supprimer une note par son ID' },
    ],
  }),
  defineCommand({
    name: 'casier',
    category: 'Modération',
    moduleKey: 'modModeration',
    description: 'Consulter ou exporter le casier complet (avertissements, notes, sanctions).',
    adminOnly: true,
    params: [],
    subcommands: [
      { name: 'voir', description: 'Afficher l’historique unifié d’un membre' },
      { name: 'exporter', description: 'Exporter le casier au format texte/JSON' },
    ],
  }),

  // =========================================================================
  // 3. DÉPLACEMENT (modModeration) — 2 commandes
  // =========================================================================
  defineCommand({
    name: 'deplacer',
    category: 'Déplacement',
    moduleKey: 'modModeration',
    description: 'Déplacer des membres entre salons vocaux.',
    adminOnly: true,
    params: [],
    subcommands: [
      { name: 'membre', description: 'Déplacer un membre vers un salon vocal' },
      { name: 'tous', description: 'Déplacer tous les membres d’un salon vocal' },
      { name: 'role', description: 'Déplacer les membres d’un rôle en vocal' },
      { name: 'panneau', description: 'Ouvrir le panneau de déplacement vocal interactif' },
    ],
  }),
  defineCommand({
    name: 'deplacer-messages',
    category: 'Déplacement',
    moduleKey: 'modModeration',
    description: 'Déplacer les derniers messages d’un salon vers un autre.',
    adminOnly: true,
    params: [
      {
        key: 'maxMessages',
        label: 'Nombre max de messages déplacés',
        description: 'Limite maximale de messages déplacés en une fois.',
        type: 'number',
        default: 25,
        min: 1,
        max: 50,
      },
    ],
    subcommands: [],
  }),

  // =========================================================================
  // 4. AUTO-MODÉRATION (modAutomod) — 1 commande
  // =========================================================================
  defineCommand({
    name: 'automod',
    category: 'Auto-Mod',
    moduleKey: 'modAutomod',
    description: 'Configurer les règles, mots interdits, salons ignorés et seuils d’auto-modération.',
    adminOnly: true,
    params: [],
    subcommands: [
      { name: 'statut', description: 'Voir les règles et seuils actifs' },
      { name: 'regler', description: 'Activer ou désactiver un filtre auto-mod' },
      { name: 'mots-interdits', description: 'Gérer la liste des mots interdits' },
      { name: 'salon-ignore', description: 'Ajouter ou retirer un salon ignoré' },
      { name: 'role-ignore', description: 'Ajouter ou retirer un rôle ignoré' },
      { name: 'seuils', description: 'Ajuster les seuils anti-spam / mentions et l’action' },
      { name: 'mode-silencieux', description: 'Activer ou désactiver les réponses silencieuses' },
      { name: 'natif', description: 'Synchroniser ou gérer la règle AutoMod native Discord des mots interdits' },
    ],
  }),

  // =========================================================================
  // 5. SÉCURITÉ (modSecurity) — 3 commandes
  // =========================================================================
  defineCommand({
    name: 'securite',
    category: 'Sécurité',
    moduleKey: 'modSecurity',
    description: 'Protéger le serveur (anti-raid, lockdown, contacts d’urgence, rôle sécurisé).',
    adminOnly: true,
    params: [],
    subcommands: [
      { name: 'anti-raid', description: 'Configurer le bouclier anti-raid' },
      { name: 'lockdown', description: 'Verrouiller ou déverrouiller tout le serveur' },
      { name: 'contacts-urgence', description: 'Définir les rôles alertés en cas d’urgence' },
      { name: 'role-securise-config', description: 'Configurer un rôle sécurisé avec code PIN' },
      { name: 'role-securise-activer', description: 'Activer temporairement votre rôle sécurisé' },
      { name: 'role-securise-desactiver', description: 'Désactiver votre rôle sécurisé' },
      { name: 'statut', description: 'Afficher l’état de sécurité du serveur' },
    ],
  }),
  defineCommand({
    name: 'captcha',
    category: 'Sécurité',
    moduleKey: 'modSecurity',
    description: 'Configurer et publier le système de vérification par captcha.',
    adminOnly: true,
    params: [],
    subcommands: [
      { name: 'configurer', description: 'Configurer le salon, les rôles et la difficulté' },
      { name: 'panneau', description: 'Envoyer le panneau interactif de vérification captcha' },
    ],
  }),
  defineCommand({
    name: 'reglement',
    category: 'Sécurité',
    moduleKey: 'modSecurity',
    description: 'Configurer et publier le règlement interactif du serveur.',
    adminOnly: true,
    params: [],
    subcommands: [
      { name: 'configurer', description: 'Configurer le titre, contenu et rôle du règlement' },
      { name: 'publier', description: 'Publier le règlement avec bouton d’acceptation' },
    ],
  }),

  // =========================================================================
  // 6. SIGNALEMENTS (modReports) — 1 commande
  // =========================================================================
  defineCommand({
    name: 'signaler',
    category: 'Signalements',
    moduleKey: 'modReports',
    description: 'Signaler un comportement ou un message à l’équipe de modération.',
    defaultCooldownSeconds: 30,
    params: [],
    subcommands: [
      { name: 'utilisateur', description: 'Signaler un utilisateur au staff' },
      { name: 'message', description: 'Signaler un message précis au staff' },
    ],
  }),

  // =========================================================================
  // 7. COMMUNICATION (modCommunication) — 7 commandes
  // =========================================================================
  defineCommand({
    name: 'dire',
    category: 'Communication',
    moduleKey: 'modCommunication',
    description: 'Faire parler le bot dans un salon ou en réponse à un message.',
    adminOnly: true,
    params: [],
    subcommands: [],
  }),
  defineCommand({
    name: 'embed',
    category: 'Communication',
    moduleKey: 'modCommunication',
    description: 'Créer et envoyer un embed personnalisé via formulaire ou options.',
    adminOnly: true,
    params: [],
    subcommands: [
      { name: 'modal', description: 'Créer un embed via formulaire interactif' },
      { name: 'creer', description: 'Créer un embed directement par options' },
    ],
  }),
  defineCommand({
    name: 'snippet',
    category: 'Communication',
    moduleKey: 'modCommunication',
    description: 'Créer et envoyer des messages pré-enregistrés (snippets).',
    adminOnly: true,
    params: [],
    subcommands: [
      { name: 'envoyer', description: 'Envoyer un snippet existant' },
      { name: 'creer', description: 'Créer ou mettre à jour un snippet' },
      { name: 'supprimer', description: 'Supprimer un snippet' },
      { name: 'liste', description: 'Lister les snippets du serveur' },
    ],
  }),
  defineCommand({
    name: 'messages-recurrents',
    category: 'Communication',
    moduleKey: 'modCommunication',
    description: 'Planifier des messages automatiques envoyés à intervalle régulier.',
    adminOnly: true,
    params: [
      {
        key: 'minIntervalMinutes',
        label: 'Intervalle minimal (minutes)',
        description: 'Fréquence minimale autorisée entre deux envois.',
        type: 'number',
        default: 15,
        min: 5,
        max: 43200,
      },
      {
        key: 'maxPerGuild',
        label: 'Messages récurrents max',
        description: 'Nombre maximal de messages récurrents actifs sur le serveur.',
        type: 'number',
        default: 10,
        min: 1,
        max: 25,
      },
    ],
    subcommands: [
      { name: 'creer', description: 'Créer un message récurrent' },
      { name: 'liste', description: 'Lister les messages récurrents' },
      { name: 'activer', description: 'Activer un message récurrent' },
      { name: 'desactiver', description: 'Mettre en pause un message récurrent' },
      { name: 'supprimer', description: 'Supprimer un message récurrent' },
    ],
  }),
  defineCommand({
    name: 'salon-stats',
    category: 'Communication',
    moduleKey: 'modCommunication',
    description: 'Gérer les salons compteurs de statistiques en temps réel.',
    adminOnly: true,
    params: [],
    subcommands: [
      { name: 'creer', description: 'Créer un salon compteur de statistiques' },
      { name: 'supprimer', description: 'Supprimer un salon compteur' },
      { name: 'actualiser', description: 'Forcer la mise à jour des compteurs' },
      { name: 'liste', description: 'Lister les salons de statistiques' },
    ],
  }),
  defineCommand({
    name: 'notifications-sociales',
    category: 'Communication',
    moduleKey: 'modCommunication',
    description: 'Configurer les alertes automatiques Twitch, YouTube et flux RSS.',
    adminOnly: true,
    params: [],
    subcommands: [
      { name: 'ajouter', description: 'Ajouter une notification sociale ou RSS' },
      { name: 'retirer', description: 'Supprimer une notification' },
      { name: 'liste', description: 'Lister les notifications configurées' },
      { name: 'tester', description: 'Tester une notification immédiatement' },
    ],
  }),
  defineCommand({
    name: 'interserveur',
    category: 'Communication',
    moduleKey: 'modCommunication',
    description: 'Connecter des salons entre serveurs via une fréquence partagée.',
    adminOnly: true,
    params: [],
    subcommands: [
      { name: 'generer', description: 'Générer une fréquence interserveur' },
      { name: 'lier', description: 'Lier ce salon à une fréquence existante' },
      { name: 'delier', description: 'Délier ce salon du réseau interserveur' },
      { name: 'statut', description: 'Afficher la liaison interserveur du salon' },
    ],
  }),
  defineCommand({
    name: 'fil-auto',
    category: 'Communication',
    moduleKey: 'modCommunication',
    description: 'Transformer automatiquement les réponses en fils de discussion (Thread It).',
    adminOnly: true,
    params: [],
    subcommands: [
      { name: 'etat', description: 'Afficher la configuration actuelle des fils automatiques' },
      { name: 'activer', description: 'Activer la création automatique de fils sur réponse' },
      { name: 'desactiver', description: 'Désactiver la création automatique de fils sur réponse' },
      { name: 'configurer', description: 'Ajuster l’archivage, la suppression, le webhook et le préfixe' },
      { name: 'salon-autorise', description: 'Gérer la liste blanche des salons autorisés' },
      { name: 'salon-ignore', description: 'Gérer la liste des salons ignorés' },
      { name: 'role-ignore', description: 'Gérer la liste des rôles ignorés' },
    ],
  }),

  // =========================================================================
  // 8. RÔLES (modRoles) — 2 commandes
  // =========================================================================
  defineCommand({
    name: 'roles-boutons',
    category: 'Rôles',
    moduleKey: 'modRoles',
    description: 'Créer un panneau interactif d’attribution de rôles par boutons.',
    adminOnly: true,
    params: [],
    subcommands: [],
  }),
  defineCommand({
    name: 'roles',
    category: 'Rôles',
    moduleKey: 'modRoles',
    description: 'Gérer les auto-rôles d’arrivée, rôles de masse et rôles temporaires.',
    adminOnly: true,
    params: [],
    subcommands: [
      { name: 'auto-role-ajouter', description: 'Ajouter un rôle automatique à l’arrivée' },
      { name: 'auto-role-retirer', description: 'Retirer un auto-rôle d’arrivée' },
      { name: 'auto-role-liste', description: 'Lister les auto-rôles d’arrivée' },
      { name: 'donner-tous', description: 'Attribuer un rôle à tous les membres' },
      { name: 'retirer-tous', description: 'Retirer un rôle à tous les membres' },
      { name: 'temporaire', description: 'Donner un rôle temporairement à un membre' },
    ],
  }),

  // =========================================================================
  // 9. BIENVENUE (modWelcome) — 1 commande
  // =========================================================================
  defineCommand({
    name: 'bienvenue',
    category: 'Bienvenue',
    moduleKey: 'modWelcome',
    description: 'Configurer, tester et prévisualiser les messages de bienvenue et de départ.',
    adminOnly: true,
    params: [],
    subcommands: [
      { name: 'configurer-arrivee', description: 'Définir le salon et message de bienvenue' },
      { name: 'configurer-depart', description: 'Définir le salon et message de départ' },
      { name: 'tester', description: 'Prévisualiser les messages configurés' },
      { name: 'variables', description: 'Lister les variables disponibles' },
      { name: 'statut', description: 'Afficher la configuration bienvenue/départ' },
    ],
  }),

  // =========================================================================
  // 10. NIVEAUX (modLevels) — 4 commandes
  // =========================================================================
  defineCommand({
    name: 'niveau',
    category: 'Niveaux',
    moduleKey: 'modLevels',
    description: 'Voir son niveau, son XP, son temps vocal et son rang sur le serveur.',
    params: [],
    subcommands: [],
  }),
  defineCommand({
    name: 'classement',
    category: 'Niveaux',
    moduleKey: 'modLevels',
    description: 'Afficher le classement XP ou vocal du serveur.',
    params: [],
    subcommands: [],
  }),
  defineCommand({
    name: 'recompense-niveau',
    category: 'Niveaux',
    moduleKey: 'modLevels',
    description: 'Associer un rôle automatique à un palier de niveau.',
    adminOnly: true,
    params: [],
    subcommands: [],
  }),
  defineCommand({
    name: 'admin-niveaux',
    category: 'Niveaux',
    moduleKey: 'modLevels',
    description: 'Administrer l’XP, les niveaux, les récompenses et le multiplicateur.',
    adminOnly: true,
    params: [],
    subcommands: [
      { name: 'ajouter-xp', description: 'Ajouter de l’XP à un membre' },
      { name: 'retirer-xp', description: 'Retirer de l’XP à un membre' },
      { name: 'definir-niveau', description: 'Définir le niveau d’un membre' },
      { name: 'reinitialiser', description: 'Réinitialiser l’XP d’un membre ou du serveur' },
      { name: 'recompenses', description: 'Lister les récompenses de niveaux' },
      { name: 'supprimer-recompense', description: 'Supprimer un palier de récompense' },
      { name: 'salon-annonce', description: 'Définir le salon d’annonce de montée de niveau' },
      { name: 'multiplicateur', description: 'Modifier le multiplicateur global d’XP' },
    ],
  }),

  // =========================================================================
  // 11. ÉCONOMIE & OBJETS (modEconomy) — 11 commandes
  // =========================================================================
  defineCommand({
    name: 'solde',
    category: 'Économie',
    moduleKey: 'modEconomy',
    description: 'Consulter votre solde ou celui d’un membre.',
    params: [],
    subcommands: [],
  }),
  defineCommand({
    name: 'journalier',
    category: 'Économie',
    moduleKey: 'modEconomy',
    description: 'Récupérer votre récompense quotidienne et bonus de série.',
    params: [],
    subcommands: [],
  }),
  defineCommand({
    name: 'travailler',
    category: 'Économie',
    moduleKey: 'modEconomy',
    description: 'Travailler pour gagner de la monnaie du serveur.',
    params: [],
    subcommands: [],
  }),
  defineCommand({
    name: 'payer',
    category: 'Économie',
    moduleKey: 'modEconomy',
    description: 'Envoyer des crédits à un autre membre.',
    params: [
      {
        key: 'minTransfer',
        label: 'Montant minimum de transfert',
        description: 'Montant minimal autorisé par virement.',
        type: 'number',
        default: 1,
        min: 1,
        max: 100000,
      },
      {
        key: 'taxPercent',
        label: 'Taxe de transfert (%)',
        description: 'Pourcentage prélevé sur chaque virement (0 à 50%).',
        type: 'number',
        default: 0,
        min: 0,
        max: 50,
      },
    ],
    subcommands: [],
  }),
  defineCommand({
    name: 'boutique',
    category: 'Économie',
    moduleKey: 'modEconomy',
    description: 'Afficher les articles disponibles dans la boutique du serveur.',
    params: [],
    subcommands: [],
  }),
  defineCommand({
    name: 'acheter',
    category: 'Économie',
    moduleKey: 'modEconomy',
    description: 'Acheter un article de la boutique.',
    params: [],
    subcommands: [],
  }),
  defineCommand({
    name: 'inventaire',
    category: 'Économie',
    moduleKey: 'modEconomy',
    description: 'Consulter votre inventaire d’articles ou celui d’un membre.',
    params: [],
    subcommands: [],
  }),
  defineCommand({
    name: 'utiliser',
    category: 'Économie',
    moduleKey: 'modEconomy',
    description: 'Utiliser un objet consommable ou activer un rôle depuis votre inventaire.',
    params: [],
    subcommands: [],
  }),
  defineCommand({
    name: 'topargent',
    category: 'Économie',
    moduleKey: 'modEconomy',
    description: 'Afficher le classement des membres les plus riches du serveur.',
    params: [],
    subcommands: [],
  }),
  defineCommand({
    name: 'dropargent',
    category: 'Économie',
    moduleKey: 'modEconomy',
    description: 'Faire apparaître un coffre de crédits à récupérer dans un salon.',
    adminOnly: true,
    params: [
      {
        key: 'defaultAmount',
        label: 'Montant par défaut du drop',
        description: 'Montant suggéré lors d’un largage de crédits.',
        type: 'number',
        default: 100,
        min: 1,
        max: 100000,
      },
    ],
    subcommands: [],
  }),
  defineCommand({
    name: 'admin-economie',
    category: 'Économie',
    moduleKey: 'modEconomy',
    description: 'Administrer les soldes, la boutique et les inventaires du serveur.',
    adminOnly: true,
    params: [],
    subcommands: [
      { name: 'ajouter-credits', description: 'Ajouter ou retirer des crédits à un membre' },
      { name: 'ajouter-article', description: 'Ajouter un article à la boutique' },
      { name: 'modifier-article', description: 'Modifier un article existant' },
      { name: 'supprimer-article', description: 'Supprimer un article de la boutique' },
      { name: 'donner-objet', description: 'Donner un objet à un membre' },
      { name: 'retirer-objet', description: 'Retirer un objet de l’inventaire d’un membre' },
      { name: 'reinitialiser', description: 'Réinitialiser l’économie du serveur' },
    ],
  }),

  // =========================================================================
  // 12. TICKETS (modTickets) — 2 commandes
  // =========================================================================
  defineCommand({
    name: 'ticket',
    category: 'Tickets',
    moduleKey: 'modTickets',
    description: 'Ouvrir un ticket ou envoyer le panneau interactif d’ouverture.',
    params: [
      {
        key: 'maxOpenPerUser',
        label: 'Tickets ouverts max par membre',
        description: 'Nombre simultané de tickets ouverts par utilisateur.',
        type: 'number',
        default: 3,
        min: 1,
        max: 10,
      },
    ],
    subcommands: [
      { name: 'panneau', description: 'Envoyer le panneau interactif d’ouverture de ticket' },
      { name: 'ouvrir', description: 'Ouvrir directement un ticket de support' },
    ],
  }),
  defineCommand({
    name: 'ticketmod',
    category: 'Tickets',
    moduleKey: 'modTickets',
    description: 'Outils staff pour gérer les tickets (ajouter, retirer, réclamer, fermer, transcript).',
    adminOnly: true,
    params: [],
    subcommands: [
      { name: 'ouvrir', description: 'Ouvrir un ticket pour un membre' },
      { name: 'ajouter', description: 'Ajouter un membre ou rôle au ticket' },
      { name: 'retirer', description: 'Retirer un membre du ticket' },
      { name: 'renommer', description: 'Renommer le salon du ticket' },
      { name: 'reclamer', description: 'Prendre en charge ce ticket' },
      { name: 'fermer', description: 'Fermer le ticket avec transcription' },
      { name: 'transcript', description: 'Générer la transcription du ticket' },
      { name: 'configurer', description: 'Configurer catégorie, logs et rôles staff' },
    ],
  }),

  // =========================================================================
  // 13. COMMUNAUTÉ & ENGAGEMENT — 7 commandes
  // =========================================================================
  defineCommand({
    name: 'concours',
    category: 'Communauté',
    moduleKey: 'modGiveaways',
    description: 'Créer, terminer, relancer et lister les concours (giveaways).',
    adminOnly: true,
    params: [
      {
        key: 'defaultWinners',
        label: 'Nombre de gagnants par défaut',
        description: 'Nombre de gagnants si non spécifié lors de la création.',
        type: 'number',
        default: 1,
        min: 1,
        max: 20,
      },
      {
        key: 'dmWinners',
        label: 'Notifier les gagnants en MP',
        description: 'Envoie un message privé automatique aux gagnants.',
        type: 'boolean',
        default: true,
      },
    ],
    subcommands: [
      { name: 'creer', description: 'Lancer un nouveau concours' },
      { name: 'terminer', description: 'Terminer un concours immédiatement' },
      { name: 'relancer', description: 'Tirer un nouveau gagnant' },
      { name: 'liste', description: 'Lister les concours actifs' },
    ],
  }),
  defineCommand({
    name: 'suggestion',
    category: 'Communauté',
    moduleKey: 'modSuggestions',
    description: 'Proposer une suggestion, y répondre ou configurer le salon dédié.',
    params: [],
    subcommands: [
      { name: 'proposer', description: 'Proposer une nouvelle suggestion' },
      { name: 'repondre', description: 'Accepter ou refuser une suggestion (staff)' },
      { name: 'liste', description: 'Afficher les suggestions récentes' },
      { name: 'configurer', description: 'Définir le salon des suggestions' },
    ],
  }),
  defineCommand({
    name: 'anniversaire',
    category: 'Communauté',
    moduleKey: 'modBirthdays',
    description: 'Enregistrer, consulter ou configurer les anniversaires du serveur.',
    params: [],
    subcommands: [
      { name: 'definir', description: 'Définir votre date d’anniversaire' },
      { name: 'liste', description: 'Voir les anniversaires enregistrés' },
      { name: 'supprimer', description: 'Supprimer votre anniversaire' },
      { name: 'configurer', description: 'Définir le salon d’annonce des anniversaires' },
    ],
  }),
  defineCommand({
    name: 'sondage',
    category: 'Communauté',
    moduleKey: 'modEngagement',
    description: 'Créer des sondages interactifs avec choix multiples, anonymat et durée.',
    params: [
      {
        key: 'defaultDurationMinutes',
        label: 'Durée par défaut (minutes)',
        description: 'Durée appliquée par défaut (0 = sans limite de temps).',
        type: 'number',
        default: 1440,
        min: 0,
        max: 43200,
      },
      {
        key: 'maxOptions',
        label: 'Choix maximum par sondage',
        description: 'Nombre maximum d’options autorisées (2 à 10).',
        type: 'number',
        default: 10,
        min: 2,
        max: 10,
      },
    ],
    subcommands: [
      { name: 'creer', description: 'Créer un nouveau sondage' },
      { name: 'terminer', description: 'Clôturer un sondage en cours' },
      { name: 'resultats', description: 'Afficher les résultats d’un sondage' },
    ],
  }),
  defineCommand({
    name: 'route-infini',
    category: 'Communauté',
    moduleKey: 'modEngagement',
    description: 'Configurer et suivre le jeu de comptage infini (Route de l’Infini).',
    params: [],
    subcommands: [
      { name: 'configurer', description: 'Définir le salon et les règles de comptage' },
      { name: 'statut', description: 'Voir le nombre actuel et le record du serveur' },
      { name: 'classement', description: 'Voir les meilleurs contributeurs' },
      { name: 'reinitialiser', description: 'Remettre le compteur à zéro' },
    ],
  }),
  defineCommand({
    name: 'calendrier-avent',
    category: 'Communauté',
    moduleKey: 'modEngagement',
    description: 'Ouvrir votre case du jour ou configurer le calendrier de l’Avent.',
    params: [],
    subcommands: [
      { name: 'ouvrir', description: 'Ouvrir la récompense du jour' },
      { name: 'configurer', description: 'Configurer une récompense pour un jour (1-25)' },
      { name: 'statut', description: 'Voir la progression et les récompenses' },
    ],
  }),
  defineCommand({
    name: 'starboard',
    category: 'Communauté',
    moduleKey: 'modEngagement',
    description: 'Mettre en avant les meilleurs messages récompensés par des étoiles.',
    adminOnly: true,
    params: [],
    subcommands: [
      { name: 'configurer', description: 'Configurer le salon, le seuil et l’émoji' },
      { name: 'statut', description: 'Afficher l’état du starboard' },
      { name: 'desactiver', description: 'Désactiver le starboard' },
    ],
  }),

  // =========================================================================
  // 14. VOCAUX TEMP. (modTempVoice) — 1 commande
  // =========================================================================
  defineCommand({
    name: 'vocal-temp',
    category: 'Vocaux Temp.',
    moduleKey: 'modTempVoice',
    description: 'Configurer les vocaux temporaires ou gérer votre salon vocal privé.',
    params: [],
    subcommands: [
      { name: 'configurer', description: 'Définir le salon créateur et la catégorie' },
      { name: 'bloquer', description: 'Bloquer un membre dans votre vocal temporaire' },
      { name: 'debloquer', description: 'Débloquer un membre dans votre vocal temporaire' },
      { name: 'limite', description: 'Définir la limite de places du salon' },
      { name: 'nom', description: 'Renommer votre salon vocal temporaire' },
      { name: 'transferer', description: 'Transférer la propriété du salon vocal' },
    ],
  }),

  // =========================================================================
  // 15. MINI-JEUX & FUN (modGames) — 3 commandes
  // =========================================================================
  defineCommand({
    name: 'jeu',
    category: 'Mini-Jeux',
    moduleKey: 'modGames',
    description: 'Jouer au Morpion, PFC, Quiz, Pendu ou Bingo (avec mise optionnelle).',
    params: [
      {
        key: 'minBet',
        label: 'Mise minimale',
        description: 'Mise minimale autorisée en crédits (0 = gratuit autorisé).',
        type: 'number',
        default: 10,
        min: 0,
        max: 100000,
      },
      {
        key: 'maxBet',
        label: 'Mise maximale',
        description: 'Plafond de mise autorisée par partie.',
        type: 'number',
        default: 5000,
        min: 0,
        max: 1000000,
      },
      {
        key: 'rewardMultiplier',
        label: 'Multiplicateur de gain',
        description: 'Facteur appliqué aux gains en cas de victoire.',
        type: 'number',
        default: 2,
        min: 1,
        max: 10,
      },
    ],
    subcommands: [
      { name: 'morpion', description: 'Défier un joueur au Morpion' },
      { name: 'pfc', description: 'Jouer à Pierre-Feuille-Ciseaux' },
      { name: 'quiz', description: 'Répondre à un quiz interactif' },
      { name: 'pendu', description: 'Jouer au jeu du Pendu' },
      { name: 'bingo', description: 'Trouver le nombre secret (Normal ou Chrono)' },
    ],
  }),
  defineCommand({
    name: 'fun',
    category: 'Mini-Jeux',
    moduleKey: 'modGames',
    description: 'Commandes amusantes : boule magique 8ball, blague, pile ou face, dé, ship.',
    params: [],
    subcommands: [
      { name: '8ball', description: 'Poser une question à la boule magique' },
      { name: 'blague', description: 'Afficher une blague aléatoire' },
      { name: 'pile-ou-face', description: 'Lancer une pièce' },
      { name: 'de', description: 'Lancer un dé configurable' },
      { name: 'ship', description: 'Calculer la compatibilité entre deux membres' },
    ],
  }),
  defineCommand({
    name: 'emotion',
    category: 'Mini-Jeux',
    moduleKey: 'modGames',
    description: 'Exprimer une émotion envers un membre (câlin, bisou, tape, danse...).',
    params: [],
    subcommands: [
      { name: 'calin', description: 'Faire un câlin à un membre' },
      { name: 'bisou', description: 'Envoyer un bisou à un membre' },
      { name: 'tape', description: 'Donner une petite tape amicale' },
      { name: 'danser', description: 'Danser seul ou avec un membre' },
      { name: 'chatouiller', description: 'Chatouiller un membre' },
      { name: 'saluer', description: 'Saluer chaleureusement un membre' },
    ],
  }),

  // =========================================================================
  // 16. LOGS (modLogs) — 1 commande
  // =========================================================================
  defineCommand({
    name: 'logs',
    category: 'Logs',
    moduleKey: 'modLogs',
    description: 'Configurer le salon des logs, les événements suivis et les salons ignorés.',
    adminOnly: true,
    params: [],
    subcommands: [
      { name: 'configurer', description: 'Définir le salon et la couleur des logs' },
      { name: 'statut', description: 'Voir les événements journalisés et salons ignorés' },
      { name: 'ignorer-salon', description: 'Ignorer ou réactiver un salon dans les logs' },
      { name: 'evenement', description: 'Activer ou désactiver un type d’événement log' },
    ],
  }),
];

export const CONTEXT_MENU_CATALOG: ContextMenuDefinitionMeta[] = [
  {
    name: 'Déplacer ce message',
    type: 'MESSAGE',
    category: 'Déplacement',
    moduleKey: 'modModeration',
    description: 'Déplacer le message ciblé vers un autre salon.',
  },
  {
    name: 'Déplacer vers mon vocal',
    type: 'USER',
    category: 'Déplacement',
    moduleKey: 'modModeration',
    description: 'Déplacer le membre ciblé vers votre salon vocal actuel.',
  },
  {
    name: 'Signaler ce message',
    type: 'MESSAGE',
    category: 'Signalements',
    moduleKey: 'modReports',
    description: 'Signaler ce message à l’équipe de modération.',
  },
  {
    name: 'Signaler cet utilisateur',
    type: 'USER',
    category: 'Signalements',
    moduleKey: 'modReports',
    description: 'Signaler cet utilisateur à l’équipe de modération.',
  },
];

export const COMMAND_BY_NAME: ReadonlyMap<string, CommandDefinitionMeta> = new Map(
  COMMAND_CATALOG.map((cmd) => [cmd.name, cmd]),
);

export const MODULE_BY_KEY: ReadonlyMap<ModuleKey, ModuleDefinition> = new Map(
  MODULE_DEFINITIONS.map((mod) => [mod.key, mod]),
);

export function getCommandMeta(commandName: string): CommandDefinitionMeta | undefined {
  return COMMAND_BY_NAME.get(commandName);
}

function validateParamValue(
  schema: CommandParamSchema,
  value: unknown,
): { ok: true; value: number | boolean | string } | { ok: false; error: string } {
  if (schema.type === 'number') {
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      return { ok: false, error: `Le paramètre "${schema.key}" doit être un nombre valide.` };
    }
    if (schema.min !== undefined && value < schema.min) {
      return { ok: false, error: `Le paramètre "${schema.key}" doit être >= ${schema.min}.` };
    }
    if (schema.max !== undefined && value > schema.max) {
      return { ok: false, error: `Le paramètre "${schema.key}" doit être <= ${schema.max}.` };
    }
    return { ok: true, value };
  }

  if (schema.type === 'boolean') {
    if (typeof value !== 'boolean') {
      return { ok: false, error: `Le paramètre "${schema.key}" doit être un booléen.` };
    }
    return { ok: true, value };
  }

  if (schema.type === 'string') {
    if (typeof value !== 'string') {
      return { ok: false, error: `Le paramètre "${schema.key}" doit être une chaîne de caractères.` };
    }
    if (schema.maxLength !== undefined && value.length > schema.maxLength) {
      return { ok: false, error: `Le paramètre "${schema.key}" ne doit pas dépasser ${schema.maxLength} caractères.` };
    }
    return { ok: true, value };
  }

  if (schema.type === 'select') {
    if (typeof value !== 'string') {
      return { ok: false, error: `Le paramètre "${schema.key}" doit être une option valide.` };
    }
    const allowed = (schema.options ?? []).map((opt) => opt.value);
    if (!allowed.includes(value)) {
      return { ok: false, error: `Valeur invalide pour "${schema.key}". Options : ${allowed.join(', ')}.` };
    }
    return { ok: true, value };
  }

  return { ok: false, error: `Type de paramètre inconnu pour "${schema.key}".` };
}

/**
 * Merges a command's catalog default parameters with persisted customParams (JSON string or object).
 * Invalid or out-of-range persisted values gracefully fall back to catalog defaults.
 */
export function mergeCommandParams(
  commandName: string,
  rawCustomParams?: string | Record<string, unknown> | null,
): Record<string, number | boolean | string> {
  const meta = COMMAND_BY_NAME.get(commandName);
  if (!meta) return {};

  const merged: Record<string, number | boolean | string> = { ...meta.defaultParams };
  if (!rawCustomParams) return merged;

  let parsed: Record<string, unknown> | null = null;
  if (typeof rawCustomParams === 'string') {
    try {
      const candidate = JSON.parse(rawCustomParams);
      if (candidate && typeof candidate === 'object' && !Array.isArray(candidate)) {
        parsed = candidate as Record<string, unknown>;
      }
    } catch {
      parsed = null;
    }
  } else if (typeof rawCustomParams === 'object' && !Array.isArray(rawCustomParams)) {
    parsed = rawCustomParams;
  }

  if (!parsed) return merged;

  for (const param of meta.params) {
    if (!(param.key in parsed)) continue;
    const check = validateParamValue(param, parsed[param.key]);
    if (check.ok) {
      merged[param.key] = check.value;
    }
  }

  return merged;
}

export interface CommandConfigPatchInput {
  enabled?: boolean;
  allowedRoleIds?: string[];
  blockedRoleIds?: string[];
  allowedChannelIds?: string[];
  blockedChannelIds?: string[];
  cooldownSeconds?: number;
  customParams?: Record<string, unknown>;
  customEmbed?: EmbedTemplateConfig | null;
}

export interface ValidatedCommandConfigPatch {
  enabled?: boolean;
  allowedRoleIds?: string[];
  blockedRoleIds?: string[];
  allowedChannelIds?: string[];
  blockedChannelIds?: string[];
  cooldownSeconds?: number;
  customParams?: Record<string, number | boolean | string>;
  customEmbed?: EmbedTemplateConfig | null;
}

const SNOWFLAKE_RE = /^\d{17,20}$/;

function validateSnowflakeArray(
  field: string,
  value: unknown,
): { ok: true; value: string[] } | { ok: false; error: string } {
  if (!Array.isArray(value)) {
    return { ok: false, error: `Le champ "${field}" doit être un tableau d’identifiants Discord.` };
  }
  const unique: string[] = [];
  for (const item of value) {
    if (typeof item !== 'string' || !SNOWFLAKE_RE.test(item.trim())) {
      return { ok: false, error: `Identifiant Discord invalide dans "${field}".` };
    }
    const trimmed = item.trim();
    if (!unique.includes(trimmed)) {
      unique.push(trimmed);
    }
  }
  return { ok: true, value: unique };
}

/**
 * Validates a partial command configuration patch from the Dashboard API against COMMAND_CATALOG.
 */
export function validateCommandConfigPatch(
  commandName: string,
  patch: unknown,
): { ok: true; data: ValidatedCommandConfigPatch } | { ok: false; error: string } {
  const meta = COMMAND_BY_NAME.get(commandName);
  if (!meta) {
    return { ok: false, error: `Commande "${commandName}" introuvable dans le catalogue.` };
  }
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) {
    return { ok: false, error: 'Corps de requête invalide.' };
  }

  const raw = patch as Record<string, unknown>;
  const data: ValidatedCommandConfigPatch = {};

  if ('enabled' in raw && raw.enabled !== undefined) {
    if (typeof raw.enabled !== 'boolean') {
      return { ok: false, error: 'Le champ "enabled" doit être un booléen.' };
    }
    data.enabled = raw.enabled;
  }

  const arrayFields = [
    'allowedRoleIds',
    'blockedRoleIds',
    'allowedChannelIds',
    'blockedChannelIds',
  ] as const;

  for (const field of arrayFields) {
    if (field in raw && raw[field] !== undefined) {
      const check = validateSnowflakeArray(field, raw[field]);
      if (!check.ok) return check;
      data[field] = check.value;
    }
  }

  if ('cooldownSeconds' in raw && raw.cooldownSeconds !== undefined) {
    if (
      typeof raw.cooldownSeconds !== 'number' ||
      !Number.isInteger(raw.cooldownSeconds) ||
      raw.cooldownSeconds < 0 ||
      raw.cooldownSeconds > 86400
    ) {
      return { ok: false, error: 'Le champ "cooldownSeconds" doit être un entier entre 0 et 86400.' };
    }
    data.cooldownSeconds = raw.cooldownSeconds;
  }

  if ('customParams' in raw && raw.customParams !== undefined) {
    if (!raw.customParams || typeof raw.customParams !== 'object' || Array.isArray(raw.customParams)) {
      return { ok: false, error: 'Le champ "customParams" doit être un objet JSON.' };
    }
    const rawCustom = raw.customParams as Record<string, unknown>;
    const paramMap = new Map(meta.params.map((p) => [p.key, p]));
    const validatedParams: Record<string, number | boolean | string> = {};

    for (const [key, val] of Object.entries(rawCustom)) {
      const schema = paramMap.get(key);
      if (!schema) {
        return { ok: false, error: `Paramètre inconnu "${key}" pour la commande "${commandName}".` };
      }
      const check = validateParamValue(schema, val);
      if (!check.ok) return check;
      validatedParams[key] = check.value;
    }
    data.customParams = validatedParams;
  }

  if ('customEmbed' in raw && raw.customEmbed !== undefined) {
    if (raw.customEmbed === null) {
      data.customEmbed = null;
    } else {
      const check = validateEmbedTemplate(raw.customEmbed);
      if (!check.ok) return check;
      data.customEmbed = check.value;
    }
  }

  return { ok: true, data };
}
