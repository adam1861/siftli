"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import {
  ArrowDownUp,
  ArrowRight,
  Building2,
  CalendarDays,
  Check,
  Clock3,
  CircleHelp,
  LockKeyhole,
  LogOut,
  MapPin,
  Navigation,
  Package,
  Search,
  ShieldCheck,
  Star,
  Truck,
  UserRound,
  X,
} from "lucide-react";
import type { User } from "@supabase/supabase-js";
import { Button } from "@/components/ui/button";
import type { AccountRole } from "@/lib/account-roles";
import { currentLocale, LanguageToggle, t, useLanguage } from "@/lib/language";
import { createClient as createSupabaseClient, isSupabaseConfigured } from "@/lib/supabase/client";

type Coordinates = { lat: number; lon: number };
type CargoType = "Steel & metal" | "Construction materials" | "General cargo" | "Wood & furniture" | "Food & produce" | "Refrigerated goods";

type TruckMatch = {
  id: string;
  carrier: string;
  initials: string;
  origin: string;
  destination: string;
  vehicle: string;
  vehicleType: string;
  capacityTonnes: number;
  price: number;
  rating: string;
  trips: number;
  pickupWindow: string;
  cargoTypes: CargoType[];
  badge: string;
};

type SearchRequest = {
  origin: string;
  destination: string;
  pickupCoordinates: Coordinates | null;
  pickupDate: string;
  cargoType: CargoType;
  weight: number;
  vehicleType: string;
};

const cityCoordinates: Record<string, Coordinates> = {
  Casablanca: { lat: 33.5731, lon: -7.5898 },
  Marrakech: { lat: 31.6295, lon: -7.9811 },
  Rabat: { lat: 34.0209, lon: -6.8416 },
  Tangier: { lat: 35.7595, lon: -5.834 },
  Fès: { lat: 34.0331, lon: -5.0003 },
  Agadir: { lat: 30.4278, lon: -9.5981 },
  Kenitra: { lat: 34.261, lon: -6.5802 },
  Oujda: { lat: 34.6814, lon: -1.9086 },
};

const sampleTrucks: TruckMatch[] = [
  {
    id: "TRK-204",
    carrier: "Demo Contact 22",
    initials: "BM",
    origin: "Casablanca",
    destination: "Marrakech",
    vehicle: "Volvo FH · flatbed",
    vehicleType: "Flatbed",
    capacityTonnes: 20,
    price: 3850,
    rating: "4.8",
    trips: 126,
    pickupWindow: "Today · 15:30",
    cargoTypes: ["Steel & metal", "Construction materials", "General cargo", "Wood & furniture"],
    badge: "Best match",
  },
  {
    id: "TRK-218",
    carrier: "Demo Contact 11",
    initials: "AT",
    origin: "Casablanca",
    destination: "Marrakech",
    vehicle: "MAN TGX · flatbed",
    vehicleType: "Flatbed",
    capacityTonnes: 22,
    price: 4120,
    rating: "4.6",
    trips: 84,
    pickupWindow: "Today · 17:00",
    cargoTypes: ["Steel & metal", "Construction materials", "General cargo", "Wood & furniture"],
    badge: "Lowest price",
  },
  {
    id: "TRK-227",
    carrier: "Demo Contact 12",
    initials: "CF",
    origin: "Casablanca",
    destination: "Marrakech",
    vehicle: "Mercedes Actros · curtainsider",
    vehicleType: "Curtainsider",
    capacityTonnes: 24,
    price: 4360,
    rating: "4.7",
    trips: 63,
    pickupWindow: "Tomorrow · 08:00",
    cargoTypes: ["General cargo", "Wood & furniture", "Food & produce"],
    badge: "More capacity",
  },
  {
    id: "TRK-301",
    carrier: "Demo Contact 14",
    initials: "KT",
    origin: "Tangier",
    destination: "Casablanca",
    vehicle: "DAF XF · box truck",
    vehicleType: "Box truck",
    capacityTonnes: 14,
    price: 3100,
    rating: "4.9",
    trips: 91,
    pickupWindow: "Today · 18:00",
    cargoTypes: ["General cargo", "Wood & furniture"],
    badge: "Strong match",
  },
  {
    id: "TRK-342",
    carrier: "Demo Contact 24",
    initials: "NR",
    origin: "Rabat",
    destination: "Fès",
    vehicle: "Renault Trucks · flatbed",
    vehicleType: "Flatbed",
    capacityTonnes: 18,
    price: 2450,
    rating: "4.5",
    trips: 48,
    pickupWindow: "Tomorrow · 10:00",
    cargoTypes: ["Steel & metal", "Construction materials", "General cargo"],
    badge: "Strong match",
  },
  {
    id: "TRK-405",
    carrier: "Sahara Logistics",
    initials: "SL",
    origin: "Agadir",
    destination: "Casablanca",
    vehicle: "Scania R · refrigerated",
    vehicleType: "Refrigerated",
    capacityTonnes: 18,
    price: 5240,
    rating: "4.8",
    trips: 72,
    pickupWindow: "Tomorrow · 06:30",
    cargoTypes: ["Food & produce", "Refrigerated goods"],
    badge: "Temperature controlled",
  },
];

