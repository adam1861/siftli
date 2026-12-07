# Moteur de tarification — démo publique

Cette page décrit le modèle actuellement exécuté dans le navigateur. Les distances, durées, prix du diesel et péages sont des hypothèses de démonstration : aucun service de trafic, de carburant ou de tarification en direct n'est appelé.

## Calcul du prix

Le modèle de `src/lib/pricing.ts` utilise les paramètres modifiables dans l'espace Admin.

- Facteur de charge = `0,9 + 0,005 × min(poids en tonnes, 40)`.
- Consommation ajustée = consommation du type de camion × facteur de charge.
- Carburant = distance × consommation ajustée / 100 × prix du diesel.
- Chauffeur = (durée du trajet + 2 heures) × coût horaire.
- Véhicule = distance × coût kilométrique.
- Coût d'exploitation = carburant + chauffeur + véhicule + péage connu.
- Prix transporteur = coût / (1 − marge), arrondi au multiple de 50 MAD le plus proche.
- Commission = prix transporteur × taux de commission, arrondie au MAD.
- Total = prix transporteur + commission.

La marge représente une part du prix de vente : une marge de 20 % divise le coût par 0,8. Ce n'est pas une majoration de 20 %.

Les péages inconnus sont exclus du calcul et signalés. Le détail des coûts et la commission sont enregistrés sur chaque nouvelle demande. Modifier les paramètres Admin ne modifie pas les devis déjà enregistrés.

## Retour à prix réduit

La demande doit correspondre au trajet inverse d'une réservation du même camion, respecter sa compatibilité et éviter les conflits de réservation. Le départ doit se situer au moins cinq heures après l'arrivée précédente ; si une livraison réelle est enregistrée dans la simulation, la plus tardive des deux arrivées est utilisée.

Le prix retour couvre le coût d'exploitation estimé enregistré, plus la commission. La marge transporteur est retirée. Cette règle illustre un cas métier : elle ne garantit ni chargement retour, ni rentabilité, ni économie observée.

## Réponse et réservation

Le transporteur accepte ou refuse le prix affiché. Une acceptation crée une réponse. L'expéditeur examine les documents fictifs et choisit le transporteur pour confirmer une réservation ; les autres réponses sont alors fermées. Une seule demande correspond à un camion et un trajet complet. Il n'y a pas de groupage ni de tournée multi-arrêts.

La démo simule les états de livraison et de commission. Aucun paiement n'est exécuté.

## Données et historique

Les valeurs de démonstration proviennent de `src/lib/demo-routes.ts` et des paramètres locaux. Les enregistrements utilisent localStorage ; les fichiers fictifs utilisent IndexedDB. Aucun compte ou projet Supabase n'est nécessaire.

L'implémentation complète d'origine utilisait des intégrations externes et des fonctions PostgreSQL. Les migrations SQL conservées documentent ce travail historique ; elles ne sont pas exécutées par la démo publique. Voir [l'architecture actuelle](../../docs/architecture.md).
