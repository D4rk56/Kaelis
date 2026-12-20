import crypto from 'node:crypto';
import type { PrismaClient } from '@bot/database';
import { Router, type Request, type Response } from 'express';

export const SESSION_COOKIE_NAME = 'kaelis_session';
export const OAUTH_STATE_COOKIE_NAME = 'kaelis_oauth_state';
export const OAUTH_STATE_TTL_MS = 10 * 60 * 1000;
export const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export interface DiscordUser {
  id: string;
  username: string;
  global_name?: string | null;
  avatar?: string | null;
}

export interface DiscordGuild {
  id: string;
  name: string;
  icon: string | null;
  owner: boolean;
  permissions: string;
}

export interface OAuthTokenResponse {
  access_token: string;
  token_type: string;
  expires_in: number;
  refresh_token?: string;
  scope: string;
}

export interface OAuthClient {
  getAuthorizeUrl(state: string): string;
  exchangeCode(code: string): Promise<OAuthTokenResponse>;
  getUser(accessToken: string): Promise<DiscordUser>;
  getUserGuilds(accessToken: string): Promise<DiscordGuild[]>;
}

export class DiscordApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'DiscordApiError';
    this.status = status;
  }
}

export interface DiscordOAuthConfig {
  clientId?: string;
  clientSecret?: string;
  redirectUri?: string;
  fetchImpl?: typeof fetch;
}

export function createDiscordOAuthClient(config: DiscordOAuthConfig = {}): OAuthClient {
  const clientId = config.clientId ?? process.env.DISCORD_CLIENT_ID ?? '';
  const clientSecret = config.clientSecret ?? process.env.DISCORD_CLIENT_SECRET ?? '';
  const redirectUri = config.redirectUri ?? process.env.DISCORD_REDIRECT_URI ?? 'http://localhost:3001/auth/callback';
  const fetchFn = config.fetchImpl ?? fetch;

  return {
    getAuthorizeUrl(state: string): string {
      if (!clientId) {
        throw new Error('DISCORD_CLIENT_ID est requis pour l’authentification OAuth2.');
      }
      const params = new URLSearchParams({
        client_id: clientId,
        redirect_uri: redirectUri,
        response_type: 'code',
        scope: 'identify guilds',
        state,
      });
      return `https://discord.com/api/oauth2/authorize?${params.toString()}`;
    },

    async exchangeCode(code: string): Promise<OAuthTokenResponse> {
      if (!clientId || !clientSecret) {
        throw new DiscordApiError(500, 'Configuration Discord OAuth2 incomplète (clientId/clientSecret).');
      }
      const body = new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        grant_type: 'authorization_code',
        code,
        redirect_uri: redirectUri,
      });

      const res = await fetchFn('https://discord.com/api/v10/oauth2/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: body.toString(),
      });

      if (!res.ok) {
        throw new DiscordApiError(res.status, `Échec de l’échange du code OAuth2 Discord (${res.status}).`);
      }

      return (await res.json()) as OAuthTokenResponse;
    },

    async getUser(accessToken: string): Promise<DiscordUser> {
      const res = await fetchFn('https://discord.com/api/v10/users/@me', {
        headers: { Authorization: `Bearer ${accessToken}` },
      });

      if (!res.ok) {
        throw new DiscordApiError(res.status, `Impossible de récupérer le profil Discord (${res.status}).`);
      }

      return (await res.json()) as DiscordUser;
    },

    async getUserGuilds(accessToken: string): Promise<DiscordGuild[]> {
      const res = await fetchFn('https://discord.com/api/v10/users/@me/guilds', {
        headers: { Authorization: `Bearer ${accessToken}` },
      });

      if (!res.ok) {
        throw new DiscordApiError(res.status, `Impossible de récupérer les serveurs Discord (${res.status}).`);
      }

      return (await res.json()) as DiscordGuild[];
    },
  };
}

