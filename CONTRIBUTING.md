# Guide de contribution

Merci de votre intérêt pour **Kaelis** !

## Workflow Git

1. **Forkez** le dépôt `D4rk56/Kaelis` (ou créez une branche si vous avez les droits).
2. Créez une branche dédiée depuis `main` :
   ```bash
   git checkout -b feat/ma-fonctionnalite
   ```
3. Effectuez vos modifications en respectant l'architecture du monorepo (`apps/bot`, `apps/dashboard`, `packages/database`).
4. Vérifiez que tout compile et que les tests passent :
   ```bash
   npm run db:generate
   npm run db:push
   npm run build
   npm test
   ```
5. Commitez en suivant la convention **Conventional Commits** :
   - `feat:` nouvelle fonctionnalité
   - `fix:` correction de bug
   - `docs:` documentation
   - `refactor:` refactorisation
   - `test:` ajout ou correction de tests
   - `ci:` / `chore:` workflows, dépendances, maintenance
   - `security:` correctif de sécurité
6. Ouvrez une **Pull Request** vers `main` en remplissant le template.

## Validation et merge

- Les Pull Requests sont automatiquement labellisées selon les fichiers modifiés et assignées à `@D4rk56` pour relecture.
- Dès que la **CI est verte** et que **`@D4rk56` approuve** la PR, l'auto-merge (`squash`) est activé automatiquement.
- Les builds Docker GHCR et les GitHub Releases ne se déclenchent **qu'à la création d'un tag `v*`**.

## Règles importantes

- Ne commitez jamais de fichiers `.env`, de tokens, de secrets ou de bases `*.db`.
- Gardez `packages/database/src/catalog.ts` **100 % browser-safe** (aucun import Node.js ou Prisma).
- Pour tout problème de sécurité, suivez la procédure décrite dans [SECURITY.md](SECURITY.md).
