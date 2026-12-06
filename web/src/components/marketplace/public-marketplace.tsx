"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import {
  ArrowDownUp,
  ArrowRight,
  CalendarDays,
  Check,
  Clock3,
  CircleHelp,
  Fuel,
  MapPin,
  Navigation,
  Package,
  Search,
  ShieldCheck,
  Truck,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { FreightMap, type FreightMapRoute } from "@/components/marketplace/freight-map";
import type { AccountRole } from "@/lib/account-roles";
import { currentLocale, LanguageToggle, t, useLanguage } from "@/lib/language";
import { localizedHref } from "@/lib/workspace-routes";
import { availableDemoTrucks, readDemo, insertDemo, subscribeDemo } from "@/lib/demo-store";
import { fetchAdmTollQuote } from "@/lib/adm-tolls";
import {
  calculateTransportPrice,
  cityNames,
  defaultPricingParameters,
  moroccanCities,
  normalizePlace,
  type AdmTollQuote,
  type PriceEstimate,
  type PricingParameters,
} from "@/lib/pricing";
import { fetchRouteEstimate, formatRouteDuration } from "@/lib/route-estimates";

type Coordinates = { lat: number; lon: number };
type CargoType = "Steel & metal" | "Construction materials" | "General cargo" | "Wood & furniture" | "Food & produce" | "Refrigerated goods";
type TruckType = "Container truck" | "Curtainsider" | "Tanker truck" | "Refrigerated";
type TruckMatch = {
  id: string;
  carrierId: string;
  carrier: string;
  initials: string;
  homeCity: string;
  vehicle: string;
  vehicleType: TruckType;
  capacityTonnes: number;
  cargoTypes: string[];
  destinationCities: string[];
  availableFrom: string;
  price: number;
  estimate: PriceEstimate;
  admClass: number;
  distanceKm: number;
  routeCalculatedAt: string;
  trafficDelayMinutes: number | null;
  durationHours: number;
  badge: string;
};
type SearchRequest = {
  origin: string;
  destination: string;
  pickupCoordinates: Coordinates | null;
  pickupDate: string;
  pickupTime: string;
  cargoType: CargoType;
  weight: number;
  vehicleType: string;
};
type PublicTruckRow = {
  id: string;
  carrier_id: string;
  label: string;
  vehicle_type: TruckType;
  adm_class: number | null;
  capacity_tonnes: number;
  home_city: string;
  destination_cities: string[];
  cargo_types: string[];
  available_from: string;
  profiles?: { company_name?: string } | { company_name?: string }[] | null;
};
type MapRouteStatus = "loading" | "ready" | "partial" | "empty" | "not-configured" | "error";
type RoadRouteManifest = { routes: Record<string, (Coordinates | [number, number])[]> };

function readManifestRouteCoordinates(points: (Coordinates | [number, number])[]) {
  return points.flatMap((point): Coordinates[] => {
    const lat = Array.isArray(point) ? point[0] : (point as Coordinates).lat;
    const lon = Array.isArray(point) ? point[1] : (point as Coordinates).lon;
    return Number.isFinite(lat) && Number.isFinite(lon) ? [{ lat, lon }] : [];
  });
}

const cargoOptions: CargoType[] = ["Steel & metal", "Construction materials", "General cargo", "Wood & furniture", "Food & produce", "Refrigerated goods"];
const truckOptions: TruckType[] = ["Container truck", "Curtainsider", "Tanker truck", "Refrigerated"];
const cityCoordinates = Object.fromEntries(cityNames.map((name) => [name, moroccanCities[name as keyof typeof moroccanCities]])) as Record<string, Coordinates>;
const resolveCityLabel = (value: string) => cityNames.find((city) => t(city).toLocaleLowerCase() === value.trim().toLocaleLowerCase()) ?? value;

function localDateString(date: Date) {
  const localDate = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return localDate.toISOString().slice(0, 10);
}

function formatPickupDate(value: string) {
  if (!value) return t("Date to confirm");
  return new Date(`${value}T12:00:00`).toLocaleDateString(currentLocale(), { day: "numeric", month: "short", year: "numeric" });
}

function formatPickupTime(value: string) {
  const match = /^(\d{2}):(\d{2})/.exec(value);
  if (!match) return value;
  return new Intl.DateTimeFormat(currentLocale(), { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "UTC" })
    .format(new Date(Date.UTC(2020, 0, 1, Number(match[1]), Number(match[2]))));
}

function nextPickupSchedule() {
  const date = new Date();
  date.setSeconds(0, 0);
  date.setMinutes(Math.ceil(date.getMinutes() / 15) * 15);
  return {
    date: localDateString(date),
    time: `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`,
  };
}

