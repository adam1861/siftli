# Moteur de tarification Siftli

**État du modèle : 21 octobre 2026.** Cette documentation décrit le calcul implémenté dans l’application et le schéma Supabase associé. Les paramètres modifiables en production sont lus dans la ligne 1 de public.pricing_parameters. La clé TomTom reste côté serveur.

## Résultat métier

Pour une expédition, Siftli calcule un **prix recommandé fixe, par trajet, en MAD**. L’expéditeur voit ce prix avant d’envoyer sa demande. Chaque transporteur compatible peut accepter exactement ce montant ou refuser la demande. Il n’y a ni prix libre, ni contre-offre, ni sélection ou paiement en ligne.

Une acceptation du transporteur enregistre une réponse au prix fixe, sans réserver la demande. Plusieurs transporteurs peuvent répondre tant que la demande reste ouverte. L’expéditeur consulte les documents de l’entreprise, du chauffeur et du camion, puis choisit un transporteur ; cette sélection crée la réservation dans la même transaction Supabase et ferme les autres réponses en attente. Un refus laisse la demande ouverte. L’expéditeur peut supprimer sa demande tant qu’aucune réservation n’existe ; après réservation, la suppression n’est plus permise.

Chaque demande correspond à une expédition et à un camion. Il n’y a pas de chargement partagé entre plusieurs expéditions. La fréquence quotidienne, hebdomadaire ou personnalisée planifie des trajets répétés ; le prix affiché reste le prix d’un trajet.

## Données du calcul

| Donnée | Source et méthode | Actualisation | Rôle |
|---|---|---|---|
| Distance et durée routières | API TomTom appelée par le serveur avec un profil poids lourd, les restrictions de circulation disponibles et le trafic actuel | À chaque estimation ; résultat mis en cache côté navigateur pendant 5 minutes | Distance pour le carburant et le véhicule ; durée pour le chauffeur |
| Prix du diesel | API OpenVan.camp, référence nationale du diesel marocain en MAD/L, conservée dans Supabase avec la source et la date publiée | Vérification quotidienne à 05:00 par la tâche Supabase ; un changement de valeur dépend de la publication de la source | Calcul du carburant |
| Consommation du camion | Hypothèse Siftli par type de camion, modifiable par un Admin | Modifiée par un Admin | Calcul du carburant |
| Coût horaire du chauffeur | Hypothèse Siftli, modifiable par un Admin | Modifiée par un Admin | Calcul du chauffeur |
| Coût du véhicule par kilomètre | Hypothèse Siftli, modifiable par un Admin | Modifiée par un Admin | Calcul du véhicule |
| Péage ADM | Grille officielle importée par gare d’entrée, gare de sortie et classe ; Siftli utilise la classe 3 par défaut pour les camions | À réviser quand ADM modifie sa grille ; pas de vérification quotidienne | Somme des péages du parcours ADM associé |
| Marge transporteur | Paramètre commercial Siftli | Modifiée par un Admin | Intégrée au prix fixe transporteur |
| Commission Siftli | Pourcentage enregistré dans les paramètres de tarification | Modifiée par un Admin ; le taux et le montant du devis sont figés sur chaque nouvelle demande | Ajoutée au prix payé en espèces par l’expéditeur ; le transporteur la reverse périodiquement à Siftli |

Les quatre types proposés sont frigorifique, bâché, porte-conteneur et porteur citerne. Les consommations initiales dans le code sont respectivement 34, 31, 32 et 28 L/100 km. En base, les noms historiques des champs de consommation sont conservés : porte-conteneur utilise le champ flatbed et porteur citerne le champ box truck.

Les valeurs initiales du code sont 12 MAD/L pour le diesel, 45 MAD/h pour le chauffeur, 3,50 MAD/km pour le véhicule, 20 % pour la marge transporteur et 8 % pour la commission Siftli. En production, Supabase fournit les paramètres courants ; le prix diesel réel peut donc différer de la valeur initiale.

