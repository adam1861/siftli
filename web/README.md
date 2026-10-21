# Siftli Web

The web application is a Morocco-focused freight marketplace in French, English, and Arabic. French is the default language. Guests can browse the public marketplace; a shipper account is required to create a request. Authenticated workspaces support shipper, carrier, and admin roles.

This snapshot describes the local code and migrations on 21 October 2026. Provider credentials, remote database history, scheduled jobs, and production behavior were not re-verified.

## Run locally

From this directory, install dependencies with `npm install`, copy `.env.example` to `.env.local`, configure the values you need, and run `npm run dev`. Open `http://localhost:3000`; the app redirects to `/fr`.

Public pages can render without Supabase configuration, but marketplace data and authenticated workspaces require Supabase. Route estimates and road geometry require their own server-side credentials.

## Environment variables

- `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` — browser-safe Supabase project configuration.
- `TOMTOM_API_KEY` — server-only truck route distance and traffic duration.
- `OPENROUTESERVICE_API_KEY` — server-only road geometry for published carrier routes.

Never prefix server secrets with `NEXT_PUBLIC_`. Client code uses the publishable key and Supabase row-level security.

## Product workflows

- Shippers create requests at a calculated fixed recommended price and can remove an open request while it has no confirmed booking. Compatible carriers accept or decline it. Shippers track confirmed bookings and review a participant after delivery.
- Carriers manage trucks and availability, accept or decline compatible fixed-price requests, manage required documents, and update booking status.
- Admins review carrier profiles and required documents, inspect marketplace records, update price assumptions, and track carrier commission settlement.

A carrier accepting the fixed recommended price submits a response for shipper review; acceptance does not reserve the shipment. The shipper reviews the responding carrier and documents, then chooses a carrier to create the confirmed booking and reserve the request. One compatible truck is assigned to the complete shipment route; the app has no shared-load option or multi-stop carrier trip planning. For new requests, the shipper pays the full recommended total directly to the carrier in cash, including Siftli's commission. The carrier receives the full amount and remits the included commission to Siftli periodically; an admin can mark it received. Older requests keep their previous commission calculation.

Removing an open request deletes its shipment, carrier offers, and shipment events. A request cannot be removed after a booking is confirmed; booked shipments continue through confirmed, in-transit, and delivered states. The app and current schema have no cancelled shipment or booking state.

The latest local migrations retire the earlier shared-route fields and online-payment database functions/tables. Checkout and webhook route handlers have been removed. Historical online-payment attempts remain archived for accounting history but are not used by the product. Automatic return-load matching, live GPS tracking, and a native carrier app are not implemented.

## Maps and route estimates

The public map requests OpenRouteService road geometry for origin/destination pairs published by available, approved trucks. It caches road geometry for one week and shows OpenRouteService and OpenStreetMap attribution. If `OPENROUTESERVICE_API_KEY` is absent, road corridors are not drawn; the code does not substitute straight-line routes.

Price estimates call TomTom's truck-routing API from the server with traffic enabled and a representative semi-trailer profile: 40 tonnes, five axles, 16.5 × 2.55 × 4 metres. The estimate describes traffic at calculation time, not the traffic forecast for a future pickup. Full truck dimensions are not consistently collected for each carrier.

The cost model uses editable Supabase pricing assumptions, diesel reference data, and ADM toll tariffs/mappings. See `docs/moteur-tarification.md` for the calculation and limitations. Diesel refresh is configured by SQL migration; successful scheduled execution must be confirmed in the target Supabase project.

## Carrier document verification

Required company documents include RC, ICE, IF, transport authorization, RC Pro insurance, goods insurance under 1M MAD, a Kbis extract issued within three months, and a CNSS certificate. Each truck requires its registration card, technical inspection, four side photos, and GPS proof; refrigerated trucks also require an ATP certificate. Each driver requires a CIN and C/EC driving licence under the same driver name.

Files are stored in the private carrier-documents bucket. Required document records and admin approval gates are represented in the app and migrations. Verify bucket policies and review procedures in the target environment before using real carrier files.

## Supabase schema and demo data

The repository contains twenty-six ordered migrations under `supabase/migrations`. Together they define profiles, shipments, trucks, offers, dedicated-truck bookings, shipment events, documents, pricing, diesel reference metadata, shipment frequency, archived online-payment records, ADM toll data, reviews, and truck options. The latest migrations archive historical route/allocation data, remove former route-planning fields, allow shippers to remove open requests, and remove legacy shipment/booking cancellation states and demo rows from the app-facing schema.

For a fresh local Supabase database, use the Supabase CLI workflow: start the local stack, then run `npx supabase db reset`. This applies the local migrations and `supabase/seed.sql`. Docker is required by the local Supabase stack.

The seed expects Demo Shipper, Demo Carrier, and Demo Admin profiles to have been created through Supabase Auth. It does not create auth users or passwords. It uses named profiles and fixed fixture IDs for repeatable sample records. See the repository-level `general.md` for demo-data handling; passwords and secrets are intentionally not stored in the repository.

The last recorded production audit (19 October 2026) found that local migration files and remote migration history did not match. The local directory now has twenty-six files. Current remote history and whether the latest migrations have been applied have not been checked. Before changing a linked project, inspect the remote schema and migration list, compare them with every local migration, and reconcile history only after confirming what has already been applied. Do not use a fresh-database reset against production.

## Provision the first admin

Admin access cannot be self-assigned through the app. After creating the trusted operations user, run this in the Supabase SQL Editor, replacing the email:

```sql
update public.profiles as profile
set role = 'admin'
from auth.users as account
where profile.id = account.id
  and lower(account.email) = lower('operations@example.com');
```

Then sign in with that account. Its saved profile role opens the admin workspace.

## Deployment notes

Earlier deployment notes identify the private repository `adam1861/siftli` and production URL `https://siftli-xi.vercel.app`, with `web/` as the Vercel project root and `main` deploying to production. These settings were not checked for this snapshot. Supabase auth redirects must include the deployed domain and its `/auth/callback` route.

## Related documentation

- Repository overview: `../README.md`
- Product and architecture status: `../plan.md`
- Product context: `../context.md`
- Demo data and operational notes: `../general.md`
- Pricing model: `docs/moteur-tarification.md`
- Historical production observations and current local-code status: `docs/rapport-test-global.md`
