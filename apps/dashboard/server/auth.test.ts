import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import type { Server } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { configureSqlitePragmas, createPrismaClient, type PrismaClient } from '@bot/database';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createDashboardApp } from './app.js';
import {
  DiscordApiError,
  type DiscordGuild,
  type DiscordUser,
  type OAuthClient,
} from './auth.js';
import { createDefaultBotGuildChecker } from './middleware.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '../../..');
const prismaCliPath = path.join(repoRoot, 'node_modules/prisma/build/index.js');
const prismaConfigPath = path.join(repoRoot, 'packages/database/prisma.config.ts');

const TEST_SESSION_SECRET = 'super-secret-vitest-key-with-more-than-32-chars!';
const GUILD_ADMIN = '111111111111111111';
const GUILD_OWNER = '222222222222222222';
const GUILD_NO_ADMIN = '333333333333333333';
const GUILD_NO_BOT = '444444444444444444';
const GUILD_ADMIN_64BIT = '555555555555555555';

function extractCookies(res: Response, jar: Map<string, string>): void {
  const headers = res.headers as unknown as { getSetCookie?: () => string[] };
  const setCookies = typeof headers.getSetCookie === 'function' ? headers.getSetCookie() : [];
  for (const raw of setCookies) {
    const firstPart = raw.split(';')[0] ?? '';
    const eqIdx = firstPart.indexOf('=');
    if (eqIdx <= 0) continue;
    const name = firstPart.slice(0, eqIdx).trim();
    const val = firstPart.slice(eqIdx + 1).trim();
    if (!val || raw.toLowerCase().includes('max-age=0')) {
      jar.delete(name);
    } else {
      jar.set(name, val);
    }
  }
}

function cookieHeader(jar: Map<string, string>): string {
  return [...jar.entries()].map(([k, v]) => `${k}=${v}`).join('; ');
}

