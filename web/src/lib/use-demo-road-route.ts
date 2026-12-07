"use client";

import { useEffect, useState } from "react";
import type { FreightMapRoute } from "@/components/marketplace/freight-map";
import { demoRoadRoutes } from "./demo-routes";

type RouteResult = {
  key: string;
  route: FreightMapRoute | null;
  status: "ready" | "unavailable" | "error";
};

export function useDemoRoadRoute(origin: string, destination: string, reference: string) {
  const key = origin && destination ? `${reference}:${origin}:${destination}` : "";
  const [result, setResult] = useState<RouteResult | null>(null);

  useEffect(() => {
    if (!key) return;
    let active = true;
    void demoRoadRoutes(origin, destination).then(({ routes }) => {
      if (!active) return;
      const match = routes.find((route) => route.coordinates.length >= 2);
      setResult({ key, status: match ? "ready" : "unavailable", route: match ? { ...match, id: reference, truckCount: 1 } : null });
    }).catch(() => {
      if (active) setResult({ key, route: null, status: "error" });
    });
    return () => { active = false; };
  }, [key, origin, destination, reference]);

  return {
    route: result?.key === key ? result.route : null,
    status: !key ? "empty" : result?.key === key ? result.status : "loading",
  };
}
