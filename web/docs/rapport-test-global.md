# Rapport de contrôle — Siftli

**Note de lecture :** la dernière navigation complète de production décrite ici date du 19 octobre 2026. Le 21 octobre, le chemin transporteur a été ouvert en lecture seule, mais la session Edge était connectée avec un profil expéditeur et l’application a correctement refusé cet espace avec un message de rôle incompatible. La revue du code et le schéma Supabase ont aussi été actualisés; aucune écriture métier n’a été faite. Les autres mesures détaillées restent des observations historiques du 19 octobre.

**Date du contrôle :** 19 octobre 2026<br>
**Environnement :** production, https://siftli-xi.vercel.app<br>
**Périmètre :** parcours invité, expéditeur, transporteur, administration et lecture seule de Supabase.<br>
**Méthode :** navigation dans Edge avec le contrôleur navigateur; consultation des pages et des données sans soumettre d’opération métier en production.


## État du code local au 21 octobre 2026 — lecture seule

Les points suivants proviennent de la lecture des composants et migrations locaux, pas d’une nouvelle session navigateur ou d’une validation de production :

- Le calcul de prix vérifie que l’estimation est finie avant d’enregistrer une demande; les valeurs d’entrée sont normalisées et les références de demande utilisent un identifiant plus long.
- Les composants comprennent les raccourcis transporteur, les détails de documents manquants, les données de provenance diesel, les liaisons de péage ADM et les chaînes ajoutées aux dictionnaires de langue. Leur rendu de production n’a pas été recontrôlé.
- Le dossier local contient trente et une migrations. Les quatre migrations de commission ajoutent à Supabase le montant total payé par l’expéditeur, le taux et le montant figés au devis, et la distinction avec les demandes historiques; elles sont présentes dans l’historique distant et le déclencheur de réservation utilise ces champs.
- Le transporteur peut accepter ou refuser le prix recommandé fixe enregistré sur la demande. Une acceptation reste une réponse à examiner; l’expéditeur choisit le transporteur après vérification de ses documents et ce choix crée la réservation. Pour les nouvelles demandes, l’expéditeur paie le prix total en espèces au transporteur, commission Siftli incluse; le transporteur reverse ensuite cette commission périodiquement. Les anciennes demandes conservent leur ancien calcul.
- L’écran expéditeur présente les offres par expédition et permet d’en confirmer une pour chaque demande. Cette interaction n’a pas été testée dans le navigateur depuis les changements de code.
- Les anciens gestionnaires API ChariPay ont été retirés du code local; les fonctions et tables de paiement sont remplacées ou archivées par les migrations de règlement direct. L’historique Supabase a été consulté le 21 octobre pour vérifier les migrations de commission.
- Aucun parcours métier, réglage Vercel ou cycle de paiement n’a été revérifié depuis le contrôle du 19 octobre. Les migrations de commission, leurs colonnes et le déclencheur de réservation ont été vérifiés sur Supabase le 21 octobre.

## Synthèse

### Suivi des remédiations — état observé le 19 octobre 2026

