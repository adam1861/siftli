# Siftli — freight pricing and return-load matching

**[Try the live demo →](https://siftli-xi.vercel.app/en)** · [Carrier workspace](https://siftli-xi.vercel.app/en/carrier) · [Architecture](docs/architecture.md)

[![Verification](https://github.com/adam1861/siftli/actions/workflows/verify.yml/badge.svg?branch=main)](https://github.com/adam1861/siftli/actions/workflows/verify.yml)

A Morocco-focused freight marketplace prototype connecting shippers with suitable trucks. It explores two practical problems: making a freight quote explainable and finding a useful load for a truck's return journey.

**Solo developer: [@adam1861](https://github.com/adam1861).** I designed and implemented the application end to end during a freelance mission: interface, pricing engine, matching rules, booking workflows and original backend schema. I also adapted it into this public portfolio demo.

[![Siftli carrier workspace showing a discounted return load, route map and pricing controls](docs/assets/siftli-carrier-demo.png)](https://siftli-xi.vercel.app/en/carrier)

## Explore in 90 seconds

No account, password, API key or installation is required.

1. Open **Carrier** and select the sample Marrakech → Casablanca return load. Inspect its price breakdown and accept it.
2. Switch to **Shipper → Carrier responses**, review the fictional documents, check the review confirmation and choose that carrier. This is the step that creates the booking.
3. Explore **Admin → Pricing settings**, change an assumption, then create a new shipper request. Existing quotes keep their saved breakdown.

The header switches between all three roles. **Reset demo** restores the fictional starting data. Each visitor has a separate dataset saved only in their browser.

## What I built

| Area | My implementation |
| --- | --- |
| Interface | Responsive marketplace and three role workspaces, with French, English and Arabic/RTL support. |
| Pricing | Route distance/duration, load-adjusted fuel consumption, diesel price, driver/vehicle costs, tolls, carrier margin and commission. |
| Matching | Truck type, cargo, capacity and availability checks; compatible reverse-route loads with a five-hour turnaround. |
| Booking | Accept/decline responses, shipper selection after document review, conflict checks, delivery updates and participant reviews. |
| Original backend | Database schema, SQL workflow functions, access policies and carrier-document verification. SQL migrations remain as historical engineering work. |
| Public demo | Browser-local records/files, fictional fixtures, reset, privacy checks and automated workflow tests. |

Stack: **Next.js · React · TypeScript · Tailwind CSS · Leaflet**. The original full-stack implementation used PostgreSQL/Supabase; the public build has no authentication service or shared database.

## Technical decisions

- **Explain costs before recommending a price.** Operating cost combines fuel, driver time, vehicle cost and known tolls. Carrier price uses `cost / (1 − margin)`, followed by rounding and commission. This is a deterministic cost model, not an ML model or negotiation engine.
- **Constrain return matching.** A return load must reverse an existing trip, fit the same truck, avoid conflicting bookings and start at least five hours after the outbound arrival (using the later of estimated arrival and recorded delivery). Return pricing removes the carrier margin while retaining estimated operating costs and commission.
- **Separate responses from bookings.** Carrier acceptance creates a response. The shipper reviews documents and chooses a carrier to confirm a booking; competing responses close.
- **Preserve quoted prices.** Saved cost and commission snapshots prevent later admin edits from changing existing requests.
- **Make the work easy to try.** localStorage holds demo records and IndexedDB holds fictional uploads, with an in-memory fallback when storage is blocked. Visitors need no backend setup and do not share records with other visitors.

Route, fuel and toll inputs are **sample assumptions**, with approximate distances for some city pairs. Map tiles require internet access. Live GPS, automatic dispatch, actual payments, shared loads, multi-stop optimization and measured savings are outside the demo. See [pricing details](web/docs/moteur-tarification.md).

## Run locally

```sh
git clone https://github.com/adam1861/siftli.git
cd siftli/web
npm ci
npm run dev
```

Open http://localhost:3000. No environment variables or database setup are needed.

## Verification

```sh
cd web
npm run lint -- --max-warnings=0
npm test
npm run build
```

`npm test` also runs the public-data guard. Tests cover the request-to-review lifecycle, return pricing/turnaround, duplicate and conflicting bookings, quote snapshots, persistence, reset, blocked storage and malformed saved data. [GitHub Actions](https://github.com/adam1861/siftli/actions/workflows/verify.yml) runs lint, tests and a production build on pushes and pull requests.

## More detail

- [Architecture and engineering decisions](docs/architecture.md)
- [Current product context](context.md) and [roadmap](todo.md)
- [Web app setup and source map](web/README.md)
- [Public sample-data rules](SECURITY.md)
- [Archived proposals](docs/archive/) — historical ideas, not current functionality

Explore my other work on [GitHub](https://github.com/adam1861) or my [portfolio](https://www.adamlachkar.com/).
