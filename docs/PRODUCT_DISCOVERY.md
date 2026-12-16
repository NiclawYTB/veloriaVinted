# Product Discovery — Veloria Vinted

**Date :** 16 décembre 2026  
**Périmètre :** recherche produit, audit documentaire et technique du dépôt, comparaison concurrentielle et évolution de la roadmap.  
**Branche examinée :** `feat/stock-sku-management` (tête de la chaîne de PR #1 → #2 → #3).  
**Limite de cette mission :** aucun code applicatif modifié, aucune fonctionnalité développée, aucun test exécuté et aucune PR créée. Seuls `AGENTS.md` et ce rapport sont concernés.

---

## 1. Synthèse exécutive

Veloria possède déjà deux piliers : un outil de republication Vinted et un panel de consultation des annonces. La chaîne de PR ouverte commence à transformer ce panel en outil de gestion interne : coûts d'achat, sauvegarde/restauration de ces coûts, puis SKU, quantités et emplacements.

La meilleure opportunité n'est pas d'empiler des boutons d'automatisation. C'est de faire de Veloria un **registre local fiable du cycle de vie d'un article**, de son achat jusqu'à sa vente, son versement, un éventuel retour et sa remise en stock. Les besoins récurrents observés dans les outils et communautés sont très concrets : savoir ce qui est disponible, où se trouve chaque article, combien il a réellement rapporté, comment ventiler une vente groupée, et éviter les erreurs de stock quand plusieurs plateformes sont utilisées.

### Décisions recommandées

1. **Priorité absolue : conformité plateforme.** Les conditions Vinted consultées interdisent l'usage de logiciels externes non autorisés et la suppression/republication en masse. Cela entre en tension directe avec la fonction centrale actuelle de republication. Ne pas étendre cette automatisation ; demander une clarification/autorisation officielle et réévaluer les workflows existants. Des délais aléatoires ou des limites ne rendent pas autorisée une action qui ne l'est pas.
2. Finir la chaîne déjà engagée : PR #1 (coûts), #2 (backup de coûts), #3 (stock/SKU). Elle doit être testée et relue avant de construire par-dessus.
3. Construire un modèle article central et un journal de mouvements de stock. C'est le socle des ventes, des retours, des lots et du multi-plateforme.
4. Enregistrer les ventes réelles, les frais, remboursements et versements ; ne jamais déduire un bénéfice d'un simple prix affiché.
5. Ajouter des fonctions d'aide à la décision (ancienneté, évolution vues/favoris, prix à revoir) avant toute automatisation externe.
6. Préserver l'architecture locale-first, sans serveur ni nouvelle permission tant qu'un besoin démontré ne l'impose pas.

---

## 2. État actuel du dépôt

### 2.1 Architecture observée

Le projet est une extension Chrome/Opera Manifest V3, en JavaScript natif, sans dépendance d'exécution ni étape de build. Le dépôt contient notamment :

| Élément | Rôle observé |
|---|---|
| `manifest.json` | Déclaration MV3, permissions et hôtes Vinted. |
| `background.js` | Service worker, orchestration de la file, alarmes, onglets, notifications, handler du panel. |
| `lib.js` | Fonctions pures liées à la republication et à ses garde-fous. |
| `content.js` | Interface injectée dans Vinted et exécution du workflow de brouillon. |
| `inject.js` | Monde MAIN : observation des en-têtes et réponses utilisées par le panel. |
| `panel.html/css/js` | Interface « Mes annonces ». |
| `panel-lib.js` | Normalisation, pagination, statistiques, recherche, filtres et tri. |
| `inventory-lib.js / inventory-ui.js` | Coûts d'achat et fonctions de sauvegarde/import associées sur la branche PR. |
| `stock-lib.js / stock-ui.js` | SKU, quantité, emplacement et export stock sur la branche PR #3. |
| `tests/` | Tests Node et scénarios Playwright avec site simulé. |

Les modules `*-lib.js` sont conçus comme des fonctions pures partageables entre navigateur et Node. C'est une bonne base pour isoler les règles de calcul, les validations et les tests.

### 2.2 Fonctionnalités déjà présentes sur la branche principale

D'après le README et les fichiers de la branche principale consultés :

- republication individuelle et par lots, en créant des brouillons complets ;
- sélection des annonces depuis le profil, formulaire de paramètres, suivi, pause/reprise/arrêt ;
- panel « Mes annonces » : annonces en ligne, brouillons, réservées et vendues ;
- statistiques visibles : valeur affichée, vues et favoris ;
- recherche, filtres, tri, grille/liste et accès aux annonces ;
- cache local du panel et actualisation ;
- suppression de l'ancienne annonce sous conditions ;
- garde-fous sur les erreurs HTTP, captcha, blocage, session expirée, délais, limite quotidienne et reprise après erreur.

### 2.3 Chaîne de PR ouverte au moment de l'audit

| PR | État observé | Contenu annoncé | Dépendance |
|---|---|---|---|
| [#1 — suivi des coûts d'achat](https://github.com/NiclawYTB/veloriaVinted/pull/1) | Ouverte, brouillon | Coût d'achat par annonce, écart indicatif avec le prix affiché, synthèse et export CSV. | `main` |
| [#2 — sauvegarde/restauration](https://github.com/NiclawYTB/veloriaVinted/pull/2) | Ouverte, brouillon | Backup JSON versionné des coûts d'achat, validation et import avec fusion. | PR #1 |
| [#3 — SKU et stock](https://github.com/NiclawYTB/veloriaVinted/pull/3) | Ouverte, brouillon, signalée non mergeable lors de la lecture | SKU, quantité, emplacement, synthèse des unités et export CSV. | PR #2 |

**Ordre requis : #1 → #2 → #3.** Les PR sont empilées et doivent être intégrées dans cet ordre ou réorganisées explicitement avant merge. Leurs descriptions précisent que les tests ont été ajoutés mais pas exécutés dans leur environnement de création. Le présent audit n'a pas exécuté les tests non plus.

### 2.4 Écarts entre l'état de main et la branche de travail

La branche PR #3 contient déjà un backlog produit étendu dans `AGENTS.md`, absent de la version principale lue initialement. Elle comprend notamment : rentabilité réelle, historique des ventes, lots, objectifs, prix, sourcing, trésorerie, colis, retours, historique des prix, actions groupées, tags, doublons, filtres, import CSV, rapports, accessibilité et diagnostic.

Les nouvelles idées de ce rapport sont donc **complémentaires** à ce backlog, et non une nouvelle liste qui le remplace. La branche de travail contient également les fichiers d'inventaire et de stock annoncés par les PR.

### 2.5 Limites techniques et produit

- Pas de backend : les données de gestion ont vocation à rester dans `chrome.storage.local`.
- Les données Vinted sont lues via la session du navigateur et une liste fermée de chemins autorisés dans le service worker.
- Le projet exige une source vérifiable (HAR utilisateur ou documentation/code public autorisé) avant d'ajouter un endpoint.
- Leboncoin n'a pas encore de requête documentée dans le dépôt.
- Le modèle actuel lie une partie des données internes à l'identifiant d'annonce Vinted ; cela deviendra fragile pour le multi-plateforme, les relistings et les ventes groupées.
- Le champ quantité du stock décrit un état courant, mais ne permet pas à lui seul d'expliquer quand ni pourquoi il a changé.
- Le coût d'achat et l'écart avec un prix affiché ne constituent pas une vente ni un bénéfice réel.
- Le backup de la PR #2 ne couvre que les coûts d'achat, pas encore l'ensemble des données métier.
- Les snapshots de vues/favoris ne sont pas encore historiques : le panel montre les valeurs disponibles au moment de la lecture.
- Le nom affiché dans le manifest reste « Vinted Relist » ; le positionnement « Veloria » pourra être harmonisé dans une future tâche UX distincte.

---

## 3. Conformité et limites de plateforme — point bloquant

Les conditions générales Vinted consultées indiquent notamment qu'un utilisateur ne doit pas utiliser d'outils logiciels externes (bots, scraping, crawling, etc.) sauf si Vinted les autorise, les propose ou les permet ; elles interdisent également la suppression et la republication répétées d'un même article ou de plusieurs articles en masse.

Sources :
- [Vinted — User Terms and Conditions](https://www.vinted.com/terms-and-conditions)
- [Vinted — documentation officielle Pro Integrations](https://pro-docs.svc.vinted.com/)

Cela constitue un risque de conformité important pour la fonction de republication existante, même si celle-ci crée des brouillons, applique des délais et s'arrête sur certains refus. Les garde-fous techniques protègent contre des erreurs, mais ne remplacent pas une autorisation de la plateforme.

**Recommandation :**
- ne pas ajouter de nouvelles fonctions de republication, relisting, suppression ou action en masse ;
- faire vérifier les conditions applicables au pays, au type de compte et à la version des conditions ;
- demander une confirmation écrite à Vinted si un usage logiciel est envisagé ;
- tant que le statut n'est pas clair, privilégier les outils locaux de gestion, les exports et les actions manuelles initiées par le vendeur ;
- ne jamais chercher à contourner DataDome, captcha, limitations ou détection.

### API officielle Vinted Pro

La documentation Vinted Pro Integrations décrit la gestion des articles, commandes, étiquettes et webhooks. Mais l'accès est réservé à un nombre limité d'entreprises Vinted Pro explicitement autorisées (allowlist). Ce n'est donc pas une solution disponible pour un compte Vinted standard et ne doit pas être présentée comme telle. En outre, les webhooks impliquent un point de réception serveur, incompatible avec le principe strictement local actuel sans évolution d'architecture et accord explicite.

---

## 4. Analyse concurrentielle

### 4.1 Outils observés

| Outil / catégorie | Fonctionnalités mises en avant | Leçon pour Veloria |
|---|---|---|
| [List Perfectly](https://listperfectly.com/faq/) | Catalogue central, SKU, modèles, import, édition groupée, crosslisting, détection des ventes et dépublication selon formule. | Le catalogue central et le lien entre annonces sont essentiels. Veloria peut commencer par un registre manuel local et éviter l'automatisation non autorisée. |
| [Vendoo](https://help.vendoo.co/eu/en/articles/8851812-vendoo-inventory-management-tools) | Inventaire par statut, recherche/tri, filtres avancés, SKU, étiquettes personnalisées et vues par plateforme. | Les filtres enregistrés, tags et vues par statut ont une forte valeur d'usage. |
| [Retailed](https://www.retailed.io/) | Stock, ventes, frais, dépenses, profit par vente, versements, colis, rapports, import assisté par photo/e-mail. | Un bon produit de revente relie stock, vente, frais, versement et dépenses au lieu de juxtaposer des statistiques. |
| [FLUF — guide des outils Vinted](https://cpanel.fluf.io/guides/vinted-seller-tools/) | Présente les outils natifs Vinted, alertes, crosslisting et gestion multi-plateforme. | Ne pas confondre une fonction proposée par un tiers avec une fonction autorisée par Vinted. Toujours vérifier les conditions officielles. |
| [Refynd](https://www.refynd.net/) | Positionnement « reseller operations » : sourcing, stock, prix, offres, bundles, expéditions et marges. | Les workflows de bout en bout sont une opportunité, mais la page observée présente un concept en phase précoce : ne pas traiter toutes ses promesses comme des capacités éprouvées. |

### 4.2 Besoins communautaires observés

Deux discussions publiques illustrent des difficultés récurrentes :
- [r/reselling — suivi d'inventaire multi-plateforme, lots, P&L et retours](https://www.reddit.com/r/reselling/comments/1wowi30/help_me_please_how_do_you_guys_track_inventory/) : feuilles de calcul difficiles à maintenir, suivi des ventes par canal, ventilation des lots, frais variables, ancienneté des annonces, retours et litiges.
- [r/VintedResellers — suivi du stock et des profits](https://www.reddit.com/r/VintedResellers/comments/1qyrxor/how_do_you_guys_track_your_stock_profits/) : les vendeurs évoquent le recours aux tableurs, la difficulté de suivre plusieurs plateformes et l'intérêt d'un outil simple adapté à la seconde main.

Ces témoignages sont qualitatifs et ne représentent pas un sondage statistique. Ils sont néanmoins cohérents avec les fonctions proposées par les outils concurrents.

### 4.3 Opportunité de différenciation

Veloria ne gagnera pas en copiant une suite de crosslisting payante. Son avantage réaliste peut être :
- local-first, sans compte Veloria ni serveur ;
- simple, en français et adapté aux petits revendeurs ;
- explicite sur la différence entre prix affiché, vente réelle, versement et bénéfice ;
- transparent sur les sources des données et les calculs ;
- centré sur le cycle de vie d'un article et la qualité du stock ;
- prudent sur les intégrations et les actions effectuées sur les plateformes.

---

## 5. Nouvelles idées — fiches d'évaluation

Les notes évaluent l'intérêt produit et la valeur probable pour la base actuelle, pas la facilité de vente du produit. « Local : oui » signifie qu'une première version utile peut fonctionner sans serveur ; cela n'exclut pas une saisie manuelle.

### 5.1 Fiche article centrale et liens multi-plateformes

- **Problème :** un même objet peut avoir plusieurs annonces et identifiants ; les données liées directement à une annonce deviennent fragiles quand une annonce est clôturée ou recréée.
- **Fonctionnement :** créer un identifiant interne stable par objet ; relier manuellement chaque annonce Vinted/Leboncoin/autre à cet objet ; conserver plateforme, identifiant externe, URL, prix, statut et dernière vérification.
- **Exemple :** un jeu vidéo a une fiche interne « Mario Kart » et deux annonces reliées ; lorsqu'il est vendu ailleurs, l'utilisateur voit les liens à vérifier.
- **Valeur :** base de la gestion multi-plateforme et réduction des doublons.
- **Difficulté :** élevée.
- **Dépendances :** PR #3, modèle de données stable, stratégie de migration.
- **Risques :** rapprochement incorrect, doublons, statut externe périmé ; la liaison initiale doit être confirmée par l'utilisateur.
- **Local :** oui, avec association manuelle.
- **Découpage PR :** modèle article interne ; interface de liaison/déliaison ; détection de doublons candidats ; export/import.
- **Priorité : 9/10.**

### 5.2 Journal des mouvements de stock

- **Problème :** une quantité seule ne permet pas de savoir pourquoi le stock a changé ni de corriger une erreur.
- **Fonctionnement :** journal daté et append-only des entrées/sorties/corrections : achat, mise en ligne, vente, retour, perte, don, correction manuelle. Le stock courant est dérivé ou contrôlé à partir de ces événements.
- **Exemple :** quantité 3 → vente d'une unité → retour d'une unité ; l'historique explique pourquoi la quantité est revenue à 3.
- **Valeur :** traçabilité, cohérence du stock et base des rapports.
- **Difficulté :** moyenne à élevée.
- **Dépendances :** PR #3 ; règles d'identité article ; tests de migration.
- **Risques :** double comptage si la quantité est modifiée sans événement ; correction d'un événement erroné à concevoir sans effacer l'historique.
- **Local :** oui.
- **Découpage PR :** schéma d'événements ; calcul du stock ; écran d'historique ; correction/annulation tracée.
- **Priorité : 9/10.**

### 5.3 Répartition des ventes groupées

- **Problème :** un lot vendu en une transaction rend le bénéfice par article opaque, surtout si les articles ont des coûts d'achat différents.
- **Fonctionnement :** saisir le total encaissé, la remise et les frais ; ventiler selon une règle explicite (parts égales ou proportionnelles aux prix individuels) ; conserver un total de contrôle égal à la transaction.
- **Exemple :** trois jeux achetés à des prix différents sont vendus ensemble ; Veloria répartit le montant reçu selon la méthode choisie et affiche le détail.
- **Valeur :** rentabilité plus juste et analyse par article.
- **Difficulté :** moyenne.
- **Dépendances :** ventes réelles, coûts d'achat, lots.
- **Risques :** méthode arbitraire ou arrondis ; afficher la règle et le reliquat d'arrondi.
- **Local :** oui.
- **Découpage PR :** modèle de transaction groupée ; fonctions de ventilation pures ; interface de saisie ; tests d'invariants et exports.
- **Priorité : 9/10.**

### 5.4 Rapprochement ventes, frais et versements

- **Problème :** le prix affiché n'est pas nécessairement le montant payé ni le montant versé au vendeur.
- **Fonctionnement :** saisir/importer localement le prix final, frais réellement supportés, remboursements, montant versé et dates ; statuts « vente conclue », « paiement en attente », « versé », « remboursé ».
- **Exemple :** une vente est enregistrée, mais le versement est encore en attente ; elle apparaît dans les ventes, pas dans la trésorerie encaissée.
- **Valeur :** vision fiable du revenu réellement reçu.
- **Difficulté :** moyenne.
- **Dépendances :** modèle article, historique des ventes, profils de frais.
- **Risques :** imports non officiels ou incomplets ; ne jamais inventer un connecteur ou déduire un versement d'un statut d'annonce.
- **Local :** oui, saisie manuelle et import de fichiers fournis par l'utilisateur.
- **Découpage PR :** transaction ; états de versement ; import CSV avec aperçu ; rapprochement et rapports.
- **Priorité : 9/10.**

### 5.5 Sauvegarde complète et migration

- **Problème :** la sauvegarde PR #2 ne couvre que les coûts d'achat ; une perte du navigateur pourrait faire perdre stock, tags, ventes et autres données locales.
- **Fonctionnement :** archive JSON versionnée de toutes les données Veloria, validation du schéma, aperçu, fusion ou remplacement explicite, sauvegarde préalable et rapport des erreurs.
- **Exemple :** migration vers un nouveau profil navigateur avec vérification du nombre d'articles, ventes et coûts importés.
- **Valeur :** confiance, portabilité et pérennité des données.
- **Difficulté :** moyenne.
- **Dépendances :** définir le schéma commun après PR #3.
- **Risques :** fichier corrompu, données incompatibles, écrasement ou export de données sensibles.
- **Local :** oui, entièrement.
- **Découpage PR :** schéma global ; export ; validation/import ; fusion/conflits ; tests de restauration et migration.
- **Priorité : 9/10.**

### 5.6 Snapshots et ancienneté des annonces

- **Problème :** les vues/favoris actuels sont des valeurs ponctuelles ; il est impossible de voir leur progression ou le temps passé en ligne.
- **Fonctionnement :** à chaque actualisation demandée par l'utilisateur, enregistrer une observation datée des champs disponibles ; calculer l'évolution, l'ancienneté observée et les ratios uniquement si les données sont suffisantes.
- **Exemple :** une annonce gagne des favoris mais peu de vues sur deux semaines ; elle apparaît dans une liste de suivi, sans modification automatique.
- **Valeur :** meilleure compréhension de la performance des annonces.
- **Difficulté :** moyenne.
- **Dépendances :** identifiants stables, stockage et politique de rétention.
- **Risques :** données manquantes, snapshots irréguliers et interprétation trompeuse ; afficher la période réellement couverte.
- **Local :** oui.
- **Découpage PR :** stockage snapshot ; agrégations ; graphiques simples ; rétention/export.
- **Priorité : 8/10.**

### 5.7 Registre des dépenses et justificatifs

- **Problème :** les coûts d'achat seuls ne couvrent pas les emballages, déplacements et autres dépenses utiles à l'analyse.
- **Fonctionnement :** registre chronologique avec date, montant, catégorie, moyen de paiement, référence de justificatif et rattachement optionnel à un achat ou article.
- **Exemple :** frais d'emballage mensuels consultables séparément des achats de stock.
- **Valeur :** vision plus complète des coûts et exports utiles à la tenue des documents.
- **Difficulté :** moyenne.
- **Dépendances :** modèle financier, sauvegarde complète.
- **Risques :** confusion entre dépense professionnelle et personnelle, justificatifs sensibles, prétention de conformité comptable.
- **Local :** oui.
- **Découpage PR :** registre ; catégories ; rattachement ; export chronologique ; pièces jointes locales facultatives.
- **Priorité : 8/10.**

### 5.8 Checklist de préparation d'annonce

- **Problème :** des annonces peuvent être incomplètes ou manquer d'informations internes avant publication.
- **Fonctionnement :** checklist personnalisable : photos présentes, défauts décrits, description relue, catégorie, coût, SKU, emplacement. Les cases sont des rappels, pas une validation automatique de la vérité du contenu.
- **Exemple :** avant de préparer une annonce, Veloria signale qu'aucun défaut n'a encore été vérifié ou que le coût d'achat est inconnu.
- **Valeur :** moins d'oublis et annonces mieux documentées.
- **Difficulté :** faible à moyenne.
- **Dépendances :** fiches article, notes/tags existants.
- **Risques :** checklist trop lourde ; préférer des règles configurables et facultatives.
- **Local :** oui.
- **Découpage PR :** modèle checklist ; interface par article ; filtres « à compléter ».
- **Priorité : 8/10.**

### 5.9 Profils de frais et simulateur de marge

- **Problème :** les frais varient selon plateforme, type de vente et date ; un prix cible calculé avec un taux figé peut induire en erreur.
- **Fonctionnement :** profils configurables de frais fixes/variables, datés et modifiables ; simulation du prix minimum ou de la marge estimée ; comparaison avec les frais réellement constatés.
- **Exemple :** comparer une vente locale et une vente sur une plateforme avec les règles saisies par l'utilisateur.
- **Valeur :** décisions de prix mieux informées.
- **Difficulté :** moyenne.
- **Dépendances :** ventes, dépenses, profils de plateforme.
- **Risques :** taux périmés et fiscalité complexe ; ne jamais préremplir un taux non vérifié comme s'il était officiel.
- **Local :** oui.
- **Découpage PR :** modèle de règles ; calculateur pur ; UI de simulation ; historique des règles et tests.
- **Priorité : 8/10.**

### 5.10 Planificateur de révision des prix

- **Problème :** les annonces anciennes peuvent être oubliées ; les changements de prix manuels ne sont pas toujours planifiés.
- **Fonctionnement :** rappels locaux selon l'ancienneté, le prix plancher, les favoris ou une date choisie ; proposition de tâches à examiner.
- **Exemple :** afficher les annonces à revoir cette semaine, sans toucher à leur prix sur la plateforme.
- **Valeur :** organisation et discipline commerciale sans automatisation risquée.
- **Difficulté :** faible à moyenne.
- **Dépendances :** historique des prix, snapshots, notifications existantes.
- **Risques :** notifications répétitives ou seuils arbitraires ; réglages facultatifs et silencieux par défaut.
- **Local :** oui.
- **Découpage PR :** règles et dates ; liste des tâches ; notification optionnelle ; historique des décisions.
- **Priorité : 7/10.**

### 5.11 Étiquettes de rangement imprimables

- **Problème :** retrouver rapidement un article physique dans un stock organisé.
- **Fonctionnement :** générer une étiquette imprimable avec SKU et emplacement ; QR code local facultatif, ne contenant qu'un identifiant interne.
- **Exemple :** scanner une étiquette sur une boîte pour retrouver la fiche article dans le panel.
- **Valeur :** accélération du picking et réduction des erreurs.
- **Difficulté :** moyenne.
- **Dépendances :** PR #3, modèle article stable.
- **Risques :** QR illisible ou dépendance inutile ; commencer par une étiquette texte/Code 128 ou QR seulement si l'usage le justifie.
- **Local :** oui.
- **Découpage PR :** gabarit d'impression ; génération code ; recherche par identifiant ; tests impression/scan.
- **Priorité : 7/10.**

### 5.12 Tableau de préparation des expéditions

- **Problème :** les ventes à expédier, emballages et suivis peuvent être dispersés.
- **Fonctionnement :** liste des ventes à préparer, checklist, date limite saisie, statut et numéro de suivi saisi manuellement.
- **Exemple :** afficher « à emballer », « prêt » puis « expédié » dans un tableau local.
- **Valeur :** workflow clair de préparation.
- **Difficulté :** moyenne.
- **Dépendances :** modèle de vente, retours/annulations, checklist.
- **Risques :** stockage inutile d'adresses ; éviter les adresses et étiquettes si elles ne sont pas indispensables.
- **Local :** oui.
- **Découpage PR :** statut d'expédition ; checklist ; suivi manuel ; rappels facultatifs.
- **Priorité : 6/10.**

### 5.13 Modèles de réponses et journal d'offres manuel

- **Problème :** répéter les mêmes réponses et oublier les offres déjà traitées.
- **Fonctionnement :** modèles personnels, variables simples remplies par l'utilisateur, bouton copier, journal local indiquant qu'une réponse/offre a été traitée.
- **Exemple :** copier une réponse sur la disponibilité ou les dimensions, puis envoyer soi-même depuis la plateforme.
- **Valeur :** gain de temps sans automatiser les messages.
- **Difficulté :** faible.
- **Dépendances :** centre de réglages et notes.
- **Risques :** message inexact ou répétitif ; aucune relance automatique, aucun envoi massif.
- **Local :** oui.
- **Découpage PR :** stockage modèles ; éditeur ; copie ; journal facultatif.
- **Priorité : 6/10.**

### 5.14 Intégration Vinted Pro officielle — veille conditionnelle

- **Problème :** les vendeurs professionnels autorisés peuvent avoir besoin de synchroniser articles et commandes.
- **Fonctionnement :** uniquement pour une entreprise dont l'accès Vinted Pro Integrations est confirmé par Vinted ; étudier le flux officiel, les webhooks et la sécurité des clés.
- **Exemple :** un compte allowlisté synchronise les états d'articles depuis l'API officielle.
- **Valeur :** intégration pérenne et autorisée pour un segment restreint.
- **Difficulté :** élevée.
- **Dépendances :** autorisation Vinted, compte Pro éligible, architecture serveur sécurisée si webhooks.
- **Risques :** accès non disponible à la plupart des comptes, gestion de secrets, serveur et obligations de sécurité.
- **Local :** non pour la réception de webhooks ; un mode de lecture locale pourrait rester limité.
- **Découpage PR :** étude d'éligibilité ; architecture de sécurité ; sandbox officielle ; intégration uniquement après autorisation.
- **Priorité : 4/10 tant que l'accès n'est pas accordé.**

---

## 6. Classement des priorités

| Priorité | Fonction | Note | Motif |
|---|---|---:|---|
| P0 | Revue conformité Vinted / republication | Bloquant | Risque direct sur le compte et sur la pérennité du produit. |
| P1 | Terminer PR #1 → #2 → #3 | 10/10 | Base de gestion déjà commencée. |
| P1 | Sauvegarde complète | 9/10 | Protège toutes les données locales. |
| P1 | Fiche article centrale | 9/10 | Prépare les évolutions multi-plateformes. |
| P1 | Journal de mouvements de stock | 9/10 | Traçabilité de l'inventaire. |
| P1 | Ventes réelles et versements | 9/10 | Évite les chiffres de rentabilité trompeurs. |
| P1 | Répartition des ventes groupées | 9/10 | Résout un cas de calcul fréquent et délicat. |
| P1 | Snapshots de performance | 8/10 | Donne une dimension temporelle aux stats existantes. |
| P1 | Dépenses et justificatifs | 8/10 | Complète la vision des coûts. |
| P1 | Checklist d'annonce | 8/10 | Facile à comprendre, utile au quotidien. |
| P2 | Profils de frais et simulateur | 8/10 | Utile une fois les ventes structurées. |
| P2 | Révision des prix | 7/10 | Rappels locaux, sans agir sur la plateforme. |
| P2 | Étiquettes de rangement | 7/10 | Améliore le picking physique. |
| P2 | Préparation des expéditions | 6/10 | Dépend du workflow de vente. |
| P2 | Modèles de réponses manuels | 6/10 | Gain de temps modeste, faible risque si manuel. |
| P3 | API Vinted Pro officielle | 4/10 | Seulement pour comptes explicitement autorisés. |

---

## 7. Roadmap proposée

### Version 0.6–0.8 — inventaire de base (chaîne déjà ouverte)

- PR #1 : coûts d'achat.
- PR #2 : sauvegarde/restauration des coûts.
- PR #3 : SKU, quantité, emplacement.
- Avant merge : tests réellement exécutés, vérification des conflits, vérification de la chaîne de branches et documentation cohérente.

### Version 0.9 — sécurité des données et modèle central

1. PR : sauvegarde complète versionnée (après stabilisation des schémas).
2. PR : fiche article interne indépendante de l'annonce Vinted.
3. PR : liaison manuelle d'une annonce à une fiche article.
4. PR : détection de doublons candidats et outil de correction.

### Version 1.0 — inventaire traçable

1. PR : journal des mouvements de stock.
2. PR : vues enregistrées et filtres de stock.
3. PR : checklist de préparation d'annonce.
4. PR : étiquettes imprimables si les retours utilisateurs confirment le besoin.

### Version 1.1 — ventes et comptabilité de gestion

1. PR : saisie d'une vente réellement conclue.
2. PR : statuts de versement et rapprochement.
3. PR : répartition des ventes groupées.
4. PR : retours, remboursements et remise en stock.
5. PR : registre des dépenses et exports chronologiques.
6. PR : profils de frais et calcul de marge.

### Version 1.2 — pilotage commercial

1. PR : snapshots datés des performances.
2. PR : analyse de l'ancienneté et du temps avant vente.
3. PR : objectifs et rapports périodiques.
4. PR : planificateur de révision des prix.
5. PR : tableau de bord personnalisable.

### Version 2.x — opérations multi-plateformes

1. PR : abstraction des plateformes et identifiants externes.
2. PR : import local CSV avec mapping et aperçu.
3. PR : lecture d'une plateforme additionnelle uniquement après documentation vérifiée et respect des conditions d'utilisation.
4. PR : liens multi-plateformes et contrôle manuel des doublons.
5. Publication ou synchronisation uniquement si un mécanisme officiel/autorisé est disponible et que les garde-fous sont validés.

La roadmap multi-plateformes ne doit pas être considérée comme une autorisation d'utiliser des endpoints privés ou des automatisations interdites.

---

## 8. Ordre des PR et dépendances

| Ordre | PR proposée | Dépend de | Résultat attendu |
|---:|---|---|---|
| 0 | Revue conformité et décision produit | Aucune | Décision documentée sur les fonctions liées à la republication. |
| 1 | Finalisation PR #1 | Revue de code/tests | Coûts fiables et exportés. |
| 2 | Finalisation PR #2 | PR #1 | Backup des coûts vérifié. |
| 3 | Finalisation PR #3 | PR #2 | Stock/SKU vérifiés et cohérents. |
| 4 | Backup global | #1–#3 | Toutes les données locales exportables/restaurables. |
| 5 | Fiche article centrale | #3, modèle de données | Identité stable indépendante des annonces. |
| 6 | Liaison annonces et détection doublons | #5 | Relations vérifiables entre objets et annonces. |
| 7 | Journal de mouvements | #3, #5 | Historique stock fiable. |
| 8 | Saisie des ventes réelles | #5, coûts | Historique des transactions. |
| 9 | Versements/frais/remboursements | #8 | Montant encaissé distingué du prix affiché. |
| 10 | Répartition des ventes groupées | #8, lots existants | Rentabilité par article en vente groupée. |
| 11 | Registre des dépenses | #4, #8 | Coûts additionnels et exports. |
| 12 | Snapshots de performance | Panel actuel, #5 | Évolution datée des indicateurs. |
| 13 | Checklist annonce | #5 | Liste d'actions internes. |
| 14 | Profils de frais et simulateur | #8–#11 | Marge estimée transparente. |
| 15 | Révision des prix | #12, historique prix | Tâches de révision manuelles. |
| 16 | Étiquettes de rangement | #3, #5 | Identification physique. |
| 17 | Préparation des expéditions | #8, #9 | Suivi local de préparation. |
| 18 | Modèles de réponses manuels | Réglages | Copie de réponses sans envoi automatisé. |
| 19+ | Multi-plateformes | #5, conformité, sources officielles | Extension prudente et indépendante par plateforme. |

Une PR doit rester atomique, testée, documentée et limitée à une fonctionnalité cohérente. Les numéros ci-dessus sont un ordre de travail, pas des numéros GitHub réservés.

---

## 9. Couverture des domaines demandés

| Domaine | Couverture actuelle / roadmap |
|---|---|
| Gestion commerciale | Panel, ventes réelles, checklist, objectifs. |
| Comptabilité et rentabilité | Coûts PR #1, ventes, versements, dépenses, exports. |
| Stocks | PR #3, mouvements, fiches article, étiquettes. |
| Sourcing et achats | Backlog existant, registre des dépenses, justificatifs. |
| Analyse des prix | Backlog existant, profils de frais, révision manuelle. |
| Automatisation raisonnable | Rappels locaux uniquement ; pas d'actions de plateforme non autorisées. |
| Gestion des ventes | Historique, versements, retours et remboursements. |
| Gestion des lots | Lots d'achat existants ; ventilation des ventes groupées ajoutée. |
| Colis | Checklist et tableau d'expédition manuel. |
| Performances | Vues/favoris actuels ; snapshots et ancienneté à venir. |
| Multi-plateformes | Architecture et liaisons manuelles ; connecteurs conditionnés à l'autorisation. |
| CRM | Modèles de réponses copiés manuellement ; pas de spam ni d'envoi automatique. |
| Notifications | Notifications existantes ; rappels locaux configurables à venir. |
| IA | À différer : aide à la saisie facultative seulement si elle n'invente aucune caractéristique et si la confidentialité est garantie. |
| UX | Checklist, filtres, accessibilité et vues enregistrées. |
| Sécurité et sauvegarde | Garde-fous existants ; backup complet et diagnostic expurgé à développer. |
| Gestion du temps | Ancienneté, dates de vente et tâches de révision. |
| Rapports | Exports actuels et rapports périodiques du backlog. |

---

## 10. Principes d'architecture recommandés

1. **Local-first :** données métier dans `chrome.storage.local` ; aucune transmission distante par défaut.
2. **Identité stable :** une fiche interne d'article ne doit pas dépendre de l'identifiant d'une annonce d'une plateforme.
3. **Séparation des faits :** distinguer saisie manuelle, donnée lue depuis une plateforme, estimation calculée et transaction réellement encaissée.
4. **Calculs purs :** calculs de marge, ventilation des lots, agrégations et validations dans des modules `*-lib.js` testables par Node.
5. **Journalisation prudente :** conserver les événements métier utiles, jamais les cookies, tokens, données d'authentification ou informations personnelles non nécessaires.
6. **Import/export robuste :** schéma versionné, limites de taille, aperçu, validation, neutralisation CSV, gestion des conflits et restauration vérifiable.
7. **Pas de dépendance sans bénéfice :** préférer les API natives du navigateur et les modules simples ; évaluer le poids/maintenance d'une bibliothèque QR/OCR avant ajout.
8. **Tests sans vrais services :** fixtures synthétiques et interception Playwright ; ne jamais appeler les vrais sites dans les tests automatisés.
9. **Pas de scraping supplémentaire :** toute lecture externe exige une source autorisée, une preuve technique et la vérification des conditions de la plateforme.
10. **Accessibilité et simplicité :** chaque nouveau champ doit répondre à un besoin ; les fonctions avancées doivent rester facultatives.

---

## 11. Sources consultées

Les sources ci-dessous ont servi à comparer les produits, relever les besoins et vérifier les limites officielles. Les fonctionnalités des fournisseurs sont des déclarations de leurs éditeurs, pas une validation indépendante de leur qualité.

### Conditions et documentation officielles
- Vinted, [User Terms and Conditions](https://www.vinted.com/terms-and-conditions) — restrictions concernant les outils externes et la republication/suppression en masse.
- Vinted Pro, [API Documentation](https://pro-docs.svc.vinted.com/) — fonctions documentées et accès limité aux entreprises autorisées.
- Vinted, [Vinted Pro service](https://www.vinted.com/help/918-guide-pour-les-vendeurs-pro-sur-vinted) — service destiné aux vendeurs professionnels éligibles.
- Entreprendre.Service-Public.fr, [Registres obligatoires du micro-entrepreneur](https://entreprendre.service-public.gouv.fr/vosdroits/F36018?lang=fr) — informations officielles sur livre des recettes et registre des achats selon activité.
- Entreprendre.Service-Public.fr, [Obligations comptables du micro-entrepreneur](https://entreprendre.service-public.gouv.fr/vosdroits/F23266) — tenue et conservation des registres. Ces informations ne signifient pas que Veloria serait un logiciel comptable certifié.

### Produits concurrents
- List Perfectly, [FAQ](https://listperfectly.com/faq/) — catalogue, SKU, crosslisting, sales detection et inventaire.
- List Perfectly, [Pricing and plans](https://listperfectly.com/pricing) — segmentation des fonctionnalités.
- Vendoo, [Inventory Management Tools](https://help.vendoo.co/eu/en/articles/8851812-vendoo-inventory-management-tools) — statuts, filtres, SKU et étiquettes.
- Retailed, [Inventory and profit app](https://www.retailed.io/) — ventes, frais, versements, rapports, colis et outils d'import.
- FLUF, [Vinted Seller Tools](https://cpanel.fluf.io/guides/vinted-seller-tools/) — panorama d'outils Vinted et crosslisting.
- Refynd, [Reseller Intelligence](https://www.refynd.net/) — positionnement stock/prix/expédition/marges, à considérer comme une offre early-stage selon la page consultée.

### Communautés
- Reddit r/reselling, [How do you track inventory across platforms, bundles, returns and P&L?](https://www.reddit.com/r/reselling/comments/1wowi30/help_me_please_how_do_you_guys_track_inventory/).
- Reddit r/VintedResellers, [How do you track your stock / profits?](https://www.reddit.com/r/VintedResellers/comments/1qyrxor/how_do_you_guys_track_your_stock_profits/).

### Sources internes au dépôt
- [AGENTS.md](https://github.com/NiclawYTB/veloriaVinted/blob/feat/stock-sku-management/AGENTS.md)
- [README.md](https://github.com/NiclawYTB/veloriaVinted/blob/feat/stock-sku-management/README.md)
- [PR #1](https://github.com/NiclawYTB/veloriaVinted/pull/1), [PR #2](https://github.com/NiclawYTB/veloriaVinted/pull/2), [PR #3](https://github.com/NiclawYTB/veloriaVinted/pull/3).

---

## 12. Conclusion

Veloria doit évoluer d'un outil centré sur la republication vers un **gestionnaire local de stock et de rentabilité pour revendeurs**, sans perdre sa simplicité. La valeur durable se trouve dans la qualité du registre : un article identifié une fois, un stock traçable, des ventes réellement enregistrées, des coûts et versements séparés, des lots correctement ventilés et une sauvegarde complète.

La priorité immédiate n'est pas de lancer davantage d'automatisations Vinted. C'est de clarifier la conformité de la republication, terminer proprement les PR #1 à #3, puis construire le modèle de données qui rendra les prochaines versions cohérentes et fiables.
