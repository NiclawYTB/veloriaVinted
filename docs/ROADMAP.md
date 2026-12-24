# Feuille de route produit — Veloria

> Document de référence pour suivre l'état du produit, les travaux en cours et les prochaines évolutions.  
> Dernière mise à jour : 19 décembre 2026.  
> Cette feuille de route distingue les fonctions documentées comme existantes, les changements proposés dans des PR ouvertes et les idées qui restent à étudier. Une fonction listée comme « existante » doit toujours être vérifiée dans le code avant toute évolution.

## 1. État du produit

Veloria est une extension Opera/Chrome Manifest V3 destinée à gérer une activité de revente depuis un panel local. Le dépôt ne contient pas de serveur applicatif : les données de gestion sont stockées dans le navigateur. Les actions finales de publication restent sous le contrôle de l'utilisateur.

### Fonctionnalités déjà documentées

| Domaine | Fonctionnalités |
|---|---|
| Republication | Republication individuelle ou en lot sous forme de brouillons complets ; réglages de cadence et de limites ; pause, reprise et arrêt ; suppression de l'ancienne annonce après mise en ligne de la nouvelle, avec garde-fous. |
| Accueil | Tableau de bord personnalisable ; chiffres du mois ; objectifs ; raccourcis ; liste « À faire » ; courbes de vues et favoris ; annonces et ventes à suivre. |
| Annonces | Inventaire Vinted ; recherche, filtres, tri, grille/liste ; statistiques par marque ; sélection multiple ; mode Gestion. |
| Stock | Prix d'achat ; SKU ; quantité ; emplacement ; journal des mouvements ; étiquettes privées ; checklist de préparation. |
| Analyse | Classements par vues et favoris ; évolution sur 7/14/30 jours à partir des snapshots locaux ; signaux de progression ; analyse par marque et catégorie privée. |
| Estimation | Comparaison avec les annonces et ventes personnelles ; fourchette indicative selon les données disponibles ; seuil minimal de comparables ; aucune cote de marché inventée. |
| Ventes | Saisie manuelle des ventes ; coût d'achat figé ; frais, réduction, bénéfice, marge et ROI ; suivi des versements ; après-vente, retours et remboursements ; rapprochement ; export CSV. |
| Délais de vente | Saisie de la date de mise en ligne ; statistiques de durée avant vente et par catégorie. |
| Objectifs | Objectifs mensuels de ventes, d'encaissement et de bénéfice ; historique et comparaison mensuelle. |
| Dépenses | Registre des dépenses ; distinction achats de stock/frais de fonctionnement ; calcul du résultat net de gestion ; filtres et export CSV. |
| Prix | Prix plancher et conseillé ; simulateur de négociation ; scénarios de contre-proposition ; bénéfice, marge et ROI ; historique local. |
| Outils et données | Exports CSV ; sauvegarde complète et restauration JSON ; rapport mensuel ; rappel quotidien ; préférences et mode sombre. |
| Assistance IA | Export manuel des données vers un assistant externe puis import de suggestions vérifiables ; aucune API IA appelée directement par l'extension. |

**Attention :** les ventes Vinted réelles ne sont pas synchronisées automatiquement d'après la documentation actuelle. L'historique des ventes est alimenté manuellement.

## 2. Travaux en cours — pull requests

À recontrôler sur GitHub avant chaque session : les statuts peuvent évoluer.

| PR | Sujet | État relevé le 19/12/2026 |
|---|---|---|
| #40 | Validation manuelle entre chaque brouillon d'un lot | Fusionnée le 19/12/2026 |
| #41 | Direction artistique sobre et professionnelle du panel | Fusionnée le 19/12/2026 |
| #42 | « Accepter » un brouillon depuis le panel et supprimer l'ancienne annonce | Fusionnée le 19/12/2026 |
| #44 | Centre de contrôle des opérations | En revue |
| #45 | Suivi des fournisseurs et approvisionnements | En revue |
| #46 | CRM local des acheteurs | En revue |

