# Siftli — implementation status and product plan

**Current code reviewed: 21 October 2026.** This status summary describes the repository and local migrations, not a fresh production audit. Provider credentials, scheduled jobs, remote migration history, and production behavior were not checked during this update.

## What is implemented in this repository

| Area | Current source state | Readiness boundary |
|---|---|---|
| Public marketplace | Guest search, route map, public information pages, French/English/Arabic UI | Live results and road geometry depend on configured services. |
| Shipper workspace | Shipment requests at a calculated fixed recommended price, removal of open unbooked requests, carrier accept/decline responses, shipper selection after document review, bookings, reviews, profile | A request can be removed only before booking; choosing an accepted response creates the booking and reserves it. The shipper pays the carrier directly in cash. |
| Carrier workspace | Fleet, availability, compatible fixed-price requests, accept/decline responses, documents, earnings, reviews, booking status | A booking assigns one truck to the shipment's full route. No native mobile app or live GPS tracking. |
| Admin workspace | Carrier and document review, operations, pricing controls, operational indicators | Admin role is assigned to a trusted account outside signup. |
| Pricing | Deterministic cost estimates using TomTom truck routes, editable assumptions, diesel reference data, and mapped ADM tolls | Representative truck dimensions; no future-traffic forecast, learned pricing model, or calibrated carrier-specific costs. |
| Booking/settlement | Carrier acceptance is a response for shipper review; the shipper confirms the booking by choosing an accepted offer after checking documents. The shipper pays the gross recommended total in cash to the carrier, including Siftli's commission, which the carrier remits periodically | New requests snapshot the commission rate and amount; older requests retain their previous calculation. The old ChariPay route handlers have been removed locally. |
| Data and access | Supabase Auth, PostgreSQL, RLS, private document storage, database workflow functions | Production policies, storage, secrets, and migration history need environment-level checks. |

The implementation is a single Next.js 16.4.2 App Router application using React 19, TypeScript, Tailwind CSS 4, Leaflet, and Supabase. No separate FastAPI service, React Native app, Redis service, or PostGIS routing service is present. See web/README.md for local setup and server-side environment variables.

The latest local migrations retire shared-route fields, assign accepted shipments to a dedicated truck, allow removal of unbooked requests, and remove shipment/booking cancellation states and legacy demo rows. The last recorded production audit (19 October) found migration-history drift when ten local migrations existed. Supabase was rechecked on 21 October, and the commission inclusion and quote snapshot migrations are applied remotely; reconcile any older migration-history drift before applying other migrations.

## Current workflow summary

A shipper creates a request with the calculated recommended total, including Siftli's commission, which is fixed for that request. The shipper can remove the request while it is still open and unbooked; this also removes its carrier responses. Verified carriers with a compatible truck can accept or decline it. Accepted responses remain available for the shipper to compare, including the carrier documents; choosing one response creates the single booking and reserves the request. Booked shipments cannot be cancelled or removed in the app. The shipper pays the full total directly to the carrier in cash. The carrier receives the full amount and remits Siftli's included commission periodically. Carriers can update confirmed bookings to in-transit and delivered; participants can review after delivery.

The app does not create carrier trip plans or shared-route allocations. Each accepted shipment is assigned to one compatible truck for its complete route. Automatic return-load discovery and ranking are also future work. See web/docs/moteur-tarification.md for pricing details and web/docs/rapport-test-global.md for dated production observations versus code-level status.

## Next priorities

1. Validate open-request removal before booking, blocked removal after booking, fixed-price carrier acceptance/refusal, shipper selection after document review, commission tracking, and delivery in a dedicated non-production environment.
2. Run the full workflow, RLS, document storage, dedicated-truck availability, and review checks in a dedicated non-production environment.
3. Reconcile Supabase migration history and verify deployment secrets and scheduled jobs before another remote schema change.
4. Design and measure a backhaul matching policy before describing automatic return-load optimization as a product capability.
5. Validate real carrier costs, truck restrictions, document expiry operations, legal responsibilities, insurance, invoicing, and settlement before a broad launch.

## Original product and architecture proposal

The detailed blueprint below preserves the original product and technical proposal. Any older negotiation-based pricing references are superseded: the current product uses a fixed calculated request price that carriers accept or decline. Recommendations for a separate backend, mobile apps, providers, roadmap, and launch targets are planning material, not the as-built architecture or verified status. The implementation summary above is the source of truth for what exists in this repository.

