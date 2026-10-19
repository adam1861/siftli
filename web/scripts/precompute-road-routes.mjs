import { createClient } from "@supabase/supabase-js";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const scriptDirectory = dirname(fileURLToPath(import.meta.url));
const webDirectory = resolve(scriptDirectory, "..");
const envText = (await readFile(resolve(webDirectory, ".env.local"), "utf8")).replace(/^\uFEFF/, "");
const readEnv = (name) => {
  const line = envText.split(/\r?\n/).find((entry) => entry.startsWith(`${name}=`));
  return line?.slice(name.length + 1).trim().replace(/^['"]|['"]$/g, "") ?? "";
};

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || readEnv("NEXT_PUBLIC_SUPABASE_URL");
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || readEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY");
const applicationUrl = (process.env.SIFTLI_URL || "https://siftli-xi.vercel.app").replace(/\/$/, "");
const outputPath = resolve(webDirectory, "public/data/morocco-road-routes.json");
const batchSize = 2;
const cityNames = [
  "Casablanca", "Marrakech", "Rabat", "Tangier", "Fes", "Agadir", "Kenitra", "Oujda",
  "Meknes", "Safi", "El Jadida", "Settat", "Beni Mellal", "Tetouan", "Nador", "Laayoune",
];

if (!supabaseUrl || !supabaseAnonKey) {
  throw new Error("Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY in web/.env.local.");
}

const supabase = createClient(supabaseUrl, supabaseAnonKey, { auth: { persistSession: false } });
const { data: trucks, error } = await supabase
  .from("trucks")
  .select("home_city,destination_cities")
  .eq("is_available", true);
if (error) throw new Error(`Could not read public carrier routes: ${error.message}`);

const normalize = (name) => name.trim().normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const supportedCities = new Map(cityNames.map((name) => [normalize(name), name]));
const routes = new Map();
for (const truck of trucks ?? []) {
  const origin = supportedCities.get(normalize(truck.home_city ?? ""));
  if (!origin) continue;
  const destinations = truck.destination_cities?.length ? truck.destination_cities : cityNames;
  for (const name of destinations) {
    const destination = supportedCities.get(normalize(name));
    if (!destination || destination === origin) continue;
    routes.set(`${origin}:${destination}`, { origin, destination });
  }
}

const manifest = { version: 1, generatedAt: new Date().toISOString(), source: "OpenRouteService driving-hgv", routes: {} };
const pause = (milliseconds) => new Promise((resolvePause) => setTimeout(resolvePause, milliseconds));
const saveManifest = async () => {
  await mkdir(dirname(outputPath), { recursive: true });
  await writeFile(`${outputPath}.tmp`, `${JSON.stringify(manifest)}\n`, "utf8");
  await rename(`${outputPath}.tmp`, outputPath);
};

let pending = [...routes.values()];
const attempts = new Map();
const completedRequests = new Set();
const totalRoutes = pending.length;
console.log(`Precomputing ${totalRoutes} currently published road routes from ${applicationUrl}.`);
while (pending.length) {
  const batch = pending.slice(0, batchSize);
  const response = await fetch(`${applicationUrl}/api/road-routes`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ routes: batch }),
  });
  const result = await response.json();
  if (!response.ok) {
    if (response.status !== 429) throw new Error(`Route API returned HTTP ${response.status}: ${result.error ?? "unknown error"}`);
    for (const route of batch) attempts.set(`${route.origin}:${route.destination}`, (attempts.get(`${route.origin}:${route.destination}`) ?? 0) + 1);
    const skipped = batch.filter((route) => attempts.get(`${route.origin}:${route.destination}`) >= 4);
    if (skipped.length) console.warn(`Skipped after repeated HTTP 429 responses: ${skipped.map((route) => `${route.origin} → ${route.destination}`).join(", ")}`);
    pending = pending.filter((route) => (attempts.get(`${route.origin}:${route.destination}`) ?? 0) < 4);
    console.log("Route API is rate-limiting requests; continuing in 60 seconds.");
    await pause(60_000);
    continue;
  }

  const loadedIds = new Set();
  for (const route of result.routes ?? []) {
    if (Array.isArray(route.coordinates) && route.coordinates.length >= 2) {
      const routeId = `${route.origin}:${route.destination}`;
      manifest.routes[routeId] = route.coordinates;
      const requestId = `${route.requestedOrigin ?? route.origin}:${route.requestedDestination ?? route.destination}`;
      loadedIds.add(requestId);
      completedRequests.add(requestId);
    }
  }
  await saveManifest();
  for (const route of batch) {
    if (loadedIds.has(`${route.origin}:${route.destination}`)) continue;
    const routeId = `${route.origin}:${route.destination}`;
    attempts.set(routeId, (attempts.get(routeId) ?? 0) + 1);
  }
  pending = pending.filter((route) => (attempts.get(`${route.origin}:${route.destination}`) ?? 0) < 4 && !completedRequests.has(`${route.origin}:${route.destination}`));
  const skipped = batch.filter((route) => (attempts.get(`${route.origin}:${route.destination}`) ?? 0) >= 4);
  if (skipped.length) console.warn(`Skipped after repeated errors: ${skipped.map((route) => `${route.origin} → ${route.destination}`).join(", ")}`);
  console.log(`${routes.size - pending.length}/${routes.size} requested; ${Object.keys(manifest.routes).length} geometries saved.`);

  if (result.rateLimited) {
    const delay = Math.max(60, Number(result.retryAfterSeconds) || 60) * 1_000;
    console.log(`OpenRouteService is rate-limiting requests; continuing in ${Math.ceil(delay / 1_000)} seconds.`);
    await pause(delay);
  } else if (pending.length) {
    await pause(3_100);
  }
}

console.log(`Saved ${Object.keys(manifest.routes).length}/${totalRoutes} route geometries to ${outputPath}.`);