Ne pas réimplémenter ces sujets tant que leurs PR ne sont pas fusionnées, fermées ou explicitement abandonnées.

## 3. Priorité 1 — Fiabilisation et finition du socle

- [x] Examiner et finaliser les PR #40, #41 et #42 (fusionnées le 19/12/2026).
- [ ] Auditer chaque onglet et chaque action depuis l'interface jusqu'au stockage.
- [ ] Vérifier la cohérence des calculs financiers : coût d'achat, frais, versements, remboursements, bénéfice et résultat net.
- [ ] Vérifier les sauvegardes/restaurations après ajout de nouvelles clés de stockage.
- [ ] Renforcer les tests unitaires des calculs, filtres, migrations et cas limites.
- [ ] Renforcer les tests E2E du panel et des parcours de republication.
- [ ] Ajouter des tests de non-régression pour les erreurs réseau, données absentes et réponses Vinted inattendues.
- [ ] Vérifier performances, temps de chargement, mémoire et comportement sur de grands inventaires.
- [ ] Documenter installation, mise à jour, dépannage et limites connues.
- [ ] Vérifier les permissions de l'extension et limiter chaque accès au strict nécessaire.

## 4. Priorité 2 — Design et expérience utilisateur

Objectif : une interface de logiciel métier réellement conçue, cohérente et dense, pas une accumulation de cartes décoratives.

- [ ] Définir une identité visuelle Veloria complète : typographie, couleurs, grille, espacements, densité et composants.
- [ ] Repenser le dashboard : hiérarchie des indicateurs, priorités du jour et accès rapides.
- [ ] Harmoniser les six onglets : Accueil, Annonces, Analyse, Ventes, Dépenses et Prix.
- [ ] Améliorer les tableaux : colonnes, tri, filtres, sélection et actions groupées.
- [ ] Clarifier les formulaires : libellés, aides, validation, erreurs et confirmations.
- [ ] Concevoir des états vides, chargements, erreurs et données partielles utiles.
- [ ] Vérifier le responsive et les petites fenêtres de panel.
- [ ] Vérifier les thèmes clair/sombre, les contrastes et la navigation clavier.
- [ ] Réaliser des captures de référence et des tests visuels sur les parcours essentiels.

## 5. Priorité 3 — Gestion commerciale et multi-plateforme

### Synchronisation des ventes Vinted
- [ ] Étudier la page des commandes/ventes et obtenir une capture HAR réelle du propriétaire.
- [ ] Identifier précisément les données disponibles : montant, frais, date, statut, référence et remboursement.
- [ ] Concevoir une synchronisation en lecture seule, avec aperçu et rapprochement avant import.
- [ ] Éviter les doublons et conserver une trace de la source et de la date de synchronisation.
- [ ] Prévoir un retour au mode de saisie manuelle si la synchronisation échoue.

### Leboncoin
- [ ] Étudier la lecture des annonces du compte avec une capture HAR.
- [ ] Définir un modèle d'annonce commun sans perdre les champs spécifiques à chaque plateforme.
- [ ] Ajouter un connecteur de lecture et un inventaire multi-plateforme.
- [ ] Étudier le dépôt d'annonce uniquement après analyse des flux réels et des règles applicables.
- [x] Prévoir une préparation en brouillon et une validation humaine avant toute publication (v1.29.0).
- [ ] Ajouter le suivi de la plateforme source, de l'identifiant externe et du statut de synchronisation.

### CRM et documents
- [ ] Fiche de suivi des acheteurs/commandes avec données minimales et privées.
- [ ] Historique des échanges saisi ou importé manuellement, sans messagerie automatique de masse.
- [ ] Gestion des retours, litiges et tâches après-vente plus complète.
- [ ] Génération de documents récapitulatifs et justificatifs adaptés à la situation réelle.
- [ ] Exports comptables structurés et rapprochement des frais/versements.
- [ ] Clarifier les limites : Veloria n'est pas un logiciel comptable ni un outil de conseil fiscal.

## 6. Priorité 4 — Aide à la préparation des annonces

