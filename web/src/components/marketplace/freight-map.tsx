"use client";

import { useEffect, useRef, useState } from "react";
import type { LayerGroup, Map as LeafletMap } from "leaflet";

export type FreightMapCoordinates = { lat: number; lon: number };

type FreightMapProps = {
  origin: FreightMapCoordinates;
  destination?: FreightMapCoordinates;
  routeActive: boolean;
  label: string;
};

export function FreightMap({ origin, destination, routeActive, label }: FreightMapProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<LeafletMap | null>(null);
  const layersRef = useRef<LayerGroup | null>(null);
  const leafletRef = useRef<typeof import("leaflet") | null>(null);
  const [mapReady, setMapReady] = useState(false);

  useEffect(() => {
    let cancelled = false;
    let resizeObserver: ResizeObserver | null = null;

    void import("leaflet").then((leafletModule) => {
      const L = (leafletModule as unknown as { default?: typeof import("leaflet") }).default
        ?? (leafletModule as unknown as typeof import("leaflet"));
      if (cancelled || !containerRef.current) return;

      const map = L.map(containerRef.current, {
        center: [origin.lat, origin.lon],
        zoom: 7,
        scrollWheelZoom: false,
        zoomControl: true,
        attributionControl: true,
      });
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 19,
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap contributors</a>',
      }).addTo(map);

      mapRef.current = map;
      layersRef.current = L.layerGroup().addTo(map);
      leafletRef.current = L;
      resizeObserver = new ResizeObserver(() => map.invalidateSize({ pan: false }));
      resizeObserver.observe(containerRef.current);
      setMapReady(true);
      window.setTimeout(() => map.invalidateSize(), 0);
    });

    return () => {
      cancelled = true;
      resizeObserver?.disconnect();
      mapRef.current?.remove();
      mapRef.current = null;
      layersRef.current = null;
      leafletRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const layers = layersRef.current;
    const L = leafletRef.current;
    if (!mapReady || !map || !layers || !L) return;

    layers.clearLayers();
    const start = L.latLng(origin.lat, origin.lon);
    const hasRoute = routeActive && destination;

    if (hasRoute) {
      const end = L.latLng(destination.lat, destination.lon);
      const route = [start, end];
      L.polyline(route, { color: "#ffffff", weight: 9, opacity: 0.88, lineCap: "round" }).addTo(layers);
      L.polyline(route, { color: "#07877c", weight: 4, opacity: 0.98, lineCap: "round" }).addTo(layers);
      map.fitBounds(L.latLngBounds(route).pad(0.38), { maxZoom: 8, animate: false });

      const startPoint = map.latLngToContainerPoint(start);
      const endPoint = map.latLngToContainerPoint(end);
      const angle = (Math.atan2(endPoint.y - startPoint.y, endPoint.x - startPoint.x) * 180) / Math.PI;
      const midpoint = L.latLng((start.lat + end.lat) / 2, (start.lng + end.lng) / 2);
      const arrowIcon = L.divIcon({
        className: "freight-route-arrow-shell",
        html: `<span class="freight-route-arrow" style="transform:rotate(${angle}deg)" aria-hidden="true">➤</span>`,
        iconSize: [34, 34],
        iconAnchor: [17, 17],
      });
      L.marker(midpoint, { icon: arrowIcon, interactive: false, keyboard: false }).addTo(layers);
      L.circleMarker(start, { radius: 7, color: "#ffffff", weight: 3, fillColor: "#0a897c", fillOpacity: 1 }).addTo(layers);
      L.circleMarker(end, { radius: 7, color: "#ffffff", weight: 3, fillColor: "#e39a37", fillOpacity: 1 }).addTo(layers);
    } else {
      L.circleMarker(start, { radius: 8, color: "#ffffff", weight: 3, fillColor: "#0a897c", fillOpacity: 1 }).addTo(layers);
      map.setView(start, 9, { animate: true });
    }
  }, [mapReady, origin.lat, origin.lon, destination?.lat, destination?.lon, routeActive]);

  return <div ref={containerRef} className="freight-map-canvas" role="region" aria-label={label} />;
}
