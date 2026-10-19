# Siftli Web

Siftli is a bilingual freight marketplace web app for Morocco. French is the default language. The public search is open to guests; a shipper signs in or creates an account to send a shipment request.

## Workspaces

- **Shipper:** create and track shipment requests, compare carrier offers, accept, decline or counter, and view confirmed bookings.
- **Carrier:** register trucks and availability, upload private verification documents, quote compatible requests, respond to shipper counters, and update booked trips.
- **Admin:** review carrier profiles and documents, monitor shipment/offer/booking records, and manage the cost assumptions used by price estimates.

All marketplace records are stored in Supabase and protected with row-level security. Carrier records become visible in public search after an admin approves the carrier. A booking is created when a shipper accepts an offer or a carrier accepts the shipper's counter-offer. Settlement happens outside Siftli for this MVP.

## Run locally

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). Copy `.env.example` to `.env.local` and add the Siftli Supabase project URL and publishable key.

## Price estimates

Prices use editable diesel, fuel-use, driver, vehicle, toll, loading, margin and platform-fee assumptions stored in Supabase. Route length is a city-to-city estimate adjusted by a road factor; it is not truck navigation. Carriers provide the offer that a shipper approves.

## Supabase setup

The Supabase project is `siftli` (project ref `tkjoymqtpbbfbjcyriul`). Its URL and publishable key are configured in local `.env.local` and Vercel. Do not use a service-role key in the browser.

Apply migrations in order:

1. `supabase/migrations/20261018125828_siftli_mvp_core.sql`
2. `supabase/migrations/20261018135440_marketplace_workflows.sql`

Both migrations are applied to the remote project. The second migration adds the live carrier, offers, bookings, events, private document metadata and pricing workflows. The Supabase CLI has not been authenticated in this workspace, so `supabase migration list` will not yet show the Dashboard-applied migrations until the CLI is linked and its history is repaired.

### Demo seed data

`supabase/seed.sql` adds repeatable demo trucks, shipment requests in each workflow status, carrier offers, bookings, shipment events and carrier document review records. It uses only the named `Demo Shipper`, `Demo Carrier` and `Demo Admin` profiles and approves the demo carrier so its trucks appear in public search. It does not create or modify other accounts. Rerunning the file resets only the fixture rows with its fixed IDs.

The Supabase CLI runs this seed after migrations for local development (`npx supabase db reset`). To add the fixture to the linked Siftli project without resetting its schema, run `supabase/seed.sql` in the Supabase SQL Editor. Seeded document rows open clearly labeled static previews; upload real sample files in the carrier workspace to exercise private storage and signed URLs.

The project was configured in the Dashboard before the Supabase CLI was authenticated. Before using `supabase db push`, authenticate and link the CLI, then register both migrations as already applied:

```bash
npx supabase login
npx supabase link --project-ref tkjoymqtpbbfbjcyriul
npx supabase migration repair --status applied 20261018125828 20261018135440 --linked
```

Email/password signup is enabled with email confirmation. The production Site URL is `https://siftli-xi.vercel.app`; both local and production `/auth/callback` URLs are allowed. Custom SMTP has not been configured. Supabase's default sender is limited to organization members and two emails per hour, so public email-confirmation delivery requires SMTP.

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

The brand identity is documented in the repository-level [`brand.md`](../brand.md). The logo mark is `public/brand/siftli-mark.svg`.
