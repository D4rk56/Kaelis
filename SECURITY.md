# Politique de sécurité

## Versions supportées

| Version | Supportée |
| --- | --- |
| `1.x` | :white_check_mark: Oui |
| `< 1.0` | :x: Non |

## Signaler une vulnérabilité

Si vous découvrez une faille de sécurité dans **Kaelis**, merci de **ne pas ouvrir d'issue publique**.

Utilisez plutôt le canal privé **GitHub Security Advisories** :

1. Rendez-vous sur [l'onglet Security de D4rk56/Kaelis](https://github.com/D4rk56/Kaelis/security/advisories/new).
2. Décrivez la vulnérabilité avec un maximum de détails :
   - Composant concerné (`bot`, `dashboard`, `database`, workflow CI/CD, Docker)
   - Étapes de reproduction ou preuve de concept
   - Impact potentiel
   - Suggestion de correctif si vous en avez une

### Délais indicatifs

- **Accusé de réception** : sous 48 heures.
- **Évaluation initiale** : sous 5 jours ouvrés.
- **Correctif** : priorisé selon la sévérité (publication d'un tag `v1.x.y` dès validation).

## Bonnes pratiques de déploiement

- **Ne jamais commiter `.env`**, de token Discord, de `DISCORD_CLIENT_SECRET` ni de `SESSION_SECRET`.
- Définir **`DEMO_MODE=false`** en production afin de désactiver les données de démonstration et imposer l'authentification OAuth2.
- Générer un **`SESSION_SECRET`** aléatoire et long (au moins 32 caractères).
- Appliquer le **principe du moindre privilège** pour les permissions du bot Discord (éviter `Administrator` si des permissions précises suffisent).
- Restreindre les droits d'accès au volume et au fichier **SQLite** (`/app/data/kaelis.db`) et effectuer des sauvegardes régulières.
- Maintenir les dépendances à jour via **Dependabot** et utiliser les images Docker GHCR versionnées (`ghcr.io/d4rk56/kaelis-bot:v1.x.y`).