---
## Original technical blueprint
PRODUCT BLUEPRINT • VERSION 1.0 • OCTOBER 2026
Siftli is a digital freight marketplace connecting businesses that need to transport large quantities of goods with truck owners, logistics companies, and drivers.
Its two main innovations are:
1. Intelligent Pricing Engine: Calculates recommended freight prices using fuel costs, distance, traffic, truck specifications, and other operational variables, with a fixed price that compatible carriers can accept or decline.
2. Empty-Return Optimization: Matches trucks completing deliveries with new shipments along their return routes, allowing carriers to generate additional revenue and shippers to benefit from discounted transport.
We'll design it for an initial launch in Morocco, with the architecture ready for expansion to other countries.
1. Product structure
I recommend building three interfaces powered by one shared backend.
Shipper
Web / Mobile

Carrier
Mobile-first

Admin
Web dashboard


Siftli Backend API
Authentication • Shipments • Bookings • Payments • Tracking

Pricing Engine


Return Matching



PostgreSQL + PostGIS • Redis • File Storage



Platform A — Shipper
The customer is a business such as a steel distributor, wood wholesaler, construction company, manufacturer, or warehouse operator.
Feature	Description	Priority
Registration	Company account and verification	MVP
Shipment creation	Pickup, destination, cargo, tonnage, dates	MVP
Recommended price	Automatic transport price calculation	MVP
Find carriers	Compatible trucks and fixed-price requests	MVP
Carrier decision	Accept or reject the fixed recommended price	MVP
Booking	Confirm driver and truck	MVP
Shipment status	Pickup, in transit, delivered	MVP
Reviews	Rate carriers after delivery	V1.1
Live tracking	Follow truck position on map	V1.1
Payment and settlement	Shipper pays the gross total to the carrier; carrier remits included commission to Siftli	Current implementation
Platform B — Carrier
One carrier organization can own multiple trucks and employ multiple drivers. We should not assume the driver owns the truck.
Feature	Description	Priority
Registration	Driver or transport company onboarding	MVP
Fleet management	Truck type, capacity, dimensions	MVP
Availability	Specify where and when a truck is free	MVP
Shipment discovery	Browse compatible requests	MVP
Pricing	Review the fixed recommended price and accept or decline	MVP
Empty return	Publish destination and return schedule	MVP
Return opportunities	Receive backhaul suggestions	MVP
Booking management	Confirm and update transportation jobs	MVP
Navigation / GPS	Location updates and route guidance	V1.1
Earnings dashboard	Revenue, trips, empty-distance reduction	V1.1
Platform C — Admin dashboard
The Siftli team must be able to approve transporters, inspect submitted documents, review shipments and offers, resolve booking disputes, adjust pricing parameters, manually arrange bookings, and monitor return-trip performance. Shippers remove only open, unbooked requests; confirmed bookings stay in the delivery workflow.
This is essential for launching an operational marketplace rather than just a prototype.

2. Complete technical stack
Layer	Recommended technology	Reason
Shipper frontend	Next.js + TypeScript	Web-first B2B experience
Carrier frontend	React Native + Expo	Mobile-oriented driver experience
Admin dashboard	Next.js	Reuse components and TypeScript
Backend	FastAPI (Python)	Integrates naturally with optimization and ML
Database	PostgreSQL + PostGIS	Relational data and geospatial searches
Cache / jobs	Redis + Celery	Background matching, notifications
Pricing engine	Python + Pandas	Transparent formulas, future ML
Optimization	Google OR-Tools	Route and assignment optimization
Map services	Google Maps Routes API or evaluated truck-routing provider	Distance, route duration, traffic
Authentication	JWT-based sessions + OTP	Account security
Storage	S3-compatible object storage	Truck documents, invoices, proof of delivery
Notifications	Push + SMS / WhatsApp through providers	Booking updates
Hosting	Vercel + containerized backend	Separate frontend and API deployment
Architecture decision: Start with a modular monolith, not microservices. FastAPI can host separate Pricing, Matching, Shipment and Booking modules without introducing unnecessary network and deployment complexity.
One important technical consideration: standard passenger-car routes cannot automatically be trusted for heavy goods vehicles. The routing provider must be evaluated for truck dimensions, weight restrictions, forbidden roads, and hazardous-goods restrictions where applicable.
Google's current Routes API supports traffic-aware estimates, but these are more expensive than basic routing calls.

