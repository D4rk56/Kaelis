# Architecture technique

**Kaelis** est organisé en **monorepo npm workspaces** composé de trois paquets principaux :

```text
apps/bot          ──┐
                    ├──> packages/database (@bot/database)
apps/dashboard    ──┘
```

## `packages/database` (`@bot/database`)

- **Schéma Prisma SQLite** (`prisma/schema.prisma`) : serveurs, configurations par module et par commande, sanctions, niveaux, économie, tickets, signalements, logs, anniversaires, concours, commandes personnalisées et snippets.
- **Client partagé** (`src/index.ts`) : accès typé à la base SQLite pour le bot et l'API.
- **Catalogue browser-safe** (`src/catalog.ts`) : définitions des 18 modules, des commandes, des paramètres configurables et des validations. **Aucun import Node.js ni Prisma** n'est autorisé dans ce fichier afin de permettre son import direct par React/Vite.
- **Permissions** (`src/permissions.ts`) : helpers partagés de vérification des droits.

## `apps/bot` (`@bot/bot`)

- Construit sur **Discord.js v14** et **TypeScript**.
- **`src/core/`** : client principal (`BotClient.ts`), validation d'environnement (`env.ts`), garde-fous de commandes (`commandGuard.ts`), synchronisation des serveurs (`guildSync.ts`), enregistrement des commandes slash (`registerCommands.ts`) et planificateur (`scheduler.ts`).
- **`src/modules/`** : 18 modules fonctionnels découplés (modération, auto-modération, sécurité, signalements, communication, rôles, bienvenue, niveaux, économie, tickets, communauté, engagement, vocaux temporaires, mini-jeux, utilitaires, logs).
- **`src/utils/`** : gestion des durées, embeds, logger, helpers serveur et protection SSRF (`ssrf.ts`).

## `apps/dashboard` (`@bot/dashboard`)

- **Backend (`server/`)** : API **Express 5** avec authentification **OAuth2 Discord** (`auth.ts`), middlewares de sécurité (`middleware.ts`), routes REST par serveur (`routes/guilds.ts`) et agrégation des statistiques (`stats.ts`).
- **Frontend (`client/`)** : SPA **React + Vite + TailwindCSS + Recharts** offrant :
  - `LoginGate` & `GuildPicker` / `AccessDeniedView`
  - `OverviewTab` (métriques globales)
  - `ModulesSettingsTab` (activation des 18 modules)
  - `CommandsConfiguratorTab` (permissions, rôles/salons, cooldowns et paramètres par commande)
  - `CustomCommandsSnippetsTab` (commandes personnalisées & snippets)
  - `LogsStatsTab` (centre de logs filtrable & graphiques modérateurs)
  - `ReportsTicketsTab` (signalements & transcripts de tickets)
  - `EmbedBuilderTab` (créateur d'embeds avec aperçu)

## Flux OAuth2 & sécurité

1. L'utilisateur s'authentifie via Discord OAuth2 sur `/auth/callback`.
2. L'API vérifie les permissions administrateur sur les serveurs sélectionnables.
3. Les sessions sont signées avec `SESSION_SECRET` et les routes mutantes vérifient l'appartenance et les droits de l'utilisateur.
4. En production, `DEMO_MODE=false` désactive tout accès sans authentification.
