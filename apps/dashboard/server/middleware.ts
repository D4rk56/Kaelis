import { hasDiscordAdminPermission, type PrismaClient } from '@bot/database';
import type { NextFunction, Request, Response } from 'express';
import {
  buildCookieOptions,
  DiscordApiError,
  SESSION_COOKIE_NAME,
  verifySignedTokenValue,
  type DiscordGuild,
  type OAuthClient,
} from './auth.js';

export const GUILDS_REFRESH_TTL_MS = 60_000;

export interface BotGuildChecker {
  isBotInGuild(guildId: string): Promise<boolean>;
}

export interface AuthUserView {
  id: string;
  username: string;
  globalName: string | null;
  avatar: string | null;
}

export interface AuthenticatedRequest extends Request {
  authSessionId?: string;
  authUser?: AuthUserView;
  userGuilds?: DiscordGuild[];
}

export interface DefaultBotGuildCheckerOptions {
  botToken?: string;
  crossCheckRest?: boolean;
  fetchImpl?: typeof fetch;
}

async function fetchAllBotGuildIds(botToken: string, fetchImpl: typeof fetch): Promise<Set<string>> {
  const guildIds = new Set<string>();
  let after: string | undefined;

  while (true) {
    const params = new URLSearchParams({ limit: '200' });
    if (after) {
      params.set('after', after);
    }

    const res = await fetchImpl(`https://discord.com/api/v10/users/@me/guilds?${params.toString()}`, {
      headers: { Authorization: `Bot ${botToken}` },
    });

    if (!res.ok) {
      throw new DiscordApiError(res.status, `Impossible de vérifier les serveurs du bot (${res.status}).`);
    }

    const page = (await res.json()) as Array<{ id: string }>;
    for (const guild of page) {
      guildIds.add(guild.id);
    }

    if (page.length < 200) {
      break;
    }
    after = page[page.length - 1]?.id;
    if (!after) {
      break;
    }
  }

  return guildIds;
}

export function createDefaultBotGuildChecker(
  prisma: PrismaClient,
  options: DefaultBotGuildCheckerOptions = {},
): BotGuildChecker {
  const botToken = options.botToken;
  const crossCheckRest = options.crossCheckRest === true;
  const fetchFn = options.fetchImpl ?? fetch;

  return {
    async isBotInGuild(guildId: string): Promise<boolean> {
      if (!guildId) return false;

      const config = await prisma.guildConfig.findUnique({
        where: { id: guildId },
        select: { botInstalled: true },
      });

      const dbInstalled = config?.botInstalled === true;
      if (!botToken || !crossCheckRest) {
        return dbInstalled;
      }

      if (!dbInstalled) {
        return false;
      }

      const restGuildIds = await fetchAllBotGuildIds(botToken, fetchFn);
      return restGuildIds.has(guildId);
    },
  };
}

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function prefersJsonResponse(req: Request): boolean {
  if (req.originalUrl.startsWith('/api/') || req.originalUrl === '/api' || req.originalUrl.startsWith('/auth/')) {
    return true;
  }
  const accept = req.headers.accept ?? '';
  return accept.includes('application/json');
}

export function sendAuthError(req: Request, res: Response, status: 401 | 403 | 502, message: string): void {
  if (prefersJsonResponse(req)) {
    res.status(status).json({ error: message });
    return;
  }

  const title = status === 401 ? 'Authentification requise' : status === 403 ? 'Accès refusé' : 'Erreur Discord';
  const actionLink = status === 401
    ? '<a href="/auth/login" style="display:inline-block;margin-top:16px;padding:10px 18px;background:#5865F2;color:#fff;border-radius:8px;text-decoration:none;font-weight:600;">Se connecter avec Discord</a>'
    : '<a href="/" style="display:inline-block;margin-top:16px;padding:10px 18px;background:#334155;color:#fff;border-radius:8px;text-decoration:none;font-weight:600;">Retour à l’accueil</a>';

  res.status(status).type('html').send(`<!DOCTYPE html>
<html lang="fr">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${status} — ${escapeHtml(title)} | Kaelis</title>
  </head>
  <body style="margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#0b0e14;color:#f1f5f9;font-family:system-ui,-apple-system,sans-serif;">
    <main style="max-width:460px;padding:32px;border:1px solid #1e293b;border-radius:16px;background:#121722;text-align:center;">
      <p style="margin:0 0 8px;color:#818cf8;font-weight:700;font-size:14px;">HTTP ${status}</p>
      <h1 style="margin:0 0 12px;font-size:22px;">${escapeHtml(title)}</h1>
      <p style="margin:0;color:#94a3b8;line-height:1.5;">${escapeHtml(message)}</p>
      ${actionLink}
    </main>
  </body>
</html>`);
}