| Constats | Correction préparée | État |
|---|---|---|
| F-01, F-02 — prix absent ou NaN | Paramètres de prix normalisés avec des valeurs de repli; une demande n’est pas envoyée si son prix indicatif n’est pas un entier positif fini. Le même garde-fou alimente la recherche publique et les espaces. | Corrigé localement; l’écriture Supabase n’a pas été rejouée en production. |
| F-03 — références dupliquées | Les écrans affichent maintenant les 8 derniers caractères de l’identifiant, qui sont uniques pour les UUID de démonstration. | Corrigé localement. |
| F-04 — raccourcis transporteur | « Ajouter un camion » ouvre la page Flotte avec le formulaire ouvert; « Consulter les demandes » navigue vers le tableau; l’accès aux documents navigue vers leur page. | Corrigé localement. |
| F-05 — profil approuvé avec dossier incomplet | Le transporteur voit les pièces manquantes; les actions de réponse restent bloquées tant que les exigences documentaires ne sont pas approuvées. | Les demandes compatibles restent visibles pour les transporteurs approuvés; le statut du profil et l’état des documents sont distingués. |
| F-06, F-07 — transparence diesel/ADM et ancien péage au km | Le guide affiche le prix diesel unitaire entre parenthèses à côté de « Carburant », sans paragraphe de détail; les résultats publics affichent chaque liaison entrée → sortie et son montant. L’ancien forfait au km n’est plus utilisé dans l’estimation ni affiché; sa valeur historique est conservée en base pour compatibilité. | Présent dans le code local; déploiement à confirmer. Le guide exige la classe ADM pour chiffrer le péage. |
| F-08 — fréquence de mise à jour du diesel | L’interface distingue la dernière vérification de la date de la valeur publiée; le projet contient déjà la tâche quotidienne. | Copie et planification présentes; exécution quotidienne réelle à surveiller. |
| F-09 — chaînes françaises et arabes | Les boutons, titres et libellés relevés dans le rapport, ainsi que les états de documents incomplets et de données manquantes, ont été ajoutés aux dictionnaires FR/AR. | Corrigé pour les chaînes relevées; couverture globale à poursuivre. |
| F-10 — flux sur la carte | Le code local affiche les couloirs routiers publiés par les transporteurs; le défaut de tuiles vides sur la capture production n’a pas été reproduit depuis. | Flux présents dans le code local; rendu production à confirmer après déploiement. |
| F-11 — offres et réservations incomplètes | Les cartes indiquent explicitement quand l’itinéraire, le poids, la date, la fréquence ou le camion manque. | Affichage corrigé localement; les enregistrements Supabase n’ont pas été réécrits. |
| F-12 — demandes expéditeur invisibles dans l’espace transporteur | Une demande récente Efaix Casa–Marrakech, 10 t, camion porte-conteneur, est enregistrée « requested », sans réponse Atlas, et correspond à un camion Atlas disponible. La politique RLS permet à un transporteur approuvé de lire les demandes ouvertes. | Cause trouvée dans l’interface : elle masquait toutes les demandes si un seul document obligatoire manquait. Correctif poussé et inclus dans le déploiement de production READY (SHA 77233a1, descendant de ac88bf6); les demandes compatibles restent visibles, mais accepter/refuser demeure bloqué jusqu’à validation des documents. Le rendu avec une session transporteur n’a pas été vérifié : la session Edge disponible est celle d’un expéditeur. |
| Règlement et migrations | Pour les nouvelles demandes, le prix en espèces inclut la commission; le transporteur reçoit le total et reverse la commission périodiquement. Les migrations et le déclencheur associés sont présents sur Supabase; les gestionnaires ChariPay ont été retirés du code local. | Schéma et historique vérifiés le 21 octobre; le parcours métier reste à vérifier en staging. |

La compilation de production Next.js et le contrôle TypeScript ont réussi le 21 octobre après la mise à jour du calcul et des documents. Aucun parcours métier n’a été soumis en production pendant cette mise à jour.

Les trois espaces authentifiés sont reliés à Supabase et affichent des comptes, expéditions, offres, camions, réservations, documents et paramètres de prix enregistrés. La recherche publique trouve au moins un camion compatible, et la réservation d’un invité ouvre bien la connexion expéditeur.

Au moment du contrôle du 19 octobre, les observations de production incluaient un échec de création de demande, un affichage NaN antérieur, des références dupliquées, des raccourcis inactifs, des traductions incomplètes et un paiement ChariPay non actif dans le parcours visible. Ces observations sont historiques et ne décrivent pas à elles seules le code actuel.

Les interactions susceptibles de créer ou modifier des données (création d’expédition, envoi d’offre, confirmation/refus, changement d’état de trajet, sauvegarde de profil, téléversement de document, paiement) n’ont pas été soumises en production. Leur persistance après écriture reste donc à vérifier sur un environnement de test.

## Couverture

