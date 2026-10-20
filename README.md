# Siftli

Siftli is a Morocco-focused freight marketplace. This repository contains the current web product and the product, brand, and pricing documentation. The status below describes the source in this checkout as of 20 October 2026; it is not a claim that every integration or workflow has been verified in production.

## Current product

The Next.js application in web/ serves public marketplace pages and three authenticated workspaces:

- Shippers create transport requests, track their status, review carrier offers, negotiate, select an offer, and start checkout.
- Carriers manage trucks, availability, planned routes, documents, offers, and booked trips.
- Admins review carrier profiles and documents, monitor operations, and edit pricing assumptions.

Pricing combines a truck-route estimate, configurable cost assumptions, and ADM toll data. The repository also contains ChariPay checkout and webhook code. Carrier trips support multi-stop lanes and capacity checks, but automatic return-load optimization and live GPS tracking are not implemented.

## Run locally

From the repository root, change to web/, install dependencies, copy .env.example to .env.local, configure the required values, and run npm run dev. The app opens at http://localhost:3000 and redirects to the French marketplace.

See web/README.md for environment variables, Supabase setup, demo fixtures, and deployment notes. Server-only credentials must never use a NEXT_PUBLIC_ prefix.

## Documentation map

- plan.md — implementation status, technical architecture, limitations, and next priorities.
- context.md — product goals and the boundary between current workflows and future return-load optimization.
- brand.md — visual identity and its implementation in the web app.
- todo.md — current follow-up work.
- web/docs/moteur-tarification.md — pricing inputs and calculation details.
- web/docs/rapport-test-global.md — dated production observations and the later code-level status; historical checks are labeled as such.

## Repository and deployment

The application source is in web/. The project has been documented as the private GitHub repository adam1861/siftli, deployed on Vercel at https://siftli-xi.vercel.app, with web/ as the project root and pushes to main deploying production. Deployment settings and production integrations have not been rechecked as part of this documentation update.
