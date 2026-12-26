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
  signTokenValue,
  type DiscordGuild,
  type DiscordUser,
  type OAuthClient,
} from './auth.js';
import { createDefaultBotGuildChecker } from './middleware.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '../../..');
const prismaCliPath = path.join(repoRoot, 'node_modules/prisma/build/index.js');
const prismaConfigPath = path.join(repoRoot, 'packages/database/prisma.config.ts');

const TEST_SESSION_SECRET = 'challenger-vitest-secret-key-at-least-32-chars!';
const GUILD_A_ADMIN = '111111111111111111';
const GUILD_B_MANAGE_GUILD = '222222222222222222'; // 0x20 MANAGE_GUILD, NOT 0x8 ADMINISTRATOR
const GUILD_NO_BOT = '333333333333333333';
const GUILD_NO_CONFIG_ROW = '444444444444444444';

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

describe('Gate 2 Challenger Probes & Regression Tests (Shard 2: Dashboard Auth & Config)', () => {
  let tempDir: string;
  let prisma: PrismaClient;
  let server: Server;
  let baseUrl: string;
  let clientDistDir: string;

  let currentUser: DiscordUser;
  let currentGuilds: DiscordGuild[];
  let shouldThrow401OnGuilds = false;

  const mockOAuthClient: OAuthClient = {
    getAuthorizeUrl(state: string): string {
      return `https://discord.com/api/oauth2/authorize?client_id=test&response_type=code&scope=identify%20guilds&state=${encodeURIComponent(state)}`;
    },
    async exchangeCode() {
      return {
        access_token: 'secret-oauth-token-must-never-leak',
        token_type: 'Bearer',
        expires_in: 604800,
        scope: 'identify guilds',
      };
    },
    async getUser() {
      return currentUser;
    },
    async getUserGuilds() {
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
    const state = new URL(loginRes.headers.get('location')!).searchParams.get('state')!;
    const cbRes = await request(`/auth/callback?code=valid&state=${encodeURIComponent(state)}`, { jar });
    expect(cbRes.status).toBe(302);
    expect(jar.has('kaelis_session')).toBe(true);
  }

  beforeAll(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kaelis-challenger-'));
    const dbPath = path.join(tempDir, 'challenger.db');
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
    fs.writeFileSync(path.join(clientDistDir, 'index.html'), '<html><body>SPA_INDEX</body></html>', 'utf8');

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
    currentUser = {
      id: '900000000000000099',
      username: 'challenger_user',
      global_name: 'Challenger',
      avatar: null,
    };
    currentGuilds = [
      { id: GUILD_A_ADMIN, name: 'Guild A Admin', icon: null, owner: false, permissions: '8' },
      { id: GUILD_B_MANAGE_GUILD, name: 'Guild B ManageGuild', icon: null, owner: false, permissions: '32' }, // 0x20 MANAGE_GUILD only
      { id: GUILD_NO_BOT, name: 'Guild No Bot', icon: null, owner: true, permissions: '8' },
      { id: GUILD_NO_CONFIG_ROW, name: 'Guild Missing Row', icon: null, owner: true, permissions: '8' },
    ];

    await prisma.dashboardSession.deleteMany();
    await prisma.guildCommandConfig.deleteMany();
    await prisma.customCommand.deleteMany();
    await prisma.shopItem.deleteMany();
    await prisma.levelRoleReward.deleteMany();
    await prisma.guildConfig.deleteMany();

    await prisma.guildConfig.createMany({
      data: [
        { id: GUILD_A_ADMIN, name: 'Guild A Admin', botInstalled: true },
        { id: GUILD_B_MANAGE_GUILD, name: 'Guild B ManageGuild', botInstalled: true },
        { id: GUILD_NO_BOT, name: 'Guild No Bot', botInstalled: false },
      ],
    });
  });

  describe('1. Auth & Session Tampering Probes', () => {
    it('rejects forged HMAC cookies, malformed cookie values, and expired DB sessions', async () => {
      const jar = new Map<string, string>();
      await loginWithMockOAuth(jar);
      const validCookie = jar.get('kaelis_session')!;
      const [sessionId] = validCookie.split('.');

      // Tampered signature
      const forgedJar = new Map([['kaelis_session', `${sessionId}.AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA`]]);
      expect((await request('/auth/me', { jar: forgedJar })).status).toBe(401);
      expect((await request(`/api/guilds/${GUILD_A_ADMIN}/config`, { jar: forgedJar })).status).toBe(401);

      // Missing dot / empty sig / signed with wrong secret
      expect((await request('/auth/me', { jar: new Map([['kaelis_session', sessionId]]) })).status).toBe(401);
      expect((await request('/auth/me', { jar: new Map([['kaelis_session', `${sessionId}.`]]) })).status).toBe(401);
      expect(
        (await request('/auth/me', { jar: new Map([['kaelis_session', signTokenValue(sessionId, 'wrong-secret-012345678901234567890123')]]) })).status,
      ).toBe(401);

      // Expired session in DB (valid HMAC signature, past expiresAt)
      await prisma.dashboardSession.update({
        where: { id: sessionId },
        data: { expiresAt: new Date(Date.now() - 1000) },
      });

      const expiredMe = await request('/auth/me', { jar });
      expect(expiredMe.status).toBe(401);
      expect(await prisma.dashboardSession.findUnique({ where: { id: sessionId } })).toBeNull();
      expect(jar.has('kaelis_session')).toBe(false);
    });

    it('rejects OAuth callback state mismatch, missing cookie, tampered cookie, expired cookie, and denial query', async () => {
      const loginRes = await request('/auth/login');
      const state = new URL(loginRes.headers.get('location')!).searchParams.get('state')!;

      // Missing state cookie
      expect((await request(`/auth/callback?code=abc&state=${encodeURIComponent(state)}`)).status).toBe(400);

      // Tampered state cookie
      const tamperedJar = new Map([['kaelis_oauth_state', `${state}:${Date.now() + 60000}.bad-sig`]]);
      expect((await request(`/auth/callback?code=abc&state=${encodeURIComponent(state)}`, { jar: tamperedJar })).status).toBe(400);

      // Expired state cookie (validly signed)
      const expiredCookie = signTokenValue(`${state}:${Date.now() - 1000}`, TEST_SESSION_SECRET);
      const expiredJar = new Map([['kaelis_oauth_state', expiredCookie]]);
      expect((await request(`/auth/callback?code=abc&state=${encodeURIComponent(state)}`, { jar: expiredJar })).status).toBe(400);

      // User denied OAuth consent
      expect((await request('/auth/callback?error=access_denied')).status).toBe(401);
    });

    it('enforces POST-only /auth/logout, SPA exclusion for /auth/unknown, and zero accessToken leakage', async () => {
      const jar = new Map<string, string>();
      await loginWithMockOAuth(jar);

      const getLogout = await request('/auth/logout', { jar });
      expect(getLogout.status).toBe(404);
      expect(getLogout.headers.get('content-type')).toContain('application/json');
      expect(await getLogout.text()).not.toContain('SPA_INDEX');

      const unknownAuth = await request('/auth/unknown', { jar, headers: { Accept: 'text/html' } });
      expect(unknownAuth.status).toBe(404);
      expect(unknownAuth.headers.get('content-type')).toContain('application/json');
      expect(await unknownAuth.text()).not.toContain('SPA_INDEX');

      // Ensure accessToken is absent from all auth/api/error responses
      const meBody = await (await request('/auth/me', { jar })).text();
      const guildsBody = await (await request('/api/guilds', { jar })).text();
      const cfgBody = await (await request(`/api/guilds/${GUILD_A_ADMIN}/config`, { jar })).text();
      const err403Body = await (await request(`/api/guilds/${GUILD_B_MANAGE_GUILD}/config`, { jar })).text();
      for (const body of [meBody, guildsBody, cfgBody, err403Body]) {
        expect(body).not.toContain('secret-oauth-token-must-never-leak');
        expect(body).not.toContain('accessToken');
      }

      const postLogout = await request('/auth/logout', { method: 'POST', jar });
      expect(postLogout.status).toBe(200);
      expect((await request('/auth/me', { jar })).status).toBe(401);
    });

    it('fails closed in DEMO_MODE=true without session and throws on missing/short SESSION_SECRET in non-test envs', async () => {
      const prevEnv = process.env.NODE_ENV;
      const prevSecret = process.env.SESSION_SECRET;
      try {
        process.env.NODE_ENV = 'development';
        delete process.env.SESSION_SECRET;
        expect(() => createDashboardApp({ prisma, oauthClient: mockOAuthClient })).toThrow(/SESSION_SECRET/);

        process.env.NODE_ENV = 'production';
        process.env.SESSION_SECRET = '31-chars-is-still-too-short-key';
        expect(() => createDashboardApp({ prisma, oauthClient: mockOAuthClient })).toThrow(/SESSION_SECRET/);
      } finally {
        process.env.NODE_ENV = prevEnv;
        if (prevSecret !== undefined) process.env.SESSION_SECRET = prevSecret;
        else delete process.env.SESSION_SECRET;
      }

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
        expect((await fetch(`${demoUrl}/auth/me`)).status).toBe(401);
        expect((await fetch(`${demoUrl}/api/guilds`)).status).toBe(401);
        expect((await fetch(`${demoUrl}/api/guilds/${GUILD_A_ADMIN}/config`)).status).toBe(401);
        expect((await fetch(`${demoUrl}/guilds/${GUILD_A_ADMIN}`)).status).toBe(401);
      } finally {
        await new Promise<void>((resolve) => demoServer.close(() => resolve()));
      }
    });
  });

  describe('2. Guild Authorization Boundaries & Bot Checker Pagination', () => {
    it('denies MANAGE_GUILD (0x20) without ADMINISTRATOR (0x8), absent bot, and /guilds/:id/settings HTML/JSON', async () => {
      const jar = new Map<string, string>();
      await loginWithMockOAuth(jar);

      // Admin in Guild A -> 200
      expect((await request(`/api/guilds/${GUILD_A_ADMIN}/config`, { jar })).status).toBe(200);

      // MANAGE_GUILD (0x20) in Guild B -> 403 across API and sub-page routes
      expect((await request(`/api/guilds/${GUILD_B_MANAGE_GUILD}/config`, { jar })).status).toBe(403);
      expect((await request(`/api/guilds/${GUILD_B_MANAGE_GUILD}/commands`, { jar })).status).toBe(403);

      const settingsJson = await request(`/guilds/${GUILD_B_MANAGE_GUILD}/settings`, {
        jar,
        headers: { Accept: 'application/json' },
      });
      expect(settingsJson.status).toBe(403);
      expect(settingsJson.headers.get('content-type')).toContain('application/json');

      const settingsHtml = await request(`/guilds/${GUILD_B_MANAGE_GUILD}/settings`, {
        jar,
        headers: { Accept: 'text/html' },
      });
      expect(settingsHtml.status).toBe(403);
      const htmlText = await settingsHtml.text();
      expect(htmlText).toContain('Accès refusé');
      expect(htmlText).not.toContain('SPA_INDEX');

      // Bot absent (botInstalled=false or missing row) -> 403 even if user is owner
      expect((await request(`/api/guilds/${GUILD_NO_BOT}/config`, { jar })).status).toBe(403);
      expect((await request(`/api/guilds/${GUILD_NO_CONFIG_ROW}/config`, { jar })).status).toBe(403);
      expect((await request(`/guilds/${GUILD_NO_BOT}/settings`, { jar })).status).toBe(403);
    });

    it('paginates Discord Bot /users/@me/guilds with limit=200&after=<lastId>', async () => {
      const targetGuild = '999999999999999249';
      await prisma.guildConfig.create({
        data: { id: targetGuild, name: 'Paginated Guild', botInstalled: true },
      });

      const page1 = Array.from({ length: 200 }, (_, i) => ({
        id: `999999999999999${String(i).padStart(3, '0')}`,
      }));
      const page2 = Array.from({ length: 50 }, (_, i) => ({
        id: `999999999999999${String(200 + i).padStart(3, '0')}`,
      }));

      const requestedUrls: string[] = [];
      const mockFetch: typeof fetch = async (input) => {
        const url = String(input);
        requestedUrls.push(url);
        const isSecond = url.includes(`after=${page1[199].id}`);
        return new Response(JSON.stringify(isSecond ? page2 : page1), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      };

      const checker = createDefaultBotGuildChecker(prisma, {
        botToken: 'bot-token',
        crossCheckRest: true,
        fetchImpl: mockFetch,
      });

      expect(await checker.isBotInGuild(targetGuild)).toBe(true);
      expect(requestedUrls).toHaveLength(2);
      expect(requestedUrls[0]).toContain('limit=200');
      expect(requestedUrls[1]).toContain(`after=${page1[199].id}`);
    });
  });

  describe('3. Config & Command Boundary Validation + Prototype Pollution Guards', () => {
    it('rejects invalid snowflakes, min>max (including partial PATCH), bad cooldowns, malformed JSON, and __proto__ keys', async () => {
      const jar = new Map<string, string>();
      await loginWithMockOAuth(jar);

      // Invalid snowflakes (16 digits, 21 digits, alpha, numeric type)
      for (const badId of ['1234567890123456', '123456789012345678901', 'abc', 123456789012345678]) {
        const res = await request(`/api/guilds/${GUILD_A_ADMIN}/config`, {
          method: 'PATCH',
          jar,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ logChannelId: badId }),
        });
        expect(res.status, `Expected 400 for snowflake ${String(badId)}`).toBe(400);
      }

      // Partial PATCH against existing default xpPerMessageMax (25) and workMaxReward (180)
      expect(
        (
          await request(`/api/guilds/${GUILD_A_ADMIN}/config`, {
            method: 'PATCH',
            jar,
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ xpPerMessageMin: 30 }),
          })
        ).status,
      ).toBe(400);
      expect(
        (
          await request(`/api/guilds/${GUILD_A_ADMIN}/config`, {
            method: 'PATCH',
            jar,
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ workMinReward: 200 }),
          })
        ).status,
      ).toBe(400);

      // Negative and >86400 cooldowns
      for (const badCd of [-1, 86401, 1.5]) {
        expect(
          (
            await request(`/api/guilds/${GUILD_A_ADMIN}/config`, {
              method: 'PATCH',
              jar,
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ xpCooldownSeconds: badCd }),
            })
          ).status,
        ).toBe(400);
        expect(
          (
            await request(`/api/guilds/${GUILD_A_ADMIN}/commands/ban`, {
              method: 'PUT',
              jar,
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ cooldownSeconds: badCd }),
            })
          ).status,
        ).toBe(400);
      }

      // Malformed JSON & non-object JSON
      expect(
        (
          await request(`/api/guilds/${GUILD_A_ADMIN}/config`, {
            method: 'PATCH',
            jar,
            headers: { 'Content-Type': 'application/json' },
            body: '{bad json',
          })
        ).status,
      ).toBe(400);
      expect(
        (
          await request(`/api/guilds/${GUILD_A_ADMIN}/config`, {
            method: 'PATCH',
            jar,
            headers: { 'Content-Type': 'application/json' },
            body: '[]',
          })
        ).status,
      ).toBe(400);

      // Unknown command names -> 404
      expect(
        (
          await request(`/api/guilds/${GUILD_A_ADMIN}/commands/__proto__`, {
            method: 'PUT',
            jar,
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ enabled: false }),
          })
        ).status,
      ).toBe(404);
      expect((await request(`/api/guilds/${GUILD_A_ADMIN}/commands/unknown-cmd`, { method: 'DELETE', jar })).status).toBe(404);

      // Prototype-pollution keys (__proto__, constructor) in customParams and moduleSettings
      const protoCustomParamsRes = await request(`/api/guilds/${GUILD_A_ADMIN}/commands/ban`, {
        method: 'PUT',
        jar,
        headers: { 'Content-Type': 'application/json' },
        body: '{"customParams":{"__proto__":{"polluted":true}}}',
      });
      expect(protoCustomParamsRes.status).toBe(400);

      const protoModuleSettingsRes = await request(`/api/guilds/${GUILD_A_ADMIN}/config`, {
        method: 'PATCH',
        jar,
        headers: { 'Content-Type': 'application/json' },
        body: '{"moduleSettings":{"__proto__":{"polluted":true}}}',
      });
      expect(protoModuleSettingsRes.status).toBe(400);

      const protoNestedModuleRes = await request(`/api/guilds/${GUILD_A_ADMIN}/config`, {
        method: 'PATCH',
        jar,
        headers: { 'Content-Type': 'application/json' },
        body: '{"moduleSettings":{"automod":{"__proto__":{"polluted":true}}}}',
      });
      expect(protoNestedModuleRes.status).toBe(400);

      expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    });

    it('REGRESSION: PATCH /api/guilds/:id/custom-commands/:itemId returns 409 (not 500) on duplicate command name', async () => {
      const jar = new Map<string, string>();
      await loginWithMockOAuth(jar);

      const cmd1 = await (
        await request(`/api/guilds/${GUILD_A_ADMIN}/custom-commands`, {
          method: 'POST',
          jar,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: 'alpha', description: 'Alpha', response: 'Resp A' }),
        })
      ).json();
      const cmd2 = await (
        await request(`/api/guilds/${GUILD_A_ADMIN}/custom-commands`, {
          method: 'POST',
          jar,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: 'beta', description: 'Beta', response: 'Resp B' }),
        })
      ).json();

      const renameConflict = await request(`/api/guilds/${GUILD_A_ADMIN}/custom-commands/${cmd2.customCommand.id}`, {
        method: 'PATCH',
        jar,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: cmd1.customCommand.name }),
      });
      expect(renameConflict.status).toBe(409);
    });
  });

  describe('4. Client Bundle & Client/Server API Contract Alignment', () => {
    it('dist-client bundle contains zero Prisma or Node builtin references', () => {
      const assetsDir = path.join(repoRoot, 'apps/dashboard/dist-client/assets');
      expect(fs.existsSync(assetsDir)).toBe(true);
      const jsFiles = fs.readdirSync(assetsDir).filter((f) => f.endsWith('.js'));
      expect(jsFiles.length).toBeGreaterThan(0);

      for (const file of jsFiles) {
        const content = fs.readFileSync(path.join(assetsDir, file), 'utf8');
        for (const forbidden of ['@prisma/client', 'PrismaClient', 'node:fs', 'node:crypto', 'node:path', 'child_process']) {
          expect(content, `Forbidden string "${forbidden}" found in ${file}`).not.toContain(forbidden);
        }
      }
    });

    it('REGRESSION: client api.ts & CommandsConfiguratorTab align with server bulk action casing (enable/disable/reset)', async () => {
      const apiSource = fs.readFileSync(path.join(repoRoot, 'apps/dashboard/client/src/api.ts'), 'utf8');
      const tabSource = fs.readFileSync(
        path.join(repoRoot, 'apps/dashboard/client/src/components/CommandsConfiguratorTab.tsx'),
        'utf8',
      );
      expect(apiSource).toContain("action: 'enable' | 'disable' | 'reset'");
      expect(tabSource).toContain("handleBulk('enable')");
      expect(tabSource).toContain("handleBulk('disable')");
      expect(tabSource).toContain("handleBulk('reset')");

      const jar = new Map<string, string>();
      await loginWithMockOAuth(jar);

      const res = await request(`/api/guilds/${GUILD_A_ADMIN}/commands/bulk`, {
        method: 'PATCH',
        jar,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'disable', commandNames: ['ping'] }),
      });
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.commands.find((c: { commandName: string }) => c.commandName === 'ping').enabled).toBe(false);
    });

    it('REGRESSION: client api.ts & ModulesSettingsTab align with server shop-items keys ({ shopItems } / { shopItem })', async () => {
      const apiSource = fs.readFileSync(path.join(repoRoot, 'apps/dashboard/client/src/api.ts'), 'utf8');
      const tabSource = fs.readFileSync(
        path.join(repoRoot, 'apps/dashboard/client/src/components/ModulesSettingsTab.tsx'),
        'utf8',
      );
      expect(apiSource).toContain('Promise<{ shopItems: ShopItemRow[] }>');
      expect(apiSource).toContain('Promise<{ shopItem: ShopItemRow }>');
      expect(tabSource).toContain('d.shopItems');
      expect(tabSource).toContain('res.shopItem');

      const jar = new Map<string, string>();
      await loginWithMockOAuth(jar);

      const createRes = await request(`/api/guilds/${GUILD_A_ADMIN}/shop-items`, {
        method: 'POST',
        jar,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'VIP', description: 'Role VIP', price: 100, stock: -1 }),
      });
      expect(createRes.status).toBe(201);
      const createdBody = await createRes.json();
      expect(createdBody.shopItem).toBeDefined();
      expect(createdBody.shopItem.name).toBe('VIP');

      const listRes = await request(`/api/guilds/${GUILD_A_ADMIN}/shop-items`, { jar });
      expect(listRes.status).toBe(200);
      const listBody = await listRes.json();
      expect(Array.isArray(listBody.shopItems)).toBe(true);
      expect(listBody.shopItems).toHaveLength(1);
    });

    it('REGRESSION: client api.ts & ModulesSettingsTab align with server level-rewards keys ({ levelRewards } / { levelReward })', async () => {
      const apiSource = fs.readFileSync(path.join(repoRoot, 'apps/dashboard/client/src/api.ts'), 'utf8');
      const tabSource = fs.readFileSync(
        path.join(repoRoot, 'apps/dashboard/client/src/components/ModulesSettingsTab.tsx'),
        'utf8',
      );
      expect(apiSource).toContain('Promise<{ levelRewards: LevelRewardItem[] }>');
      expect(apiSource).toContain('Promise<{ levelReward: LevelRewardItem }>');
      expect(tabSource).toContain('d.levelRewards');
      expect(tabSource).toContain('res.levelReward');

      const jar = new Map<string, string>();
      await loginWithMockOAuth(jar);

      const createRes = await request(`/api/guilds/${GUILD_A_ADMIN}/level-rewards`, {
        method: 'POST',
        jar,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ level: 5, roleId: '500000000000000001' }),
      });
      expect(createRes.status).toBe(201);
      const createdBody = await createRes.json();
      expect(createdBody.levelReward).toBeDefined();
      expect(createdBody.levelReward.level).toBe(5);

      const listRes = await request(`/api/guilds/${GUILD_A_ADMIN}/level-rewards`, { jar });
      expect(listRes.status).toBe(200);
      const listBody = await listRes.json();
      expect(Array.isArray(listBody.levelRewards)).toBe(true);
      expect(listBody.levelRewards).toHaveLength(1);
    });

    it('validates and persists moduleSettings.autoThread (Thread It)', async () => {
      const jar = new Map<string, string>();
      await loginWithMockOAuth(jar);

      const validRes = await request(`/api/guilds/${GUILD_A_ADMIN}/config`, {
        method: 'PATCH',
        jar,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          moduleSettings: {
            autoThread: {
              enabled: true,
              allowedChannelIds: ['500000000000000001'],
              ignoredChannelIds: ['500000000000000002'],
              ignoredRoleIds: ['500000000000000003'],
              autoArchiveDuration: 4320,
              deleteOriginal: false,
              useWebhook: true,
              threadNamePrefix: '  💬  ',
            },
          },
        }),
      });
      expect(validRes.status).toBe(200);
      const validBody = await validRes.json();
      expect(validBody.config.moduleSettingsParsed.autoThread).toEqual({
        enabled: true,
        allowedChannelIds: ['500000000000000001'],
        ignoredChannelIds: ['500000000000000002'],
        ignoredRoleIds: ['500000000000000003'],
        autoArchiveDuration: 4320,
        deleteOriginal: false,
        useWebhook: true,
        threadNamePrefix: '💬',
      });

      const badArchive = await request(`/api/guilds/${GUILD_A_ADMIN}/config`, {
        method: 'PATCH',
        jar,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          moduleSettings: { autoThread: { autoArchiveDuration: 999 } },
        }),
      });
      expect(badArchive.status).toBe(400);

      const badPrefix = await request(`/api/guilds/${GUILD_A_ADMIN}/config`, {
        method: 'PATCH',
        jar,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          moduleSettings: { autoThread: { threadNamePrefix: 'x'.repeat(21) } },
        }),
      });
      expect(badPrefix.status).toBe(400);

      const badKey = await request(`/api/guilds/${GUILD_A_ADMIN}/config`, {
        method: 'PATCH',
        jar,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          moduleSettings: { autoThread: { unknownOption: true } },
        }),
      });
      expect(badKey.status).toBe(400);
    });
  });
});