| Espace | Contrôles réalisés | Résultat |
|---|---|---|
| Invité | Accueil, recherche, validation du même lieu, résultats, ouverture de la connexion à la réservation, inscription, pages publiques, FR/EN/AR | Fonctionne en grande partie; défauts de langue et de carte ci-dessous |
| Expéditeur | Vue d’ensemble, liste et filtres des expéditions, offres, guide de prix, profil, fréquence ponctuelle/quotidienne/hebdomadaire/personnalisée, FR/EN/AR | Données visibles; les filtres et le rythme personnalisé fonctionnent sans enregistrer de demande |
| Transporteur | Vue d’ensemble, tableau de chargements, formulaire d’offre, flotte, formulaire d’ajout, documents, revenus, profil | Pages et formulaires visibles; aucune offre, modification, suppression ou pièce n’a été envoyée |
| Administration | Vue d’ensemble, transporteurs, expéditions/offres et tarification | Données cohérentes avec les agrégats Supabase; aucune approbation ni modification de prix |
| Supabase | Tables publiques, activation RLS, migrations, données de référence | Tables et données présentes; historique local/distant désynchronisé |
| Règlement | Les observations du 19 octobre portaient sur l’ancien code de checkout/webhook. Le code actuel prévoit le paiement en espèces du total au transporteur, commission Siftli incluse, puis le reversement périodique de cette commission. | Schéma et logique de commission vérifiés le 21 octobre; aucun paiement ni cycle de règlement réel n’a été réalisé |

## Constats détaillés

### F-01 — Création de demande refusée par la contrainte de prix

**Priorité : P1 — bloquant pour la création**<br>
**État :** échec observé dans la capture de production fournie pendant cette session; non resoumis après les migrations, car cela créerait une vraie demande.

Le message affiché était : null value in column "indicative_price_mad" of relation "shipments" violates not-null constraint. La demande n’était donc pas enregistrée. Il faut vérifier que le calculateur ou la route d’insertion renseigne toujours indicative_price_mad avec une valeur finie avant l’appel Supabase. Le parcours d’écriture reste à retester en environnement de test après correction.

### F-02 — Le guide de prix a déjà affiché NaN

**Priorité : P1 tant que non expliqué; P2 après le contrôle actuel**<br>
**État :** observé auparavant sur l’espace expéditeur; non reproduit après une nouvelle connexion.

Le montant conseillé et plusieurs lignes de ventilation étaient alors affichés comme NaN. Lors du contrôle ultérieur, Casablanca–Marrakech produit une estimation finie de 4 450 MAD pour le plateau. Le résultat varie aussi avec le type de camion. L’incident reste à diagnostiquer, car une estimation invalide empêche de faire confiance au prix même si le problème est intermittent.

### F-03 — Références d’expédition dupliquées dans les espaces admin et transporteur

**Priorité : P2**<br>
**État :** reproduit dans les listes et les demandes compatibles.

Plusieurs expéditions distinctes sont affichées sous la même référence courte D1000000, alors que leurs itinéraires et marchandises diffèrent. Cela rend les demandes difficiles à distinguer dans la vue transporteur et le tableau d’administration. Afficher un identifiant lisible réellement unique, ou une portion plus longue de l’identifiant.

### F-04 — Deux raccourcis de la vue transporteur ne font rien

**Priorité : P2**<br>
**État :** reproduit une fois sur chaque bouton.

Dans la vue d’ensemble transporteur, **Add truck** n’a pas ouvert de formulaire ni changé de page. **Consulter les demandes** n’a pas ouvert le tableau des chargements. Depuis la page **Flotte et disponibilité**, le bouton **Add truck** ouvre bien le formulaire; le formulaire de chargement est donc accessible par cette voie. Le lien latéral vers **Tableau des chargements** fonctionne également. Corriger les deux raccourcis de la vue d’ensemble.

### F-05 — Statut transporteur « approuvé » incompatible avec les pièces affichées

**Priorité : P1 pour une mise en service; P2 pour les données de démonstration**<br>
**État :** reproduit dans le compte transporteur de démonstration.

La page Documents indique que le compte transporteur est approuvé alors que des pièces requises restent à valider. Le profil approuvé et le dossier documentaire complet sont donc deux états distincts. Correctif de flux : les demandes compatibles sont maintenant visibles au transporteur approuvé malgré les pièces manquantes; ses actions accepter/refuser restent désactivées jusqu’à validation des documents.

### F-06 — La ventilation de prix ne justifie pas encore le péage ni le carburant

**Priorité : P2**<br>
**État :** reproduit dans le guide expéditeur.

Le guide ne détaille pas les péages ADM par gare d’entrée et de sortie, classe du véhicule, liaison, source ou montant par péage. La ligne carburant montre le coût total estimé, sans préciser le prix diesel unitaire ni sa date/source dans cet écran. Les paramètres de prix admin donnent une référence diesel, mais l’expéditeur ne voit pas comment le montant est obtenu. Ajouter le détail ADM par liaison/classe et le prix/litre, sa source et sa date de référence.

