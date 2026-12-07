# Siftli — interactive freight marketplace demo

Developed by [@adam1861](https://github.com/adam1861). A portfolio demonstration of a Morocco-focused freight marketplace, cost-based pricing engine, and discounted return-load workflow.

## Try the three roles

The header opens **Shipper**, **Carrier**, and **Admin** workspaces immediately. There are no accounts, passwords, or database connections.

- **Shipper:** create requests, review carrier responses and fictional documents, choose a carrier, and review completed deliveries.
- **Carrier:** manage the sample fleet, accept or decline requests, explore return loads, and update deliveries.
- **Admin:** review carriers and documents, inspect bookings, record simulated commission settlements, and edit pricing assumptions.

The demo starts with fictional trucks, open requests, a pending carrier response, an outbound booking, a matching return load, and a completed trip. Try Carrier → load board to explore Marrakech → Casablanca after the sample Casablanca → Marrakech booking.

## Run locally

```sh
cd web
npm ci
npm run dev
```

Open http://localhost:3000. No environment variables, Supabase project, Docker, or routing API credentials are required.

## Browser persistence

Demo records live in `localStorage` under `siftli-demo-v1`. Uploaded sample files live in the browser's IndexedDB. All three roles share the same local data, and changes survive refreshes. Each browser has its own independent demo; nothing is sent to a shared database. If browser storage is blocked, an in-memory fallback keeps the current visit usable and the header shows a notice.

**Reset demo** restores the fictional examples and clears locally uploaded files. Clearing site data also removes the demo. Use fictional documents when trying uploads.

## Pricing and return loads

The engine uses distance, duration, fuel consumption, driver and vehicle costs, illustrative tolls, carrier margin, and platform commission. New requests retain their calculated price breakdown when pricing assumptions change.

Compatible reverse-route loads can be offered after a five-hour turnaround buffer. Their price covers estimated operating costs plus platform commission, with the carrier margin removed. This is an illustrative business rule, not a guarantee that a truck will receive a return load or make a profit.

Distances, durations, tolls and diesel prices are **sample assumptions**, not live quotes. Common routes have bundled sample values; other supported city pairs use approximate distance estimates. Map geometry is bundled; map tiles are loaded from OpenStreetMap.

## Validation

```sh
cd web
npm run check:privacy
npm test
npm run build
npm run lint
```

See [web/README.md](web/README.md) for implementation details. Existing `web/supabase/` migrations and older planning documents are retained as historical source material; the demo does not execute or connect to them.

Public sample-data rules and exposure handling are documented in [SECURITY.md](SECURITY.md).
