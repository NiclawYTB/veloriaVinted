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
1. **Score de visibilité** : réalisé dans l’onglet Analyse. Vues par jour depuis la première observation locale ou la dernière republication connue, comparées à la médiane de la même marque ; au moins 3 annonces comparables et 3 jours d’observation sont exigés. Aucun score si l’échantillon est insuffisant. Il ne s’agit ni d’une date officielle de mise en ligne ni d’une probabilité de vente.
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
4. **Leboncoin** (préparation et suivi faits en v1.29.0, sans requête) — pour lire les annonces du compte : HAR de « Mes annonces » puis HAR d'un dépôt d'annonce (voir AGENTS.md, feuille de route).
5. **Offres aux favoris** : l'endpoint officiel `POST /api/v2/offers/request_options` est déjà relevé. Il manque l'envoi de l'offre. Toujours en manuel, une annonce à la fois.

### À ne pas faire
- Republication en boucle sans délai ni limite, ou « bump » automatique toutes les X heures.
- Messages automatiques en masse aux favoris (spam).
- Lecture ou envoi du cookie de session vers un serveur, quel qu'il soit.


## Nouvelles idées issues de Bleam et Kavis (16/12/2026)

Les outils présentés mettent en avant la préparation d'annonces à partir de photos, la rédaction assistée, l'OCR, l'aide au prix et l'assistance commerciale. Les pistes ci-dessous ont été comparées à AGENTS.md : elles détaillent des besoins encore insuffisamment spécifiés, sans remplacer les idées existantes.

1. **Import groupé et regroupement intelligent des photos** : proposer des groupes de photos par article avec validation, fusion et séparation manuelles. Traitement local par défaut.
2. **Assistant de rédaction multimodal** : préparer les champs d'une annonce à partir des photos et des informations confirmées, avec signalement des incertitudes et validation de chaque champ.
3. **OCR des étiquettes et des mesures** : lire les informations réellement visibles, afficher la confiance et permettre la correction ; aucune donnée illisible ne doit être devinée.
4. **Aide à l'inspection visuelle** : attirer l'attention sur des défauts potentiels à vérifier sans déclarer automatiquement l'état de l'article ni retoucher les défauts.
5. **Score de complétude d'annonce** : grille transparente évaluant photos, titre, description, informations utiles et prix ; ne pas le présenter comme une probabilité de vente.
6. **Simulateur de négociation** : calculer un prix plancher à partir des coûts et frais confirmés, puis préparer des réponses personnalisables à copier manuellement.
7. **Analyse du parcours d'une annonce** : interpréter les snapshots de vues, favoris, prix et ancienneté avec des recommandations prudentes, sans prétendre mesurer les ventes non observées.
8. **Atelier multi-annonces** : orchestrer la préparation locale de plusieurs fiches, de l'import photo à la checklist finale, sans publication automatique.

### Ordre de réalisation suggéré

- **Premier lot** : score de complétude (données déjà disponibles) et simulateur de négociation (réutilise coûts, stock et prix plancher).
- **Deuxième lot** : atelier de préparation et assistant de rédaction, après choix d'une solution IA et analyse de confidentialité/coûts.
- **Troisième lot** : import photo groupé, OCR et inspection visuelle, après prototype sur un jeu de photos de test et mesure de fiabilité.
- **À compléter avec** : analyse des snapshots, qui dépend de la couverture et de la qualité des observations existantes.

### Conditions de validation

- Vérifier les règles des plateformes et les PR ouvertes avant toute implémentation.
- Préférer le traitement local ; toute API IA externe doit être optionnelle, clairement annoncée et soumise au consentement.
- Ne pas inclure de photos privées ou données de compte dans les tests ou le dépôt public.
- Toute sortie IA/OCR est une suggestion à vérifier ; aucune caractéristique factuelle ne doit être inventée.
- Garder la préparation en brouillon distincte de toute publication ou action distante.
