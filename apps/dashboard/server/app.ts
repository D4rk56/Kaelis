import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { prisma as defaultPrisma, type PrismaClient } from '@bot/database';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import express, { type Express, type NextFunction, type Request, type Response } from 'express';
import { createAuthRouter, createDiscordOAuthClient, type OAuthClient } from './auth.js';
import {
  createAuthMiddleware,
  createDefaultBotGuildChecker,
  type BotGuildChecker,
} from './middleware.js';
import { createGuildsRouter } from './routes/guilds.js';

export interface DashboardAppDeps {
  prisma?: PrismaClient;
  oauthClient?: OAuthClient;
  botGuildChecker?: BotGuildChecker;
  sessionSecret?: string;
  dashboardUrl?: string;
  clientDistDir?: string;
  demoMode?: boolean;
}

export interface DashboardAppContext {
  app: Express;
  prisma: PrismaClient;
  demoMode: boolean;
  dashboardUrl: string;
}

export function createDashboardApp(deps: DashboardAppDeps = {}): DashboardAppContext {
  const isTestEnv = process.env.NODE_ENV === 'test';
  const isProduction = process.env.NODE_ENV === 'production';

  const resolvedSecret =
    deps.sessionSecret ??
    process.env.SESSION_SECRET ??
    (isTestEnv ? 'kaelis-vitest-session-secret-minimum-32-chars' : '');

  if (!isTestEnv && (!resolvedSecret || resolvedSecret.length < 32)) {
    throw new Error(
      'SESSION_SECRET est obligatoire et doit contenir au moins 32 caractères en environnement non-test.',
    );
  }

  const prisma = deps.prisma ?? defaultPrisma;
  const oauthClient = deps.oauthClient ?? createDiscordOAuthClient();
  const botGuildChecker =
    deps.botGuildChecker ??
    createDefaultBotGuildChecker(prisma, {
      botToken: process.env.DISCORD_TOKEN,
    });
  const dashboardUrl = deps.dashboardUrl ?? process.env.DASHBOARD_URL ?? 'http://localhost:5173';
  const demoMode = deps.demoMode ?? (process.env.DEMO_MODE === 'true');

  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const clientDistDir = deps.clientDistDir ?? path.resolve(__dirname, '../dist-client');
  const indexHtmlPath = path.join(clientDistDir, 'index.html');
  const hasClientDist = fs.existsSync(clientDistDir) && fs.existsSync(indexHtmlPath);

  const app = express();
  app.use(cors({ origin: dashboardUrl, credentials: true }));
  app.use(express.json());
  app.use(cookieParser());

  // Santé de l'API (route publique)
  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true, demoMode });
  });

  // Authentification Discord OAuth2
  app.use(
    '/auth',
    createAuthRouter({
      prisma,
      oauthClient,
      sessionSecret: resolvedSecret,
      dashboardUrl,
      isProduction,
    }),
  );

  // Middlewares d'authentification et de contrôle administrateur par serveur
  const { requireAuth, requireGuildAdmin } = createAuthMiddleware({
    prisma,
    oauthClient,
    botGuildChecker,
    sessionSecret: resolvedSecret,
    dashboardUrl,
    isProduction,
  });

  // API protégée des serveurs Discord
  app.use(
    '/api',
    createGuildsRouter({
      prisma,
      botGuildChecker,
      requireAuth,
      requireGuildAdmin,
      demoMode,
    }),
  );

  // Protection stricte des routes de pages /guilds/:id et /guilds/:id/*
  const serveGuildPage = (_req: Request, res: Response) => {
    if (hasClientDist) {
      res.sendFile(indexHtmlPath);
      return;
    }
    res.status(200).type('html').send('<!DOCTYPE html><html lang="fr"><body><div id="root"></div></body></html>');
  };

  app.get('/guilds/:id', requireAuth, requireGuildAdmin, serveGuildPage);
  app.get('/guilds/:id/{*splat}', requireAuth, requireGuildAdmin, serveGuildPage);

  // Routes /api et /auth inconnues -> 404 JSON (jamais de fallback HTML)
  app.use('/api', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'Route API introuvable.' });
  });
  app.use('/auth', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'Route d’authentification introuvable.' });
  });

  // Frontend compilé en production + SPA fallback (en excluant /api et /auth)
  if (hasClientDist) {
    app.use(express.static(clientDistDir));
    app.get('/{*splat}', (req: Request, res: Response, next: NextFunction) => {
      if (req.path.startsWith('/api') || req.path.startsWith('/auth')) {
        return next();
      }
      res.sendFile(indexHtmlPath);
    });
  }

  // Gestion propre des erreurs JSON malformées et erreurs internes
  app.use((err: unknown, req: Request, res: Response, next: NextFunction) => {
    if (res.headersSent) {
      next(err);
      return;
    }
    if (err instanceof SyntaxError && 'status' in err && (err as { status?: number }).status === 400) {
      console.error('[Dashboard API] Erreur requête:', {
        method: req.method,
        route: req.originalUrl,
        status: 400,
        error: err.message,
      });
      res.status(400).json({ error: 'Corps JSON malformé.' });
      return;
    }
    console.error('[Dashboard API] Erreur interne:', {
      method: req.method,
      route: req.originalUrl,
      status: 500,
      error: err instanceof Error ? err.stack ?? err.message : String(err),
    });
    res.status(500).json({ error: 'Erreur interne du serveur.' });
  });

  return {
    app,
    prisma,
    demoMode,
    dashboardUrl,
  };
}
