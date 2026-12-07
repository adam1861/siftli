# Roadmap

This roadmap applies to the browser-only portfolio demo, not a live logistics operation.

## Implemented and verified

- Public marketplace and direct Shipper / Carrier / Admin navigation.
- Explainable cost-based pricing and stable quote snapshots.
- Reverse-route matching, five-hour turnaround and reduced return pricing.
- Carrier responses followed by shipper selection, booking-conflict checks and delivery updates.
- Fictional document review, participant reviews, pricing controls and simulated commission settlement.
- Browser persistence, local file storage, reset and blocked-storage fallback.
- French, English and Arabic/RTL screens.
- Workflow tests and a public-data guard. GitHub Actions reports lint, test and production-build results.

## Next improvements

- Expand browser automation for keyboard navigation, mobile dialogs and language switching.
- Add more illustrative route pairs and explain unknown tolls more clearly.
- Cover storage-version migrations and consider export/import of fictional records.
- Improve accessibility and document-preview handling across browsers.

## Separate future research

Partial-route return matching, calibrated carrier-specific costs, ML pricing and multi-stop optimization need additional design and evaluation. A production marketplace would also need authenticated access, durable backend transactions, reviewed storage policies, operational validation and payment handling. None is required to try this demo.