### F-07 — L’interface admin conserve un ancien paramètre de péage au kilomètre

**Priorité : P2**<br>
**État :** observé dans l’administration du modèle de prix.

L’administration affiche encore un champ de provision de péage en MAD/km alors que la tarification a été migrée vers les tarifs ADM par gare et classe de véhicule. Cette ancienne entrée rend le modèle ambigu et risque de faire croire qu’elle gouverne toujours les montants. La retirer ou la présenter explicitement comme obsolète si elle est conservée à des fins de compatibilité.

### F-08 — « Vérifié aujourd’hui » ne signifie pas que le prix diesel est du jour

**Priorité : P2**<br>
**État :** observé dans les valeurs Supabase.

La référence diesel est de **15,30 MAD/L**, source **OpenVan.camp**. La ligne indique une dernière vérification le 19 octobre, mais la valeur elle-même est datée du 17 octobre. L’interface parle aussi d’une actualisation de source hebdomadaire. Afficher distinctement la date de dernière vérification et la date à laquelle le prix source s’applique; ne pas laisser le statut « frais » suggérer que le prix a changé le jour même. L’exécution quotidienne planifiée n’a pas été validée sur plusieurs jours.

### F-09 — Traduction française incomplète

**Priorité : P2 pour la cohérence, P3 pour l’usage**<br>
**État :** reproduit sur le site public et dans les espaces expéditeur/transporteur/admin.

Exemples visibles en français : texte de la section transporteurs encore en anglais, question FAQ « Are the displayed prices final? », CTA « Open Siftli », champs « Weight (tonnes) », « Any compatible truck » et boutons « Create shipment request », « Send offre » ou « Add truck ». Les en-têtes de documents, revenus et offres transporteur contiennent aussi des libellés anglais ou mélangés.

Les chemins et le changement de langue fonctionnent : les essais d’espace expéditeur ont ouvert /fr/shipper/profile, /en/shipper/profile et /ar/shipper/profile; les libellés correspondants ont été traduits après le chargement. C’est la couverture des chaînes, et non le routage langue, qui est incomplète.

### F-10 — Carte principale vide sur la première capture après navigation

**Priorité : P2 — à confirmer**<br>
**État :** observation non reproduite faute de nouvelle capture.

Après le retour sur l’accueil, le panneau de carte était vide sur la première capture visible, tandis que l’aperçu d’itinéraire indiquait Casablanca–Marrakech. Une carte avait été visible dans un contrôle antérieur. Le contrôleur Edge a ensuite bloqué une capture de suivi; il faut donc vérifier si les tuiles se chargent simplement avec retard ou restent absentes. L’aperçu courant est par ailleurs celui de l’itinéraire sélectionné; la carte de tous les flux/itinéraires Siftli demandée précédemment n’est pas présente dans cette vue.

### F-11 — Données d’offres et réservations parfois incomplètes

**Priorité : P2 pour la qualité des données de démo**<br>
**État :** observé dans Offres et réservations et Revenus transporteur.

Certaines cartes affichent le type de marchandise mais pas l’itinéraire, la date ou le poids (« Non renseigné », ou une valeur vide suivie de t). Les autres cartes ont des détails complets. Vérifier les relations des jeux de démonstration entre réservations, offres et expéditions; masquer ou signaler clairement les valeurs manquantes plutôt que de présenter des dossiers incomplets comme des parcours réels.

### F-12 — Demandes récentes invisibles dans l’espace transporteur

**Priorité : P1 — empêche de répondre aux demandes**<br>
**État :** cause reproduite dans le code et corrigée; correctif inclus dans le déploiement de production READY 77233a1, mais rendu transporteur non vérifié dans le navigateur faute d’une session transporteur active.

La demande récente Efaix Casablanca–Marrakech (10 t, porte-conteneur, statut « requested ») est présente dans Supabase, sans réponse Atlas, et correspond à un camion disponible du compte Atlas Transport Demo. La politique RLS « Participants and admins can read shipments » autorise bien un transporteur approuvé à lire les demandes ouvertes. La cause était côté interface : la liste devenait vide si des documents requis restaient à valider. La correction maintient les demandes compatibles visibles, tout en désactivant accepter/refuser jusqu’à validation des documents. Le code correctif ac88bf6 est un ancêtre du déploiement production READY 77233a1. Dans la session navigateur disponible, l’espace transporteur renvoie un message de rôle incompatible car la session est celle d’un expéditeur; il faut se connecter avec le compte transporteur pour confirmer le rendu visuel.

