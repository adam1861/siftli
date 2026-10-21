# Moteur de tarification Siftli

**État du code relu le 21 octobre 2026.** Cette note décrit le modèle du dépôt, pas une vérification de la configuration de production. Les valeurs diesel et l’exécution planifiée doivent être lues dans Supabase; les secrets TomTom restent côté serveur. Les tarifs ADM du dépôt doivent être confirmés auprès de la source officielle avant usage opérationnel. Le prix accepté est réglé directement en espèces au transporteur; la commission Siftli est suivie séparément.

## Objet

Le moteur fournit une **estimation indicative du prix d’une course**, en MAD, à partir de l’itinéraire, du type de camion, du poids de la marchandise et des paramètres de coût Siftli. Il aide l’expéditeur à comparer et le transporteur à préparer son offre. Le montant final reste celui proposé par le transporteur et accepté par l’expéditeur.

Le calcul principal est dans [`src/lib/pricing.ts`](../src/lib/pricing.ts). Les paramètres sont enregistrés dans la table Supabase `public.pricing_parameters`; l’espace Admin permet de les modifier.

## Données utilisées

| Paramètre | Origine / méthode d’obtention | Fréquence d’actualisation | Utilisation | Valeur locale par défaut |
|---|---|---|---|---:|
| Prix du diesel (`diesel_price_mad`) | API OpenVan.camp : prix national marocain du diesel en MAD/L (`data.MA.prices.diesel`). L’horodatage de la donnée source est conservé. | Vérification automatique chaque jour à 05:00, selon le fuseau configuré pour PostgreSQL. La source peut publier une nouvelle valeur moins souvent. Modifiable manuellement par un Admin. | Calcul du carburant | 12,00 MAD/L |
| Consommation porte-conteneur (`flatbed_consumption_l_per_100km`) | Hypothèse de consommation Siftli pour le porte-conteneur, enregistrée dans le champ de compatibilité `flatbed_consumption_l_per_100km`. | Pas de synchronisation automatique ; changement manuel par un Admin. | Litres/100 km | 32 |
| Consommation bâché (`curtainsider_consumption_l_per_100km`) | Hypothèse de consommation Siftli, configurable par un Admin. | Pas de synchronisation automatique ; changement manuel par un Admin. | Litres/100 km | 31 |
| Consommation porteur citerne (`box_truck_consumption_l_per_100km`) | Hypothèse de consommation Siftli pour le porteur citerne, enregistrée dans le champ de compatibilité `box_truck_consumption_l_per_100km`. | Pas de synchronisation automatique ; changement manuel par un Admin. | Litres/100 km | 28 |
| Consommation frigorifique (`refrigerated_consumption_l_per_100km`) | Hypothèse de consommation Siftli, configurable par un Admin. | Pas de synchronisation automatique ; changement manuel par un Admin. | Litres/100 km | 34 |
| Coût du chauffeur (`driver_cost_per_hour_mad`) | Hypothèse de coût horaire Siftli, configurable par un Admin. | Pas de synchronisation automatique ; changement manuel par un Admin. | MAD par heure estimée | 45 MAD/h |
| Coût du véhicule (`vehicle_cost_per_km_mad`) | Hypothèse de coût au kilomètre Siftli, configurable par un Admin. | Pas de synchronisation automatique ; changement manuel par un Admin. | MAD par kilomètre estimé | 3,50 MAD/km |
| Distance et durée routières | API [TomTom Calculate Route](https://docs.tomtom.com/routing-api/documentation/tomtom-maps/v1/calculate-route), appelée côté serveur avec un profil commercial poids lourd (`truck`), les restrictions routières disponibles et `traffic=true`. Le profil de référence est un semi-remorque de 40 t, 5 essieux, 16,5 × 2,55 × 4 m. | Calcul à la demande ; résultat réutilisé jusqu’à 5 minutes dans le cache mémoire du navigateur. L’API est appelée avec `departAt=now` : le trafic décrit les conditions au moment du calcul. | Distance pour le carburant et le véhicule ; durée avec trafic pour le coût chauffeur | Selon l’itinéraire |
| Péage ADM (`adm_toll_tariffs`) | Grille officielle ADM, importée par gare d’entrée, gare de sortie et classe du véhicule. La classe est enregistrée sur chaque camion. | Contrôle manuel lorsque ADM modifie sa grille ; dernière grille intégrée le 19/10/2026. Aucune vérification quotidienne. | Somme des péages des tronçons ADM associés au trajet | Casablanca–Rabat : 25 / 36 / 43 MAD pour les classes 1 / 2 / 3 |
| Marge transporteur (`carrier_margin_percent`) | Paramètre commercial défini par Siftli, configurable par un Admin. | Pas de synchronisation automatique ; changement manuel par un Admin. | Marge incluse dans le prix transporteur | 20 % |
| Commission transporteur (`platform_fee_percent`) | Paramètre commercial défini par Siftli, configurable par un Admin. | Pas de synchronisation automatique ; changement manuel par un Admin. | Commission due par le transporteur à Siftli, en dehors du montant payé en espèces par l’expéditeur | 8 % |
| Facteur routier (`road_distance_factor`) et vitesse moyenne (`average_speed_kmh`) | Anciens paramètres de l’estimation à vol d’oiseau et à vitesse fixe. | Conservés en base pour compatibilité historique ; non utilisés dans les estimations actuelles. | Aucun dans le calcul courant | 1,28 et 55 km/h (valeurs historiques) |

Les valeurs de la dernière colonne sont les replis définis dans le code et la migration initiale. En production, la ligne `id = 1` de Supabase fournit les valeurs courantes. Le prix du diesel réellement utilisé peut donc différer de 12 MAD/L. Les paramètres non synchronisés sont des hypothèses du modèle, et non des mesures télématiques de camions individuels. La clé TomTom est la variable serveur `TOMTOM_API_KEY`; elle ne doit jamais être exposée au navigateur. Les tarifs ADM restent indépendants de TomTom.

L’ancien paramètre `toll_reserve_per_km_mad` reste stocké pour compatibilité avec l’administration historique, mais il n’est plus utilisé dans le calcul du péage ni dans le prix conseillé.

## Étapes du calcul

### 1. Itinéraire routier et durée TomTom

Les villes marocaines prises en charge sont normalisées puis envoyées à l’API TomTom côté serveur via `/api/route-estimate`. La clé `TOMTOM_API_KEY` reste côté serveur. TomTom calcule l’itinéraire le plus rapide pour un véhicule commercial en mode `truck`, avec `traffic=true`, `departAt=now` et le profil de semi-remorque indiqué dans le tableau :

```text
distance (km) = longueur de l’itinéraire TomTom, arrondie au dixième de kilomètre
durée routière (h) = durée TomTom avec les conditions de circulation disponibles au moment du calcul
```

La réponse fournit aussi le retard dû au trafic lorsqu’il est disponible. L’interface affiche l’heure de départ de l’estimation et le retard inclus. Le trajet est calculé pour un départ **maintenant**, même si le chargement est prévu plus tard : le trafic observé n’est donc pas une prévision garantie pour la date de chargement. Le navigateur réutilise la même estimation pendant cinq minutes ; une nouvelle requête après expiration recalcule la route. Ce cache ne constitue pas un suivi en temps réel. L’estimation utilise un semi-remorque de référence, car les dimensions complètes de chaque camion ne sont pas encore collectées. Les restrictions poids lourds dépendent de la couverture cartographique TomTom et ne garantissent pas l’absence de restrictions manquantes.

### 2. Consommation et carburant

Le poids ajuste la consommation de base du camion :

```text
facteur de charge = 0,9 + 0,005 × poids borné entre 0 et 40 tonnes
consommation ajustée (L/100 km) = consommation de base × facteur de charge
carburant (MAD) = distance × consommation ajustée ÷ 100 × prix diesel (MAD/L)
```

Les nouveaux choix de camion sont **frigorifique**, **bâché**, **porte-conteneur** et **porteur citerne**. Chaque type sélectionne sa consommation de référence dans les paramètres. Pour préserver les valeurs déjà enregistrées dans Supabase, le porte-conteneur utilise le champ historique `flatbed_consumption_l_per_100km` et le porteur citerne le champ `box_truck_consumption_l_per_100km`; l’interface Admin affiche désormais les noms des nouveaux types. Les valeurs historiques `Flatbed` et `Box truck` restent acceptées pour les enregistrements existants. Si l’expéditeur choisit « Tout camion compatible », le modèle prend la consommation porte-conteneur comme référence ; lorsqu’un camion précis est sélectionné, son type enregistré détermine la consommation.

### 3. Chauffeur et véhicule

La durée est estimée ainsi :

```text
durée routière = durée calculée par TomTom
durée rémunérée du chauffeur = durée routière + 2 heures de provision hors conduite
coût chauffeur (MAD) = durée rémunérée × coût horaire du chauffeur
coût véhicule (MAD) = distance × coût véhicule par km
```

Les deux heures ajoutées représentent une provision fixe pour les temps hors conduite dans ce modèle simplifié. Le prix du carburant et le coût du véhicule utilisent la distance routière TomTom, pas une distance directe corrigée. Si TomTom ne calcule pas l’itinéraire, la recherche publique et la création d’une demande ne remplacent pas la route par une distance approximative. Dans le formulaire d’offre transporteur, l’estimation automatique est alors indisponible, mais le transporteur peut toujours saisir une offre manuelle à partir du prix indicatif de l’expéditeur.

### 4. Péages ADM

Le péage n’est plus estimé au kilomètre. Siftli applique d’abord les correspondances ville-gare vérifiées. Pour les autres villes, le calcul part des accès ADM associés à la ville et cherche le parcours le moins cher dans le réseau des liaisons publiées par ADM. Les liaisons sans tarif sont exclues du calcul; seuls les tronçons tarifés apparaissent dans le détail :

```text
péage ADM (MAD) = somme des tarifs ADM des tronçons gare d’entrée → gare de sortie retenus
```

La classe ADM dépend des caractéristiques physiques de l’ensemble (hauteur au niveau de l’essieu avant, nombre d’essieux et longueur), pas de sa carrosserie (« plateau », « bâché » ou « frigorifique »). Selon [la classification officielle ADM](https://www.adm.co.ma/fr/votre-classe-de-vehicule), les véhicules ou ensembles de plus de deux essieux et de plus de 1,30 m de haut au niveau de l’essieu avant relèvent de la classe 3. C’est le cas de référence préselectionné dans Siftli pour les semi-remorques standards. Le transporteur doit confirmer la classe de l’ensemble tracteur-remorque; les autres configurations peuvent relever d’une autre classe. Cette règle s’applique aux nouveaux camions et à l’estimation type; les classes des camions déjà enregistrés ne sont pas modifiées automatiquement.

La grille est enregistrée dans `public.adm_toll_tariffs` et référencée à la [grille officielle ADM](https://www.adm.co.ma/fr/grille-tarifaire-sur-le-reseau). La migration a importé 584 liaisons tarifaires avec leurs trois classes. La table conserve le lien de source et la date de vérification. ADM Trafic permet également de préparer un trajet et de consulter les péages ; la [FAQ ADM](https://www.adm.co.ma/fr/faq/comment-puis-je-avoir-des-informations-sur-les-tarifs-peage) renvoie vers ce service.

La table `public.adm_city_route_toll_legs` conserve les parcours ville-gare déjà vérifiés. La fonction `get_adm_toll_quote` couvre aussi les autres paires grâce au graphe des 584 tarifs ADM et aux accès urbains enregistrés dans `public.adm_city_toll_access_gates`. Les tronçons de liaison sans péage enregistrés dans `public.adm_toll_gate_connectors` servent uniquement à relier des segments contigus.

Le graphe est recherché avec les tarifs de classe 3, puis le tarif de chaque tronçon est recalculé selon la classe du camion. Une estimation automatique est rejetée si son total classe 3 dépasse 1,10 MAD par kilomètre de distance TomTom; ce filtre écarte les détours tarifaires manifestement excessifs. Les correspondances exactes vérifiées ont priorité sur ce calcul. Une correspondance estimée est signalée dans l’interface et doit être confirmée avec le transporteur. Les gares parcourues proviennent du réseau de tarifs ADM, pas d’un suivi GPS du camion ni d’un calcul des gares rencontrées le long d’une géométrie routière.

Si aucune route ADM plausible ne peut être établie, si un tarif manque ou si la classe du camion n’est pas renseignée, le péage n’est pas remplacé par une valeur au kilomètre. Le calcul met le péage à zéro dans son modèle, affiche le prix comme **provisoire, péage exclu**, et invite à confirmer le montant. Les offres finales restent décidées par le transporteur et l’expéditeur.

### 5. Prix transporteur et commission Siftli

Le coût de base additionne les composantes non arrondies :

```text
coût transporteur = carburant + chauffeur + véhicule + péage ADM confirmé
prix transporteur = arrondi au multiple de 50 MAD de (coût transporteur ÷ (1 − marge transporteur / 100))
commission Siftli = prix accepté × commission transporteur / 100 (due séparément par le transporteur)
prix indicatif payé par l’expéditeur = prix transporteur, réglé en espèces au transporteur
```

La marge de 20 % est une marge sur le prix transporteur : le moteur divise le coût par `0,80`. Elle ne correspond pas à l’ajout de 20 % au coût.

Le code calcule aussi une fourchette interne de `prix conseillé − 6 %` à `prix conseillé + 6 %`, arrondie par pas de 50 MAD. Ces bornes ne sont pas affichées actuellement dans l’interface.

## Exemple indicatif

Exemple illustratif d’une réponse TomTom de **281 km** et **5,1 h**, avec un porte-conteneur de **classe ADM 1**, **18,5 tonnes**, le trajet Casablanca–Marrakech, un diesel à 12 MAD/L et les valeurs locales par défaut. Pour ce trajet, la grille ADM donne 83 MAD entre Nouaceur et Marrakech Palmeraie. La distance et la durée renvoyées par l’API peuvent varier selon l’heure du calcul :

| Composante | Calcul | Montant affiché |
|---|---|---:|
| Facteur de charge | `0,9 + 18,5 × 0,005` | 0,9925 |
| Consommation ajustée | `32 × 0,9925` | 31,76 L/100 km |
| Carburant | `281 × 31,76 ÷ 100 × 12` | 1 071 MAD |
| Chauffeur | `(5,1 + 2) × 45` | 320 MAD |
| Véhicule | `281 × 3,50` | 984 MAD |
| Péage ADM | `Nouaceur → Marrakech Palmeraie, classe 1` | 83 MAD |
| Coût de base non arrondi | Somme des valeurs non arrondies | 2 456,95 MAD |
| Prix transporteur | `2 456,95 ÷ (1 − 0,20)`, arrondi à 50 | **3 050 MAD** |
| Commission due à Siftli | `3 050 × 0,08` | 244 MAD |
| Montant indicatif payé en espèces au transporteur | Égal au prix transporteur ; la commission n’est pas ajoutée | **3 050 MAD** |

Les valeurs de l’exemple sont illustratives. Le prix réel dépend de la distance obtenue et des paramètres présents dans Supabase au moment du calcul.

## Origine et actualisation des paramètres

- Les paramètres de coût sont lus dans `public.pricing_parameters`.
- La fonction Supabase `public.admin_update_pricing_parameters(jsonb)` réserve la modification de ces paramètres aux comptes Admin.
- Une tâche `pg_cron` appelle chaque jour à 05:00 l’API [`openvan.camp/api/fuel/prices`](https://openvan.camp/api/fuel/prices?source=siftli-xi.vercel.app), lit le prix diesel du Maroc en MAD par litre et met à jour la référence dans Supabase. La table conserve le prix, la source, la date de la donnée publiée, l’heure de la dernière vérification et son état (`pending`, `fresh`, `error` ou `manual`).
- Une vérification quotidienne ne signifie pas que le prix de la source change quotidiennement. En cas d’échec, le dernier prix enregistré est conservé et l’état signale l’erreur.
- Un Admin peut saisir le prix manuellement. Le prochain appel quotidien réussi à OpenVan peut ensuite remplacer cette valeur par la référence publiée par la source.
- Le prix de diesel est une référence nationale en MAD/L, pas un prix garanti dans une station précise.

## Où le résultat est utilisé

- **Guide des prix expéditeur :** affiche le prix conseillé et le détail des composantes.
- **Recherche publique :** calcule une estimation pour chaque camion compatible et trie les camions par prix estimé.
- **Création d’une demande :** enregistre le prix conseillé dans `shipments.indicative_price_mad` comme montant indicatif par trajet.
- **Offre transporteur :** le transporteur peut saisir son propre prix ; celui-ci remplace l’estimation pour la décision de réservation.

## Mise à jour des tarifs ADM

La grille ADM n’est pas une donnée quotidienne. L’équipe Siftli doit vérifier la [grille officielle](https://www.adm.co.ma/fr/grille-tarifaire-sur-le-reseau) lorsqu’ADM annonce un changement, puis importer et vérifier les nouveaux montants et leur date de consultation. Le champ `source_checked_at` correspond à la date de la grille importée ; il ne garantit pas à lui seul qu’ADM n’a rien changé depuis. Les tarifs ne sont pas modifiés par la synchronisation quotidienne du diesel.

Les tarifs source sont vérifiés sur la [grille officielle ADM](https://www.adm.co.ma/fr/grille-tarifaire-sur-le-reseau). Les accès ville-gare et connecteurs doivent être révisés lorsque le réseau change. Pour confirmer un itinéraire réel, le transporteur doit vérifier les gares et sa classe de véhicule dans ADM Trafic; une estimation du graphe n’est pas une facture de péage.


## Tarification des demandes récurrentes

Une demande quotidienne, hebdomadaire ou personnalisée conserve la même unité de tarification : le prix calculé est **par trajet**. La fréquence et les jours choisis planifient les passages ; ils ne multiplient pas l’estimation en un total hebdomadaire ou mensuel. Par exemple, une demande à 3 650 MAD avec trois jours sélectionnés correspond à 3 650 MAD par passage, sous réserve de l’offre finale du transporteur.
