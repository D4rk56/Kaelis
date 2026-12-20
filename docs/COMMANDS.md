# Référence des modules et commandes

Kaelis propose **18 modules** entièrement configurables depuis le Dashboard Web (activation/désactivation, rôles/salons autorisés ou bloqués, cooldowns et paramètres dédiés).

La source de vérité complète pour les commandes, sous-commandes et paramètres se trouve dans [`packages/database/src/catalog.ts`](../packages/database/src/catalog.ts).

## Catégories principales

| Module / Catégorie | Description |
| --- | --- |
| **Modération** | `/ban`, `/deban`, `/expulser`, `/exclure`, `/avertir`, `/avertissements`, `/effacer`, `/verrouiller`, `/deverrouiller`, `/mode-lent` |
| **Déplacement** | `/deplacer` (`membre`, `tous`, `role`, `panneau`), `/deplacer-messages` et menus contextuels clic droit (*« Déplacer vers mon vocal »*, *« Déplacer ce message »*) |
| **Auto-Modération** | `/automod` — anti-spam, anti-invitations Discord, anti-liens, anti-majuscules, anti-mentions, anti-raid |
| **Sécurité** | Protections serveur, vérifications et durcissement |
| **Signalements** | Signalements de membres ou messages avec suivi staff |
| **Communication** | Annonces, messages et `/embed` |
| **Rôles** | Auto-rôles et `/roles-boutons` |
| **Bienvenue** | Messages de bienvenue / au revoir configurables |
| **Niveaux (XP)** | `/niveau`, `/classement`, `/recompense-niveau` |
| **Économie** | `/solde`, `/journalier`, `/travailler`, `/payer`, `/boutique`, `/acheter`, `/inventaire`, `/admin-economie` |
| **Tickets** | `/ticket panneau` (catégories, prise en charge, fermeture + transcript archivé) |
| **Concours** | `/concours` (création et tirage au sort) |
| **Suggestions** | `/suggestion` (propositions et votes) |
| **Anniversaires** | `/anniversaire` (rappels automatiques) |
| **Engagement** | Outils d'animation et d'interaction communautaire |
| **Vocaux Temp.** | `/vocal-temp` avec panneau de contrôle par boutons |
| **Mini-Jeux** | `/jeu morpion`, `/jeu pfc`, `/jeu quiz` |
| **Logs & Utilitaires** | Journalisation serveur, `/info`, `/aide` interactif |

---

## Remerciements

Un grand merci à **[DraftBot](https://draftbot.fr)** pour la mise à disposition et la clarté de sa documentation, utilisée comme référence pour la conception et l'organisation des commandes et modules de Kaelis.
