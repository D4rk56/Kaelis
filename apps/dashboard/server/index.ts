import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import { prisma } from '@bot/database';
import { aggregateModeratorStats } from './stats.js';

const app = express();
const PORT = Number(process.env.API_PORT ?? 3001);
const DASHBOARD_URL = process.env.DASHBOARD_URL ?? 'http://localhost:5173';
const DEMO_MODE = process.env.DEMO_MODE !== 'false';

app.use(cors({ origin: DASHBOARD_URL, credentials: true }));
app.use(express.json());
app.use(cookieParser());

// Données de démonstration si la base est vide et DEMO_MODE=true
const DEMO_GUILD_ID = 'demo-server-fr';

async function ensureDemoData() {
  if (!DEMO_MODE) return;
  const existing = await prisma.guildConfig.findUnique({ where: { id: DEMO_GUILD_ID } });
  if (existing) return;

  await prisma.guildConfig.create({
    data: {
      id: DEMO_GUILD_ID,
      name: 'Communauté FR • Serveur Démo',
    },
  });

  const now = Date.now();
  const sampleMods = [
    { id: '1001', tag: 'Lucas#0001' },
    { id: '1002', tag: 'Chloé#0420' },
    { id: '1003', tag: 'Théo#1337' },
    { id: '9999', tag: 'Auto-Modération' },
  ];
  const sampleActions = [
    { action: 'BAN', reason: 'Publicité abusive et spam massif' },
    { action: 'WARN', reason: 'Langage inapproprié en général' },
    { action: 'TIMEOUT', reason: 'Provocations répétées (30 min)' },
    { action: 'VOICE_MOVE', reason: 'Déplacement groupé de 6 membres vers Réunion' },
    { action: 'MESSAGE_MOVE', reason: '4 messages déplacés de #général vers #aide' },
    { action: 'TICKET_CLOSE', reason: 'Ticket Support résolu (18 messages archivés)' },
    { action: 'AUTOMOD', reason: 'ANTI_INVITES : Invitation Discord non autorisée.' },
  ];

  const logsToCreate = [];
  for (let i = 0; i < 38; i++) {
    const mod = sampleMods[i % sampleMods.length];
    const act = sampleActions[i % sampleActions.length];
    const daysAgo = Math.floor(i / 4);
    logsToCreate.push({
      guildId: DEMO_GUILD_ID,
      action: act.action,
      moderatorId: mod.id,
      moderatorTag: mod.tag,
      targetId: `20${i}`,
      targetTag: `Membre_${i}`,
      channelId: `300${i % 5}`,
      reason: act.reason,
      createdAt: new Date(now - daysAgo * 86400_000 - i * 3600_000),
    });
  }

  await prisma.moderationLog.createMany({ data: logsToCreate });

  await prisma.ticket.createMany({
    data: [
      {
        guildId: DEMO_GUILD_ID,
        channelId: 'ticket-ch-1',
        creatorId: '2010',
        creatorTag: 'Maxime#1024',
        claimedById: '1001',
        claimedTag: 'Lucas#0001',
        category: 'Support',
        status: 'CLOSED',
        transcript: JSON.stringify([
          { authorTag: 'Maxime#1024', content: 'Bonjour, je n’arrive plus à rejoindre le vocal VIP.', createdAt: new Date(now - 7200_000).toISOString() },
          { authorTag: 'Lucas#0001', content: 'Salut ! C’est corrigé, ton rôle a été mis à jour.', createdAt: new Date(now - 6900_000).toISOString() },
        ]),
        closedAt: new Date(now - 6800_000),
      },
      {
        guildId: DEMO_GUILD_ID,
        channelId: 'ticket-ch-2',
        creatorId: '2022',
        creatorTag: 'Emma#8821',
        claimedById: '1002',
        claimedTag: 'Chloé#0420',
        category: 'Partenariat',
        status: 'OPEN',
        transcript: JSON.stringify([]),
      },
    ],
  });
}

// Santé de l'API
app.get('/api/health', (_req, res) => {
  res.json({ ok: true, demoMode: DEMO_MODE });
});

// Liste des serveurs
app.get('/api/guilds', async (_req, res) => {
  const guilds = await prisma.guildConfig.findMany({
    orderBy: { updatedAt: 'desc' },
    select: { id: true, name: true, icon: true, modModeration: true, modAutomod: true, modLevels: true, modEconomy: true, modTickets: true },
  });
  res.json({ guilds, demoMode: DEMO_MODE });
});

