import { canonicalCity, moroccanCities, type AdmTollQuote } from "./pricing";

// Illustrative distances and tolls, not a live routing or ADM tariff service.
const samples: Record<string, [number, number, number]> = {
  "Casablanca:Marrakech": [244, 3.2, 210],
  "Casablanca:Rabat": [87, 1.4, 60],
  "Casablanca:Tangier": [338, 4.6, 270],
  "Casablanca:Agadir": [461, 6.2, 375],
  "Casablanca:Fès": [295, 4.2, 220],
  "Marrakech:Agadir": [252, 3.5, 180],
  "Rabat:Tangier": [251, 3.4, 210],
  "Rabat:Fès": [207, 3, 150],
};

export function demoRoute(origin: string, destination: string) {
  const from = canonicalCity(origin);
  const to = canonicalCity(destination);
  if (!from || !to || from === to) throw new Error("Choose two different supported Moroccan cities.");
  const sample = samples[`${from}:${to}`] ?? samples[`${to}:${from}`];
  const a = moroccanCities[from as keyof typeof moroccanCities];
  const b = moroccanCities[to as keyof typeof moroccanCities];
  const rad = Math.PI / 180;
  const h = Math.sin((b.lat - a.lat) * rad / 2) ** 2
    + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin((b.lon - a.lon) * rad / 2) ** 2;
  const distanceKm = sample?.[0] ?? Math.round(6371 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h)) * 1.3);
  return { origin: from, destination: to, distanceKm, durationHours: sample?.[1] ?? Math.round(distanceKm / 65 * 100) / 100,
    trafficDelayMinutes: null, calculatedAt: new Date().toISOString(), provider: "Demo" as const };
}

export function demoToll(origin: string, destination: string, vehicleClass: number | null): AdmTollQuote {
  const from = canonicalCity(origin) ?? origin;
  const to = canonicalCity(destination) ?? destination;
  const sample = samples[`${from}:${to}`] ?? samples[`${to}:${from}`];
  return { quote_status: sample ? "priced" : "route_unmapped", total_amount_mad: sample ? Math.round(sample[2] * (vehicleClass === 1 ? 0.5 : vehicleClass === 2 ? 0.75 : 1)) : null,
    vehicle_class: vehicleClass, legs: [], source_url: null, source_checked_at: null };
}

type RoadPoint = { lat: number; lon: number };
let roadManifest: Promise<{ routes: Record<string, (RoadPoint | [number, number])[]> }> | null = null;

export async function demoRoadRoutes(origin: string, destination: string) {
  if (!roadManifest) roadManifest = fetch("/data/morocco-road-routes.json").then((response) => {
    if (!response.ok) throw new Error("Sample map unavailable.");
    return response.json();
  }).catch((error) => { roadManifest = null; throw error; });
  const manifest = await roadManifest;
  const direct = manifest.routes[`${origin}:${destination}`];
  const points = direct ?? [...(manifest.routes[`${destination}:${origin}`] ?? [])].reverse();
  const coordinates = points.map((point) => Array.isArray(point) ? { lat: point[0], lon: point[1] } : point);
  return { configured: true, routes: coordinates.length >= 2 ? [{ origin, destination, coordinates }] : [] };
}
