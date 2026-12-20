# AGENTS.md — Guide pour les agents IA et contributeurs

Ce fichier définit l'architecture, les commandes, les conventions et les contraintes critiques du monorepo **Kaelis** (`D4rk56/Kaelis`).

## Architecture du monorepo

```text
.
├── apps/
│   ├── bot/              # Bot Discord (Discord.js v14, TypeScript)
│   └── dashboard/        # API Express 5 + Client React / Vite / TailwindCSS / Recharts
├── packages/
│   └── database/         # Schéma Prisma SQLite & catalogue partagé (@bot/database)
├── docs/                 # Documentation utilisateur et technique
├── .github/              # Workflows CI/CD, Dependabot, templates Issues/PR, CODEOWNERS
├── Dockerfile            # Build multi-stage (targets: bot, dashboard)
└── docker-compose.yml    # Stack locale avec volume SQLite partagé
```

## Commandes essentielles

| Commande | Description |
| --- | --- |
| `npm ci` | Installer les dépendances de manière reproductible |
| `npm run db:generate` | Générer le client Prisma |
| `npm run db:push` | Appliquer le schéma Prisma sur la base SQLite |
| `npm run build` | Compiler `@bot/database`, `@bot/bot` et `@bot/dashboard` |
| `npm test` | Exécuter les suites de tests des 3 workspaces |
| `npm run dev:bot` | Lancer le bot Discord en mode développement |
| `npm run dev:dashboard` | Lancer l'API et le client du dashboard en mode développement |
| `npm run deploy:commands` | Déployer les commandes slash sur Discord |

## Contraintes techniques critiques

1. **Format d'objet Git SHA-256** :
   - Ce dépôt utilise Git avec `--object-format=sha256`.
   - Dans les workflows GitHub Actions, **ne pas remplacer** le checkout manuel (`git init --object-format=sha256` + `git fetch` + `git checkout --detach FETCH_HEAD`) par `actions/checkout` sans vérifier la compatibilité SHA-256.
2. **SQLite & Prisma en tests / CI** :
   - Toujours sérialiser les connexions SQLite lors des tests pour éviter les erreurs `P1008` :
     `DATABASE_URL="file:<chemin>/ci-test.db?connection_limit=1&socket_timeout=30"`
3. **Catalogue partagé browser-safe** :
   - `packages/database/src/catalog.ts` est importé par le frontend React/Vite.
   - Il doit rester **100 % browser-safe** : zéro import Node.js (`fs`, `path`, etc.) et zéro import `@prisma/client`.
4. **Sécurité** :
   - Ne jamais commiter `.env`, de tokens Discord, de `SESSION_SECRET` ou de fichiers `*.db`.
   - Préserver la validation SSRF (`apps/bot/src/utils/ssrf.ts`), les vérifications d'authentification OAuth2 et les garde-fous de permissions (`apps/dashboard/server/auth.ts`, `apps/bot/src/core/commandGuard.ts`).
   - En production, `DEMO_MODE` doit toujours être `false`.

## Conventions Git, PR & Releases

- **Messages de commit** : suivre **Conventional Commits** (`feat:`, `fix:`, `docs:`, `chore:`, `ci:`, `refactor:`, `test:`, `security:`).
- **Pull Requests** :
  - Les labels sont ajoutés automatiquement selon les fichiers modifiés (`pr-automation.yml`).
  - L'auto-merge (`--squash`) est activé **uniquement** après approbation explicite de `@D4rk56` et CI verte.
  - Les mises à jour `minor` et `patch` de Dependabot sont approuvées et fusionnées automatiquement (`dependabot-auto-merge.yml`).
- **Builds Docker & Releases** :
  - Le workflow `.github/workflows/docker.yml` ne construit et ne publie les images GHCR (`ghcr.io/d4rk56/kaelis-bot`, `ghcr.io/d4rk56/kaelis-dashboard`) **qu'à partir des tags `v*`** (ou déclenchement manuel `workflow_dispatch`).
  - Le workflow `.github/workflows/release.yml` crée automatiquement la GitHub Release correspondante sur chaque tag `v*`.
  - Procédure de release (checklist obligatoire avant tout tag/push) :
    1. Synchroniser `"version"` dans les 4 `package.json` (`package.json`, `apps/bot/package.json`, `apps/dashboard/package.json`, `packages/database/package.json`).
    2. Mettre à jour `CHANGELOG.md` avec les changements de la version.
    3. Vérifier que `.env.example` documente toutes les variables d'environnement utilisées (et que `DEMO_MODE=false` est rappelé pour la production).
    4. Lancer `npm run db:generate`, `npm run build` et `npm test` (avec `DATABASE_URL` sérialisé).
    5. Créer le tag annoté puis pousser :
       ```bash
       git tag -a vX.Y.Z -m "Release vX.Y.Z"
       git push origin main --tags
       ```