Google for Developers
+1


 We can use normal routing to filter candidates and request more expensive route computations only for shortlisted matches.

3. User journeys
A. Standard transport booking
1. Shipper creates a shipment: cargo specifications, pickup location, destination, schedule.
2. Siftli Pricing Engine calculates the recommended fixed price for the shipment request.
3. Matching Engine identifies eligible trucks that can carry the cargo.
4. The shipper publishes the request at that price; a compatible carrier accepts or declines it.
5. Driver receives pickup details, transports the goods, and confirms delivery.
6. Shipment is closed and the final accepted price is saved for future calibration.

B. Empty-return booking
Outbound
Casablanca → Marrakech

Truck transporting steel, with an estimated unloading time of 14:00.

Truck available
Marrakech, from 15:00

The system searches for new shipments headed toward Casablanca or nearby destinations.

Return match
Marrakech → Settat

Compatible wood shipment with an acceptable pickup time and return detour.

Both parties receive a proposed discounted freight price.

The return journey does not have to be the exact inverse of the outbound route. A shipment can be useful even when its destination is only partway along the carrier's intended return route.

4. Innovation #1 — Intelligent Pricing Engine
I recommend a transparent pricing engine combining operational cost modeling and market information. The calculated request price remains fixed; the carrier accepts or declines it.
We should not begin with a black-box machine-learning model. Initially, Siftli will not possess enough real transport transactions to train a reliable one.
4.1 Pricing formulation
Define:
- \(d\): travel distance in km
- \(t\): estimated trip duration in hours
- \(q\): cargo weight in tonnes
- \(f\): diesel price in MAD/L
- \(c(q,v)\): truck fuel consumption in L/100 km, dependent on load and vehicle
- \(c_h\): driver and operational cost per hour
- \(c_k\): maintenance, tyres and depreciation per km
- \(C_p\): tolls and directly chargeable expenses
- \(C_l\): loading/unloading and waiting expenses
- \(C_r\): empty repositioning cost
- \(m\): desired carrier margin
A baseline model is:
\[
C_{\text{fuel}}=\frac{d}{100}\times c(q,v)\times f
\]

\[
C_{\text{operating}}=
C_{\text{fuel}}+
tc_h+
dc_k+
C_p+C_l+C_r
\]

The suggested carrier charge is:
\[
\boxed{P_{\text{carrier}}=\frac{C_{\text{operating}}}{1-m}}
\]

If \(m=0.20\), this targets a 20% margin on revenue, not a 20% markup on cost.
The shipper-facing recommended price can add the platform's service fee, accounting for applicable taxes and the actual billing model.
4.2 Interactive pricing example
This calculator uses illustrative assumptions, not verified Moroccan market prices.
Siftli Price Simulator
Estimated freight price · MAD

SUGGESTED SHIPPER PRICE
3 877 MAD
Carrier charge: 3 590 MAD · Platform fee: 287 MAD
Distance300 km




Diesel price (MAD/L)

Consumption32 L/100 km




Trip duration6 hours




Carrier margin20%





Platform fee8%







Cost breakdown
Fuel
1 152 MAD




Driver / time
270 MAD




Vehicle / distance
1 050 MAD




Tolls & handling
400 MAD





Assumed driver cost: 45 MAD/hour; vehicle cost: 3.5 MAD/km; other expenses: 400 MAD. Excludes empty repositioning and taxes. All coefficients require validation with actual carriers.
4.3 Traffic and congestion
Congestion affects fuel use, wages, arrival time, and potentially overnight or waiting expenses.
Instead of adding an arbitrary congestion multiplier, I recommend:
\[
\Delta t=t_{\text{traffic}}-t_{\text{baseline}}
\]

\[
C_{\text{traffic}}=
\Delta t \times c_h+
C_{\text{incremental fuel}}+
C_{\text{incremental waiting}}
\]

The first engine can approximate incremental fuel consumption. Later, actual truck telemetry can calibrate it.
4.4 Pricing evolution
Version	Algorithm	Data
MVP	Deterministic cost-based model	Distance, truck, cargo, fuel, estimated time
V1.1	Dynamic cost model	Congestion, demand, historical offer acceptance
V2	ML-assisted pricing	Historical quotations and completed transactions
V3	Predictive pricing	Supply forecasting, seasonality, return opportunities
When enough quality data exists, I would experiment with CatBoost or LightGBM, predicting the accepted market price and the probability that a carrier accepts a proposed offer.
Crucially, we should separately estimate the carrier's economically acceptable minimum. Predicting what the market will pay is not the same thing as ensuring the carrier makes money.

