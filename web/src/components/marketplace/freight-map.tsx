"use client";

import { useEffect, useRef, useState } from "react";
import type { LayerGroup, Map as LeafletMap, LatLng } from "leaflet";
import { moroccanCities } from "@/lib/pricing";

export type FreightMapCoordinates = { lat: number; lon: number };

export type FreightMapRoute = {
  id: string;
  origin: string;
  destination: string;
  truckCount: number;
  coordinates: FreightMapCoordinates[];
};

type FreightMapProps = {
  routes: FreightMapRoute[];
  label: string;
  routeLabel: (route: FreightMapRoute) => string;
  zoomInLabel: string;
  zoomOutLabel: string;
  routeAttributionLabel: string;
  focusRoute?: boolean;
};

const routeStart = { lat: 31.9, lon: -6.3 };

function pointAlongRoute(points: LatLng[], target: number) {
  let traversed = 0;
  for (let index = 1; index < points.length; index += 1) {
    const previous = points[index - 1];
    const current = points[index];
    const length = previous.distanceTo(current);
    if (traversed + length >= target) {
      const ratio = length ? (target - traversed) / length : 0;
      const point = lerpLatLng(previous, current, ratio);
      return { point, previous, current };
    }
    traversed += length;
  }
  return null;
}

function lerpLatLng(from: LatLng, to: LatLng, ratio: number) {
  return {
    lat: from.lat + (to.lat - from.lat) * ratio,
    lng: from.lng + (to.lng - from.lng) * ratio,
  };
}

export function FreightMap({ routes, label, routeLabel, zoomInLabel, zoomOutLabel, routeAttributionLabel, focusRoute = false }: FreightMapProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<LeafletMap | null>(null);
  const layersRef = useRef<LayerGroup | null>(null);
  const routeLayersRef = useRef<Map<string, LayerGroup>>(new Map());
  const leafletRef = useRef<typeof import("leaflet") | null>(null);
  const rendererRef = useRef<import("leaflet").Renderer | null>(null);
  const [mapReady, setMapReady] = useState(false);

  useEffect(() => {
    let cancelled = false;
    let resizeObserver: ResizeObserver | null = null;

    void import("leaflet").then((leafletModule) => {
      const L = (leafletModule as unknown as { default?: typeof import("leaflet") }).default
        ?? (leafletModule as unknown as typeof import("leaflet"));
      if (cancelled || !containerRef.current) return;

      const map = L.map(containerRef.current, {
        center: [routeStart.lat, routeStart.lon],
        zoom: 5,
        minZoom: 4,
        maxZoom: 14,
        scrollWheelZoom: false,
        zoomControl: false,
        attributionControl: false,
        preferCanvas: true,
      });
      L.control.zoom().addTo(map);
      L.control.attribution({ prefix: false }).addTo(map);
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 19,
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap contributors</a>',
      }).addTo(map);

      mapRef.current = map;
      layersRef.current = L.layerGroup().addTo(map);
      routeLayersRef.current = new Map();
      leafletRef.current = L;
      rendererRef.current = L.canvas({ padding: 0.3 });
      const supportedCities = Object.values(moroccanCities).map(({ lat, lon }) => L.latLng(lat, lon));
      map.fitBounds(L.latLngBounds(supportedCities).pad(0.05), { maxZoom: 6, animate: false });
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
      routeLayersRef.current.clear();
      leafletRef.current = null;
      rendererRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!mapReady) return;
    const container = containerRef.current;
    const map = mapRef.current;
    for (const [selector, title] of [[".leaflet-control-zoom-in", zoomInLabel], [".leaflet-control-zoom-out", zoomOutLabel]]) {
      const control = container?.querySelector(selector);
      control?.setAttribute("title", title);
      control?.setAttribute("aria-label", title);
    }
    const attribution = `${routeAttributionLabel} <a href="https://openrouteservice.org" target="_blank" rel="noreferrer">openrouteservice.org by HeiGIT</a>`;
    map?.attributionControl.addAttribution(attribution);
    return () => { map?.attributionControl.removeAttribution(attribution); };
  }, [mapReady, routeAttributionLabel, zoomInLabel, zoomOutLabel]);

  useEffect(() => {
    const map = mapRef.current;
    const layers = layersRef.current;
    const routeLayers = routeLayersRef.current;
    const L = leafletRef.current;
    const routeRenderer = rendererRef.current;
    if (!mapReady || !map || !layers || !routeLayers || !L || !routeRenderer) return;

    const drawRoutes = () => {
      const currentRouteIds = new Set(routes.map((route) => route.id));
      routeLayers.forEach((routeLayer, routeId) => {
        if (currentRouteIds.has(routeId)) return;
        layers.removeLayer(routeLayer);
        routeLayers.delete(routeId);
      });
      routes.forEach((route) => {
        if (route.coordinates.length < 2 || routeLayers.has(route.id)) return;
        const routeLayer = L.layerGroup().addTo(layers);
        const points = route.coordinates.map(({ lat, lon }) => L.latLng(lat, lon));
        const color = "#2563eb";
        const line = L.polyline(points, {
          color,
          weight: 1.25,
          opacity: 0.68,
          lineCap: "round",
          lineJoin: "round",
          interactive: true,
          renderer: routeRenderer,
        }).addTo(routeLayer);
        line.bindTooltip(routeLabel(route), { sticky: true, direction: "top", opacity: 0.96 });
        const start = points[0];
        const end = points[points.length - 1];
        L.circleMarker(start, { radius: 3.5, color: "#ffffff", weight: 1.5, fillColor: color, fillOpacity: 1, renderer: routeRenderer }).addTo(routeLayer);
        L.circleMarker(end, { radius: 3.5, color: "#ffffff", weight: 1.5, fillColor: color, fillOpacity: 1, renderer: routeRenderer }).addTo(routeLayer);

        const routeLength = points.slice(1).reduce((total, point, index) => total + points[index].distanceTo(point), 0);
        const sample = pointAlongRoute(points, routeLength / 2);
        if (sample) {
          const fromPoint = L.CRS.EPSG3857.project(sample.previous);
          const toPoint = L.CRS.EPSG3857.project(sample.current);
          const angle = (Math.atan2(fromPoint.y - toPoint.y, toPoint.x - fromPoint.x) * 180) / Math.PI;
          const arrowIcon = L.divIcon({
            className: "freight-route-direction-shell",
            html: `<span class="freight-route-direction" style="transform:rotate(${angle}deg);--route-arrow-color:${color}" aria-hidden="true"><svg viewBox="0 0 12 12" focusable="false"><path d="M1 1.5 10.5 6 1 10.5 3.1 6 1 1.5Z"/></svg></span>`,
            iconSize: [12, 12],
            iconAnchor: [6, 6],
          });
          L.marker(sample.point, { icon: arrowIcon, interactive: false, keyboard: false }).addTo(routeLayer);
        }
        routeLayers.set(route.id, routeLayer);
      });
    };

    drawRoutes();
    if (focusRoute) {
      const coordinates = routes.flatMap((route) => route.coordinates);
      if (coordinates.length >= 2) {
        const bounds = L.latLngBounds(coordinates.map(({ lat, lon }) => L.latLng(lat, lon)));
        map.fitBounds(bounds.pad(0.12), { maxZoom: 8, animate: false });
      }
    }
  }, [mapReady, routes, routeLabel, focusRoute]);

  return <div ref={containerRef} className="freight-map-canvas" role="region" aria-label={label} />;
}