## Contrôles qui ont réussi

- La recherche invitée trouve un camion compatible sur Casablanca–Marrakech et affiche une estimation; la réservation ouvre la connexion expéditeur plutôt que d’envoyer une demande sans compte.
- La validation refuse deux villes identiques avec un message explicite.
- Le formulaire expéditeur propose Ponctuelle, Quotidienne, Hebdomadaire et Jours personnalisés. Les jours personnalisés permettent de sélectionner lundi, mercredi et vendredi; la demande devient activable à partir de deux jours choisis. Aucun enregistrement n’a été soumis.
- Dans la liste expéditeur, la recherche sans résultat affiche un état vide et le filtre de statut met à jour le résultat. Les expéditions de l’entreprise apparaissent avec des prix et statuts.
- Le guide de prix expéditeur affiche actuellement des montants finis sur les quatre types de camion testés.
- Le formulaire de prix transporteur s’ouvre avec un prix prérempli, un champ de message facultatif et Annuler. Il n’a pas été envoyé.
- Les filtres de langue FR, EN et AR changent le chemin avec le préfixe attendu; les libellés du profil expéditeur ont été traduits dans les trois langues après chargement.
- Les pages publiques À propos, Contact, Comment ça marche et Transporteurs s’ouvrent. Les liens de contact utilisent des liens mailto.
- Les espaces sont sous des routes distinctes : /fr/shipper/..., /fr/carrier/... et /fr/admin/.... Après navigation entre les pages testées, aucun ancien message d’erreur ne s’est affiché dans l’espace suivant.
- La commande Actualiser les données transporteur déclenche un chargement puis réaffiche les données.

## Notes sur l’administration

- La vue d’ensemble admin affiche 0 transporteur en attente, 9 demandes ouvertes, 1 offre en attente et 2 réservations actives. Ces valeurs correspondent aux statuts lus en base.
- La page transporteurs liste les comptes et les états des dossiers. Les fichiers privés n’ont pas été ouverts.
- La page expéditions/offres affiche 13 demandes et 7 offres; plusieurs demandes héritent de l’identifiant court dupliqué décrit en F-03.
- La page tarification affiche la référence diesel et les paramètres de coût; elle conserve aussi l’ancien champ de provision de péage au kilomètre décrit en F-07.

## Vérification Supabase en lecture seule — observations du 19 octobre, avant les migrations locales récentes

### Tables et volumes

Toutes les tables publiques observées ont RLS activée. Le contrôle confirme l’existence de données persistées, mais ne constitue pas un audit exhaustif des politiques RLS elles-mêmes.

| Table | Nombre observé |
|---|---:|
| profiles | 5 |
| shipments | 13 |
| trucks | 7 |
| carrier_offers | 7 |
| bookings | 4 |
| shipment_events | 15 |
| carrier_documents | 19 |
| pricing_parameters | 1 |
| booking_payments | 0 |
| charipay_webhook_events | 0 |
| adm_toll_tariffs | 584 |
| adm_city_route_toll_legs | 68 |

### Statuts observés lors de l’audit du 19 octobre — données historiques avant le nettoyage local

- Profils : 1 admin, 1 transporteur, 3 expéditeurs.
- Expéditions : 9 en recherche, 1 acceptée, 1 annulée, 1 en transit, 1 livrée.
- Offres : 1 en attente, 1 contre-offre, 1 refusée, 4 acceptées.
- Réservations : 1 confirmée, 1 en transit, 1 livrée, 1 annulée.
- Documents transporteur : 9 approuvés, 9 en attente, 1 rejeté.
- Paiements et webhooks ChariPay : aucun enregistrement.

Ces nombres sont une photographie historique de la base distante le 19 octobre, avant les nouvelles règles locales. Ils ne décrivent pas le seed ni le schéma local actuel; l’application de la migration de nettoyage sur une base distante reste à confirmer.

### Péages ADM

Les tables de péages sont remplies. Le contrôle a retrouvé Casablanca–Rabat avec les valeurs officielles 25, 36 et 43 MAD pour les classes 1, 2 et 3, et une référence à la grille ADM. Les pages expéditeur n’affichent cependant pas la ventilation par gare et classe.

