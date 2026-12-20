# Journal des modifications (Changelog)

Toutes les modifications notables de **Kaelis** sont documentées dans ce fichier.

Le format est basé sur [Keep a Changelog](https://keepachangelog.com/fr/1.1.0/) et ce projet adhère à [Semantic Versioning](https://semver.org/lang/fr/).

## [1.2.0] — 2026-12-20

### Ajouté
- Refonte visuelle du Dashboard Web (layout type DraftBot, branding Kaelis, rail de serveurs, barre latérale par module).
- Éditeur d'embeds personnalisés par commande et pour les messages de bienvenue/au revoir avec variables dynamiques (`GuildCommandConfig.customEmbed`, `EmbedEditor`).
- Alignement avec les bonnes pratiques Discord.js v14 / API v10 : support du sharding (`apps/bot/src/shard.ts`, `start:sharded`), synchronisation automatique des commandes (`AUTO_SYNC_COMMANDS`), AutoMod natif, sondages natifs et base `i18n`.
- Comportement auto-thread configurable (*Thread It*) dans le module Communication (`autoThread` dans les paramètres de module).

## [1.1.0] — 2026-12-20

### Corrigé
- Les administrateurs Discord contournent désormais par défaut les restrictions de rôles configurées sur les commandes (`commandGuard`).

## [1.0.0] — 2026-12-20

### Ajouté
- Monorepo complet (`apps/bot`, `apps/dashboard`, `packages/database`) avec **Discord.js v14**, **TypeScript**, **Prisma (SQLite)**, **Express 5** et **React / Vite / TailwindCSS / Recharts**.
- 18 modules fonctionnels : Modération, Déplacement vocal/messages, Auto-Modération, Sécurité, Signalements, Communication, Rôles, Bienvenue, Niveaux, Économie, Tickets, Concours, Suggestions, Anniversaires, Engagement, Vocaux temporaires, Mini-jeux et Logs.
- Dashboard Web avec authentification **OAuth2 Discord**, configurateur par commande, commandes personnalisées & snippets, centre de logs filtrable, statistiques des modérateurs, suivi des tickets/signalements et Embed Builder.
- Refonte complète du dépôt : `.gitignore`, `.dockerignore`, `SECURITY.md`, `CONTRIBUTING.md`, `CODE_OF_CONDUCT.md`, `AGENTS.md` et documentation dans `docs/`.
- Templates GitHub (Issues bug/feature, Pull Request) et `CODEOWNERS` (`@D4rk56`).
- Workflows GitHub Actions : `ci.yml`, `security.yml`, `issue-triage.yml`, `pr-automation.yml` (auto-merge sur approbation de `@D4rk56`), `release.yml` et `docker.yml` (publication GHCR déclenchée uniquement sur les tags `v*`).
