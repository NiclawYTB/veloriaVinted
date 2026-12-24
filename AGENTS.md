# AGENTS.md — consignes pour les agents (Codex / ChatGPT / Claude…)

À lire **avant toute modification**. Le README explique ce que fait l'extension pour l'utilisateur ; ce fichier explique comment y travailler sans casser le compte Vinted de son propriétaire.

## Le projet en bref

Extension Opera/Chrome **Manifest V3**, sans aucune dépendance ni étape de build : du JavaScript simple, chargé tel quel (`opera://extensions` → « Charger l'extension non empaquetée »). Usage **personnel** : un revendeur qui gère ses annonces Vinted.

- **Republier** une annonce, seule ou par lots : chaque annonce devient un **brouillon complet** (photos, catégorie, marque, taille, état…). C'est l'utilisateur qui publie.
- **Panel « Mes annonces »** (v1.18.0), ouvert au clic sur l'icône, organisé en **9 onglets** :
  - 🏠 **Accueil** : tableau de bord personnalisable (chiffres du mois, objectifs, liste « À faire » cliquable, courbes vues / favoris, chiffres des annonces) ;
  - 📦 **Annonces** : toutes les annonces, marques, recherche, filtres, tri, mode Gestion (coûts, bouton Estimer, stock et journal des mouvements, étiquettes privées, liste de contrôle), sélection et **lot de republication** ;
  - 📊 **Analyse** : classements, évolution et signaux des annonces à partir de l’historique local ;
  - 💶 **Ventes** : historique des ventes réelles, versements et après-vente (retours, remboursements), bénéfice, objectifs, temps avant vente, export CSV ;
  - 👥 **Acheteurs** : fiches manuelles, ventes associées et journal privé des interactions ;
  - 🧾 **Dépenses** : registre des dépenses et résultat net ;
  - 🚚 **Approvisionnement** : fournisseurs, lots et rentabilité des sources d’achat ;
  - 🏷️ **Prix** : assistant de prix.
  - Menu **Outils** (exports, sauvegarde complète, rappel quotidien), mode sombre.
- **Leboncoin** : préparation et suivi faits sans aucune requête (v1.29.0). **Prochaine étape** : lecture des annonces, seulement avec un HAR. Voir « Feuille de route ».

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
| `panel-lib.js` | Fonctions pures du panel (`normalizeItem`, `hasNextPage`, `stats`, `filterSort`, `staleInfo`, `pushSnapshot`/`baseline`/`gains`, `lastRelist`, `brandStats`, `relistPayload`…). Exporte `VPLib`. |
| `inventory-*.js`, `stock-*.js` | Prix d'achat (PR #1, #2) et stock (PR #3). Ils décorent les cartes `.card[data-item-id]` du panel et ajoutent leurs tuiles dans `#stats` (onglet Accueil) ; leurs champs ne s'affichent qu'en mode Gestion (`body.manage`). |
| `stock-movements-lib.js`, `stock-movements-ui.js` | Journal des mouvements de stock (`vp_stock_moves`) dans Annonces → Gestion. |
| `listing-tags-lib.js` | Étiquettes privées des annonces (`vp_listing_tags`), affichées et filtrées par `panel.js`. |
| `analytics-lib.js`, `analytics-ui.js` | Onglet Analyse : classements, évolution et signaux d'après `vp_snaps` ; catégories privées (`vp_listing_categories`). |
| `estimate-lib.js`, `estimate-ui.js`, `cote/` | Bouton « Estimer » (mode Gestion). `cote/estim.js` + `cote/brands.js` = estimateur de l'appli Cote du propriétaire (zip d'origine retiré du dépôt, visible dans l'historique avant la v1.10.1), **à garder tel quel** ; `cote/stats.js` = fonctions dont il a besoin. Comparables = tes annonces (`vp_cache`) et tes ventes (`vp_sales`). Comparer aux annonces des autres vendeurs demanderait la recherche Vinted : **HAR obligatoire** avant d'y toucher. |
| `ai-lib.js`, `ai-ui.js` | Échange avec une IA : export `.md` (consignes + annonces en JSON) que l'utilisateur envoie **lui-même** ; import de la réponse (dernier bloc `json`, identifiants connus seulement, titre ≤ 100, description ≤ 2000, prix 1–100 000) dans `vp_ai_suggestions` ; encadré 💡 sur les cartes. À la republication, `edits` (titre, description, prix) passe par `startQueue` → `getJob` → `VR.applyEdits` avant `buildDraft`. **Aucun appel à une API d'IA** depuis l'extension. |
| `report.html`, `report-lib.js`, `report-ui.js` | Rapport mensuel (page à part, ouverte depuis l'Accueil) : imprimable et export CSV. Lecture seule. |
| `reminders-lib.js` | Réglages du rappel quotidien (`vp_reminder_settings`) ; alarme `vr-daily-reminder` et notification dans `background.js`. |
| `customer-crm-lib.js`, `customer-crm-ui.js`, `customer-crm.css` | CRM local (`vp_customer_crm`) : fiches acheteurs, associations de ventes sans modifier `vp_sales`, interactions manuelles et indicateurs. Aucun accès à la messagerie ni récupération de données personnelles. |
| `sales-lib.js`, `sales-ui.js`, `sales-lifecycle-ui.js` | Onglet Ventes (`vp_sales`, `vp_sales_goals`). **Deux axes indépendants, à ne pas mélanger** : le **versement** (`financialStatus` : `concluded`, `pending`, `received`) et l'**après-vente** (`lifecycle.status` : annulation, retour, remboursement, clôture ; `lifecycle.refundedAmount`, `lifecycle.history`, `lifecycle.restock`). Le chiffre d'affaires = versement reçu − remboursements effectués ; un remboursement exige un versement reçu ; une vente annulée est exclue. Ne pas recréer de statut de remboursement côté versement. Les filtres passent tous par `VPSales.filterSales` (liste, rapprochement, CSV). `sales-ui.js` redessine toute la rubrique à chaque écriture de `vp_sales` : filtres et saisie en cours sont repris (`filters`, `takeDraft`). |
| `sales-bundle-lib.js`, `sales-bundle-ui.js` | Vente en lot (onglet Ventes). Chaque article est une vente normale de `vp_sales` avec `bundle: { id, method, size }` : pas de nouvelle clé de stockage. `allocate` répartit en centimes (plus grands restes) : la somme des parts doit **toujours** égaler la transaction. `sales-ui.js` émet `vp:sales-render` à chaque rendu. |
| `shipping-lib.js`, `shipping-ui.js` | Bloc « À expédier » (onglet Ventes). Suivi saisi à la main dans `sale.shipping` (`null` = non suivie), pas de nouvelle clé de stockage ; un lot = un colis. Ne jamais y stocker d’adresse. |
| `pricing-lib.js`, `pricing-ui.js` | Assistant de prix (PR #7) : calculs purs, comparaison avec les ventes réelles, simulateur, suggestions et historique local. Aucun accès réseau ni écriture sur Vinted. |
| `nav-ui.js` | Onglets du panel (Accueil, Annonces, Analyse, Opérations, Ventes, Acheteurs, Dépenses, Approvisionnement, Prix) : `.pane[data-pane]`, `body[data-tab]`. Émet `vp:tab` ; les modules s'y abonnent pour se charger quand leur onglet s'affiche. `vp:go` (depuis l'Accueil) → `vp:filter` géré par `panel.js`. Une nouvelle rubrique = un nouvel onglet, pas un bloc empilé. |
| `operations-lib.js`, `operations-ui.js` | Centre de contrôle : alertes calculées à partir des données locales, tâches manuelles et historique des actions (`vp_ops_state`). Aucune requête réseau et aucune modification Vinted. |
| `lbc-lib.js`, `lbc-ui.js` | Onglet Leboncoin : kit (prix, texte, photos), suivi `lbc_ads` et alertes de double vente ; suit une annonce republiée par `vr_drafts`. `lbc-lib.js` se charge avant `panel.js`. |
| `lbc-deposit.js` | Volet sur la page de dépôt officielle. Interdits, vérifiés par un test : requête réseau, `.click()`, `.submit()`. Aucun sélecteur deviné : il remplit le champ où l’utilisateur a cliqué. |
| `sourcing-lib.js`, `sourcing-ui.js`, `sourcing.css` | « Avant d'acheter », en haut de l'onglet Prix (`#sourcing-app`) : bénéfice, ROI, prix d'achat maximum, verdict, cas ressemblants (`vp_sales`, `vp_cache`, lecture seule) et liste « Mes trouvailles » (`vp_sourcing`). Aucune requête. |
| `repricing-lib.js`, `repricing-ui.js`, `repricing.css` | « Prix à revoir » (onglet Prix) : relevé local des prix (`vp_price_log`), règles, planchers et mises de côté (`vp_repricing`), liste triée, ligne « À faire » `repricing`. Se charge après `panel-lib.js` et `lbc-lib.js`, avant `backup-lib.js` et `dashboard-ui.js`. Aucune requête ni écriture sur Vinted. |
| `replies-lib.js`, `replies-ui.js`, `replies.css` | Onglet Messages : modèles à copier, variables, aide à la négociation (`negotiate`) et journal des offres. Aucun envoi, aucune requête. `replies-lib.js` se charge après `lbc-lib.js` et avant `backup-lib.js`. |
| `money-lib.js`, `money-ui.js`, `money.css` | Bloc « Argent » en haut de l'onglet Analyse (`#money-app`) : comparaison des plateformes, argent bloqué, mouvements, évolution. Lecture seule, sauf la période (`vp_money`). |
| `health-lib.js`, `health-log.js`, `health-ui.js`, `health.css` | Fenêtre Diagnostic. `health-log.js` capture les erreurs du panel dans `vp_health` (20, expurgées) et se charge juste après `health-lib.js`, **avant tous les autres scripts** ; `health-lib.js` lit donc les autres libs à l'appel (`dep()`), jamais au chargement. Nouveau contrôle = une entrée dans `ISSUES` (`needs: true` s'il dépend de la liste des annonces) et son calcul dans `analyze()`. |
| `home-lib.js` | Personnalisation de l’Accueil : clés des lignes « À faire » et des tuiles, liste des éléments masqués (`vp_home`). Nouvelle ligne dans `todo()` = l’ajouter à `TODO` (un test le vérifie) ; nouvelle tuile dans `#stats` = attribut `data-tile` et entrée dans `LISTING_TILES`. |
| `dashboard-lib.js`, `dashboard-ui.js` | Onglet Accueil : chiffres du mois, ventes en attente de versement et liste « À faire » cliquable. Lecture seule. |
| `checklist-lib.js`, `checklist-ui.js` | Liste de contrôle de préparation sur les cartes (mode Gestion) ; cases manuelles dans `vp_checklist`. |
| `procurement-lib.js`, `procurement-ui.js`, `procurement.css` | Onglet Approvisionnement : fournisseurs, lots et rattachements d’articles (`vp_procurement`), statistiques calculées depuis `vp_purchase_costs`, `vp_stock_records` et `vp_sales`.
| `expenses-lib.js`, `expenses-ui.js` | Onglet Dépenses : registre des dépenses (`vp_expenses`), export CSV selon les filtres affichés. Les achats d'articles à revendre (catégorie `stock`) sont exclus du résultat net : leur coût est déjà dans le bénéfice de chaque vente. |
| `backup-lib.js`, `backup-ui.js` | Sauvegarde complète de toutes les clés `vp_` saisies par l'utilisateur (pas `vp_cache`, pas `vr_`), aperçu avant import, point de restauration `vp_restore_point`. Toute nouvelle clé de données locale doit être ajoutée à `SECTIONS` dans `backup-lib.js`. |
| `tests/` | `*.test.js` (Node, `node --test`) et `e2e*.mjs` (Playwright + Chromium, faux vinted.fr). `tests/e2e-panel.mjs` passe par les onglets (`[data-tab="…"]`) avant d'utiliser une rubrique. |
| `docs/` | Captures du README (régénérées par l'e2e du panel), `IDEES.md` (étude et idées), `PRODUCT_DISCOVERY.md` (recherche produit, priorités). |

## Travailler avec Git et les pull requests (obligatoire)

Plusieurs agents (ChatGPT/Codex, Claude…) travaillent sur ce dépôt. Les PR ouvertes à partir d'un code périmé coûtent cher à intégrer : en décembre 2026, quatre PR (#16 à #19) partaient d'une version d'avant la refonte et ont dû être réécrites. Pour l'éviter :

### Avant de coder

1. **Partir du `main` à jour**, jamais d'une vieille branche ni d'une copie ZIP :
   ```bash
   git fetch origin
   git switch -c feat/ma-fonction origin/main
   ```
2. **Lire la liste des PR ouvertes** (`gh pr list` ou la page Pull requests). Si une PR ouverte touche les mêmes fichiers ou la même idée : ne pas la dupliquer. Soit attendre sa fusion, soit partir de sa branche et l'indiquer (« Empilée sur #NN »).
3. **Vérifier dans le code** que la fonction n'existe pas déjà (chercher dans `*-lib.js`, le README et la section « État actuel » plus bas).

### Pendant

- **Une PR = une fonction cohérente.** Petite de préférence (quelques centaines de lignes). Pas de reformatage de fichiers entiers : cela crée des conflits avec tout le monde.
- **Nom de branche** : `feat/…` (fonction), `fix/…` (correction), `design/…` (style), `docs/…`, `test/…`. **Titre de PR** : `feat(zone): description en français`.
- **Où mettre une nouvelle fonction dans le panel** : dans l'onglet qui correspond (`.pane[data-pane="…"]` de `panel.html`). Une nouvelle grande rubrique = un nouvel onglet dans `nav-ui.js` (`TABS`), pas un bloc empilé sous un autre. Un module d'onglet se charge sur l'événement `vp:tab` (voir `sales-ui.js`, `expenses-ui.js`). Une ligne « À faire » de l'Accueil se déclare dans `dashboard-lib.js` → `todo()`.
- **Nouvelle clé de stockage** `vp_…` : l'ajouter à `SECTIONS` dans `backup-lib.js` (sauvegarde complète) et à la liste des clés plus bas.
- **CSS** : uniquement les variables du système de design (`--space-1` à `--space-6`, `--radius`, `--radius-lg`, `--text-xs` à `--text-2xl`, `--weight-*`, `--card`, `--surface-2`, `--text`, `--muted`, `--line`, `--tint`, `--accent-text`, `--teal`, `--green`/`--green-soft`, `--red`/`--red-soft`, `--orange`/`--orange-soft`, `--shadow`…). **Jamais** de couleur en dur (`#347b42`, `rgba(…)`) ni de règle `body.dark …` : les variables gèrent déjà le mode sombre. Ajouter les nouvelles règles à la fin de `panel.css`, dans une section commentée.

### Avant d'ouvrir la PR

- Après une fusion avec conflits dans `panel.css` : `npm test` vérifie maintenant que les accolades sont équilibrées (`tests/css.test.js`). En v1.8.0, une accolade perdue rendait tout le CSS suivant inactif sur grand écran.

1. **Remettre la branche à jour** : `git fetch origin && git merge origin/main` (ou `git rebase origin/main`), corriger les conflits.
2. **Lancer les tests** : `npm test` doit afficher `fail 0`. **Si tu ne peux pas exécuter Node, dis-le clairement dans la PR** et vérifie au moins la syntaxe à la main : la PR #17 contenait une expression régulière invalide (`/https://…/` sans échapper les `/`) qui empêchait tout le fichier de tests de se charger.
   - Piège fréquent : dans une regex JavaScript, échapper `/` (`\/`), `(`, `)`, `.`, `?`, `+`. Pour chercher un texte fixe, préférer `assert.ok(texte.includes('…'))`.
3. Si l'interface change : `npm run test:e2e-panel` (ajouter les vérifications de la nouvelle fonction dans `tests/e2e-panel.mjs`).
4. **Monter la version** dans `manifest.json` (mineure pour une fonction : 1.6.0 → 1.7.0 ; correctif : 1.6.0 → 1.6.1) **à partir de la version de `main`**, pas d'une ancienne. Mettre à jour le README (tableau « Le panel en détail ») et ce fichier si une règle ou un fichier change.
5. **Description de PR** : objectif, changements, tests lancés **avec leurs résultats réels** (ne jamais écrire « tests OK » sans les avoir lancés), limites connues.

### Interdit dans une PR

- Fusionner soi-même sans accord du propriétaire ; forcer un push (`--force`) sur `main`.
- Committer une capture HAR, une page enregistrée, un cookie, un jeton, une adresse ou toute donnée personnelle (dépôt **public**). Données de test inventées uniquement.
## Règles absolues (à ne jamais enfreindre)

1. **Ne jamais inventer un endpoint Vinted ou Leboncoin.** Chaque requête doit venir d'une **capture HAR** de l'utilisateur ou du code JS public du site, et être listée dans le README (« Requêtes … utilisées »). Pas de HAR = pas de fonctionnalité : demande la capture (F12 → Réseau → Conserver le journal → Fetch/XHR → refaire l'action → Exporter HAR).
2. **Aucun contournement d'anti-bot** (DataDome sur Vinted et Leboncoin, captcha, empreinte, rotation d'IP, faux User-Agent…). Sur **401 / 403 / 429 / captcha / page de blocage** : arrêt net, **pas de nouvel essai**, message clair à l'utilisateur. Nouvel essai permis seulement sur coupure réseau ou 5xx (`isTransientStatus`).
3. **Les requêtes partent de la session du navigateur**, depuis un onglet du site (monde MAIN, `chrome.scripting.executeScript`), avec les cookies et en-têtes du site. Jamais de mot de passe demandé, jamais de cookie ou de jeton envoyé ailleurs, aucun serveur externe.
4. **Aucun onglet au premier plan** : un onglet Vinted déjà ouvert, ou un onglet épinglé et **inactif** (`active: false`).
5. **Protection du compte** : délais aléatoires, limite par jour, plage horaire, un seul lot à la fois, pause après 2 échecs de suite. Une nouvelle action en masse doit avoir les mêmes garde-fous.
6. **Rien n'est publié automatiquement** tant que la requête de publication n'a pas été relevée dans un HAR. Une suppression n'est permise que si la nouvelle annonce est vue en ligne. Sans confirmation seulement si l'utilisateur l'a demandé pour le lot (`autoDelete`, `VR.autoDeleteCandidates`) : publication **vue** (jamais un doute), une à la fois, premier échec = arrêt et `deleteError` noté, jamais retenté. « Accepter » dans le panel (`acceptDraft` → onglet inactif → `runPublish` dans content.js) publie le brouillon puis supprime l'ancienne si la publication est confirmée (`{item:{id}, code:0}`) et si l'ancienne est simplement en ligne. Note : depuis décembre 2026, le site appelle l'API sur `core.vinted.fr` avec un en-tête `siid` ; l'extension reste sur `www.vinted.fr/api/v2` (qui fonctionne) et ne fabrique jamais `siid`. Trois chemins : la page de la nouvelle annonce, le profil (`autoSweep`) et le panel à chaque actualisation (`autoDeleteOld` → `panelAutoDelete` dans `background.js`, seule requête POST du panel, jamais sur une ancienne vendue ou réservée).
7. **Liste fermée de requêtes pour le panel** : `PANEL_PATHS` dans `background.js`. Pour ajouter une requête, l'ajouter à cette liste **et** au README, avec sa source. Le panel peut aussi lancer un lot (`startQueue` avec `origin`) : le service worker le force en mode onglet de travail, avec les mêmes délais et limites que le profil.
8. **Ne jamais committer** de capture HAR, de page enregistrée, de cookie, de jeton ni de données personnelles (le dépôt est **public**). Les tests utilisent des données inventées (`tests/fixture.js`).

## Requêtes connues (Vinted)

| Requête | Usage |
|---|---|
| `GET /api/v2/users/current` | `user.id`, `user.login` (panel) |
| `GET /api/v2/wardrobe/{uid}/items?page=N&per_page=20&order=relevance` | annonces de l'utilisateur : `can_edit`, `is_draft`, `is_closed`, `is_reserved`, `photos[]`, `price{amount}`, `view_count`, `favourite_count` |
| Page `/items/{id}/edit` | flux `self.__next_f` : `itemEditModel`, `photos`, `uploadSessionId`, `CSRF_TOKEN` |
| `POST /api/v2/photos` (multipart) | envoi d'une photo |
| `POST /api/v2/item_upload/drafts` | création du brouillon (format exact dans `lib.js` → `buildDraft`) |
| `POST /api/v2/item_upload/drafts/{id}/completion` | publication d'un brouillon (HAR du 18/12 ; `lib.js` → `buildCompletion`), **seulement sur clic « Accepter » dans le panel** |
| `POST /api/v2/items/{id}/delete` | suppression de l'ancienne (HAR du 18/12, corps vide, réponse `{code:0}`) |

En-têtes : `x-csrf-token` (meta `csrf-token` ou `CSRF_TOKEN` du flux Next), `x-anon-id` (cookie `anon_id`), `locale`.

**Leboncoin : aucune requête connue pour l'instant.** Le module v1.29.0 n’en fait aucune : il ouvre la page de dépôt et le service worker (`lbcRead`) lit la page « Modifier » de Vinted déjà listée ci-dessus.

## Tester (obligatoire avant de dire « c'est fait »)

```bash
npm test                 # tests unitaires + service worker simulé (≈ 3 s)
npm run test:e2e-panel   # panel dans Chromium, faux vinted.fr (≈ 20 s)
npm run test:e2e-autodelete   # suppression auto de l'ancienne depuis le panel (≈ 15 s)
npm run test:e2e-lbc     # préparation, volet sur un faux Leboncoin, suivi et double vente (≈ 15 s)
npm run test:e2e-accept       # « Accepter » un brouillon depuis le panel : publication puis suppression (≈ 20 s)
npm run test:e2e-studio       # couverture studio IA : Replicate simulé, aperçu, lot (≈ 15 s)
npm run test:e2e         # republication de bout en bout (≈ 5 min)
```

- Les e2e ont besoin de `playwright-core` et d'un Chromium : variables `PLAYWRIGHT_CORE` et `CHROME_PATH` (valeurs par défaut adaptées au PC du propriétaire). Le DNS des vrais sites est bloqué dans les e2e : **aucun test ne doit toucher le vrai Vinted ou Leboncoin**.
- Tout nouveau comportement a son test. Une correction de bug a un test qui échoue sans la correction.
- Pour une page simulée, s'inspirer de `tests/e2e-panel.mjs` (`context.route`). Un onglet créé par `chrome.tabs.create` n'est pas intercepté tout de suite par Playwright : ouvrir d'abord l'onglet du site avec `context.newPage()`, ou retarder `chrome.tabs.update` de 700 ms dans le service worker (voir `e2e-lbc.mjs`, `e2e-accept.mjs`).
- **Lancer toutes les commandes `test` et `test:e2e-*` de `package.json`, pas seulement `npm test`**, et après avoir fusionné `main` dans ta branche : la plupart des bugs trouvés en revue n'apparaissaient qu'en e2e ou après fusion. N'écrire dans la PR que les résultats réellement obtenus (nombre de vérifications).

### Couverture studio IA (Replicate)

Seul appel hors Vinted : `api.replicate.com` (API publique documentée), **seulement** quand l’utilisateur coche « Couverture studio IA » et avec **sa** clé. Une seule photo (la couverture) est envoyée ; il valide chaque résultat avant qu’il parte dans un brouillon ; les vraies photos sont toujours gardées. Ne jamais l’activer par défaut ni l’étendre à d’autres photos sans son accord. Tests : Replicate toujours simulé (`npm run test:e2e-studio`), aucune vraie clé.

### Pièges déjà rencontrés en revue (19/12/2026)

- **Redessiner la grille à chaque lettre** : 5 s de blocage pour 7 lettres avec 800 annonces. Attendre la pause de saisie (150 ms) et garder `content-visibility` sur les cartes.
- **Variable lue avant sa déclaration** (`const`/`let`, « Cannot access 'x' before initialization ») : l'onglet Opérations plantait dès qu'il y avait des annonces. Déclarer en haut du module tout état lu par une fonction de rendu.
- **Ordre des `<script>` dans `panel.html`** : une lib qui lit `root.VPSales` (ou autre) à son chargement doit venir **après** cette lib, sinon elle garde `undefined`. Vérifier l'ordre à chaque nouveau module.
- **Formulaire bloqué sans message** : un `<select required>` sans valeur empêche l'envoi en silence. Présélectionner une valeur sensée, ou afficher l'erreur.
- **`vp_ui` réécrit en entier** par l'onglet Annonces (`saveUi` fusionne désormais) : pour un nouveau réglage, préférer une clé à part (ex. `vp_modules`) et l'ajouter à la sauvegarde complète (`backup-lib.js`).
- **Captures d'écran des tests** prises pendant une transition CSS : attendre ~400 ms et éloigner la souris avant `screenshot`.
- **Version du manifest** : partir de celle de `main` au moment de la fusion (deux PR parallèles ne doivent pas annoncer le même numéro).
- **Nouvel onglet** : l'ajouter à `TABS` (`nav-ui.js`), et s'il ne concerne pas un vendeur particulier, le rattacher à une case « Mon activité » (`MODULES` dans `dashboard-lib.js`) pour qu'il soit masqué par défaut.

### Pack revendeur (v1.30.0) : clés et pièges

- Clé `vp_sourcing` = `{ settings: { minProfit, minRoi }, finds: [...] }`, dans la sauvegarde complète. Montants enregistrés en euros, calculs en centimes entiers.
- Quantité N : prix demandé, port, remise en état et prix payé valent pour LE TOUT ; revente, frais de revente et bénéfice minimum valent PAR ARTICLE.
- ROI = bénéfice / (achat + port + remise en état), affiché arrondi vers le bas pour ne jamais montrer un objectif atteint à tort. Ne pas réutiliser `VPPricing.calculate` : marge sur le prix de vente et arrondi au demi-euro supérieur.
- Rapprochement (`describe` / `match`) : numéros, versions (Ti, Pro, Lite…), console, type d'objet, lot et panne sont décisifs. Ajouter un mot = ajouter un cas dans `tests/sourcing-lib.test.js`.
- Le formulaire est créé une seule fois ; seuls les résultats et la liste sont redessinés. Ne pas mettre la saisie dans un `innerHTML` rafraîchi.
- `sourcing-lib.js` se charge après `sales-lib.js` et avant `backup-lib.js`.
- `vp_price_log` : `{ id: [[date, prix], …] }`, un point seulement quand le prix change, 20 au plus (le premier et les plus récents). Un dernier point `[date, null]` = absente des lectures complètes depuis cette date ; effacée après 90 jours. Date = `vp_cache.at`, donc rejouer une lecture n'écrit rien.
- `vp_repricing` : `{ settings, items: { id: { floor, keep, later: { until, price } } } }`. `keep` et `later` ne valent que pour le prix noté : prix changé = annonce de nouveau suivie.
- Republication : `record()` déplace historique et réglages sous le nouveau numéro (`VPLbc.currentItem` + `vr_drafts`), jamais vers un brouillon.
- `overview()` rejoue `record()` en mémoire : l'Accueil et la liste sont justes même avant l'écriture de l'historique.
- Piège : remplacer par `innerHTML` un champ actif modifié lui fait émettre `change` (saisie à moitié tapée enregistrée). Ignorer les événements pendant le dessin, enregistrer sur `focusout`.
- Piège : un redessin entre l'appui et le relâchement de la souris fait perdre le clic. `render()` attend `pointerup`.
- Tests : `npm run test:e2e-repricing` (27 vérifications, ≈ 15 s).
- Clés : `vp_replies` (seulement les champs modifiés des modèles d’origine, les modèles personnels, les suppressions, les favoris et `settings`), `vp_offers` (journal). Les deux sont dans `SECTIONS`.
- Les textes d’origine vivent dans `BUILTIN` (`replies-lib.js`). Ne jamais changer l’`id` d’un modèle : la modification de l’utilisateur y est rattachée.
- Une variable vide ou inconnue bloque la copie (`fill().ok`). Une valeur insérée n’est jamais relue comme une variable.
- Le squelette de l’onglet est dessiné une seule fois. Un rafraîchissement ne redessine que les listes (`setHtml`), jamais un champ en cours de saisie.
- `vp_offers` : pseudo facultatif seulement. Téléphones et e-mails sont refusés à la saisie et retirés à l’import. Ne pas ajouter de champ nom, adresse ou téléphone.
- `nav-ui.js` : l’onglet choisi est ramené dans la partie visible de la barre. `replies.css` réduit l’espace des onglets sous 1500 px : à remesurer si un 12e onglet arrive.
- Clé `vp_money` : `{ preset: 'month'|'3m'|'12m'|'all'|'custom', from, to }`, dans `SECTIONS`.
- `sale.platform` : `vinted`, `leboncoin`, `autre` ou `''` (« Non précisée »). Ne jamais le deviner ; `VPSales.platformProposals` propose, `setPlatform` écrit après un clic. Filtre `platform` de `filterSales` (`NO_PLATFORM` = « sans »). Une nouvelle colonne CSV se met APRÈS « Plateforme ».
- Ordre des scripts : `money-lib.js` après sales, expenses, inventory et stock, avant `backup-lib.js`.
- Piège, deux « encaissé » différents : la comparaison des plateformes part des ventes de la période, remboursements déduits ; les mouvements comptent le brut reçu et chaque remboursement à sa propre date.
- Piège, double compte : un prix d'achat (annonce ou vente) n'est jamais un mouvement, seul `vp_expenses` l'est. La republication recopie `vp_purchase_costs` sur le nouveau numéro : compter par objet (`sameObject`, chaînes de `vr_drafts`), jamais par clé de coût.
- Piège, dates : le bloc Argent date une vente encaissée de son versement (comme `filterSales`) ; Accueil, objectifs et rapport mensuel la datent de la vente. Les totaux d'un mois peuvent donc différer.
- `vp_health` : `{ backupAt, ignored: { problème: date }, errors: [] }`. Hors sauvegarde complète, volontairement. Écrire seulement par `VPHealthStore.update`.
- Nouvelle clé de stockage : l'ajouter à `FAMILIES` (`health-lib.js`), sinon la fenêtre reprend le libellé de `SECTIONS`, ou « Autres données » si elle n'y est pas.
- `backup-ui.js` émet `vp:backup-done` quand « Tout sauvegarder » a réussi.
- Rapport : uniquement des libellés fixes et des nombres. Ne jamais y ajouter un texte venu du stockage (`pauseReason`, `what`, nom de clé…). Un test le vérifie sur un stockage de fausses données.
- **Préfixe d’identifiants** : chaque module a le sien (`rp-` Prix à revoir, `rpl-` Messages…). Deux modules écrits en parallèle avaient pris le même ; `tests/panel-ids.test.js` le vérifie.
- `VPSales.withUnreadable` : toute écriture de `vp_sales` doit passer par là, sinon les ventes illisibles sont effacées.

## Conventions de code

- JavaScript simple, aucune dépendance, aucun bundler. Les fichiers `*-lib.js` sont purs (pas de DOM, pas de `chrome.*`) et chargés à la fois par le navigateur et par Node (motif UMD en bas de fichier).
- Service worker : toute écriture de la file passe par `locked()`. Tout état qui doit survivre va dans `chrome.storage` (le worker s'endort).
- Préfixes de stockage : `vr_` (republication), `vp_` (panel). `lbc_` (Leboncoin : `lbc_ads`, `lbc_settings`, et `lbc_kit` en session). Clés du panel : `vp_cache` (dernière lecture), `vp_ui` (réglages d'affichage), `vp_seen` (premier jour où une annonce est vue), `vp_snaps` (une photo vues/favoris par jour, 45 j), `vp_purchase_costs`, `vp_stock_records`, `vp_stock_moves`, `vp_sales`, `vp_customer_crm`, `vp_pricing_settings`, `vp_pricing_history`, `vp_sales_goals`, `vp_expenses`, `vp_checklist`, `vp_listing_categories`, `vp_reminder_settings`, `vp_listing_tags`, `vp_ai_suggestions`, `vp_procurement`, `vp_ops_state`, `vp_replicate_key` (clé Replicate de l’utilisateur : JAMAIS dans la sauvegarde, un log, un test ou le dépôt), `vr_studio_{id}` (couverture studio IA acceptée, effacée une fois le brouillon créé), `vr_refusals` / `vr_refusals_seen` (refus 403 des dernières actions, bandeau du panel ; `VR.noteRefusal`, `VR.refusalSummary`, message commun `VR.REFUSED_403`), `vp_modules` (cases « Mon activité » de l’Accueil : modules affichés, voir `VPDashboard.modules` ; jamais dans `vp_ui`, que l’onglet Annonces réécrit), `vp_home` (lignes et tuiles masquées de l’Accueil), `vp_restore_point`. Toute nouvelle clé s'ajoute ici **et** dans `SECTIONS` de `backup-lib.js`.
- CSS du panel : couleurs uniquement par variables (`--card`, `--text`, `--line`, `--tint`…) pour que le mode sombre (`body.dark`) marche ; `[hidden]` est forcé en `display:none`.
- MV3 : pas de script en ligne ni de `onclick=""` dans les pages de l'extension (CSP).
- Toujours échapper le texte venu du site avant de l'insérer en HTML (`esc()`).
- Monter la `version` du manifest et mettre à jour le README à chaque livraison.

### Centre de contrôle des opérations (v1.14.0)

- Onglet dédié distinct de l’Accueil et d’Analyse : uniquement les interventions, pas de duplication des tableaux de bord.
- Alertes calculées depuis `vp_cache`, `vp_seen`, `vp_snaps`, `vp_stock_records`, `vp_listing_tags`, `vp_sales` et `vp_pricing_history`.
- Tâches manuelles, clôture explicite et historique dans `vp_ops_state`, inclus dans la sauvegarde complète.
- Les alertes de performance exigent deux relevés réels ; les alertes de prix exigent une recommandation enregistrée par l’utilisateur. Aucune donnée absente n’est extrapolée.
- La clôture est une action locale uniquement. Aucun bouton d’action Vinted ni mutation distante n’est ajouté.

## Feuille de route

1. **Leboncoin : lecture** — (la préparation et le suivi manuels sont faits, v1.29.0) afficher ses annonces Leboncoin dans l'onglet « Leboncoin » du panel. Prérequis : un HAR de « Mes annonces » sur leboncoin.fr. Même architecture que `panelFetch` (onglet leboncoin.fr, monde MAIN, liste fermée de requêtes, hôte ajouté au manifest).
2. **Leboncoin : publication** — créer une annonce Leboncoin à partir d'une annonce Vinted. Prérequis : un HAR complet d'un dépôt d'annonce (photos comprises). Il faudra une table de correspondance catégories / états / livraison Vinted → Leboncoin, au moins pour les catégories habituelles (jeux vidéo, vêtements). La localisation et les règles de Leboncoin (nombre d'annonces gratuites, modération) sont à respecter.
3. **Publication croisée** — depuis le panel : sélectionner des annonces et les mettre sur les deux sites, avec les garde-fous de la règle 5 et les brouillons de la règle 6.
4. **Publication Vinted directe** — seulement après un HAR de la publication d'un brouillon.

En cas de doute sur une règle, **s'arrêter et demander** plutôt que deviner.


## Backlog produit à conserver — Veloria Vinted

Cette section est la **mémoire produit du projet**. Les agents doivent conserver ces idées même lorsqu'elles ne sont pas traitées dans la PR en cours. Ne pas les supprimer ni les remplacer par une roadmap plus courte sans accord explicite du propriétaire. Avant chaque nouvelle PR, vérifier si une idée ci-dessous existe déjà partiellement dans le code ou dans une PR ouverte afin d'éviter les doublons.

### État actuel du dépôt (v1.13.0, 19/12/2026) — déjà fait, ne pas refaire

| Brique | Où | Statut |
|---|---|---|
| Coûts d'achat, export CSV, sauvegarde JSON des coûts | `inventory-*` | fait |
| Stock : SKU, quantité, emplacement, export CSV | `stock-*` | fait |
| Journal des mouvements de stock, solde avant/après, sauvegarde | `stock-movements-*`, `backup-lib.js` | fait (v1.7.0) |
| Panel : endormies, vues gagnées, marques, lot depuis le panel, mode sombre, mode Gestion, menu Outils | `panel*`, `panel-lib.js` | fait (idée 13 faite) |
| Analyse des performances des annonces (onglet Analyse) | `analytics-*` | fait (v1.8.0, idée 51 en partie) |
| Courbes vues / favoris et Accueil personnalisable | `dashboard-*` | fait (v1.8.0, idées 23 et 36 en partie) |
| Étiquettes privées et catégories privées | `listing-tags-lib.js`, `analytics-*` | fait (idée 21) |
| Rappel quotidien des annonces endormies | `reminders-lib.js`, `background.js` | fait (idée 11 en partie) |
| Refonte visuelle, système de design en variables | `panel.css` | fait (v1.1.0) |
| Onglets + tableau de bord d'Accueil (« Ce mois-ci », « À faire ») | `nav-ui.js`, `dashboard-*` | fait (v1.5.0) |
| Ventes réelles, bénéfice, marge, ROI, recherche, filtres par date et statut, export CSV | `sales-*` | fait (idées 1 et 2) |
| Versements et rapprochement ; après-vente : annulations, retours, remboursements, remise en stock | `sales-*` | fait (idées 18 et 34) |
| Vente en lot : répartition égale ou proportionnelle, total de contrôle, versement global | `sales-bundle-*` | fait (v1.25.0, idée 33) |
| Préparation des expéditions : cases, date limite, numéro de suivi manuel, rappel dans « À faire » | `shipping-*` | fait (v1.26.0, idée 40) |
| Temps avant vente | `sales-*` | fait (idée 3) |
| Objectifs mensuels, comparaison au mois précédent, historique 12 mois | `sales-*` | fait (idée 5) |
| Assistant de prix, négociation, historique d'estimations et scénarios comparatifs | `pricing-*` | fait (idées 6 et 50) |
| Sauvegarde complète avec aperçu et annulation | `backup-*` | fait (idée 42, socle) |
| CRM acheteurs : fiches manuelles, ventes liées, interactions et export CSV | `customer-crm-*` | fait (v1.14.0) |
| Registre des dépenses, résultat net, export CSV filtré | `expenses-*` | fait (idée 35, sans pièce jointe) |
| Liste de contrôle de préparation d'annonce | `checklist-*` | fait (idée 37) |
| Approvisionnement : fournisseurs, lots, associations, ROI et export CSV | `procurement-*` | fait (v1.13.0) |
| Rapport mensuel imprimable et CSV | `report-*` | fait (v1.10.0, idée 28) |
| Republication depuis le panel avec suppression automatique de l'ancienne une fois la nouvelle vue en ligne | `panel.js`, `content.js` (`autoSweep`), `lib.js` | fait (v1.11.0) ; la publication du brouillon reste manuelle (pas de HAR de publication) |
| Export pour une IA (Claude, ChatGPT) et import de ses suggestions, appliquées au nouveau brouillon à la republication | `ai-lib.js`, `ai-ui.js`, `lib.js` (`applyEdits`) | fait (v1.12.0) ; l'utilisateur transmet le fichier lui-même, la publication reste manuelle |
| Estimation du prix d'une annonce (estimateur Cote) d'après ses propres annonces et ventes | `estimate-*`, `cote/` | fait (v1.9.0) ; reste : comparables du marché Vinted (HAR de la recherche requis) |

Toutes les PR jusqu'à #31 sont fusionnées (v1.8.0). Avant de commencer, regarder `gh pr list` : une PR plus récente peut être en cours.

### Prochaines briques conseillées (dans cet ordre)

Chacune est **locale** (aucune nouvelle requête Vinted), testable avec `node --test` et a sa place dans un onglet existant :

1. ~~Journal des mouvements de stock~~ — fait (v1.8.0). Reste possible : créer automatiquement un mouvement « retour » lors d'une remise en stock depuis l'après-vente.
2. ~~Rapprochement ventes / versements~~ — fait (v1.8.0) : statuts financiers, montants de vente et reçus distincts, frais constatés, date et référence de paiement, notes privées, détection des écarts et ligne « N ventes en attente de versement » dans l'Accueil.
3. ~~Retours et annulations~~ — fait (v1.8.0), unifié avec les versements (voir `sales-lib.js` ci-dessus).
4. ~~Étiquettes privées~~ — fait (v1.8.0). Reste possible : plusieurs étiquettes par annonce, notes libres.
5. ~~Vente en lot~~ (idée 33) — fait (v1.25.0). Reste possible : remboursement global d’un lot, choix de la quantité par article.
6. ~~Rapport mensuel exportable~~ — fait (v1.10.0). Reste possible : rapport sur une période libre ou à l'année.
7. ~~Préparation des expéditions~~ (idée 40) — fait (v1.26.0) ; aucune adresse récupérée.
8. ~~Personnaliser l'Accueil~~ — fait : blocs (v1.8.0), lignes « À faire » et tuiles (v1.28.0). Reste possible : changer l’ordre des blocs.
9. ~~Filtres avancés des ventes~~ — fait (v1.27.0) : versement, après-vente et catégorie, appliqués aussi au rapprochement et au CSV.
10. ~~Diagnostic~~ (idée 30) — fait (v1.30.0), avec qualité des données (idée 22). Faits aussi en v1.30.0 : avant d’acheter (idée 14), trésorerie et plateformes (idée 16), historique et révision des prix (idées 19 et 39), modèles de réponses et journal d’offres (idée 41).
11. **Défauts connus de l’onglet Ventes, à corriger** : clic perdu juste après la saisie d’un numéro de suivi ; `persist` réécrit la liste en mémoire (une écriture d’un autre bloc peut être écrasée) ; un « Rapprocher » ouvert se referme quand on coche « Emballé » ; vente en lot et « Mois suivi » gardent la date d’ouverture du panel ; pas de « Corriger / Supprimer » pour une vente illisible ; SKU réutilisé signalé à tort. Piste : une seule file d’écriture pour `vp_sales` et la garde `pressing` de `lbc-ui.js`.
12. **Suite possible** : créer stock, prix d’achat et dépense depuis une trouvaille « Acheté » ; import CSV (idée 25) ; étiquettes de rangement (idée 38) ; actions groupées locales (idée 20).

À ne pas lancer sans le propriétaire : tout ce qui touche Leboncoin ou une nouvelle requête Vinted (HAR obligatoire), la publication automatique, l'IA ou l'OCR via un service externe (idées 45 à 48), et toute extension de la republication en masse (voir « P0 — conformité »).

### Idées à développer en PR distinctes

1. **Rentabilité réelle / calculateur de bénéfices — réalisée dans `feat/real-profit-calculator`**
   - Enregistrer manuellement une vente réellement conclue : prix encaissé, coût d'achat, réductions et frais applicables.
   - Calculer bénéfice net estimé, marge et retour sur coût d'achat, avec une distinction claire entre données saisies et données calculées.
   - Ne jamais présenter le prix affiché d'une annonce comme une vente réalisée.
2. **Historique des ventes — réalisé (recherche, filtres par date, statut et catégorie, export CSV)**
   - Historique consultable, recherche et filtres par période, statut ou catégorie.
   - Relier une vente à son annonce, son SKU et son coût d'achat lorsque ces informations existent.
3. **Analyse du temps avant vente — réalisée dans la PR #9**
   - Suivre la date de mise en ligne et la date de vente lorsqu'elles sont connues.
   - Calculer le délai de vente et proposer des statistiques par catégorie / période, sans inventer les dates manquantes.
4. **Gestion des lots**
   - Permettre de regrouper plusieurs articles dans un lot, suivre leur coût total et répartir le prix de vente selon une méthode explicite.
   - Éviter de compter deux fois les articles ou leurs coûts.
5. **Objectifs mensuels — réalisés (PR #10, comparaison et historique PR #18)**
   - Définir des objectifs configurables (ventes, chiffre d'affaires réellement encaissé, bénéfice).
   - Afficher la progression à partir des ventes enregistrées, sans confondre chiffre d'affaires, valeur du stock et bénéfice.
6. **Analyse des prix / assistant de prix — PR #7 (`feat/smart-pricing-assistant`)**
   - Calculer le prix minimum et conseillé à partir du coût, des frais, de la marge, de la réduction et du prix plancher ; comparer avec les ventes réellement encaissées de l'utilisateur.
   - Afficher une fourchette de scénarios expliquée ; ne pas prétendre connaître les prix du marché sans références vérifiées.
7. **Générateur de descriptions**
   - Préparer des descriptions personnalisables à partir des caractéristiques saisies par l'utilisateur.
   - Ne jamais inventer l'état, la marque, la taille, les caractéristiques ou les défauts d'un article.
8. **Amélioration des photos**
   - Outils d'aide à la préparation des photos d'annonces (recadrage, redimensionnement, ordre, aperçu).
   - Préserver l'apparence réelle de l'article ; ne pas masquer les défauts ni créer une représentation trompeuse.
9. **Multi-plateformes**
   - Préparer progressivement la prise en charge de Leboncoin et d'autres plateformes pertinentes : lecture des annonces d'abord, puis fonctions supplémentaires uniquement avec des sources techniques vérifiées.
   - Garder une architecture séparée par plateforme et ne jamais inventer d'API ou d'endpoint.
10. **Exports et intégrations**
    - Exports comptables / CRM dans des formats documentés (CSV d'abord, autres formats si utile).
    - Permettre une sauvegarde et une restauration cohérentes des données locales, avec validation, versionnement et confirmation avant écrasement.
11. **Notifications et rappels**
    - Notifications configurables pour les événements utiles : objectifs, stock faible, tâches à traiter ou rappels définis par l'utilisateur.
    - Éviter les notifications répétitives ou intrusives.
12. **Historique et journal d'activité**
    - Journaliser les actions importantes de l'extension et les modifications locales utiles, avec une possibilité de consultation.
    - Ne pas y enregistrer de cookies, jetons, secrets ou données personnelles inutiles.
13. **Mode sombre — réalisé**
    - Ajouter un thème sombre cohérent, mémorisé localement et accessible depuis les réglages.

### Principes de découpage des prochaines PR

- Une PR = une fonctionnalité cohérente, testable et documentée. Ne pas mélanger comptabilité, génération de descriptions, photos et multi-plateformes dans une seule PR.
- Ordre conseillé après la chaîne actuelle : **rentabilité réelle + modèle de vente**, puis **historique des ventes**, puis **objectifs et statistiques**, puis **lots**, ensuite **assistant de prix / descriptions / photos**, puis **exports avancés / notifications / thème sombre**. La partie multi-plateformes avance séparément selon les prérequis techniques.
- Chaque PR doit inspecter les PR ouvertes et les fichiers existants avant de coder, réutiliser les modules purs existants (fichiers *-lib.js), ajouter des tests Node (node --test) et mettre à jour le README ainsi que la version du manifest si l'extension est livrée.
- Les données de ventes, coûts, stock, objectifs et préférences restent locales par défaut. Ne pas ajouter de serveur, de permissions ou de collecte distante sans besoin démontré et accord explicite.
- Pour les messages aux favoris ou offres : prévoir des modèles configurables et une préparation / copie manuelle par l'utilisateur. Pas d'envoi automatique massif, de spam ni de contournement des règles de Vinted.
- Respecter les règles de plateforme et les garde-fous existants : aucune publication ou suppression automatique non validée, aucun contournement anti-bot, arrêt net sur refus de la plateforme.
- Pour toute fonction dépendant d'une donnée externe (prix du marché, ventes, frais, état d'une annonce), afficher la source et le niveau de fiabilité ; si la donnée n'est pas accessible ou confirmée, demander une saisie manuelle ou afficher « indisponible ».

### Consigne aux agents

Quand le propriétaire demande « continue », « ajoute la prochaine fonctionnalité » ou une nouvelle PR, reprendre cette feuille de route, vérifier l'état réel du dépôt et des PR, puis proposer / réaliser **la prochaine brique non déjà implémentée**. Conserver toutes les idées non traitées dans ce fichier et ne jamais les considérer comme abandonnées simplement parce qu'elles ne font pas partie de la PR actuelle.


### Idées complémentaires à explorer (à valider par recherche et faisabilité)

14. **Calculateur d'achat / sourcing**
    - Saisir un article repéré, son prix d'achat envisagé, les frais et le prix de revente cible.
    - Estimer le bénéfice potentiel et un prix d'achat maximum selon une marge cible définie par l'utilisateur.
    - Séparer clairement estimation et résultat réel ; ne jamais présenter une estimation comme une vente garantie.
15. **Suivi des achats fournisseurs / brocantes**
    - Enregistrer date, lieu ou source d'achat, montant, notes et articles acquis.
    - Relier un achat à un ou plusieurs articles du stock, avec répartition explicite du coût lorsqu'un lot est acheté.
16. **Trésorerie et flux d'argent**
    - Distinguer dépenses d'achat, recettes encaissées, frais, remboursements et argent encore immobilisé dans le stock.
    - Afficher une période et une méthode de calcul explicites ; ne pas assimiler chiffre d'affaires, trésorerie et bénéfice.
17. **Préparation des colis**
    - Checklist de préparation, notes d'emballage, suivi manuel du statut et consommables utilisés.
    - Ne pas récupérer ni stocker de données d'adresse ou d'étiquette au-delà du strict nécessaire.
18. **Retours, annulations et litiges**
    - Suivre les ventes annulées, remboursements, retours et articles remis en stock.
    - Recalculer les indicateurs sans compter une vente annulée comme recette définitive.
19. **Historique des prix**
    - Garder les changements de prix décidés par l'utilisateur, la date et le motif éventuel.
    - Visualiser l'évolution du prix demandé, sans la confondre avec l'évolution des prix de vente réellement observés.
20. **Actions groupées sur le panel**
    - Sélectionner plusieurs annonces pour appliquer des modifications locales (catégorisation interne, notes, SKU, emplacement ou export).
    - Toute action ayant un effet sur Vinted doit être distincte, confirmée et protégée par les garde-fous existants.
21. **Notes et étiquettes personnalisées**
    - Ajouter des notes privées et tags internes (à nettoyer, à photographier, prêt à publier, à vérifier).
    - Ces informations restent locales et ne sont jamais injectées dans les descriptions publiques sans validation.
22. **Détection de doublons et qualité des données**
    - Repérer les fiches locales potentiellement en double ou les champs incomplets (SKU identique, coût absent, quantité incohérente).
    - Proposer une vérification ; ne jamais fusionner ou supprimer automatiquement.
23. **Tableau de bord personnalisable — tableau de bord d'accueil réalisé en v1.5.0 (pas encore personnalisable)**
    - Permettre de choisir les indicateurs affichés : stock, ventes, bénéfices saisis, objectifs, articles à traiter.
    - Conserver des valeurs par défaut lisibles et éviter les graphiques trompeurs quand les données sont insuffisantes.
24. **Recherche et filtres avancés**
    - Combiner recherche texte et filtres (stock disponible, SKU, coût renseigné, statut, date, catégorie).
    - Garder des performances correctes sur un grand nombre d'annonces.
25. **Import de données depuis d'autres outils**
    - Import CSV avec aperçu, correspondance des colonnes, validation et rapport d'erreurs avant toute écriture.
    - Prévoir détection des doublons, sauvegarde préalable et annulation ou restauration en cas d'erreur.
26. **Centre de réglages et personnalisation**
    - Paramètres de devise, seuil de stock faible, objectifs, thème, formats d'export et préférences d'affichage.
    - Valider les valeurs et documenter les paramètres qui changent les calculs.
27. **Aide intégrée et première configuration**
    - Petit parcours de démarrage expliquant coûts d'achat, SKU, stock, ventes et sauvegardes.
    - Fournir des données de démonstration facultatives clairement identifiées et supprimables.
28. **Rapports périodiques**
    - Générer un récapitulatif local par semaine ou par mois : ventes saisies, bénéfice calculé, stock, dépenses et objectifs.
    - L'utilisateur choisit la période et exporte le rapport ; pas d'envoi automatique d'e-mail sans consentement explicite.
29. **Accessibilité et ergonomie**
    - Navigation clavier, libellés accessibles, contrastes suffisants, retours d'erreur compréhensibles et interface adaptée au mobile / petit panneau.
30. **Diagnostic et maintenance**
    - Écran de diagnostic non sensible : version, état des modules, stockage utilisé et erreurs récentes expurgées.
    - Bouton d'export de diagnostic avec aperçu ; ne jamais inclure cookies, jetons, identifiants de session ou données privées.

Avant d'ajouter une de ces idées, l'agent doit vérifier qu'elle répond à un vrai besoin, qu'elle n'existe pas déjà, qu'elle respecte les règles de la plateforme et qu'elle peut être testée sans appeler les vrais services.


## Compléments validés après Product Discovery (16/12/2026)

Le rapport détaillé, les sources et les critères de priorité sont dans `docs/PRODUCT_DISCOVERY.md`. Les ajouts ci-dessous complètent le backlog existant : ils ne le remplacent pas.

### Nouvelles pistes produit à conserver

31. **Fiche article centrale et liens multi-plateformes**
    - Créer une fiche produit interne stable, indépendante d'une annonce, puis relier les annonces de chaque plateforme à cette fiche.
    - Conserver les identifiants externes, URL, prix, statut et date de dernière vérification par plateforme.
    - Objectif : éviter les doublons et préparer une synchronisation fiable. Les correspondances restent manuelles tant qu'aucune intégration autorisée et vérifiée n'existe.
32. **Journal des mouvements de stock**
    - Enregistrer les événements datés : achat, entrée en stock, mise en ligne, réservation, vente, retour, perte, correction.
    - Reconstituer la quantité à partir des mouvements et conserver l'historique des corrections.
    - Complète le champ quantité de la PR #3 : une quantité seule ne permet pas de comprendre les changements.
33. **Répartition du prix et des coûts des ventes en lot — réalisée en v1.25.0**
    - Pour une vente groupée, répartir le montant encaissé, les remises et les frais entre les articles selon une méthode choisie et visible.
    - Permettre une répartition égale ou proportionnelle aux prix individuels ; garder le total de contrôle égal à la transaction.
    - Complète la gestion des lots existante : ne pas confondre lot d'achat et vente groupée.
34. **Rapprochement ventes, frais et versements**
    - Enregistrer le montant de la vente, les frais réellement appliqués, les remboursements et le montant effectivement versé.
    - Permettre une saisie manuelle et, si un format officiel/export utilisateur est disponible, un import local avec aperçu.
    - Distinguer vente conclue, paiement en attente et argent reçu ; ne pas supposer que le prix affiché est le montant encaissé.
35. **Registre des dépenses et justificatifs — réalisé en v1.3.0 (sans pièce jointe : seule une référence de justificatif est notée)**
    - Catégoriser les achats, emballages, déplacements et autres dépenses utiles, avec date, montant, moyen de paiement et référence de justificatif.
    - Attacher éventuellement un fichier local, avec avertissement sur les données personnelles et limites de stockage.
    - Proposer des exports structurés ; ne jamais présenter Veloria comme logiciel comptable certifié ni garantir la conformité fiscale.
36. **Suivi de l'ancienneté et snapshots de performance**
    - Enregistrer localement des snapshots datés des indicateurs déjà visibles (vues, favoris, prix et statut) lorsque l'utilisateur actualise le panel.
    - Calculer évolution, ratio favoris/vues lorsque les données sont suffisantes, et ancienneté depuis la première observation.
    - Les snapshots sont des observations, pas des données exhaustives ni une preuve de vente.
37. **Liste de contrôle de préparation d'annonce — réalisée en v1.4.0**
    - Contrôler les champs internes : photos ajoutées, description relue, défauts renseignés, prix, catégorie, coût d'achat et emplacement.
    - Afficher les éléments manquants avant que l'utilisateur ouvre ou prépare une annonce.
    - Ne jamais inventer ni compléter automatiquement des caractéristiques factuelles.
38. **Étiquettes de rangement imprimables**
    - Générer des étiquettes simples contenant SKU, emplacement et identifiant interne, avec QR code local si une bibliothèque légère et maintenable est justifiée.
    - Le QR code ne doit contenir ni URL privée, ni cookie, ni donnée de compte.
    - Dépend de la stabilisation du modèle SKU et du stock.
39. **Planificateur de révision des prix**
    - Définir des règles personnelles (âge de l'annonce, nombre de favoris, prix plancher, date de prochaine revue) et générer une liste de tâches.
    - L'utilisateur décide et applique lui-même chaque changement sur la plateforme.
    - Complète l'analyse et l'historique des prix sans automatiser les modifications.
40. **Tableau de préparation des expéditions — réalisé en v1.26.0**
    - Regrouper les ventes à préparer, checklist, date limite saisie ou connue, statut d'emballage et numéro de suivi saisi manuellement.
    - Ne pas récupérer d'adresses ou d'étiquettes par des endpoints non documentés ; limiter les données conservées.
41. **Modèles de réponses et journal d'offres manuel**
    - Préparer des modèles personnalisables, les copier manuellement et noter qu'une réponse/offre a été traitée.
    - Aucun envoi automatique, aucune relance automatique et aucun message massif.
    - Complète les idées de messages aux favoris et CRM déjà présentes.
42. **Sauvegarde complète et migration du modèle de données — socle réalisé (`backup-lib.js`, v1.2.0) ; à étendre aux dépenses, mouvements, lots et tags quand ils existeront**
    - Étendre la sauvegarde PR #2 au stock, ventes, dépenses, mouvements, lots, tags et réglages.
    - Prévoir version de schéma, validation stricte, aperçu, détection de conflits, sauvegarde préalable et restauration testable.
    - Ne pas écraser silencieusement les données locales.
43. **Profils de frais par plateforme et simulateur de marge**
    - Permettre de saisir des frais fixes/variables et des règles datées par plateforme ou type de transaction.
    - Simuler un prix minimum et un bénéfice estimé ; afficher la règle appliquée et distinguer estimation et frais réellement constatés.
    - Ne jamais coder des taux présentés comme universels ou permanents sans source officielle à jour.
44. **Intégration Vinted Pro officielle (veille uniquement)**
    - Étudier l'API Vinted Pro uniquement si le compte et l'activité sont explicitement autorisés/allowlistés par Vinted.
    - Les intégrations officielles documentent la gestion des articles, commandes, étiquettes et webhooks, mais l'accès est restreint.
    - Ne pas tenter d'utiliser cette API avec un compte standard, ni bâtir une intégration sur des endpoints privés non autorisés.

### Ordre de priorité issu de la recherche

- **P0 — conformité avant toute extension des automatisations** : examiner les conditions Vinted applicables à la republication et à l'usage de logiciels externes. Les conditions publiques consultées interdisent notamment certains outils externes non autorisés et la suppression/republication en masse. Suspendre toute extension de ces workflows tant que leur autorisation n'est pas établie. Cette vérification concerne aussi les fonctions déjà présentes ; elle ne doit pas être contournée par des délais ou des mécanismes anti-détection.
- **P1 — socle de gestion** : terminer et tester la chaîne PR #1 → #2 → #3 ; sauvegarde complète ; modèle article central ; journal de stock ; ventes et rapprochement des versements ; répartition des ventes groupées ; dépenses ; snapshots de performance ; checklist d'annonce.
- **P2 — productivité** : profils de frais et simulateur ; planificateur de prix ; étiquettes QR ; préparation des expéditions ; modèles de réponses manuels.
- **P3 — dépendances externes / exploration** : multi-plateformes approfondi, intégrations autorisées, OCR local facultatif, rapports avancés et fonctions CRM plus poussées.

### Garde-fous supplémentaires

- Une quantité de stock est un état courant ; un journal de mouvements est la piste d'audit. Ne pas les confondre.
- Une vente en lot doit conserver un total de transaction invariant et une méthode de ventilation explicite.
- Les données financières doivent séparer montant affiché, prix négocié, vente conclue, frais, remboursement, versement et bénéfice calculé.
- Toute importation doit être prévisualisée, validée et réversible ; toute exportation CSV doit neutraliser les formules.
- Les indicateurs issus de snapshots doivent afficher leur période et leur couverture ; ne pas extrapoler les données manquantes.
- Une intégration plateforme nécessite une source officielle ou une autorisation explicite. Une API documentée mais réservée à des comptes allowlistés n'est pas une API disponible pour tous.
- La priorité produit est la fiabilité des données et la sécurité du compte, pas le volume d'automatisations.


### Idées complémentaires inspirées des outils de création d'annonces (16/12/2026)

Ces pistes viennent de l'analyse de Bleam et Kavis. Elles complètent les idées déjà présentes (générateur de descriptions, amélioration des photos, assistant de prix, checklist, réponses manuelles) sans les dupliquer.

45. **Import groupé et regroupement intelligent des photos**
    - Importer un dossier ou une sélection de nombreuses photos, puis proposer des groupes correspondant probablement à chaque article (similarité visuelle, arrière-plan, séquence et métadonnées disponibles).
    - Afficher une planche de validation permettant de déplacer, fusionner ou séparer les photos avant de créer les fiches articles.
    - Ne jamais décider définitivement qu'un groupe correspond à un article sans validation humaine ; gérer les doublons et les fichiers illisibles.
    - Traiter les photos localement par défaut et ne pas envoyer les images à un service externe sans consentement explicite.
46. **Assistant de rédaction d'annonce à partir des photos et des données confirmées**
    - Combiner les photos, les informations saisies et les champs déjà présents dans la fiche article pour préparer titre, description, marque, catégorie, taille et état.
    - Distinguer les faits confirmés par l'utilisateur des suggestions générées ; signaler les champs incertains ou absents.
    - Ne jamais inventer une marque, une taille, une matière, un modèle, un état ou un défaut. L'utilisateur relit et valide chaque champ avant utilisation.
    - Prévoir génération unitaire et préparation de plusieurs annonces en file de travail, sans publication automatique.
47. **OCR des étiquettes et des mesures**
    - Proposer la lecture de texte visible sur les étiquettes (marque, taille, composition) et des mesures écrites sur une photo.
    - Afficher la zone détectée, la valeur reconnue et un niveau de confiance ; permettre correction manuelle.
    - Ne pas déduire une taille ou une mesure qui n'est pas lisible. Les résultats OCR restent des propositions, jamais des données certifiées.
48. **Aide à l'inspection visuelle des articles**
    - Signaler les zones d'une photo qui méritent une vérification (tache possible, accroc, usure, couture ou reflet ambigu).
    - Demander à l'utilisateur de confirmer le défaut et de le décrire ; ne jamais déclarer automatiquement un article sans défaut.
    - Ne pas retoucher, masquer ou reconstruire les parties qui changeraient la représentation de l'article vendu.
49. **Score de complétude et de qualité d'annonce**
    - Évaluer la présence et la cohérence des éléments utiles : nombre et variété des photos, titre descriptif, description, marque/taille si pertinentes, état, défauts, prix et mesures lorsqu'elles sont disponibles.
    - Expliquer chaque point et fournir une checklist d'amélioration actionnable.
    - Le score mesure la complétude selon une grille transparente, pas la probabilité garantie de vente ni un classement officiel de Vinted.
50. **Simulateur de négociation et prix plancher**
    - À partir du coût d'achat, des frais saisis ou confirmés, du prix demandé et de la marge minimale souhaitée, calculer un prix plancher indicatif.
    - Préparer plusieurs réponses courtes et personnalisables selon une offre reçue, avec ton choisi et contre-proposition éventuelle.
    - Aucune réponse ni offre n'est envoyée automatiquement ; l'utilisateur vérifie les chiffres et copie lui-même le message.
51. **Analyse du parcours de performance d'une annonce**
    - Relier les snapshots disponibles (vues, favoris, prix, âge) à des suggestions prudentes : vérifier les photos, compléter le titre, réexaminer le prix ou patienter.
    - Distinguer manque de visibilité, intérêt (favoris) et conversion réelle uniquement lorsque les données nécessaires existent.
    - Ne pas prétendre connaître les ventes ou les conversions de concurrents ; afficher la période, la couverture et les limites des observations.
52. **Atelier de préparation multi-annonces**
    - Réunir import photo, fiche article, contrôle qualité, rédaction, prix et checklist dans un flux de travail avec brouillons locaux et progression par article.
    - Autoriser la correction et la validation article par article, la reprise après fermeture et l'export des fiches préparées.
    - La préparation en lot ne signifie pas publication en lot : toute action sur une plateforme doit respecter les règles applicables, les sources techniques vérifiées et une validation explicite.
