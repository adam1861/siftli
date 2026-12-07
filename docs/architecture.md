# Architecture and engineering decisions

Siftli was implemented by one developer, [@adam1861](https://github.com/adam1861), during a freelance mission. This document describes the public demo and identifies earlier backend work separately.

## Current data flow

```mermaid
flowchart LR
  UI[Shipper / Carrier / Admin] --> Actions[Typed domain commands]
  Actions --> Checks[Pricing and booking checks]
  Checks --> Records[Browser-local records]
  Records --> Local[localStorage]
  UI --> Files[IndexedDB: fictional uploads]
  Records --> Updates[Page and browser-tab notifications]
  Updates --> UI
```

Next.js serves pages and assets. Marketplace records and uploaded files remain in the browser; no shared backend receives them.

## Main source boundaries

| Module | Responsibility |
| --- | --- |
| `web/src/lib/pricing.ts` | Validate assumptions and calculate costs, margin, rounding and commission. |
| `web/src/lib/demo-routes.ts` | Sample route/toll inputs and bundled road geometry. |
| `web/src/lib/demo-store.ts` | Fictional fixtures, role views, domain commands, snapshots, persistence, subscriptions and file storage. |
| `web/src/lib/demo-types.ts` | Shared request, response, booking, document and profile types. |
| `web/src/components/workspace/marketplace-workspace.tsx` | Role UI and interaction handlers. |
| `web/src/lib/use-demo-road-route.ts` | Load map geometry and discard stale responses when selection changes. |

## Pricing

Operating cost is fuel + paid driver time + vehicle cost + known tolls. Carrier price is `cost / (1 − margin)`, rounded to the nearest 50 MAD. Commission is added afterward. Consumption changes with truck type and load; paid driver time includes a two-hour allowance.

Margin is a share of selling price, not a markup on cost. A 20% margin divides cost by 0.8. The UI exposes the components so this distinction can be inspected.

The demo uses illustrative route, fuel and toll values. Unknown tolls are excluded and labelled. This model does not infer demand or learn from completed shipments.

## Booking invariants

Carrier acceptance creates a response, not a reservation. Shipper selection checks that the response/request remains open and the truck remains available before creating a booking and closing competing responses. Duplicate selections and overlapping bookings are rejected. Booked requests cannot be removed through the open-request action.

Related records are saved as one browser state update. This is a single-visitor simulation: it does not claim production database concurrency guarantees across devices or simultaneous tabs. Historical SQL functions preserve the earlier server-side transaction design.

## Return loads

A candidate must reverse an earlier shipment's endpoints, fit the same truck and avoid another booking. Pickup follows the earlier arrival plus a five-hour buffer. When available, the later of estimated arrival and recorded delivery is used.

Return offers use saved estimated operating costs plus commission, without carrier margin. This demonstrates a pricing policy, not guaranteed return cargo or evidence that a no-margin policy is commercially sustainable.

## Persistence and privacy

Versioned localStorage holds structured records, IndexedDB holds fictional uploads, and an in-memory fallback handles blocked storage. Each browser has its own dataset. Reset restores generic fixtures. See [SECURITY.md](../SECURITY.md) for sample-data rules and the public-data guard.

## Original implementation versus public demo

The original full-stack implementation included authentication, PostgreSQL/Supabase schema and policies, database workflow functions, document storage and external pricing-input integrations. Retained SQL migrations are historical source, not live configuration. The public demo replaces runtime dependencies with local data so reviewers can explore without credentials or backend setup.

## Verification

`npm test` runs the public-data guard and workflow tests: request-to-review lifecycle, return pricing/turnaround, duplicate/overlapping bookings, stable snapshots, reload persistence, reset, blocked storage and malformed JSON. GitHub Actions also runs lint without warnings and a production build. Browser checks inspect UI behavior; they are not a production operational audit.
