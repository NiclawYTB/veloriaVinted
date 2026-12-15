# AGENTS.md — consignes pour les agents (Codex / ChatGPT / Claude…)

À lire **avant toute modification**. Le README explique ce que fait l'extension pour l'utilisateur ; ce fichier explique comment y travailler sans casser le compte Vinted de son propriétaire.

## Le projet en bref

Extension Opera/Chrome **Manifest V3**, sans aucune dépendance ni étape de build : du JavaScript simple, chargé tel quel (`opera://extensions` → « Charger l'extension non empaquetée »). Usage **personnel** : un revendeur qui gère ses annonces Vinted.

- **Republier** une annonce, seule ou par lots : chaque annonce devient un **brouillon complet** (photos, catégorie, marque, taille, état…). C'est l'utilisateur qui publie.
- **Panel « Mes annonces »** (v0.5.0), ouvert au clic sur l'icône : toutes les annonces, stats, recherche, filtres, tri.
- **Prochaine étape** : Leboncoin dans le même panel (lecture des annonces, puis publication croisée Vinted + Leboncoin). Voir « Feuille de route ».

L'interface et les messages sont **en français**, en tutoiement, en langage simple.

## Fichiers

| Fichier | Rôle |
|---|---|
| `manifest.json` | Permissions, hôtes Vinted, scripts. Version à monter à chaque livraison. |
| `background.js` | Service worker : file de republication (`chrome.storage` + `chrome.alarms`, verrou `locked()`), onglet de travail, notifications, badge, et le handler `panelFetch` du panel. Tous les messages passent par l'objet `HANDLERS`. |
| `lib.js` | Fonctions **pures** de la republication (lecture du flux Next.js/React Flight de la page Modifier, corps du brouillon, délais, file). Exporte `VRLib` (navigateur) / `module.exports` (Node). |
| `content.js` | Interface injectée dans vinted.fr (boutons, sélection sur le profil, formulaire, suivi) et exécution d'une republication dans la page Modifier. |
| `inject.js` | Monde MAIN : recopie les en-têtes que le site envoie à `/api/v2` et les réponses JSON d'articles. |
| `panel.html` / `panel.css` / `panel.js` | Panel « Mes annonces » (page de l'extension). Ne fait **aucune** requête lui-même : il passe par `panelFetch`. |
| `panel-lib.js` | Fonctions pures du panel (`normalizeItem`, `hasNextPage`, `stats`, `filterSort`…). Exporte `VPLib`. |
| `tests/` | `*.test.js` (Node, `node --test`) et `e2e*.mjs` (Playwright + Chromium, faux vinted.fr). |
| `backup-0.2.0/` | Ancienne version, à ne pas modifier. |

## Règles absolues (à ne jamais enfreindre)

1. **Ne jamais inventer un endpoint Vinted ou Leboncoin.** Chaque requête doit venir d'une **capture HAR** de l'utilisateur ou du code JS public du site, et être listée dans le README (« Requêtes … utilisées »). Pas de HAR = pas de fonctionnalité : demande la capture (F12 → Réseau → Conserver le journal → Fetch/XHR → refaire l'action → Exporter HAR).
2. **Aucun contournement d'anti-bot** (DataDome sur Vinted et Leboncoin, captcha, empreinte, rotation d'IP, faux User-Agent…). Sur **401 / 403 / 429 / captcha / page de blocage** : arrêt net, **pas de nouvel essai**, message clair à l'utilisateur. Nouvel essai permis seulement sur coupure réseau ou 5xx (`isTransientStatus`).
3. **Les requêtes partent de la session du navigateur**, depuis un onglet du site (monde MAIN, `chrome.scripting.executeScript`), avec les cookies et en-têtes du site. Jamais de mot de passe demandé, jamais de cookie ou de jeton envoyé ailleurs, aucun serveur externe.
4. **Aucun onglet au premier plan** : un onglet Vinted déjà ouvert, ou un onglet épinglé et **inactif** (`active: false`).
5. **Protection du compte** : délais aléatoires, limite par jour, plage horaire, un seul lot à la fois, pause après 2 échecs de suite. Une nouvelle action en masse doit avoir les mêmes garde-fous.
6. **Rien n'est publié automatiquement** tant que la requête de publication n'a pas été relevée dans un HAR. Une suppression n'est permise que si la nouvelle annonce est vue en ligne.
7. **Liste fermée de requêtes pour le panel** : `PANEL_PATHS` dans `background.js`. Pour ajouter une requête, l'ajouter à cette liste **et** au README, avec sa source.
8. **Ne jamais committer** de capture HAR, de page enregistrée, de cookie, de jeton ni de données personnelles (le dépôt est **public**). Les tests utilisent des données inventées (`tests/fixture.js`).

## Requêtes connues (Vinted)

| Requête | Usage |
|---|---|
| `GET /api/v2/users/current` | `user.id`, `user.login` (panel) |
| `GET /api/v2/wardrobe/{uid}/items?page=N&per_page=20&order=relevance` | annonces de l'utilisateur : `can_edit`, `is_draft`, `is_closed`, `is_reserved`, `photos[]`, `price{amount}`, `view_count`, `favourite_count` |
| Page `/items/{id}/edit` | flux `self.__next_f` : `itemEditModel`, `photos`, `uploadSessionId`, `CSRF_TOKEN` |
| `POST /api/v2/photos` (multipart) | envoi d'une photo |
| `POST /api/v2/item_upload/drafts` | création du brouillon (format exact dans `lib.js` → `buildDraft`) |
| `POST /api/v2/items/{id}/delete` | suppression (vue dans le JS du site, pas encore dans un HAR : double confirmation) |

En-têtes : `x-csrf-token` (meta `csrf-token` ou `CSRF_TOKEN` du flux Next), `x-anon-id` (cookie `anon_id`), `locale`.

**Leboncoin : aucune requête connue pour l'instant.**

## Tester (obligatoire avant de dire « c'est fait »)

```bash
npm test                 # tests unitaires + service worker simulé (≈ 3 s)
npm run test:e2e-panel   # panel dans Chromium, faux vinted.fr (≈ 20 s)
npm run test:e2e         # republication de bout en bout (≈ 5 min)
```

- Les e2e ont besoin de `playwright-core` et d'un Chromium : variables `PLAYWRIGHT_CORE` et `CHROME_PATH` (valeurs par défaut adaptées au PC du propriétaire). Le DNS des vrais sites est bloqué dans les e2e : **aucun test ne doit toucher le vrai Vinted ou Leboncoin**.
- Tout nouveau comportement a son test. Une correction de bug a un test qui échoue sans la correction.
- Pour une page simulée, s'inspirer de `tests/e2e-panel.mjs` (`context.route`). Un onglet créé par `chrome.tabs.create` n'est pas intercepté par Playwright : ouvrir d'abord l'onglet du site avec `context.newPage()`.

## Conventions de code

- JavaScript simple, aucune dépendance, aucun bundler. Les fichiers `*-lib.js` sont purs (pas de DOM, pas de `chrome.*`) et chargés à la fois par le navigateur et par Node (motif UMD en bas de fichier).
- Service worker : toute écriture de la file passe par `locked()`. Tout état qui doit survivre va dans `chrome.storage` (le worker s'endort).
- Préfixes de stockage : `vr_` (republication), `vp_` (panel). Un futur module Leboncoin : `lbc_`.
- MV3 : pas de script en ligne ni de `onclick=""` dans les pages de l'extension (CSP).
- Toujours échapper le texte venu du site avant de l'insérer en HTML (`esc()`).
- Monter la `version` du manifest et mettre à jour le README à chaque livraison.

## Feuille de route

1. **Leboncoin : lecture** — afficher ses annonces Leboncoin dans l'onglet « Leboncoin » du panel. Prérequis : un HAR de « Mes annonces » sur leboncoin.fr. Même architecture que `panelFetch` (onglet leboncoin.fr, monde MAIN, liste fermée de requêtes, hôte ajouté au manifest).
2. **Leboncoin : publication** — créer une annonce Leboncoin à partir d'une annonce Vinted. Prérequis : un HAR complet d'un dépôt d'annonce (photos comprises). Il faudra une table de correspondance catégories / états / livraison Vinted → Leboncoin, au moins pour les catégories habituelles (jeux vidéo, vêtements). La localisation et les règles de Leboncoin (nombre d'annonces gratuites, modération) sont à respecter.
3. **Publication croisée** — depuis le panel : sélectionner des annonces et les mettre sur les deux sites, avec les garde-fous de la règle 5 et les brouillons de la règle 6.
4. **Publication Vinted directe** — seulement après un HAR de la publication d'un brouillon.

En cas de doute sur une règle, **s'arrêter et demander** plutôt que deviner.
