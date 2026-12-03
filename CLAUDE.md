# CLAUDE.md — Listes de Noël 2026

Ce fichier résume le projet pour une future session de Claude (ou un humain) : le contexte, les décisions prises et le fonctionnement du code.
Langue du projet : **français**, pour l'interface, les messages d'erreur, les commentaires et les échanges avec le propriétaire.

## Contexte

- Appli web privée de listes de Noël pour une famille. Le propriétaire est le papa (rôle **admin**).
- Listes : **Lorette**, **Mathilde** (les deux filles), **Raqueo** et **Beud** (les parents, listes vides au départ ; ex-« Maman » et « Papa », renommées le 2026-12-01).
- Les listes des filles viennent de photos de leurs lettres (`../assetsListes/`) et sont préremplies dans `lib/seed.json`.
- Au moins 10 personnes de la famille consultent l'appli, surtout sur **mobile**.

## Décisions validées par le propriétaire (ne pas remettre en cause sans lui demander)

| Sujet | Décision |
|---|---|
| Hébergement | **Vercel** (fonction Node) + base **Turso** (libSQL), comme il en a l'habitude |
| Droits | **Seul l'admin** ajoute, modifie, supprime ou réordonne les cadeaux et les listes. La famille peut **seulement réserver** |
| Accès | Prénom + **code familial** (`FAMILY_CODE`) pour la famille, prénom + **mot de passe** (`ADMIN_PASSWORD`) pour l'admin. Pas de comptes individuels |
| Qui a réservé | La réservation est enregistrée au prénom saisi à la connexion. **Seul l'admin voit qui offre quoi** (noms sur les fiches + onglet « Qui offre quoi »). La famille voit seulement « Déjà réservé » et ses propres réservations : `state()` remplace les autres réservations par `{ by: null }` côté serveur (décision du 2026-12-01) |
| Hors liste | La famille peut ajouter un cadeau **hors liste** (« J'offre autre chose »). Formulaire réduit à « Quoi ? » et « Pour qui ? » (choix de la liste), demande du 2026-12-01. Le cadeau est réservé d'office au prénom de connexion, visible de tous avec le badge « Hors liste » ; seuls l'admin et l'auteur voient qui l'a ajouté. L'auteur peut le retirer (ce qui le supprime), l'admin peut le modifier ou le supprimer (décision du 2026-12-01) |
| Filles | Elles n'ont **pas accès** à l'appli : pas de mode enfant |
| Masquage | **Pas besoin** de cacher les réservations au propriétaire d'une liste |
| Budget | Pas de plafond. On affiche seulement un total estimé par personne (« Mes cadeaux ») |
| Style | Thèmes classiques jugés trop « gnangnan ». **Thème validé : n° 6 « Sapin »**, moderne, défini par défaut |
| Prix et liens | Claude a fait une première recherche (29 prix sur 35, 9 liens). Le propriétaire complète ou corrige ensuite via l'interface |

## Fonctionnalités

- Une page par liste. Les priorités de Lorette sont marquées ★, affichées en tête et filtrables.
- Chaque cadeau peut avoir : un titre, une photo (prise au téléphone et redimensionnée à ~900 px dans le navigateur), un prix indicatif, jusqu'à 6 liens, une note, un drapeau prioritaire et un drapeau « plusieurs personnes peuvent l'offrir » (`multi`, pour les bonbons, les cartes cadeaux, etc.).
- Le bouton « Je m'en occupe » réserve un cadeau. Ensuite, la personne suit le statut **Réservé → Acheté → Emballé** et peut saisir le montant payé.
- Vues : Accueil (cartes avec progression), Liste, **Mes cadeaux** (budget et avancement), **Qui offre quoi** (admin seulement : cadeaux regroupés par personne, cadeaux restants, retrait d'une réservation), **Réglages** (admin : thème, neige, titre, gestion des listes, lien de partage, sauvegarde JSON).
- Image depuis un lien (demande du 2026-12-02) : dans le formulaire cadeau, quand on renseigne un lien et qu'il n'y a pas de photo, `POST /api/link-image` (admin) lit la page et prend `og:image`, `twitter:image`, `image_src`, le JSON-LD ou l'image Amazon ; le navigateur la redimensionne puis l'envoie à `/upload`. Bouton « Image depuis le lien » pour forcer, et bouton « Compléter les images depuis les liens » dans Réglages pour les cadeaux existants. Protection SSRF : refus des IP privées (à chaque redirection), 8 s, 3 Mo max. Certains sites (Amazon, Fnac…) peuvent bloquer les serveurs Vercel : on ajoute alors la photo à la main.
- Bouton « J'offre autre chose » en bas de chaque liste (famille et admin) : crée un cadeau `extra` déjà réservé, limité à 30 par personne. Annuler la réservation de l'auteur (par lui ou par l'admin) supprime le cadeau.
- Masquer un cadeau (demande du 2026-12-03) : case « Masquer » dans la fiche (colonne `hidden`). `state()` ne l'envoie pas à la famille, qui ne peut pas non plus le réserver ; l'admin le voit grisé avec le badge « Masqué ». Les réservations existantes sont conservées. Exclu des compteurs et de l'export PDF.
- Cartes choisies en pastel (demande du 2026-12-03) : vert d'eau quand le cadeau est pris par quelqu'un d'autre, pêche quand c'est le mien (variables `--taken-bg`, `--mine-bg` en fin de `style.css`).
- Export PDF : `window.print()` avec une feuille de style `@media print`.
- Prénoms à la connexion (demande du 2026-12-02) : réglages `members` (famille) et `admins` (2 admins : Beud et Raqueo, même mot de passe), saisis dans Réglages, **jamais dans le dépôt public**. L'écran de connexion les propose en liste déroulante (+ « Autre… » pour une saisie libre), via `GET /api/names` (public). Sans liste, saisie libre.
- Écran de connexion : prénom + code familial uniquement ; l'accès admin est caché : un appui sur le badge « NOËL » en haut bascule vers le mot de passe admin (un nouvel appui revient au code familial), rien d'autre ne l'indique (demande du 2026-12-01).
- Le lien `/?code=XXXX` préremplit le code familial. L'appli est installable sur l'écran d'accueil (manifest et icône SVG).

## Architecture

```
api/index.js        Fonction Vercel unique : réexporte lib/handler.js
lib/handler.js      Toute l'API : routes, sessions, accès Turso, création du schéma et préremplissage
lib/seed.json       Contenu initial (réglages, 4 listes, cadeaux avec prix, liens et notes)
public/index.html   Coquille de la SPA, chargement des polices Google
public/app.js       Interface en JS vanilla : routage par hash, rendu en template strings
public/style.css    Thèmes (variables CSS) et composants
vercel.json         outputDirectory=public ; réécrit /api/:path* vers /api/index?__path=:path*
dev-server.js       Serveur local qui sert public/ et appelle le handler (base file:local.db)
README.md           Guide de déploiement pas à pas
```

- **Aucun framework** ni étape de build. Seule dépendance : `@libsql/client`.
- Sessions : cookie `noel` signé en HMAC-SHA256 (`SESSION_SECRET`), HttpOnly, valable 120 jours. Il contient `{ role: 'admin'|'family', name }`.
- Le chemin de l'API se lit dans `?__path=` (réécriture Vercel) ou, en local, dans le chemin de l'URL.
- Le schéma est créé avec `CREATE TABLE IF NOT EXISTS` au premier appel. Le préremplissage depuis `seed.json` ne se fait **que si la table `lists` est vide**.
- Toutes les mutations renvoient l'état complet (`GET /api/state`) que le client re-rend.

### Tables Turso

- `settings(key, value JSON)` : `title`, `theme`, `snow`, `members`, `admins`
- `lists(id, name, emoji, intro, ord)`
- `gifts(id, list_id, title, priority, note, links JSON, price, image, multi, ord, created_at, extra_by, extra_key, hidden)` : `extra_*` = auteur d'un cadeau hors liste (colonnes ajoutées par `ALTER TABLE` dans `init()`)
- `reservations(gift_id, by_name, by_key, status, note, paid, at)`, clé primaire `(gift_id, by_key)`. `by_key` est le prénom normalisé (minuscules, **accents conservés** depuis le 2026-12-02, car « Vôvô » et « VóVó » sont deux personnes).
- `images(id, mime, data base64, created_at)`, servies par `GET /api/img/:id`

### Routes `/api/*`

Publiques : `POST login`, `POST logout`, `GET names`.
Connecté : `GET state`, `POST|PUT|DELETE gifts/:id/reserve`, `POST lists/:id/extra` (hors liste), `DELETE gifts/:id` (admin, ou auteur d'un cadeau hors liste), `GET img/:id`.
Admin : `POST gifts`, `PUT gifts/:id`, `POST lists/:id/order`, `POST lists`, `PUT|DELETE lists/:id`, `PUT settings`, `GET export`, `POST upload`, `POST link-image`.

## Thèmes

Ils sont définis par `[data-theme=…]` dans `style.css` et listés dans `THEMES` (`app.js` et `lib/handler.js`, à garder synchronisés).

- Classiques : `tradition`, `nordique`, `epices`. Ils utilisent des émojis, une guirlande et des motifs.
- Modernes (`modern: true`, ce qui ajoute la classe `.modern` sur `<html>`) : `minuit`, `editorial`, **`sapin` (par défaut)**. Ils masquent les émojis (`.emo`), la guirlande et les motifs, et affichent l'initiale du cadeau à la place de la photo manquante.
- Navigation : icônes SVG au trait (`ICONS` dans `app.js`).
- Pour ajouter un thème : bloc de variables CSS + entrée dans `THEMES` (front) + entrée dans `THEMES` (handler).

## Variables d'environnement (Vercel)

`TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN`, `ADMIN_PASSWORD`, `FAMILY_CODE`, `SESSION_SECRET`.
Sans elles, des valeurs par défaut de test sont utilisées (`admin-noel` / `sapin2026`) : **à ne jamais garder en production**. Ne jamais écrire de secret dans le dépôt.

## Développement

```bash
npm install
ADMIN_PASSWORD=test FAMILY_CODE=sapin node dev-server.js   # http://localhost:3000
```

Les tests ont été faits avec Playwright (émulation iPhone 13) : connexion admin et famille, réservation, refus d'une double réservation, refus des routes admin pour la famille, envoi de photo, 6 thèmes. Les aperçus sont dans `../apercus/`.

## Points à vérifier ou pistes

- À vérifier par le propriétaire : « La Légende de Spectral », supposé être *Les Royaumes de Feu – Légendes : Spectral* ; « Tueurs de dragons », probablement de la même série ; les références Ongles Safari et Xooloo (« my cousine »), introuvables en ligne.
- Option proposée mais pas encore demandée : confirmer ou changer le prénom au moment de « Je m'en occupe », pour un téléphone partagé.
- La limite anti-force brute de la connexion est en mémoire, par instance Vercel (protection « au mieux »).
