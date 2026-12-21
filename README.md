# Kaelis — Bot Discord Moderne 100 % Français

[![CI](https://github.com/D4rk56/Kaelis/actions/workflows/ci.yml/badge.svg)](https://github.com/D4rk56/Kaelis/actions/workflows/ci.yml)
[![Docker Release](https://github.com/D4rk56/Kaelis/actions/workflows/docker.yml/badge.svg)](https://github.com/D4rk56/Kaelis/actions/workflows/docker.yml)
[![Security Audit](https://github.com/D4rk56/Kaelis/actions/workflows/security.yml/badge.svg)](https://github.com/D4rk56/Kaelis/actions/workflows/security.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

**Kaelis** est un bot Discord complet en **TypeScript / Discord.js v14**, accompagné d'une base **SQLite (Prisma ORM)** et d'un **Dashboard Web moderne** (React + Vite + TailwindCSS + Recharts + API Express 5) avec authentification **OAuth2 Discord**, configuration granulaire par commande, **centre de logs** et **statistiques des modérateurs**.

## Statut

> [!NOTE]
> **Kaelis** est en cours de développement actif. Des changements peuvent survenir entre les versions ; n'hésitez pas à signaler tout problème dans les [issues](https://github.com/D4rk56/Kaelis/issues).

---

## Fonctionnalités (18 modules)

- **Modération** : sanctions complètes (`/ban`, `/deban`, `/expulser`, `/exclure`, `/avertir`, `/avertissements`, `/effacer`, `/verrouiller`, `/deverrouiller`, `/mode-lent`).
- **Déplacement Vocal & Messages** : `/deplacer` (`membre`, `tous`, `role`, `panneau`), `/deplacer-messages` (avec conservation du pseudo, avatar et pièces jointes via Webhook/fallback Embed), ainsi que les menus contextuels au clic droit.
- **Auto-Modération** : anti-spam, anti-invitations Discord, anti-liens, anti-majuscules, anti-mentions, anti-raid (`/automod`).
- **Sécurité** : protections avancées, vérifications et durcissement serveur.
- **Signalements** : système de signalements membres/messages avec suivi staff.
- **Communication** : annonces, embeds interactifs (`/embed`), messages personnalisés.
- **Rôles** : attribution automatique, rôles par boutons (`/roles-boutons`) et gestion simplifiée.
- **Bienvenue** : messages de bienvenue / au revoir personnalisables et auto-rôles.
- **Niveaux (XP)** : `/niveau`, `/classement` paginé, `/recompense-niveau`.
- **Économie** : `/solde`, `/journalier` (avec série), `/travailler`, `/payer`, `/boutique`, `/acheter`, `/inventaire`, `/admin-economie`.
- **Tickets** : `/ticket panneau` avec catégories, prise en charge, fermeture et transcript archivé.
- **Concours** : création, gestion et tirage au sort (`/concours`).
- **Suggestions** : soumission et vote communautaire (`/suggestion`).
- **Anniversaires** : enregistrement et rappels automatiques (`/anniversaire`).
- **Engagement** : fonctionnalités d'animation et de fidélisation de la communauté.
- **Salons vocaux temporaires** : `/vocal-temp` et panneau de contrôle par boutons.
- **Mini-jeux** : `/jeu morpion`, `/jeu pfc`, `/jeu quiz`.
- **Logs & Utilitaires** : journalisation détaillée des événements serveur, `/info`, `/aide` interactif.

### Dashboard Web (OAuth2 Discord)

- **Authentification OAuth2** avec sélection de serveur réservée aux administrateurs.
- **Vue d'ensemble** : métriques clés et état des services.
- **Modules On/Off** : activation/désactivation instantanée des 18 modules.
- **Configurateur par commande** : activation, rôles/salons autorisés ou bloqués, cooldown et paramètres personnalisés.
- **Commandes personnalisées & snippets** : création et gestion depuis l'interface web.
- **Centre de Logs & Statistiques** : filtres avancés, graphiques Recharts et classement des modérateurs.
- **Tickets & Signalements** : consultation et archivage des transcripts.
- **Embed Builder** : éditeur visuel avec aperçu Discord.

---

## Architecture du monorepo

```text
.
├── apps/
│   ├── bot/              # Bot Discord (Discord.js v14 + TypeScript)
│   └── dashboard/        # Backend Express 5 API + Frontend React/Vite
├── packages/
│   └── database/         # Schéma Prisma, client SQLite & catalogue browser-safe (@bot/database)
├── docs/                 # Documentation détaillée
├── .github/              # Workflows CI/CD, Dependabot, templates Issues/PR, CODEOWNERS
├── Dockerfile            # Build multi-stage (targets: bot, dashboard)
└── docker-compose.yml    # Déploiement local avec volume SQLite partagé
```

---

## Démarrage rapide (local)

1. Copier `.env.example` en `.env` et renseigner vos identifiants Discord.
2. Installer les dépendances :
   ```bash
   npm ci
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

Dashboard accessible sur `http://localhost:5173` (avec `DEMO_MODE=true` par défaut en local pour prévisualiser les logs et statistiques sans OAuth2).

> Consultez le guide complet : [docs/INSTALLATION.md](docs/INSTALLATION.md).

---

## Déploiement Docker & Images GHCR

### Avec Docker Compose

```bash
cp .env.example .env
# Renseigner DISCORD_TOKEN, DISCORD_CLIENT_ID, DISCORD_CLIENT_SECRET, SESSION_SECRET et DEMO_MODE=false
docker compose up -d --build
```

Le dashboard compilé (API + frontend) est exposé sur `http://localhost:3001`. La base SQLite est persistée dans le volume Docker `kaelis-data` (`/app/data/kaelis.db`), partagé entre le bot et le dashboard.

### Images précompilées (GHCR)

Les images Docker sont construites et publiées **uniquement à partir des tags de version `v*`** (ex. `v1.0.0`) ou via un déclenchement manuel (`workflow_dispatch`) :

- `ghcr.io/d4rk56/kaelis-bot:1.0.0` (et `:latest` sur les tags stables)
- `ghcr.io/d4rk56/kaelis-dashboard:1.0.0` (et `:latest` sur les tags stables)

> Consultez le guide complet : [docs/DOCKER.md](docs/DOCKER.md).

---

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
| `SESSION_SECRET` | Secret de session (aléatoire, ≥ 32 caractères en prod) | — |
| `DEMO_MODE` | Active des données de démonstration si la base est vide (`false` en prod) | `true` |

---

## Documentation

- [Guide d'installation](docs/INSTALLATION.md)
- [Guide Docker & GHCR](docs/DOCKER.md)
- [Architecture technique](docs/ARCHITECTURE.md)
- [Référence des commandes et modules](docs/COMMANDS.md)
- [Guide de contribution](CONTRIBUTING.md)
- [Code de conduite](CODE_OF_CONDUCT.md)
- [Politique de sécurité](SECURITY.md)
- [Journal des modifications](CHANGELOG.md)
- [Guide pour les agents IA (`AGENTS.md`)](AGENTS.md)

---

## Licence

Distribué sous licence [MIT](LICENSE).

---

## Remerciements

Un grand merci à l'équipe de **[DraftBot](https://draftbot.fr)** pour la qualité de sa documentation, utilisée comme source de référence et d'inspiration pour la conception et la structuration des commandes et fonctionnalités de Kaelis.
