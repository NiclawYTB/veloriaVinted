# Vinted Relist

Extension Opera/Chrome (Manifest V3) pour republier ses annonces Vinted, une ou plusieurs à la fois.
Chaque annonce devient un **brouillon complet** : toutes les photos (légèrement retraitées), catégorie,
marque, taille, état, plateforme, couleurs, colis, prix, description. **C'est toi qui publies.**

![Accueil : tableau de bord](docs/4-panel.png)

![Onglet Annonces](docs/7-panel-annonces.png)

![Panel en mode sombre](docs/5-panel-sombre.png)

![Sélection sur le profil](docs/2-selection.png)

## Installation

1. `opera://extensions` → activer le **mode développeur** → **Charger l'extension non empaquetée** → dossier `D:\repuVinted`.
2. Après une mise à jour du code : bouton ↻ de l'extension, puis recharger l'onglet Vinted.

## Utilisation

| Où | Quoi |
|---|---|
| **Icône de l'extension** | Ouvre le **panel « Mes annonces »** (v0.9.0) : toutes tes annonces Vinted (en ligne, brouillons, réservées, vendues), chiffres clés (valeur en ligne, vues, favoris), recherche, filtres, tri, grille ou liste, liens **Voir** et **Modifier / ↻**. La lecture se fait avec ta session, dans un onglet Vinted déjà ouvert ou, sinon, dans un onglet épinglé en arrière-plan. La dernière lecture est gardée : réouverture instantanée, relecture automatique après 30 min ou avec **Actualiser**. Tu peux aussi saisir le prix d'achat de chaque article (stocké localement), voir l'écart estimé avec le prix affiché et exporter l'inventaire en CSV, sauvegarder/restaurer les prix d'achat en JSON, gérer les SKU, les quantités et les emplacements de stock, puis exporter le stock en CSV. Le prix d’achat suit l’annonce quand tu la republies. Leboncoin : prochaine étape. |
| Page d'une de tes annonces, ou sa page « Modifier » | **↻ Republier** (en bas à droite) : l'onglet ouvre la page Modifier, crée le brouillon puis l'ouvre. |
| Ton profil | **↻ Republier** (en bas à droite) → touche les annonces à republier → **Continuer** → formulaire → **Lancer**. Les brouillons et les annonces vendues ou réservées ne sont pas sélectionnables. |
| Pendant un lot | Panneau de suivi sur ton profil (pastille sur les autres pages) : avancement, compte à rebours, **Pause / Reprendre / Arrêter**. Badge sur l'icône de l'extension, notification à la fin ou en cas de pause. |
| Après publication | **Supprimer l'ancienne** : depuis la nouvelle annonce en ligne, ou depuis le panneau du profil. Refusé tant que la nouvelle est encore un brouillon. |

Réglages du formulaire (mémorisés) :

- **délai** aléatoire entre deux republications, de 1 à 240 min (3 à 7 min par défaut) ;
- **limite par jour**, 50 au plus (8 par défaut) ;
- **plage horaire** facultative (les plages de nuit sont gérées) ;
- **ordre aléatoire** ;
- **validation manuelle facultative** : mettre le lot en pause après chaque brouillon réussi, vérifier le résultat, puis cliquer sur « Reprendre » ;
- **supprimer l’ancienne annonce dès que la nouvelle est en ligne** : faite dès que l’extension voit la nouvelle publiée (page de l’annonce, ton profil ou actualisation du panel), jamais sur une annonce vendue ou réservée ;
- **mode** : brouillons seulement (voir « Limites »).

![Formulaire](docs/3-formulaire.png)

## Le panel en détail (v1.30.0)

**✨ Couverture studio IA** (fenêtre Republier, case à cocher) : la photo de couverture est refaite par l’IA avec **ta clé Replicate** : fond blanc, gris clair, bois clair, ou pour les vêtements **mannequin invisible, buste, mannequin complet, cintre, à plat sur tapis**. Qualité Standard (Kontext Pro) ou Max (Kontext Max, détails plus fins), option **Netteté +** (recraft-crisp-upscale) et consigne perso ; tes réglages sont retenus. Dans l’aperçu : **↻ Refaire** (nouvelle génération si le résultat ne va pas) et **⬇ Télécharger** (pour réutiliser l’image ailleurs) ; un compteur 📊 affiche les générations du mois. Sur chaque carte, **✨ Studio** refait la couverture avec tes derniers réglages, juste pour la voir et la télécharger, sans republier. Pour les **objets** (consoles, jeux, manettes, téléphones…) : fond noir premium, bureau ou plantes. L’extension devine au titre s’il s’agit d’un vêtement, de chaussures ou d’un objet et protège ce qui compte (écran, ports, boutons et rayures d’une console ; semelle et lacets d’une basket) ; un mannequin demandé pour un objet devient un fond blanc. Les consignes suivent les conseils officiels de FLUX Kontext : l’article est nommé par le titre de l’annonce, et tout ce qui ne doit pas changer (couleurs, logos, étiquettes, défauts) est listé. Tu vois chaque photo **avant/après** et tu gardes seulement celles où l’article est identique ; la couverture gardée passe en tête du brouillon et **toutes les vraies photos restent derrière**. La clé reste sur ce PC (jamais dans la sauvegarde). Vinted demande des photos fidèles : vérifie bien chaque image.

**Doublons et refus** : si une nouvelle version est en ligne (publiée à la main sur Vinted) alors que l’ancienne l’est encore, la liste propose **« Supprimer l’ancienne »** (sur clic, après confirmation ; jamais une vendue ou réservée) ou **« Garder »**. **« Tout accepter »** publie tous les brouillons un par un (une seule confirmation, arrêt à la première erreur ou sur « Arrêter »). Si Vinted refuse une action (403), un bandeau l’explique : captcha à résoudre, ou protection du site changée (faire à la main et envoyer une nouvelle capture HAR). Rien n’est retenté tout seul.

**Brouillons à valider** (en haut du panel) : chaque brouillon créé par une republication, avec « Vérifier ↗ » (ouvre le brouillon sur Vinted) et **« Accepter »**. Accepter publie le brouillon en arrière-plan puis, une fois la publication confirmée par Vinted, supprime définitivement l'ancienne annonce (jamais si elle est vendue ou réservée). Une confirmation est demandée, une publication à la fois, et rien n'est publié sans ton clic.

