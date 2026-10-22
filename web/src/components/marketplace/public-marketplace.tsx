"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import {
  ArrowDownUp,
  ArrowRight,
  Building2,
  CalendarDays,
  Check,
  Clock3,
  CircleHelp,
  Fuel,
  LockKeyhole,
  LogOut,
  MapPin,
  Navigation,
  Package,
  Search,
  ShieldCheck,
  Truck,
  UserRound,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { FreightMap, type FreightMapRoute } from "@/components/marketplace/freight-map";
import type { AccountRole } from "@/lib/account-roles";
import { currentLocale, LanguageToggle, t, useLanguage } from "@/lib/language";
import { localizedHref } from "@/lib/workspace-routes";
import { createClient as createSupabaseClient, isSupabaseConfigured } from "@/lib/supabase/client";
import { fetchAdmTollQuote } from "@/lib/adm-tolls";
import {
  calculateTransportPrice,
  canonicalCity,
  cityNames,
  defaultPricingParameters,
  moroccanCities,
  normalizePlace,
  sanitizePricingParameters,
  type AdmTollQuote,
  type PriceEstimate,
  type PricingParameters,
} from "@/lib/pricing";
import { fetchRouteEstimate, formatRouteDuration } from "@/lib/route-estimates";

type Coordinates = { lat: number; lon: number };
type CargoType = "Steel & metal" | "Construction materials" | "General cargo" | "Wood & furniture" | "Food & produce" | "Refrigerated goods";
type TruckType = "Flatbed" | "Curtainsider" | "Box truck" | "Refrigerated";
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
type PublicRouteTruckRow = { id: string; carrier_id: string; home_city: string; destination_cities: string[] | null };
type MapRouteStatus = "loading" | "ready" | "partial" | "empty" | "not-configured" | "error";
type RoadRouteManifest = { routes: Record<string, (Coordinates | [number, number])[]> };

const roadRouteCachePrefix = "siftli-road-route-v1:";

function readRoadRouteCache(origin: string, destination: string) {
  try {
    const cached = window.localStorage.getItem(`${roadRouteCachePrefix}${origin}:${destination}`);
    if (!cached) return [];
    const coordinates = JSON.parse(cached) as Coordinates[];
    return Array.isArray(coordinates) && coordinates.length >= 2
      ? coordinates.filter((point) => Number.isFinite(point?.lat) && Number.isFinite(point?.lon))
      : [];
  } catch {
    return [];
  }
}

function writeRoadRouteCache(origin: string, destination: string, coordinates: Coordinates[]) {
  try {
    window.localStorage.setItem(`${roadRouteCachePrefix}${origin}:${destination}`, JSON.stringify(coordinates));
  } catch {
    // The live road geometry is still drawn for this visit when browser storage is unavailable.
  }
}

function readManifestRouteCoordinates(points: (Coordinates | [number, number])[]) {
  return points.flatMap((point): Coordinates[] => {
    const lat = Array.isArray(point) ? point[0] : (point as Coordinates).lat;
    const lon = Array.isArray(point) ? point[1] : (point as Coordinates).lon;
    return Number.isFinite(lat) && Number.isFinite(lon) ? [{ lat, lon }] : [];
  });
}

