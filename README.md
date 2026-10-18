# Siftli

Siftli is an MVP freight marketplace for Morocco. The web application is in [`web/`](web/), and the product plan and visual identity are documented in [`plan.md`](plan.md) and [`brand.md`](brand.md).

## Run the web app

```bash
cd web
npm install
npm run dev
```

Copy `web/.env.example` to `web/.env.local` and add the Supabase project URL and publishable key to enable shipper authentication and shipment requests.

## Deployment

The source repository is [github.com/adam1861/siftli](https://github.com/adam1861/siftli). The production site is [siftli-xi.vercel.app](https://siftli-xi.vercel.app). Vercel uses `web` as the project root directory. Pushes to `main` deploy to production; other branches create preview deployments.
