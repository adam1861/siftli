# Siftli Web

The Siftli MVP is one responsive web app. Guests land on a freight search page with GPS-assisted pickup, cargo details, and sample truck matches. Booking prompts for a shipper sign-in or sign-up. Clients can also open the shipper, carrier, and Siftli admin demo workspaces from the public page.

## Run locally

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

Copy `.env.example` to `.env.local` and add the Siftli Supabase project URL and publishable key. Real shipper sign-up, sign-in, sign-out, and booking-request persistence require these values.

## Current foundation

- Next.js App Router and TypeScript
- Tailwind CSS with Siftli design tokens
- Supabase Auth with cookie-based sessions for browser and server use
- Supabase migration for account profiles, row-protected shipment requests, and private carrier-document policies
- Zod shipment input schema
- Lucide icons and reusable button styles
- Public freight search with OpenStreetMap, browser geolocation, route and cargo inputs, and sample carrier results
- Responsive shipper, carrier and admin workspaces with dedicated Overview, Shipments/Loads, Offers, Pricing, Fleet, Earnings, Verification, and Profile pages where relevant
- Working local demo flows for creating shipments, reviewing and accepting/countering offers, managing trucks and availability, reviewing carriers, updating operations statuses, and editing sample settings

Shipper accounts and booking requests use Supabase when the project environment variables are configured. Truck matches and indicative prices remain sample values, and carrier/admin workspaces still use local demo data. Booking requests are saved to the signed-in shipper’s account; they do not contact a carrier or take payment.

## Supabase setup

The remote project `siftli` is connected to this app (project ref `tkjoymqtpbbfbjcyriul`). Its URL and publishable key are already in the local, git-ignored `.env.local` file. `.env.example` is a template for other machines.

The initial migration in `supabase/migrations/20261018125828_siftli_mvp_core.sql` has been applied in the Dashboard SQL editor. It creates `profiles` and `shipments`, enables RLS, adds profile creation on signup, and adds four user-scoped carrier-document policies. The private `carrier-documents` bucket is already created with a 10 MB limit and PDF, JPEG, and PNG allowed. Email/password sign-up is enabled with email confirmation, and `http://localhost:3000/auth/callback` is allow-listed. Custom SMTP is not configured yet; Supabase's default sender only delivers to project organization members and currently allows 2 emails per hour, so client email confirmations need SMTP before wider onboarding.

The schema was applied before the Supabase CLI was authenticated, so the remote CLI migration history has not been initialized. Before the next `db push`, authenticate and link the CLI, then register this already-applied migration:

```bash
npx supabase login
npx supabase link --project-ref tkjoymqtpbbfbjcyriul
npx supabase migration repair --status applied 20261018125828 --linked
```

After that, create future changes as migration files and apply them with `npx supabase db push`. The CLI link may ask for the database password. The browser app only uses the publishable key; it does not use the database password or a service-role/secret key.

Only shipper sign-up/sign-in and shipment-request persistence are live in this MVP. Carrier and admin workspaces still use local demo data, and truck matches/prices are illustrative rather than live carrier inventory or quotes.

## Vercel deployment

The `siftli` Next.js project is deployed to [https://siftli-xi.vercel.app](https://siftli-xi.vercel.app) in the Paris (`cdg1`) region. The public Supabase URL and publishable key are configured in Vercel for production, preview, and development. This app is the `web` directory in the private `adam1861/siftli` GitHub repository; Vercel should use `web` as its Root Directory. Pushes to `main` deploy to production, and other branches create preview deployments.

Supabase Auth still has `http://localhost:3000` as its Site URL and only the local callback URL in its redirect allow-list. Before production sign-ups can return to the deployed app, update the Site URL to `https://siftli-xi.vercel.app` and add `https://siftli-xi.vercel.app/auth/callback` to Redirect URLs. Custom SMTP remains unconfigured, as noted above.

The visual identity and palette are documented in the repository-level [`brand.md`](../brand.md). The production logo mark is `public/brand/siftli-mark.svg`.