function closestCity(coords: Coordinates) {
  return Object.entries(cityCoordinates).reduce((closest, [name, point]) => {
    const distance = Math.hypot(coords.lat - point.lat, (coords.lon - point.lon) * Math.cos((coords.lat * Math.PI) / 180));
    return distance < closest.distance ? { name, distance } : closest;
  }, { name: "Casablanca", distance: Number.POSITIVE_INFINITY }).name;
}

function initials(value: string) {
  return value.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join("").toUpperCase() || "TR";
}

export function PublicMarketplace({ onOpenWorkspace, embedded = false, onBookingCreated }: {
  onOpenWorkspace: (role: AccountRole) => void;
  embedded?: boolean;
  onBookingCreated?: () => void;
}) {
  const { language } = useLanguage();
  const [origin, setOrigin] = useState("Casablanca");
  const [destination, setDestination] = useState("Marrakech");
  const [pickupDate, setPickupDate] = useState("");
  const [pickupTime, setPickupTime] = useState("08:00");
  const [minimumDate, setMinimumDate] = useState("");
  const [cargoType, setCargoType] = useState<CargoType>("Steel & metal");
  const [weight, setWeight] = useState("18.5");
  const [vehicleType, setVehicleType] = useState("Any compatible truck");
  const [gpsCoordinates, setGpsCoordinates] = useState<Coordinates | null>(null);
  const [gpsMessage, setGpsMessage] = useState("");
  const [locationPending, setLocationPending] = useState(false);
  const [searchRequest, setSearchRequest] = useState<SearchRequest | null>(null);
  const [searchError, setSearchError] = useState("");
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchResults, setSearchResults] = useState<TruckMatch[]>([]);
  const bookingDialogRef = useRef<HTMLElement>(null);
  const [bookingOpen, setBookingOpen] = useState(false);
  const [bookingError, setBookingError] = useState("");
  const [demoRevision, setDemoRevision] = useState(0);
  const [bookingBusy, setBookingBusy] = useState(false);
  const [pendingBooking, setPendingBooking] = useState<TruckMatch | null>(null);
  const [requestedTrucks, setRequestedTrucks] = useState<string[]>([]);
  const [toast, setToast] = useState("");
  const [pricingParameters, setPricingParameters] = useState<PricingParameters>(defaultPricingParameters);
  const [publishedRoutes, setPublishedRoutes] = useState<FreightMapRoute[]>([]);
  const [mapRouteStatus, setMapRouteStatus] = useState<MapRouteStatus>("loading");
  const routeLabel = useCallback((route: FreightMapRoute) => t("{origin} to {destination} · {count} trucks", {
    origin: t(route.origin, undefined, language),
    destination: t(route.destination, undefined, language),
    count: route.truckCount,
  }, language), [language]);
  useEffect(() => {
    let active = true;
    const trucks = readDemo().trucks.filter((truck) => truck.is_available);
    void fetch("/data/morocco-road-routes.json").then((response) => response.json()).then((manifest: RoadRouteManifest) => {
      if (!active) return;
      const lanes = new Map<string, FreightMapRoute>();
      for (const truck of trucks) {
        for (const destination of truck.destination_cities.length ? truck.destination_cities : cityNames) {
          if (destination === truck.home_city) continue;
          const id = `${truck.home_city}:${destination}`;
          const coordinates = readManifestRouteCoordinates(manifest.routes?.[id] ?? []);
          if (coordinates.length < 2) continue;
          const lane = lanes.get(id);
          if (lane) lane.truckCount += 1;
          else lanes.set(id, { id, origin: truck.home_city, destination, truckCount: 1, coordinates });
        }
      }
      setPublishedRoutes([...lanes.values()]);
      setMapRouteStatus(lanes.size ? "ready" : "empty");
    }).catch(() => { if (active) setMapRouteStatus("empty"); });
    return () => { active = false; };
  }, [demoRevision]);

  useEffect(() => {
    if (!bookingOpen) return;
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    bookingDialogRef.current?.querySelector<HTMLButtonElement>("button")?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") { setBookingOpen(false); setPendingBooking(null); return; }
      if (event.key !== "Tab") return;
      const controls = bookingDialogRef.current?.querySelectorAll<HTMLButtonElement>("button:not([disabled])");
      if (!controls?.length) return;
      const first = controls[0];
      const last = controls[controls.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => { window.removeEventListener("keydown", onKeyDown); previousFocus?.focus(); };
  }, [bookingOpen]);

  useEffect(() => {
    const today = localDateString(new Date());
    const schedule = nextPickupSchedule();
    setMinimumDate(today);
    setPickupDate(schedule.date);
    setPickupTime(schedule.time);
  }, []);

  useEffect(() => {
    const load = () => {
      const state = readDemo();
      setPricingParameters(state.pricing);
      setRequestedTrucks(state.shipments.filter((shipment) => shipment.status === "requested" && shipment.target_truck_id).map((shipment) => shipment.target_truck_id!));
      setDemoRevision((revision) => revision + 1);
    };
    load();
    return subscribeDemo(load);
  }, []);

  useEffect(() => {
    if (searchRequest) document.getElementById("truck-results")?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [searchRequest]);

  async function searchTrucks(request: SearchRequest) {
    setSearchLoading(true);
    setSearchError("");
    setSearchResults([]);
    let routeEstimate: Awaited<ReturnType<typeof fetchRouteEstimate>>;
    try {
      routeEstimate = await fetchRouteEstimate(request.origin, request.destination);
    } catch {
      setSearchError("Choose two different supported Moroccan cities to get a route estimate.");
      setSearchLoading(false);
      return;
    }
    const distanceKm = routeEstimate.distanceKm;
    const durationHours = Math.round(routeEstimate.durationHours * 100) / 100;
    const rows = availableDemoTrucks(request.pickupDate, request.pickupTime, durationHours)
      .filter((truck) => truck.capacity_tonnes >= request.weight) as unknown as PublicTruckRow[];
    const admClasses = [...new Set(rows.map((row) => row.adm_class ?? 3))];
    const tollQuotes = new Map<number, AdmTollQuote | null>();
    await Promise.all(admClasses.map(async (vehicleClass) => {
      tollQuotes.set(vehicleClass, await fetchAdmTollQuote(request.origin, request.destination, vehicleClass, distanceKm));
    }));
    const matches = rows.flatMap((row) => {
      const admClass = row.adm_class ?? 3;
      const profile = Array.isArray(row.profiles) ? row.profiles[0] : row.profiles;
      const cityMatch = normalizePlace(row.home_city) === normalizePlace(request.origin);
      const destinationMatch = !row.destination_cities.length || row.destination_cities.some((city) => normalizePlace(city) === normalizePlace(request.destination));
      const vehicleMatch = request.vehicleType === "Any compatible truck" || row.vehicle_type === request.vehicleType;
      const cargoMatch = !row.cargo_types.length || row.cargo_types.some((cargo) => normalizePlace(cargo) === normalizePlace(request.cargoType) || normalizePlace(cargo) === normalizePlace("General cargo"));
      if (!cityMatch || !destinationMatch || !vehicleMatch || !cargoMatch) return [];
      const estimate = calculateTransportPrice(distanceKm, row.vehicle_type, pricingParameters, request.weight, tollQuotes.get(admClass) ?? null, durationHours);
      return [{
        id: row.id,
        carrierId: row.carrier_id,
        carrier: profile?.company_name || "Transport company",
        initials: initials(profile?.company_name || "Transport company"),
        homeCity: row.home_city,
        vehicle: row.label,
        vehicleType: row.vehicle_type,
        capacityTonnes: Number(row.capacity_tonnes),
        cargoTypes: row.cargo_types,
        destinationCities: row.destination_cities,
        availableFrom: row.available_from,
        price: estimate.recommendedPriceMad,
        estimate,
        admClass,
        distanceKm,
        routeCalculatedAt: routeEstimate.calculatedAt,
        trafficDelayMinutes: routeEstimate.trafficDelayMinutes,
        durationHours,
        badge: row.destination_cities.length ? "Route preference match" : "Capacity match",
      } satisfies TruckMatch];
    });
    setSearchResults(matches.sort((a, b) => a.price - b.price));
    setSearchLoading(false);
  }

  function useMyLocation() {
    if (!window.isSecureContext) {
      setGpsMessage("Location needs a secure HTTPS page. Open Siftli using the HTTPS address.");
      return;
    }
    if (!navigator.geolocation) {
      setGpsMessage("This browser does not support location access. Enter your pickup city instead.");
      return;
    }
    setLocationPending(true);
    setGpsMessage("");
    let retriedWithNetworkLocation = false;
    const onPosition = ({ coords }: GeolocationPosition) => {
      const currentCoordinates = { lat: coords.latitude, lon: coords.longitude };
      const nearbyCity = closestCity(currentCoordinates);
      setGpsCoordinates(currentCoordinates);
      setOrigin(nearbyCity);
      setGpsMessage(`Pickup set near ${nearbyCity}. Carrier matching uses the nearest supported city.`);
      setLocationPending(false);
    };
    const onLocationError = (error: GeolocationPositionError) => {
      if (error.code === 1) {
        setGpsMessage("Allow location access to Siftli in your browser and phone settings, then try again.");
        setLocationPending(false);
        return;
      }
      if (!retriedWithNetworkLocation && (error.code === 2 || error.code === 3)) {
        retriedWithNetworkLocation = true;
        navigator.geolocation.getCurrentPosition(onPosition, onLocationError, {
          enableHighAccuracy: false,
          timeout: 25_000,
          maximumAge: 300_000,
        });
        return;
      }
      setGpsMessage(error.code === 3
        ? "Your phone took too long to find your location. Keep Location Services on and retry, or enter a city."
        : "Your location could not be found. Turn on Location Services and retry, or enter a city.");
      setLocationPending(false);
    };
    navigator.geolocation.getCurrentPosition(onPosition, onLocationError, {
      enableHighAccuracy: true,
      timeout: 15_000,
      maximumAge: 120_000,
    });
  }

  async function submitSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSearchError("");
    if (normalizePlace(origin) === normalizePlace(destination)) {
      setSearchError("Choose two different cities for pickup and delivery.");
      return;
    }
    const numericWeight = Number(weight);
    if (!Number.isFinite(numericWeight) || numericWeight <= 0 || numericWeight > 100) {
      setSearchError("Enter a cargo weight between 0.1 and 100 tonnes.");
      return;
    }
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(pickupTime)) {
      setSearchError("Choose a valid pickup time.");
      return;
    }
    if (new Date(`${pickupDate}T${pickupTime}:00`).getTime() <= Date.now()) {
      setSearchError("Choose a pickup time in the future.");
      return;
    }
    const request = { origin: origin.trim(), destination: destination.trim(), pickupCoordinates: gpsCoordinates, pickupDate, pickupTime, cargoType, weight: numericWeight, vehicleType };
    setSearchRequest(request);
    await searchTrucks(request);
  }

  function beginBooking(truck: TruckMatch) {
    if (requestedTrucks.includes(truck.id)) return;
    setPendingBooking(truck);
    setBookingError("");
    setBookingOpen(true);
  }

  async function confirmBooking(truck: TruckMatch) {
    if (!searchRequest || bookingBusy) return;
    setBookingError("");
    setBookingBusy(true);
    try {
      const distanceKm = truck.distanceKm;
      const { error } = insertDemo("shipments", {
        origin: searchRequest.origin,
        destination: searchRequest.destination,
        cargo_type: searchRequest.cargoType,
        pickup_date: searchRequest.pickupDate,
        pickup_time: searchRequest.pickupTime,
        estimated_duration_hours: truck.durationHours,
        weight_tonnes: searchRequest.weight,
        vehicle_type: truck.vehicleType,
        selected_truck_id: truck.id,
        selected_carrier_name: truck.carrier,
        selected_truck_label: truck.vehicle,
        indicative_price_mad: truck.price,
        carrier_cost_mad: truck.estimate.carrierCostMad,
        siftli_commission_included_in_price: true,
        siftli_commission_percent: pricingParameters.platform_fee_percent,
        siftli_commission_mad: truck.estimate.carrierCommissionMad,
        target_carrier_id: truck.carrierId,
        target_truck_id: truck.id,
        distance_km: distanceKm,
      });
      if (error) {
        setBookingError("We couldn't save this demo request. Please try again.");
        return;
      }
      setRequestedTrucks((current) => current.includes(truck.id) ? current : [...current, truck.id]);
      setBookingOpen(false);
      setPendingBooking(null);
      onBookingCreated?.();
      setToast("Your request was sent at the calculated fixed price. The carrier can accept or decline it.");
      window.setTimeout(() => setToast(""), 5500);
    } catch {
      setBookingError("We couldn't save this demo request. Please try again.");
    } finally {
      setBookingBusy(false);
    }
  }

  function closeBooking() {
    setBookingOpen(false);
    setPendingBooking(null);
    setBookingError("");
  }

  const MarketplaceRoot = embedded ? "div" : "main";
  return (
    <MarketplaceRoot className={`public-marketplace${embedded ? " embedded-marketplace-search" : ""}`} data-language={language}>
      <header className="public-header">
        <a className="public-brand" href="#top" aria-label={t("Siftli marketplace home")}>
          <img src="/brand/siftli-mark.svg" alt="" />
          <span><strong>{t("siftli")}</strong><small>{t("FREIGHT, IN MOTION")}</small></span>
        </a>
        <nav className="public-nav" aria-label={t("Main navigation")}>
          <a href="#find-truck">{t("Find a truck")}</a>
          <Link href={localizedHref(language, "/transporteurs")}>{t("For carriers")}</Link>
          <Link href={localizedHref(language, "/comment-ca-marche")}>{t("How it works")}</Link>
        </nav>
        <div className="public-header-actions">
          <LanguageToggle />
          <Button variant="secondary" onClick={() => onOpenWorkspace("shipper")}>{t("Shipper workspace")}</Button>
        </div>
      </header>

      <section className="public-hero" id="top"><div className="public-hero-inner"><div className="public-hero-copy"><span className="public-kicker"><span />{t("FREIGHT MARKETPLACE · MOROCCO")}</span><h1>{t("Find the right truck")} {t("for your next load.")}</h1><div className="public-trust-row"><span><ShieldCheck size={16} />{t("Verified carrier profiles")}</span><i /> <span><Navigation size={15} />{t("Routes across Morocco")}</span></div></div></div></section>

      <div className="public-content">
        <section className="marketplace-grid" id="find-truck" aria-label={t("Search for freight trucks")}>
          <form className="public-search-card" onSubmit={submitSearch}>
            <div className="public-search-heading"><div><span className="public-section-kicker">{t("SHIPPER SEARCH")}</span><h2>{t("Where does your load need to go?")}</h2><p>{t("Start with the route, then add your cargo details.")}</p></div><span className="search-step"><span>1</span> {t("Search")}</span></div>
            <div className="public-route-fields">
              <label className="market-field"><span>{t("Pickup city")}</span><span className="market-input-wrap"><MapPin size={17} /><input list="morocco-cities" value={t(origin)} onChange={(event) => { setOrigin(resolveCityLabel(event.target.value)); setGpsCoordinates(null); setGpsMessage(""); }} placeholder={t("Casablanca")} required aria-label={t("Pickup city")} /></span></label>
              <button type="button" className="route-swap-button" aria-label={t("Swap pickup and delivery cities")} title={t("Swap route")} onClick={() => { setOrigin(destination); setDestination(origin); setGpsCoordinates(null); setGpsMessage(""); }}><ArrowDownUp size={16} /></button>
              <label className="market-field"><span>{t("Delivery city")}</span><span className="market-input-wrap"><MapPin size={17} /><input list="morocco-cities" value={t(destination)} onChange={(event) => setDestination(resolveCityLabel(event.target.value))} placeholder={t("Marrakech")} required aria-label={t("Delivery city")} /></span></label>
            </div>
            <div className="gps-row"><button type="button" className="gps-button" onClick={useMyLocation} disabled={locationPending}><Navigation size={14} />{locationPending ? t("Searching for your location…") : t("Use my location")}</button>{gpsMessage && <span className={`gps-message ${gpsMessage.startsWith("Pickup set") ? "gps-message-success" : ""}`} role="status">{t(gpsMessage)}</span>}</div>
            <datalist id="morocco-cities">{cityNames.map((city) => <option key={city} value={t(city)} />)}</datalist>
            <div className="public-form-divider"><span>{t("Shipment details")}</span></div>
            <div className="public-shipment-fields">
              <label className="market-field"><span>{t("Type of merchandise")}</span><span className="market-select-wrap"><Package size={16} /><select value={cargoType} onChange={(event) => setCargoType(event.target.value as CargoType)}>{cargoOptions.map((option) => <option key={option} value={option}>{t(option)}</option>)}</select></span></label>
              <label className="market-field"><span>{t("Pickup date")}</span><span className="market-input-wrap"><CalendarDays size={16} /><input type="date" value={pickupDate} min={minimumDate} onChange={(event) => setPickupDate(event.target.value)} required aria-label={t("Pickup date")} /></span></label>
              <label className="market-field"><span>{t("Pickup time")}</span><span className="market-input-wrap"><Clock3 size={16} /><input type="time" value={pickupTime} onChange={(event) => setPickupTime(event.target.value)} required aria-label={t("Pickup time")} /></span></label>
              <label className="market-field"><span>{t("Cargo weight")} <small>{t("(tonnes)")}</small></span><span className="market-input-wrap"><Package size={16} /><input type="number" value={weight} min="0.1" max="100" step="0.1" onChange={(event) => setWeight(event.target.value)} required aria-label={t("Cargo weight in tonnes")} /></span></label>
              <label className="market-field"><span>{t("Truck type")}</span><span className="market-select-wrap"><Truck size={16} /><select value={vehicleType} onChange={(event) => setVehicleType(event.target.value)}><option value="Any compatible truck">{t("Any compatible truck")}</option>{truckOptions.map((option) => <option key={option} value={option}>{t(option)}</option>)}</select></span></label>
            </div>
            {searchError && <p className="public-form-error" role="alert">{t(searchError)}</p>}
            <div className="public-search-footer"><span><CircleHelp size={15} />{t("No account needed · Sample requests stay in your browser.")}</span><Button className="public-search-button" type="submit" disabled={searchLoading}><Search size={17} />{searchLoading ? t("Searching…") : t("Search trucks")}</Button></div>
          </form>

          <aside className="public-map-card" aria-label={t("Carrier route map")}>
            <div className="public-map-heading"><div><span className="public-section-kicker">{t("SIFTLI NETWORK")}</span><h2>{t("Available truck routes")}</h2></div><span className={`map-live-chip ${mapRouteStatus === "loading" ? "map-route-chip" : ""}`}><i />{mapRouteStatus === "loading" ? t("Loading routes…") : t("{count} road corridors", { count: publishedRoutes.filter((route) => route.coordinates.length > 1).length })}</span></div>
            <div className="map-frame-wrap"><FreightMap key={language} routes={publishedRoutes} routeLabel={routeLabel} label={t("Carrier route map")} zoomInLabel={t("Zoom in", undefined, language)} zoomOutLabel={t("Zoom out", undefined, language)} routeAttributionLabel={t("Route calculation by", undefined, language)} /></div>
            <div className="map-caption"><span><Navigation size={14} />{t("Arrows show route direction")}</span><span>{t("{visible} of {total} corridors shown", { visible: publishedRoutes.filter((route) => route.coordinates.length > 1).length, total: publishedRoutes.length })}</span></div>
            <p className={`map-help-text ${mapRouteStatus === "not-configured" || mapRouteStatus === "error" ? "map-help-text-warning" : ""}`} role="status">{t({
              loading: "Loading road routes published by carriers…",
              ready: "All published carrier routes are shown across supported Moroccan cities. The map follows road corridors, not live truck locations.",
              partial: "Some road routes could not be loaded. The available routes are still shown.",
              empty: "No carrier routes have been published yet.",
              "not-configured": "Sample road routes are unavailable.",
              error: "Carrier routes could not be loaded. Refresh the page to try again.",
            }[mapRouteStatus])}</p>
          </aside>
        </section>

        {searchRequest && <section className="public-results" id="truck-results" aria-live="polite">
          <div className="public-results-heading"><div><span className="public-section-kicker">{t("AVAILABLE CARRIERS")}</span><h2>{searchLoading ? t("Searching for compatible trucks…") : `${searchResults.length} ${t(searchResults.length === 1 ? "compatible truck" : "compatible trucks")}`}</h2><p>{t(searchRequest.origin)} <ArrowRight size={14} /> {t(searchRequest.destination)} <span>·</span> {t(searchRequest.cargoType)} <span>·</span> {searchRequest.weight.toLocaleString(currentLocale())} {t("tonnes")} <span>·</span> {formatPickupDate(searchRequest.pickupDate)} · {formatPickupTime(searchRequest.pickupTime)}</p></div><span className="results-note"><ShieldCheck size={15} />{t("Sample fleet · capacity, cargo and availability checked")}</span></div>
          {searchResults.length > 0 ? <div className="truck-results-list">{searchResults.map((truck) => {
            const requested = requestedTrucks.includes(truck.id);
            return <article className="truck-result-card" key={truck.id}>
              <div className="truck-carrier-avatar">{truck.initials}</div>
              <div className="truck-result-main"><div className="truck-result-top"><strong>{truck.carrier}</strong><span className="truck-match-badge">{t(truck.badge)}</span></div><div className="truck-result-meta"><span><Truck size={14} />{truck.vehicle} · {t(truck.vehicleType)} · {t("up to")} {truck.capacityTonnes.toLocaleString(currentLocale())} {t("t")}</span><span><Clock3 size={14} />{t("Available from")} {formatPickupDate(truck.availableFrom)}</span><span><MapPin size={14} />{t(truck.homeCity)}{truck.destinationCities.length ? ` · ${t("route to")} ${truck.destinationCities.map((city) => t(city)).join(", ")}` : ` · ${t("Morocco routes")}`}</span><span className="adm-toll-inline">{truck.admClass ? t("ADM class {class}", { class: truck.admClass }) : t("ADM class missing")} · {truck.estimate.tollKnown ? `${t("ADM toll")}: ${truck.estimate.tollMad.toLocaleString(currentLocale())} ${t("MAD")}` : t("ADM toll to confirm; estimate excludes tolls.")}{truck.estimate.tollSourceUrl && <> · <a href={truck.estimate.tollSourceUrl} target="_blank" rel="noreferrer">{t("ADM source")}</a></>}</span>{truck.estimate.tollLegs.length > 0 && <span className="adm-toll-legs">{truck.estimate.tollLegs.map((leg, index) => <span key={`${leg.entry_gate}-${leg.exit_gate}-${index}`}>{leg.entry_gate} → {leg.exit_gate}: {leg.amount_mad === null ? t("Class needed") : `${Number(leg.amount_mad).toLocaleString(currentLocale())} ${t("MAD")}`}</span>)}</span>}{truck.estimate.tollLegs.some((leg) => leg.mapping_method === "estimated_gate_network") && <span className="adm-toll-inline">{t("Estimated ADM gate route; confirm it with the carrier before booking.")}</span>}</div><div className="truck-route-line"><span>{t(searchRequest.origin)}</span><i /><ArrowRight size={14} /><span>{t(searchRequest.destination)}</span></div></div>
              <div className="truck-price-block"><span>{t(truck.estimate.tollKnown ? "Calculated fixed price" : "Fixed price (ADM toll excluded)")}</span><strong>{truck.price.toLocaleString(currentLocale())} <small>{t("MAD")}</small></strong><small>{truck.distanceKm} {t("km")} · {t("Estimated duration: {duration}", { duration: formatRouteDuration(truck.estimate.durationHours, currentLocale()) })}</small><small>{t("Sample route estimate · calculated {time}", { time: new Date(truck.routeCalculatedAt).toLocaleString(currentLocale(), { dateStyle: "short", timeStyle: "short" }) })}</small><Button className="truck-book-button" disabled={requested} variant={requested ? "secondary" : "primary"} onClick={() => beginBooking(truck)}>{requested ? <><Check size={14} />{t("Request sent")}</> : t("Request this truck")}</Button></div>
            </article>;
          })}</div> : !searchLoading ? <div className="no-truck-results"><span className="no-results-icon"><Search size={19} /></span><div><strong>{t("No verified truck fits this search yet")}</strong><p>{t("Try another pickup city, date, truck type or cargo weight. Carriers can add availability from their workspace.")}</p></div><button type="button" onClick={() => { setSearchRequest(null); document.getElementById("find-truck")?.scrollIntoView({ behavior: "smooth" }); }}>{t("Edit search")}</button></div> : null}
          <p className="public-demo-note"><CircleHelp size={14} />{t("The price is fixed. The carrier can accept or decline; if you book, pay the full total in cash to the carrier.")}</p>
          {pricingParameters.diesel_price_source && <div className="public-fuel-note"><Fuel size={13} /><strong>{t("Diesel reference price")}: {Number(pricingParameters.diesel_price_mad).toLocaleString(currentLocale(), { minimumFractionDigits: 2, maximumFractionDigits: 2 })} MAD/L</strong><span>{t("National reference, not a price for a specific station.")}</span>{pricingParameters.diesel_price_data_as_of && <span>{t("Data as of")} {new Date(pricingParameters.diesel_price_data_as_of).toLocaleDateString(currentLocale())}</span>}<span>{t(pricingParameters.diesel_price_sync_status === "error" ? "Latest daily check failed; showing the last available data." : "Siftli checks the source daily; the publication date shows when its price was last updated.")}</span>{pricingParameters.diesel_price_last_checked_at && <span>{t("Last check")} {new Date(pricingParameters.diesel_price_last_checked_at).toLocaleString(currentLocale())}</span>}<a href={pricingParameters.diesel_price_source_url ?? "https://openvan.camp/"} target="_blank" rel="noreferrer">{t("Fuel data: OpenVan.camp (CC BY 4.0)")}</a></div>}
        </section>}

        <section className="how-it-works" id="how-it-works"><div><span className="public-section-kicker">{t("SIMPLE FROM THE START")}</span><h2>{t("From cargo details to a truck that fits.")}</h2></div><div className="how-steps"><article><span>01</span><strong>{t("Tell us what you’re moving")}</strong><p>{t("Set your route, date and cargo requirements.")}</p></article><article><span>02</span><strong>{t("Compare suitable trucks")}</strong><p>{t("Review verified carrier capacity and the calculated fixed price.")}</p></article><article><span>03</span><strong>{t("Review carrier responses")}</strong><p>{t("Carriers can accept or decline the fixed price. Review the accepted carriers’ documents, then choose one to book.")}</p></article></div></section>
        <section className="public-value-section"><div className="public-section-heading"><span className="public-section-kicker">{t("A CLEARER WAY TO SHIP")}</span><h2>{t("Make each transport decision with the right details.")}</h2><p>{t("Compare the route, cargo needs and truck capacity in one place.")}</p></div><div className="public-value-grid"><article><span className="public-value-icon"><MapPin size={18} /></span><h3>{t("A route that is easy to review")}</h3><p>{t("Check the pickup and delivery cities before you compare the available trucks.")}</p></article><article><span className="public-value-icon"><Package size={18} /></span><h3>{t("Cargo details that matter")}</h3><p>{t("Add the merchandise, loading date and weight to find a more suitable vehicle.")}</p></article><article><span className="public-value-icon"><Truck size={18} /></span><h3>{t("A better use of truck capacity")}</h3><p>{t("Carriers can set availability, respond to real requests and manage confirmed trips.")}</p></article></div></section>
        <section className="public-routes-section"><div className="public-section-heading"><span className="public-section-kicker">{t("MOROCCO, ROUTE BY ROUTE")}</span><h2>{t("Start with a familiar freight corridor.")}</h2><p>{t("Route prices are calculated from the current cost assumptions and a distance estimate.")}</p></div><div className="public-route-cards"><article><span>{t("SUPPORTED CORRIDOR")}</span><strong>{t("Casablanca")} <ArrowRight size={15} /> {t("Marrakech")}</strong><small>{t("West to the south")}</small></article><article><span>{t("SUPPORTED CORRIDOR")}</span><strong>{t("Tangier")} <ArrowRight size={15} /> {t("Casablanca")}</strong><small>{t("North to the economic hub")}</small></article><article><span>{t("SUPPORTED CORRIDOR")}</span><strong>{t("Rabat")} <ArrowRight size={15} /> {t("Fez")}</strong><small>{t("Across the northern corridor")}</small></article></div></section>
        <section className="public-faq-section"><div className="public-section-heading"><span className="public-section-kicker">{t("GOOD TO KNOW")}</span><h2>{t("A few answers before you search.")}</h2></div><div className="public-faq-list"><details><summary>{t("Can I search without an account?")}</summary><p>{t("Yes. Explore the demo and send sample requests without an account. Use the role tabs to try every workspace.")}</p></details><details><summary>{t("Are the displayed prices final?")}</summary><p>{t("The recommended price is calculated from Siftli's cost model and stays fixed. Carriers can accept or decline it; you review their documents and choose one before booking. Prices cannot be negotiated.")}</p></details><details><summary>{t("Can I use my current location for pickup?")}</summary><p>{t("Yes. Choose Use my location on the search form, or enter a Moroccan pickup city manually.")}</p></details></div></section>
        <section className="public-cta-section"><div><span className="public-section-kicker">{t("READY WHEN YOU ARE")}</span><h2>{t("Describe your shipment and see what fits.")}</h2><p>{t("Search verified trucks and send a real booking request when you are ready.")}</p></div><a className="button button-primary" href="#find-truck">{t("Search trucks")}<ArrowRight size={15} /></a></section>
      </div>

      <footer className="public-footer"><a className="public-brand public-brand-footer" href="#top"><img src="/brand/siftli-mark.svg" alt="" /><span><strong>{t("siftli")}</strong><small>{t("FREIGHT, IN MOTION")}</small></span></a><span>{t("Freight that moves both ways.")}</span><div className="public-footer-links"><Link href={localizedHref(language, "/a-propos")}>{t("About Siftli")}</Link><Link href={localizedHref(language, "/contact")}>{t("Contact")}</Link><Link href={localizedHref(language, "/comment-ca-marche")}>{t("How it works")}</Link></div><Link href={localizedHref(language, "/transporteurs")}>{t("Join as a carrier")}</Link></footer>

      {bookingOpen && <div className="auth-overlay" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) closeBooking(); }}>
        <section ref={bookingDialogRef} className="auth-dialog" role="dialog" aria-modal="true" aria-labelledby="auth-title">
          <button type="button" className="auth-close" aria-label={t("Close request")} onClick={closeBooking}><X size={18} /></button>
            <span className="auth-icon"><Truck size={19} /></span><span className="public-section-kicker">{t("SHIPMENT REQUEST")}</span><h2 id="auth-title">{t("Request {carrier}", { carrier: pendingBooking?.carrier ?? "carrier" })}</h2><p className="auth-description">{pendingBooking && searchRequest ? `${t(searchRequest.origin)} → ${t(searchRequest.destination)} · ${searchRequest.weight} ${t("tonnes")} · ${pendingBooking.price.toLocaleString(currentLocale())} ${t("MAD")}` : ""}</p>
            <div className="auth-booking-summary"><span><Package size={15} />{t(searchRequest?.cargoType ?? "General cargo")}</span><span><CalendarDays size={15} />{formatPickupDate(searchRequest?.pickupDate ?? "")} · {searchRequest ? formatPickupTime(searchRequest.pickupTime) : ""}</span><span><MapPin size={15} />{t("Estimated route")} · {pendingBooking?.distanceKm ?? 0} km</span></div>
            <div className="auth-account-note"><CircleHelp size={14} /><span>{t("This sends a request at the calculated fixed price. The carrier can accept or decline. You review the documents and choose a carrier before booking; prices cannot be negotiated.")}</span></div>
            {bookingError && <p className="auth-message auth-message-error" role="alert">{t(bookingError)}</p>}
            <div className="dialog-actions"><Button variant="secondary" onClick={closeBooking}>{t("Back")}</Button><Button onClick={() => pendingBooking && confirmBooking(pendingBooking)} disabled={!pendingBooking || bookingBusy}>{bookingBusy ? t("Please wait…") : t("Send shipment request")}<ArrowRight size={15} /></Button></div>
        </section>
      </div>}
      {toast && <div className="public-toast" role="status"><span><Check size={15} /></span>{t(toast)}</div>}
    </MarketplaceRoot>
  );
}
