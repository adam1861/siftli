"use client";

import { useEffect, useState } from "react";
import { canonicalCity } from "@/lib/pricing";

export type RouteEstimate = {
  origin: string;
  destination: string;
  distanceKm: number;
  durationHours: number;
  trafficDelayMinutes: number | null;
  calculatedAt: string;
  provider: "TomTom";
};

export function formatRouteDuration(durationHours: number, locale = "fr") {
  const totalMinutes = Number.isFinite(durationHours) ? Math.max(0, Math.round(durationHours * 60)) : 0;
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  const hourUnit = locale === "ar" ? "س" : "h";
  const minuteUnit = locale === "ar" ? "د" : "min";
  const formatNumber = (value: number) => value.toLocaleString(locale);

  if (hours === 0) return `${formatNumber(minutes)} ${minuteUnit}`;
  return minutes === 0
    ? `${formatNumber(hours)} ${hourUnit}`
    : `${formatNumber(hours)} ${hourUnit} ${formatNumber(minutes)} ${minuteUnit}`;
}

type RouteEstimateResponse = RouteEstimate | { error: string };
type CacheEntry = { expiresAt: number; request: Promise<RouteEstimate> };
const routeEstimateCache = new Map<string, CacheEntry>();

export async function fetchRouteEstimate(origin: string, destination: string): Promise<RouteEstimate> {
  const canonicalOrigin = canonicalCity(origin);
  const canonicalDestination = canonicalCity(destination);
  if (!canonicalOrigin || !canonicalDestination || canonicalOrigin === canonicalDestination) {
    throw new Error("Choose two different supported Moroccan cities to get a route estimate.");
  }

  const key = `${canonicalOrigin}:${canonicalDestination}`;
  const cached = routeEstimateCache.get(key);
  if (cached && cached.expiresAt > Date.now()) return cached.request;

  const request = fetch(`/api/route-estimate?origin=${encodeURIComponent(canonicalOrigin)}&destination=${encodeURIComponent(canonicalDestination)}`, { cache: "no-store" })
    .then(async (response) => {
      const result = await response.json() as RouteEstimateResponse;
      if (!response.ok || "error" in result) throw new Error("TomTom could not calculate this truck route. Try again in a moment.");
      return result;
    });

  routeEstimateCache.set(key, { expiresAt: Date.now() + 5 * 60_000, request });
  try {
    return await request;
  } catch (error) {
    routeEstimateCache.delete(key);
    throw error;
  }
}

export function useRouteEstimate(origin: string, destination: string, enabled = true) {
  const [route, setRoute] = useState<RouteEstimate | null>(null);
  const [loading, setLoading] = useState(enabled);
  const [error, setError] = useState(false);

  useEffect(() => {
    let active = true;
    if (!enabled || !origin || !destination || canonicalCity(origin) === canonicalCity(destination)) {
      setRoute(null);
      setLoading(false);
      setError(false);
      return () => { active = false; };
    }

    setRoute(null);
    setLoading(true);
    setError(false);
    void fetchRouteEstimate(origin, destination)
      .then((estimate) => { if (active) setRoute(estimate); })
      .catch(() => { if (active) setError(true); })
      .finally(() => { if (active) setLoading(false); });

    return () => { active = false; };
  }, [origin, destination, enabled]);

  return { route, loading, error };
}
