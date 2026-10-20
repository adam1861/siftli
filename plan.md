# Siftli — current product and technical plan

**Updated 20 October 2026.** This plan reflects the source code and SQL migrations in this repository. It separates implemented code from production readiness and longer-term product ideas. It is not a deployment audit or a claim that all workflows have been tested.

## Current implementation

| Area | Present in the repository | Boundary / verification status |
|---|---|---|
| Public marketplace | Guest search, carrier route map, public information pages, French/English/Arabic UI | Requires configured Supabase and route services for live data and geometry. Production configuration was not checked during this update. |
| Shipper workspace | Requests, recurring schedules, offers grouped by shipment, counters, booking status, payment initiation, reviews, company profile | Offers can be opened from a shipment-specific filtered view. The production data flow has not had an end-to-end test. |
| Carrier workspace | Fleet, availability, planned multi-stop trips, compatible load board, offers, documents, earnings, reviews, trip status | No native mobile application or live location tracking. |
| Admin workspace | Carrier/document review, shipment/offer operations, pricing inputs and operational metrics | Admin must be provisioned for a trusted account. |
| Pricing | Deterministic cost model using route distance/time, diesel, truck class, weight, driver and vehicle assumptions, loading, margin, platform fee, and mapped ADM tolls | Uses a representative 40-tonne, five-axle semi-trailer route profile. Estimates are not guaranteed future traffic or a carrier quote. |
| Booking and payment | Offer selection creates a payment-pending booking; server checkout creates a ChariPay session; signed webhook reconciliation confirms payment and closes competing offers | Code and migrations exist. Sandbox/production payment flows have not been validated as part of this update. |
| Shared capacity | Carrier trips define stop sequences; offers/bookings can reserve a lane with per-segment capacity checks | This is trip planning and groupage support, not an automatic return-load optimizer. |
| Verification and access | Supabase Auth, role-specific workspaces, row-level security, private carrier-document storage, admin review functions | Correct production policy and storage configuration still require environment-level validation. |

## Stack and repository layout

The implementation is a single Next.js 16.4.2 App Router application using React 19, TypeScript, Tailwind CSS 4, Leaflet, and Supabase SSR/client libraries. Supabase provides authentication, PostgreSQL, row-level security, storage, and transactional database functions. No separate FastAPI backend, React Native app, Redis service, or PostGIS routing service is present in this repository.

The application source is under web/src. SQL migrations and repeatable fixtures are under web/supabase. Pricing and route notes are under web/docs. Root-level files cover product context, brand, and follow-up work.

External integrations in source:

- TomTom truck-routing API for distance and current-traffic duration.
- ADM tariff and city-route data stored in Supabase and queried by database functions.
- OpenVan.camp diesel reference refresh configured in a Supabase migration.
- OpenRouteService road geometry for published carrier routes.
- ChariPay hosted checkout and signed payment webhooks.

The relevant server variables are listed in web/.env.example. Routing, payment, and privileged Supabase secrets must remain server-side. The existence of migrations or integration code does not prove that remote secrets, schedules, or provider accounts are currently active.

## Core state transitions

1. A shipper creates a request with route, cargo, weight, pickup date/frequency, vehicle requirement, and optional shared-capacity permission. The app calculates and stores an indicative price.
2. Eligible carriers submit one offer per shipment. Offers can remain available to the shipper for comparison; the shipper may counter or decline.
3. Selecting an offer reserves one payment-pending booking for the shipment. The shipment remains requested while payment is pending. The selected offer is marked accepted, while other offers are not closed yet.
4. A verified successful ChariPay webhook confirms the booking, assigns the shipment, and closes competing offers. Failed or expired payment attempts do not confirm the booking. The shipper can cancel a selection when no active checkout session prevents it.
5. The carrier advances a confirmed trip to in-transit and then delivered. Participants can review each other after delivery.

The database functions enforce these transitions and lock affected records. A production or sandbox end-to-end run has not been performed in this documentation task.

## Pricing model

The current implementation estimates a route using TomTom's truck profile, looks up ADM toll legs where a truck class and route mapping are available, and applies configurable diesel and operating-cost assumptions. The model adds two hours to the route duration for driver-cost estimation, adjusts consumption for cargo weight, applies a carrier margin and platform fee, and rounds the shipper-facing estimate to the nearest 50 MAD. See web/docs/moteur-tarification.md for inputs, source timestamps, and limitations.

The formula is deterministic and editable by an admin. It is not trained on transaction history, does not forecast future traffic, and does not yet include measured carrier-specific costs or a calibrated empty-repositioning component.

## Data and migrations

The migration directory currently contains twenty ordered SQL files covering profiles, shipments, trucks, offers, bookings, events, carrier documents, pricing, diesel provenance, shipment frequency, ChariPay, ADM tolls, document requirements, reviews, carrier trips/groupage capacity, and truck options/default ADM class. A fresh local database applies the files in order and loads web/supabase/seed.sql.

The seed requires pre-existing Demo Shipper, Demo Carrier, and Demo Admin accounts in Supabase Auth. It creates or refreshes only fixed-ID fixture rows for those profiles; it does not provision account passwords. The remote migration-history state has not been rechecked in this update. Before applying migrations to a linked project, compare the remote schema and history with this full local migration set and repair history only when confirmed.

## Known gaps and next priorities

1. Finish and validate the in-progress grouped-offers interface against open shipments, payment-pending selections, counters, and expired/cancelled checkouts.
2. Exercise shipment creation, offers, booking selection/cancellation, checkout success/failure, webhook idempotency, trip capacity, reviews, document storage, and RLS in a dedicated test environment.
3. Reconcile the linked Supabase migration history before another remote schema change.
4. Confirm Vercel environment variables and the OpenRouteService, TomTom, diesel-refresh, and ChariPay configuration; production state was not checked here.
5. Build and measure an explicit return-load matching policy before presenting planned trips as automated backhaul optimization.
6. Validate carrier costs, vehicle dimensions/restrictions, document expiry operations, legal responsibilities, insurance, invoicing, and payment settlement before a broad launch.

## Product direction

The long-term concept remains a freight marketplace that makes pricing understandable and helps carriers earn from useful return loads. Future work may include route-aware backhaul recommendations, richer event/audit records, carrier-specific cost calibration, analytics, notifications, and mobile workflows. These are targets, not current capabilities or measured outcomes.