const cargoOptions: CargoType[] = ["Steel & metal", "Construction materials", "General cargo", "Wood & furniture", "Food & produce", "Refrigerated goods"];
const truckOptions: TruckType[] = ["Flatbed", "Curtainsider", "Box truck", "Refrigerated"];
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
  const [signedInRole, setSignedInRole] = useState<AccountRole | null>(null);
  const [signedInEmail, setSignedInEmail] = useState("");
  const [authOpen, setAuthOpen] = useState(false);
  const [authMode, setAuthMode] = useState<"signin" | "signup">("signin");
  const [accountRole, setAccountRole] = useState<"shipper" | "carrier">("shipper");
  const [authStep, setAuthStep] = useState<"credentials" | "booking">("credentials");
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState("");
  const [authNotice, setAuthNotice] = useState("");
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
    if (!isSupabaseConfigured()) {
      setMapRouteStatus("error");
      return;
    }

    let active = true;
    async function loadPublishedRoutes() {
      const { data, error } = await createSupabaseClient()
        .from("trucks")
        .select("id,carrier_id,home_city,destination_cities")
        .eq("is_available", true)
        .order("home_city");
      if (!active) return;
      if (error) {
        setMapRouteStatus("error");
        return;
      }

      let manifestRoutes: RoadRouteManifest["routes"] = {};
      try {
        const manifestResponse = await fetch("/data/morocco-road-routes.json");
        if (manifestResponse.ok) {
          const manifest = await manifestResponse.json() as RoadRouteManifest;
          manifestRoutes = manifest.routes ?? {};
        }
      } catch {
        // Dynamically calculate any routes not present in the bundled route manifest.
      }
      if (!active) return;

      const lanes = new Map<string, { origin: string; destination: string; truckIds: Set<string> }>();
      ((data ?? []) as unknown as PublicRouteTruckRow[]).forEach((row) => {
        const originCity = canonicalCity(row.home_city);
        if (!originCity) return;
        const destinations = row.destination_cities?.length
          ? row.destination_cities
          : cityNames.filter((city) => city !== originCity);
        destinations.forEach((destinationName) => {
          const destinationCity = canonicalCity(destinationName);
          if (!destinationCity || originCity === destinationCity) return;
          const id = `${originCity}:${destinationCity}`;
          const lane = lanes.get(id) ?? { origin: originCity, destination: destinationCity, truckIds: new Set<string>() };
          lane.truckIds.add(row.id);
          lanes.set(id, lane);
        });
      });

      const routes = [...lanes].map(([id, lane]) => {
        const cachedCoordinates = readRoadRouteCache(lane.origin, lane.destination);
        const manifestCoordinates = readManifestRouteCoordinates(manifestRoutes[id] ?? []);
        return {
          id,
          origin: lane.origin,
          destination: lane.destination,
          truckCount: lane.truckIds.size,
          coordinates: cachedCoordinates.length >= 2 ? cachedCoordinates : manifestCoordinates,
        };
      });
      setPublishedRoutes(routes);
      if (!routes.length) {
        setMapRouteStatus("empty");
        return;
      }

      const uncachedRoutes = routes.filter((route) => route.coordinates.length < 2);
      if (!uncachedRoutes.length) {
        setMapRouteStatus("ready");
        return;
      }

      try {
        const batchSize = 2;
        const attempts = new Map<string, number>();
        let pendingRoutes = uncachedRoutes;
        let visibleRouteCount = routes.filter((route) => route.coordinates.length >= 2).length;

        while (pendingRoutes.length && active) {
          let quotaRetryAfterSeconds: number | null = null;
          const failedThisRound: FreightMapRoute[] = [];

          for (let offset = 0; offset < pendingRoutes.length; offset += batchSize) {
            const batch = pendingRoutes.slice(offset, offset + batchSize);
            const response = await fetch("/api/road-routes", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ routes: batch.map(({ origin, destination }) => ({ origin, destination })) }),
            });
            const result = await response.json() as {
              configured?: boolean;
              rateLimited?: boolean;
              retryAfterSeconds?: number;
              routes?: { origin: string; destination: string; coordinates: Coordinates[] }[];
            };
            if (!active) return;
            if (!response.ok) {
              if (response.status === 429) {
                quotaRetryAfterSeconds = Math.max(1, Number(response.headers.get("Retry-After")) || 60);
                failedThisRound.push(...batch, ...pendingRoutes.slice(offset + batchSize));
                break;
              }
              setMapRouteStatus(visibleRouteCount ? "partial" : "error");
              return;
            }
            if (result.configured === false) {
              setMapRouteStatus("not-configured");
              return;
            }

            const loadedIds = new Set<string>();
            (result.routes ?? []).forEach((route) => {
              const id = `${route.origin}:${route.destination}`;
              if (route.coordinates.length < 2) return;
              loadedIds.add(id);
              writeRoadRouteCache(route.origin, route.destination, route.coordinates);
            });
            if (loadedIds.size) {
              visibleRouteCount += loadedIds.size;
              setPublishedRoutes((currentRoutes) => currentRoutes.map((route) => {
                const loaded = result.routes?.find((candidate) => `${candidate.origin}:${candidate.destination}` === route.id);
                return loaded?.coordinates.length && loaded.coordinates.length >= 2
                  ? { ...route, coordinates: loaded.coordinates }
                  : route;
              }));
            }

            const notLoaded = batch.filter((route) => !loadedIds.has(route.id));
            if (result.rateLimited) {
              quotaRetryAfterSeconds = Math.max(1, result.retryAfterSeconds ?? 60);
              failedThisRound.push(...notLoaded, ...pendingRoutes.slice(offset + batchSize));
              break;
            }
            failedThisRound.push(...notLoaded);
          }

          if (!active) return;
          const uniqueFailures = [...new Map(failedThisRound.map((route) => [route.id, route])).values()];
          if (!uniqueFailures.length) {
            pendingRoutes = [];
            break;
          }

          uniqueFailures.forEach((route) => attempts.set(route.id, (attempts.get(route.id) ?? 0) + 1));
          pendingRoutes = uniqueFailures.filter((route) => (attempts.get(route.id) ?? 0) < 3);
          if (!pendingRoutes.length) break;

          if (quotaRetryAfterSeconds !== null) {
            await new Promise((resolve) => window.setTimeout(resolve, quotaRetryAfterSeconds * 1_000));
          } else {
            const retryDelay = Math.min(8_000, 1_000 * 2 ** Math.max(...pendingRoutes.map((route) => (attempts.get(route.id) ?? 1) - 1)));
            await new Promise((resolve) => window.setTimeout(resolve, retryDelay));
          }
          if (active) setMapRouteStatus("loading");
        }

        setMapRouteStatus(pendingRoutes.length || visibleRouteCount < routes.length ? "partial" : "ready");
      } catch {
        if (active) setMapRouteStatus("partial");
      }
    }

    void loadPublishedRoutes();
    return () => { active = false; };
  }, []);

  useEffect(() => {
    const today = localDateString(new Date());
    const schedule = nextPickupSchedule();
    setMinimumDate(today);
    setPickupDate(schedule.date);
    setPickupTime(schedule.time);
  }, []);

  useEffect(() => {
    if (!isSupabaseConfigured()) return;
    let active = true;
    const supabase = createSupabaseClient();
    void Promise.all([
      supabase.from("pricing_parameters").select("*").eq("id", 1).maybeSingle(),
      supabase.auth.getUser(),
    ]).then(async ([pricingResult, authResult]) => {
      if (!active) return;
      if (pricingResult.data) setPricingParameters(sanitizePricingParameters(pricingResult.data as PricingParameters));
      const user = authResult.data.user;
      if (!user) return;
      const { data: profile } = await supabase.from("profiles").select("role").eq("id", user.id).maybeSingle();
      if (!active || !profile?.role || !["shipper", "carrier", "admin"].includes(profile.role)) return;
      setSignedInRole(profile.role as AccountRole);
      setSignedInEmail(user.email ?? "");
      if (profile.role === "shipper") {
        const { data: requests } = await supabase.from("shipments").select("target_truck_id").eq("shipper_id", user.id).not("target_truck_id", "is", null);
        if (active && requests) setRequestedTrucks(requests.map((row) => row.target_truck_id).filter(Boolean));
      }
    });
    return () => { active = false; };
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
      setSearchError("TomTom could not calculate this truck route. Try again in a moment.");
      setSearchLoading(false);
      return;
    }
    const distanceKm = routeEstimate.distanceKm;
    const durationHours = Math.round(routeEstimate.durationHours * 100) / 100;
    if (!isSupabaseConfigured()) {
      setSearchError("The live carrier directory is not configured. Please try again later.");
      setSearchLoading(false);
      return;
    }
    const supabase = createSupabaseClient();
    const { data: availableTruckIds, error: availabilityError } = await supabase.rpc("get_truck_ids_available_at", {
      p_pickup_date: request.pickupDate,
      p_pickup_time: request.pickupTime,
      p_estimated_duration_hours: durationHours,
    });
    if (availabilityError) {
      setSearchError("We couldn't check truck availability. Please try the search again.");
      setSearchLoading(false);
      return;
    }
    if (!availableTruckIds?.length) {
      setSearchLoading(false);
      return;
    }
    const { data, error } = await supabase
      .from("trucks")
      .select("id,carrier_id,label,vehicle_type,adm_class,capacity_tonnes,home_city,destination_cities,cargo_types,available_from,profiles!trucks_carrier_id_fkey(company_name)")
      .eq("is_available", true)
      .in("id", availableTruckIds)
      .lte("available_from", request.pickupDate)
      .gte("capacity_tonnes", request.weight)
      .order("capacity_tonnes", { ascending: true });
    if (error) {
      setSearchError("We couldn't load available carriers. Please try the search again.");
      setSearchLoading(false);
      return;
    }
    const rows = (data ?? []) as unknown as PublicTruckRow[];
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
    if (signedInRole && signedInRole !== "shipper") {
      setToast("This action requires a shipper account. Open your own workspace or sign out first.");
      window.setTimeout(() => setToast(""), 4500);
      return;
    }
    setPendingBooking(truck);
    setAuthError("");
    setAuthNotice("");
    setAuthMode("signin");
    setAuthStep(signedInRole === "shipper" ? "booking" : "credentials");
    setAuthOpen(true);
  }

  async function finishSignIn(userId: string, email: string) {
    const supabase = createSupabaseClient();
    const { data: profile, error } = await supabase.from("profiles").select("role").eq("id", userId).maybeSingle();
    if (error || !profile?.role || !["shipper", "carrier", "admin"].includes(profile.role)) {
      setAuthError("We couldn't load your account role. Please contact Siftli support.");
      return;
    }
    const role = profile.role as AccountRole;
    if (pendingBooking && role !== "shipper") {
      setAuthError("Only a shipper account can request this truck. Sign in with a shipper account to continue.");
      return;
    }
    setSignedInRole(role);
    setSignedInEmail(email);
    if (pendingBooking) setAuthStep("booking");
    else {
      setAuthOpen(false);
      onOpenWorkspace(role);
    }
  }

  async function submitAuth(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setAuthError("");
    setAuthNotice("");
    if (!isSupabaseConfigured()) {
      setAuthError("Siftli authentication is not configured yet. Add the Supabase project URL and publishable key.");
      return;
    }
    const formData = new FormData(event.currentTarget);
    const email = String(formData.get("email") ?? "").trim().toLowerCase();
    const password = String(formData.get("password") ?? "");
    setAuthBusy(true);
    try {
      const supabase = createSupabaseClient();
      if (authMode === "signup") {
        const fullName = String(formData.get("fullName") ?? "").trim();
        const companyName = String(formData.get("company") ?? "").trim();
        const chosenRole = pendingBooking ? "shipper" : String(formData.get("accountRole") ?? "shipper");
        if (chosenRole !== "shipper" && chosenRole !== "carrier") {
          setAuthError("Choose a shipper or carrier account type.");
          return;
        }
        const { data, error } = await supabase.auth.signUp({
          email,
          password,
          options: {
            data: { full_name: fullName, company_name: companyName, account_role: chosenRole },
            emailRedirectTo: `${window.location.origin}/auth/callback`,
          },
        });
        if (error) {
          setAuthError("We couldn't create your account. Check your details or sign in if this email is already registered.");
          return;
        }
        if (!data.session || !data.user) {
          setAuthMode("signin");
          setAuthNotice(chosenRole === "carrier"
            ? "Check your email to confirm your carrier account. Siftli will review your documents before your truck listings are published."
            : "Check your email to confirm your account, then sign in here.");
          return;
        }
        await finishSignIn(data.user.id, data.user.email ?? email);
        return;
      }
      const { data, error } = await supabase.auth.signInWithPassword({ email, password });
      if (error || !data.user) {
        setAuthError("We couldn't sign you in. Check your email and password, and confirm your email address.");
        return;
      }
      await finishSignIn(data.user.id, data.user.email ?? email);
    } catch {
      setAuthError("Authentication couldn't be completed. Please try again.");
    } finally {
      setAuthBusy(false);
    }
  }

  async function confirmBooking(truck: TruckMatch) {
    if (!searchRequest || bookingBusy) return;
    setAuthError("");
    setBookingBusy(true);
    try {
      const supabase = createSupabaseClient();
      const { data: authData, error: authError } = await supabase.auth.getUser();
      if (authError || !authData.user || signedInRole !== "shipper") {
        setSignedInRole(null);
        setSignedInEmail("");
        setAuthStep("credentials");
        setAuthError("Please sign in to your shipper account before sending this request.");
        return;
      }
      const distanceKm = truck.distanceKm;
      const { error } = await supabase.from("shipments").insert({
        origin: searchRequest.origin,
        destination: searchRequest.destination,
        pickup_latitude: searchRequest.pickupCoordinates?.lat ?? null,
        pickup_longitude: searchRequest.pickupCoordinates?.lon ?? null,
        cargo_type: searchRequest.cargoType,
        pickup_date: searchRequest.pickupDate,
        pickup_time: searchRequest.pickupTime,
        estimated_duration_hours: truck.durationHours,
        weight_tonnes: searchRequest.weight,
        vehicle_type: searchRequest.vehicleType,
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
        setAuthError("We couldn't save this request to your account. Please try again.");
        return;
      }
      setRequestedTrucks((current) => current.includes(truck.id) ? current : [...current, truck.id]);
      setAuthOpen(false);
      setPendingBooking(null);
      setAuthStep("credentials");
      onBookingCreated?.();
      setToast("Your request was sent at the calculated fixed price. The carrier can accept or decline it.");
      window.setTimeout(() => setToast(""), 5500);
    } catch {
      setAuthError("We couldn't save this request to your account. Please try again.");
    } finally {
      setBookingBusy(false);
    }
  }

  async function signOut() {
    if (!isSupabaseConfigured()) return;
    setAuthBusy(true);
    const { error } = await createSupabaseClient().auth.signOut();
    setAuthBusy(false);
    if (error) {
      setToast("We couldn't sign you out. Please try again.");
      window.setTimeout(() => setToast(""), 3500);
      return;
    }
    setSignedInRole(null);
    setSignedInEmail("");
    setToast("You are signed out.");
    window.setTimeout(() => setToast(""), 3500);
  }

  function closeAuth() {
    setAuthOpen(false);
    setPendingBooking(null);
    setAuthStep("credentials");
    setAuthError("");
    setAuthNotice("");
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
          {signedInRole ? <>
            <span className="signed-in-label" title={signedInEmail}><Check size={14} />{t(signedInRole === "shipper" ? "Shipper signed in" : signedInRole === "carrier" ? "Carrier signed in" : "Admin signed in")}</span>
            <Button variant="secondary" onClick={() => onOpenWorkspace(signedInRole)}>{t("My workspace")}</Button>
            <Button variant="quiet" onClick={signOut} disabled={authBusy}><LogOut size={14} />{t("Sign out")}</Button>
          </> : <Button variant="quiet" onClick={() => { setPendingBooking(null); setAuthMode("signin"); setAuthStep("credentials"); setAuthError(""); setAuthNotice(""); setAuthOpen(true); }}><UserRound size={15} />{t("Sign in")}</Button>}
          {!signedInRole && <Button className="public-demo-button" variant="secondary" onClick={() => { setAuthMode("signin"); setAuthOpen(true); }}>{t("Create account")}</Button>}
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
            <div className="public-search-footer"><span><CircleHelp size={15} />{t("Free to search · Requests require a shipper account")}</span><Button className="public-search-button" type="submit" disabled={searchLoading}><Search size={17} />{searchLoading ? t("Searching…") : t("Search trucks")}</Button></div>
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
              "not-configured": "Add an OpenRouteService API key to display road-following routes.",
              error: "Carrier routes could not be loaded. Refresh the page to try again.",
            }[mapRouteStatus])}</p>
          </aside>
        </section>

        {searchRequest && <section className="public-results" id="truck-results" aria-live="polite">
          <div className="public-results-heading"><div><span className="public-section-kicker">{t("AVAILABLE CARRIERS")}</span><h2>{searchLoading ? t("Searching for compatible trucks…") : `${searchResults.length} ${t(searchResults.length === 1 ? "compatible truck" : "compatible trucks")}`}</h2><p>{t(searchRequest.origin)} <ArrowRight size={14} /> {t(searchRequest.destination)} <span>·</span> {t(searchRequest.cargoType)} <span>·</span> {searchRequest.weight.toLocaleString(currentLocale())} {t("tonnes")} <span>·</span> {formatPickupDate(searchRequest.pickupDate)} · {formatPickupTime(searchRequest.pickupTime)}</p></div><span className="results-note"><ShieldCheck size={15} />{t("Verified live fleet · capacity, cargo and availability checked")}</span></div>
          {searchResults.length > 0 ? <div className="truck-results-list">{searchResults.map((truck) => {
            const requested = requestedTrucks.includes(truck.id);
            return <article className="truck-result-card" key={truck.id}>
              <div className="truck-carrier-avatar">{truck.initials}</div>
              <div className="truck-result-main"><div className="truck-result-top"><strong>{truck.carrier}</strong><span className="truck-match-badge">{t(truck.badge)}</span></div><div className="truck-result-meta"><span><Truck size={14} />{truck.vehicle} · {t(truck.vehicleType)} · {t("up to")} {truck.capacityTonnes.toLocaleString(currentLocale())} {t("t")}</span><span><Clock3 size={14} />{t("Available from")} {formatPickupDate(truck.availableFrom)}</span><span><MapPin size={14} />{t(truck.homeCity)}{truck.destinationCities.length ? ` · ${t("route to")} ${truck.destinationCities.map((city) => t(city)).join(", ")}` : ` · ${t("Morocco routes")}`}</span><span className="adm-toll-inline">{truck.admClass ? t("ADM class {class}", { class: truck.admClass }) : t("ADM class missing")} · {truck.estimate.tollKnown ? `${t("ADM toll")}: ${truck.estimate.tollMad.toLocaleString(currentLocale())} ${t("MAD")}` : t("ADM toll to confirm; estimate excludes tolls.")}{truck.estimate.tollSourceUrl && <> · <a href={truck.estimate.tollSourceUrl} target="_blank" rel="noreferrer">{t("ADM source")}</a></>}</span>{truck.estimate.tollLegs.length > 0 && <span className="adm-toll-legs">{truck.estimate.tollLegs.map((leg, index) => <span key={`${leg.entry_gate}-${leg.exit_gate}-${index}`}>{leg.entry_gate} → {leg.exit_gate}: {leg.amount_mad === null ? t("Class needed") : `${Number(leg.amount_mad).toLocaleString(currentLocale())} ${t("MAD")}`}</span>)}</span>}{truck.estimate.tollLegs.some((leg) => leg.mapping_method === "estimated_gate_network") && <span className="adm-toll-inline">{t("Estimated ADM gate route; confirm it with the carrier before booking.")}</span>}</div><div className="truck-route-line"><span>{t(searchRequest.origin)}</span><i /><ArrowRight size={14} /><span>{t(searchRequest.destination)}</span></div></div>
              <div className="truck-price-block"><span>{t(truck.estimate.tollKnown ? "Calculated fixed price" : "Fixed price (ADM toll excluded)")}</span><strong>{truck.price.toLocaleString(currentLocale())} <small>{t("MAD")}</small></strong><small>{truck.distanceKm} {t("km")} · {t("Estimated duration: {duration}", { duration: formatRouteDuration(truck.estimate.durationHours, currentLocale()) })}</small><small>{t("TomTom truck route · current traffic · checked {time}", { time: new Date(truck.routeCalculatedAt).toLocaleString(currentLocale(), { dateStyle: "short", timeStyle: "short" }) })}</small><Button className="truck-book-button" disabled={requested} variant={requested ? "secondary" : "primary"} onClick={() => beginBooking(truck)}>{requested ? <><Check size={14} />{t("Request sent")}</> : t("Request this truck")}</Button></div>
            </article>;
          })}</div> : !searchLoading ? <div className="no-truck-results"><span className="no-results-icon"><Search size={19} /></span><div><strong>{t("No verified truck fits this search yet")}</strong><p>{t("Try another pickup city, date, truck type or cargo weight. Carriers can add availability from their workspace.")}</p></div><button type="button" onClick={() => { setSearchRequest(null); document.getElementById("find-truck")?.scrollIntoView({ behavior: "smooth" }); }}>{t("Edit search")}</button></div> : null}
          <p className="public-demo-note"><CircleHelp size={14} />{t("The price is fixed. The carrier can accept or decline; if you book, pay the full total in cash to the carrier.")}</p>
          {pricingParameters.diesel_price_source && <div className="public-fuel-note"><Fuel size={13} /><strong>{t("Diesel reference price")}: {Number(pricingParameters.diesel_price_mad).toLocaleString(currentLocale(), { minimumFractionDigits: 2, maximumFractionDigits: 2 })} MAD/L</strong><span>{t("National reference, not a price for a specific station.")}</span>{pricingParameters.diesel_price_data_as_of && <span>{t("Data as of")} {new Date(pricingParameters.diesel_price_data_as_of).toLocaleDateString(currentLocale())}</span>}<span>{t(pricingParameters.diesel_price_sync_status === "error" ? "Latest daily check failed; showing the last available data." : "Siftli checks the source daily; the publication date shows when its price was last updated.")}</span>{pricingParameters.diesel_price_last_checked_at && <span>{t("Last check")} {new Date(pricingParameters.diesel_price_last_checked_at).toLocaleString(currentLocale())}</span>}<a href={pricingParameters.diesel_price_source_url ?? "https://openvan.camp/"} target="_blank" rel="noreferrer">{t("Fuel data: OpenVan.camp (CC BY 4.0)")}</a></div>}
        </section>}

        <section className="how-it-works" id="how-it-works"><div><span className="public-section-kicker">{t("SIMPLE FROM THE START")}</span><h2>{t("From cargo details to a truck that fits.")}</h2></div><div className="how-steps"><article><span>01</span><strong>{t("Tell us what you’re moving")}</strong><p>{t("Set your route, date and cargo requirements.")}</p></article><article><span>02</span><strong>{t("Compare suitable trucks")}</strong><p>{t("Review verified carrier capacity and the calculated fixed price.")}</p></article><article><span>03</span><strong>{t("Review carrier responses")}</strong><p>{t("Carriers can accept or decline the fixed price. Review the accepted carriers’ documents, then choose one to book.")}</p></article></div></section>
        <section className="public-value-section"><div className="public-section-heading"><span className="public-section-kicker">{t("A CLEARER WAY TO SHIP")}</span><h2>{t("Make each transport decision with the right details.")}</h2><p>{t("Compare the route, cargo needs and truck capacity in one place.")}</p></div><div className="public-value-grid"><article><span className="public-value-icon"><MapPin size={18} /></span><h3>{t("A route that is easy to review")}</h3><p>{t("Check the pickup and delivery cities before you compare the available trucks.")}</p></article><article><span className="public-value-icon"><Package size={18} /></span><h3>{t("Cargo details that matter")}</h3><p>{t("Add the merchandise, loading date and weight to find a more suitable vehicle.")}</p></article><article><span className="public-value-icon"><Truck size={18} /></span><h3>{t("A better use of truck capacity")}</h3><p>{t("Carriers can set availability, respond to real requests and manage confirmed trips.")}</p></article></div></section>
        <section className="public-routes-section"><div className="public-section-heading"><span className="public-section-kicker">{t("MOROCCO, ROUTE BY ROUTE")}</span><h2>{t("Start with a familiar freight corridor.")}</h2><p>{t("Route prices are calculated from the current cost assumptions and a distance estimate.")}</p></div><div className="public-route-cards"><article><span>{t("SUPPORTED CORRIDOR")}</span><strong>{t("Casablanca")} <ArrowRight size={15} /> {t("Marrakech")}</strong><small>{t("West to the south")}</small></article><article><span>{t("SUPPORTED CORRIDOR")}</span><strong>{t("Tangier")} <ArrowRight size={15} /> {t("Casablanca")}</strong><small>{t("North to the economic hub")}</small></article><article><span>{t("SUPPORTED CORRIDOR")}</span><strong>{t("Rabat")} <ArrowRight size={15} /> {t("Fez")}</strong><small>{t("Across the northern corridor")}</small></article></div></section>
        <section className="public-faq-section"><div className="public-section-heading"><span className="public-section-kicker">{t("GOOD TO KNOW")}</span><h2>{t("A few answers before you search.")}</h2></div><div className="public-faq-list"><details><summary>{t("Can I search without an account?")}</summary><p>{t("Yes. Search as a guest, then sign in or create a shipper account when you request a truck.")}</p></details><details><summary>{t("Are the displayed prices final?")}</summary><p>{t("The recommended price is calculated from Siftli's cost model and stays fixed. Carriers can accept or decline it; you review their documents and choose one before booking. Prices cannot be negotiated.")}</p></details><details><summary>{t("Can I use my current location for pickup?")}</summary><p>{t("Yes. Choose Use my location on the search form, or enter a Moroccan pickup city manually.")}</p></details></div></section>
        <section className="public-cta-section"><div><span className="public-section-kicker">{t("READY WHEN YOU ARE")}</span><h2>{t("Describe your shipment and see what fits.")}</h2><p>{t("Search verified trucks and send a real booking request when you are ready.")}</p></div><a className="button button-primary" href="#find-truck">{t("Search trucks")}<ArrowRight size={15} /></a></section>
      </div>

      <footer className="public-footer"><a className="public-brand public-brand-footer" href="#top"><img src="/brand/siftli-mark.svg" alt="" /><span><strong>{t("siftli")}</strong><small>{t("FREIGHT, IN MOTION")}</small></span></a><span>{t("Freight that moves both ways.")}</span><div className="public-footer-links"><Link href={localizedHref(language, "/a-propos")}>{t("About Siftli")}</Link><Link href={localizedHref(language, "/contact")}>{t("Contact")}</Link><Link href={localizedHref(language, "/comment-ca-marche")}>{t("How it works")}</Link></div><Link href={localizedHref(language, "/transporteurs")}>{t("Join as a carrier")}</Link></footer>

      {authOpen && <div className="auth-overlay" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) closeAuth(); }}>
        <section className="auth-dialog" role="dialog" aria-modal="true" aria-labelledby="auth-title">
          <button type="button" className="auth-close" aria-label={t("Close sign in")} onClick={closeAuth}><X size={18} /></button>
          {authStep === "credentials" ? <>
            <span className="auth-icon"><Building2 size={19} /></span>
            <span className="public-section-kicker">{pendingBooking ? t("SHIPPER ACCOUNT") : t("SIFTLI ACCOUNT")}</span>
            <h2 id="auth-title">{pendingBooking ? t("Sign in to request this truck") : t("Welcome to Siftli")}</h2>
            <p className="auth-description">{pendingBooking ? t("Send {carrier} a request at this calculated fixed price. If they accept, review the documents and choose a carrier before booking.", { carrier: pendingBooking.carrier }) : t("Sign in to manage your shipments, fleet or operations queue.")}</p>
            <div className="auth-tabs" role="group" aria-label={t("Choose account action")}><button type="button" className={authMode === "signin" ? "auth-tab-active" : ""} aria-pressed={authMode === "signin"} disabled={authBusy} onClick={() => { setAuthMode("signin"); setAuthError(""); setAuthNotice(""); }}>{t("Sign in")}</button><button type="button" className={authMode === "signup" ? "auth-tab-active" : ""} aria-pressed={authMode === "signup"} disabled={authBusy} onClick={() => { setAuthMode("signup"); setAuthError(""); setAuthNotice(""); }}>{t("Create account")}</button></div>
            <form className="auth-form" onSubmit={submitAuth}>
              {authMode === "signup" && <>
                {!pendingBooking && <label className="market-field"><span>{t("Account type")}</span><select name="accountRole" value={accountRole} onChange={(event) => setAccountRole(event.target.value as "shipper" | "carrier")}><option value="shipper">{t("Shipper · book freight")}</option><option value="carrier">{t("Carrier · offer trucks")}</option></select></label>}
                <label className="market-field"><span>{t("Your name")}</span><input type="text" name="fullName" autoComplete="name" placeholder={t("e.g. Demo Contact 13")} required /></label>
                <label className="market-field"><span>{t("Company name")}</span><input type="text" name="company" autoComplete="organization" placeholder={t("Your business")} required /></label>
              </>}
              <label className="market-field"><span>{t("Work email")}</span><input type="email" name="email" autoComplete="email" autoCapitalize="none" placeholder="demo@example.com" required /></label>
              <label className="market-field"><span>{t("Password")}</span><input type="password" name="password" autoComplete={authMode === "signup" ? "new-password" : "current-password"} minLength={authMode === "signup" ? 8 : 1} placeholder={t("At least 8 characters")} required /></label>
              <div className="auth-account-note"><LockKeyhole size={14} /><span>{authMode === "signup" && accountRole === "carrier" && !pendingBooking ? t("Carrier listings become public after Siftli reviews your uploaded documents.") : t("Requests are saved with a fixed calculated price. Carriers can accept or decline. After reviewing the documents, the shipper pays the full total to the carrier in cash; the carrier remits Siftli's included commission periodically.")}</span></div>
              {authError && <p className="auth-message auth-message-error" role="alert">{t(authError)}</p>}
              {authNotice && <p className="auth-message auth-message-notice" role="status">{t(authNotice)}</p>}
              <Button className="auth-submit-button" type="submit" disabled={authBusy}>{authBusy ? t("Please wait…") : authMode === "signup" ? t("Create account") : t("Sign in")}<ArrowRight size={15} /></Button>
            </form>
          </> : <>
            <span className="auth-icon"><Truck size={19} /></span><span className="public-section-kicker">{t("SHIPMENT REQUEST")}</span><h2 id="auth-title">{t("Request {carrier}", { carrier: pendingBooking?.carrier ?? "carrier" })}</h2><p className="auth-description">{pendingBooking && searchRequest ? `${t(searchRequest.origin)} → ${t(searchRequest.destination)} · ${searchRequest.weight} ${t("tonnes")} · ${pendingBooking.price.toLocaleString(currentLocale())} ${t("MAD")}` : ""}</p>
            <div className="auth-booking-summary"><span><Package size={15} />{t(searchRequest?.cargoType ?? "General cargo")}</span><span><CalendarDays size={15} />{formatPickupDate(searchRequest?.pickupDate ?? "")} · {searchRequest ? formatPickupTime(searchRequest.pickupTime) : ""}</span><span><MapPin size={15} />{t("Estimated route")} · {pendingBooking?.distanceKm ?? 0} km</span></div>
            <div className="auth-account-note"><CircleHelp size={14} /><span>{t("This sends a request at the calculated fixed price. The carrier can accept or decline. You review the documents and choose a carrier before booking; prices cannot be negotiated.")}</span></div>
            {authError && <p className="auth-message auth-message-error" role="alert">{t(authError)}</p>}
            <div className="dialog-actions"><Button variant="secondary" onClick={() => { setAuthStep("credentials"); setAuthError(""); }}>{t("Back")}</Button><Button onClick={() => pendingBooking && confirmBooking(pendingBooking)} disabled={!pendingBooking || bookingBusy}>{bookingBusy ? t("Please wait…") : t("Send shipment request")}<ArrowRight size={15} /></Button></div>
          </>}
        </section>
      </div>}
      {toast && <div className="public-toast" role="status"><span><Check size={15} /></span>{t(toast)}</div>}
    </MarketplaceRoot>
  );
}