La classe ADM dépend des essieux et de la hauteur du véhicule, et non de sa carrosserie. Siftli présélectionne la classe 3 pour ses estimations de camions. Le transporteur doit confirmer la classe réelle de son ensemble tracteur-remorque. Les tarifs sont consultables sur la [grille officielle ADM](https://www.adm.co.ma/fr/grille-tarifaire-sur-le-reseau) et les détails de classification sur la [page ADM dédiée aux classes de véhicules](https://www.adm.co.ma/fr/votre-classe-de-vehicule).

TomTom calcule le trajet avec le trafic disponible au moment de la demande. Une estimation faite aujourd’hui ne garantit pas les conditions de circulation à la date future de chargement. Le profil utilisé est un semi-remorque de référence, car les dimensions détaillées de tous les camions ne sont pas renseignées.

## Formules

Pour la consommation, le poids de la marchandise ajuste la valeur de base du type de camion :

- Facteur de charge = 0,9 + 0,005 × min(poids en tonnes, 40)
- Consommation ajustée = consommation de base × facteur de charge
- Carburant = distance TomTom × consommation ajustée / 100 × prix diesel

Le chauffeur et le véhicule sont calculés ainsi :

- Durée rémunérée = durée TomTom + 2 heures de provision
- Coût du chauffeur = durée rémunérée × coût horaire du chauffeur
- Coût du véhicule = distance TomTom × coût véhicule par kilomètre

Le prix final est déterminé ainsi :

- Coût transporteur = carburant + chauffeur + véhicule + péage ADM connu
- Prix transporteur = coût transporteur / (1 − marge transporteur), arrondi au multiple de 50 MAD le plus proche
- Commission Siftli = prix transporteur × taux de commission Siftli, arrondie au MAD
- Prix recommandé total = prix transporteur + commission Siftli

La marge de 20 % est calculée sur le prix transporteur : le moteur divise le coût par 0,80. Ce n’est pas une majoration de 20 % du coût.

Il n’existe plus de frais de chargement dans le modèle. Le détail carburant, chauffeur, véhicule et péage est déjà compris dans le montant transporteur ; ces lignes ne s’ajoutent pas une deuxième fois au total. La commission Siftli s’ajoute à ce montant. L’expéditeur paie le total recommandé en espèces au transporteur ; le transporteur reçoit cette somme, puis reverse périodiquement la commission à Siftli.

## Péages et estimation provisoire

Le péage est calculé à partir des liaisons de la grille ADM et des correspondances entre villes et gares. Siftli additionne les tronçons associés au parcours, en classe 3 par défaut. Le détail affiche les gares et les montants lorsque la correspondance est connue.

Si aucune correspondance tarifaire plausible n’est disponible, le péage n’est pas remplacé par un forfait au kilomètre : il est exclu du calcul et l’estimation est indiquée comme provisoire, péage non inclus. Le transporteur doit confirmer le montant avant le trajet. Les liaisons tarifaires ADM sont actualisées lorsque la grille officielle change, indépendamment de la vérification quotidienne du diesel.

## Réservation et règlement

Quand un transporteur accepte le prix fixe, Siftli enregistre sa réponse pour examen par l’expéditeur. La réservation est créée uniquement lorsque l’expéditeur choisit ce transporteur après avoir vérifié ses documents. Siftli enregistre alors :

- le montant total en espèces que l’expéditeur paie directement au transporteur, commission comprise pour les nouvelles demandes ;
- le pourcentage et le montant exact de commission inclus dans le devis, dus par le transporteur à Siftli ;
- le statut de règlement de cette commission, suivi par l’équipe Siftli.

Le paiement de l’expéditeur est hors plateforme, en espèces au transporteur, selon les modalités du trajet. Siftli ne traite pas ce paiement par ChariPay ou par une autre passerelle. Le transporteur reçoit le total, conserve le montant du transport et reverse la commission incluse à Siftli selon la périodicité convenue. L’Admin peut marquer cette commission comme reçue après son règlement.

## Stockage et interfaces

- Les paramètres de coût sont stockés dans public.pricing_parameters.
- Le prix total figé de chaque nouvelle demande est enregistré dans public.shipments.indicative_price_mad ; il inclut la commission, dont le taux et le montant exact sont enregistrés avec le devis.
- La distance routière est enregistrée avec la demande ; l’estimation de durée est calculée à partir de TomTom.
- La réponse du transporteur est enregistrée dans public.carrier_offers au prix fixe calculé ; une acceptation reste en attente du choix de l’expéditeur.
- Le choix du transporteur par l’expéditeur crée une ligne dans public.bookings, qui conserve la date de confirmation de vérification des documents, le total payé en espèces, la commission comprise dans les nouvelles demandes et son état de règlement. Les demandes historiques conservent leur ancien mode de calcul.
- Les demandes sans réservation peuvent être supprimées via remove_unbooked_shipment ; elles ne prennent pas un statut « annulé ».

La fonction public.admin_update_pricing_parameters(jsonb) réserve la modification des hypothèses aux Admins. La fonction public.carrier_respond_to_shipment(uuid, uuid, boolean) vérifie l’état de la demande et la compatibilité du camion, puis enregistre une acceptation ou un refus au prix fixe sans créer de réservation. La fonction public.shipper_select_carrier_offer(uuid, boolean) crée la réservation après la confirmation de vérification des documents ; le verrouillage de la demande empêche deux choix simultanés.

## Limites du modèle

Le tarif reste une estimation de coûts, pas une promesse d’itinéraire sans incident ni une facture ADM. Le prix diesel est une référence nationale ; la consommation est une hypothèse par type de camion ; le coût horaire du chauffeur inclut une provision fixe de deux heures. Le trafic TomTom et les restrictions poids lourds dépendent de leur couverture cartographique et peuvent évoluer avant le chargement.
