"use client";

import { useMemo } from "react";
import { demoRoute } from "@/lib/demo-routes";
import { canonicalCity } from "@/lib/pricing";

export type RouteEstimate = {
  origin: string;
  destination: string;
  distanceKm: number;
  durationHours: number;
  trafficDelayMinutes: number | null;
  calculatedAt: string;
  provider: "Demo";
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

export async function fetchRouteEstimate(origin: string, destination: string): Promise<RouteEstimate> {
  return demoRoute(origin, destination);
}

export function useRouteEstimate(origin: string, destination: string, enabled = true) {
  return useMemo(() => {
    if (!enabled || !origin || !destination || canonicalCity(origin) === canonicalCity(destination)) {
      return { route: null, loading: false, error: false };
    }
    try { return { route: demoRoute(origin, destination), loading: false, error: false }; }
    catch { return { route: null, loading: false, error: true }; }
  }, [origin, destination, enabled]);
}