const cargoOptions: CargoType[] = [
  "Steel & metal",
  "Construction materials",
  "General cargo",
  "Wood & furniture",
  "Food & produce",
  "Refrigerated goods",
];

function localDateString(date: Date) {
  const localDate = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return localDate.toISOString().slice(0, 10);
}

function normalize(value: string) {
  return value.trim().normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

function coordinatesForCity(cityName: string) {
  const city = Object.keys(cityCoordinates).find((name) => normalize(name) === normalize(cityName));
  return city ? cityCoordinates[city] : undefined;
}

function formatPickupDate(value: string) {
  if (!value) return t("Date to confirm");
  return new Date(`${value}T12:00:00`).toLocaleDateString(currentLocale(), { day: "numeric", month: "short", year: "numeric" });
}

function closestCity(coords: Coordinates) {
  return Object.entries(cityCoordinates).reduce((closest, [name, point]) => {
    const distance = Math.hypot(coords.lat - point.lat, (coords.lon - point.lon) * Math.cos((coords.lat * Math.PI) / 180));
    return distance < closest.distance ? { name, distance } : closest;
  }, { name: "Casablanca", distance: Number.POSITIVE_INFINITY }).name;
}

function buildMapUrl(origin: string, gpsCoordinates: Coordinates | null) {
  const center = gpsCoordinates ?? coordinatesForCity(origin) ?? cityCoordinates.Casablanca;
  const latSpan = gpsCoordinates ? 0.13 : 0.2;
  const lonSpan = gpsCoordinates ? 0.17 : 0.26;
  const bounds = [center.lon - lonSpan, center.lat - latSpan, center.lon + lonSpan, center.lat + latSpan]
    .map((coordinate) => coordinate.toFixed(5))
    .join(",");

  return `https://www.openstreetmap.org/export/embed.html?bbox=${encodeURIComponent(bounds)}&layer=mapnik&marker=${center.lat.toFixed(5)}%2C${center.lon.toFixed(5)}`;
}

export function PublicMarketplace({
  onOpenWorkspace,
  onOpenDemo,
}: {
  onOpenWorkspace: () => void;
  onOpenDemo: (role?: AccountRole) => void;
}) {
  const { language } = useLanguage();
  const [origin, setOrigin] = useState("Casablanca");
  const [destination, setDestination] = useState("Marrakech");
  const [pickupDate, setPickupDate] = useState("");
  const [minimumDate, setMinimumDate] = useState("");
  const [cargoType, setCargoType] = useState<CargoType>("Steel & metal");
  const [weight, setWeight] = useState("18.5");
  const [vehicleType, setVehicleType] = useState("Any compatible truck");
  const [gpsCoordinates, setGpsCoordinates] = useState<Coordinates | null>(null);
  const [gpsMessage, setGpsMessage] = useState("");
  const [locationPending, setLocationPending] = useState(false);
  const [searchRequest, setSearchRequest] = useState<SearchRequest | null>(null);
  const [searchError, setSearchError] = useState("");
  const [signedInAsShipper, setSignedInAsShipper] = useState(false);
  const [signedInEmail, setSignedInEmail] = useState("");
  const [authOpen, setAuthOpen] = useState(false);
  const [authMode, setAuthMode] = useState<"signin" | "signup">("signin");
  const [authStep, setAuthStep] = useState<"credentials" | "booking">("credentials");
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState("");
  const [authNotice, setAuthNotice] = useState("");
  const [bookingBusy, setBookingBusy] = useState(false);
  const [pendingBooking, setPendingBooking] = useState<TruckMatch | null>(null);
  const [bookedTrucks, setBookedTrucks] = useState<string[]>([]);
  const [toast, setToast] = useState("");
  const mapUrl = useMemo(() => buildMapUrl(origin, gpsCoordinates), [origin, gpsCoordinates]);
  const searchResults = useMemo(() => {
    if (!searchRequest) return [];

    const searchOrigin = normalize(searchRequest.origin);
    const searchDestination = normalize(searchRequest.destination);

    return sampleTrucks.filter((truck) => {
      const routeMatches = normalize(truck.origin) === searchOrigin && normalize(truck.destination) === searchDestination;
      const capacityMatches = truck.capacityTonnes >= searchRequest.weight;
      const equipmentMatches = searchRequest.vehicleType === "Any compatible truck" || truck.vehicleType === searchRequest.vehicleType;
      const cargoMatches = truck.cargoTypes.includes(searchRequest.cargoType);
      return routeMatches && capacityMatches && equipmentMatches && cargoMatches;
    });
  }, [searchRequest]);

  useEffect(() => {
    const today = localDateString(new Date());
    setMinimumDate(today);
    setPickupDate(today);
  }, []);

  useEffect(() => {
    if (!isSupabaseConfigured()) return;

    const supabase = createSupabaseClient();
    let active = true;

    async function restoreShipperSession() {
      const { data, error } = await supabase.auth.getUser();
      if (error || !data.user) return;

      const { data: profile } = await supabase
        .from("profiles")
        .select("role")
        .eq("id", data.user.id)
        .maybeSingle();

      if (active && profile?.role === "shipper") {
        setSignedInAsShipper(true);
        setSignedInEmail(data.user.email ?? "");
      }
    }

    void restoreShipperSession();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (searchRequest) document.getElementById("truck-results")?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [searchRequest]);

  function useMyLocation() {
    if (!navigator.geolocation) {
      setGpsMessage("This browser does not support location access. Enter your pickup city instead.");
      return;
    }

    setLocationPending(true);
    setGpsMessage("");
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        const currentCoordinates = { lat: coords.latitude, lon: coords.longitude };
        const nearbyCity = closestCity(currentCoordinates);
        setGpsCoordinates(currentCoordinates);
        setOrigin(nearbyCity);
    setGpsMessage(`Pickup set near ${nearbyCity}. Demo matches use the nearest listed city.`);
        setLocationPending(false);
      },
      () => {
        setGpsMessage("Location access was not available. Enter a pickup city instead.");
        setLocationPending(false);
      },
      { enableHighAccuracy: true, timeout: 10_000, maximumAge: 60_000 },
    );
  }

  function submitSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSearchError("");

    if (normalize(origin) === normalize(destination)) {
      setSearchError("Choose two different cities for pickup and delivery.");
      return;
    }

    const numericWeight = Number(weight);
    if (!Number.isFinite(numericWeight) || numericWeight <= 0 || numericWeight > 100) {
      setSearchError("Enter a cargo weight between 0.1 and 100 tonnes.");
      return;
    }

    setSearchRequest({ origin: origin.trim(), destination: destination.trim(), pickupCoordinates: gpsCoordinates, pickupDate, cargoType, weight: numericWeight, vehicleType });
  }

  function beginBooking(truck: TruckMatch) {
    if (bookedTrucks.includes(truck.id)) return;
    if (signedInAsShipper) {
      setPendingBooking(truck);
      setAuthError("");
      setAuthNotice("");
      setAuthStep("booking");
      setAuthOpen(true);
      return;
    }

    setPendingBooking(truck);
    setAuthMode("signin");
    setAuthStep("credentials");
    setAuthError("");
    setAuthNotice("");
    setAuthOpen(true);
  }

  async function completeShipperSignIn(supabase: ReturnType<typeof createSupabaseClient>, user: User) {
    const { data: profile, error } = await supabase
      .from("profiles")
      .select("role")
      .eq("id", user.id)
      .maybeSingle();

    if (error || profile?.role !== "shipper") {
      await supabase.auth.signOut();
      setAuthError(error ? t("We couldn't load your account. Please try again.") : t("This sign-in is for shipper accounts. Ask Siftli to enable carrier or admin access."));
      return;
    }

    setSignedInAsShipper(true);
    setSignedInEmail(user.email ?? "");
    if (pendingBooking) {
      setAuthStep("booking");
    } else {
      setAuthOpen(false);
      onOpenWorkspace();
    }
  }

  async function submitAuth(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setAuthError("");
    setAuthNotice("");

    if (!isSupabaseConfigured()) {
      setAuthError(t("Siftli authentication is not configured yet. Add the Supabase project URL and publishable key."));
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
        const { data, error } = await supabase.auth.signUp({
          email,
          password,
          options: {
            data: { full_name: fullName, company_name: companyName },
            emailRedirectTo: `${window.location.origin}/auth/callback`,
          },
        });

        if (error) {
          setAuthError(t("We couldn't create your account. Check your details or sign in if this email is already registered."));
          return;
        }
        if (!data.session || !data.user) {
          setAuthMode("signin");
          setAuthNotice(t("Check your email to confirm your account, then sign in here."));
          return;
        }
        await completeShipperSignIn(supabase, data.user);
        return;
      }

      const { data, error } = await supabase.auth.signInWithPassword({ email, password });
      if (error || !data.user) {
        setAuthError(t("We couldn't sign you in. Check your email and password, and confirm your email address."));
        return;
      }
      await completeShipperSignIn(supabase, data.user);
    } catch {
      setAuthError(t("Authentication couldn't be completed. Please try again."));
    } finally {
      setAuthBusy(false);
    }
  }

  async function confirmBooking(truck: TruckMatch) {
    if (!searchRequest || bookingBusy) return;
    setAuthError("");
    setBookingBusy(true);

    try {
      if (!isSupabaseConfigured()) {
        setAuthError(t("Siftli authentication is not configured yet. Add the Supabase project URL and publishable key."));
        return;
      }

      const supabase = createSupabaseClient();
      const { data: authData, error: authCheckError } = await supabase.auth.getUser();
      if (authCheckError || !authData.user) {
        setSignedInAsShipper(false);
        setSignedInEmail("");
        setAuthStep("credentials");
        setAuthError(t("Please sign in to your shipper account before sending this request."));
        return;
      }

      const { error } = await supabase.from("shipments").insert({
        origin: searchRequest.origin,
        destination: searchRequest.destination,
        pickup_latitude: searchRequest.pickupCoordinates?.lat ?? null,
        pickup_longitude: searchRequest.pickupCoordinates?.lon ?? null,
        cargo_type: searchRequest.cargoType,
        pickup_date: searchRequest.pickupDate,
        weight_tonnes: searchRequest.weight,
        vehicle_type: searchRequest.vehicleType,
        selected_truck_id: truck.id,
        selected_carrier_name: truck.carrier,
        selected_truck_label: truck.vehicle,
        indicative_price_mad: truck.price,
      });

      if (error) {
        setAuthError(t("We couldn't save this request to your account. Please try again."));
        return;
      }

      setBookedTrucks((current) => current.includes(truck.id) ? current : [...current, truck.id]);
      setAuthOpen(false);
      setPendingBooking(null);
      setAuthStep("credentials");
      setToast(t("Your request is saved in Siftli. Prices are illustrative; no carrier was contacted and no payment was taken."));
      window.setTimeout(() => setToast(""), 5200);
    } catch {
      setAuthError(t("We couldn't save this request to your account. Please try again."));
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
      setToast(t("We couldn't sign you out. Please try again."));
      window.setTimeout(() => setToast(""), 3600);
      return;
    }

    setSignedInAsShipper(false);
    setSignedInEmail("");
    setToast(t("You are signed out."));
    window.setTimeout(() => setToast(""), 3600);
  }

  function closeAuth() {
    setAuthOpen(false);
    setPendingBooking(null);
    setAuthStep("credentials");
    setAuthError("");
    setAuthNotice("");
  }

  return (
    <main className="public-marketplace" data-language={language}>
      <header className="public-header">
        <a className="public-brand" href="#top" aria-label={t("Siftli marketplace home")}>
          <img src="/brand/siftli-mark.svg" alt="" />
          <span><strong>{t("siftli")}</strong><small>{t("FREIGHT, IN MOTION")}</small></span>
        </a>
        <nav className="public-nav" aria-label={t("Main navigation")}>
          <a href="#find-truck">{t("Find a truck")}</a>
          <a href="/transporteurs">{t("For carriers")}</a>
          <a href="/comment-ca-marche">{t("How it works")}</a>
        </nav>
        <div className="public-header-actions">
          <LanguageToggle />
          {signedInAsShipper ? <><span className="signed-in-label" title={signedInEmail}><Check size={14} />{t("Shipper signed in")}</span><Button variant="secondary" onClick={onOpenWorkspace}>{t("My workspace")}</Button><Button variant="quiet" onClick={signOut} disabled={authBusy}><LogOut size={14} />{t("Sign out")}</Button></> : <Button variant="quiet" onClick={() => { setPendingBooking(null); setAuthMode("signin"); setAuthStep("credentials"); setAuthError(""); setAuthNotice(""); setAuthOpen(true); }}><UserRound size={15} />{t("Sign in")}</Button>}
          <Button className="public-demo-button" variant="secondary" onClick={() => onOpenDemo("shipper")}>{t("Explore demo")}</Button>
        </div>
      </header>

      <section className="public-hero" id="top">
        <div className="public-hero-inner">
          <div className="public-hero-copy">
            <span className="public-kicker"><span />{t("FREIGHT MARKETPLACE · MOROCCO")}</span>
            <h1>{t("Find the right truck")} {t("for your next load.")}</h1>
          </div>
        </div>
      </section>

      <div className="public-content">
        <section className="marketplace-grid" id="find-truck" aria-label={t("Search for freight trucks")}>
          <form className="public-search-card" onSubmit={submitSearch}>
            <div className="public-search-heading"><div><span className="public-section-kicker">{t("SHIPPER SEARCH")}</span><h2>{t("Where does your load need to go?")}</h2><p>{t("Start with the route, then add your cargo details.")}</p></div><span className="search-step"><span>1</span>  {t("Search")}</span></div>

            <div className="public-route-fields">
              <label className="market-field"><span>{t("Pickup city")}</span><span className="market-input-wrap"><MapPin size={17} /><input list="morocco-cities" value={origin} onChange={(event) => { setOrigin(event.target.value); setGpsCoordinates(null); setGpsMessage(""); }} placeholder={t("e.g. Casablanca")} required aria-label={t("Pickup city")} /></span></label>
              <button type="button" className="route-swap-button" aria-label={t("Swap pickup and delivery cities")} title={t("Swap route")} onClick={() => { setOrigin(destination); setDestination(origin); setGpsCoordinates(null); setGpsMessage(""); }}><ArrowDownUp size={16} /></button>
              <label className="market-field"><span>{t("Delivery city")}</span><span className="market-input-wrap"><MapPin size={17} /><input list="morocco-cities" value={destination} onChange={(event) => setDestination(event.target.value)} placeholder={t("e.g. Marrakech")} required aria-label={t("Delivery city")} /></span></label>
            </div>

            <div className="gps-row">
              <button type="button" className="gps-button" onClick={useMyLocation} disabled={locationPending}><Navigation size={14} />{locationPending ? t("Searching for your location…") : t("Use my location")}</button>
              {gpsMessage && <span className={`gps-message ${gpsMessage.startsWith("Pickup set") ? "gps-message-success" : ""}`} role="status">{t(gpsMessage)}</span>}
            </div>
            <datalist id="morocco-cities">{Object.keys(cityCoordinates).map((city) => <option key={city} value={city} />)}</datalist>

            <div className="public-form-divider"><span>{t("Shipment details")}</span></div>
            <div className="public-shipment-fields">
              <label className="market-field"><span>{t("Type of merchandise")}</span><span className="market-select-wrap"><Package size={16} /><select value={cargoType} onChange={(event) => setCargoType(event.target.value as CargoType)}>{cargoOptions.map((option) => <option key={option} value={option}>{t(option)}</option>)}</select></span></label>
              <label className="market-field"><span>{t("Pickup date")}</span><span className="market-input-wrap"><CalendarDays size={16} /><input type="date" value={pickupDate} min={minimumDate} onChange={(event) => setPickupDate(event.target.value)} required aria-label={t("Pickup date")} /></span></label>
              <label className="market-field"><span>{t("Cargo weight")} <small>{t("(tonnes)")}</small></span><span className="market-input-wrap"><Package size={16} /><input type="number" value={weight} min="0.1" max="100" step="0.1" onChange={(event) => setWeight(event.target.value)} required aria-label={t("Cargo weight in tonnes")} /></span></label>
              <label className="market-field"><span>{t("Truck type")}</span><span className="market-select-wrap"><Truck size={16} /><select value={vehicleType} onChange={(event) => setVehicleType(event.target.value)}><option value="Any compatible truck">{t("Any compatible truck")}</option><option value="Flatbed">{t("Flatbed")}</option><option value="Curtainsider">{t("Curtainsider")}</option><option value="Box truck">{t("Box truck")}</option><option value="Refrigerated">{t("Refrigerated")}</option></select></span></label>
            </div>
            {searchError && <p className="public-form-error" role="alert">{t(searchError)}</p>}
            <div className="public-search-footer"><span><CircleHelp size={15} />{t("Free to search · Bookings require a shipper account")}</span><Button className="public-search-button" type="submit"><Search size={17} />{t("Search trucks")}</Button></div>
          </form>

          <aside className="public-map-card" aria-label={t("Pickup map")}>
            <div className="public-map-heading"><div><span className="public-section-kicker">{t("PICKUP LOCATION")}</span><h2>{gpsCoordinates ? t("Your current area") : origin}</h2></div><span className="map-live-chip"><i />{t("Map preview")}</span></div>
            <div className="map-frame-wrap"><iframe key={mapUrl} className="public-map-frame" src={mapUrl} title={t("OpenStreetMap around {place}", { place: gpsCoordinates ? t("Your current location") : origin })} loading="lazy" referrerPolicy="strict-origin-when-cross-origin" /></div>
            <div className="map-caption"><span><MapPin size={14} />{gpsCoordinates ? t("GPS pickup point") : t("Pickup area")}</span><a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">{t("© OpenStreetMap contributors")}</a></div>
            <p className="map-help-text">{t("Use GPS or enter a Moroccan city. Demo matches use listed city routes.")}</p>
          </aside>
        </section>

        {searchRequest && <section className="public-results" id="truck-results" aria-live="polite">
          <div className="public-results-heading"><div><span className="public-section-kicker">{t("AVAILABLE CARRIERS")}</span><h2>{searchResults.length}  {t(searchResults.length === 1 ? "compatible truck" : "compatible trucks")}</h2><p>{searchRequest.origin} <ArrowRight size={14} /> {searchRequest.destination} <span>·</span> {t(searchRequest.cargoType)} <span>·</span> {searchRequest.weight.toLocaleString(currentLocale())} {t("tonnes")} <span>·</span> {formatPickupDate(searchRequest.pickupDate)}</p></div><span className="results-note"><ShieldCheck size={15} />{t("Matches consider route, weight and truck type")}</span></div>
          {searchResults.length > 0 ? <div className="truck-results-list">{searchResults.map((truck) => {
            const requested = bookedTrucks.includes(truck.id);
            return <article className="truck-result-card" key={truck.id}>
              <div className={`truck-carrier-avatar truck-avatar-${truck.initials.toLowerCase()}`}>{truck.initials}</div>
              <div className="truck-result-main"><div className="truck-result-top"><strong>{truck.carrier}</strong><span className="truck-match-badge">{t(truck.badge)}</span></div><div className="truck-result-meta"><span><Truck size={14} />{truck.vehicle.split(" · ")[0]} · {t(truck.vehicleType)}  {t("· up to")} {truck.capacityTonnes.toLocaleString(currentLocale())} {t("t")}</span><span><Star size={13} />{truck.rating} <small>({truck.trips}  {t("trips)")}</small></span><span><Clock3 size={13} />{t("Pickup")} {formatPickupDate(searchRequest.pickupDate)} · {truck.pickupWindow.split("·").pop()?.trim()}</span></div><div className="truck-route-line"><span>{t(truck.origin)}</span><i /><ArrowRight size={14} /><span>{t(truck.destination)}</span></div></div>
              <div className="truck-price-block"><span>{t("Indicative price")}</span><strong>{truck.price.toLocaleString(currentLocale())} <small>{t("MAD")}</small></strong><Button className="truck-book-button" disabled={requested} variant={requested ? "secondary" : "primary"} onClick={() => beginBooking(truck)}>{requested ? <><Check size={14} />{t("Request sent")}</> : t("Book truck")}</Button></div>
            </article>;
          })}</div> : <div className="no-truck-results"><span className="no-results-icon"><Search size={19} /></span><div><strong>{t("No exact truck matches yet")}</strong><p>{t("Try a nearby city, another truck type or a lighter cargo weight.")}</p></div><button type="button" onClick={() => { setSearchRequest(null); document.getElementById("find-truck")?.scrollIntoView({ behavior: "smooth" }); }}>{t("Edit search")}</button></div>}
          <p className="public-demo-note"><CircleHelp size={14} />{t("Carrier availability and prices are sample data for this demo. Your booking request will not charge you.")}</p>
        </section>}

        <section className="how-it-works" id="how-it-works"><div><span className="public-section-kicker">{t("SIMPLE FROM THE START")}</span><h2>{t("From cargo details to a truck that fits.")}</h2></div><div className="how-steps"><article><span>01</span><strong>{t("Tell us what you’re moving")}</strong><p>{t("Set your route, date and cargo requirements.")}</p></article><article><span>02</span><strong>{t("Compare suitable trucks")}</strong><p>{t("Review carrier capacity, availability and an indicative price.")}</p></article><article><span>03</span><strong>{t("Book with a shipper account")}</strong><p>{t("Create or sign in to a shipper account when you’re ready.")}</p></article></div></section>

        <section className="public-value-section">
          <div className="public-section-heading"><span className="public-section-kicker">{t("A CLEARER WAY TO SHIP")}</span><h2>{t("Make each transport decision with the right details.")}</h2><p>{t("Compare the route, cargo needs and truck capacity in one place.")}</p></div>
          <div className="public-value-grid">
            <article><span className="public-value-icon"><MapPin size={18} /></span><h3>{t("A route that is easy to review")}</h3><p>{t("Check the pickup and delivery cities before you compare the available trucks.")}</p></article>
            <article><span className="public-value-icon"><Package size={18} /></span><h3>{t("Cargo details that matter")}</h3><p>{t("Add the merchandise, loading date and weight to find a more suitable vehicle.")}</p></article>
            <article><span className="public-value-icon"><Truck size={18} /></span><h3>{t("A better use of truck capacity")}</h3><p>{t("Siftli is designed to help shippers find capacity and carriers discover useful return trips.")}</p></article>
          </div>
        </section>

        <section className="public-routes-section">
          <div className="public-section-heading"><span className="public-section-kicker">{t("MOROCCO, ROUTE BY ROUTE")}</span><h2>{t("Start with a familiar freight corridor.")}</h2><p>{t("These sample routes illustrate the marketplace search. Availability shown in the demo is illustrative.")}</p></div>
          <div className="public-route-cards">
            <article><span>{t("SAMPLE CORRIDOR")}</span><strong>Casablanca <ArrowRight size={15} /> Marrakech</strong><small>{t("West to the south")}</small></article>
            <article><span>{t("SAMPLE CORRIDOR")}</span><strong>{t("Tangier")} <ArrowRight size={15} /> Casablanca</strong><small>{t("North to the economic hub")}</small></article>
            <article><span>{t("SAMPLE CORRIDOR")}</span><strong>Rabat <ArrowRight size={15} /> {t("Fez")}</strong><small>{t("Across the northern corridor")}</small></article>
          </div>
        </section>

        <section className="public-faq-section">
          <div className="public-section-heading"><span className="public-section-kicker">{t("GOOD TO KNOW")}</span><h2>{t("A few answers before you search.")}</h2></div>
          <div className="public-faq-list">
            <details><summary>{t("Can I search without an account?")}</summary><p>{t("Yes. Search as a guest, then sign in or create a shipper account when you choose to book.")}</p></details>
            <details><summary>{t("Are the displayed prices and availability final?")}</summary><p>{t("No. This feasibility demo uses sample carrier availability and indicative prices. A real booking would need confirmation from the carrier.")}</p></details>
            <details><summary>{t("Can I use my current location for pickup?")}</summary><p>{t("Yes. Choose Use my location on the search form, or enter a Moroccan pickup city manually.")}</p></details>
          </div>
        </section>

        <section className="public-cta-section"><div><span className="public-section-kicker">{t("READY WHEN YOU ARE")}</span><h2>{t("Describe your shipment and see what fits.")}</h2><p>{t("Search is free. You only need a shipper account when you want to book.")}</p></div><a className="button button-primary" href="#find-truck">{t("Search trucks")}<ArrowRight size={15} /></a></section>
      </div>

      <footer className="public-footer"><a className="public-brand public-brand-footer" href="#top"><img src="/brand/siftli-mark.svg" alt="" /><span><strong>{t("siftli")}</strong><small>{t("FREIGHT, IN MOTION")}</small></span></a><span>{t("Freight that moves both ways.")}</span><div className="public-footer-links"><a href="/a-propos">{t("About Siftli")}</a><a href="/contact">{t("Contact")}</a><a href="/comment-ca-marche">{t("How it works")}</a></div><button type="button" onClick={() => onOpenDemo("admin")}>{t("Operations demo")}</button></footer>

      {authOpen && <div className="auth-overlay" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) closeAuth(); }}>
        <section className="auth-dialog" role="dialog" aria-modal="true" aria-labelledby="auth-title">
          <button type="button" className="auth-close" aria-label={t("Close sign in")} onClick={closeAuth}><X size={18} /></button>
          {authStep === "credentials" ? <>
            <span className="auth-icon"><Building2 size={19} /></span>
            <span className="public-section-kicker">{t("SHIPPER ACCOUNT")}</span>
            <h2 id="auth-title">{pendingBooking ? t("Sign in to book this truck") : t("Welcome back")}</h2>
            <p className="auth-description">{pendingBooking ? t("Book with {carrier} after signing in or creating a shipper account.", { carrier: pendingBooking.carrier }) : t("Sign in to manage your shipments and carrier offers.")}</p>
            <div className="auth-tabs" role="group" aria-label={t("Choose account action")}><button type="button" className={authMode === "signin" ? "auth-tab-active" : ""} aria-pressed={authMode === "signin"} disabled={authBusy} onClick={() => { setAuthMode("signin"); setAuthError(""); setAuthNotice(""); }}>{t("Sign in")}</button><button type="button" className={authMode === "signup" ? "auth-tab-active" : ""} aria-pressed={authMode === "signup"} disabled={authBusy} onClick={() => { setAuthMode("signup"); setAuthError(""); setAuthNotice(""); }}>{t("Create account")}</button></div>
            <form className="auth-form" onSubmit={submitAuth}>
              {authMode === "signup" && <><label className="market-field"><span>{t("Your name")}</span><input type="text" name="fullName" autoComplete="name" placeholder={t("e.g. Demo Contact 13")} required /></label><label className="market-field"><span>{t("Company name")}</span><input type="text" name="company" autoComplete="organization" placeholder={t("Your business")} required /></label></>}
              <label className="market-field"><span>{t("Work email")}</span><input type="email" name="email" autoComplete="email" autoCapitalize="none" placeholder={t("demo@example.com")} required /></label>
              <label className="market-field"><span>{t("Password")}</span><input type="password" name="password" autoComplete={authMode === "signup" ? "new-password" : "current-password"} minLength={authMode === "signup" ? 8 : 1} placeholder={t("At least 8 characters")} required /></label>
              <div className="auth-account-note"><LockKeyhole size={14} /><span>{t("Create a real shipper account to book. Carrier availability and prices are still illustrative in this MVP.")}</span></div>
              {authError && <p className="auth-message auth-message-error" role="alert">{authError}</p>}
              {authNotice && <p className="auth-message auth-message-notice" role="status">{authNotice}</p>}
              <Button className="auth-submit-button" type="submit" disabled={authBusy}>{authBusy ? t("Please wait…") : authMode === "signup" ? t("Create shipper account") : t("Sign in as shipper")}<ArrowRight size={15} /></Button>
            </form>
            <button type="button" className="auth-cancel-link" onClick={closeAuth}>{t("Continue searching as a guest")}</button>
          </> : <>
            <span className="auth-icon auth-icon-success"><Check size={19} /></span>
            <span className="public-section-kicker">{t("SHIPPER SIGNED IN")}</span>
            <h2 id="auth-title">{t("Confirm your booking request")}</h2>
            {pendingBooking && <div className="auth-booking-summary"><span>{pendingBooking.carrier}</span><strong>{pendingBooking.origin} <ArrowRight size={13} /> {pendingBooking.destination}</strong><small>{pendingBooking.vehicle} · {pendingBooking.price.toLocaleString("en")}  {t("MAD")}</small></div>}
            <p className="auth-description">{t("This saves a request in your Siftli account. Availability and prices are illustrative; no carrier will be contacted and no payment will be taken.")}</p>
            {authError && <p className="auth-message auth-message-error" role="alert">{authError}</p>}
            <Button className="auth-submit-button" disabled={bookingBusy} onClick={() => pendingBooking && void confirmBooking(pendingBooking)}>{bookingBusy ? t("Please wait…") : t("Save booking request")} <Check size={15} /></Button>
            <button type="button" className="auth-cancel-link" onClick={() => { setAuthStep("credentials"); setPendingBooking(null); setAuthError(""); }}>{t("Cancel booking")}</button>
          </>}
        </section>
      </div>}

      {toast && <div className="public-toast" role="status"><span><Check size={15} /></span>{t(toast)}</div>}
    </main>
  );
}
