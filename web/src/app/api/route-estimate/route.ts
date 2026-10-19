import { NextResponse } from "next/server";
import { canonicalCity, moroccanCities } from "@/lib/pricing";

type TomTomRouteResponse = {
  routes?: {
    summary?: {
      lengthInMeters?: number;
      travelTimeInSeconds?: number;
      trafficDelayInSeconds?: number;
      departureTime?: string;
    };
  }[];
};

export const dynamic = "force-dynamic";
export const maxDuration = 15;

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const origin = canonicalCity(searchParams.get("origin") ?? "");
  const destination = canonicalCity(searchParams.get("destination") ?? "");
  if (!origin || !destination || origin === destination) {
    return NextResponse.json({ error: "Choose two different supported Moroccan cities." }, { status: 400 });
  }

  const apiKey = process.env.TOMTOM_API_KEY;
  if (!apiKey) {
    return NextResponse.json({ error: "TomTom routing is not configured." }, { status: 503 });
  }

  const start = moroccanCities[origin as keyof typeof moroccanCities];
  const end = moroccanCities[destination as keyof typeof moroccanCities];
  const locations = `${start.lat},${start.lon}:${end.lat},${end.lon}`;
  const url = new URL(`https://api.tomtom.com/routing/1/calculateRoute/${locations}/json`);
  url.searchParams.set("key", apiKey);
  url.searchParams.set("routeType", "fastest");
  url.searchParams.set("traffic", "true");
  url.searchParams.set("departAt", "now");
  url.searchParams.set("travelMode", "truck");
  url.searchParams.set("vehicleCommercial", "true");
  url.searchParams.set("vehicleEngineType", "combustion");
  url.searchParams.set("vehicleMaxSpeed", "90");
  // Use a representative five-axle semi-trailer profile for quote-stage routing.
  // Carrier-specific dimensions are not collected consistently yet.
  url.searchParams.set("vehicleWeight", "40000");
  url.searchParams.set("vehicleAxleWeight", "8000");
  url.searchParams.set("vehicleNumberOfAxles", "5");
  url.searchParams.set("vehicleLength", "16.5");
  url.searchParams.set("vehicleWidth", "2.55");
  url.searchParams.set("vehicleHeight", "4");

  let response: Response;
  try {
    response = await fetch(url, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(12_000),
      next: { revalidate: 300 },
    });
  } catch {
    return NextResponse.json({ error: "TomTom routing is temporarily unavailable." }, { status: 502 });
  }

  if (!response.ok) {
    console.error("TomTom route request failed.", { status: response.status, origin, destination });
    return NextResponse.json({ error: "TomTom routing is temporarily unavailable." }, { status: response.status === 429 ? 429 : 502 });
  }

  const data = await response.json() as TomTomRouteResponse;
  const summary = data.routes?.[0]?.summary;
  const distanceKm = Number(summary?.lengthInMeters) / 1000;
  const durationSeconds = Number(summary?.travelTimeInSeconds);
  if (!Number.isFinite(distanceKm) || distanceKm <= 0 || !Number.isFinite(durationSeconds) || durationSeconds <= 0) {
    return NextResponse.json({ error: "TomTom did not return a usable truck route." }, { status: 502 });
  }

  const trafficDelaySeconds = Number(summary?.trafficDelayInSeconds);
  const routeDepartureTime = summary?.departureTime;
  const calculatedAt = routeDepartureTime && Number.isFinite(Date.parse(routeDepartureTime))
    ? new Date(routeDepartureTime).toISOString()
    : new Date().toISOString();
  return NextResponse.json({
    origin,
    destination,
    distanceKm: Math.round(distanceKm * 10) / 10,
    durationHours: durationSeconds / 3600,
    trafficDelayMinutes: Number.isFinite(trafficDelaySeconds) ? Math.max(0, Math.round(trafficDelaySeconds / 60)) : null,
    calculatedAt,
    provider: "TomTom",
  }, { headers: { "Cache-Control": "private, no-store" } });
}