5. Innovation #2 — Empty-Return Optimization Engine
This is Siftli's main operations-research problem.
5.1 Mathematical formulation
Let a truck complete its primary journey at location \(B\) and plan to return to base \(A\).
Without a return load:
\[
D_0=d(B,A)
\]

Suppose a new shipment \(j\) requires transport from \(O_j\) to \(D_j\).
The carrier would follow:
\[
B\rightarrow O_j\rightarrow D_j\rightarrow A
\]

Therefore:
\[
D_j^{\text{total}}
=
d(B,O_j)+d(O_j,D_j)+d(D_j,A)
\]

The additional distance is:
\[
\boxed{\Delta D_j=D_j^{\text{total}}-D_0}
\]

A particularly useful match has a low incremental distance and earns enough revenue to cover the additional cost and risk.
5.2 Example
Suppose a truck has just completed Casablanca → Marrakech.
Its intended empty return is Marrakech → Casablanca.
Conceptual routing diagram, not a geographic map.
Consider these hypothetical operational estimates:
Component	Value
Planned empty return	240 km
Distance with additional pickup and delivery	265 km
Incremental distance	25 km
Incremental cost (fuel, handling, time, etc.)	650 MAD
Return shipment price	1,800 MAD
Incremental contribution before platform fees and other adjustments	1,150 MAD
The carrier was already planning to drive back. The return job can be financially attractive because it adds limited distance while generating additional revenue.
These are illustrative numbers, not route measurements or validated prices.
5.3 Matching constraints
A shipment must pass feasibility checks before it receives a match score.
\[
\operatorname{Compatible}(truck,shipment)=1
\]

Only if all required conditions hold:
- Cargo weight is within payload and legal axle limits.
- Cargo fits truck length, width, height, and volume.
- Truck body is compatible with the material (flatbed, enclosed, refrigerated, etc.).
- Pickup time is after the truck is actually available.
- Loading, transport, and unloading fit the driver's schedule.
- Detour is acceptable.
- The truck can legally and safely use the proposed roads.
- Cargo handling, securing, cleaning, and permit requirements are satisfied.
For example, a vehicle that transported dirty bulk material is not automatically suitable for the next load without appropriate cleaning.
5.4 Matching score
Once the feasibility filter has passed, score candidate shipment \(j\) using:
\[
S_j=
w_1R_j+
w_2T_j+
w_3U_j+
w_4Q_j
\]

where the normalized components represent:
- \(R_j\): incremental net contribution
- \(T_j\): schedule compatibility
- \(U_j\): route utilization / detour efficiency
- \(Q_j\): shipper reliability and operational quality
The score ranks eligible opportunities; it never overrides hard safety, capacity or regulatory constraints.
5.5 Matching engine implementation
The initial algorithm can be straightforward:
def find_return_matches(truck, shipments):    candidates = []    for shipment in shipments:        if not cargo_compatible(truck, shipment):            continue        if not capacity_compatible(truck, shipment):            continue        if not schedule_feasible(truck, shipment):            continue        route = compute_return_route(truck, shipment)        if not route.legally_feasible:            continue        extra_km = route.total_km - route.baseline_km        extra_hours = route.total_hours - route.baseline_hours        incremental_cost = estimate_incremental_cost(            truck=truck,            shipment=shipment,            extra_km=extra_km,            extra_hours=extra_hours,        )        contribution = (            shipment.carrier_revenue - incremental_cost        )        if contribution < truck.minimum_contribution:            continue        score = calculate_match_score(            contribution=contribution,            detour_km=extra_km,            schedule=route.schedule_score,            reliability=shipment.shipper_score,        )        candidates.append({            "shipment_id": shipment.id,            "score": score,            "incremental_profit": contribution,        })    return sorted(        candidates,        key=lambda x: x["score"],        reverse=True,    )



For the MVP, this is enough to suggest individual return loads.
Later, when Siftli has many trucks and shipments competing for the same routes, the problem becomes an optimization model:
\[
\max \sum_{i\in T}\sum_{j\in S} x_{ij}V_{ij}
\]

