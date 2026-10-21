# Siftli

Siftli is a Morocco-focused freight marketplace. This repository contains the current Next.js web application, its product and pricing documentation, and Supabase migrations. This snapshot describes the local checkout on 21 October 2026; it is not a fresh production audit.

## Current product

The web application in `web/` provides public marketplace pages and shipper, carrier, and admin workspaces:

- Shippers create transport requests at a calculated fixed recommended price, remove their open request before a booking is confirmed, follow bookings, and review a participant after delivery. Compatible carriers accept or decline the fixed price.
- Carriers manage trucks and availability, accept or decline compatible fixed-price requests, manage required documents, and update booking delivery status.
- Admins review carriers and documents, monitor operations, and update pricing assumptions and commission records.

Each booking uses one truck for the full shipment route. There is no shared-load or multi-stop route option. When a carrier accepts the fixed recommended price, the booking is confirmed immediately and competing responses are closed. The shipper pays the carrier directly in cash; the carrier owes Siftli a separately tracked commission.

An unbooked request can be removed by its shipper, which deletes the request and its carrier responses. Once a carrier confirms the booking, the shipper cannot remove it; shipment and booking statuses have no cancellation state.

Pricing combines a truck-route estimate, editable cost assumptions, diesel reference data, and ADM toll data. The recommended amount is saved on each request as a fixed price; carriers may accept or decline it, with no price negotiation. Automatic return-load matching and live GPS tracking are not implemented.

## Run locally

From the repository root, change to `web/`, install dependencies, copy `.env.example` to `.env.local`, configure the required values, and run `npm run dev`. The app opens at `http://localhost:3000` and redirects to the French marketplace.

See `web/README.md` for environment variables, Supabase setup, demo fixtures, and deployment notes. Server-only credentials must never use a `NEXT_PUBLIC_` prefix.

## Documentation map

- `plan.md` — implementation status, architecture, limitations, and future priorities.
- `context.md` — product goals and the boundary between current workflows and future ideas.
- `brand.md` — visual identity and its implementation in the web app.
- `general.md` — demo data and operational safety notes.
- `todo.md` — current follow-up work.
- `web/docs/moteur-tarification.md` — pricing inputs and calculation details.
- `web/docs/rapport-test-global.md` — historical production observations and current local-code status.

## Repository and deployment

The application source is in `web/`. Earlier repository notes identify `adam1861/siftli` and `https://siftli-xi.vercel.app`, with `web/` as the Vercel project root. Deployment settings, the remote Supabase schema, and production behavior have not been rechecked for this snapshot.
