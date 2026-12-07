# Archived product vision

> Historical proposal, retained for context. Statements below are not the current demo specification. See [current product context](../../context.md) and the [README](../../README.md).

# Siftli product context

**Updated 21 October 2026.** The product brief below includes long-term concepts. The current repository implements the marketplace and pricing foundations, but not the automatic return-load optimizer, predictive pricing, live GPS, or native mobile applications.

## Current product snapshot

Siftli is a Morocco-focused freight marketplace with public search and shipper, carrier, and admin workspaces in one Next.js web application backed by Supabase. Shippers create requests at the calculated fixed recommended price. Compatible carriers accept or decline that price; there are no counteroffers. Carriers manage trucks and availability, respond to compatible shipments, manage documents, and update booking status. Admins review carriers and documents and adjust cost assumptions. Each booking assigns one truck to the shipment's full origin-to-destination route; the app has no shared-load or multi-stop route option.

When a carrier accepts the fixed recommended price, Siftli records the response for the shipper to review; this does not reserve the request. The shipper reviews the accepting carriers and their documents, then chooses one to create the booking and reserve the shipment. Before that point, the shipper can remove an open request; the request and its carrier responses are deleted. Once booked, the shipment cannot be removed, and the app has no cancellation status or action. For new requests, the shipper pays the total price in cash to the carrier, including Siftli's commission; the carrier receives the full amount and remits the commission to Siftli periodically. Older requests retain their previous commission calculation. The latest local migrations retire the former shared-route model and remove legacy cancellation states; production deployment has not been verified. The former ChariPay handlers have been removed from the local source, and old payment records are retained only as archived database history. Automatic return-load matching is not implemented.

The calculated recommended price is saved to the shipment request and is the fixed price presented to compatible carriers. A carrier can accept or decline it; the carrier cannot submit a different price. Route and traffic estimates use a representative truck profile and describe conditions when calculated, not a guaranteed future travel time. Read plan.md for the implementation status and web/docs/moteur-tarification.md for the formula and source limitations.

## Original product vision

The sections that follow preserve the original product concept and economic rationale. Statements about automatic matching, dynamic/ML pricing, return discounts, and future feedback loops describe intended direction, not current functionality or measured results.

---
## 1. Core marketplace
A shipper creates a transport request:
Pickup A → Delivery B + cargo type + weight/volume + truck requirements + date/time.
For example:
22 tonnes of steel
Casablanca → Marrakech
Flatbed truck
Pickup tomorrow at 08:00

Siftli then finds compatible trucks/drivers and lets the shipment be accepted/booked. Think of the interaction model of Uber/Glovo, but adapted to B2B freight, where cargo constraints, truck type, tonnage, loading/unloading, documents, and scheduling matter much more.
## 2. Innovation #1 — Intelligent Pricing Engine
Instead of simply asking the shipper or driver to guess a price, Siftli calculates a recommended transport price.
A first model could be:
\[
P_{\text{recommended}}
=
C_{\text{fuel}}
+
C_{\text{driver}}
+
C_{\text{truck}}
+
C_{\text{tolls}}
+
C_{\text{traffic}}
+
C_{\text{loading}}
+
M_{\text{carrier}}
+
F_{\text{Siftli}}
\]
But the interesting part is making these components dynamic.
For example, fuel cost could be estimated as:
\[
C_{\text{fuel}}
=
D
\times
\frac{\text{Consumption}}{100}
\times
P_{\text{diesel}}
\]
So for a 300 km trip, a truck consuming 32 L/100 km and diesel at 12 MAD/L:
\[
300\times\frac{32}{100}\times12
=
1152\text{ MAD}
\]
Then Siftli adjusts the recommendation according to distance, current fuel prices, truck type, cargo weight/volume, tolls, traffic/congestion, expected trip duration, loading/unloading time, origin/destination, demand for trucks, urgency, historical prices, and potentially weather/road conditions.
Eventually this could become an ML model trained on completed Siftli trips:
\[
\hat P=f(
distance,
duration,
fuel,
traffic,
truck,
cargo,
weight,
route,
time,
demand,
supply,
...
)
\]
The fixed recommended price is the only freight amount offered for a request. Carriers accept it or decline it; price negotiation is outside the product workflow.
## 3. Innovation #2 — Empty-return matching
This is potentially the strongest part of the concept.
Suppose:
\[
A \xrightarrow[\text{loaded}]{5000\ MAD} B
\]
Normally the truck then does:
\[
B \xrightarrow[\text{empty}]{0\ MAD} A
\]
The truck owner is already paying for fuel, driver time, depreciation, etc. on the return.
Siftli knows that the truck will be in B, knows approximately when it becomes available, and knows its likely return destination.
The platform can therefore search automatically for shipments such as:
\[
B \rightarrow A
\]
or even:
\[
B' \rightarrow A'
\]
where \(B'\) is reasonably close to B and \(A'\) is reasonably close to the truck's return route.
Now a second shipper can receive a discounted offer:
Return Trip Opportunity
Normal estimated price: 4,700 MAD
Return-trip price: 3,200 MAD
Truck available tomorrow after 15:00

The shipper gets cheaper transport, while the carrier converts an otherwise empty trip into additional revenue.
The important economic insight is that the return price doesn't necessarily have to cover the entire cost of B → A, because part of that cost was going to exist anyway.
So you can optimize:
\[
\text{Return Match Score}
=
f(
\text{extra distance},
\text{extra time},
\text{cargo compatibility},
\text{truck compatibility},
\text{schedule},
\text{return destination},
\text{revenue}
)
\]
Rather than only matching exact B → A routes.
## 4. This gives Siftli a powerful feedback loop
Every completed trip generates information:
request → recommended price → proposed price → accepted price → truck → cargo → actual duration → route → return trip → final outcome
That data improves the pricing engine.
At the same time, every shipment creates a potential future truck position:
\[
Shipment(A,B)
\Rightarrow
TruckAvailable(B,t)
\]
That improves return-trip matching.
More shippers → more shipments → more possible return loads → higher truck utilization → lower prices → more attractive platform → more shippers and carriers.
## 5. How I'd define Siftli technically
I wouldn't describe Siftli merely as "Uber for trucks."
A stronger definition is:
Siftli is an intelligent freight marketplace connecting shippers with truck owners and drivers. It uses dynamic pricing to estimate fair transportation costs and route-matching algorithms to monetize empty return trips, reducing transportation costs for shippers while increasing truck utilization and carrier revenue.

And architecturally, I would treat it as four engines, not just an app:
Marketplace → Pricing Engine → Matching Engine → Empty-Return Optimization Engine
with tracking, payments, verification, ratings, notifications and analytics surrounding them.
