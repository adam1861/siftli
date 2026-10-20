import { cacheLife } from "next/cache";
import { NextResponse } from "next/server";
import { canonicalCity, moroccanCities } from "@/lib/pricing";
import { createClient as createSupabaseClient } from "@/lib/supabase/server";

type RoadRouteRequest = { origin: string; destination: string };
type RoadRouteResult = RoadRouteRequest & { coordinates: { lat: number; lon: number }[] };
type CachedRoadRouteResult =
  | { ok: true; coordinates: { lat: number; lon: number }[] }
  | { ok: false; status: number; retryAfterSeconds: number | null };
type PublishedTruckRouteRow = { home_city: string; destination_cities: string[] | null };
type OpenRouteServiceFeatureCollection = {
  features?: { geometry?: { type?: string; coordinates?: unknown } }[];
};
type FailedRoadRoute = { route: RoadRouteRequest; status: number | null; retryAfterSeconds: number | null };

class RoadRouteError extends Error {
  constructor(message: string, readonly status: number, readonly retryAfterSeconds: number | null) {
    super(message);
  }
}

export const maxDuration = 60;

async function getCachedRoadRoute(origin: string, destination: string) {
  "use cache";

  const apiKey = process.env.OPENROUTESERVICE_API_KEY;
  if (!apiKey) throw new Error("Road routing service is not configured.");

  const originCoordinates = moroccanCities[origin as keyof typeof moroccanCities];
  const destinationCoordinates = moroccanCities[destination as keyof typeof moroccanCities];
  const url = new URL("https://api.heigit.org/openrouteservice/v2/directions/driving-hgv");
  url.searchParams.set("start", `${originCoordinates.lon},${originCoordinates.lat}`);
  url.searchParams.set("end", `${destinationCoordinates.lon},${destinationCoordinates.lat}`);
  url.searchParams.set("geometry_simplify", "true");
  url.searchParams.set("instructions", "false");

  const response = await fetch(url, {
    headers: { Authorization: apiKey, Accept: "application/geo+json, application/json" },
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) {
    const retryAfterHeader = response.headers.get("retry-after");
    const retryAfterSeconds = retryAfterHeader && Number.isFinite(Number(retryAfterHeader))
      ? Math.max(1, Number(retryAfterHeader))
      : null;
    if (response.status === 429) {
      cacheLife("seconds");
      return { ok: false, status: response.status, retryAfterSeconds } satisfies CachedRoadRouteResult;
    }
    throw new RoadRouteError(`Road route request failed with status ${response.status}.`, response.status, retryAfterSeconds);
  }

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
  cacheLife("weeks");
  return { ok: true, coordinates } satisfies CachedRoadRouteResult;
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
  let body: { routes?: unknown; shipmentId?: unknown };
  try {
    body = await request.json() as { routes?: unknown; shipmentId?: unknown };
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  if (!Array.isArray(body.routes) || body.routes.length > 20) {
    return NextResponse.json({ error: "Send up to 20 published route corridors." }, { status: 400 });
  }

  const uniqueRoutes = new Map<string, RoadRouteRequest>();
  const submittedRoutes = new Map<string, RoadRouteRequest>();
  body.routes.forEach((value) => {
    const route = parseRoute(value);
    if (!route) return;
    const routeId = `${route.origin}:${route.destination}`;
    uniqueRoutes.set(routeId, route);
    const submitted = value as RoadRouteRequest;
    submittedRoutes.set(routeId, { origin: submitted.origin, destination: submitted.destination });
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
  const unpublishedRoutes = [...uniqueRoutes.entries()].filter(([routeId]) => !publishedRoutes.has(routeId));
  if (unpublishedRoutes.length) {
    const shipmentId = typeof body.shipmentId === "string" ? body.shipmentId : "";
    if (unpublishedRoutes.length !== 1 || !shipmentId) {
      return NextResponse.json({ error: "Only routes currently published by available carriers are allowed." }, { status: 403 });
    }
    const [{ origin, destination }] = unpublishedRoutes.map(([, route]) => route);
    const { data: auth } = await supabase.auth.getUser();
    if (!auth.user) {
      return NextResponse.json({ error: "Sign in to map this open shipment route." }, { status: 401 });
    }
    const { data: shipment, error: shipmentError } = await supabase
      .from("shipments")
      .select("id")
      .eq("id", shipmentId)
      .eq("origin", origin)
      .eq("destination", destination)
      .eq("status", "requested")
      .maybeSingle();
    if (shipmentError || !shipment) {
      return NextResponse.json({ error: "The route is not attached to an open shipment you can view." }, { status: 403 });
    }
  }

  const pendingRoutes = [...uniqueRoutes.values()];
  const results: (RoadRouteResult | null)[] = [];
  const batchSize = 2;
  let rateLimited = false;
  let retryAfterSeconds = 60;
  for (let offset = 0; offset < pendingRoutes.length; offset += batchSize) {
    const batch = await Promise.all(pendingRoutes.slice(offset, offset + batchSize).map(async (route): Promise<{ result: RoadRouteResult | null; failure: FailedRoadRoute | null }> => {
      try {
        const roadRoute = await getCachedRoadRoute(route.origin, route.destination);
        if (!roadRoute.ok) {
          return {
            result: null,
            failure: { route, status: roadRoute.status, retryAfterSeconds: roadRoute.retryAfterSeconds },
          };
        }
        return { result: { ...route, coordinates: roadRoute.coordinates }, failure: null };
      } catch (error) {
        const message = error instanceof Error ? error.message : "Unknown routing error.";
        if (error instanceof RoadRouteError && error.status === 429) {
          console.warn("OpenRouteService rate limit reached while loading published carrier routes.");
          return {
            result: null,
            failure: { route, status: error.status, retryAfterSeconds: error.retryAfterSeconds },
          };
        } else {
          console.error("Could not load road geometry for a published carrier route.", error);
        }
        return { result: null, failure: { route, status: error instanceof RoadRouteError ? error.status : null, retryAfterSeconds: null } };
      }
    }));
    results.push(...batch.map(({ result }) => result));
    const rateLimitFailure = batch.find(({ failure }) => failure?.status === 429)?.failure;
    if (rateLimitFailure) {
      rateLimited = true;
      retryAfterSeconds = rateLimitFailure.retryAfterSeconds ?? 60;
      break;
    }
    // Directions has a shared per-minute quota. Leave the same spacing after
    // the final pair so the next browser batch cannot immediately start early.
    await new Promise((resolve) => setTimeout(resolve, 3_100));
  }

  const routes = results.filter((route): route is RoadRouteResult => route !== null);
  const failedCount = uniqueRoutes.size - routes.length;
  return NextResponse.json({
    configured: true,
    routes: routes.map((route) => {
      const submitted = submittedRoutes.get(`${route.origin}:${route.destination}`);
      return {
        ...route,
        requestedOrigin: submitted?.origin ?? route.origin,
        requestedDestination: submitted?.destination ?? route.destination,
      };
    }),
    failedCount,
    rateLimited,
    retryAfterSeconds: rateLimited ? retryAfterSeconds : undefined,
  });
}
