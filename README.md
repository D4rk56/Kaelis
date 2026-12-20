# Kaelis — Bot Discord Moderne 100 % Français

[![CI](https://github.com/D4rk56/Discord-Bot/actions/workflows/ci.yml/badge.svg)](https://github.com/D4rk56/Discord-Bot/actions/workflows/ci.yml)
[![Docker Build & Publish](https://github.com/D4rk56/Discord-Bot/actions/workflows/docker.yml/badge.svg)](https://github.com/D4rk56/Discord-Bot/actions/workflows/docker.yml)

**Kaelis** est un bot Discord complet en **TypeScript / Discord.js v14**, accompagné de **SQLite (Prisma ORM)** et d'un **Dashboard Web moderne** (React + Vite + TailwindCSS + Recharts) intégrant le **centre de logs** et les **statistiques des modérateurs**.

## Fonctionnalités

- **Modération complète** : `/ban`, `/deban`, `/expulser`, `/exclure`, `/avertir`, `/avertissements`, `/effacer`, `/verrouiller`, `/deverrouiller`, `/mode-lent`
- **Système de Move Vocal simplifié** :
  - `/deplacer membre`, `/deplacer tous`, `/deplacer role`, `/deplacer panneau`
  - **Clic droit sur un membre** → *« Déplacer vers mon vocal »*
- **Déplacement simplifié de Messages** :
  - `/deplacer-messages <salon_cible> <nombre> [supprimer_originaux]` (conserve pseudo, avatar et pièces jointes via Webhook avec fallback Embed)
  - **Clic droit sur un message** → *« Déplacer ce message »*
- **Auto-Modération** : anti-spam, anti-invitations Discord, anti-liens, anti-majuscules, anti-mentions, anti-raid (`/automod`)
- **Niveaux (XP)** : `/niveau`, `/classement` paginé, `/recompense-niveau`
- **Économie** : `/solde`, `/journalier` (avec série), `/travailler`, `/payer`, `/boutique`, `/acheter`, `/inventaire`, `/admin-economie`
- **Tickets** : `/ticket panneau` (catégories, prise en charge, fermeture + transcript archivé)
- **Bienvenue / Au revoir** & auto-rôles
- **Communauté** : `/concours`, `/suggestion`, `/anniversaire`, `/info`, `/aide` interactif, `/embed`, `/roles-boutons`
- **Salons vocaux temporaires** : `/vocal-temp` + panneau de contrôle par boutons
- **Mini-jeux** : `/jeu morpion`, `/jeu pfc`, `/jeu quiz`
- **Dashboard Web** : Vue d'ensemble, Modules on/off, Centre de Logs filtrable, Statistiques des Modérateurs (graphiques + classement), Tickets & Transcripts, Embed Builder.

## Architecture du monorepo

```text
.
├── apps/
│   ├── bot/              # Bot Discord (Discord.js v14 + TypeScript)
│   └── dashboard/        # Backend Express API + Frontend React/Vite
├── packages/
│   └── database/         # Schéma Prisma & client SQLite partagé (@bot/database)
├── .github/workflows/    # Pipelines CI & Docker Build/Publish (GHCR)
├── Dockerfile            # Build multi-stage (targets: bot, dashboard)
└── docker-compose.yml    # Déploiement local avec volume SQLite partagé
```

## Démarrage rapide (local)

1. Copier `.env.example` en `.env` et renseigner vos identifiants Discord.
2. Installer les dépendances :
   ```bash
   npm install
   ```
3. Générer Prisma et créer la base SQLite :
   ```bash
   npm run db:generate
   npm run db:push
   ```
4. Déployer les commandes slash sur Discord :
   ```bash
   npm run deploy:commands
   ```
5. Lancer le bot et le dashboard (dans deux terminaux) :
   ```bash
   npm run dev:bot
   npm run dev:dashboard
   ```
   Dashboard disponible sur `http://localhost:5173` (avec `DEMO_MODE=true` par défaut pour prévisualiser les logs et statistiques immédiatement).

## Déploiement avec Docker Compose

1. Copier `.env.example` en `.env` et renseigner vos identifiants Discord (`DISCORD_TOKEN`, `DISCORD_CLIENT_ID`, etc.).
2. Lancer la stack :
   ```bash
   docker compose up -d --build
   ```
   Le dashboard compilé (API + frontend) sera accessible sur `http://localhost:3001`.
   La base SQLite est persistée dans le volume Docker `kaelis-data` (`/app/data/kaelis.db`), partagé entre le bot et le dashboard.

## Images Docker (GHCR)

À chaque push sur `main` ou sur un tag `v*`, GitHub Actions publie automatiquement les images :

- `ghcr.io/d4rk56/kaelis-bot:latest`
- `ghcr.io/d4rk56/kaelis-dashboard:latest`

## Variables d'environnement

| Variable | Description | Défaut |
| --- | --- | --- |
| `DISCORD_TOKEN` | Token du bot Discord | — |
| `DISCORD_CLIENT_ID` | Client ID de l'application Discord | — |
| `DISCORD_CLIENT_SECRET` | Client Secret OAuth2 Discord | — |
| `DISCORD_GUILD_ID` | ID du serveur pour le déploiement rapide des commandes | *(vide)* |
| `DATABASE_URL` | URL de connexion Prisma SQLite | `file:./dev.db` |
| `DISCORD_REDIRECT_URI` | URL de callback OAuth2 | `http://localhost:3001/auth/callback` |
| `DASHBOARD_URL` | Origine autorisée CORS pour le dashboard | `http://localhost:5173` |
| `API_PORT` | Port du serveur Express du dashboard | `3001` |
| `SESSION_SECRET` | Secret de session | — |
| `DEMO_MODE` | Charge des données de démonstration si la base est vide | `true` |

## Licence

Distribué sous licence [MIT](LICENSE).