### Désynchronisation de l’historique de migrations

Au contrôle du 19 octobre, le dossier local contenait 10 fichiers SQL et l’historique distant consulté 8 entrées; les migrations de fondation et les versions de paiement semblaient désynchronisées. La note du 20 octobre indiquait 20 migrations; le dépôt en contient maintenant 31. Le 21 octobre, l’historique Supabase a été consulté : les quatre migrations de commission figurent sur le projet actif `tkjoymqtpbbfbjcyriul`, et les colonnes de devis ainsi que les déclencheurs de réservation sont présents. L’ancien écart d’historique reste à réconcilier avant les prochaines migrations sans rapport avec ces changements.

## Ce qui est réellement relié et ce qui reste démo ou non vérifié

| Fonction | État observé |
|---|---|
| Authentification et profils | Comptes authentifiés distincts expéditeur, transporteur et admin; écrans et données propres à chaque rôle |
| Recherche de camions | Données de camions et compatibilité visibles en recherche; jeux de démonstration présents |
| Expéditions, offres, réservations | Tables et enregistrements Supabase réels; écritures et transitions non resoumises en production |
| Flotte et disponibilité | Sept camions liés au compte transporteur de démonstration, un suspendu; commandes d’ajout visibles |
| Documents transporteur | 19 métadonnées/statuts en base; fichiers privés non ouverts et aucun nouveau fichier téléversé |
| Prix carburant | Une référence diesel à 15,30 MAD/L, source et dates stockées; cadence réellement exécutée jour après jour non vérifiée |
| Péages ADM | Grille et liaisons stockées; détails par péage absents de l’écran expéditeur |
| Règlement | Pour les nouvelles demandes, l’expéditeur paie en espèces au transporteur le total recommandé, commission incluse; le transporteur reverse cette commission périodiquement. Les anciennes demandes gardent leur calcul précédent. Les migrations de commission sont appliquées et visibles dans l’historique distant. Les gestionnaires API ChariPay ont été retirés du code; l’historique de paiement est archivé. |
| Carte | Aperçu du trajet sélectionné; pas de suivi GPS temps réel du camion. La vue demandée de tous les flux reste à confirmer/implémenter |

Les données Atlas Transport Demo et les dossiers d’expédition/offre associés sont présents dans Supabase et alimentent l’interface; leur persistance ne les transforme pas en dossiers commerciaux réels. Lors de la vérification du 21 octobre, 15 demandes ouvertes récentes correspondaient à au moins un camion Atlas selon les critères de l’application. La demande Efaix Casablanca–Marrakech n’avait pas encore de réponse Atlas et devait donc apparaître après le déploiement du correctif d’interface.

## Actions non exécutées pour protéger la production

Aucune demande expéditeur n’a été créée; aucune offre n’a été envoyée, acceptée ou refusée; aucun trajet n’a été démarré ou marqué livré; aucun camion n’a été ajouté, supprimé ou rendu disponible; aucun profil n’a été sauvegardé; aucun document n’a été téléversé ou ouvert; aucun paiement n’a été initié. Les formulaires ont été inspectés et les commandes d’annulation/navigation seulement ont été utilisées.

## Ordre de correction recommandé

1. Corriger et vérifier en staging l’insertion de demande lorsque indicative_price_mad est absent; ajouter une validation empêchant tout montant null ou NaN.
2. Diagnostiquer le NaN intermittent avec des scénarios de route, poids et camion, puis couvrir le calcul par des cas de non-régression.
3. Remplacer la provision ADM au kilomètre par les liaisons/gare/classe et montrer la ventilation ADM à l’expéditeur; afficher également prix diesel, source et dates.
4. Garantir un identifiant court unique dans chaque liste.
5. Réparer les raccourcis Add truck et Consulter les demandes de la vue transporteur.
6. Définir une seule règle d’approbation documentaire cohérente avec les documents obligatoires et les permissions d’offre.
7. Compléter les traductions FR, EN et AR pour tous les écrans et états vides.
8. Corriger les références incomplètes des données de démonstration et aligner les statuts.
9. Réconcilier les migrations locales et distantes, puis valider leurs déploiements en environnement de staging.
10. Vérifier en staging le paiement du total recommandé au transporteur, la commission incluse et son reversement périodique par le transporteur.
