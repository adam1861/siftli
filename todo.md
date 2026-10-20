# Current follow-up work

**Updated 20 October 2026.** Status is based on the code and migrations in this checkout. Items requiring provider or production access are not marked complete based on source inspection alone.

## In progress

- Verify the shipper offers view and payment lifecycle in a dedicated environment: grouping by shipment, a selected offer awaiting payment, cancellation/expiry, and successful payment. The grouping and shipment-filtered view are implemented and build successfully; no end-to-end run has been recorded.

## Next

- Verify the full booking path in a dedicated test environment: request, multiple carrier offers, counter, decline, offer selection, payment success/failure, webhook retries, cancel/reselect, and final shipment/booking statuses.
- Reconcile the linked Supabase migration history with all twenty local migrations before applying another remote change. The last recorded production audit found migration-history drift; current remote state has not been rechecked.
- Confirm the Vercel settings for Supabase, TomTom, OpenRouteService, ChariPay, and the scheduled diesel reference refresh. This checkout does not establish whether each remote setting is active.
- Add automatic return-load discovery and ranking on top of carrier trips. The app currently supports planned multi-stop routes and capacity-aware groupage lanes, but does not calculate or recommend backhaul matches.
- Continue checking French, English, and Arabic copy and accessibility across public and authenticated screens.
- Validate carrier cost assumptions, truck restrictions, document expiry/review operations, Moroccan legal and insurance requirements, settlement, and invoicing before a broad launch.

## Implemented in source; production behavior still needs evidence

- Admin operational indicators and pricing controls.
- Diesel unit-price/source information in pricing surfaces, plus stored source and timestamp fields.
- Shipment selection reserves a payment-pending booking. Other offers remain open until a successful ChariPay webhook; the database closes competing offers when it confirms payment.
- Carrier multi-stop trip planning, lane offers, and per-segment capacity checks.
