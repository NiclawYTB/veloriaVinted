# Idées pour Veloria Vinted (étude du 16/12/2026)

Ce document recense ce que proposent les outils du marché et ce qu'on peut en tirer **sans enfreindre les règles d'AGENTS.md** : aucune requête inventée, aucun contournement d'anti-bot, rien de publié ni d'envoyé en masse automatiquement.

## Ce que font les autres

| Outil | Points forts relevés | Ce qu'on en retient |
|---|---|---|
| **VintedCRM** (≈ 29 € HT/mois + 6,99 € pour la republication) | Tableau de bord des ventes et des achats synchronisé, statistiques, factures, suivi des acheteurs, messages aux favoris, extension de republication | Les ventes sont le cœur. Il nous manque la lecture des **ventes réelles**, ce qui demande un HAR. |
| **Vintalyze** | Synchronisation des ventes et des achats, chiffre d'affaires, marge, historique sur 12 mois | Marge = prix encaissé − coût d'achat − frais. On a déjà le coût d'achat (PR #1). |
| **Vinteer** | Tableau de bord unique, multi-comptes et multi-pays, « pas un bot de remise en ligne » | Le multi-pays est déjà prévu (hôtes `vinted.*` du manifest). |
| **Vendoo / List Perfectly** (multi-plateformes, US) | « Stale listings » : alerte quand une annonce vieillit (seuil réglable), délister / relister en masse, inventaire filtrable, export CSV, marques et catégories les plus vendues, profit si coût saisi, « Issue Finder » (écarts entre catalogue et annonces) | **Fait en v0.9** : annonces endormies à seuil réglable, sélection en masse et lot de republication, marques, CSV. |
| **Extensions Chrome** (VinDrop, Peak2List, Revendly…) | Republication automatique, transfert vers Vinted, connexion par lecture du cookie de session | Plusieurs articles attribuent les suspensions de compte à la **republication en boucle automatisée**. On garde donc les brouillons, les délais et les limites par jour. Le cookie n'est jamais lu ni envoyé ailleurs. |

Sources : [VintedCRM](https://vintedcrm.com/fonctionnalites/), [avis VintedCRM](https://friptadium.com/blogs/actualites/vintedcrm-avis-prix-alternatives), [Vintalyze](https://friptadium.com/blogs/actualites/vintalyze-avis-prix-outil-vinted), [Vinteer](https://friptadium.com/blogs/actualites/vinteer-avis-prix-crm-vinted), [Vendoo, 7 fonctions](https://blog.vendoo.co/7-vendoo-features-every-reseller-should-be-using), [Vendoo analytics](https://vendoo.co/reselling-analytics), [List Perfectly](https://listperfectly.com/?p=1782). Les prix et les promesses commerciales ont été relevés tels qu'annoncés par les éditeurs ou leurs blogs ; ils n'ont pas été vérifiés.

## Fait dans la v0.9.0

- 💤 **Annonces endormies** (seuil 7 à 30 jours, 2 favoris au plus), filtre, pastille et tri par âge.
- **Vues et favoris gagnés** depuis la veille, par annonce et au total, avec une mini-courbe des vues.
- **Republication en lot depuis le panel** : sélection, « + Endormies », mêmes réglages et garde-fous que sur le profil, suivi en direct avec Pause, Reprendre et Arrêter.
- **Statistiques par marque** (nombre, valeur, vues et favoris moyens), avec filtre au clic.
- **Design** : mode sombre, menu « Outils », mode « Gestion » qui allège les cartes, survol, focus clavier, raccourcis `/` et `Échap`, vignette de secours.

## Prochaines idées, par ordre d'intérêt

### Sans nouvelle requête (on peut les faire tout de suite)
1. **Score de visibilité** : vues par jour depuis la mise en ligne connue, comparées à la médiane de la même marque. Le tri « annonces qui sous-performent » serait plus fin que le seul critère d'âge.
2. **Rappel quotidien** (`chrome.alarms` + notification) : « 5 annonces endormies, en relancer 3 aujourd'hui ? ». Un clic ouvre le panel pré-filtré. Jamais de lancement automatique.
3. **Prix ronds et prix psychologiques** : signaler 20,00 € quand 19 € convertirait peut-être mieux. C'est une simple aide visuelle, sans promesse.
4. **Photos** : alerte sur les annonces avec une seule photo (le panel connaît `photoCount`).
5. **Titre** : alerte sur les titres trop courts ou sans marque ni taille (pour les vêtements), avec des règles transparentes.
6. **Vue « Tableau »** : un vrai tableau triable par colonne (prix, vues, favoris, âge, coût, écart), avec modification du coût en ligne.
7. **Historique des lectures** : la courbe vues/favoris détaillée sur 45 jours, à partir de `vp_snaps`.
8. **Étiquettes** perso (« à baisser », « lot ») stockées localement et filtrables.

### Qui demandent une capture HAR (à faire faire par le propriétaire)
1. **Ventes réelles** : la liste des commandes/ventes, avec prix encaissé, frais et date. C'est la base de la marge vraie, des objectifs mensuels et du temps avant vente. HAR de la page « Mes commandes » ou « Ventes ».
2. **Baisse de prix en masse** : modifier le prix d'une annonce. HAR de la modification d'un prix.
3. **Publication d'un brouillon** : pour proposer « publier » après relecture, toujours avec un clic humain par lot.
4. **Leboncoin** : HAR de « Mes annonces » puis HAR d'un dépôt d'annonce (voir AGENTS.md, feuille de route).
5. **Offres aux favoris** : l'endpoint officiel `POST /api/v2/offers/request_options` est déjà relevé. Il manque l'envoi de l'offre. Toujours en manuel, une annonce à la fois.

### À ne pas faire
- Republication en boucle sans délai ni limite, ou « bump » automatique toutes les X heures.
- Messages automatiques en masse aux favoris (spam).
- Lecture ou envoi du cookie de session vers un serveur, quel qu'il soit.