subject to:
\[
\sum_j x_{ij}\leq1,\quad\forall i\in T
\]

\[
\sum_i x_{ij}\leq1,\quad\forall j\in S
\]

\[
x_{ij}\in\{0,1\}
\]

where \(V_{ij}\) is the incremental economic value of assigning shipment \(j\) to truck \(i\). Infeasible pairs are excluded.
This is a maximum-weight bipartite matching problem and can be solved using OR-Tools, SciPy, or an appropriate integer-programming solver.
Return-load discovery and dynamic route replanning can follow in later versions.

6. Database design
Use PostgreSQL as the source of truth, with PostGIS for geographic points and route-based queries.
Core database relationships
Conceptual domain diagram. Lines indicate module relationships, not a complete foreign-key ERD.
Essential entities
Table	Important fields
users	id, organization_id, role, phone, email, verified_at
organizations	id, name, type, legal identifiers, verification_status
drivers	id, user_id, licence_reference, verification_status
trucks	id, owner_id, registration, type, payload_kg, dimensions, status
truck_drivers	truck_id, driver_id, assigned_from, assigned_until
shipments	id, shipper_id, origin, destination, cargo, weight_kg, pickup_window, status
offers	id, shipment_id, carrier_id, truck_id, fixed_price, response_status
bookings	id, shipment_id, accepted_offer_id, truck_id, driver_id, status
return_plans	id, truck_id, source_booking_id, current_end_point, return_destination, availability_window
matches	id, shipment_id, return_plan_id, score, incremental_cost, proposed_price
pricing_quotes	id, shipment_id, cost_breakdown, recommended_price, model_version
location_events	id, booking_id, position, recorded_at
documents	id, owner_type, owner_id, file_reference, verification_status
payments	id, booking_id, amount, currency, status
audit_events	id, actor_id, action, subject_id, timestamp
For production we should additionally store offer histories, pricing assumptions, document expiration dates, event timestamps, and payment reconciliation records. An open request removed before booking is deleted with its offers and events, so it does not create a stored cancellation record.
Important: Each quotation must preserve a snapshot of its fuel price, cost parameters, route estimate and algorithm version. Otherwise, after changing fuel prices or pricing formulas, we won't be able to explain historical recommendations.
7. REST API design
Use /api/v1 and publish an OpenAPI specification directly from FastAPI.
Endpoint	Method	Purpose
/auth/register	POST	Register account
/auth/login	POST	Authenticate
/organizations/me	GET/PATCH	Company details
/trucks	POST/GET	Manage trucks
/drivers	POST/GET	Manage drivers
/shipments	POST	Create shipment
/shipments	GET	List/filter shipments
/shipments/{id}	GET	Shipment detail
/pricing/quotes	POST	Compute quote
/shipments/{id}/offers	POST	Record carrier acceptance or refusal
/offers/{id}/respond	POST	Accept or decline fixed price
/bookings	GET	View confirmed jobs
/bookings/{id}/events	POST	Update trip status
/return-plans	POST	Declare return availability
/return-plans/{id}/matches	GET	Return opportunities
/matches/{id}/propose	POST	Initiate return offer
/admin/verifications	GET/PATCH	Review carrier verification
Example pricing request:
{
  "origin": {
    "lat": 33.5731,
    "lng": -7.5898
  },
  "destination": {
    "lat": 31.6295,
    "lng": -7.9811
  },
  "cargo": {
    "type": "steel",
    "weight_kg": 18000
  },
  "truck_type": "flatbed",
  "pickup_at": "2026-10-20T09:00:00+01:00"
}


Example response (illustrative):
{
  "currency": "MAD",
  "recommended_price": 4750,
  "suggested_min": 4400,
  "suggested_max": 5200,
  "breakdown": {
    "fuel": 1152,
    "vehicle": 1050,
    "driver": 270,
    "other_costs": 400,
    "repositioning": 300
  },
  "quote_status": "estimated",
  "model_version": "cost-v1"
}