Refonte visuelle (v1.1.0) : interface type tableau de bord, système de design unifié (couleurs, espacements, rayons, ombres en variables), mode sombre sur toutes les sections, focus clavier visible et contrastes renforcés.

| Fonction | Ce qu'elle fait |
|---|---|
| **Mon activité** (Accueil) | Cases « Je suis en micro-entreprise » (onglet Dépenses, résultat net après dépenses, partie Dépenses du rapport), « J’achète auprès de fournisseurs » (Approvisionnement), « Je suis mes acheteurs » (Acheteurs), « Centre de contrôle » (Opérations). Décochées, ces rubriques sont masquées, rien n’est effacé. Par défaut : l’essentiel Vinted seulement (un module qui contient déjà des données reste affiché tant qu’il n’est pas réglé). |
| **Onglets** | Une rubrique à la fois : 🏠 **Accueil** · 📦 **Annonces** · 📊 **Analyse** · 🎯 **Opérations** · 💶 **Ventes** · 👥 **Acheteurs** · 🧾 **Dépenses** · 🚚 **Approvisionnement** · 🏷️ **Prix**. Flèches ← → pour passer d'un onglet à l'autre. Le panel s'ouvre sur l'Accueil. |
| **🏠 Accueil** | Tableau de bord : **Ce mois-ci** (ventes, encaissé, bénéfice des ventes, résultat net après dépenses, barres d'objectifs, raccourcis « + Noter une vente / dépense ») ; **À faire** (réservées à expédier, colis à expédier, endormies, brouillons, fiches à compléter, annonces sans prix d'achat, stock à 0, ventes en attente de versement, ventes au bénéfice inconnu) : un clic ouvre le bon onglet avec le bon filtre ; **Évolution des annonces** (courbes vues / favoris sur les 45 dernières lectures) ; puis les chiffres des annonces Vinted. « Personnaliser l’accueil » affiche ou masque chaque bloc, chaque **ligne « À faire »** et chaque **chiffre** (mois et annonces) ; mémorisé, « Tout réafficher » remet tout. Si seules des lignes masquées ont quelque chose à traiter, l’Accueil le dit au lieu d’annoncer que tout est à jour. |
| **🎯 Opérations** | Centre de contrôle des interventions : annonces à vérifier/photographier, annonces anciennes, vues sans nouveaux favoris (uniquement si deux relevés existent), prix à réexaminer d'après une estimation enregistrée, incohérences de stock et ventes à suivre. Priorités, tâches manuelles, clôture et historique. Les signaux reposent sur les données locales disponibles ; aucune statistique ou référence de marché n'est inventée. Marquer une tâche comme terminée ne modifie jamais Vinted. |
| **📊 Analyse** | Classements des annonces par vues et favoris, évolution sur 7 / 14 / 30 jours à partir des lectures réelles, signaux (faible progression, vues sans nouveaux favoris, favoris sans vente enregistrée). **Indice de visibilité** : vues quotidiennes comparées à la médiane de la même marque, avec au moins 3 annonces comparables et 3 jours d’observation. L’âge est calculé depuis la première observation locale ou la dernière republication connue, jamais présenté comme la date officielle de mise en ligne. Aucun score n’est attribué si les données sont insuffisantes. |
| **Chiffres** | En ligne, valeur, vues et favoris avec l'**écart depuis la veille** (+60) et une mini-courbe des vues sur les dernières lectures (une photo par jour, 45 jours, gardée dans le navigateur). |
| **💤 Endormies** | Annonces en ligne depuis au moins 14 jours (réglable : 7 à 30 j, menu **Outils**) avec 2 favoris ou moins. L'âge part de la dernière republication faite par l'extension, sinon du premier jour où le panel a vu l'annonce (Vinted ne donne pas la date de mise en ligne). Pastille orange sur la carte, filtre dédié, tri « En ligne depuis le plus longtemps ». |
| **Vues gagnées** | Sur chaque carte, +N vues / +N favoris depuis la lecture d'au moins 20 h avant. Tri « Plus de vues gagnées ». |
| **Republier depuis le panel** | **Sélectionner** (ou survoler une carte) → cocher les annonces en ligne, ou **+ Endormies** → **Republier…** → mêmes réglages que le formulaire du profil (délai, limite par jour, plage horaire, ordre aléatoire, **supprimer l'ancienne dès que la nouvelle est en ligne**, coché par défaut) → **Lancer**. Le lot tourne dans l'onglet de travail habituel, avec tous les garde-fous ci-dessous. Bandeau d'avancement dans le panel avec **Pause / Reprendre / Arrêter**. 50 annonces au plus. |
| **Par marque** | Nombre d'annonces en ligne, valeur, vues et favoris moyens par marque ; un clic filtre la liste. |
| **Gestion** | Bouton qui affiche sur les cartes, dans un bloc séparé et toujours dans le même ordre : prix d'achat et écart, Estimer, stock (SKU, quantité, emplacement), étiquette privée et liste de contrôle. En vue liste, ce bloc passe sur une 2e ligne. Caché par défaut pour garder des cartes lisibles. |
| **Estimer** | En mode Gestion, sous le prix d'achat et l'écart : bouton **Estimer**. Reprend l'estimateur de l'appli Cote (marque, modèle, type, état ; prix ramenés au même état ; prix aberrants écartés) et compare l'annonce à **tes autres annonces et tes ventes** du même article. Affiche l'estimation, le prix pour vendre vite et le prix si tu peux attendre, la confiance, le nombre de comparables et l'écart avec ton prix. S'il y a moins de 3 comparables, il le dit au lieu d'inventer un prix. Le lien « Comparer sur Vinted ↗ » ouvre la recherche Vinted de l'article : c'est toi qui l'ouvres, l'extension n'envoie aucune requête. |
| **Journal des mouvements de stock** | Dans Annonces → Gestion : achats, ventes, retours, pertes, articles endommagés, corrections et ajustements exceptionnels, avec date, motif et quantités avant / après. Le stock existant devient un solde de départ, sans historique inventé. Aucune annonce Vinted ne crée de mouvement automatiquement. |
| **Étiquettes privées** | En mode Gestion : « À photographier », « À vérifier », « À baisser », « À vendre en lot », « Prioritaire », puis filtre par étiquette. Jamais envoyées à Vinted. |
| **Liste de contrôle** | En mode Gestion, sur chaque annonce en ligne ou brouillon : « Préparation 5/9 ». Points vérifiés automatiquement (au moins 3 photos, prix, marque, état ; prix d'achat et emplacement) et points à cocher toi-même (description relue, défauts vérifiés, mesures indiquées). Rien n'est modifié sur Vinted. |
| **Outils ▾** | Exports CSV (inventaire, stock), sauvegarde / import des prix d'achat, **sauvegarde complète**, réglage « Endormie après » et **rappel quotidien**. |
| **Rappel quotidien** | Activation et heure dans Outils. Une notification au plus une fois par jour s'il y a des annonces endormies dans la dernière lecture complète ; un clic ouvre le panel. Aucune republication n'est lancée. |
| **Ventes** | Historique manuel des ventes : coût d’achat figé, réduction, frais, bénéfice, marge et ROI si les données sont complètes, bénéfice coloré. Deux suivis indépendants : **versement** (vente conclue → paiement en attente → versement reçu ; montant de vente distinct du montant versé, frais constatés, date et référence du paiement) et **après-vente** (annulation, retour demandé / reçu, remboursement en attente / effectué, dossier clôturé, avec historique daté). Le chiffre d'affaires ne compte que l'argent reçu, moins les remboursements effectués ; un remboursement ne porte que sur un versement reçu ; les ventes annulées sont exclues. Remise en stock après réception confirmée d'un retour, une seule fois. Rapprochement : versements en attente, écarts vente / versé, encaissements de la période. Recherche, filtres (date, versement, après-vente, **catégorie**), **Exporter CSV**. La liste, le rapprochement et l’export suivent les mêmes filtres ; un rappel « N ventes affichées sur M » reste visible avec « Effacer les filtres ». La catégorie se note à la vente (proposée d’après ta catégorie privée de l’annonce) et se corrige ensuite dans « Rapprocher / modifier le versement ». |
| **📦 Vente en lot** | Dans l’onglet Ventes : plusieurs articles vendus avec un seul paiement (annonces du panel ou articles hors annonces). Le montant, le versement, la réduction, les frais et le port sont répartis en **parts égales** ou **proportionnellement au prix de chaque article** ; aperçu avant enregistrement et **total de contrôle** égal à la transaction au centime près. Chaque article garde son propre coût d’achat et devient une vente normale (il compte donc pour une vente dans les statistiques et objectifs). Un lot en attente se solde en une fois avec le total versé ; s’il a été modifié entre-temps (article supprimé, annulé ou déjà versé), complète les articles un par un. Le stock n’est pas modifié. |
| **🚚 À expédier** | Dans l’onglet Ventes : ajoute une vente (ou toutes celles en attente de versement) pour suivre son envoi : emballé, étiquette collée, date limite, numéro de suivi, puis « Colis déposé ». Un lot forme un seul colis. Tri par date limite, avec les retards signalés, et rappel dans « À faire ». Tout est saisi à la main : aucune adresse, aucune étiquette et aucun suivi ne sont récupérés, et rien n’est modifié sur Vinted. |
| **👥 CRM acheteurs** | Fiches créées manuellement à partir d’un pseudonyme ou identifiant, notes privées, association manuelle aux ventes existantes, historique des transactions et journal d’interactions datées. Indicateurs : acheteurs distincts, récurrents, chiffre d’affaires encaissé connu et intervalle moyen entre achats ; évolution mensuelle des acheteurs ayant fait au moins deux achats dans le mois. Recherche, filtres et export CSV protégé contre les formules. Supprimer une fiche détache les ventes sans supprimer l’historique des ventes. Aucune adresse, aucun téléphone, aucune récupération automatique et aucun message envoyé. Données locales uniquement. |
| **Temps avant vente** | Saisie facultative de la date de mise en ligne et de la catégorie. Moyenne, médiane, durée minimale/maximale et statistiques par catégorie ; les ventes sans date connue sont exclues et signalées. |
| **Objectifs mensuels** | Cibles de ventes, de chiffre d’affaires encaissé et de bénéfice connu. Cartes par objectif (valeur, cible, restant ou dépassement), comparaison avec le mois précédent, historique des 12 derniers mois, meilleur mois. Tant qu'un versement du mois n'est pas confirmé, la progression du chiffre d'affaires est indiquée comme incomplète. |
| **Dépenses** | Onglet Dépenses : emballages, envois, déplacements, matériel, abonnements et achats d'articles à revendre. Par mois : total, fonctionnement, achats de stock et **résultat net** = bénéfice connu des ventes − dépenses de fonctionnement. Filtres et export CSV de ce qui est affiché. Ce n'est pas un logiciel comptable. |
| **🚚 Approvisionnement** | Fiches fournisseurs (coordonnées, notes privées), historique des lots, association des articles du stock à une source, dépenses par fournisseur, bénéfices réels attribués via les ventes et ROI lorsque les données sont suffisantes. Réutilise les prix d’achat, le stock et les ventes existants ; aucune double saisie du coût unitaire. Export CSV. Données locales uniquement. |
| **🏷️ Prix** | Plancher de vente après réduction, prix affiché minimum et prix conseillé selon coût, frais, marge et réduction. Négociation : offre reçue, contre-proposition, prix idéal et prix minimum avec bénéfice, marge et ROI ; historique supprimable des 50 dernières simulations par article. Comparaison avec les montants réellement encaissés sur le même article ou SKU. Aucune cote de marché inventée. |
| **Sauvegarde complète** | « Tout sauvegarder » télécharge un fichier JSON : prix d'achat, stock, journal des mouvements, fournisseurs et lots d’approvisionnement, ventes, fiches acheteurs et journal CRM, objectifs, dépenses, liste de contrôle, assistant de prix, centre de contrôle (tâches et historique), étiquettes et catégories privées, suggestions de l'IA, rappel, préférences et historique des vues. Aperçu avant restauration et « Annuler le dernier import ». Ni tes annonces ni tes identifiants Vinted ne sont dans le fichier. |
| **📄 Rapport du mois** | Bouton dans « Ce mois-ci » de l'Accueil : page imprimable (ou en PDF via l'impression) avec ventes, encaissé, bénéfice connu, résultat net, comparaison au mois précédent, dépenses par catégorie, objectifs, meilleures ventes, détail des ventes et annonces en ligne. Choix du mois, **Exporter CSV** (formules neutralisées). Les ventes annulées sont exclues. Rien n'est envoyé. |
| **🤖 IA (Claude, ChatGPT)** | **Outils → Exporter pour une IA…** télécharge (ou copie) un fichier `.md` avec **toutes tes annonces** (titre, marque, taille, état, statut, prix, vues, favoris, photos, ancienneté, endormie, et si tu veux ton prix d'achat) **et les consignes** : tu l'envoies toi-même à Claude ou ChatGPT, qui fait un bilan et propose pour chaque annonce un meilleur titre, un prix et éventuellement une description. Tu colles sa réponse dans **Outils → Importer les suggestions…** : un encadré **💡 Suggestion IA** apparaît sur les cartes (conseil, titre, prix actuel → proposé, boutons Copier, Ignorer). À la **republication**, la case « Mettre les suggestions de l'IA dans les nouveaux brouillons » remplace titre, description et prix dans le **nouveau brouillon** ; tout le reste vient de l'annonce. Rien n'est publié ni modifié sur Vinted sans toi, et l'extension n'envoie rien à une IA. La description actuelle n'est pas dans l'export (le panel ne la lit pas). |
| **Cartes** | Clique sur le **titre** pour ouvrir l'annonce sur Vinted ; **↻ Republier** ouvre la fenêtre Republier pour cette annonce seule ; **Modifier ↗** ouvre sa page Modifier sur Vinted. Photos carrées pour voir plus d'annonces d'un coup. |
| **Mode sombre** | 🌙 / ☀️, mémorisé ; suit le réglage du système au premier lancement. |
| **Clavier** | `/` pour chercher, `Échap` pour quitter la sélection. |

![Lot depuis le panel](docs/6-panel-lot.png)

![Rapport du mois](docs/9-rapport.png)

Idées et pistes étudiées : [docs/IDEES.md](docs/IDEES.md).

### Leboncoin (v1.29.0)

Veloria **prépare**, tu **déposes**. Aucune requête n’est faite vers Leboncoin et rien n’est lu sur ton compte Leboncoin.

1. **Préparer** — onglet « 🟠 Leboncoin » ou bouton « → Leboncoin » d’une carte. La description et les photos sont lues sur la page « Modifier » de ton annonce Vinted (un onglet en arrière-plan, un seul essai, refermé aussitôt). Prix calculé avec ta marge et ton arrondi, hashtags retirés, texte de fin ajouté. Tout est modifiable ; une alerte apparaît si le texte cite Vinted.
2. **Déposer** — « Ouvrir Leboncoin » ouvre la page de dépôt officielle avec un petit volet : clique dans un champ, puis « Insérer » (ou « Copier »). « Ajouter les photos » les donne au formulaire en JPEG. Le volet ne clique sur aucun bouton du site.
3. **Suivre** — « J’ai déposé l’annonce » la note en ligne. Tu peux coller son lien. Veloria signale : vendue sur un site mais encore en ligne sur l’autre (**double vente**, aussi dans « À faire »), réservée, introuvable, ou prix Vinted changé. Le suivi continue après une republication sur Vinted. « Vendue ici » préremplit la vente, à vérifier avant d’enregistrer.

Limites : Veloria ne sait pas si une annonce est vraiment en ligne sur Leboncoin, il se fie à ce que tu notes. La catégorie, l’état et la livraison se choisissent sur Leboncoin.

### Pack revendeur (v1.30.0)

**🏷️ Prix → Avant d'acheter** : tu hésites devant un article (brocante, Leboncoin, Vinted) ? Tape son nom, le prix demandé et le prix de revente visé, plus le port, la remise en état, les frais de revente et la quantité si besoin. Tu vois aussitôt le bénéfice estimé, le ROI, le prix d'achat maximum pour tenir ton objectif (bénéfice et/ou ROI minimum, gardé en mémoire) et un verdict : « Bon achat », « Négocie à X € ou moins » ou « Laisse tomber », avec la règle qui bloque. Le panel montre tes ventes passées et tes annonces actuelles ressemblantes (médiane, nombre de cas, délai et bénéfice s'ils sont connus) ; un bouton reprend la médiane, jamais tout seul. « Mes trouvailles » garde les articles repérés : À décider, Acheté (avec le prix réellement payé) ou Laissé. Aucune requête : tout vient de ce que tu saisis et de tes données locales.

**Prix à revoir** (onglet 🏷️ Prix) : à chaque lecture de tes annonces, Veloria note localement les changements de prix. Quand une annonce est en ligne depuis trop longtemps sans vente (21 jours par défaut), elle entre dans une liste, la plus en retard d'abord, avec un prix proposé et la raison : petite baisse si elle a beaucoup de favoris, baisse plus franche (et photo/titre à revoir) si personne ne l'a vue. Jamais sous ton prix d'achat plus ta marge minimale, ni sous le plancher que tu fixes ; prix d'achat inconnu = avertissement visible. Tu peux ouvrir la page Modifier, copier le prix, revoir plus tard (7, 14 ou 30 jours) ou laisser ce prix. Dès que la lecture suivante montre un nouveau prix, l'annonce sort de la liste et le délai repart. Rien n'est modifié sur Vinted. Une ligne « À faire » de l'Accueil donne le nombre d'annonces à revoir.

**💬 Messages** : des modèles de réponses prêts à copier pour Vinted et Leboncoin (offre trop basse, dernier prix, lot, délai d’envoi, colis en retard, paiement hors du site…). Choisis une annonce, tape l’offre reçue : l’aperçu se remplit, avec l’écart en %, ton bénéfice estimé (si le prix d’achat est noté) et une contre-offre possible selon tes règles. Chaque modèle se modifie, se duplique, se supprime et peut retrouver son texte d’origine ; tu peux créer les tiens et mettre des favoris. Un message incomplet n’est pas copié. En dessous, le journal des offres : statut, statistiques avec le nombre de cas, filtres et export CSV. Veloria n’envoie rien, ne relance personne et ne lit pas ta messagerie.

**💰 Argent (onglet Analyse) et plateforme des ventes.** Chaque vente peut noter sa plateforme : Vinted, Leboncoin, Autre, ou « Non précisée ». Elle se choisit dans le formulaire, la vente en lot et la modification d'une vente ; elle se filtre dans l'historique et sort en dernière colonne du CSV. Pour les anciennes ventes, Veloria pose la question une fois pour toutes (« Ces N ventes sans plateforme viennent de Vinted ? ») : rien ne change sans ton clic, et c'est annulable. Le bloc « Argent » compare Vinted et Leboncoin (ventes, encaissé, bénéfice moyen, marge, délai médian, chacun avec son nombre de cas), montre l'argent bloqué dans ton stock et sa part endormie, puis l'argent entré et sorti sur la période, avec des barres par mois. Aucun gagnant n'est annoncé sous 5 ventes au bénéfice connu de chaque côté. Ce qui manque est marqué « Partiel » ou « Inconnu », avec la raison.

**Diagnostic** (menu Outils → Aide → « Diagnostic… ») : une fenêtre qui montre l'état de l'extension (version, navigateur, dernière lecture Vinted, dernière sauvegarde complète avec un rappel après 30 jours, refus récents, lot en cours), la place prise par chaque type de données, et les problèmes repérés dans tes données : ventes en double, datées dans le futur, illisibles ou sans coût, SKU en double, stock à 0 sur une annonce en ligne, coût supérieur au prix affiché, annonces identiques, données d'une annonce disparue. Chaque problème a un bouton vers le bon onglet et peut être ignoré. Rien n'est corrigé ni supprimé tout seul. « Vider ce qui ne sert plus » n'efface que les couvertures studio IA qu'aucun lot n'attend, après un aperçu. Un rapport à copier ou télécharger (aperçu avant) aide à demander de l'aide, sans titre, prix, numéro d'annonce, pseudo, lien ni note.

<details><summary>Limites de ces modules</summary>

- Rapprochement par mots du titre : un titre mal écrit est manqué, un titre ambigu peut être compté. Les cas retenus sont affichés pour vérifier.
- Pas de prix du marché : seulement ses ventes et ses annonces. Une vente sans versement noté est montrée mais pas comptée.
- « Laisse tomber » au lieu de « Négocie » dès qu'il faudrait plus de 50 % de remise : seuil choisi, `DROP_PERCENT`.
- « Acheté » ne crée ni stock, ni prix d'achat, ni dépense.
- L'aperçu d'import affiche « 2 » pour cette section (objectif + liste), pas le nombre de trouvailles : `count()` de `backup-lib.js` compte les clés.
- 2 000 trouvailles au plus.
- L'historique commence à la première lecture après la mise à jour : « premier prix observé », pas prix de départ. Les changements faits entre deux lectures ne sont pas vus.
- Vinted ne donne pas la date de mise en ligne : l'âge vient de `vp_seen` (« au moins N jours ») ou de la date de republication connue de l'extension (création du brouillon, pas sa publication).
- Tout changement de prix observé, hausse comprise, fait repartir le délai.
- Les propositions suivent des règles simples et tes seules données : ni prix de marché, ni promesse de vente. Valeurs par défaut choisies à la main, à ajuster.
- Une annonce absente seulement d'une lecture partielle, ou sans date connue, n'est pas listée (le nombre sans date est affiché).
- Une republication faite sans l'extension ne peut pas être reliée à l'ancienne annonce.
- Le plancher ne se saisit que sur une annonce de la liste (ou « Déjà au plancher »).
- Jamais de proposition sous 1 €, ni de baisse de plus de la moitié d'un coup (garde-fous du module, pas des règles Vinted).
- Un nom complet ou une adresse écrits dans « Pseudo » ou « Note » ne sont pas détectés : seule une phrase le rappelle.
- Bénéfice estimé = montant − prix d’achat, sans emballage ni autres frais.
- Une offre n’est liée à une annonce que par le bouton « Noter cette offre » ou si le titre tapé est exactement celui d’une seule annonce.
- Quand une offre passe à « Acceptée » depuis la liste, le prix conclu est prérempli (contre-offre si le statut était « Contre-offre », sinon l’offre) : à corriger si besoin.
- Prix Leboncoin connu seulement s’il est noté dans l’onglet Leboncoin ; sinon le prix Vinted est affiché avec un avertissement.
- L'argent bloqué ne voit que les annonces de la dernière lecture Vinted : un article jamais mis sur Vinted n'y est pas.
- Une republication faite à la main, hors extension, ou sortie des 200 derniers `vr_drafts`, n'est pas reconnue : l'objet peut compter deux fois si les deux annonces sont encore là.
- Le prix d'achat est pris comme un prix à l'unité, multiplié par la quantité en stock.
- Avec une quantité supérieure à 1, le stock noté fait foi : une vente ne le diminue pas toute seule.
- Le solde ne contient que les dépenses notées ; les frais et ports saisis sur les ventes sont signalés, pas déduits.
- Un lot compte pour autant de ventes que d'articles.
- Le seuil de 5 ventes évite les conclusions hâtives, ce n'est pas une preuve statistique.
- La date de sauvegarde n'est connue qu'à partir de cette version, et veut dire « téléchargement lancé » : Chrome ne dit pas si le fichier a été gardé.
- Annonce disparue : la chaîne des republications vient de `vr_drafts` (200) et `vr_history` (500), qui ne sont pas dans la sauvegarde. Après une réinstallation, une ancienne republication peut passer pour disparue.
- Au-delà de 1 180 annonces lues, la lecture est traitée comme peut-être incomplète (plafond de 60 pages du panel).
- Les erreurs du service worker, de vinted.fr et de `report.html` ne sont pas capturées, seulement celles de `panel.html`.
- Expurgation volontairement large : un message peut devenir peu lisible. Le type, le fichier et la ligne restent.
- « Ignorer » porte sur un type de problème, pas sur un cas précis ; son nombre reste visible dans « Problèmes ignorés ».
- Coût comparé au prix seulement pour les annonces en euros.

</details>

## Garde-fous

- **Rien n'est publié automatiquement.**
- **Un seul lot à la fois.** Une annonce est traitée dans un onglet précis (l'onglet courant, ou un onglet de travail en arrière-plan pour un lot). Une page « Modifier » ouverte à la main ne déclenche jamais rien : la tâche n'est prise en charge qu'une fois.
- **Le délai est toujours respecté**, y compris au lancement d'un lot juste après une autre republication et à la reprise après une pause.
- **Refus de Vinted (401, 403, 429), captcha, page de blocage, session expirée** : arrêt immédiat sans nouvel essai, lot en pause, notification.
- **Nouvel essai** seulement sur une coupure réseau ou une erreur serveur (5xx). Aucun autre refus n'est renvoyé.
- **Deux échecs de suite** : le lot se met en pause, pour ne pas renvoyer les photos de toutes les annonces vers un refus systématique.
- **Création du brouillon** : un seul essai. Si la réponse se perd, l'annonce est marquée « résultat incertain » et le lot se met en pause pour que tu vérifies. L'information est gardée : une nouvelle tentative te prévient.
- **Navigateur ou extension relancé pendant un lot** : le lot se met en pause et ne repart jamais tout seul. Un onglet n'est réutilisé ou fermé que s'il est encore sur Vinted.
- **Suppression de l'ancienne** : directe seulement si la nouvelle annonce est vue en ligne. Sinon une confirmation prudente est demandée, et c'est refusé si elle est encore en brouillon.
- **Suppression automatique** (option d'un lot lancé depuis le panel) : quand tu publies le brouillon sur Vinted, l'ancienne annonce est supprimée sans clic dès que la nouvelle est **vue en ligne** (sur sa page, ou sur ton profil pour plusieurs à la fois, une toutes les 4 à 10 s). Jamais sur un doute. Un refus ou une réponse inattendue : arrêt, l'ancienne reste, c'est noté sur la ligne « suppression auto non faite » et ce n'est jamais retenté tout seul. La publication du brouillon reste faite par toi.
- **Avertissements** : annonce déjà republiée il y a moins de 14 jours, limite du jour atteinte.

## Architecture

| Fichier | Rôle |
|---|---|
| `lib.js` | Fonctions pures, testées. Lecture du flux Next.js/React Flight de la page Modifier (y compris les lignes `T` des textes ≥ 1024 octets et les lignes JSON), corps du brouillon, politique de nouvel essai, en-têtes, garde-fous, calendrier (délais, plage horaire), machine à états de la file. |
| `background.js` | Service worker, chef d'orchestre. Il gère la file (`chrome.storage`) avec un verrou, programme les annonces suivantes (`chrome.alarms`), gère l'onglet de travail, lit le flux de la page dans le monde MAIN (`chrome.scripting`), télécharge les photos (`*.vinted.net` seulement) et s'occupe des notifications et du badge. À chaque réveil, il remet la file d'aplomb : `chrome.storage.session` lui permet de détecter un redémarrage du navigateur ou un rechargement de l'extension. |
| `content.js` | Interface (boutons, sélection, formulaire, panneaux). Il exécute aussi une annonce dans la page Modifier : lecture, photos retraitées puis envoyées une par une, brouillon, rapport au service worker. |
| `panel.html` / `panel.css` / `panel.js` | Panel « Mes annonces » (page de l'extension). Demande les données au service worker (message `panelFetch`), les garde dans `vp_cache`. N'écrit jamais rien sur Vinted. |
| `panel-lib.js` | Fonctions pures du panel (normalisation d'une annonce, pagination, stats, filtres, tri), testées. |
| `stock-lib.js` / `stock-ui.js` | Gestion locale des SKU, quantités et emplacements ; export CSV du stock. |
| `stock-movements-lib.js` / `stock-movements-ui.js` | Journal local des entrées et sorties (`vp_stock_moves`), contrôles de solde, historique filtrable et mise à jour coordonnée de `vp_stock_records`. |
| `customer-crm-lib.js` / `customer-crm-ui.js` / `customer-crm.css` | CRM local (`vp_customer_crm`) : fiches acheteurs, liens vers les ventes existantes, journal d’interactions, indicateurs et export CSV. Aucun accès à la messagerie. |
| `sales-lib.js` / `sales-ui.js` / `sales-lifecycle-ui.js` | Ventes (`vp_sales`, `vp_sales_goals`) : rentabilité, versements et rapprochement, après-vente (annulation, retour, remboursement, remise en stock), temps avant vente, objectifs, export CSV. |
| `analytics-lib.js` / `analytics-ui.js` | Onglet Analyse : classements, évolution sur 7 / 14 / 30 jours et signaux d'après `vp_snaps` ; catégories privées (`vp_listing_categories`). |
| `listing-tags-lib.js` | Étiquettes privées des annonces (`vp_listing_tags`), fonctions pures testées. |
| `lbc-lib.js` / `lbc-ui.js` | Onglet Leboncoin : prix, texte, photos, suivi et alertes (`lbc_ads`, `lbc_settings`). Calculs purs testés. |
| `lbc-deposit.js` | Volet affiché sur `leboncoin.fr/deposer-une-annonce` : insère sur ton clic, sans aucune requête ni envoi. |
| `sourcing-lib.js`, `sourcing-ui.js`, `sourcing.css` | « Avant d'acheter », en haut de l'onglet Prix (`#sourcing-app`) : bénéfice, ROI, prix d'achat maximum, verdict, cas ressemblants (`vp_sales`, `vp_cache`, lecture seule) et liste « Mes trouvailles » (`vp_sourcing`). Aucune requête. |
| `repricing-lib.js`, `repricing-ui.js`, `repricing.css` | « Prix à revoir » (onglet Prix) : relevé local des prix (`vp_price_log`), règles, planchers et mises de côté (`vp_repricing`), liste triée, ligne « À faire » `repricing`. Se charge après `panel-lib.js` et `lbc-lib.js`, avant `backup-lib.js` et `dashboard-ui.js`. Aucune requête ni écriture sur Vinted. |
| `replies-lib.js`, `replies-ui.js`, `replies.css` | Onglet Messages : modèles à copier, variables, aide à la négociation (`negotiate`) et journal des offres. Aucun envoi, aucune requête. `replies-lib.js` se charge après `lbc-lib.js` et avant `backup-lib.js`. |
| `money-lib.js`, `money-ui.js`, `money.css` | Bloc « Argent » en haut de l'onglet Analyse (`#money-app`) : comparaison des plateformes, argent bloqué, mouvements, évolution. Lecture seule, sauf la période (`vp_money`). |
| `health-lib.js`, `health-log.js`, `health-ui.js`, `health.css` | Fenêtre Diagnostic. `health-log.js` capture les erreurs du panel dans `vp_health` (20, expurgées) et se charge juste après `health-lib.js`, **avant tous les autres scripts** ; `health-lib.js` lit donc les autres libs à l'appel (`dep()`), jamais au chargement. Nouveau contrôle = une entrée dans `ISSUES` (`needs: true` s'il dépend de la liste des annonces) et son calcul dans `analyze()`. |
| `home-lib.js` | Éléments masqués de l’Accueil (`vp_home`) : lignes « À faire » et chiffres, fonctions pures testées. |
| `dashboard-lib.js` / `dashboard-ui.js` | Onglet Accueil : chiffres du mois, liste « À faire », courbes vues / favoris, blocs personnalisables (fonctions pures testées). |
| `nav-ui.js` | Onglets : une rubrique visible à la fois, événements `vp:tab` (rubrique affichée) et `vp:go` (aller à un onglet avec un filtre). |
| `checklist-lib.js` / `checklist-ui.js` | Liste de contrôle de préparation d'annonce : points automatiques et manuels, synthèse, cases cochées stockées dans `vp_checklist`. |
| `expenses-lib.js` / `expenses-ui.js` | Registre local des dépenses (`vp_expenses`) : validation, synthèse par période et catégorie, résultat net, export CSV aux formules neutralisées. |
| `estimate-lib.js` / `estimate-ui.js` / `cote/` | Bouton « Estimer » des cartes. `cote/estim.js` et `cote/brands.js` viennent de l'appli Cote (sans modification), `cote/stats.js` leur fournit les fonctions de texte et de statistiques. Comparables : `vp_cache` et `vp_sales` ; aucune requête, rien n'est stocké. |
| `report.html` / `report-lib.js` / `report-ui.js` | Rapport mensuel : calculs purs testés (réutilise `dashboard-lib`, `sales-lib`, `expenses-lib`), page imprimable et export CSV. |
| `reminders-lib.js` | Réglages du rappel quotidien (`vp_reminder_settings`) et calcul de la prochaine heure locale ; l'alarme et la notification sont dans `background.js`. |
| `backup-lib.js` / `backup-ui.js` | Sauvegarde complète versionnée (`schemaVersion` 1) : export, validation stricte section par section, aperçu, point de restauration (`vp_restore_point`) et annulation. N'exporte jamais `vp_cache` ni les clés `vr_`. |
| `pricing-lib.js` / `pricing-ui.js` | Calculs purs du prix plancher, prix conseillé, marge, fourchette, comparaison avec les ventes réellement encaissées et négociation ; paramètres et historique des estimations locaux (`vp_pricing_settings`, `vp_pricing_history`). |
| `inventory-lib.js` / `inventory-ui.js` | Suivi local des prix d'achat, calcul d'écarts indicatifs, synthèse du coût suivi et export CSV et sauvegarde/restauration JSON versionnée des coûts. Aucune donnée financière n'est envoyée à Vinted ni à un serveur. |
| `inject.js` | Monde MAIN. Recopie les en-têtes des appels `/api/v2` du site et les réponses JSON d'articles (penderie : `can_edit`, `is_draft`, photos en grande taille). |

Déroulé d'une annonce :

```
SW : current = {annonce, onglet}  →  navigation vers /items/{id}/edit
page : getJob (prise en charge unique)  →  flux Next.js  →  N × (photo → POST /photos)
     →  POST /item_upload/drafts  →  jobDone
SW : applyResult  →  suivante après le délai | pause | fin
```

## Requêtes Vinted utilisées (aucune n'est inventée)

| Requête | Source |
|---|---|
| `POST /api/v2/photos` (multipart `photo[type]=item`, `photo[file]`, `photo[temp_uuid]`) | HAR du 2026-10-18 + code JS de Vinted (`createPhotoFormData`, `MediaSelectType.Item`) |
| `POST /api/v2/item_upload/drafts` | HAR du 2026-10-18 (format exact reproduit, vérifié par les tests) |
| `POST /api/v2/item_upload/drafts/{id}/completion` | HAR du 2026-12-18 : publication d'un brouillon, seulement quand tu cliques « Accepter » |
| `POST /api/v2/items/{id}/delete` | HAR du 2026-12-18 (et code JS de Vinted, `deleteItem`) |
| `GET /api/v2/wardrobe/{uid}/items?page=N&per_page=20&order=relevance` | HAR du 2026-10-18. Lue au passage sur le profil ; **appelée par le panel**, page par page (0,7 à 1,4 s entre deux pages), depuis un onglet Vinted |
| `GET /api/v2/users/current` | HAR du 2026-10-10 (renvoie `user.id`, `user.login`) ; appelée par le panel |
| Page `/items/{id}/edit` (données `itemEditModel`, `photos`, `uploadSessionId`, `CSRF_TOKEN`) | Page enregistrée le 2026-10-18 |

En-têtes : `x-csrf-token` (celui écrit dans la page, identique à celui du site), `x-anon-id` (cookie `anon_id`), `locale`.

## Assistant de prix

Les estimations sont calculées uniquement à partir des paramètres saisis et, si un article est sélectionné, de son coût d'achat, son SKU et son prix affiché déjà présents dans le stockage local. Les frais variables sont un pourcentage du prix encaissé ; les frais fixes sont ajoutés au coût. La marge est calculée sur le prix encaissé après réduction et frais variables. Le prix conseillé est arrondi au demi-euro supérieur et respecte le prix minimum défini. La fourchette à 90 / 100 / 110 % est une aide de scénario, jamais une référence de marché. La comparaison historique utilise les montants réellement encaissés dans `vp_sales`, uniquement pour le même identifiant d'article ou SKU ; si aucune vente correspondante n'existe, l'assistant l'indique.

## Ventes et calculs financiers

- Le chiffre d'affaires des ventes conclues et le montant réellement encaissé sont distincts : seul un versement marqué « reçu » et doté d'un montant alimente l'encaissement. Le montant de vente et la réduction sont conservés séparément.
- Le bénéfice, la marge et le ROI ne sont calculés que si le coût d'achat, les frais de plateforme et les frais de port sont connus. Une case vide signifie « inconnu », jamais zéro.
- Le coût d'achat et le SKU sont copiés dans la vente au moment de son enregistrement ; les changements ultérieurs du stock ne modifient pas l'historique.
- Statut financier et informations de rapprochement conservés dans `vp_sales` ; les anciennes ventes avec montant encaissé sont migrées implicitement en « versement reçu ». Aucun nouveau champ n'est rempli par supposition.
- Après-vente (`lifecycle`) indépendant du versement : annulation (vente exclue), retour, remboursement en attente puis effectué (soustrait de l'argent reçu ; impossible sans versement reçu), clôture ; chaque changement est daté dans l'historique. La remise en stock d'un retour se confirme une seule fois.
- Clé locale : `vp_sales`. Aucun nouvel endpoint, aucune permission et aucun envoi réseau.

## Tests

```bash
npm test
```
Tests unitaires :
- `lib.js` : lecture de la page, lignes T et JSON, brouillon, nouveaux essais, calendrier, file d'attente ;
- service worker avec un faux `chrome.*` : onglet de travail, prise en charge unique, délais, pause et reprise, redémarrage du navigateur, rechargement de l'extension, arrêt pendant une annonce, alarme en retard hors plage, redirection vers la connexion, échecs en série ;
- `inventory-lib.js` : validation des coûts, calcul d'écart, agrégats, neutralisation des formules CSV et validation des sauvegardes JSON ; `stock-lib.js` : SKU, quantités, synthèse et export CSV ; `stock-movements-lib.js` : validation des mouvements, entrées/sorties, retours, corrections, historique et cohérence des soldes ; `pricing-lib.js` : calcul du prix minimum / conseillé, frais variables, réduction, arrondis, fourchette, négociation et comparaison avec les ventes réellement encaissées (15 tests unitaires dédiés) ; `dashboard-lib.js` : bornes de mois, chiffres du mois, résultat net, liste « À faire » et pluriels ; `checklist-lib.js` : points manquants, sources, annonces concernées, cases manuelles ; `expenses-lib.js` : validation, synthèse, résultat net sans double comptage, filtres, CSV ; `backup-lib.js` : aller-retour export/import, exclusion du cache et des données de republication, anciennes sauvegardes, fichiers refusés, entrées invalides, aperçu et point de restauration.
- `reminders-lib.js` : normalisation des réglages et calcul de la prochaine heure locale ; tests du service worker sur les alarmes et notifications quotidiennes ;
- `inventory-lib.js` : validation des coûts, calcul d'écart, agrégats, neutralisation des formules CSV et validation des sauvegardes JSON ; `stock-lib.js` : SKU, quantités, synthèse et export CSV ; `pricing-lib.js` : calcul du prix minimum / conseillé, frais variables, réduction, arrondis, fourchette, négociation et comparaison avec les ventes réellement encaissées (15 tests unitaires dédiés) ; `dashboard-lib.js` : bornes de mois, chiffres du mois, résultat net, liste « À faire » et pluriels ; `checklist-lib.js` : points manquants, sources, annonces concernées, cases manuelles ; `expenses-lib.js` : validation, synthèse, résultat net sans double comptage, filtres, CSV ; `backup-lib.js` : aller-retour export/import, exclusion du cache et des données de republication, anciennes sauvegardes, fichiers refusés, entrées invalides, aperçu et point de restauration.

Chaque test du service worker a été vérifié en réintroduisant le bug qu'il couvre. Avec `VR_EDIT_HTML="…\Modifier l'annonce _ Vinted.html" npm test`, un test tourne en plus sur la vraie page enregistrée.

```bash
npm run test:e2e-panel
npm run test:e2e-autodelete
npm run test:e2e-lbc
npm run test:e2e-sourcing
npm run test:e2e-repricing
npm run test:e2e-replies
npm run test:e2e-money
npm run test:e2e-health
npm run test:e2e-accept
```
Vérifications du panel dans Chromium : seules les requêtes relevées, en-têtes du site, pagination, stats, recherche, filtres, tri, cache, arrêt net sur 429, endormies, vues gagnées, marques, mode Gestion, assistant de prix (coût / SKU / prix affiché, comparaison avec une vente enregistrée, négociation, historique), menu Outils, mode sombre, sélection et lot lancé depuis le panel puis arrêté.

```bash
npm run test:e2e
```
45 vérifications avec la vraie extension dans Chromium, sur un faux vinted.fr (le DNS des vrais sites est bloqué), en 4 à 5 minutes :
- une annonce, de bout en bout (description longue comprise) ;
- suppression de l'ancienne ;
- arrêt net sur un 429 ;
- rechargement après une navigation interne ;
- page de blocage ;
- visite manuelle sans effet ;
- lot de 3 depuis le profil, avec trois vrais délais d'une minute, pause et reprise ;
- rappel « anciennes à supprimer » avec « Masquer » ;
- pas de bouton sur l'annonce d'un autre vendeur.

Les anciennes versions sont dans l'historique Git (la 0.2.0 jusqu'à la v1.10.0).

## Limites connues

- **Publication automatique** : désactivée. Il faut d'abord relever dans une capture HAR la publication d'un brouillon (bouton de publication sur `/items/{id}/edit`).
- **Session d'envoi** : le brouillon réutilise l'`uploadSessionId` fourni par la page Modifier de l'ancienne annonce. C'est cohérent avec le site, mais à confirmer au premier essai réel. En cas de refus, le panneau affiche le code et le message de Vinted.
- **Grille du profil** : la carte est détectée de façon générique (plus grand bloc autour du lien qui ne contient qu'une annonce). Si Vinted change sa page au point de casser la sélection, il faudra le DOM d'une carte.


### Rappels quotidiens

Les rappels sont désactivés par défaut. Active-les dans **Outils → Réglages**, puis choisis l'heure locale. Veloria vérifie uniquement le cache local de la dernière lecture complète et affiche une notification si des annonces sont endormies selon le seuil choisi. Un clic ouvre le panel ; aucune annonce n'est modifiée, publiée ou republiée automatiquement. Les réglages sont inclus dans la sauvegarde complète.
