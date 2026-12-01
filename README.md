# 🎄 Listes de Noël — installation sur Vercel + Turso

Appli web mobile pour les listes de Noël de la famille :

- une page par liste (Lorette, Mathilde, Maman, Papa), priorités de Lorette mises en avant ;
- chaque cadeau peut avoir une photo, un prix indicatif, des liens et une note ;
- **seul l'administrateur** (toi) ajoute, modifie, supprime, réordonne les cadeaux et les listes, depuis le téléphone ou l'ordinateur ;
- la famille entre avec son prénom + un **code familial** et peut seulement **réserver** (« Je m'en occupe »), puis suivre Réservé → Acheté → Emballé ;
- vues « Mes cadeaux » (budget, avancement) et « Qui offre quoi » ;
- export PDF de chaque page via l'impression du navigateur ;
- 3 thèmes de Noël au choix (Tradition, Nuit nordique, Pain d'épices) + neige, à changer dans **Réglages** ;
- sauvegarde JSON téléchargeable.

Les données et les photos sont stockées dans Turso (les photos sont réduites à ~900 px dans le navigateur avant l'envoi).

## 1. Créer la base Turso

```bash
turso db create listes-noel
turso db show listes-noel --url          # → TURSO_DATABASE_URL (libsql://…)
turso db tokens create listes-noel       # → TURSO_AUTH_TOKEN
```

Les tables sont créées et préremplies automatiquement au premier appel de l'API (depuis `lib/seed.json`).

## 2. Déployer sur Vercel

Depuis ce dossier `app/` (ou après l'avoir poussé dans un dépôt Git relié à Vercel) :

```bash
npm i -g vercel
vercel                # premier déploiement, framework : « Other »
```

Puis dans **Vercel → Project → Settings → Environment Variables**, ajoute :

| Variable | Valeur |
|---|---|
| `TURSO_DATABASE_URL` | l'URL `libsql://…` de l'étape 1 |
| `TURSO_AUTH_TOKEN` | le jeton de l'étape 1 |
| `ADMIN_PASSWORD` | ton mot de passe administrateur |
| `FAMILY_CODE` | le code à donner à la famille (majuscules et accents ignorés) |
| `SESSION_SECRET` | une longue chaîne aléatoire (`openssl rand -hex 32`) |

Redéploie (`vercel --prod`). C'est prêt.

> Si le dossier `app/` est un sous-dossier d'un dépôt, indique `app` comme **Root Directory** dans les réglages du projet Vercel.

## 3. Partager

Envoie à la famille le lien du site et le code familial. Astuce : le lien `https://ton-site.vercel.app/?code=TONCODE` préremplit le code.
Sur iPhone/Android, « Ajouter à l'écran d'accueil » donne une icône comme une appli.

Connecte-toi avec l'onglet **Administrateur** pour gérer les listes (le bouton ＋ en bas à droite d'une liste ajoute un cadeau, le crayon le modifie).

## Tester en local

```bash
npm install
ADMIN_PASSWORD=test FAMILY_CODE=sapin node dev-server.js
# → http://localhost:3000  (base locale dans local.db)
```

Pour tester en local contre Turso, définis aussi `TURSO_DATABASE_URL` et `TURSO_AUTH_TOKEN`.

## Structure

```
api/index.js        fonction Vercel (toutes les routes /api/*)
lib/handler.js      API : connexion, listes, cadeaux, réservations, photos
lib/seed.json       contenu initial (listes des filles, prix et liens trouvés)
public/             interface (HTML/CSS/JS sans framework)
vercel.json         réécriture /api/* → api/index, en-têtes
dev-server.js       serveur local de test
```

## Repartir de zéro

Le préremplissage ne s'exécute que si la table `lists` est vide. Pour réinitialiser :
`turso db shell listes-noel "DELETE FROM reservations; DELETE FROM gifts; DELETE FROM lists; DELETE FROM images;"`
