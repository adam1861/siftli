# Current product context

Siftli is a solo-developed freelance freight marketplace project presented as a public, interactive portfolio demo. It connects sample shippers and carriers through explainable pricing, compatibility checks and a booking workflow.

## What visitors can do

- **Shipper:** search sample trucks, create requests, review carrier responses/documents, choose a carrier, follow delivery and leave reviews.
- **Carrier:** manage sample trucks and documents, browse matching requests and return loads, accept/decline prices, update trip status and inspect earnings.
- **Admin:** review sample carriers/documents, inspect operations, change pricing assumptions and record simulated commission settlement.

These are navigable demo roles, not authenticated accounts. Roles share records inside one visitor's browser; other visitors/devices have separate datasets. Uploaded fictional files are stored locally in IndexedDB. Reset restores the starting examples.

## Rules implemented today

Each request covers one truck and one complete route. Prices are calculated rather than negotiated. Carrier acceptance creates a response; only the shipper's choice confirms the booking. Open unbooked requests can be removed. Bookings progress through in-transit and delivered states.

Matching checks capacity, cargo, vehicle type, availability and booking windows. A return load must reverse an earlier trip and allow a five-hour turnaround after arrival. Return pricing removes the carrier margin, retaining estimated operating costs and commission.

Price/commission snapshots keep existing requests stable when admin assumptions change. Payment and commission records are simulated; no money is transferred.

## Architecture and boundaries

The active app is Next.js/React/TypeScript with a browser-local domain store. It has no Supabase client, login service, server-side database connection or routing API credentials. Quotes use sample distances/durations and illustrative fuel/toll inputs. Bundled geometry supports road maps; OpenStreetMap tiles require internet access.

The earlier full-stack schema and workflow functions remain in `web/supabase/migrations/` as historical engineering work. The public demo does not execute them.

Live GPS, automatic dispatch, ML pricing, partial-route backhauls, shared loads, multi-stop optimization, actual payments and a native mobile app are outside this demo. No customer adoption or quantified savings are claimed.

See [architecture](docs/architecture.md), [pricing](web/docs/moteur-tarification.md) and the [roadmap](todo.md). Original ideas are preserved separately in [the archive](docs/archive/product-vision.md).
