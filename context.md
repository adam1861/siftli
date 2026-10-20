# Siftli product context

**Updated 20 October 2026.** This document describes the product direction alongside the implementation currently present in this repository. See plan.md for the technical inventory and web/README.md for setup.

## Product

Siftli connects Moroccan businesses that need freight transport with verified transport companies. Shippers submit route, cargo, weight, truck, and pickup requirements. Carriers manage fleet availability and submit offers. Shippers can compare and negotiate offers before reserving a carrier.

The product aims to make freight pricing easier to understand and to help carriers use truck capacity more effectively on multi-stop and return routes. The current price is an operational estimate, not a guaranteed market price. The carrier's offer and the shipper's accepted amount govern the booking.

## Current workflows in the web application

### Shipper

A signed-in shipper can create and track requests, compare offers grouped by request, counter or decline an offer, select an offer, start ChariPay checkout, manage company details, and review the other party after delivery. Requests support one-time, recurring, and selected-day schedules. Shippers can mark a request as eligible for shared-capacity transport.

When a shipper selects an offer, the database creates a payment-pending booking while keeping the shipment open. Other carrier offers are closed after a successful payment webhook. The user interface and payment lifecycle still need end-to-end validation in a non-production environment.

### Carrier

A carrier can manage trucks and cargo compatibility, set availability, publish a multi-stop trip, inspect compatible shipment requests, submit offers, upload verification documents, and update a booked trip through in-transit and delivered. Shared-capacity offers can occupy a lane between stops subject to the truck's capacity on each segment.

### Admin

An admin can review carrier and document status, inspect shipment and booking activity, adjust pricing inputs, and monitor marketplace indicators. Admin access is assigned to a trusted account outside self-service signup.

### Public marketplace

Guests can browse eligible carrier routes, view road-following corridors on a map when the route service is configured, and calculate an indicative route price. Creating a shipment request requires a shipper account.

## Current product boundaries

The codebase is one Next.js web application backed by Supabase. It does not contain a separate native carrier app or FastAPI service. The database contains planned carrier trips and capacity-aware groupage logic, but there is no automatic empty-return matching optimizer that ranks and proposes backhaul loads. There is no live GPS tracking, push notification system, predictive pricing model, or completed-trip analytics pipeline.

Pricing uses editable assumptions, TomTom truck-routing estimates, ADM toll data, and a diesel reference source. The route estimate describes traffic when calculated, not a forecast for the pickup date. The result uses a representative truck profile because full dimensions are not captured consistently for each carrier.

Carrier verification, private document storage, and row-level security are implemented in the app and migrations. A code path existing does not by itself establish that production secrets, scheduled jobs, migration history, or payment-provider behavior are configured and verified.

## Longer-term direction

The product vision remains a trustworthy freight marketplace with transparent cost estimates and profitable return-load opportunities. Future work should measure carrier economics and shipper savings before promising discounts, automate backhaul ranking only after operational rules are agreed, and validate the Moroccan legal, insurance, payment, and tax model before a broad commercial launch.
