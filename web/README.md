# Siftli Web

Siftli is a freight marketplace web app for Morocco in French, English and Arabic. French is the default language. The public search is open to guests; a shipper signs in or creates an account to send a shipment request.

## Workspaces

- **Shipper:** create and track shipment requests, compare carrier offers, accept, decline or counter, and view confirmed bookings.
- **Carrier:** register trucks and availability, upload private verification documents, quote compatible requests, respond to shipper counters, and update booked trips.
- **Admin:** review carrier profiles and documents, monitor shipment/offer/booking records, and manage the cost assumptions used by price estimates.

All marketplace records are stored in Supabase and protected with row-level security. Carrier records become visible in public search after required documents are approved and an admin approves the carrier. A booking is created when a shipper accepts an offer or a carrier accepts the shipper's counter-offer. Settlement happens outside Siftli for this MVP.

## Run locally

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). Copy `.env.example` to `.env.local` and add the Siftli Supabase project URL and publishable key.

### Road-following carrier routes

The public map loads every published origin and destination pair from available, approved carrier trucks. It requests road geometry from OpenRouteService's `driving-hgv` profile, draws thin directional corridors, and caches geometry for one week. Add `OPENROUTESERVICE_API_KEY` to `.env.local` for local development and as an encrypted Vercel environment variable for Production (and Preview if needed). Keep this key server-side; never prefix it with `NEXT_PUBLIC_`. The map includes OpenRouteService and OpenStreetMap attribution.

## Price estimates

Prices use editable diesel, fuel-use, driver, vehicle, toll, loading, margin and platform-fee assumptions stored in Supabase. The app requests road distance and current-traffic duration from TomTom's truck-routing API on the server. Configure `TOMTOM_API_KEY` in `.env.local` for local development and as an encrypted Vercel Production environment variable. Keep the key server-side; never prefix it with `NEXT_PUBLIC_`. Quotes use a representative semi-trailer profile (40 t, five axles, 16.5 × 2.55 × 4 m) because complete vehicle dimensions are not yet collected for every carrier. Current traffic is the condition at the time of calculation, not a guarantee for a future pickup. Carrier offers remain the final prices approved by shippers.

## Carrier document verification

Carriers upload each document separately. Company-level requirements are RC, ICE, IF, transport authorization, RC Pro insurance, goods insurance under 1M MAD, a Kbis extract issued within three months, and a CNSS certificate. For each truck, collect its registration card, technical inspection, four side photos, and GPS proof; refrigerated trucks also require an ATP certificate. For each driver, collect a CIN and C/EC driving licence under the same driver name. Documents remain in the private `carrier-documents` bucket. Operations must approve every required file before approving a carrier profile.

## Supabase setup

The Supabase project is `siftli` (project ref `tkjoymqtpbbfbjcyriul`). Its URL and publishable key are configured in local `.env.local` and Vercel. Do not use a service-role key in the browser.

Apply migrations in order:

1. `supabase/migrations/20261018125828_siftli_mvp_core.sql`
2. `supabase/migrations/20261018135440_marketplace_workflows.sql`
3. `supabase/migrations/20261019105608_daily_diesel_reference_sync.sql`
4. `supabase/migrations/20261019105720_diesel_manual_pricing_provenance.sql`
5. `supabase/migrations/20261019124322_carrier_document_requirements.sql`

These migrations are applied to the remote project. The second migration adds the live carrier, offers, bookings, events, private document metadata and pricing workflows. The latest migration adds the carrier document checklist, truck/driver associations, and a database approval gate. The Supabase CLI has not been authenticated in this workspace, so its migration list may not show migrations applied through the Dashboard or Supabase tools until the CLI is linked and its history is repaired.

### Demo seed data

`supabase/seed.sql` adds repeatable demo trucks, shipment requests in each workflow status, carrier offers, bookings, shipment events and carrier document review records. It uses only the named `Demo Shipper`, `Demo Carrier` and `Demo Admin` profiles and approves the demo carrier so its trucks appear in public search. It does not create or modify other accounts. Rerunning the file resets only the fixture rows with its fixed IDs.

The Supabase CLI runs this seed after migrations for local development (`npx supabase db reset`). To add the fixture to the linked Siftli project without resetting its schema, run `supabase/seed.sql` in the Supabase SQL Editor. Seeded document rows open clearly labeled static previews; upload real sample files in the carrier workspace to exercise private storage and signed URLs.

The project was configured in the Dashboard before the Supabase CLI was authenticated. Before using `supabase db push`, authenticate and link the CLI, then register both migrations as already applied:

```bash
npx supabase login
npx supabase link --project-ref tkjoymqtpbbfbjcyriul
npx supabase migration repair --status applied 20261018125828 20261018135440 --linked
```

Email/password signup is enabled without email confirmation for now, as requested until Brevo is configured. The production Site URL is `https://siftli-xi.vercel.app`; both local and production `/auth/callback` URLs are allowed. Custom SMTP has not been configured.

### Provision the first admin

Admin access cannot be self-assigned through the app. After creating an account for the trusted operations user, run this once in the Dashboard SQL Editor, replacing the email:

```sql
update public.profiles as profile
set role = 'admin'
from auth.users as account
where profile.id = account.id
  and lower(account.email) = lower('operations@example.com');
```

Then sign in through the app; the account opens the admin workspace based on its saved profile role.

## Vercel deployment

The `siftli` Next.js project is deployed to [https://siftli-xi.vercel.app](https://siftli-xi.vercel.app) in Paris (`cdg1`). The app is the `web` directory in the private `adam1861/siftli` GitHub repository; Vercel uses `web` as its Root Directory. Pushes to `main` deploy to production; other branches create previews.

The production Supabase URL and publishable key are configured in Vercel for production, preview and development. Auth redirects point to the production domain and `/auth/callback`.

The OpenRouteService key is not currently configured in Vercel; without it the map reports that road-routing setup is required and does not draw straight-line approximations.

The brand identity is documented in the repository-level [`brand.md`](../brand.md). The logo mark is `public/brand/siftli-mark.svg`.