// Configuration d'un serveur
app.get('/api/guilds/:id/config', async (req, res) => {
  const config = await prisma.guildConfig.upsert({
    where: { id: req.params.id },
    update: {},
    create: { id: req.params.id, name: `Serveur ${req.params.id}` },
  });
  res.json(config);
});

app.patch('/api/guilds/:id/config', async (req, res) => {
  const allowedFields = [
    'modModeration',
    'modAutomod',
    'modLevels',
    'modEconomy',
    'modTickets',
    'modWelcome',
    'modGiveaways',
    'modSuggestions',
    'modBirthdays',
    'modTempVoice',
    'modGames',
    'logChannelId',
    'welcomeChannelId',
    'goodbyeChannelId',
    'suggestionChannelId',
    'birthdayChannelId',
    'tempVoiceCreatorId',
    'ticketCategoryId',
    'welcomeMessage',
    'goodbyeMessage',
    'automodConfig',
    'currencySymbol',
    'currencyName',
  ];

  const data: Record<string, unknown> = {};
  for (const key of allowedFields) {
    if (req.body[key] !== undefined) {
      data[key] = req.body[key];
    }
  }

  const updated = await prisma.guildConfig.upsert({
    where: { id: req.params.id },
    update: data,
    create: { id: req.params.id, ...data },
  });
  res.json(updated);
});

// Centre de Logs filtrable et paginé
app.get('/api/guilds/:id/logs', async (req, res) => {
  const guildId = req.params.id;
  const action = typeof req.query.action === 'string' && req.query.action !== 'ALL' ? req.query.action : undefined;
  const moderatorId = typeof req.query.moderatorId === 'string' && req.query.moderatorId ? req.query.moderatorId : undefined;
  const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
  const limit = Math.min(200, Math.max(1, Number(req.query.limit ?? 50)));
  const page = Math.max(1, Number(req.query.page ?? 1));

  const where: any = { guildId };
  if (action) where.action = action;
  if (moderatorId) where.moderatorId = moderatorId;
  if (search) {
    where.OR = [
      { reason: { contains: search } },
      { moderatorTag: { contains: search } },
      { targetTag: { contains: search } },
    ];
  }

  const [logs, total] = await Promise.all([
    prisma.moderationLog.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      skip: (page - 1) * limit,
      take: limit,
    }),
    prisma.moderationLog.count({ where }),
  ]);

  res.json({ logs, total, page, totalPages: Math.max(1, Math.ceil(total / limit)) });
});

// Statistiques détaillées des modérateurs
app.get('/api/guilds/:id/stats/moderators', async (req, res) => {
  const guildId = req.params.id;
  const range = typeof req.query.range === 'string' ? req.query.range : '30d';

  const where: any = { guildId };
  if (range === '7d') {
    where.createdAt = { gte: new Date(Date.now() - 7 * 86400_000) };
  } else if (range === '30d') {
    where.createdAt = { gte: new Date(Date.now() - 30 * 86400_000) };
  }

  const logs = await prisma.moderationLog.findMany({
    where,
    orderBy: { createdAt: 'desc' },
  });

  const stats = aggregateModeratorStats(logs);
  res.json({ range, totalActions: logs.length, ...stats });
});

// Tickets et transcripts
app.get('/api/guilds/:id/tickets', async (req, res) => {
  const tickets = await prisma.ticket.findMany({
    where: { guildId: req.params.id },
    orderBy: { createdAt: 'desc' },
    take: 50,
  });
  res.json({ tickets });
});

// Servir le frontend compilé en production si présent
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const clientDistDir = path.resolve(__dirname, '../dist-client');
if (fs.existsSync(clientDistDir)) {
  app.use(express.static(clientDistDir));
  app.get('/{*splat}', (req, res, next) => {
    if (req.path.startsWith('/api')) return next();
    res.sendFile(path.join(clientDistDir, 'index.html'));
  });
}

async function start() {
  await ensureDemoData();
  app.listen(PORT, () => {
    console.log(`🌐 API Dashboard lancée sur http://localhost:${PORT} (DEMO_MODE=${DEMO_MODE})`);
  });
}

void start().catch((err) => {
  console.error('❌ Erreur démarrage API Dashboard:', err);
  process.exit(1);
});