The suggested minimum and maximum should be computed from a calibrated policy, not fixed percentages that could push prices below viable operating costs. All prices here are examples.
Backend folder structure
siftli/
├── apps/
│   ├── shipper-web/
│   ├── carrier-mobile/
│   └── admin-web/
│
├── backend/
│   ├── app/
│   │   ├── api/v1/
│   │   ├── core/
│   │   ├── db/
│   │   ├── modules/
│   │   │   ├── auth/
│   │   │   ├── organizations/
│   │   │   ├── trucks/
│   │   │   ├── shipments/
│   │   │   ├── pricing/
│   │   │   ├── matching/
│   │   │   ├── returns/
│   │   │   ├── bookings/
│   │   │   ├── payments/
│   │   │   └── notifications/
│   │   ├── integrations/
│   │   │   ├── maps/
│   │   │   ├── fuel/
│   │   │   └── messaging/
│   │   └── workers/
│   ├── migrations/
│   └── tests/
│
├── packages/
│   ├── api-contracts/
│   └── ui/
│
├── infra/
│   └── docker-compose.yml
│
└── docs/


I recommend defining the API contract early and generating TypeScript client types for the frontends.

8. External API integrations
Integration	Proposed provider	MVP approach
Map display/geocoding	Google Maps or Mapbox	Maps, pickup/dropoff selection
Road routes / traffic	Google Routes API	Estimate distance and time
Heavy-truck routing	Truck-aware commercial routing provider	Validate capability and coverage before launch
Fuel prices	Licensed data feed or verified manual records	Admin-managed versioned prices initially
Notifications	Firebase Cloud Messaging	Driver alerts
SMS verification	Local SMS provider or Twilio	OTP
Payments	Supported Moroccan payment provider	Manual/offline settlement first, if legally appropriate
Document storage	S3-compatible provider	Private secured uploads
Do not build the MVP around an unverified fuel-price API. Diesel prices should be recorded by country and effective date with a documented source, then eventually automated when a reliable provider is established.
Another practical consideration is API economics: Google bills Route Matrix based on origin-destination elements, and advanced traffic features use higher-priced SKUs.

Google for Developers
+1


 Cache permissible route calculations, avoid repeated calls, and batch searches carefully.

9. Security, transport compliance and reliability
Siftli will handle goods with potentially significant financial value. Account registration alone is not sufficient.
We should require carrier verification, authorization to transport the relevant cargo, vehicle documentation, driver eligibility, and appropriate insurance checks before accepting real bookings.
The Moroccan framework for commercial freight transport, including the obligations of transporters and any requirements applicable to Siftli's own role as a marketplace or freight intermediary, needs formal legal review before launch. I have not verified a definitive, current regulatory checklist from official Moroccan authorities.
For the MVP:
- Require verified carriers before making their vehicles bookable.
- Use organization-level permissions: owners, fleet managers, drivers, shippers, and admins.
- Enforce access control server-side for every shipment, vehicle, offer and document.
- Store documents privately and encrypt sensitive information.
- Require proof of pickup and delivery, such as photographs and signed acknowledgments.
- Record audit logs of fixed-price acceptances and refusals, confirmations, status changes and disputes.
- Use transactional booking confirmation to prevent double assignment of a truck.
- Keep hazardous, exceptional and oversized loads out of the first public launch until the specific requirements are supported.
One more important issue: the marketplace must decide who contracts with the shipper, who is liable for loss or damage, and who issues invoices. Those decisions directly influence payments, taxes, insurance, and legal responsibilities.

10. MVP versus future releases
The first release should test whether Siftli can actually connect shippers with carriers and generate economically attractive return trips.
MVP feature scope
Recommended V1

Implementation checklist
Original proposal checklist; current repository status is summarized at the beginning of this document.



[x] Company accounts; drivers are represented through required document records, not separate login accounts.

[x] Truck registration and carrier/document review workflows are present in source.

[x] Shipment creation and compatible carrier discovery are present in source.

[x] Deterministic cost-based price estimates are present in source.

[x] Fixed-price carrier acceptances/refusals and booking responses are present in source.

[x] Booking states and carrier delivery updates are present in source.

[ ] Automatic return-load matching remains future work; the current app books one shipment on one dedicated truck for its full route.

[x] Admin workspace, carrier/document review, operations, and pricing controls are present in source.

Live GPS tracking

LATER

Direct cash settlement and separate carrier commission tracking are defined in the latest local migration. The former ChariPay handlers were removed from the local source; remote database and deployment state were not checked.

ML-trained dynamic pricing

LATER

Automatic return-load matching

LATER

Predictive demand and supply

LATER