export function safeEqualStrings(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) {
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

function computeHmac(payload: string, secret: string): string {
  return crypto.createHmac('sha256', secret).update(payload).digest('base64url');
}

export function signTokenValue(payload: string, secret: string): string {
  const sig = computeHmac(payload, secret);
  return `${payload}.${sig}`;
}

export function verifySignedTokenValue(token: string, secret: string): string | null {
  if (!token || typeof token !== 'string') return null;
  const lastDot = token.lastIndexOf('.');
  if (lastDot <= 0) return null;

  const payload = token.slice(0, lastDot);
  const sig = token.slice(lastDot + 1);
  if (!payload || !sig) return null;

  const expectedSig = computeHmac(payload, secret);
  if (!safeEqualStrings(sig, expectedSig)) {
    return null;
  }
  return payload;
}

export function isSecureRequest(req: Request, dashboardUrl: string, isProduction: boolean): boolean {
  if (req.secure) return true;
  if (req.headers['x-forwarded-proto'] === 'https') return true;
  if (isProduction && dashboardUrl.startsWith('https://')) return true;
  return isProduction;
}

export function buildCookieOptions(req: Request, dashboardUrl: string, isProduction: boolean, maxAgeMs?: number) {
  return {
    httpOnly: true,
    sameSite: 'lax' as const,
    secure: isSecureRequest(req, dashboardUrl, isProduction),
    path: '/',
    ...(maxAgeMs !== undefined ? { maxAge: maxAgeMs } : {}),
  };
}

export interface AuthRouterDeps {
  prisma: PrismaClient;
  oauthClient: OAuthClient;
  sessionSecret: string;
  dashboardUrl: string;
  isProduction: boolean;
}

export function createAuthRouter(deps: AuthRouterDeps): Router {
  const { prisma, oauthClient, sessionSecret, dashboardUrl, isProduction } = deps;
  const router = Router();

  router.get('/login', (req: Request, res: Response) => {
    const state = crypto.randomBytes(24).toString('hex');
    const expiresAtMs = Date.now() + OAUTH_STATE_TTL_MS;
    const signedStateCookie = signTokenValue(`${state}:${expiresAtMs}`, sessionSecret);

    res.cookie(
      OAUTH_STATE_COOKIE_NAME,
      signedStateCookie,
      buildCookieOptions(req, dashboardUrl, isProduction, OAUTH_STATE_TTL_MS),
    );

    const authorizeUrl = oauthClient.getAuthorizeUrl(state);
    res.redirect(authorizeUrl);
  });

  router.get('/callback', async (req: Request, res: Response) => {
    const rawCookie = typeof req.cookies?.[OAUTH_STATE_COOKIE_NAME] === 'string'
      ? req.cookies[OAUTH_STATE_COOKIE_NAME]
      : '';

    res.clearCookie(OAUTH_STATE_COOKIE_NAME, buildCookieOptions(req, dashboardUrl, isProduction));

    if (typeof req.query.error === 'string') {
      res.status(401).json({ error: 'Authentification Discord annulée ou refusée.' });
      return;
    }

    const code = typeof req.query.code === 'string' ? req.query.code : '';
    const queryState = typeof req.query.state === 'string' ? req.query.state : '';

    if (!code || !queryState || !rawCookie) {
      res.status(400).json({ error: 'Paramètres OAuth2 manquants ou invalides.' });
      return;
    }

    const verifiedPayload = verifySignedTokenValue(rawCookie, sessionSecret);
    if (!verifiedPayload) {
      res.status(400).json({ error: 'État OAuth2 invalide.' });
      return;
    }

    const sepIdx = verifiedPayload.lastIndexOf(':');
    if (sepIdx <= 0) {
      res.status(400).json({ error: 'État OAuth2 corrompu.' });
      return;
    }

    const expectedState = verifiedPayload.slice(0, sepIdx);
    const expiresAtMs = Number(verifiedPayload.slice(sepIdx + 1));

    if (!Number.isFinite(expiresAtMs) || Date.now() > expiresAtMs) {
      res.status(400).json({ error: 'État OAuth2 expiré. Veuillez réessayer.' });
      return;
    }

    if (!safeEqualStrings(queryState, expectedState)) {
      res.status(400).json({ error: 'Vérification anti-CSRF OAuth2 échouée.' });
      return;
    }

    try {
      const tokenData = await oauthClient.exchangeCode(code);
      const [user, guilds] = await Promise.all([
        oauthClient.getUser(tokenData.access_token),
        oauthClient.getUserGuilds(tokenData.access_token),
      ]);

      const now = new Date();
      const expiresAt = new Date(now.getTime() + SESSION_TTL_MS);
      const sessionId = crypto.randomBytes(32).toString('hex');

      await prisma.dashboardSession.create({
        data: {
          id: sessionId,
          userId: user.id,
          username: user.username,
          globalName: user.global_name ?? null,
          avatar: user.avatar ?? null,
          accessToken: tokenData.access_token,
          guildsJson: JSON.stringify(guilds),
          guildsUpdatedAt: now,
          expiresAt,
        },
      });

      const signedSession = signTokenValue(sessionId, sessionSecret);
      res.cookie(
        SESSION_COOKIE_NAME,
        signedSession,
        buildCookieOptions(req, dashboardUrl, isProduction, SESSION_TTL_MS),
      );

      res.redirect(dashboardUrl || '/');
    } catch (err) {
      const status = err instanceof DiscordApiError && err.status === 401 ? 401 : 502;
      res.status(status).json({ error: 'Échec de l’authentification auprès de Discord.' });
    }
  });

  // POST uniquement pour éviter les déconnexions CSRF via <img> / liens GET
  router.post('/logout', async (req: Request, res: Response) => {
    const rawSession = typeof req.cookies?.[SESSION_COOKIE_NAME] === 'string'
      ? req.cookies[SESSION_COOKIE_NAME]
      : '';

    const sessionId = rawSession ? verifySignedTokenValue(rawSession, sessionSecret) : null;
    if (sessionId) {
      await prisma.dashboardSession.deleteMany({ where: { id: sessionId } });
    }

    res.clearCookie(SESSION_COOKIE_NAME, buildCookieOptions(req, dashboardUrl, isProduction));
    res.status(200).json({ ok: true });
  });

  router.get('/me', async (req: Request, res: Response) => {
    const rawSession = typeof req.cookies?.[SESSION_COOKIE_NAME] === 'string'
      ? req.cookies[SESSION_COOKIE_NAME]
      : '';

    const sessionId = rawSession ? verifySignedTokenValue(rawSession, sessionSecret) : null;
    if (!sessionId) {
      res.status(401).json({ authenticated: false, error: 'Authentification Discord requise.' });
      return;
    }

    const session = await prisma.dashboardSession.findUnique({
      where: { id: sessionId },
      select: {
        id: true,
        userId: true,
        username: true,
        globalName: true,
        avatar: true,
        expiresAt: true,
      },
    });

    if (!session || session.expiresAt.getTime() <= Date.now()) {
      if (session) {
        await prisma.dashboardSession.deleteMany({ where: { id: session.id } });
      }
      res.clearCookie(SESSION_COOKIE_NAME, buildCookieOptions(req, dashboardUrl, isProduction));
      res.status(401).json({ authenticated: false, error: 'Authentification Discord requise.' });
      return;
    }

    res.status(200).json({
      authenticated: true,
      user: {
        id: session.userId,
        username: session.username,
        globalName: session.globalName,
        avatar: session.avatar,
      },
    });
  });

  return router;
}