function parseStoredGuilds(raw: string): DiscordGuild[] {
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (g): g is DiscordGuild =>
        Boolean(g) &&
        typeof g === 'object' &&
        typeof g.id === 'string' &&
        typeof g.permissions === 'string',
    );
  } catch {
    return [];
  }
}

function isUnauthorizedDiscordError(err: unknown): boolean {
  if (err instanceof DiscordApiError && err.status === 401) {
    return true;
  }
  if (err && typeof err === 'object') {
    const status = (err as { status?: unknown }).status;
    if (status === 401) return true;
    const message = (err as { message?: unknown }).message;
    if (typeof message === 'string' && /\b401\b|unauthorized/i.test(message)) {
      return true;
    }
  }
  return false;
}

export interface MiddlewareDeps {
  prisma: PrismaClient;
  oauthClient: OAuthClient;
  botGuildChecker: BotGuildChecker;
  sessionSecret: string;
  dashboardUrl: string;
  isProduction: boolean;
}

export function createAuthMiddleware(deps: MiddlewareDeps) {
  const { prisma, oauthClient, botGuildChecker, sessionSecret, dashboardUrl, isProduction } = deps;

  async function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    const rawCookie = typeof req.cookies?.[SESSION_COOKIE_NAME] === 'string'
      ? req.cookies[SESSION_COOKIE_NAME]
      : '';

    const sessionId = rawCookie ? verifySignedTokenValue(rawCookie, sessionSecret) : null;
    if (!sessionId) {
      sendAuthError(req, res, 401, 'Authentification Discord requise.');
      return;
    }

    const session = await prisma.dashboardSession.findUnique({
      where: { id: sessionId },
    });

    if (!session || session.expiresAt.getTime() <= Date.now()) {
      if (session) {
        await prisma.dashboardSession.deleteMany({ where: { id: session.id } });
      }
      res.clearCookie(SESSION_COOKIE_NAME, buildCookieOptions(req, dashboardUrl, isProduction));
      sendAuthError(req, res, 401, 'Session expirée. Veuillez vous reconnecter avec Discord.');
      return;
    }

    let guilds = parseStoredGuilds(session.guildsJson);

    if (Date.now() - session.guildsUpdatedAt.getTime() > GUILDS_REFRESH_TTL_MS) {
      try {
        const freshGuilds = await oauthClient.getUserGuilds(session.accessToken);
        guilds = freshGuilds;
        await prisma.dashboardSession.update({
          where: { id: session.id },
          data: {
            guildsJson: JSON.stringify(freshGuilds),
            guildsUpdatedAt: new Date(),
          },
        });
      } catch (err) {
        if (isUnauthorizedDiscordError(err)) {
          await prisma.dashboardSession.deleteMany({ where: { id: session.id } });
          res.clearCookie(SESSION_COOKIE_NAME, buildCookieOptions(req, dashboardUrl, isProduction));
          sendAuthError(req, res, 401, 'Votre jeton Discord a été révoqué. Veuillez vous reconnecter.');
          return;
        }
        sendAuthError(req, res, 502, 'Impossible de rafraîchir vos permissions Discord pour le moment.');
        return;
      }
    }

    req.authSessionId = session.id;
    req.authUser = {
      id: session.userId,
      username: session.username,
      globalName: session.globalName,
      avatar: session.avatar,
    };
    req.userGuilds = guilds;
    next();
  }

  async function requireGuildAdmin(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    const rawId = req.params.id;
    const guildId = typeof rawId === 'string' ? rawId : Array.isArray(rawId) ? rawId[0] : '';

    if (!guildId) {
      sendAuthError(req, res, 403, 'Identifiant de serveur Discord invalide.');
      return;
    }

    const botPresent = await botGuildChecker.isBotInGuild(guildId);
    if (!botPresent) {
      sendAuthError(req, res, 403, 'Le bot Kaelis n’est pas installé sur ce serveur.');
      return;
    }

    const userGuild = (req.userGuilds ?? []).find((g) => g.id === guildId);
    if (!userGuild || !hasDiscordAdminPermission(userGuild.permissions, userGuild.owner)) {
      sendAuthError(req, res, 403, 'Permission Administrateur Discord requise pour gérer ce serveur.');
      return;
    }

    next();
  }

  return {
    requireAuth,
    requireGuildAdmin,
  };
}
