import { cacheLife } from "next/cache";
import { NextResponse } from "next/server";
import { canonicalCity, moroccanCities } from "@/lib/pricing";
import { createClient as createSupabaseClient } from "@/lib/supabase/server";

type RoadRouteRequest = { origin: string; destination: string };
type RoadRouteResult = RoadRouteRequest & { coordinates: { lat: number; lon: number }[] };
type PublishedTruckRouteRow = { home_city: string; destination_cities: string[] | null };
type OpenRouteServiceFeatureCollection = {
  features?: { geometry?: { type?: string; coordinates?: unknown } }[];
};

export const maxDuration = 60;

async function getCachedRoadRoute(origin: string, destination: string) {
  "use cache";
  cacheLife("weeks");

  const apiKey = process.env.OPENROUTESERVICE_API_KEY;
  if (!apiKey) throw new Error("Road routing service is not configured.");

  const originCoordinates = moroccanCities[origin as keyof typeof moroccanCities];
  const destinationCoordinates = moroccanCities[destination as keyof typeof moroccanCities];
  const url = new URL("https://api.heigit.org/openrouteservice/v2/directions/driving-hgv");
  url.searchParams.set("start", `${originCoordinates.lon},${originCoordinates.lat}`);
  url.searchParams.set("end", `${destinationCoordinates.lon},${destinationCoordinates.lat}`);

  const response = await fetch(url, {
    headers: { Authorization: apiKey, Accept: "application/geo+json, application/json" },
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) throw new Error(`Road route request failed with status ${response.status}.`);

  const data = await response.json() as OpenRouteServiceFeatureCollection;
  const geometry = data.features?.[0]?.geometry;
  if (geometry?.type !== "LineString" || !Array.isArray(geometry.coordinates)) {
    throw new Error("Road route response did not contain route geometry.");
  }

  const coordinates = geometry.coordinates.flatMap((coordinate) => {
    if (!Array.isArray(coordinate) || coordinate.length < 2) return [];
    const [lon, lat] = coordinate;
    if (typeof lat !== "number" || typeof lon !== "number" || !Number.isFinite(lat) || !Number.isFinite(lon)) return [];
    return [{ lat, lon }];
  });
  if (coordinates.length < 2) throw new Error("Road route geometry was empty.");
  return coordinates;
}

function parseRoute(value: unknown): RoadRouteRequest | null {
  if (!value || typeof value !== "object") return null;
  const candidate = value as Partial<RoadRouteRequest>;
  if (typeof candidate.origin !== "string" || typeof candidate.destination !== "string") return null;
  const origin = canonicalCity(candidate.origin);
  const destination = canonicalCity(candidate.destination);
  if (!origin || !destination || origin === destination) return null;
  return { origin, destination };
}

export async function POST(request: Request) {
  let body: { routes?: unknown };
  try {
    body = await request.json() as { routes?: unknown };
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  if (!Array.isArray(body.routes) || body.routes.length > 80) {
    return NextResponse.json({ error: "Send up to 80 published route corridors." }, { status: 400 });
  }

  const uniqueRoutes = new Map<string, RoadRouteRequest>();
  body.routes.forEach((value) => {
    const route = parseRoute(value);
    if (route) uniqueRoutes.set(`${route.origin}:${route.destination}`, route);
  });

  if (uniqueRoutes.size !== body.routes.length) {
    return NextResponse.json({ error: "Routes must be unique supported Moroccan city pairs." }, { status: 400 });
  }

  if (!process.env.OPENROUTESERVICE_API_KEY) {
    return NextResponse.json({ configured: false, routes: [], failedCount: uniqueRoutes.size });
  }

  const supabase = await createSupabaseClient();
  const { data: trucks, error } = await supabase
    .from("trucks")
    .select("home_city,destination_cities")
    .eq("is_available", true);
  if (error) {
    return NextResponse.json({ error: "Could not verify published carrier routes." }, { status: 503 });
  }
  const publishedRoutes = new Set<string>();
  const publishedTrucks = (trucks ?? []) as unknown as PublishedTruckRouteRow[];
  publishedTrucks.forEach((truck) => {
    const origin = canonicalCity(truck.home_city);
    if (!origin) return;
    const destinations = truck.destination_cities?.length
      ? truck.destination_cities
      : Object.keys(moroccanCities);
    destinations.forEach((destinationName) => {
      const destination = canonicalCity(destinationName);
      if (destination && destination !== origin) publishedRoutes.add(`${origin}:${destination}`);
    });
  });
  if ([...uniqueRoutes.keys()].some((routeId) => !publishedRoutes.has(routeId))) {
    return NextResponse.json({ error: "Only routes currently published by available carriers are allowed." }, { status: 403 });
  }

  const pendingRoutes = [...uniqueRoutes.values()];
  const results: (RoadRouteResult | null)[] = [];
  const batchSize = 2;
  for (let offset = 0; offset < pendingRoutes.length; offset += batchSize) {
    const batch = await Promise.all(pendingRoutes.slice(offset, offset + batchSize).map(async (route): Promise<RoadRouteResult | null> => {
      try {
        return { ...route, coordinates: await getCachedRoadRoute(route.origin, route.destination) };
      } catch (error) {
        const message = error instanceof Error ? error.message : "Unknown routing error.";
        if (message.includes("status 429")) {
          console.warn("OpenRouteService rate limit reached while loading a published carrier route.");
        } else {
          console.error("Could not load road geometry for a published carrier route.", error);
        }
        return null;
      }
    }));
    results.push(...batch);
    if (offset + batchSize < pendingRoutes.length) await new Promise((resolve) => setTimeout(resolve, 350));
  }

  const routes = results.filter((route): route is RoadRouteResult => route !== null);
  return NextResponse.json({ configured: true, routes, failedCount: results.length - routes.length });
}
