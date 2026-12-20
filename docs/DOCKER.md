# Guide Docker & Images GHCR

## Politique de publication des images

Les images Docker officielles ne sont construites et publiées sur **GitHub Container Registry (GHCR)** **qu'à partir des tags de version `v*`** (ex. `v1.0.0`, `v1.1.0`) ou lors d'un déclenchement manuel (`workflow_dispatch`) dans GitHub Actions :

- `ghcr.io/d4rk56/kaelis-bot:<version>`
- `ghcr.io/d4rk56/kaelis-dashboard:<version>`

Le tag `:latest` est mis à jour uniquement pour les releases stables (sans suffixe de pré-release `-`).

## Déploiement local avec Docker Compose

1. Préparez votre fichier `.env` à partir de `.env.example` :
   ```bash
   cp .env.example .env
   ```
   Pensez à définir **`DEMO_MODE=false`** et un **`SESSION_SECRET`** fort en production.
2. Construisez et démarrez la stack :
   ```bash
   docker compose up -d --build
   ```
3. Consultez les logs :
   ```bash
   docker compose logs -f
   ```

Le dashboard (API + frontend compilé) est accessible sur `http://localhost:3001`.

## Persistance des données (SQLite)

Les deux conteneurs (`kaelis-bot` et `kaelis-dashboard`) partagent le volume Docker nommé `kaelis-data` monté sur `/app/data` (`DATABASE_URL=file:/app/data/kaelis.db`).

### Sauvegarde rapide

```bash
docker run --rm -v kaelis-data:/data -v $(pwd):/backup alpine \
  tar czf /backup/kaelis-data-backup.tar.gz -C /data .
```

## Créer une nouvelle release Docker

Pour déclencher un nouveau build Docker GHCR et une GitHub Release :

```bash
git tag -a v1.1.0 -m "Release v1.1.0"
git push origin v1.1.0
```
