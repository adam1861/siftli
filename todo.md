# Current follow-up work

**Updated 21 October 2026.** Status is based on the code and migrations in this checkout. Production access and remote database state were not checked during this update.

## Next

- Verify the full workflow in a dedicated non-production environment: create and remove an open request, confirm that removal is blocked after booking, accept or decline a request as a carrier, update delivery status, and record commission settlement.
- Reconcile the linked Supabase migration history with all twenty-six local migrations before applying another remote change. The 19 October production audit found migration-history drift; current remote state has not been rechecked.
- Verify the direct-cash booking and commission workflow in a dedicated environment, and reconcile the settlement migration with remote history before production use.
- Confirm the Vercel settings for Supabase, TomTom, OpenRouteService, and the scheduled diesel reference refresh. This checkout does not establish whether each remote setting is active.
- Continue checking French, English, and Arabic copy and accessibility across public and authenticated screens.
- Validate carrier cost assumptions, truck restrictions, document expiry/review operations, Moroccan legal and insurance requirements, cash settlement, and invoicing before a broad launch.
- Treat automatic return-load discovery and ranking as a separate future feature; it is not implemented in the current app.

## Implemented in source; production behavior still needs evidence

- Admin operational indicators, carrier/document review, pricing controls, and manual commission status updates.
- Diesel unit-price/source information in pricing surfaces, plus stored source and timestamp fields.
- A carrier accepting the fixed recommended price confirms the booking immediately and closes competing responses. The shipper pays the carrier in cash; Siftli commission is recorded as separately due from the carrier.
- A booking uses one compatible truck for the complete shipment route. Carrier trip plans, shared-route allocations, and segment-capacity reservations have been retired by the latest local migration.
- The carrier accepts or declines the fixed recommended price; acceptance confirms the booking immediately.
- A shipper can remove an open unbooked request, including its carrier responses. Confirmed bookings have no cancellation status or removal action.