11. Development roadmap
This is a proposed 12-week engineering plan for a small team with dedicated development time. It is an implementation target, not a guaranteed delivery estimate.
Weeks 1–2

Product & foundations
Finalize user flows, UX, database schema, authentication, API contracts and pricing assumptions.



Weeks 3–4

Marketplace
Implement shippers, carriers, trucks, shipment creation, search and document verification.



Weeks 5–6

Pricing Engine
Develop cost formulas, map integrations, fixed-price response history, and validation for acceptance and refusal.



Weeks 7–8

Return Matching
Implement return plans, feasibility checks, detour calculations and candidate ranking.



Weeks 9–10

Bookings & operations
Add booking state machine, delivery confirmation, admin controls, notifications and dispute workflows.



Weeks 11–12

Testing & pilot
Conduct integration testing, security checks, user acceptance tests and a supervised freight pilot.



Recommended team
Role	Responsibility
Product / operations lead	Shipper and carrier interviews, pilot, business rules
Full-stack engineer	Web app, authentication, dashboard, booking
Backend / optimization engineer	APIs, database, pricing and return matching
Mobile developer	Carrier application
Part-time designer / QA	UX testing, quality assurance
A smaller team can consolidate these roles, but that increases delivery risk.
12. Launch strategy — Morocco
I would not launch simultaneously across all Morocco. Empty-return optimization becomes much more valuable when demand and supply are concentrated on a limited set of routes.
Start with one or two freight corridors and a few compatible cargo categories.
For example, potential pilot markets include:
- Casablanca ↔ Marrakech
- Casablanca ↔ Settat
- Casablanca ↔ Rabat / Kénitra
These are proposed routes to investigate, not verified rankings by freight volume or empty-return demand.
Recruit carriers before aggressively attracting shippers. A marketplace with 100 freight requests and no reliable trucks will quickly lose its users.
For the first pilot, focus on perhaps 5–10 verified carriers, 10–20 recurring shippers, and a manageable number of supervised shipments. The exact numbers are planning targets.
Business model
The simplest model is a transaction commission:
\[
R_{\text{Siftli}}=
\sum_{k=1}^{N} F_k
\]

where \(F_k\) is the platform fee earned on completed transaction \(k\).
Later, potential revenue streams include carrier subscriptions, premium fleet management tools, promoted shipments, and B2B logistics analytics.
The key is not to maximize fees immediately. We should demonstrate that both parties are better off after using Siftli.
13. Key performance indicators
≥ 80%
Booking completion rate


< 15 min
Initial matching response


≥ 15%
Target return-route savings


≥ 20%
Reduction in empty km



Illustrative pilot success thresholds, not market benchmarks or promised outcomes. They should be reviewed after carrier interviews.
The most important metric for the second innovation is:
\[
\text{Empty-km Reduction}
=
\frac{D_{\text{baseline empty}}-D_{\text{actual empty}}}
{D_{\text{baseline empty}}}
\times100
\]

We should measure this alongside carrier incremental profit, shipper savings, booking acceptance and delivery reliability. An apparent reduction in empty kilometres isn't a success if the carrier loses money or the cargo arrives late.

14. Main risks and mitigation
Risk	Proposed solution
Insufficient trucks or shippers	Launch on concentrated freight corridors
Pricing recommendations inaccurate	Fixed cost-based baseline, editable coefficients, and monitoring of acceptance rates
Trucks receive unsuitable cargo	Mandatory capacity and safety filters
Return jobs cause delays	Pickup windows and maximum-detour constraints
Confirmed booking disputes	Clear booking terms, participant support, and delivery evidence
Carrier and shipper transact outside Siftli	Build value through reliability, documentation and return opportunities
Legal, insurance or payment problems	Pre-launch legal review and verified operating procedures
15. Technical decisions I recommend fixing now
Launch market
Morocco


Primary customers
B2B industrial and wholesale shippers


Backend
FastAPI modular monolith


Database
PostgreSQL + PostGIS


Pricing V1
Transparent calculated fixed price; carrier acceptance or refusal


Return matching V1
Feasibility filters + incremental contribution ranking


Current local flow for new requests: the shipper pays the gross total in cash to the carrier, including Siftli's commission. The carrier remits the included commission to Siftli periodically. Older requests retain the previous calculation. Remote deployment and legal settlement arrangements remain unverified.


Launch approach
One freight corridor and a supervised pilot
