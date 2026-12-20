import 'dotenv/config';
import type { PrismaClient } from '@bot/database';
import { createDashboardApp } from './app.js';

const PORT = Number(process.env.API_PORT ?? 3001);
const DEMO_GUILD_ID = 'demo-server-fr';

async function ensureDemoData(prisma: PrismaClient, demoMode: boolean): Promise<void> {
  if (!demoMode) return;
  const existing = await prisma.guildConfig.findUnique({ where: { id: DEMO_GUILD_ID } });
  if (existing) return;

  await prisma.guildConfig.create({
    data: {
      id: DEMO_GUILD_ID,
      name: 'Communauté FR • Serveur Démo',
      botInstalled: true,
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
          {
            authorTag: 'Maxime#1024',
            content: 'Bonjour, je n’arrive plus à rejoindre le vocal VIP.',
            createdAt: new Date(now - 7200_000).toISOString(),
          },
          {
            authorTag: 'Lucas#0001',
            content: 'Salut ! C’est corrigé, ton rôle a été mis à jour.',
            createdAt: new Date(now - 6900_000).toISOString(),
          },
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

async function start(): Promise<void> {
  const { app, prisma, demoMode } = createDashboardApp();
  await ensureDemoData(prisma, demoMode);
  app.listen(PORT, () => {
    console.log(`🌐 API Dashboard lancée sur http://localhost:${PORT} (DEMO_MODE=${demoMode})`);
  });
}

void start().catch((err) => {
  console.error('❌ Erreur démarrage API Dashboard:', err);
  process.exit(1);
});
