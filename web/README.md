# Siftli Web

The web application is a Morocco-focused freight marketplace in French, English, and Arabic. French is the default language. Guests can browse the public marketplace; a shipper account is required to create a request. Authenticated workspaces support shipper, carrier, and admin roles.

This describes the repository code as of 20 October 2026. Provider credentials, remote database history, scheduled jobs, and production behavior were not re-verified during this documentation update.

## Run locally

From this directory, install dependencies with npm install, copy .env.example to .env.local, configure the values you need, and run npm run dev. Open http://localhost:3000. The app redirects to /fr.

The public pages can render without Supabase configuration, but marketplace data and authenticated workspaces require Supabase. Route estimates, route geometry, and payments each require their own server-side credentials.

## Environment variables

- NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY — browser-safe Supabase project configuration.
- TOMTOM_API_KEY — server-only truck route distance and traffic duration.
- OPENROUTESERVICE_API_KEY — server-only road geometry for published carrier routes.
- SUPABASE_SECRET_KEY — server-only Supabase access for checkout and signed payment reconciliation. Never expose it to the browser.
- CHARIPAY_API_KEY and CHARIPAY_WEBHOOK_SECRET — server-only ChariPay checkout and webhook verification. CHARIPAY_WEBHOOK_SECRET_NEXT is optional during secret rotation.

Never prefix server secrets with NEXT_PUBLIC_. The client code uses the publishable key and Supabase row-level security; the secret key is only used by server code.

## Product workflows

- Shippers create requests, compare offers, counter or decline, select an offer, start checkout, track bookings, and review a participant after delivery.
- Carriers manage trucks, availability, documents, multi-stop trips, shipment offers, and trip status.
- Admins review carrier profiles and required documents, inspect marketplace records, and update price assumptions.

Offer selection creates one payment-pending booking while the shipment remains open. A successful signed ChariPay webhook confirms the booking and closes competing offers. Checkout code exists, but no recent end-to-end provider validation is recorded. Treat live payment readiness as unverified.

Carrier trips can include multiple stops. Compatible groupage bookings reserve capacity on each route segment. The repository does not implement automatic return-load matching, live GPS tracking, or a native carrier app.

## Maps and route estimates

The public map requests OpenRouteService road geometry for origin/destination pairs published by available, approved trucks. It caches road geometry for one week and shows OpenRouteService and OpenStreetMap attribution. If OPENROUTESERVICE_API_KEY is absent, road corridors are not drawn; the code does not substitute straight-line routes.

Price estimates call TomTom's truck-routing API from the server with traffic enabled and a representative semi-trailer profile: 40 tonnes, five axles, 16.5 × 2.55 × 4 metres. The estimate describes traffic at calculation time, not the traffic forecast for a future pickup. Full truck dimensions are not consistently collected for each carrier.

The cost model uses editable Supabase pricing assumptions, diesel reference data, and ADM toll tariffs/mappings. See docs/moteur-tarification.md for the calculation and limitations. Diesel refresh is configured by SQL migration; successful scheduled execution must be confirmed in the target Supabase project.

## Carrier document verification

Required company documents include RC, ICE, IF, transport authorization, RC Pro insurance, goods insurance under 1M MAD, a Kbis extract issued within three months, and a CNSS certificate. Each truck requires its registration card, technical inspection, four side photos, and GPS proof; refrigerated trucks also require an ATP certificate. Each driver requires a CIN and C/EC driving licence under the same driver name.

Files are stored in the private carrier-documents bucket. Required document records and admin approval gates are represented in the app and migrations. Verify bucket policies and review procedures in the target environment before using real carrier files.

## Supabase schema and demo data

The repository contains twenty ordered migrations under supabase/migrations. Together they define profiles, shipments, trucks, carrier trips, offers, bookings, shipment events, documents, pricing, diesel reference metadata, shipment frequency, ChariPay payment records, ADM toll data, reviews, groupage capacity checks, and truck options.

For a fresh local Supabase database, use the Supabase CLI workflow: start the local stack, then run npx supabase db reset. This applies the local migrations and supabase/seed.sql. Docker is required by the local Supabase stack.

The seed expects Demo Shipper, Demo Carrier, and Demo Admin profiles to have been created through Supabase Auth. It does not create auth users or passwords. It uses named profiles and fixed fixture IDs for repeatable sample records. See the repository-level general.md for demo-data handling; passwords and secrets are intentionally not stored in the repository.

The last recorded production audit (19 October 2026) found that local migration files and the remote migration history did not match. The local directory has since grown to twenty files. The current remote history has not been rechecked. Before pushing to a linked project, inspect the remote schema and migration list, compare them with every local migration, and repair migration history only after confirming what has already been applied. Do not use a fresh-database reset against production.

## Provision the first admin

Admin access cannot be self-assigned through the app. After creating the trusted operations user, run this in the Supabase SQL Editor, replacing the email:

    update public.profiles as profile
    set role = 'admin'
    from auth.users as account
    where profile.id = account.id
      and lower(account.email) = lower('operations@example.com');

Then sign in with that account. Its saved profile role opens the admin workspace.

## Deployment notes

The last recorded deployment documentation identifies the private repository adam1861/siftli and production URL https://siftli-xi.vercel.app, with web/ as the Vercel project root and main deploying to production. These settings were not checked during this documentation update.

A 19 October note recorded that OPENROUTESERVICE_API_KEY was not configured in Vercel. Recheck the current Vercel environment before treating this historical observation as current. Supabase auth redirects must include the deployed domain and its /auth/callback route.

## Related documentation

- Repository overview and local changes: ../README.md
- Product and architecture status: ../plan.md
- Product context: ../context.md
- Pricing model: docs/moteur-tarification.md
- Historical production observations and code-level follow-up: docs/rapport-test-global.md