Ces fonctions doivent rester des assistants : elles proposent, l'utilisateur vérifie et confirme.

- [ ] **Score de complétude** : photos, titre, description, marque, taille, état, mesures et prix ; critères transparents, sans prétendre prédire les ventes.
- [ ] **Assistant de rédaction** : propositions de titre et de description à partir d'informations confirmées.
- [ ] **Import groupé de photos** : regroupement par article, fusion/séparation manuelle et ordre des photos.
- [ ] **OCR** : lecture des étiquettes, tailles et mesures avec score de confiance et correction manuelle.
- [ ] **Inspection visuelle assistée** : signaler des défauts potentiels à vérifier, sans déclarer automatiquement l'état.
- [ ] **Atelier multi-annonces** : préparer plusieurs fiches avec progression et validation individuelle.
- [ ] **Analyse des annonces sous-performantes** : recommandations prudentes fondées sur les snapshots réels.
- [ ] **Suggestions de prix** : utiliser les ventes et comparables disponibles, indiquer les limites et ne jamais inventer une cote.

Pour toute fonction IA externe : expliquer les données transmises, demander le consentement, rendre l'usage optionnel et étudier les coûts/confidentialité. Favoriser le traitement local lorsque possible.

## 7. Idées complémentaires à évaluer

- [ ] Vue tableau avancée avec colonnes configurables.
- [ ] Prix psychologiques comme simple indication, sans promesse de conversion.
- [ ] Alertes de qualité de fiche : photos insuffisantes, titre trop court ou informations manquantes.
- [ ] Historique plus détaillé des changements de prix et de performances.
- [ ] Prévisions de trésorerie simples à partir des versements confirmés et dépenses enregistrées.
- [ ] Gestion des lots et des coûts répartis entre plusieurs articles.
- [ ] Import/export guidé depuis d'autres outils de revente.
- [ ] Gestion de plusieurs profils/comptes uniquement après étude de l'isolation des données et des permissions.

## 8. Garde-fous non négociables

- Aucune route/API Vinted ou Leboncoin ne doit être inventée : toute requête doit être justifiée par une capture HAR du propriétaire ou du code public vérifié.
- Aucun contournement de captcha, anti-bot, limitation, empreinte ou mécanisme de sécurité.
- Aucune boucle de republication destinée à contourner les règles de la plateforme.
- Pas de messages automatiques en masse ni de spam.
- Pas de publication, suppression ou modification distante sans validation humaine explicite et garde-fous.
- Ne jamais stocker de cookies, jetons ou données personnelles dans le dépôt public.
- Les données de gestion restent locales par défaut ; toute transmission externe doit être claire et consentie.
- Les suggestions IA/OCR ne sont jamais considérées comme des faits sans vérification.

## 9. Règles de livraison

- Lire `AGENTS.md` et vérifier les PR ouvertes avant de commencer.
- Partir de `main` à jour ; ne pas dupliquer une PR ou une fonctionnalité existante.
- Une PR par évolution cohérente, de taille raisonnable.
- Ajouter les tests, la documentation et les clés de sauvegarde nécessaires.
- Lancer `npm test` et, si l'interface change, `npm run test:e2e-panel`.
- Déclarer uniquement les tests réellement exécutés et leurs résultats.
- Mettre à jour la version du manifest selon les règles d'AGENTS.md.
- Ne jamais fusionner une PR sans accord explicite du propriétaire.

## 10. Ordre de travail recommandé

1. Finaliser les PR ouvertes et auditer le socle.
2. Terminer une refonte UX cohérente et la valider visuellement.
3. Fiabiliser les données de ventes et les rapprochements.
4. Ajouter la lecture multi-plateforme, puis étudier Leboncoin.
5. Construire les outils de préparation assistée (complétude, rédaction, photos, OCR).
6. Évaluer les fonctions avancées selon leur utilité réelle, leur fiabilité et leur coût.

Cette feuille de route est vivante : après chaque PR fusionnée, mettre à jour les statuts et retirer les doublons avec `README.md` et `docs/IDEES.md`.
