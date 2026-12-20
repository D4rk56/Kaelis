# Guide d'installation (local)

## Prérequis

- **Node.js** `>= 20` (recommandé : Node 22 LTS)
- **npm** `>= 10`
- Un compte **Discord** avec une application créée sur le [Portail Développeur Discord](https://discord.com/developers/applications)

## 1. Configuration de l'application Discord

1. Créez une nouvelle application sur le portail développeur Discord.
2. Dans l'onglet **Bot** :
   - Créez/récupérez le **Token** (`DISCORD_TOKEN`).
   - Activez les **Privileged Gateway Intents** nécessaires (`Server Members Intent`, `Message Content Intent`).
3. Dans l'onglet **OAuth2** :
   - Notez le **Client ID** (`DISCORD_CLIENT_ID`) et le **Client Secret** (`DISCORD_CLIENT_SECRET`).
   - Ajoutez l'URL de redirection correspondant à `DISCORD_REDIRECT_URI` (ex. `http://localhost:3001/auth/callback`).
4. Invitez le bot sur votre serveur avec les scopes `bot` et `applications.commands` et la permission `Administrateur` (recommandée par défaut).

## 2. Installation du projet

```bash
git clone https://github.com/D4rk56/Kaelis.git
cd Kaelis
cp .env.example .env
npm ci
```

Renseignez ensuite les variables dans `.env` (`DISCORD_TOKEN`, `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET`, `SESSION_SECRET`, etc.).

## 3. Initialisation de la base SQLite (Prisma)

```bash
npm run db:generate
npm run db:push
```

> Pour explorer la base visuellement : `npm run db:studio`.

## 4. Déploiement des commandes slash

```bash
npm run deploy:commands
```

Si `DISCORD_GUILD_ID` est renseigné, les commandes sont déployées instantanément sur ce serveur de test.

## 5. Lancement en développement

Dans deux terminaux distincts :

```bash
# Terminal 1 — Bot Discord
npm run dev:bot

# Terminal 2 — Dashboard Web (API Express + Client Vite)
npm run dev:dashboard
```

Le dashboard est accessible sur `http://localhost:5173`. En local, `DEMO_MODE=true` permet d'explorer l'interface avec des données d'exemple sans connexion OAuth2.

## 6. Build et tests

```bash
npm run build
npm test
```
