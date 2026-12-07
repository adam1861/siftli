# Siftli browser demo

**[Try the live demo](https://siftli-xi.vercel.app/en)**

A solo-built Next.js portfolio demo by [@adam1861](https://github.com/adam1861), with public Shipper, Carrier and Admin tabs. No authentication service, SQL database, backend credentials, or routing API subscription is used.

## Development

```sh
npm ci
npm run dev
```

Open http://localhost:3000. French, English and Arabic routes remain available under `/fr`, `/en` and `/ar`. Workspaces can be opened directly, for example `/en/carrier` or `/fr/admin/pricing`.

```sh
npm run check:privacy
npm test
npm run build
npm start
```

## Implementation

- `src/lib/demo-store.ts`: versioned localStorage state, fictional fixtures, multi-record booking actions, role-specific views and IndexedDB file storage.
- `src/lib/demo-types.ts`: shared domain types.
- `src/lib/demo-routes.ts`: illustrative route and toll assumptions, plus bundled road geometry lookup.
- `src/lib/pricing.ts`: cost-based pricing calculation.
- `src/components/workspace/demo-header.tsx`: role navigation, author credit, storage status and reset.

Each visitor gets a separate dataset stored in their browser. The URL determines the role being explored, so refreshes, direct links and browser history work without login. Updates notify the current page and other open tabs on the same origin. They do not sync between devices or visitors.

Records are stored under the `siftli-demo-v1` localStorage key. File blobs are stored in the `siftli-demo-files` IndexedDB database. A session fallback handles unavailable storage; the header warns when changes will not survive the visit. Reset restores relative-date fixtures and clears demo uploads. The demo never clears unrelated localStorage keys.

The initial dataset includes complete fictional carrier documents so visitors can try the full matching and booking flow immediately, plus a pending carrier/document for admin review. Sample document previews are clearly marked fictional.

## Routes and prices

Quote calculations run locally. Known city pairs use sample route distance, duration and toll values. Remaining supported city pairs use approximate geographic distance with a road factor, and unknown tolls are excluded. These figures are not current road restrictions, traffic or official tariffs.

Road geometry is read from `public/data/morocco-road-routes.json`, with reverse routes reused when needed. OpenStreetMap map tiles still require internet access. No authenticated API routes or request proxy remain.

The existing `supabase/` directory and [archived proposals](../docs/archive/) are historical references only. Supabase packages and runtime clients have been removed. Existing environment files are ignored by the demo; `.env.example` intentionally contains no credentials.

## Tests

`npm test` uses Node's built-in test runner against the actual domain code. It covers role datasets, the request-to-review lifecycle, return pricing and turnaround, duplicate/conflicting bookings, price snapshots, reload persistence, reset, blocked storage and corrupt JSON recovery.

For the solo contribution, pricing rationale and current architecture, see the [repository README](../README.md) and [architecture guide](../docs/architecture.md).
