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

function simplifyCoordinates(coordinates, toleranceMeters = 80) {
  if (coordinates.length <= 2) return coordinates.map(({ lat, lon }) => [Number(lat.toFixed(5)), Number(lon.toFixed(5))]);

  const latitudeScale = 111_320;
  const averageLatitude = coordinates.reduce((total, point) => total + point.lat, 0) / coordinates.length;
  const longitudeScale = latitudeScale * Math.cos((averageLatitude * Math.PI) / 180);
  const keep = new Uint8Array(coordinates.length);
  keep[0] = 1;
  keep[coordinates.length - 1] = 1;
  const segments = [[0, coordinates.length - 1]];

  while (segments.length) {
    const [start, end] = segments.pop();
    const first = coordinates[start];
    const last = coordinates[end];
    const ax = first.lon * longitudeScale;
    const ay = first.lat * latitudeScale;
    const bx = last.lon * longitudeScale;
    const by = last.lat * latitudeScale;
    const dx = bx - ax;
    const dy = by - ay;
    let farthestDistance = toleranceMeters;
    let farthestIndex = -1;

    for (let index = start + 1; index < end; index += 1) {
      const point = coordinates[index];
      const px = point.lon * longitudeScale;
      const py = point.lat * latitudeScale;
      const projection = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
      const distance = Math.hypot(px - (ax + projection * dx), py - (ay + projection * dy));
      if (distance > farthestDistance) {
        farthestDistance = distance;
        farthestIndex = index;
      }
    }

    if (farthestIndex < 0) continue;
    keep[farthestIndex] = 1;
    segments.push([start, farthestIndex], [farthestIndex, end]);
  }

  return coordinates.flatMap((point, index) => keep[index]
    ? [[Number(point.lat.toFixed(5)), Number(point.lon.toFixed(5))]]
    : []);
}

if (process.argv.includes("--compact-existing")) {
  const manifest = JSON.parse(await readFile(outputPath, "utf8"));
  let originalPointCount = 0;
  let compactPointCount = 0;
  for (const [routeId, coordinates] of Object.entries(manifest.routes ?? {})) {
    originalPointCount += coordinates.length;
    const objects = coordinates.map((point) => Array.isArray(point)
      ? { lat: Number(point[0]), lon: Number(point[1]) }
      : point);
    const compact = simplifyCoordinates(objects);
    compactPointCount += compact.length;
    manifest.routes[routeId] = compact;
  }
  manifest.coordinateFormat = "[latitude, longitude] pairs; simplified to 80 m tolerance";
  await writeFile(`${outputPath}.tmp`, `${JSON.stringify(manifest)}\n`, "utf8");
  await rename(`${outputPath}.tmp`, outputPath);
  console.log(`Compacted ${Object.keys(manifest.routes).length} route geometries from ${originalPointCount} to ${compactPointCount} points.`);
  console.log(`Wrote ${outputPath}; ${JSON.stringify(manifest).length} bytes.`);
  process.exit(0);
}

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

const manifest = { version: 1, generatedAt: new Date().toISOString(), source: "OpenRouteService driving-hgv", coordinateFormat: "[latitude, longitude] pairs; simplified to 80 m tolerance", routes: {} };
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
      manifest.routes[routeId] = simplifyCoordinates(route.coordinates);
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