describe('Dashboard OAuth2, Guild Admin Auth & Config APIs', () => {
  let tempDir: string;
  let prisma: PrismaClient;
  let server: Server;
  let baseUrl: string;
  let clientDistDir: string;

  let currentUser: DiscordUser;
  let currentGuilds: DiscordGuild[];
  let shouldThrow401OnGuilds = false;
  let getUserGuildsCalls = 0;

  const mockOAuthClient: OAuthClient = {
    getAuthorizeUrl(state: string): string {
      return `https://discord.com/api/oauth2/authorize?client_id=test-client&response_type=code&scope=identify%20guilds&state=${encodeURIComponent(state)}`;
    },
    async exchangeCode(code: string) {
      if (code === 'bad-code') {
        throw new DiscordApiError(401, 'Invalid code');
      }
      return {
        access_token: 'secret-discord-access-token-do-not-leak',
        token_type: 'Bearer',
        expires_in: 604800,
        scope: 'identify guilds',
      };
    },
    async getUser() {
      return currentUser;
    },
    async getUserGuilds() {
      getUserGuildsCalls += 1;
      if (shouldThrow401OnGuilds) {
        throw new DiscordApiError(401, '401 Unauthorized');
      }
      return currentGuilds;
    },
  };

  async function request(
    urlPath: string,
    options: RequestInit & { jar?: Map<string, string> } = {},
  ): Promise<Response> {
    const { jar, headers: rawHeaders, ...rest } = options;
    const headers = new Headers(rawHeaders);
    if (jar && jar.size > 0) {
      headers.set('Cookie', cookieHeader(jar));
    }
    const res = await fetch(`${baseUrl}${urlPath}`, {
      redirect: 'manual',
      ...rest,
      headers,
    });
    if (jar) {
      extractCookies(res, jar);
    }
    return res;
  }

  async function loginWithMockOAuth(jar: Map<string, string>): Promise<void> {
    const loginRes = await request('/auth/login', { jar });
    expect(loginRes.status).toBe(302);
    const location = loginRes.headers.get('location') ?? '';
    const state = new URL(location).searchParams.get('state');
    expect(state).toBeTruthy();

    const callbackRes = await request(`/auth/callback?code=valid-code&state=${encodeURIComponent(state!)}`, { jar });
    expect(callbackRes.status).toBe(302);
    expect(jar.has('kaelis_session')).toBe(true);
  }

  beforeAll(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kaelis-dashboard-test-'));
    const dbPath = path.join(tempDir, 'test.db');
    const dbUrl = `file:${dbPath.replace(/\\/g, '/')}`;

    execFileSync(
      process.execPath,
      [prismaCliPath, 'db', 'push', '--config', prismaConfigPath],
      {
        cwd: repoRoot,
        env: { ...process.env, DATABASE_URL: dbUrl },
        stdio: 'pipe',
      },
    );

    clientDistDir = path.join(tempDir, 'dist-client');
    fs.mkdirSync(clientDistDir, { recursive: true });
    fs.writeFileSync(path.join(clientDistDir, 'index.html'), '<html><body>Kaelis SPA</body></html>', 'utf8');

    prisma = createPrismaClient(dbUrl);
    await prisma.$connect();
    await configureSqlitePragmas(prisma);

    const { app } = createDashboardApp({
      prisma,
      oauthClient: mockOAuthClient,
      botGuildChecker: createDefaultBotGuildChecker(prisma),
      sessionSecret: TEST_SESSION_SECRET,
      dashboardUrl: 'http://localhost:5173',
      clientDistDir,
      demoMode: false,
    });

    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const addr = server.address();
        if (addr && typeof addr === 'object') {
          baseUrl = `http://127.0.0.1:${addr.port}`;
        }
        resolve();
      });
    });
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await prisma.$disconnect();
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  beforeEach(async () => {
    shouldThrow401OnGuilds = false;
    getUserGuildsCalls = 0;

    currentUser = {
      id: '900000000000000001',
      username: 'admin_test',
      global_name: 'Admin Test',
      avatar: 'avatarhash',
    };

    currentGuilds = [
      { id: GUILD_ADMIN, name: 'Serveur Admin', icon: 'ic1', owner: false, permissions: '8' },
      { id: GUILD_OWNER, name: 'Serveur Owner', icon: null, owner: true, permissions: '0' },
      { id: GUILD_NO_ADMIN, name: 'Serveur Membre', icon: null, owner: false, permissions: '104324673' },
      { id: GUILD_NO_BOT, name: 'Serveur Sans Bot', icon: null, owner: false, permissions: '2147483647' },
      { id: GUILD_ADMIN_64BIT, name: 'Serveur 64bit', icon: null, owner: false, permissions: '1099511627784' },
    ];

    await prisma.dashboardSession.deleteMany();
    await prisma.guildCommandConfig.deleteMany();
    await prisma.customCommand.deleteMany();
    await prisma.snippet.deleteMany();
    await prisma.shopItem.deleteMany();
    await prisma.levelRoleReward.deleteMany();
    await prisma.report.deleteMany();
    await prisma.moderationLog.deleteMany();
    await prisma.ticket.deleteMany();
    await prisma.guildConfig.deleteMany();

    await prisma.guildConfig.createMany({
      data: [
        { id: GUILD_ADMIN, name: 'Serveur Admin', botInstalled: true },
        { id: GUILD_OWNER, name: 'Serveur Owner', botInstalled: true },
        { id: GUILD_NO_ADMIN, name: 'Serveur Membre', botInstalled: true },
        { id: GUILD_NO_BOT, name: 'Serveur Sans Bot', botInstalled: false },
        { id: GUILD_ADMIN_64BIT, name: 'Serveur 64bit', botInstalled: true },
      ],
    });
  });

  it('enforces startup SESSION_SECRET fail-fast in non-test environments and DEMO_MODE defaults to false', () => {
    const prevNodeEnv = process.env.NODE_ENV;
    const prevSecret = process.env.SESSION_SECRET;
    const prevDemo = process.env.DEMO_MODE;

    try {
      delete process.env.DEMO_MODE;
      const defaultCtx = createDashboardApp({ prisma, oauthClient: mockOAuthClient });
      expect(defaultCtx.demoMode).toBe(false);

      process.env.NODE_ENV = 'production';
      delete process.env.SESSION_SECRET;
      expect(() => createDashboardApp({ prisma, oauthClient: mockOAuthClient })).toThrow(/SESSION_SECRET/);

      process.env.SESSION_SECRET = 'too-short-secret';
      expect(() => createDashboardApp({ prisma, oauthClient: mockOAuthClient })).toThrow(/SESSION_SECRET/);
    } finally {
      process.env.NODE_ENV = prevNodeEnv;
      if (prevSecret !== undefined) process.env.SESSION_SECRET = prevSecret;
      else delete process.env.SESSION_SECRET;
      if (prevDemo !== undefined) process.env.DEMO_MODE = prevDemo;
      else delete process.env.DEMO_MODE;
    }
  });

  it('rejects unauthenticated requests with 401 across auth, API, and guild page routes', async () => {
    const endpoints: Array<[string, RequestInit?]> = [
      ['/auth/me'],
      ['/api/guilds'],
      [`/api/guilds/${GUILD_ADMIN}/config`],
      [`/api/guilds/${GUILD_ADMIN}/commands/ban`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ enabled: false }) }],
      [`/guilds/${GUILD_ADMIN}`, { headers: { Accept: 'application/json' } }],
      [`/guilds/${GUILD_ADMIN}/commands`, { headers: { Accept: 'text/html' } }],
    ];

    for (const [urlPath, init] of endpoints) {
      const res = await request(urlPath, init);
      expect(res.status, `Expected 401 on ${urlPath}`).toBe(401);
    }

    // Browser HTML request returns HTML access-denied page instead of SPA index.html
    const htmlRes = await request(`/guilds/${GUILD_ADMIN}`, { headers: { Accept: 'text/html' } });
    expect(htmlRes.status).toBe(401);
    const htmlBody = await htmlRes.text();
    expect(htmlBody).toContain('Authentification requise');
    expect(htmlBody).not.toContain('Kaelis SPA');
  });

  it('even with demoMode=true, never bypasses requireAuth or requireGuildAdmin', async () => {
    const { app: demoApp } = createDashboardApp({
      prisma,
      oauthClient: mockOAuthClient,
      botGuildChecker: createDefaultBotGuildChecker(prisma),
      sessionSecret: TEST_SESSION_SECRET,
      demoMode: true,
    });

    let demoUrl = '';
    const demoServer = await new Promise<Server>((resolve) => {
      const s = demoApp.listen(0, '127.0.0.1', () => {
        const addr = s.address();
        if (addr && typeof addr === 'object') demoUrl = `http://127.0.0.1:${addr.port}`;
        resolve(s);
      });
    });

    try {
      const unauth = await fetch(`${demoUrl}/api/guilds`);
      expect(unauth.status).toBe(401);
      const health = await (await fetch(`${demoUrl}/api/health`)).json();
      expect(health).toEqual({ ok: true, demoMode: true });
    } finally {
      await new Promise<void>((resolve) => demoServer.close(() => resolve()));
    }
  });

  it('completes OAuth2 login/callback, validates state CSRF, never exposes accessToken, and enforces POST-only logout', async () => {
    const jar = new Map<string, string>();

    // Invalid state rejected
    await request('/auth/login', { jar });
    const badStateRes = await request('/auth/callback?code=valid-code&state=tampered-state', { jar });
    expect(badStateRes.status).toBe(400);

    // Valid OAuth flow
    await loginWithMockOAuth(jar);

    const meRes = await request('/auth/me', { jar });
    expect(meRes.status).toBe(200);
    const meJson = await meRes.json();
    expect(meJson).toEqual({
      authenticated: true,
      user: {
        id: currentUser.id,
        username: currentUser.username,
        globalName: currentUser.global_name,
        avatar: currentUser.avatar,
      },
    });
    expect(JSON.stringify(meJson)).not.toContain('secret-discord-access-token');

    // GET /auth/logout must NOT work (404/405) and SPA fallback must skip /auth and /api
    const getLogoutRes = await request('/auth/logout', { jar });
    expect([404, 405]).toContain(getLogoutRes.status);
    const unknownApiRes = await request('/api/does-not-exist', { jar });
    expect(unknownApiRes.status).toBe(404);

    // Session still valid after GET /auth/logout
    expect((await request('/auth/me', { jar })).status).toBe(200);

    // POST /auth/logout clears session in DB & cookie
    const postLogoutRes = await request('/auth/logout', { method: 'POST', jar });
    expect(postLogoutRes.status).toBe(200);
    expect(await postLogoutRes.json()).toEqual({ ok: true });
    expect(jar.has('kaelis_session')).toBe(false);
    expect((await request('/auth/me', { jar })).status).toBe(401);
  });

  it('returns 403 when bot is absent or user lacks Administrator (0x8), and filters GET /api/guilds', async () => {
    const jar = new Map<string, string>();
    await loginWithMockOAuth(jar);

    const guildsRes = await request('/api/guilds', { jar });
    expect(guildsRes.status).toBe(200);
    const guildsBody = await guildsRes.json();
    expect(guildsBody.demoMode).toBe(false);
    const returnedIds = guildsBody.guilds.map((g: { id: string }) => g.id);

    expect(returnedIds).toContain(GUILD_ADMIN);
    expect(returnedIds).toContain(GUILD_OWNER);
    expect(returnedIds).toContain(GUILD_ADMIN_64BIT);
    expect(returnedIds).not.toContain(GUILD_NO_ADMIN);
    expect(returnedIds).not.toContain(GUILD_NO_BOT);
    expect(JSON.stringify(guildsBody)).not.toContain('secret-discord-access-token');

    // Bot absent -> 403 on API and page
    expect((await request(`/api/guilds/${GUILD_NO_BOT}/config`, { jar })).status).toBe(403);
    expect((await request(`/api/guilds/${GUILD_NO_BOT}/commands`, { jar })).status).toBe(403);
    expect((await request(`/guilds/${GUILD_NO_BOT}`, { jar, headers: { Accept: 'application/json' } })).status).toBe(403);

    // User without Administrator -> 403 on API and page
    expect((await request(`/api/guilds/${GUILD_NO_ADMIN}/config`, { jar })).status).toBe(403);
    expect((await request(`/api/guilds/${GUILD_NO_ADMIN}/logs`, { jar })).status).toBe(403);
    expect((await request(`/guilds/${GUILD_NO_ADMIN}`, { jar, headers: { Accept: 'application/json' } })).status).toBe(403);

    const html403 = await request(`/guilds/${GUILD_NO_ADMIN}`, { jar, headers: { Accept: 'text/html' } });
    expect(html403.status).toBe(403);
    expect(await html403.text()).toContain('Accès refusé');

    // Authorized Admin, Owner, and 64-bit Admin -> 200
    expect((await request(`/api/guilds/${GUILD_ADMIN}/config`, { jar })).status).toBe(200);
    expect((await request(`/api/guilds/${GUILD_OWNER}/config`, { jar })).status).toBe(200);
    expect((await request(`/api/guilds/${GUILD_ADMIN_64BIT}/config`, { jar })).status).toBe(200);
    const page200 = await request(`/guilds/${GUILD_ADMIN}`, { jar });
    expect(page200.status).toBe(200);
    expect(await page200.text()).toContain('Kaelis SPA');
  });

  it('refreshes user guilds after 60s TTL and revokes access immediately when admin permission is removed or Discord returns 401', async () => {
    const jar = new Map<string, string>();
    await loginWithMockOAuth(jar);
    expect(getUserGuildsCalls).toBe(1);

    // Within 60s TTL, cached guilds are used without calling Discord again
    expect((await request(`/api/guilds/${GUILD_ADMIN}/config`, { jar })).status).toBe(200);
    expect(getUserGuildsCalls).toBe(1);

    // Simulate > 60s elapsed and admin permission revoked on Discord
    await prisma.dashboardSession.updateMany({
      data: { guildsUpdatedAt: new Date(Date.now() - 65_000) },
    });
    currentGuilds = [
      { id: GUILD_ADMIN, name: 'Serveur Admin', icon: 'ic1', owner: false, permissions: '0' },
    ];

    const revokedConfigRes = await request(`/api/guilds/${GUILD_ADMIN}/config`, { jar });
    expect(revokedConfigRes.status).toBe(403);
    expect(getUserGuildsCalls).toBe(2);

    const revokedGuildsList = await request('/api/guilds', { jar });
    expect(revokedGuildsList.status).toBe(200);
    expect((await revokedGuildsList.json()).guilds).toEqual([]);

    // Simulate > 60s elapsed and Discord returns 401 -> deletes session and returns 401
    await prisma.dashboardSession.updateMany({
      data: { guildsUpdatedAt: new Date(Date.now() - 65_000) },
    });
    shouldThrow401OnGuilds = true;

    const tokenRevokedRes = await request(`/api/guilds/${GUILD_ADMIN}/config`, { jar });
    expect(tokenRevokedRes.status).toBe(401);
    expect(await prisma.dashboardSession.count()).toBe(0);
    expect((await request('/auth/me', { jar })).status).toBe(401);
  });

  it('validates and persists all GuildConfig fields via PATCH /api/guilds/:id/config', async () => {
    const jar = new Map<string, string>();
    await loginWithMockOAuth(jar);

    // Invalid payloads -> 400
    expect(
      (
        await request(`/api/guilds/${GUILD_ADMIN}/config`, {
          method: 'PATCH',
          jar,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ logChannelId: 'not-a-snowflake' }),
        })
      ).status,
    ).toBe(400);

    expect(
      (
        await request(`/api/guilds/${GUILD_ADMIN}/config`, {
          method: 'PATCH',
          jar,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ autoRoleIds: ['123'] }),
        })
      ).status,
    ).toBe(400);

    expect(
      (
        await request(`/api/guilds/${GUILD_ADMIN}/config`, {
          method: 'PATCH',
          jar,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ xpPerMessageMin: 50, xpPerMessageMax: 20 }),
        })
      ).status,
    ).toBe(400);

    expect(
      (
        await request(`/api/guilds/${GUILD_ADMIN}/config`, {
          method: 'PATCH',
          jar,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ workMinReward: 500, workMaxReward: 100 }),
        })
      ).status,
    ).toBe(400);

    expect(
      (
        await request(`/api/guilds/${GUILD_ADMIN}/config`, {
          method: 'PATCH',
          jar,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ xpPerVoiceMinute: -1 }),
        })
      ).status,
    ).toBe(400);

    expect(
      (
        await request(`/api/guilds/${GUILD_ADMIN}/config`, {
          method: 'PATCH',
          jar,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ logColor: 'red' }),
        })
      ).status,
    ).toBe(400);

    // Valid comprehensive PATCH
    const patchPayload = {
      modModeration: true,
      modAutomod: false,
      modLevels: true,
      modEconomy: true,
      modTickets: false,
      modWelcome: true,
      modGiveaways: true,
      modSuggestions: false,
      modBirthdays: true,
      modTempVoice: true,
      modGames: false,
      modSecurity: true,
      modReports: true,
      modCommunication: true,
      modRoles: true,
      modLogs: true,
      modUtilities: true,
      modEngagement: true,
      logChannelId: '100000000000000001',
      welcomeChannelId: '100000000000000002',
      goodbyeChannelId: '100000000000000003',
      suggestionChannelId: '100000000000000004',
      birthdayChannelId: '100000000000000005',
      tempVoiceCreatorId: '100000000000000006',
      tempVoiceCategoryId: '100000000000000007',
      ticketCategoryId: '100000000000000008',
      ticketLogChannelId: '100000000000000009',
      reportChannelId: '100000000000000010',
      captchaChannelId: '100000000000000011',
      captchaRoleId: '100000000000000012',
      captchaUnverifiedRoleId: '100000000000000013',
      rulesChannelId: '100000000000000014',
      rulesRoleId: '100000000000000015',
      levelUpChannelId: '100000000000000016',
      starboardChannelId: '100000000000000017',
      autoRoleIds: ['200000000000000001', '200000000000000002'],
      staffRoleIds: ['200000000000000003'],
      logIgnoredChannels: ['100000000000000099'],
      welcomeMessage: 'Bienvenue {mention} !',
      goodbyeMessage: 'À bientôt {membre} !',
      currencySymbol: '💎',
      currencyName: 'gemmes',
      xpPerMessageMin: 20,
      xpPerMessageMax: 40,
      xpPerVoiceMinute: 10,
      levelMultiplier: 1.5,
      xpCooldownSeconds: 45,
      dailyBaseReward: 250,
      dailyStreakBonus: 50,
      workMinReward: 80,
      workMaxReward: 220,
      workCooldownSeconds: 1800,
      starboardThreshold: 5,
      starboardEmoji: '🌟',
      logColor: '#10B981',
      automodConfig: {
        antiSpam: true,
        antiLinks: true,
        antiInvites: true,
        antiCaps: false,
        antiMentions: true,
        antiRaid: true,
        maxMentions: 4,
        spamThreshold: 6,
        spamIntervalMs: 4000,
      },
      logEnabledEvents: {
        messageDelete: false,
        moderation: true,
      },
      moduleSettings: {
        captcha: { maxAttempts: 5, difficulty: 'HARD', failAction: 'TIMEOUT' },
        tickets: { maxOpenPerUser: 2, autoDeleteOnClose: true },
      },
    };

    const patchRes = await request(`/api/guilds/${GUILD_ADMIN}/config`, {
      method: 'PATCH',
      jar,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patchPayload),
    });
    expect(patchRes.status).toBe(200);
    const patchBody = await patchRes.json();
    expect(patchBody.config.modAutomod).toBe(false);
    expect(patchBody.config.autoRoleIdsParsed).toEqual(['200000000000000001', '200000000000000002']);
    expect(patchBody.config.staffRoleIdsParsed).toEqual(['200000000000000003']);
    expect(patchBody.config.xpPerMessageMin).toBe(20);
    expect(patchBody.config.xpPerMessageMax).toBe(40);
    expect(patchBody.config.xpPerVoiceMinute).toBe(10);
    expect(patchBody.config.tempVoiceCategoryId).toBe('100000000000000007');
    expect(patchBody.config.ticketLogChannelId).toBe('100000000000000009');
    expect(patchBody.config.automodConfigParsed.antiLinks).toBe(true);
    expect(patchBody.config.logEnabledEventsParsed.messageDelete).toBe(false);
    expect(patchBody.config.moduleSettingsParsed.captcha.maxAttempts).toBe(5);
    expect(Array.isArray(patchBody.modules)).toBe(true);
    expect(Array.isArray(patchBody.catalog)).toBe(true);

    // Read back via GET and direct DB
    const getRes = await request(`/api/guilds/${GUILD_ADMIN}/config`, { jar });
    expect(getRes.status).toBe(200);
    const getBody = await getRes.json();
    expect(getBody.config.currencyName).toBe('gemmes');
    expect(getBody.config.logColor).toBe('#10B981');

    const dbRow = await prisma.guildConfig.findUnique({ where: { id: GUILD_ADMIN } });
    expect(dbRow?.xpPerMessageMax).toBe(40);
    expect(dbRow?.ticketLogChannelId).toBe('100000000000000009');
  });

  it('persists per-command configurations, handles bulk/reset, and rejects unknown commands with 404', async () => {
    const jar = new Map<string, string>();
    await loginWithMockOAuth(jar);

    // Unknown command -> 404
    const unknownRes = await request(`/api/guilds/${GUILD_ADMIN}/commands/commande-inexistante`, {
      method: 'PUT',
      jar,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ enabled: false }),
    });
    expect(unknownRes.status).toBe(404);

    // Invalid parameter -> 400
    const badParamRes = await request(`/api/guilds/${GUILD_ADMIN}/commands/effacer`, {
      method: 'PUT',
      jar,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ customParams: { maxMessages: 999 } }),
    });
    expect(badParamRes.status).toBe(400);

    // Valid PUT /commands/ban
    const putRes = await request(`/api/guilds/${GUILD_ADMIN}/commands/ban`, {
      method: 'PUT',
      jar,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        enabled: false,
        allowedRoleIds: ['300000000000000001'],
        blockedRoleIds: ['300000000000000002'],
        allowedChannelIds: ['400000000000000001'],
        blockedChannelIds: ['400000000000000002'],
        cooldownSeconds: 30,
        customParams: {
          defaultReason: 'Spam sévère',
          dmTarget: false,
          defaultDeleteDays: 3,
        },
      }),
    });
    expect(putRes.status).toBe(200);
    const putBody = await putRes.json();
    expect(putBody.command.enabled).toBe(false);
    expect(putBody.command.cooldownSeconds).toBe(30);
    expect(putBody.command.customParams).toEqual({
      defaultReason: 'Spam sévère',
      dmTarget: false,
      defaultDeleteDays: 3,
    });

    // Verify persisted via GET /commands and DB
    const listRes = await request(`/api/guilds/${GUILD_ADMIN}/commands`, { jar });
    expect(listRes.status).toBe(200);
    const listBody = await listRes.json();
    const banCmd = listBody.commands.find((c: { commandName: string }) => c.commandName === 'ban');
    expect(banCmd.enabled).toBe(false);
    expect(banCmd.allowedRoleIds).toEqual(['300000000000000001']);
    expect(banCmd.customParams.defaultDeleteDays).toBe(3);

    // Bulk disable & reset
    const bulkRes = await request(`/api/guilds/${GUILD_ADMIN}/commands/bulk`, {
      method: 'PATCH',
      jar,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'disable', commandNames: ['ping', 'aide'] }),
    });
    expect(bulkRes.status).toBe(200);
    const bulkBody = await bulkRes.json();
    expect(bulkBody.commands.find((c: { commandName: string }) => c.commandName === 'ping').enabled).toBe(false);

    // Delete override resets to defaults
    const delRes = await request(`/api/guilds/${GUILD_ADMIN}/commands/ban`, { method: 'DELETE', jar });
    expect(delRes.status).toBe(200);
    const delBody = await delRes.json();
    expect(delBody.command.enabled).toBe(true);
    expect(delBody.command.cooldownSeconds).toBe(0);
  });

  it('supports CRUD routes for custom commands, snippets, shop items, level rewards, reports, logs, stats, and tickets', async () => {
    const jar = new Map<string, string>();
    await loginWithMockOAuth(jar);

    // Custom Commands
    const createCmd = await request(`/api/guilds/${GUILD_ADMIN}/custom-commands`, {
      method: 'POST',
      jar,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'regles-discord',
        description: 'Affiche le lien vers le règlement',
        response: 'Consultez #reglement !',
        embedTitle: 'Règlement',
        embedColor: '#5865F2',
        allowedRoleIds: ['300000000000000001'],
      }),
    });
    expect(createCmd.status).toBe(201);
    const createdCmd = (await createCmd.json()).customCommand;

    const patchCmd = await request(`/api/guilds/${GUILD_ADMIN}/custom-commands/${createdCmd.id}`, {
      method: 'PATCH',
      jar,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ response: 'Nouveau texte règlement' }),
    });
    expect(patchCmd.status).toBe(200);
    expect((await patchCmd.json()).customCommand.response).toBe('Nouveau texte règlement');

    // Duplicate rename -> 409
    const secondCmdRes = await request(`/api/guilds/${GUILD_ADMIN}/custom-commands`, {
      method: 'POST',
      jar,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'autre-cmd',
        description: 'Autre commande',
        response: 'Autre réponse',
      }),
    });
    expect(secondCmdRes.status).toBe(201);
    const secondCmd = (await secondCmdRes.json()).customCommand;
    const conflictPatch = await request(`/api/guilds/${GUILD_ADMIN}/custom-commands/${secondCmd.id}`, {
      method: 'PATCH',
      jar,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'regles-discord' }),
    });
    expect(conflictPatch.status).toBe(409);
    expect((await request(`/api/guilds/${GUILD_ADMIN}/custom-commands/${secondCmd.id}`, { method: 'DELETE', jar })).status).toBe(200);

    const listCmds = await request(`/api/guilds/${GUILD_ADMIN}/custom-commands`, { jar });
    expect((await listCmds.json()).customCommands).toHaveLength(1);
    expect((await request(`/api/guilds/${GUILD_ADMIN}/custom-commands/${createdCmd.id}`, { method: 'DELETE', jar })).status).toBe(200);

    // Snippets
    const createSnip = await request(`/api/guilds/${GUILD_ADMIN}/snippets`, {
      method: 'POST',
      jar,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'support', title: 'Support', content: 'Ouvrez un ticket.', embedColor: '#10B981' }),
    });
    expect(createSnip.status).toBe(201);
    const snip = (await createSnip.json()).snippet;
    expect((await (await request(`/api/guilds/${GUILD_ADMIN}/snippets`, { jar })).json()).snippets).toHaveLength(1);
    expect((await request(`/api/guilds/${GUILD_ADMIN}/snippets/${snip.id}`, { method: 'DELETE', jar })).status).toBe(200);

    // Shop items
    const createItem = await request(`/api/guilds/${GUILD_ADMIN}/shop-items`, {
      method: 'POST',
      jar,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Rôle VIP', description: 'Accès VIP', price: 500, roleId: '300000000000000010', stock: 10 }),
    });
    expect(createItem.status).toBe(201);
    const item = (await createItem.json()).shopItem;
    expect((await (await request(`/api/guilds/${GUILD_ADMIN}/shop-items`, { jar })).json()).shopItems).toHaveLength(1);
    expect((await request(`/api/guilds/${GUILD_ADMIN}/shop-items/${item.id}`, { method: 'DELETE', jar })).status).toBe(200);

    // Level rewards
    const createReward = await request(`/api/guilds/${GUILD_ADMIN}/level-rewards`, {
      method: 'POST',
      jar,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ level: 10, roleId: '300000000000000020' }),
    });
    expect(createReward.status).toBe(201);
    const reward = (await createReward.json()).levelReward;
    expect((await (await request(`/api/guilds/${GUILD_ADMIN}/level-rewards`, { jar })).json()).levelRewards).toHaveLength(1);
    expect((await request(`/api/guilds/${GUILD_ADMIN}/level-rewards/${reward.id}`, { method: 'DELETE', jar })).status).toBe(200);

    // Reports
    const seededReport = await prisma.report.create({
      data: {
        guildId: GUILD_ADMIN,
        reporterId: '1',
        reporterTag: 'User#1',
        targetType: 'USER',
        targetUserId: '2',
        targetUserTag: 'Target#2',
        reason: 'Spam',
      },
    });
    const patchReport = await request(`/api/guilds/${GUILD_ADMIN}/reports/${seededReport.id}`, {
      method: 'PATCH',
      jar,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'RESOLVED' }),
    });
    expect(patchReport.status).toBe(200);
    expect((await patchReport.json()).report.status).toBe('RESOLVED');
    expect((await (await request(`/api/guilds/${GUILD_ADMIN}/reports`, { jar })).json()).reports).toHaveLength(1);

    // Logs, Stats, Tickets
    await prisma.moderationLog.create({
      data: {
        guildId: GUILD_ADMIN,
        action: 'BAN',
        moderatorId: currentUser.id,
        moderatorTag: currentUser.username,
        targetId: '2',
        targetTag: 'BadUser',
        reason: 'Spam',
      },
    });
    const logsRes = await request(`/api/guilds/${GUILD_ADMIN}/logs`, { jar });
    expect(logsRes.status).toBe(200);
    expect((await logsRes.json()).total).toBe(1);

    const statsRes = await request(`/api/guilds/${GUILD_ADMIN}/stats/moderators`, { jar });
    expect(statsRes.status).toBe(200);
    const statsBody = await statsRes.json();
    expect(statsBody.summary.totalActions).toBe(1);
    expect(statsBody.moderators).toHaveLength(1);
    expect(statsBody.days).toHaveLength(1);

    const ticketsRes = await request(`/api/guilds/${GUILD_ADMIN}/tickets`, { jar });
    expect(ticketsRes.status).toBe(200);
    expect((await ticketsRes.json()).tickets).toEqual([]);
  });
});
