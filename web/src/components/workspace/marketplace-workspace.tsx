"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import Image from "next/image";
import {
  ArrowRight, BadgeCheck, Building2, CalendarDays, CalendarClock, Check, ChevronDown, CircleHelp, CreditCard,
  FileCheck2, FileText, Fuel, RefreshCw, LayoutDashboard, MapPin, Package, Plus, Route, ShieldCheck,
  Star, Truck, UserRound, Wallet, X,
} from "lucide-react";
import type { AccountRole } from "@/lib/account-roles";
import type { WorkspacePage } from "@/lib/workspace-routes";
import { Button } from "@/components/ui/button";
import { LanguageToggle, currentLocale, t, useLanguage } from "@/lib/language";
import { createClient, isSupabaseConfigured } from "@/lib/supabase/client";
import { fetchAdmTollQuote } from "@/lib/adm-tolls";
import { calculateTransportPrice, canonicalCity, cityNames, defaultPricingParameters, sanitizePricingParameters, type AdmTollQuote, type PricingParameters } from "@/lib/pricing";
import { fetchRouteEstimate, formatRouteDuration, useRouteEstimate } from "@/lib/route-estimates";
import { FreightMap, type FreightMapRoute } from "@/components/marketplace/freight-map";
import {
  carrierDocumentDetailLabel, carrierDocumentNeedsDriver, carrierDocumentNeedsIssueDate, missingCarrierDocumentRequirements,
  carrierDocumentNeedsTruck, carrierDocumentTypeLabel, carrierDocumentTypes,
  getCarrierDocumentDetails, type CarrierDocumentType,
} from "@/lib/carrier-documents";

type Profile = { id: string; role: AccountRole; full_name: string; company_name: string; phone: string; verification_status: string; email?: string };
type TruckRow = { id: string; carrier_id: string; label: string; vehicle_type: string; adm_class: number | null; capacity_tonnes: number; home_city: string; destination_cities: string[]; cargo_types: string[]; available_from: string; is_available: boolean };
type CarrierTripRow = { id: string; carrier_id: string; truck_id: string; departure_date: string; stop_cities: string[]; status: "open" | "closed" | "cancelled"; created_at: string };
type ShipmentFrequency = "once" | "daily" | "weekly" | "custom";
type ShipmentRow = { id: string; shipper_id: string; origin: string; destination: string; cargo_type: string; pickup_date: string; frequency: ShipmentFrequency; frequency_days: number[]; weight_tonnes: number; vehicle_type: string; groupage_allowed: boolean; indicative_price_mad: number; selected_truck_id: string | null; selected_carrier_name: string | null; selected_truck_label: string | null; target_carrier_id: string | null; target_truck_id: string | null; distance_km: number | null; status: string; created_at: string; shipper?: { company_name?: string } | null };
type TripLane = { trip: CarrierTripRow; truck: TruckRow; pickupStopIndex: number; deliveryStopIndex: number; remainingTonnes: number; overlappingLoads: { cargo_type: string; weight_tonnes: number }[] };
type OfferRow = { id: string; shipment_id: string; carrier_id: string; truck_id: string; trip_id: string | null; pickup_stop_index: number | null; delivery_stop_index: number | null; groupage_compatibility_confirmed: boolean; offered_price_mad: number; counter_price_mad: number | null; note: string; status: string; created_at: string; shipment?: Pick<ShipmentRow, "origin" | "destination" | "cargo_type" | "pickup_date" | "frequency" | "frequency_days" | "weight_tonnes" | "groupage_allowed"> | null; truck?: Pick<TruckRow, "label" | "vehicle_type"> | null; carrier?: { company_name?: string } | null; trip?: Pick<CarrierTripRow, "stop_cities" | "departure_date"> | null };
type BookingRow = { id: string; shipment_id: string; offer_id: string; shipper_id: string; carrier_id: string; truck_id: string; trip_id: string | null; pickup_stop_index: number | null; delivery_stop_index: number | null; groupage_compatibility_confirmed: boolean; accepted_price_mad: number; status: string; created_at: string; shipment?: Pick<ShipmentRow, "origin" | "destination" | "cargo_type" | "pickup_date" | "frequency" | "frequency_days" | "weight_tonnes" | "groupage_allowed"> | null; truck?: Pick<TruckRow, "label" | "vehicle_type"> | null; carrier?: { company_name?: string } | null; shipper?: { company_name?: string } | null; trip?: Pick<CarrierTripRow, "stop_cities" | "departure_date"> | null };
type BookingPaymentRow = { id: string; booking_id: string; amount_mad: number; status: "creating" | "pending" | "paid" | "failed" | "expired"; checkout_url: string | null; expires_at: string | null; paid_at: string | null; created_at: string };
type BookingReviewRow = { id: string; booking_id: string; reviewer_id: string; reviewee_id: string; rating: number; comment: string; is_demo: boolean; created_at: string };
type RatingSummary = { average: number; count: number };

const activeCapacityBookingStatuses = new Set(["payment_pending", "confirmed", "in_transit"]);

function cityKey(value: string) {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLocaleLowerCase();
}

function truckSupportsShipment(truck: TruckRow, shipment: ShipmentRow) {
  return truck.is_available
    && truck.available_from <= shipment.pickup_date
    && truck.capacity_tonnes >= shipment.weight_tonnes
    && (shipment.vehicle_type === "Any compatible truck" || truck.vehicle_type === shipment.vehicle_type)
    && (!truck.cargo_types.length || truck.cargo_types.some((cargo) => cityKey(cargo) === cityKey(shipment.cargo_type) || cityKey(cargo) === "general cargo"))
    && (!shipment.target_carrier_id || shipment.target_carrier_id === truck.carrier_id)
    && (!shipment.target_truck_id || shipment.target_truck_id === truck.id);
}

function tripLaneForShipment(trip: CarrierTripRow, truck: TruckRow | undefined, shipment: ShipmentRow, bookings: BookingRow[]): TripLane | null {
  if (!truck || trip.status !== "open" || trip.departure_date !== shipment.pickup_date || !truckSupportsShipment(truck, shipment)) return null;
  const pickupIndex = trip.stop_cities.findIndex((city) => cityKey(city) === cityKey(shipment.origin));
  const deliveryIndex = trip.stop_cities.findIndex((city) => cityKey(city) === cityKey(shipment.destination));
  if (pickupIndex < 0 || deliveryIndex <= pickupIndex) return null;
  const pickupStopIndex = pickupIndex + 1;
  const deliveryStopIndex = deliveryIndex + 1;
  if (!shipment.groupage_allowed && (pickupStopIndex !== 1 || deliveryStopIndex !== trip.stop_cities.length)) return null;

  const activeBookings = bookings.filter((booking) => activeCapacityBookingStatuses.has(booking.status));
  if (activeBookings.some((booking) => booking.truck_id === truck.id && booking.trip_id !== trip.id && booking.shipment?.pickup_date === trip.departure_date)) return null;
  const tripBookings = activeBookings.filter((booking) => booking.trip_id === trip.id);
  if (!shipment.groupage_allowed && tripBookings.length > 0) return null;
  const overlappingBookings = tripBookings.filter((booking) => booking.pickup_stop_index !== null && booking.delivery_stop_index !== null
    && booking.pickup_stop_index < deliveryStopIndex && booking.delivery_stop_index > pickupStopIndex);

  let remainingTonnes = truck.capacity_tonnes;
  for (let segment = pickupStopIndex; segment < deliveryStopIndex; segment += 1) {
    const reserved = tripBookings.reduce((total, booking) => {
      if (booking.pickup_stop_index === null || booking.delivery_stop_index === null
        || booking.pickup_stop_index > segment || booking.delivery_stop_index <= segment) return total;
      const amount = booking.shipment?.groupage_allowed
        ? Number(booking.shipment.weight_tonnes)
        : truck.capacity_tonnes;
      return total + (Number.isFinite(amount) ? amount : truck.capacity_tonnes);
    }, 0);
    remainingTonnes = Math.min(remainingTonnes, truck.capacity_tonnes - reserved);
  }
  if (remainingTonnes + 0.0001 < shipment.weight_tonnes) return null;
  return {
    trip, truck, pickupStopIndex, deliveryStopIndex, remainingTonnes: Math.max(0, remainingTonnes),
    overlappingLoads: overlappingBookings.flatMap((booking) => booking.shipment
      ? [{ cargo_type: booking.shipment.cargo_type, weight_tonnes: Number(booking.shipment.weight_tonnes) }]
      : []),
  };
}
type CarrierDocument = {
  id: string; carrier_id: string; document_type: string; document_detail: string; truck_id: string | null;
  truck_label?: string; driver_name: string; document_issued_at: string | null; storage_path: string;
  review_status: string; review_notes: string; created_at: string;
  carrier?: { company_name?: string; full_name?: string } | null;
};
type AdminProfile = Pick<Profile, "id" | "role" | "full_name" | "company_name" | "phone" | "verification_status">;
type PageItem = { id: WorkspacePage; label: string; icon: typeof LayoutDashboard };

function shipmentReference(id: string) {
  const compactId = id.replace(/[^a-z\d]/gi, "").toUpperCase();
  return `SFT-${compactId.slice(-8).padStart(8, "0")}`;
}

function shipmentRouteLabel(shipment?: Pick<ShipmentRow, "origin" | "destination"> | null) {
  return shipment?.origin && shipment.destination
    ? `${t(shipment.origin)} → ${t(shipment.destination)}`
    : t("Route details unavailable");
}

function bookingSegmentLabel(stopCities?: string[] | null, pickupStopIndex?: number | null, deliveryStopIndex?: number | null) {
  if (!stopCities || pickupStopIndex === null || pickupStopIndex === undefined || deliveryStopIndex === null || deliveryStopIndex === undefined) return "";
  return stopCities.slice(pickupStopIndex - 1, deliveryStopIndex).map((city) => t(city)).join(" → ");
}

function shipmentDetailsLabel(shipment?: Pick<ShipmentRow, "cargo_type" | "weight_tonnes" | "pickup_date"> | null) {
  if (!shipment) return t("Shipment details unavailable");
  const weight = Number(shipment.weight_tonnes);
  const weightLabel = Number.isFinite(weight) ? `${weight.toLocaleString(currentLocale())} ${t("t")}` : t("Weight unavailable");
  const pickup = shipment.pickup_date ? dateLabel(shipment.pickup_date) : t("Pickup date unavailable");
  return `${t(shipment.cargo_type || "General cargo")} · ${weightLabel} · ${pickup}`;
}

const shipmentWeekdays = [
  { value: 1, label: "Monday" }, { value: 2, label: "Tuesday" }, { value: 3, label: "Wednesday" },
  { value: 4, label: "Thursday" }, { value: 5, label: "Friday" }, { value: 6, label: "Saturday" }, { value: 7, label: "Sunday" },
] as const;

function isShipmentFrequency(value: string): value is ShipmentFrequency {
  return value === "once" || value === "daily" || value === "weekly" || value === "custom";
}

function shipmentFrequencyError(frequency: ShipmentFrequency, days: number[]) {
  if ((frequency === "once" || frequency === "daily") && days.length > 0) return "This frequency does not use selected weekdays.";
  if (frequency === "weekly" && days.length !== 1) return "Choose exactly one day for weekly shipments.";
  if (frequency === "custom" && days.length < 2) return "Choose at least 2 days for a custom schedule.";
  if (frequency === "custom" && days.length > 7) return "Choose no more than 7 days for a custom schedule.";
  return "";
}

function shipmentFrequencyLabel(frequency: ShipmentFrequency | undefined, days: number[] | undefined) {
  if (frequency === "daily") return t("Daily");
  const selectedDays = (days ?? [])
    .map((day) => shipmentWeekdays.find((weekday) => weekday.value === day))
    .filter((weekday): weekday is (typeof shipmentWeekdays)[number] => weekday !== undefined)
    .map((weekday) => t(weekday.label))
    .join(", ");
  if (frequency === "weekly") return `${t("Weekly")}: ${selectedDays}`;
  if (frequency === "custom") return `${t("Custom")}: ${selectedDays}`;
  return t("One-time");
}

const demoDocumentPreviews: Record<string, string> = {
  "company-registration.pdf": "company_registration",
  "insurance.pdf": "insurance",
  "transport-license.pdf": "transport_license",
  "vehicle-registration.pdf": "vehicle_registration",
  "driver-cin.pdf": "driver_documents",
  "driver-license.pdf": "driver_documents",
  "technical-visit-flatbed.pdf": "technical_visit",
  "technical-visit-refrigerated.pdf": "technical_visit",
  "atp-certificate.pdf": "technical_visit",
  "company-registration-ice.pdf": "company_registration",
  "company-registration-if.pdf": "company_registration",
  "insurance-goods.pdf": "insurance",
  "other-document.pdf": "other",
  "truck-photo-front.jpg": "other",
  "truck-photo-back.jpg": "other",
  "truck-photo-left.jpg": "other",
  "truck-photo-right.jpg": "other",
  "gps-proof.pdf": "other",
  "kbis.pdf": "other",
  "cnss.pdf": "other",
};

const truckTypes = ["Refrigerated", "Curtainsider", "Container truck", "Tanker truck"] as const;
const cargoTypes = ["Steel & metal", "Construction materials", "General cargo", "Wood & furniture", "Food & produce", "Refrigerated goods"] as const;
const shipmentStatuses = ["requested", "accepted", "in_transit", "delivered", "cancelled"] as const;
const carrierDocumentRequirementNotes = [
  "Company registration: RC, ICE and IF, each uploaded separately.",
  "Goods transport authorization (agrément transport de marchandises).",
  "For every truck: registration card and technical inspection. Refrigerated trucks also need an ATP certificate.",
  "Professional liability insurance (RC Pro) and goods insurance under 1M MAD.",
  "For every driver: CIN and driving license C or EC, uploaded under the same driver name.",
  "For every truck: four photos (front, rear and both sides) plus GPS installation proof.",
  "Kbis extract dated within the last 3 months and CNSS certificate.",
] as const;
const pricingFieldKeys = [
  "diesel_price_mad", "flatbed_consumption_l_per_100km", "curtainsider_consumption_l_per_100km",
  "box_truck_consumption_l_per_100km", "refrigerated_consumption_l_per_100km", "driver_cost_per_hour_mad",
  "vehicle_cost_per_km_mad", "loading_cost_mad", "carrier_margin_percent",
  "platform_fee_percent", "road_distance_factor", "average_speed_kmh",
] as const;

function initials(value: string) {
  return value.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join("").toUpperCase() || "SF";
}

function dateLabel(value: string) {
  if (!value) return t("Not set");
  return new Date(`${value.slice(0, 10)}T12:00:00`).toLocaleDateString(currentLocale(), { day: "numeric", month: "short", year: "numeric" });
}

function localTodayString() {
  const date = new Date();
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
}

function statusLabel(value: string) {
  const labels: Record<string, string> = {
    requested: "Matching", payment_pending: "Awaiting payment", accepted: "Booked", confirmed: "Booked", in_transit: "In transit",
    delivered: "Delivered", cancelled: "Cancelled", pending: "Pending", countered: "Counter offer",
    declined: "Declined", approved: "Approved", rejected: "Rejected", not_required: "Not required",
    available: "Available", paused: "Paused", paid: "Paid", failed: "Failed", expired: "Expired", creating: "Preparing payment",
  };
  return t(labels[value] ?? value);
}

function StatusTag({ value }: { value: string }) {
  return <span className={`market-status market-status-${value.replaceAll("_", "-")}`}>{statusLabel(value)}</span>;
}

function PageTitle({ kicker, title, description, action }: { kicker: string; title: string; description: string; action?: ReactNode }) {
  return <section className="welcome-row page-heading"><div><div className="eyebrow">{t(kicker)}</div><h1>{t(title)}</h1><p>{t(description)}</p></div>{action}</section>;
}

function Metric({ label, value, detail, icon: Icon }: { label: string; value: ReactNode; detail: string; icon: typeof Truck }) {
  return <article className="metric-card"><div className="metric-top"><span>{t(label)}</span><span className="metric-icon metric-icon-teal"><Icon size={17} /></span></div><div className="metric-value">{value}</div><div className="metric-caption">{t(detail)}</div></article>;
}

function AdminOverviewMetric({ label, value, detail, icon: Icon }: { label: string; value: ReactNode; detail: string; icon: typeof Truck }) {
  return <article className="admin-overview-metric">
    <div className="admin-overview-metric-top"><span>{t(label)}</span><span className="admin-overview-metric-icon"><Icon size={18} /></span></div>
    <div className="admin-overview-metric-value">{value}</div>
    <small>{t(detail)}</small>
  </article>;
}

function AdminPaymentsChart({ payments }: { payments: BookingPaymentRow[] }) {
  const year = new Date().getFullYear();
  const monthlyTotals = Array.from({ length: 12 }, () => 0);
  for (const payment of payments) {
    if (payment.status !== "paid" || !payment.paid_at) continue;
    const paidAt = new Date(payment.paid_at);
    if (Number.isNaN(paidAt.getTime()) || paidAt.getFullYear() !== year) continue;
    monthlyTotals[paidAt.getMonth()] += Number(payment.amount_mad) || 0;
  }
  const highestMonth = Math.max(...monthlyTotals);
  const chartStep = highestMonth > 0 ? 10 ** Math.floor(Math.log10(highestMonth)) : 1;
  const chartMaximum = highestMonth > 0 ? Math.ceil(highestMonth / chartStep) * chartStep : 1;
  const plot = { left: 76, right: 980, top: 24, bottom: 226 };
  const points = monthlyTotals.map((amount, index) => ({
    x: plot.left + index * ((plot.right - plot.left) / (monthlyTotals.length - 1)),
    y: plot.bottom - (amount / chartMaximum) * (plot.bottom - plot.top),
  }));
  const linePath = points.map((point, index) => `${index === 0 ? "M" : "L"} ${point.x} ${point.y}`).join(" ");
  const areaPath = `${linePath} L ${plot.right} ${plot.bottom} L ${plot.left} ${plot.bottom} Z`;
  const axisFormatter = new Intl.NumberFormat(currentLocale(), { notation: "compact", maximumFractionDigits: 1 });
  const monthFormatter = new Intl.DateTimeFormat(currentLocale(), { month: "short" });

  return <section className="panel admin-overview-chart">
    <header className="admin-overview-chart-heading">
      <div><h2>{t("Paid booking volume by month")}</h2><p>{t("ChariPay bookings grouped by payment date; this is not Siftli commission revenue.")}</p></div>
      <span className="admin-overview-chart-year">{year}</span>
    </header>
    <div className="admin-overview-chart-plot">
      <svg className="admin-payments-chart" viewBox="0 0 1000 275" role="img" aria-label={`${t("Paid booking volume by month")} ${year}`}>
        <defs><linearGradient id="admin-payment-area" x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stopColor="#0b8278" stopOpacity=".2" /><stop offset="100%" stopColor="#0b8278" stopOpacity="0" /></linearGradient></defs>
        {[0, 0.25, 0.5, 0.75, 1].map((fraction) => {
          const y = plot.bottom - fraction * (plot.bottom - plot.top);
          return <g key={fraction}><line className="admin-chart-gridline" x1={plot.left} x2={plot.right} y1={y} y2={y} /><text className="admin-chart-axis-label" x={plot.left - 12} y={y + 4} textAnchor="end">{axisFormatter.format(chartMaximum * fraction)}</text></g>;
        })}
        <path className="admin-chart-area" d={areaPath} />
        <path className="admin-chart-line" d={linePath} />
        {monthlyTotals.map((_, index) => <text key={index} className={`admin-chart-month-label ${index % 2 ? "admin-chart-month-label-compact" : ""}`} x={points[index].x} y="258" textAnchor="middle">{monthFormatter.format(new Date(year, index, 1))}</text>)}
      </svg>
      {!monthlyTotals.some(Boolean) && <p className="admin-overview-chart-empty">{t("No paid booking volume recorded this year.")}</p>}
    </div>
  </section>;
}

export function MarketplaceWorkspace({ role, activePage, onNavigate, onBackToMarketplace }: {
  role: AccountRole;
  activePage: WorkspacePage;
  onNavigate: (page: WorkspacePage) => void;
  onBackToMarketplace: () => void;
}) {
  const { language } = useLanguage();
  const [profile, setProfile] = useState<Profile | null>(null);
  const [trucks, setTrucks] = useState<TruckRow[]>([]);
  const [carrierTrips, setCarrierTrips] = useState<CarrierTripRow[]>([]);
  const [shipments, setShipments] = useState<ShipmentRow[]>([]);
  const [offers, setOffers] = useState<OfferRow[]>([]);
  const [bookings, setBookings] = useState<BookingRow[]>([]);
  const [bookingReviews, setBookingReviews] = useState<BookingReviewRow[]>([]);
  const [ratingSummaries, setRatingSummaries] = useState<Record<string, RatingSummary>>({});
  const [bookingPayments, setBookingPayments] = useState<BookingPaymentRow[]>([]);
  const [documents, setDocuments] = useState<CarrierDocument[]>([]);
  const [carrierProfiles, setCarrierProfiles] = useState<AdminProfile[]>([]);
  const [pricing, setPricing] = useState<PricingParameters>(defaultPricingParameters);
  const [loading, setLoading] = useState(true);
  const [carrierRealtimeConnected, setCarrierRealtimeConnected] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [pageError, setPageErrorState] = useState("");
  const [pageErrorPage, setPageErrorPage] = useState<WorkspacePage | "workspace">(activePage);
  const [reloadKey, setReloadKey] = useState(0);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [newTruckOpen, setNewTruckOpen] = useState(false);
  const [offerTarget, setOfferTarget] = useState<string | null>(null);
  const [counterTarget, setCounterTarget] = useState<string | null>(null);
  const [counterPrice, setCounterPrice] = useState("");
  const [docFile, setDocFile] = useState<File | null>(null);
  const [docType, setDocType] = useState<CarrierDocumentType>("company_registration");
  const [docDetail, setDocDetail] = useState("rc");
  const [docTruckId, setDocTruckId] = useState("");
  const [docDriverName, setDocDriverName] = useState("");
  const [docIssueDate, setDocIssueDate] = useState("");
  const [documentViewer, setDocumentViewer] = useState<{ document: CarrierDocument; url: string | null; loading: boolean } | null>(null);
  const [profileSaved, setProfileSaved] = useState(false);
  const [statusFilter, setStatusFilter] = useState("all");
  const [query, setQuery] = useState("");
  const [offerShipmentId, setOfferShipmentId] = useState<string | null>(null);
  const [pricingDraft, setPricingDraft] = useState<Record<string, string>>({});
  const translatedToday = new Date().toLocaleDateString(currentLocale(), { weekday: "long", day: "numeric", month: "long", year: "numeric" });

  function setPageError(message: string, scope: WorkspacePage | "workspace" = activePage) {
    const providerErrorPrefixes = [
      "Some workspace data could not be loaded:",
      "Shipment request was not saved:",
      "Offer was not saved:",
      "Offer update failed:",
      "Counter offer update failed:",
      "Trip status was not updated:",
      "Review was not saved:",
      "Truck was not saved:",
      "Carrier trip was not saved:",
      "Carrier trip was not updated:",
      "ADM vehicle class was not updated:",
      "Availability was not updated:",
      "Truck was not removed:",
      "Document upload failed:",
      "Document record failed:",
      "Carrier review failed:",
      "Document review failed:",
      "Shipment update failed:",
      "Profile was not saved:",
      "Pricing parameters were not saved:",
    ];
    const displayMessage = providerErrorPrefixes.some((prefix) => message.startsWith(prefix))
      ? "We couldn't complete this action. Please try again."
      : message;
    setPageErrorState(displayMessage);
    if (message) setPageErrorPage(scope);
  }

  useEffect(() => {
    const documentUrl = documentViewer?.url;
    return () => { if (documentUrl?.startsWith("blob:")) URL.revokeObjectURL(documentUrl); };
  }, [documentViewer?.url]);

  function navigateToPage(page: WorkspacePage) {
    if (page === "offers") setOfferShipmentId(null);
    setPageError("");
    setNotice("");
    setMobileNavOpen(false);
    onNavigate(page);
  }

  function navigateToShipmentOffers(shipmentId: string) {
    setOfferShipmentId(shipmentId);
    setPageError("");
    setNotice("");
    setMobileNavOpen(false);
    onNavigate("offers");
  }

  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      setPageError("");
      if (!isSupabaseConfigured()) {
        if (active) { setPageError("Supabase is not configured for this deployment.", "workspace"); setLoading(false); }
        return;
      }
      const supabase = createClient();
      const { data: auth, error: authError } = await supabase.auth.getUser();
      if (authError || !auth.user) {
        if (active) { setPageError("Sign in to open your Siftli workspace.", "workspace"); setLoading(false); }
        return;
      }
      const { data: account, error: profileError } = await supabase.from("profiles").select("id,role,full_name,company_name,phone,verification_status").eq("id", auth.user.id).maybeSingle();
      if (profileError || !account) {
        if (active) { setPageError("Your Siftli profile could not be loaded. Contact support if the issue continues.", "workspace"); setLoading(false); }
        return;
      }
      const accountWithEmail = { ...account, email: auth.user.email ?? "" } as Profile;
      if (account.role !== role) {
        if (active) { setProfile(accountWithEmail); setPageError("This session does not have access to this workspace. Sign out and choose the matching account.", "workspace"); setLoading(false); }
        return;
      }
      const [truckResult, tripResult, shipmentResult, offerResult, bookingResult, documentResult, pricingResult, profileResult, paymentResult] = await Promise.all([
        role === "admin" ? supabase.from("trucks").select("*").order("created_at", { ascending: false }) : supabase.from("trucks").select("*").eq("carrier_id", auth.user.id).order("created_at", { ascending: false }),
        role === "carrier" ? supabase.from("carrier_trips").select("*").eq("carrier_id", auth.user.id).order("departure_date", { ascending: true }) : Promise.resolve({ data: [], error: null }),
        supabase.from("shipments").select("*,shipper:profiles!shipments_shipper_id_fkey(company_name)").order("created_at", { ascending: false }),
        supabase.from("carrier_offers").select("*,shipment:shipments!carrier_offers_shipment_id_fkey(origin,destination,cargo_type,pickup_date,frequency,frequency_days,weight_tonnes,groupage_allowed),truck:trucks!carrier_offers_truck_id_fkey(label,vehicle_type),carrier:profiles!carrier_offers_carrier_id_fkey(company_name),trip:carrier_trips!carrier_offers_trip_id_fkey(stop_cities,departure_date)").order("created_at", { ascending: false }),
        supabase.from("bookings").select("*,shipment:shipments!bookings_shipment_id_fkey(origin,destination,cargo_type,pickup_date,frequency,frequency_days,weight_tonnes,groupage_allowed),truck:trucks!bookings_truck_id_fkey(label,vehicle_type),carrier:profiles!bookings_carrier_id_fkey(company_name),shipper:profiles!bookings_shipper_id_fkey(company_name),trip:carrier_trips!bookings_trip_id_fkey(stop_cities,departure_date)").order("created_at", { ascending: false }),
        role === "admin" ? supabase.from("carrier_documents").select("*,carrier:profiles!carrier_documents_carrier_id_fkey(company_name,full_name)").order("created_at", { ascending: false }) : supabase.from("carrier_documents").select("*").eq("carrier_id", auth.user.id).order("created_at", { ascending: false }),
        supabase.from("pricing_parameters").select("*").eq("id", 1).maybeSingle(),
        role === "admin" ? supabase.from("profiles").select("id,role,full_name,company_name,phone,verification_status").eq("role", "carrier").order("created_at", { ascending: false }) : Promise.resolve({ data: null, error: null }),
        role === "shipper" || role === "admin" ? supabase.from("booking_payments").select("id,booking_id,amount_mad,status,checkout_url,expires_at,paid_at,created_at").order("created_at", { ascending: false }) : Promise.resolve({ data: [], error: null }),
      ]);
      if (!active) return;
      const firstError = [truckResult, tripResult, shipmentResult, offerResult, bookingResult, documentResult, pricingResult, profileResult, paymentResult].find((item) => item.error)?.error;
      if (firstError) setPageError(`Some workspace data could not be loaded: ${firstError.message}`, "workspace");
      const loadedShipments = (shipmentResult.data ?? []) as ShipmentRow[];
      const loadedOffers = (offerResult.data ?? []) as OfferRow[];
      const loadedBookings = (bookingResult.data ?? []) as BookingRow[];
      const loadedTrips = (tripResult.data ?? []) as CarrierTripRow[];
      const ratingProfileIds = [...new Set([
        accountWithEmail.id,
        ...loadedOffers.map((offer) => offer.carrier_id),
        ...loadedShipments.map((shipment) => shipment.shipper_id),
        ...loadedBookings.flatMap((booking) => [booking.shipper_id, booking.carrier_id]),
      ])];
      const [reviewResult, ratingResult] = role === "admin" ? [{ data: [], error: null }, { data: [], error: null }] : await Promise.all([
        supabase.from("booking_reviews").select("id,booking_id,reviewer_id,reviewee_id,rating,comment,is_demo,created_at").or(`reviewer_id.eq.${auth.user.id},reviewee_id.eq.${auth.user.id}`).order("created_at", { ascending: false }),
        supabase.rpc("get_profile_review_summaries", { p_profile_ids: ratingProfileIds }),
      ]);
      if (!active) return;
      if (reviewResult.error) setPageError(`Some workspace data could not be loaded: ${reviewResult.error.message}`, "workspace");
      setProfile(accountWithEmail);
      const loadedTrucks = (truckResult.data ?? []) as TruckRow[];
      setTrucks(loadedTrucks);
      setCarrierTrips(loadedTrips);
      setShipments(loadedShipments);
      setOffers(loadedOffers);
      setBookings(loadedBookings);
      setBookingReviews((reviewResult.data ?? []) as BookingReviewRow[]);
      setRatingSummaries(Object.fromEntries(((ratingResult.data ?? []) as { profile_id: string; average_rating: number; review_count: number }[]).map((item) => [item.profile_id, { average: Number(item.average_rating) || 0, count: Number(item.review_count) || 0 }])));
      setBookingPayments((paymentResult.data ?? []) as BookingPaymentRow[]);
      const loadedDocuments = (documentResult.data ?? []) as CarrierDocument[];
      setDocuments(loadedDocuments.map((document) => ({
        ...document,
        truck_label: loadedTrucks.find((truck) => truck.id === document.truck_id)?.label,
      })));
      setCarrierProfiles((profileResult.data ?? []) as AdminProfile[]);
      if (pricingResult.data) {
        const currentPricing = sanitizePricingParameters(pricingResult.data as PricingParameters);
        setPricing(currentPricing);
        setPricingDraft(Object.fromEntries(pricingFieldKeys.map((key) => [key, String(currentPricing[key])])));
      }
      setLoading(false);
    }
    void load();
    return () => { active = false; };
  }, [role, reloadKey]);

  useEffect(() => {
    if (role !== "carrier" || activePage !== "overview" || !profile?.id || !isSupabaseConfigured()) {
      setCarrierRealtimeConnected(false);
      return;
    }

    const supabase = createClient();
    let active = true;
    let subscribed = false;
    const refreshOpenShipments = async () => {
      const { data, error } = await supabase
        .from("shipments")
        .select("*,shipper:profiles!shipments_shipper_id_fkey(company_name)")
        .order("created_at", { ascending: false });
      if (active && !error) setShipments((data ?? []) as ShipmentRow[]);
    };
    const channel = supabase
      .channel(`carrier-overview-shipments-${profile.id}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "shipments" }, () => {
        void refreshOpenShipments();
      })
      .subscribe((status) => {
        subscribed = status === "SUBSCRIBED";
        if (active) setCarrierRealtimeConnected(subscribed);
      });
    const fallbackTimer = window.setInterval(() => {
      if (!subscribed) void refreshOpenShipments();
    }, 45_000);

    return () => {
      active = false;
      window.clearInterval(fallbackTimer);
      void supabase.removeChannel(channel);
    };
  }, [role, activePage, profile?.id]);

  useEffect(() => {
    const url = new URL(window.location.href);
    const paymentResult = url.searchParams.get("payment");
    if (paymentResult !== "return" && paymentResult !== "declined") return;
    setNotice(paymentResult === "return"
      ? "Payment is being confirmed by ChariPay. Refresh this page if the status is still pending."
      : "Payment was not completed. You can start a new attempt.");
    setReloadKey((key) => key + 1);
    url.searchParams.delete("payment");
    url.searchParams.delete("bookingId");
    window.history.replaceState({}, "", `${url.pathname}${url.search}${url.hash}`);
  }, []);

  const myShipments = useMemo(() => role === "shipper" ? shipments.filter((shipment) => shipment.shipper_id === profile?.id) : shipments, [role, shipments, profile?.id]);
  const myOffers = useMemo(() => role === "carrier" ? offers.filter((offer) => offer.carrier_id === profile?.id) : offers, [role, offers, profile?.id]);
  const pendingOffers = offers.filter((offer) => offer.status === "pending"
    && myShipments.some((shipment) => shipment.id === offer.shipment_id && shipment.status === "requested"));
  const completedBookings = bookings.filter((booking) => booking.status === "delivered");
  const activeBookings = bookings.filter((booking) => booking.status === "confirmed" || booking.status === "in_transit");
  const pendingCarriers = carrierProfiles.filter((carrier) => carrier.verification_status === "pending");
  const roleLabel = role === "shipper" ? "Shipper" : role === "carrier" ? "Carrier" : "Admin";
  const company = profile?.company_name || (role === "admin" ? "Siftli Operations" : t("Your company"));
  const person = profile?.full_name || t("Account owner");

  const pageItems: PageItem[] = role === "shipper" ? [
    { id: "overview", label: "Requests", icon: LayoutDashboard }, { id: "shipments", label: "Shipments", icon: Package },
    { id: "offers", label: "Carrier offers", icon: FileText }, { id: "reviews", label: "Reviews", icon: Star }, { id: "profile", label: "Company profile", icon: Building2 },
  ] : role === "carrier" ? [
    { id: "overview", label: "Overview", icon: LayoutDashboard }, { id: "loads", label: "Load board", icon: Package },
    { id: "offers", label: "Offers & bookings", icon: FileText }, { id: "reviews", label: "Reviews", icon: Star }, { id: "fleet", label: "Fleet & availability", icon: Truck },
    { id: "documents", label: "Documents", icon: FileCheck2 }, { id: "earnings", label: "Earnings", icon: Wallet }, { id: "profile", label: "Company profile", icon: Building2 },
  ] : [
    { id: "overview", label: "Overview", icon: LayoutDashboard }, { id: "carriers", label: "Carriers", icon: Truck },
    { id: "operations", label: "Shipments & offers", icon: Package }, { id: "pricing", label: "Pricing settings", icon: Wallet },
  ];

  function ping(message: string) {
    setNotice(message);
    window.setTimeout(() => setNotice(""), 4800);
  }

  async function saveShipment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    setPageError("");
    const values = new FormData(event.currentTarget);
    const origin = String(values.get("origin") ?? "").trim();
    const destination = String(values.get("destination") ?? "").trim();
    const weight = Number(values.get("weight") ?? 0);
    const pickupDate = String(values.get("pickupDate") ?? "");
    const cargo = String(values.get("cargo") ?? "General cargo");
    const vehicleType = String(values.get("vehicleType") ?? "Container truck");
    const groupageAllowed = values.get("groupageAllowed") === "on";
    const submittedFrequency = String(values.get("frequency") ?? "once");
    const frequencyDays = [...new Set(values.getAll("frequencyDays").map(Number))].sort((first, second) => first - second);
    if (!Number.isFinite(weight) || weight <= 0 || weight > 100 || !pickupDate) { setPageError("Enter a valid cargo weight and pickup date."); return; }
    if (!isShipmentFrequency(submittedFrequency)) { setPageError(t("Choose a valid shipment frequency.")); return; }
    const frequencyError = shipmentFrequencyError(submittedFrequency, frequencyDays);
    if (frequencyError) { setPageError(frequencyError); return; }
    setBusy(true);
    let routeEstimate;
    try {
      routeEstimate = await fetchRouteEstimate(origin, destination);
    } catch {
      setBusy(false);
      setPageError("TomTom could not calculate this truck route. Try again in a moment.");
      return;
    }
    const distanceKm = routeEstimate.distanceKm;
    const defaultAdmToll = await fetchAdmTollQuote(origin, destination, 3, distanceKm).catch(() => null);
    const estimate = calculateTransportPrice(distanceKm, vehicleType as (typeof truckTypes)[number] | "Any compatible truck", pricing, weight, defaultAdmToll, routeEstimate.durationHours);
    if (!Number.isSafeInteger(estimate.recommendedPriceMad) || estimate.recommendedPriceMad <= 0) {
      setBusy(false);
      setPageError("The route estimate is unavailable. Check the pricing settings and try again.");
      return;
    }
    const { error } = await createClient().from("shipments").insert({
      origin, destination, cargo_type: cargo, pickup_date: pickupDate, weight_tonnes: weight,
      frequency: submittedFrequency, frequency_days: frequencyDays,
      vehicle_type: vehicleType, groupage_allowed: groupageAllowed,
      indicative_price_mad: estimate.recommendedPriceMad, distance_km: distanceKm,
      selected_truck_id: null, selected_carrier_name: null, selected_truck_label: null,
    });
    setBusy(false);
    if (error) { setPageError(`Shipment request was not saved: ${error.message}`); return; }
    form.reset();
    setReloadKey((key) => key + 1);
    navigateToPage("shipments");
    ping("Shipment request created. Verified carriers can now send an offer.");
  }

  async function sendCarrierOffer(event: FormEvent<HTMLFormElement>, shipment: ShipmentRow, truck: TruckRow, lane: TripLane | null) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    const price = Number(values.get("price") ?? 0);
    const groupageCompatibilityConfirmed = values.get("groupageCompatibilityConfirmed") === "on";
    if (!Number.isInteger(price) || price < 1) { setPageError("Enter a valid offer in MAD."); return; }
    if (lane && shipment.groupage_allowed && !groupageCompatibilityConfirmed) { setPageError(t("Confirm that the cargo can share the truck on this segment.")); return; }
    setBusy(true);
    const { error } = await createClient().from("carrier_offers").insert({
      shipment_id: shipment.id, carrier_id: profile?.id, truck_id: truck.id,
      trip_id: lane?.trip.id ?? null,
      pickup_stop_index: lane?.pickupStopIndex ?? null,
      delivery_stop_index: lane?.deliveryStopIndex ?? null,
      groupage_compatibility_confirmed: groupageCompatibilityConfirmed,
      offered_price_mad: price, note: String(values.get("note") ?? "").trim(),
    });
    setBusy(false);
    if (error) { setPageError(error.message.includes("duplicate") ? "Your company has already sent an offer for this shipment." : `Offer was not saved: ${error.message}`); return; }
    setOfferTarget(null);
    setReloadKey((key) => key + 1);
    ping("Your offer was sent to the shipper.");
  }

  async function respondToOffer(offer: OfferRow, action: "accept" | "decline" | "counter") {
    const payload: { p_offer_id: string; p_action: string; p_counter_price_mad?: number | null } = { p_offer_id: offer.id, p_action: action, p_counter_price_mad: null };
    if (action === "counter") {
      const amount = Number(counterPrice);
      if (!Number.isInteger(amount) || amount <= 0) { setPageError("Enter a positive counter price in MAD."); return; }
      payload.p_counter_price_mad = amount;
    }
    setBusy(true);
    const { data: bookingId, error } = await createClient().rpc("respond_to_carrier_offer", payload);
    setBusy(false);
    if (error) { setPageError(`Offer update failed: ${error.message}`); return; }
    setCounterTarget(null);
    setReloadKey((key) => key + 1);
    if (action === "accept") {
      if (typeof bookingId !== "string") { setPageError("The offer was selected, but its payment selection could not be loaded. Refresh the page."); return; }
      document.getElementById("selected-offers")?.scrollIntoView({ behavior: "smooth", block: "start" });
      ping("Offer selected. Pay from the selected offers section.");
      return;
    }
    ping(action === "counter" ? "Your counter offer was sent." : "Offer declined.");
  }

  async function respondToCounter(offer: OfferRow, accept: boolean) {
    setBusy(true);
    const { error } = await createClient().rpc("respond_to_carrier_counter", { p_offer_id: offer.id, p_accept: accept });
    setBusy(false);
    if (error) { setPageError(`Counter offer update failed: ${error.message}`); return; }
    setReloadKey((key) => key + 1);
    ping(accept ? "Counter offer accepted. Pay to reserve the shipment." : "Counter offer declined.");
  }

  async function cancelBookingSelection(booking: BookingRow) {
    setBusy(true);
    const { error } = await createClient().rpc("cancel_booking_selection", { p_booking_id: booking.id });
    setBusy(false);
    if (error) { setPageError(`Offer selection could not be changed: ${error.message}`); return; }
    setReloadKey((key) => key + 1);
    ping("Offer selection cancelled. Choose another offer before paying.");
  }

  async function updateTrip(booking: BookingRow, status: "in_transit" | "delivered") {
    setBusy(true);
    const { error } = await createClient().rpc("update_booking_status", { p_booking_id: booking.id, p_status: status });
    setBusy(false);
    if (error) { setPageError(`Trip status was not updated: ${error.message}`); return; }
    setReloadKey((key) => key + 1);
    ping(status === "delivered" ? "Trip marked delivered." : "Trip marked in transit.");
  }

  async function submitBookingReview(bookingId: string, rating: number, comment: string) {
    if (!Number.isInteger(rating) || rating < 1 || rating > 5) return;
    setBusy(true);
    const { error } = await createClient().rpc("submit_booking_review", {
      p_booking_id: bookingId,
      p_rating: rating,
      p_comment: comment.trim(),
    });
    setBusy(false);
    if (error) { setPageError(`Review was not saved: ${error.message}`); return; }
    setReloadKey((key) => key + 1);
    ping("Review submitted.");
  }

  async function startBookingPayment(booking: BookingRow) {
    setBusy(true);
    setPageError("");
    try {
      const response = await fetch("/api/payments/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ bookingId: booking.id, language }),
      });
      const result = await response.json() as { checkoutUrl?: string; alreadyPaid?: boolean; error?: string };
      if (result.alreadyPaid) {
        setNotice(t("Payment complete"));
        setReloadKey((key) => key + 1);
        setBusy(false);
        return;
      }
      if (!response.ok || !result.checkoutUrl) {
        setPageError("ChariPay could not start this payment. Please try again.");
        setBusy(false);
        return;
      }
      window.location.assign(result.checkoutUrl);
    } catch {
      setPageError("ChariPay could not start this payment. Please try again.");
      setBusy(false);
    }
  }

  async function addTruck(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(event.currentTarget);
    const cargo = String(values.get("cargoTypes") ?? "General cargo").split(",").map((value) => {
      const trimmed = value.trim();
      return cargoTypes.find((item) => t(item).toLocaleLowerCase() === trimmed.toLocaleLowerCase()) ?? trimmed;
    }).filter(Boolean);
    const destinations = String(values.get("destinations") ?? "").split(",").map((value) => {
      const trimmed = value.trim();
      return cityNames.find((city) => t(city).toLocaleLowerCase() === trimmed.toLocaleLowerCase()) ?? canonicalCity(trimmed) ?? trimmed;
    }).filter(Boolean);
    setBusy(true);
    const { error } = await createClient().from("trucks").insert({
      carrier_id: profile?.id, label: String(values.get("label") ?? "").trim(),
      vehicle_type: String(values.get("vehicleType") ?? "Container truck"),
      adm_class: Number(values.get("admClass")),
      capacity_tonnes: Number(values.get("capacity") ?? 0), home_city: String(values.get("homeCity") ?? "").trim(),
      destination_cities: destinations, cargo_types: cargo,
      available_from: String(values.get("availableFrom") ?? new Date().toISOString().slice(0, 10)), is_available: true,
    });
    setBusy(false);
    if (error) { setPageError(`Truck was not saved: ${error.message}`); return; }
    form.reset();
    setNewTruckOpen(false);
    setReloadKey((key) => key + 1);
    ping("Truck added to your fleet.");
  }

  async function addCarrierTrip(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    const truckId = String(values.get("truckId") ?? "");
    const departureDate = String(values.get("departureDate") ?? "");
    const stopCities = values.getAll("stopCity").map((value) => String(value));
    const normalizedStops = stopCities.map(cityKey);
    if (!trucks.some((truck) => truck.id === truckId && truck.is_available)) {
      setPageError("Choose an available truck for this planned trip.");
      return;
    }
    if (!departureDate || departureDate < localTodayString() || stopCities.length < 2 || stopCities.length > 20
      || normalizedStops.some((city) => !city) || new Set(normalizedStops).size !== normalizedStops.length) {
      setPageError("A trip needs a future date and 2 to 20 different Moroccan cities in route order.");
      return;
    }
    setBusy(true);
    const { error } = await createClient().from("carrier_trips").insert({
      carrier_id: profile?.id, truck_id: truckId, departure_date: departureDate, stop_cities: stopCities,
    });
    setBusy(false);
    if (error) { setPageError(`Carrier trip was not saved: ${error.message}`); return; }
    form.reset();
    setReloadKey((key) => key + 1);
    ping("Planned route saved. Compatible groupage requests can now match its stops.");
  }

  async function closeCarrierTrip(trip: CarrierTripRow) {
    const { error } = await createClient().from("carrier_trips").update({ status: "closed" }).eq("id", trip.id);
    if (error) { setPageError(`Carrier trip was not updated: ${error.message}`); return; }
    setReloadKey((key) => key + 1);
    ping("Planned route closed to new offers.");
  }

  async function updateTruckAdmClass(truck: TruckRow, value: string) {
    const admClass = value ? Number(value) : 3;
    const { error } = await createClient().from("trucks").update({ adm_class: admClass }).eq("id", truck.id);
    if (error) { setPageError(`ADM vehicle class was not updated: ${error.message}`); return; }
    setReloadKey((key) => key + 1);
    ping("ADM vehicle class saved.");
  }

  async function toggleTruck(truck: TruckRow) {
    const { error } = await createClient().from("trucks").update({ is_available: !truck.is_available }).eq("id", truck.id);
    if (error) { setPageError(`Availability was not updated: ${error.message}`); return; }
    setReloadKey((key) => key + 1);
  }

  async function removeTruck(truck: TruckRow) {
    const { error } = await createClient().from("trucks").delete().eq("id", truck.id);
    if (error) { setPageError(`Truck was not removed: ${error.message}`); return; }
    setReloadKey((key) => key + 1);
    ping("Truck removed.");
  }

  async function uploadDocument(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    if (!docFile || !profile) { setPageError("Choose a PDF, JPG or PNG document first."); return; }
    if (docFile.size > 15 * 1024 * 1024) { setPageError("Documents must be smaller than 15 MB."); return; }
    const needsTruck = carrierDocumentNeedsTruck(docType, docDetail);
    const needsDriver = carrierDocumentNeedsDriver(docType);
    const needsIssueDate = carrierDocumentNeedsIssueDate(docType, docDetail);
    const issueDate = String(new FormData(form).get("documentIssuedAt") ?? "");
    if (needsTruck && !docTruckId) { setPageError("Choose the truck this document belongs to."); return; }
    if (needsDriver && docDriverName.trim().length < 2) { setPageError("Enter the driver's full name."); return; }
    if (needsIssueDate) {
      const issuedAt = issueDate ? new Date(`${issueDate}T00:00:00`) : null;
      const earliestAllowed = new Date();
      earliestAllowed.setMonth(earliestAllowed.getMonth() - 3);
      earliestAllowed.setHours(0, 0, 0, 0);
      const latestAllowed = new Date();
      latestAllowed.setHours(23, 59, 59, 999);
      if (!issuedAt || Number.isNaN(issuedAt.getTime()) || issuedAt < earliestAllowed || issuedAt > latestAllowed) {
        setPageError("The Kbis extract must be dated within the last three months.");
        return;
      }
    }
    const supabase = createClient();
    const path = `${profile.id}/${crypto.randomUUID()}_${docFile.name.replace(/[^\w.-]/g, "_")}`;
    setBusy(true);
    const { error: uploadError } = await supabase.storage.from("carrier-documents").upload(path, docFile, { contentType: docFile.type, upsert: false });
    if (uploadError) { setBusy(false); setPageError(`Document upload failed: ${uploadError.message}`); return; }
    const { error } = await supabase.from("carrier_documents").insert({
      carrier_id: profile.id,
      document_type: docType,
      document_detail: docDetail,
      truck_id: needsTruck ? docTruckId : null,
      driver_name: needsDriver ? docDriverName.trim() : "",
      document_issued_at: needsIssueDate ? issueDate : null,
      storage_path: path,
    });
    if (error) {
      await supabase.storage.from("carrier-documents").remove([path]);
      setBusy(false);
      setPageError(`Document record failed: ${error.message}`);
      return;
    }
    setBusy(false);
    setDocFile(null);
    setDocDriverName("");
    setDocIssueDate("");
    form.reset();
    setReloadKey((key) => key + 1);
    ping("Document uploaded for operations review.");
  }

  async function openDocument(document: CarrierDocument) {
    setPageError("");
    setDocumentViewer({ document, url: null, loading: true });
    const fileName = document.storage_path.split("/").pop() ?? "";
    const demoType = document.storage_path.includes("demo-seed/") ? demoDocumentPreviews[fileName] ?? "other" : undefined;
    const { data, error } = await createClient().storage.from("carrier-documents").download(document.storage_path);
    if (!error && data) {
      setDocumentViewer({ document, url: URL.createObjectURL(data), loading: false });
      return;
    }
    if (demoType) {
      setDocumentViewer({ document, url: `/demo-document-preview.html?type=${encodeURIComponent(demoType)}`, loading: false });
      return;
    }
    setDocumentViewer(null);
    setPageError("Could not open this private document.");
  }

  async function reviewCarrier(carrier: AdminProfile, status: "approved" | "rejected" | "pending") {
    setBusy(true);
    const { error } = await createClient().rpc("admin_review_carrier", { p_carrier_id: carrier.id, p_status: status });
    setBusy(false);
    if (error) {
      setPageError(error.message.includes("Carrier documents are incomplete")
        ? "Approval requires every required file to be uploaded and approved first."
        : `Carrier review failed: ${error.message}`);
      return;
    }
    setReloadKey((key) => key + 1);
    ping(status === "approved" ? "Carrier verified. Their available trucks can now appear publicly." : status === "rejected" ? "Carrier verification rejected." : "Carrier returned to pending review.");
  }

  async function reviewDocument(document: CarrierDocument, status: "approved" | "rejected") {
    const { error } = await createClient().rpc("admin_review_carrier_document", { p_document_id: document.id, p_status: status, p_notes: "" });
    if (error) { setPageError(`Document review failed: ${error.message}`); return; }
    setReloadKey((key) => key + 1);
  }

  async function updateAdminShipment(shipment: ShipmentRow, status: string) {
    const { error } = await createClient().rpc("admin_update_shipment_status", { p_shipment_id: shipment.id, p_status: status, p_details: "Updated in operations workspace" });
    if (error) { setPageError(`Shipment update failed: ${error.message}`); return; }
    setReloadKey((key) => key + 1);
  }

  async function saveCompany(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!profile) return;
    const values = new FormData(event.currentTarget);
    setBusy(true);
    const { error } = await createClient().from("profiles").update({
      full_name: String(values.get("fullName") ?? "").trim(),
      company_name: String(values.get("companyName") ?? "").trim(),
      phone: String(values.get("phone") ?? "").trim(),
    }).eq("id", profile.id);
    setBusy(false);
    if (error) { setPageError(`Profile was not saved: ${error.message}`); return; }
    setProfileSaved(true);
    setReloadKey((key) => key + 1);
    ping("Company profile saved.");
  }

  async function savePricing(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const config: Record<string, number> = {
      ...Object.fromEntries(pricingFieldKeys.map((key) => [key, Number(pricingDraft[key])])),
      toll_reserve_per_km_mad: pricing.toll_reserve_per_km_mad,
    };
    if (Object.values(config).some((value) => !Number.isFinite(value))) { setPageError("Enter a valid number in every pricing field."); return; }
    if (config.diesel_price_mad <= 0 || config.flatbed_consumption_l_per_100km <= 0 || config.curtainsider_consumption_l_per_100km <= 0 || config.box_truck_consumption_l_per_100km <= 0 || config.refrigerated_consumption_l_per_100km <= 0 || config.carrier_margin_percent >= 90 || config.platform_fee_percent > 100) {
      setPageError("Diesel and fuel consumption must be positive; carrier margin must be below 90% and platform fee at most 100%.");
      return;
    }
    setBusy(true);
    const { error } = await createClient().rpc("admin_update_pricing_parameters", { p_parameters: config });
    setBusy(false);
    if (error) { setPageError(`Pricing parameters were not saved: ${error.message}`); return; }
    setReloadKey((key) => key + 1);
    ping("Pricing model saved. New estimates will use these parameters.");
  }

  async function signOut() {
    await createClient().auth.signOut();
    onBackToMarketplace();
  }

  const directCompatibleTrucksFor = (shipment: ShipmentRow) => trucks.filter((truck) => {
    if (!truckSupportsShipment(truck, shipment)) return false;
    if (cityKey(truck.home_city) !== cityKey(shipment.origin)) return false;
    if (truck.destination_cities.length && !truck.destination_cities.some((city) => cityKey(city) === cityKey(shipment.destination))) return false;
    return !bookings.some((booking) => booking.truck_id === truck.id
      && activeCapacityBookingStatuses.has(booking.status)
      && booking.shipment?.pickup_date === shipment.pickup_date);
  });
  const tripLanesFor = (shipment: ShipmentRow) => carrierTrips.flatMap((trip) => {
    const truck = trucks.find((item) => item.id === trip.truck_id);
    const lane = tripLaneForShipment(trip, truck, shipment, bookings);
    return lane ? [lane] : [];
  });
  const carrierMissingDocuments = role === "carrier" && profile
    ? missingCarrierDocumentRequirements(trucks.filter((truck) => truck.carrier_id === profile.id), documents)
    : [];
  const carrierCanReceiveLoads = role !== "carrier"
    || (profile?.verification_status === "approved" && carrierMissingDocuments.length === 0);
  const matchingShipments = carrierCanReceiveLoads
    ? shipments.filter((shipment) => shipment.status === "requested"
      && (directCompatibleTrucksFor(shipment).length > 0 || tripLanesFor(shipment).length > 0)
      && !offers.some((offer) => offer.shipment_id === shipment.id && offer.carrier_id === profile?.id))
    : [];
  const filteredShipments = myShipments.filter((shipment) => {
    const matchesQuery = !query || `${shipment.id} ${shipment.origin} ${shipment.destination} ${shipment.cargo_type}`.toLowerCase().includes(query.toLowerCase());
    return matchesQuery && (statusFilter === "all" || shipment.status === statusFilter);
  });
  return (
    <div className="dashboard-shell functional-workspace" id={`workspace-${role}`} data-language={language}>
      <aside className={`sidebar ${mobileNavOpen ? "sidebar-open" : ""}`}>
        <div className="sidebar-brand-row"><button className="brand-lockup functional-brand" type="button" onClick={onBackToMarketplace}><img className="brand-mark" src="/brand/siftli-mark.svg" alt="" /><span className="brand-copy"><strong className="brand-name">{t("siftli")}</strong><span className="brand-descriptor">{t("FREIGHT, IN MOTION")}</span></span></button><button className="icon-button mobile-close" aria-label={t("Close navigation")} onClick={() => setMobileNavOpen(false)}><X size={18} /></button></div>
        <div className="functional-account"><span className={`company-monogram company-monogram-${role}`}>{initials(company)}</span><span className="workspace-copy"><strong>{t(company)}</strong><small>{t(roleLabel)} {t("workspace")}</small></span></div>
        <div className="nav-label">{t("WORKSPACE")}</div>
        <nav className="side-nav" aria-label={`${t(roleLabel)} ${t("Navigation")}`}>{pageItems.map(({ id, label, icon: Icon }) => <button className={`nav-item nav-button ${activePage === id ? "nav-item-active" : ""}`} key={id} type="button" aria-current={activePage === id ? "page" : undefined} onClick={() => navigateToPage(id)}><Icon size={17} />{t(label)}{id === "loads" && role === "carrier" && <span className="nav-count">{matchingShipments.length}</span>}{id === "offers" && role === "shipper" && <span className="nav-count">{pendingOffers.filter((offer) => myShipments.some((shipment) => shipment.id === offer.shipment_id)).length}</span>}</button>)}</nav>
        <div className="sidebar-spacer" />
        <div className="sidebar-help-card"><div className="help-icon"><CircleHelp size={17} /></div><strong>{t("Need a hand?")}</strong><p>{t("Contact Siftli operations if you need help with your account.")}</p><a href="mailto:demo@example.com">{t("Contact support")} <ArrowRight size={13} /></a></div>
        <div className="sidebar-profile"><div className="avatar">{initials(person)}</div><span className="profile-copy"><strong>{person}</strong><small>{t(roleLabel)} {t("account")}</small></span><button type="button" className="functional-signout" onClick={signOut} aria-label={t("Sign out")}><X size={15} /></button></div>
      </aside>
      {mobileNavOpen && <button className="sidebar-scrim" aria-label={t("Close navigation")} onClick={() => setMobileNavOpen(false)} />}
      <main className="dashboard-main">
        <header className="topbar"><button className="icon-button mobile-menu" aria-label={t("Open navigation")} onClick={() => setMobileNavOpen(true)}><span className="mobile-menu-bars">☰</span></button><div className="breadcrumb"><span>{t(roleLabel)}</span><span className="breadcrumb-slash">/</span><strong>{t(pageItems.find((item) => item.id === activePage)?.label ?? "Overview")}</strong></div><div className="topbar-actions"><span className="today-label"><CalendarDays size={15} /> {translatedToday}</span><button className="icon-button functional-refresh" type="button" aria-label={t("Refresh workspace data")} title={t("Refresh workspace data")} disabled={loading || busy} onClick={() => setReloadKey((key) => key + 1)}><RefreshCw size={16} /></button><LanguageToggle /><span className="topbar-avatar">{initials(person)}</span></div></header>
        <div className="dashboard-content functional-content">
          {loading && <div className="functional-empty"><span className="empty-icon"><CircleHelp size={19} /></span><strong>{t("Loading your workspace…")}</strong></div>}
          {!loading && pageError && (pageErrorPage === "workspace" || pageErrorPage === activePage) && <div className="functional-alert" role="alert"><CircleHelp size={16} />{t(pageError)}{pageError.includes("Sign in") && <Button variant="secondary" onClick={onBackToMarketplace}>{t("Back to Siftli")}</Button>}</div>}
          {!loading && profile && (!pageError || (pageErrorPage !== "workspace" && pageErrorPage !== activePage)) && <>
            {role === "shipper" && <ShipperPages activePage={activePage} onNavigate={navigateToPage} onViewOffersForShipment={navigateToShipmentOffers} offerShipmentId={offerShipmentId} profile={profile} shipments={myShipments} offers={offers.filter((offer) => myShipments.some((shipment) => shipment.id === offer.shipment_id))} bookings={bookings.filter((booking) => booking.shipper_id === profile.id)} bookingPayments={bookingPayments} bookingReviews={bookingReviews} ratingSummaries={ratingSummaries} onSubmitReview={submitBookingReview} onStartPayment={startBookingPayment} onCancelSelection={cancelBookingSelection} pricing={pricing} filteredShipments={filteredShipments} query={query} setQuery={setQuery} statusFilter={statusFilter} setStatusFilter={setStatusFilter} onCreateShipment={saveShipment} onRespond={respondToOffer} counterTarget={counterTarget} setCounterTarget={setCounterTarget} counterPrice={counterPrice} setCounterPrice={setCounterPrice} busy={busy} onSaveProfile={saveCompany} profileSaved={profileSaved} />}
            {role === "carrier" && <CarrierPages activePage={activePage} profile={profile} trucks={trucks.filter((truck) => truck.carrier_id === profile.id)} trips={carrierTrips} loads={matchingShipments} offers={myOffers} bookings={bookings.filter((booking) => booking.carrier_id === profile.id)} bookingReviews={bookingReviews} ratingSummaries={ratingSummaries} onSubmitReview={submitBookingReview} documents={documents} pricing={pricing} busy={busy} realtimeConnected={carrierRealtimeConnected} onNavigate={navigateToPage} offerTarget={offerTarget} setOfferTarget={setOfferTarget} onSendOffer={sendCarrierOffer} onRespondCounter={respondToCounter} onUpdateTrip={updateTrip} onAddTruck={addTruck} onAddCarrierTrip={addCarrierTrip} onCloseCarrierTrip={closeCarrierTrip} onSetTruckAdmClass={updateTruckAdmClass} newTruckOpen={newTruckOpen} setNewTruckOpen={setNewTruckOpen} onToggleTruck={toggleTruck} onRemoveTruck={removeTruck} docFile={docFile} setDocFile={setDocFile} docType={docType} setDocType={setDocType} docDetail={docDetail} setDocDetail={setDocDetail} docTruckId={docTruckId} setDocTruckId={setDocTruckId} docDriverName={docDriverName} setDocDriverName={setDocDriverName} docIssueDate={docIssueDate} setDocIssueDate={setDocIssueDate} onUploadDocument={uploadDocument} onSaveProfile={saveCompany} profileSaved={profileSaved} />}
            {role === "admin" && <AdminPages activePage={activePage} pendingCarriers={pendingCarriers} carriers={carrierProfiles} trucks={trucks} documents={documents} shipments={shipments} offers={offers} bookings={bookings} bookingPayments={bookingPayments} pricing={pricing} pricingDraft={pricingDraft} setPricingDraft={setPricingDraft} busy={busy} onReviewCarrier={reviewCarrier} onOpenDocument={openDocument} onReviewDocument={reviewDocument} onUpdateShipment={updateAdminShipment} onSavePricing={savePricing} />}
          </>}
        </div>
      </main>
      {notice && <div className="toast-message" role="status"><span><Check size={15} /></span>{t(notice)}</div>}
      {documentViewer && <div className="auth-overlay document-viewer-overlay" onMouseDown={(event) => { if (event.target === event.currentTarget) setDocumentViewer(null); }}>
        <section className="document-viewer-dialog" role="dialog" aria-modal="true" aria-labelledby="document-viewer-title">
          <header className="document-viewer-header">
            <div><small>{t("Private carrier document")}</small><h2 id="document-viewer-title">{t(carrierDocumentTypeLabel(documentViewer.document.document_type))} · {t(carrierDocumentDetailLabel(documentViewer.document.document_type, documentViewer.document.document_detail))}</h2></div>
            <button className="icon-button" type="button" aria-label={t("Close document preview")} onClick={() => setDocumentViewer(null)}><X size={18} /></button>
          </header>
          <div className="document-viewer-content">
            {documentViewer.loading && <p role="status">{t("Loading private document…")}</p>}
            {!documentViewer.loading && documentViewer.url && (documentViewer.document.storage_path.toLowerCase().endsWith(".jpg") || documentViewer.document.storage_path.toLowerCase().endsWith(".jpeg") || documentViewer.document.storage_path.toLowerCase().endsWith(".png")
              ? <img src={documentViewer.url} alt={t("Private carrier document")} />
              : <iframe src={documentViewer.url} title={t("Private carrier document")} />)}
          </div>
          <footer className="document-viewer-footer">{documentViewer.document.storage_path.includes("demo-seed/") && t("Fictional demo document — not valid proof.")}</footer>
        </section>
      </div>}
    </div>
  );
}

function ShipperPages(props: {
  activePage: string; onNavigate: (page: WorkspacePage) => void; onViewOffersForShipment: (shipmentId: string) => void; offerShipmentId: string | null; profile: Profile; shipments: ShipmentRow[]; offers: OfferRow[]; bookings: BookingRow[]; bookingPayments: BookingPaymentRow[]; bookingReviews: BookingReviewRow[]; ratingSummaries: Record<string, RatingSummary>; onSubmitReview: (bookingId: string, rating: number, comment: string) => void; onStartPayment: (booking: BookingRow) => void; pricing: PricingParameters; filteredShipments: ShipmentRow[];
  query: string; setQuery: (value: string) => void; statusFilter: string; setStatusFilter: (value: string) => void;
  onCreateShipment: (event: FormEvent<HTMLFormElement>) => void; onRespond: (offer: OfferRow, action: "accept" | "decline" | "counter") => void;
  counterTarget: string | null; setCounterTarget: (value: string | null) => void; counterPrice: string; setCounterPrice: (value: string) => void; busy: boolean;
  onCancelSelection: (booking: BookingRow) => void;
  onSaveProfile: (event: FormEvent<HTMLFormElement>) => void; profileSaved: boolean;
}) {
  const { activePage, shipments, offers, bookings, profile } = props;
  const focusedShipment = shipments.find((shipment) => shipment.id === props.offerShipmentId) ?? null;
  const paymentPendingBookings = bookings.filter((booking) => booking.status === "payment_pending");
  const scopedPaymentBookings = props.offerShipmentId
    ? paymentPendingBookings.filter((booking) => booking.shipment_id === props.offerShipmentId)
    : paymentPendingBookings;
  const selectedOfferIds = new Set(paymentPendingBookings.map((booking) => booking.offer_id));
  const selectedShipmentIds = new Set(paymentPendingBookings.map((booking) => booking.shipment_id));
  const activeShipmentIds = new Set(shipments.filter((shipment) => shipment.status === "requested").map((shipment) => shipment.id));
  const openOffers = offers.filter((offer) => activeShipmentIds.has(offer.shipment_id)
    && (offer.status === "pending" || offer.status === "countered")
    && !selectedOfferIds.has(offer.id));
  const offersToDisplay = props.offerShipmentId
    ? offers.filter((offer) => offer.shipment_id === props.offerShipmentId && !selectedOfferIds.has(offer.id))
    : openOffers;
  const groupedOffers = new Map<string, OfferRow[]>();
  for (const offer of offersToDisplay) groupedOffers.set(offer.shipment_id, [...(groupedOffers.get(offer.shipment_id) ?? []), offer]);
  const groupedPayments = new Map<string, BookingRow[]>();
  for (const booking of scopedPaymentBookings) groupedPayments.set(booking.shipment_id, [...(groupedPayments.get(booking.shipment_id) ?? []), booking]);
  const offerCountByShipment = offers.reduce<Record<string, number>>((counts, offer) => {
    counts[offer.shipment_id] = (counts[offer.shipment_id] ?? 0) + 1;
    return counts;
  }, {});
  const pendingOfferCount = openOffers.filter((offer) => offer.status === "pending").length;
  const confirmed = bookings.filter((booking) => booking.status === "confirmed" || booking.status === "in_transit");
  return <>
    {activePage === "reviews" && <>
      <PageTitle kicker="SHIPPER WORKSPACE" title="Reviews" description="Rate carriers after delivery and see feedback on your company." />
      {bookings.some((booking) => booking.status === "delivered") && <section className="panel functional-panel"><PanelHeader title="Rate your carriers" description="Leave a star rating and a comment after each delivered shipment." />{bookings.filter((booking) => booking.status === "delivered").map((booking) => <BookingReviewPanel key={booking.id} booking={booking} reviewerId={profile.id} reviews={props.bookingReviews} summaries={props.ratingSummaries} onSubmit={props.onSubmitReview} busy={props.busy} />)}</section>}
      <AccountReviewsPanel profileId={profile.id} reviews={props.bookingReviews} bookings={bookings} summaries={props.ratingSummaries} />
    </>}
    {activePage === "overview" && <>
      <section className="shipper-request-section" id="quick-shipment"><ShipmentForm onSubmit={props.onCreateShipment} busy={props.busy} pricing={props.pricing} /></section>
    </>}
    {activePage === "shipments" && <>
      <PageTitle kicker="SHIPPER WORKSPACE" title={t("Good to see you, {name}", { name: profile.full_name || profile.company_name })} description="Create shipment requests, review carrier offers and track confirmed trips." action={<Button onClick={() => props.onNavigate("overview")}><Plus size={16} />{t("New shipment")}</Button>} />
      <div className="metrics-grid"><Metric label="Open shipments" value={shipments.filter((item) => item.status === "requested").length} detail="Waiting for carrier offers" icon={Package} /><Metric label="Offers to review" value={pendingOfferCount} detail="Carrier quotes needing a decision" icon={FileText} /><Metric label="Confirmed trips" value={confirmed.length} detail="Bookings linked to your company" icon={Truck} /><Metric label="Completed freight" value={`${bookings.filter((item) => item.status === "delivered").reduce((sum, item) => sum + item.accepted_price_mad, 0).toLocaleString(currentLocale())} MAD`} detail="Delivered booking value" icon={Wallet} /></div>
      <section className="panel functional-panel"><PanelHeader title="Your shipments" description="Search your requests, check carrier responses and follow each trip." /><ShipmentToolbar query={props.query} setQuery={props.setQuery} status={props.statusFilter} setStatus={props.setStatusFilter} /><ShipmentTable shipments={props.filteredShipments} showCompany={false} offerCountByShipment={offerCountByShipment} onViewOffers={props.onViewOffersForShipment} /><div className="functional-panel-foot"><span>{props.filteredShipments.length} {t("shipments shown")}</span><button type="button" onClick={() => props.onNavigate("overview")}>{t("Create shipment")} <ArrowRight size={13} /></button></div></section>
    </>}
    {activePage === "offers" && <>
      <PageTitle kicker="SHIPPER WORKSPACE" title="Carrier offers" description="Compare quotes from verified carriers and accept, decline or counter." />
      <section className="panel functional-panel" id="selected-offers">
        <PanelHeader title="Selected offers awaiting payment" description="Select one offer per shipment. You can select offers for different shipments and pay them here with ChariPay; each request stays open until payment is confirmed." />
        {groupedPayments.size ? <div className="shipment-offer-groups">{[...groupedPayments].map(([shipmentId, shipmentBookings]) => { const shipment = shipments.find((item) => item.id === shipmentId); return <section className="shipment-offer-group" key={shipmentId}><div className="shipment-offer-group-heading"><div><strong>{shipment ? `${shipmentReference(shipment.id)} · ${shipmentRouteLabel(shipment)}` : t("Shipment unavailable")}</strong>{shipment && <small>{shipmentDetailsLabel(shipment)}</small>}</div><span className="count-badge">{shipmentBookings.length}</span></div><div className="functional-list">{shipmentBookings.map((booking) => <BookingPaymentCard key={booking.id} booking={booking} payment={props.bookingPayments.find((payment) => payment.booking_id === booking.id)} onPay={() => props.onStartPayment(booking)} onCancel={() => props.onCancelSelection(booking)} busy={props.busy} />)}</div></section>; })}</div> : <EmptyState title="No offers selected for payment" detail="Offers you select will appear here until payment is confirmed." />}
      </section>
      <section className="panel functional-panel">
        <PanelHeader title={focusedShipment ? "Offers for this shipment" : "Offers for your shipments"} description={focusedShipment ? `${shipmentReference(focusedShipment.id)} · ${shipmentRouteLabel(focusedShipment)}` : "Offers are grouped by shipment request."} action={focusedShipment ? <Button variant="secondary" onClick={() => props.onNavigate("offers")}>{t("View all offers")}</Button> : <span className="count-badge">{pendingOfferCount}</span>} />
        {groupedOffers.size ? <div className="shipment-offer-groups">{[...groupedOffers].map(([shipmentId, shipmentOffers]) => { const shipment = shipments.find((item) => item.id === shipmentId); const canRespondToOffers = shipment?.status === "requested"; return <section className="shipment-offer-group" key={shipmentId}><div className="shipment-offer-group-heading"><div><strong>{shipment ? `${shipmentReference(shipment.id)} · ${shipmentRouteLabel(shipment)}` : t("Shipment unavailable")}</strong>{shipment && <small>{shipmentDetailsLabel(shipment)} · {shipmentFrequencyLabel(shipment.frequency, shipment.frequency_days)}</small>}</div><span className="count-badge">{shipmentOffers.length}</span></div><div className="functional-list">{shipmentOffers.map((offer) => <article className="functional-card" key={offer.id}>
          <div className="functional-card-main">
            <strong>{offer.carrier?.company_name || t("Carrier")}</strong>
            <span>{shipmentRouteLabel(offer.shipment)}</span>
            <small>{shipmentDetailsLabel(offer.shipment)} · {offer.truck?.label ?? t("Truck unavailable")} · {offer.shipment ? shipmentFrequencyLabel(offer.shipment.frequency, offer.shipment.frequency_days) : t("Schedule unavailable")}</small>
            {offer.trip_id && <small className="groupage-status">{t("Planned truck segment")}: {bookingSegmentLabel(offer.trip?.stop_cities, offer.pickup_stop_index, offer.delivery_stop_index)}</small>}
            <StatusTag value={offer.status} />
            {offer.note && <p>{offer.note}</p>}
          </div>
          <div className="functional-card-price">
            <strong>{(offer.counter_price_mad ?? offer.offered_price_mad).toLocaleString(currentLocale())} <small>MAD</small></strong>
            {offer.status === "pending" && canRespondToOffers && <div className="functional-actions">
              <Button disabled={props.busy || selectedShipmentIds.has(offer.shipment_id)} onClick={() => props.onRespond(offer, "accept")}>{t("Choose")}</Button>
              <Button variant="secondary" disabled={props.busy} onClick={() => { props.setCounterTarget(props.counterTarget === offer.id ? null : offer.id); props.setCounterPrice(String(offer.offered_price_mad)); }}>{t("Counter")}</Button>
              <button className="text-action text-action-danger" disabled={props.busy} onClick={() => props.onRespond(offer, "decline")}>{t("Decline")}</button>
            </div>}
            {props.counterTarget === offer.id && canRespondToOffers && <form className="functional-counter" onSubmit={(event) => { event.preventDefault(); props.onRespond(offer, "counter"); }}>
              <label>{t("Your counter price (MAD)")}<input type="number" min="1" required value={props.counterPrice} onChange={(event) => props.setCounterPrice(event.target.value)} /></label>
              <Button disabled={props.busy}>{t("Send counter")}</Button>
            </form>}
          </div>
        </article>)}</div></section>; })}</div> : <EmptyState title={props.offerShipmentId ? "No offers for this shipment" : "No offers on active requests"} detail={props.offerShipmentId ? "No carrier has sent an offer for this shipment." : "Offers will appear here when a carrier responds to a request that is still open."} />}
      </section>
    </>}
    {activePage === "profile" && <><PageTitle kicker="SHIPPER WORKSPACE" title="Company profile" description="Update the contact details for your shipper account." /><form className="panel functional-panel functional-profile-form" onSubmit={props.onSaveProfile}><PanelHeader title="Account details" description="Changes are saved to your Supabase profile." /><ProfileForm profile={profile} /><div className="functional-save-row"><Button disabled={props.busy}>{t("Save profile")}</Button>{props.profileSaved && <span>{t("Profile saved")}</span>}</div></form></>}
  </>;
}

function CarrierOverview({ loads, trucks, trips, bookings, realtimeConnected, onBrowseLoads, onMakeOffer }: {
  loads: ShipmentRow[];
  trucks: TruckRow[];
  trips: CarrierTripRow[];
  bookings: BookingRow[];
  realtimeConnected: boolean;
  onBrowseLoads: () => void;
  onMakeOffer: (shipmentId: string) => void;
}) {
  const { language } = useLanguage();
  const [selectedId, setSelectedId] = useState<string | null>(loads[0]?.id ?? null);
  const [roadRoute, setRoadRoute] = useState<FreightMapRoute | null>(null);
  const [mapStatus, setMapStatus] = useState<"loading" | "ready" | "error" | "unavailable" | "empty">("empty");
  const selected = loads.find((shipment) => shipment.id === selectedId) ?? loads[0] ?? null;
  const routeEstimate = useRouteEstimate(selected?.origin ?? "", selected?.destination ?? "", Boolean(selected));

  useEffect(() => {
    if (selectedId && loads.some((shipment) => shipment.id === selectedId)) return;
    setSelectedId(loads[0]?.id ?? null);
  }, [loads, selectedId]);

  useEffect(() => {
    if (!selected) {
      setRoadRoute(null);
      setMapStatus("empty");
      return;
    }
    let active = true;
    const controller = new AbortController();
    setRoadRoute(null);
    setMapStatus("loading");
    void fetch("/api/road-routes", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        routes: [{ origin: selected.origin, destination: selected.destination }],
        shipmentId: selected.id,
      }),
      signal: controller.signal,
    }).then(async (response) => {
      const result = await response.json() as { configured?: boolean; routes?: { origin: string; destination: string; coordinates: FreightMapRoute["coordinates"] }[] };
      if (!response.ok) throw new Error("Road route request failed.");
      if (!active) return;
      const route = result.routes?.find((item) => item.coordinates.length >= 2);
      if (route) {
        setRoadRoute({ id: selected.id, origin: route.origin, destination: route.destination, truckCount: 1, coordinates: route.coordinates });
        setMapStatus("ready");
      } else {
        setMapStatus(result.configured === false ? "unavailable" : "error");
      }
    }).catch(() => {
      if (active) setMapStatus("error");
    });
    return () => {
      active = false;
      controller.abort();
    };
  }, [selected?.id, selected?.origin, selected?.destination]);

  const selectedLane = selected
    ? trips.flatMap((trip) => {
      const lane = tripLaneForShipment(trip, trucks.find((truck) => truck.id === trip.truck_id), selected, bookings);
      return lane ? [lane] : [];
    })[0] ?? null
    : null;
  const selectedTruck = selectedLane?.truck ?? (selected ? trucks.find((truck) => {
    if (!truck.is_available || !truckSupportsShipment(truck, selected) || cityKey(truck.home_city) !== cityKey(selected.origin)) return false;
    if (truck.destination_cities.length && !truck.destination_cities.some((city) => cityKey(city) === cityKey(selected.destination))) return false;
    return !bookings.some((booking) => booking.truck_id === truck.id
      && activeCapacityBookingStatuses.has(booking.status)
      && booking.shipment?.pickup_date === selected.pickup_date);
  }) ?? null : null);
  const mapRoutes = selected && roadRoute?.id === selected.id ? [roadRoute] : [];
  const routeLabel = useCallback(() => selected ? `${t(selected.origin)} → ${t(selected.destination)}` : t("Selected road route"), [selected?.id, selected?.origin, selected?.destination, language]);
  const estimatedDelivery = selected && routeEstimate.route
    ? (() => {
      const date = new Date(`${selected.pickup_date}T09:00:00`);
      date.setTime(date.getTime() + routeEstimate.route.durationHours * 60 * 60 * 1000);
      return date.toLocaleDateString(currentLocale(), { weekday: "short", day: "numeric", month: "short" });
    })()
    : null;

  return <>
    <div className="carrier-overview-grid">
      <section className="panel carrier-live-requests" aria-label={t("Live shipment requests")}>
        <header className="carrier-live-heading">
          <div><span className="eyebrow">{t("LIVE LOAD BOARD")}</span><h2>{t("Live requests")}</h2><p>{t("Requests that match your fleet and route plans.")}</p></div>
          <span className="carrier-live-count">{loads.length}</span>
        </header>
        <div className={`carrier-live-connection ${realtimeConnected ? "carrier-live-connection-on" : "carrier-live-connection-fallback"}`} role="status">
          <i aria-hidden="true" /><span>{t(realtimeConnected ? "Connected live" : "Auto-refreshing")}</span>
          {!realtimeConnected && <small>{t("Every 45 seconds")}</small>}
        </div>
        <div className="carrier-request-list" role="group" aria-label={t("Select a request to see its route")}>
          {loads.map((shipment) => <button
            key={shipment.id}
            type="button"
            aria-pressed={shipment.id === selected?.id}
            className={`carrier-request-option${shipment.id === selected?.id ? " carrier-request-option-selected" : ""}`}
            onClick={() => setSelectedId(shipment.id)}
          >
            <span className="carrier-request-ref">{shipmentReference(shipment.id)}</span>
            <strong className="carrier-request-route">{t(shipment.origin)} <ArrowRight size={13} aria-hidden="true" /> {t(shipment.destination)}</strong>
            <span className="carrier-request-meta">{t(shipment.cargo_type)} · {shipment.weight_tonnes.toLocaleString(currentLocale())} {t("tonnes")}</span>
            <span className="carrier-request-footer"><span>{dateLabel(shipment.pickup_date)}</span><strong>{shipment.indicative_price_mad.toLocaleString(currentLocale())} <small>MAD</small></strong></span>
            {shipment.groupage_allowed && <span className="carrier-request-groupage">{t("Groupage allowed")}</span>}
          </button>)}
          {!loads.length && <div className="carrier-requests-empty"><Package size={23} /><strong>{t("No matching requests right now")}</strong><p>{t("Matching open requests will appear here as soon as your fleet and availability fit.")}</p></div>}
        </div>
        <button className="carrier-live-browse" type="button" onClick={onBrowseLoads}>{t("Open all matching requests")} <ArrowRight size={14} /></button>
      </section>

      <section className="panel carrier-route-panel" aria-label={t("Selected shipment route")}>
        <header className="carrier-route-heading">
          <div>
            <span className="eyebrow">{t("SHIPMENT ROUTE")}</span>
            {selected ? <><h2>{t(selected.origin)} <ArrowRight size={20} aria-hidden="true" /> {t(selected.destination)}</h2><p>{routeEstimate.route ? `${routeEstimate.route.distanceKm.toLocaleString(currentLocale())} ${t("km")} · ${formatRouteDuration(routeEstimate.route.durationHours, currentLocale())}` : `${t("Pickup")}: ${dateLabel(selected.pickup_date)}`}</p></> : <><h2>{t("Morocco route map")}</h2><p>{t("Choose a request to display its road route on the map.")}</p></>}
          </div>
          {selected && <span className="carrier-route-date"><CalendarDays size={14} />{dateLabel(selected.pickup_date)}</span>}
        </header>
        <div className="carrier-route-content">
          <div className="map-frame-wrap carrier-overview-map-frame">
            <FreightMap routes={mapRoutes} routeLabel={routeLabel} label={t("Selected shipment road map", undefined, language)} zoomInLabel={t("Zoom in", undefined, language)} zoomOutLabel={t("Zoom out", undefined, language)} routeAttributionLabel={t("Route calculation by", undefined, language)} focusRoute />
            {mapStatus !== "ready" && <div className="carrier-map-state" role={mapStatus === "error" ? "alert" : "status"}>
              {mapStatus === "loading" && <><span className="carrier-map-spinner" />{t("Loading the road route…")}</>}
              {mapStatus === "error" && <><Route size={17} />{t("Road route could not be loaded. Select the request again to retry.")}</>}
              {mapStatus === "unavailable" && <><Route size={17} />{t("Road routing is not configured for this deployment.")}</>}
              {mapStatus === "empty" && <><MapPin size={17} />{t("Select a request to see its road route.")}</>}
            </div>}
          </div>
          <aside className="carrier-route-analysis">
            <div className="carrier-route-analysis-title"><span className="carrier-route-analysis-icon"><Route size={17} /></span><div><span className="eyebrow">{t("ROUTE ANALYSIS")}</span><h3>{t("Selected request")}</h3></div></div>
            {selected ? <>
              <span className="carrier-route-request-id">{shipmentReference(selected.id)}</span>
              <div className="carrier-route-facts">
                <div><span>{t("Cargo")}</span><strong>{t(selected.cargo_type)}</strong></div>
                <div><span>{t("Weight")}</span><strong>{selected.weight_tonnes.toLocaleString(currentLocale())} {t("tonnes")}</strong></div>
                <div><span>{t("Pickup")}</span><strong>{dateLabel(selected.pickup_date)}</strong></div>
                <div><span>{t("Distance")}</span><strong>{routeEstimate.route ? `${routeEstimate.route.distanceKm.toLocaleString(currentLocale())} ${t("km")}` : routeEstimate.loading ? t("Calculating…") : t("Unavailable")}</strong></div>
                <div><span>{t("Estimated duration")}</span><strong>{routeEstimate.route ? formatRouteDuration(routeEstimate.route.durationHours, currentLocale()) : routeEstimate.loading ? t("Calculating…") : t("Unavailable")}</strong></div>
                <div><span>{t("Compatible truck")}</span><strong>{selectedTruck ? selectedTruck.label : t("Match pending")}</strong></div>
              </div>
              {selectedLane && <p className="carrier-route-segment">{t("Planned route segment")}: {selectedLane.trip.stop_cities.slice(selectedLane.pickupStopIndex - 1, selectedLane.deliveryStopIndex).map((city) => t(city)).join(" → ")}</p>}
              <div className="carrier-route-price"><span>{t("Shipper indicative price")}</span><strong>{selected.indicative_price_mad.toLocaleString(currentLocale())} <small>MAD</small></strong></div>
              <Button className="carrier-route-offer" onClick={() => onMakeOffer(selected.id)}><FileText size={15} />{t("Make an offer")}</Button>
            </> : <div className="carrier-route-analysis-empty"><p>{t("Select a compatible request to inspect its cargo, truck match, distance and duration.")}</p></div>}
          </aside>
        </div>
        <footer className="carrier-route-note"><MapPin size={14} /><span>{t("The road line follows the mapped route. Delivery time is an estimate; trucks are not GPS-tracked live.")}</span></footer>
      </section>
    </div>

    <section className="panel carrier-delivery-timeline">
      <PanelHeader title="Delivery timeline" description="Estimated milestones for the selected request. Actual progress starts after a carrier offer is accepted." />
      {selected ? <div className="carrier-timeline" aria-label={t("Estimated delivery timeline")}>
        <article className="carrier-timeline-step carrier-timeline-step-complete"><span className="carrier-timeline-icon"><Package size={16} /></span><div><strong>{t("Request available")}</strong><small>{dateLabel(selected.created_at)}</small></div></article>
        <span className="carrier-timeline-connector" aria-hidden="true" />
        <article className="carrier-timeline-step"><span className="carrier-timeline-icon"><MapPin size={16} /></span><div><strong>{t("Pickup planned")}</strong><small>{dateLabel(selected.pickup_date)} · {t(selected.origin)}</small></div></article>
        <span className="carrier-timeline-connector" aria-hidden="true" />
        <article className="carrier-timeline-step"><span className="carrier-timeline-icon"><Truck size={16} /></span><div><strong>{t("On the road")}</strong><small>{routeEstimate.route ? formatRouteDuration(routeEstimate.route.durationHours, currentLocale()) : routeEstimate.loading ? t("Calculating route duration…") : t("Duration unavailable")}</small></div></article>
        <span className="carrier-timeline-connector" aria-hidden="true" />
        <article className="carrier-timeline-step"><span className="carrier-timeline-icon"><Check size={16} /></span><div><strong>{t("Delivery estimate")}</strong><small>{estimatedDelivery ?? t("Estimate pending")}{estimatedDelivery && ` · ${t(selected.destination)}`}</small></div></article>
      </div> : <EmptyState title="Select a request" detail="Select a live shipment request to see its pickup, route duration and estimated delivery." />}
      <div className="carrier-timeline-note"><CircleHelp size={14} /><span>{t("Estimates use the current route and traffic data. Conditions can change before the pickup date.")}</span></div>
    </section>
  </>;
}

function CarrierPages(props: {
  activePage: string; profile: Profile; trucks: TruckRow[]; trips: CarrierTripRow[]; loads: ShipmentRow[]; offers: OfferRow[]; bookings: BookingRow[]; bookingReviews: BookingReviewRow[]; ratingSummaries: Record<string, RatingSummary>; onSubmitReview: (bookingId: string, rating: number, comment: string) => void; documents: CarrierDocument[]; pricing: PricingParameters; busy: boolean; realtimeConnected: boolean;
  onNavigate: (page: WorkspacePage) => void;
  offerTarget: string | null; setOfferTarget: (value: string | null) => void; onSendOffer: (event: FormEvent<HTMLFormElement>, shipment: ShipmentRow, truck: TruckRow, lane: TripLane | null) => void;
  onRespondCounter: (offer: OfferRow, accept: boolean) => void; onUpdateTrip: (booking: BookingRow, status: "in_transit" | "delivered") => void;
  onAddTruck: (event: FormEvent<HTMLFormElement>) => void; onAddCarrierTrip: (event: FormEvent<HTMLFormElement>) => void; onCloseCarrierTrip: (trip: CarrierTripRow) => void; onSetTruckAdmClass: (truck: TruckRow, value: string) => void; newTruckOpen: boolean; setNewTruckOpen: (value: boolean) => void; onToggleTruck: (truck: TruckRow) => void; onRemoveTruck: (truck: TruckRow) => void;
  docFile: File | null; setDocFile: (file: File | null) => void; docType: CarrierDocumentType; setDocType: (value: CarrierDocumentType) => void;
  docDetail: string; setDocDetail: (value: string) => void; docTruckId: string; setDocTruckId: (value: string) => void;
  docDriverName: string; setDocDriverName: (value: string) => void; docIssueDate: string; setDocIssueDate: (value: string) => void;
  onUploadDocument: (event: FormEvent<HTMLFormElement>) => void;
  onSaveProfile: (event: FormEvent<HTMLFormElement>) => void; profileSaved: boolean;
}) {
  const { profile, trucks, trips, loads, offers, bookings, documents, activePage } = props;
  const completed = bookings.filter((booking) => booking.status === "delivered");
  const verification = profile.verification_status;
  const missingDocuments = missingCarrierDocumentRequirements(trucks, documents);
  const actionableLoads = verification === "approved" && missingDocuments.length === 0 ? loads : [];
  const selectedDocumentTruck = trucks.find((truck) => truck.id === props.docTruckId);
  const documentDetails = getCarrierDocumentDetails(props.docType, selectedDocumentTruck?.vehicle_type);
  const needsTruck = carrierDocumentNeedsTruck(props.docType, props.docDetail);
  const needsDriver = carrierDocumentNeedsDriver(props.docType);
  const needsIssueDate = carrierDocumentNeedsIssueDate(props.docType, props.docDetail);
  const earliestKbisDate = new Date();
  earliestKbisDate.setMonth(earliestKbisDate.getMonth() - 3);
  const earliestKbisInputDate = new Date(earliestKbisDate.getTime() - earliestKbisDate.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
  const todayInputDate = localTodayString();
  const setDocumentType = (type: CarrierDocumentType) => {
    props.setDocType(type);
    props.setDocDetail(getCarrierDocumentDetails(type)[0]?.value ?? "");
    props.setDocTruckId("");
    props.setDocDriverName("");
    props.setDocIssueDate("");
  };
  return <>
    {activePage === "reviews" && <>
      <PageTitle kicker="CARRIER WORKSPACE" title="Reviews" description="Rate shippers after completed trips and see feedback on your company." />
      {completed.length > 0 && <section className="panel functional-panel"><PanelHeader title="Rate your shippers" description="Leave a star rating and a comment after each delivered shipment." />{completed.map((booking) => <BookingReviewPanel key={booking.id} booking={booking} reviewerId={profile.id} reviews={props.bookingReviews} summaries={props.ratingSummaries} onSubmit={props.onSubmitReview} busy={props.busy} />)}</section>}
      <AccountReviewsPanel profileId={profile.id} reviews={props.bookingReviews} bookings={bookings} summaries={props.ratingSummaries} />
    </>}
    {activePage === "overview" && <>
      {(verification !== "approved" || missingDocuments.length > 0) && <div className={`verification-banner verification-${verification}`}><ShieldCheck size={17} /><span><strong>{t(verification === "approved" ? "Carrier documents need attention" : verification === "rejected" ? "Verification needs an update" : "Carrier verification pending")}</strong><small>{t(verification === "approved" ? "Approved carrier has incomplete required documents: {count} checks need approval." : "Upload company, insurance and transport documents. Siftli operations must approve your profile before trucks are listed and shipment offers can be sent.", { count: missingDocuments.length })}</small></span><button className="text-action" onClick={() => props.onNavigate("documents")}>{t("Upload documents")} <ArrowRight size={13} /></button></div>}
      <PageTitle kicker="CARRIER WORKSPACE" title="Your carrier workspace" description="Manage fleet availability, respond to matching requests and track confirmed trips." action={<Button onClick={() => { props.setNewTruckOpen(true); props.onNavigate("fleet"); }}><Plus size={16} />{t("Add truck")}</Button>} />
      <CarrierOverview loads={actionableLoads} trucks={trucks} trips={trips} bookings={bookings} realtimeConnected={props.realtimeConnected} onBrowseLoads={() => props.onNavigate("loads")} onMakeOffer={(shipmentId) => { props.setOfferTarget(shipmentId); props.onNavigate("loads"); }} />
    </>}
    {activePage === "loads" && <><PageTitle kicker="CARRIER WORKSPACE" title="Load board" description="Review real shipper requests and submit your price using a compatible truck or a free planned segment." /><div id="carrier-loads" className="panel functional-panel"><PanelHeader title="Matching shipments" description={`${loads.length} ${t("compatible requests")}`} action={<StatusTag value={verification} />} />{verification !== "approved" ? <EmptyState title="Verification required" detail="Your documents must be reviewed and your carrier profile approved before you can access shipper requests." /> : missingDocuments.length > 0 ? <EmptyState title="Carrier documents need attention" detail={t("Incomplete required document checks: {count}.", { count: missingDocuments.length })} /> : loads.length ? <div className="functional-list">{loads.map((shipment) => <LoadCard key={shipment.id} shipment={shipment} trucks={trucks} trips={trips} bookings={bookings} pricing={props.pricing} ratingSummaries={props.ratingSummaries} offerTarget={props.offerTarget} setOfferTarget={props.setOfferTarget} onSubmit={props.onSendOffer} busy={props.busy} />)}</div> : <EmptyState title="No open requests match your fleet" detail="Check your route, planned stops, truck type, cargo support, date and remaining segment capacity." />}</div></>}
    {activePage === "offers" && <><PageTitle kicker="CARRIER WORKSPACE" title="Offers and bookings" description="See shipper responses, answer counter offers and update trip progress." /><section className="panel functional-panel"><PanelHeader title="Your offers" description={`${offers.length} ${t("offers sent from this account")}`} />{offers.length ? <div className="functional-list">{offers.map((offer) => <article className="functional-card" key={offer.id}><div className="functional-card-main"><strong>{shipmentRouteLabel(offer.shipment)}</strong><span>{shipmentDetailsLabel(offer.shipment)} · {offer.truck?.label ?? t("Truck unavailable")} · {offer.shipment ? shipmentFrequencyLabel(offer.shipment.frequency, offer.shipment.frequency_days) : t("Schedule unavailable")}</span>{offer.trip_id && <small className="groupage-status">{t("Planned truck segment")}: {bookingSegmentLabel(offer.trip?.stop_cities, offer.pickup_stop_index, offer.delivery_stop_index)}</small>}<StatusTag value={props.bookings.some((booking) => booking.offer_id === offer.id && booking.status === "payment_pending") ? "payment_pending" : offer.status} /></div><div className="functional-card-price"><strong>{(offer.counter_price_mad ?? offer.offered_price_mad).toLocaleString(currentLocale())} <small>MAD</small></strong>{offer.status === "countered" && <div className="functional-actions"><Button disabled={props.busy} onClick={() => props.onRespondCounter(offer, true)}>{t("Accept counter")}</Button><Button variant="secondary" disabled={props.busy} onClick={() => props.onRespondCounter(offer, false)}>{t("Decline")}</Button></div>}</div></article>)}</div> : <EmptyState title="No offers sent" detail="Open the load board and send a price to a shipper." />}</section><section className="panel functional-panel"><PanelHeader title="Confirmed trips" description="Update a booking as you collect and deliver the cargo." />{props.bookings.length ? <div className="functional-list">{props.bookings.map((booking) => <BookingCard key={booking.id} booking={booking} onUpdate={props.onUpdateTrip} busy={props.busy} />)}</div> : <EmptyState title="No bookings yet" detail="A booking appears here when a shipper accepts your offer or your counter offer." />}</section></>}
    {activePage === "fleet" && <><PageTitle kicker="CARRIER WORKSPACE" title="Fleet and availability" description="Plan an ordered route to share free capacity by segment. A shipment only matches stops it can board and leave at." action={<Button onClick={() => props.setNewTruckOpen(!props.newTruckOpen)}><Plus size={16} />{t("Add truck")}</Button>} />{props.newTruckOpen && <section className="panel functional-panel"><PanelHeader title="Register a truck" description="Choose its current city, load limits and availability." /><TruckForm onSubmit={props.onAddTruck} busy={props.busy} /></section>}<section className="panel functional-panel"><PanelHeader title="Plan a truck route" description="Add the route's Moroccan cities in travel order. Open trips can receive compatible offers for available segments." />{trucks.some((truck) => truck.is_available) ? <CarrierTripForm trucks={trucks.filter((truck) => truck.is_available)} onSubmit={props.onAddCarrierTrip} busy={props.busy} /> : <EmptyState title="Add a truck first" detail="Register an available vehicle before planning its route." />}</section><section className="panel functional-panel"><PanelHeader title="Planned routes" description={`${trips.filter((trip) => trip.status === "open").length} ${t("open trips")} · stop order controls which shipment segments match`} />{trips.length ? <div className="functional-list">{trips.map((trip) => { const truck = trucks.find((item) => item.id === trip.truck_id); return <article className="functional-card" key={trip.id}><span className="fleet-truck-icon"><Truck size={18} /></span><div className="functional-card-main"><strong>{trip.stop_cities.map((city) => t(city)).join(" → ")}</strong><span>{truck?.label ?? t("Truck unavailable")} · {truck?.capacity_tonnes ?? 0} {t("tonnes")} · {dateLabel(trip.departure_date)}</span><StatusTag value={trip.status} /></div>{trip.status === "open" && <Button variant="secondary" disabled={props.busy} onClick={() => props.onCloseCarrierTrip(trip)}>{t("Close route to new offers")}</Button>}</article>; })}</div> : <EmptyState title="No planned routes" detail="Add an ordered truck route to let shippers request a compatible portion of its journey." />}</section><section className="panel functional-panel"><PanelHeader title="Your registered trucks" description={`${trucks.length} ${t("vehicles in your fleet")}`} />{trucks.length ? <div className="functional-list">{trucks.map((truck) => <article className="functional-card" key={truck.id}><span className="fleet-truck-icon"><Truck size={18} /></span><div className="functional-card-main"><strong>{truck.label}</strong><span>{t(truck.vehicle_type)} · {truck.capacity_tonnes} {t("tonnes")} · {t(truck.home_city)}</span><small>{t("Destinations")} {truck.destination_cities.length ? truck.destination_cities.map((city) => t(city)).join(", ") : t("Any city")} · {t("From")} {dateLabel(truck.available_from)}</small><label className="fleet-adm-class">{t("ADM vehicle class")}<select value={truck.adm_class ?? 3} onChange={(event) => props.onSetTruckAdmClass(truck, event.target.value)}>{[1, 2, 3].map((vehicleClass) => <option key={vehicleClass} value={vehicleClass}>{t("ADM class {class}", { class: vehicleClass })}</option>)}</select><small>{t("Typical semi-trailers with more than 2 axles and height over 1.30 m at the front axle use ADM class 3. Confirm the class for the full tractor-trailer combination.")}</small></label><StatusTag value={truck.is_available ? "available" : "paused"} /></div><div className="functional-actions"><Button variant="secondary" onClick={() => props.onToggleTruck(truck)}>{t(truck.is_available ? "Pause availability" : "Set available")}</Button><button className="text-action text-action-danger" onClick={() => props.onRemoveTruck(truck)}>{t("Remove")}</button></div></article>)}</div> : <EmptyState title="No vehicles registered" detail="Add a truck so Siftli can compare its capacity and route with new shipments." />}</section></>}
    {activePage === "documents" && <>
      <PageTitle kicker="CARRIER WORKSPACE" title="Carrier documents" description="Upload each required file for Siftli operations to review your carrier account." />
      <section className="panel functional-panel" id="carrier-documents">
        <PanelHeader title="Verification status" description="Your trucks and offers are enabled after all required files are reviewed and approved." action={<StatusTag value={verification} />} />
        <div className="functional-note"><ShieldCheck size={15} />{t(verification === "approved" ? "Your carrier account is approved." : "Keep the required documents current. Operations will review uploaded files and update your account status.")}</div>
        {verification === "approved" && missingDocuments.length > 0 && <div className="functional-note functional-note-warning" role="status"><CircleHelp size={15} /><span>{t("Approved carrier has incomplete required documents: {count} checks need approval.", { count: missingDocuments.length })}</span></div>}
        <div className="carrier-document-requirements">
          <strong>{t("Documents required for carrier approval")}</strong>
          <ul>{carrierDocumentRequirementNotes.map((requirement) => <li key={requirement}>{t(requirement)}</li>)}</ul>
        </div>
        <form className="functional-upload-form functional-document-form" onSubmit={props.onUploadDocument}>
          <label>{t("Document category")}
            <select value={props.docType} onChange={(event) => setDocumentType(event.target.value as CarrierDocumentType)}>
              {carrierDocumentTypes.map((option) => <option key={option.value} value={option.value}>{t(option.label)}</option>)}
            </select>
          </label>
          <label>{t("File to upload")}
            <select value={props.docDetail} onChange={(event) => { props.setDocDetail(event.target.value); props.setDocIssueDate(""); }}>
              {documentDetails.map((option) => <option key={option.value} value={option.value}>{t(option.label)}</option>)}
            </select>
          </label>
          {needsTruck && <label>{t("Truck concerned")}
            <select value={props.docTruckId} onChange={(event) => {
              const nextTruck = trucks.find((truck) => truck.id === event.target.value);
              props.setDocTruckId(event.target.value);
              if (props.docDetail === "atp_certificate" && nextTruck?.vehicle_type !== "Refrigerated") props.setDocDetail("technical_inspection");
            }} required>
              <option value="">{t("Select a truck")}</option>
              {trucks.map((truck) => <option key={truck.id} value={truck.id}>{truck.label} · {t(truck.vehicle_type)}</option>)}
            </select>
          </label>}
          {needsDriver && <label>{t("Driver full name")}
            <input value={props.docDriverName} onChange={(event) => props.setDocDriverName(event.target.value)} minLength={2} maxLength={120} autoComplete="name" required />
          </label>}
          {needsIssueDate && <label>{t("Issue date on the Kbis extract")}
            <input name="documentIssuedAt" type="date" min={earliestKbisInputDate} max={todayInputDate} value={props.docIssueDate} onChange={(event) => props.setDocIssueDate(event.target.value)} required />
          </label>}
          <label>{t("Choose a file")}
            <input type="file" accept="application/pdf,image/jpeg,image/png" onChange={(event) => props.setDocFile(event.target.files?.[0] ?? null)} required />
          </label>
          <Button disabled={props.busy || !props.docFile || (needsTruck && !trucks.length)}><FileCheck2 size={15} />{t("Upload for review")}</Button>
          {needsTruck && !trucks.length && <small className="document-upload-hint">{t("Add a truck in Fleet before uploading its documents.")}</small>}
        </form>
      </section>
      <section className="panel functional-panel">
        <PanelHeader title="Submitted files" description={`${documents.length} ${t("documents on this carrier account")}`} />
        {documents.length ? <div className="functional-list">{documents.map((document) => <article className="functional-card" key={document.id}>
          <span className="fleet-truck-icon"><FileCheck2 size={18} /></span>
          <div className="functional-card-main">
            <strong>{t(carrierDocumentTypeLabel(document.document_type))}</strong>
            {document.document_detail && <span>{t(carrierDocumentDetailLabel(document.document_type, document.document_detail))}</span>}
            {document.truck_label && <small>{t("Truck concerned")}: {document.truck_label}</small>}
            {document.driver_name && <small>{t("Driver")}: {document.driver_name}</small>}
            {document.document_issued_at && <small>{t("Issued")}: {dateLabel(document.document_issued_at)}</small>}
            <small>{t("Submitted")} {dateLabel(document.created_at)} · {document.storage_path.split("/").at(-1)?.split("_").slice(1).join("_")}</small>
          </div>
          <StatusTag value={document.review_status} />
          {document.review_notes && <small>{document.review_notes}</small>}
        </article>)}</div> : <EmptyState title="No verification files yet" detail="Upload the requested company and transport documents." />}
      </section>
    </>}
    {activePage === "earnings" && <><PageTitle kicker="CARRIER WORKSPACE" title="Completed trips" description="See the value of bookings marked delivered by your fleet." /><section className="panel functional-panel"><div className="functional-earnings-total"><span>{t("Delivered booking value")}</span><strong>{completed.reduce((sum, booking) => sum + booking.accepted_price_mad, 0).toLocaleString(currentLocale())} {t("MAD")}</strong><small>{t("This amount is the accepted freight value. Settlements happen outside Siftli for the MVP.")}</small></div>{completed.length ? <div className="functional-list">{completed.map((booking) => <BookingCard key={booking.id} booking={booking} onUpdate={props.onUpdateTrip} busy={props.busy} />)}</div> : <EmptyState title="No delivered trips" detail="Completed bookings will appear here after you mark them delivered." />}</section></>}
    {activePage === "profile" && <><PageTitle kicker="CARRIER WORKSPACE" title="Company profile" description="Maintain the company and contact details for this carrier account." /><form className="panel functional-panel functional-profile-form" onSubmit={props.onSaveProfile}><PanelHeader title="Organization details" description="These details are saved to your Supabase profile." /><ProfileForm profile={profile} /><div className="functional-save-row"><Button disabled={props.busy}>{t("Save profile")}</Button>{props.profileSaved && <span>{t("Profile saved")}</span>}</div></form></>}
  </>;
}

function AdminPages(props: {
  activePage: string; pendingCarriers: AdminProfile[]; carriers: AdminProfile[]; trucks: TruckRow[]; documents: CarrierDocument[]; shipments: ShipmentRow[]; offers: OfferRow[]; bookings: BookingRow[]; bookingPayments: BookingPaymentRow[];
  pricing: PricingParameters; pricingDraft: Record<string, string>; setPricingDraft: (value: Record<string, string>) => void; busy: boolean;
  onReviewCarrier: (carrier: AdminProfile, status: "approved" | "rejected" | "pending") => void; onOpenDocument: (document: CarrierDocument) => void; onReviewDocument: (document: CarrierDocument, status: "approved" | "rejected") => void;
  onUpdateShipment: (shipment: ShipmentRow, status: string) => void; onSavePricing: (event: FormEvent<HTMLFormElement>) => void;
}) {
  const { activePage, carriers, trucks, documents, shipments, offers, bookings, bookingPayments, pricing } = props;
  const collectedPayments = bookingPayments.filter((payment) => payment.status === "paid").reduce((sum, payment) => sum + Number(payment.amount_mad || 0), 0);
  const madMetric = (amount: number) => <>{Math.round(amount).toLocaleString(currentLocale())}<small>{t("MAD")}</small></>;
  const approvedCarriers = carriers.filter((carrier) => carrier.verification_status === "approved").length;
  const activeShippers = new Set(shipments.map((shipment) => shipment.shipper_id)).size;
  const recentTransactions = [...bookingPayments]
    .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))
    .slice(0, 5);
  const adminMoney = (amount: number) => Math.round(amount).toLocaleString(currentLocale());
  const adminStatusesFor = (shipment: ShipmentRow) => {
    const booking = bookings.find((item) => item.shipment_id === shipment.id);
    if (!booking) return shipment.status === "cancelled" ? ["cancelled"] : ["requested", "cancelled"];
    if (booking.status === "confirmed") return ["accepted", "in_transit", "cancelled"];
    if (booking.status === "in_transit") return ["in_transit", "delivered", "cancelled"];
    return [booking.status === "delivered" ? "delivered" : "cancelled"];
  };
  return <>
    {activePage === "overview" && <>
      <PageTitle kicker="SIFTLI OPERATIONS" title="Admin overview" description="A clear snapshot of payments and marketplace activity." />
      <div className="admin-overview-metrics">
        <AdminOverviewMetric label="Paid booking volume" value={madMetric(collectedPayments)} detail="Bookings paid through ChariPay" icon={Wallet} />
        <AdminOverviewMetric label="Shipment requests" value={shipments.length} detail="All request statuses" icon={Package} />
        <AdminOverviewMetric label="Approved carriers" value={approvedCarriers} detail="Profiles verified by Siftli" icon={Truck} />
        <AdminOverviewMetric label="Active shippers" value={activeShippers} detail="Accounts that have created a shipment request" icon={UserRound} />
      </div>
      <AdminPaymentsChart payments={bookingPayments} />
      <section className="panel functional-panel admin-transactions-panel">
        <PanelHeader title="Recent transactions" description="The platform cut is estimated with the current fee rate; it is not stored on each payment." />
        <div className="shipment-table-wrap admin-transactions-table-wrap">
          <table className="shipment-table admin-transactions-table">
            <thead><tr><th>{t("ID")}</th><th>{t("Shipper")}</th><th>{t("Carrier")}</th><th>{t("Total amount")}</th><th>{t("Estimated platform cut")} ({pricing.platform_fee_percent}%)</th><th>{t("STATUS")}</th></tr></thead>
            <tbody>{recentTransactions.map((payment) => {
              const booking = bookings.find((item) => item.id === payment.booking_id);
              const transactionCode = payment.id.replace(/[^a-z\d]/gi, "").toUpperCase().slice(-8).padStart(8, "0");
              const estimatedCut = Number(payment.amount_mad || 0) * Number(pricing.platform_fee_percent || 0) / 100;
              return <tr key={payment.id}>
                <td><strong className="admin-transaction-id">TX-{transactionCode}</strong></td>
                <td>{booking?.shipper?.company_name || t("Unknown shipper")}</td>
                <td>{booking?.carrier?.company_name || t("Unknown carrier")}</td>
                <td><strong className="admin-transaction-amount">{adminMoney(Number(payment.amount_mad || 0))} {t("MAD")}</strong></td>
                <td><strong className="admin-transaction-cut">{adminMoney(estimatedCut)} {t("MAD")}</strong></td>
                <td><StatusTag value={payment.status} /></td>
              </tr>;
            })}</tbody>
          </table>
          {!recentTransactions.length && <EmptyState title="No transactions yet" detail="ChariPay payment attempts will appear here." />}
        </div>
      </section>
    </>}
    {activePage === "carriers" && <><PageTitle kicker="SIFTLI OPERATIONS" title="Carrier verification" description="Review private documents and approve or reject carrier profiles." /><section className="panel functional-panel"><PanelHeader title="All carrier accounts" description={`${carriers.length} ${t("registered carrier profiles")}`} />{carriers.length ? <CarrierReviewList carriers={carriers} trucks={trucks} documents={documents} onReview={props.onReviewCarrier} onOpenDocument={props.onOpenDocument} onReviewDocument={props.onReviewDocument} busy={props.busy} /> : <EmptyState title="No carriers registered" detail="Carrier signups create a pending profile here." />}</section></>}
    {activePage === "operations" && <><PageTitle kicker="SIFTLI OPERATIONS" title="Shipments and offers" description="Monitor active requests, bookings and delivery status across the marketplace." /><section className="panel functional-panel"><PanelHeader title="Shipment queue" description={`${shipments.length} ${t("shipment requests in Supabase")}`} /><div className="shipment-table-wrap"><table className="shipment-table"><thead><tr><th>{t("SHIPMENT")}</th><th>{t("ROUTE")}</th><th>{t("CARGO")}</th><th>{t("COMPANY")}</th><th>{t("STATUS")}</th><th>{t("OFFERS")}</th><th>{t("PRICE")}</th><th>{t("Update")}</th></tr></thead><tbody>{shipments.map((shipment) => <tr key={shipment.id}><td><strong className="shipment-id">{shipmentReference(shipment.id)}</strong><span className="shipment-cargo">{dateLabel(shipment.pickup_date)}</span><small className="shipment-cadence">{shipmentFrequencyLabel(shipment.frequency, shipment.frequency_days)}</small></td><td><span className="table-route">{t(shipment.origin)}<ArrowRight size={12} />{t(shipment.destination)}</span></td><td>{t(shipment.cargo_type)} · {shipment.weight_tonnes} {t("t")}</td><td>{shipment.shipper?.company_name ?? t("Shipper")}</td><td><StatusTag value={shipment.status} /></td><td>{offers.filter((offer) => offer.shipment_id === shipment.id).length}</td><td>{shipment.indicative_price_mad.toLocaleString(currentLocale())} {t("MAD")}</td><td><select aria-label={t("Update shipment status")} value={shipment.status} onChange={(event) => props.onUpdateShipment(shipment, event.target.value)}>{adminStatusesFor(shipment).map((status) => <option key={status} value={status}>{statusLabel(status)}</option>)}</select></td></tr>)}</tbody></table>{!shipments.length && <EmptyState title="No shipment requests yet" detail="New requests appear when a shipper submits one." />}</div></section><section className="panel functional-panel"><PanelHeader title="Recent carrier offers" description={`${offers.length} ${t("submitted offer records")}`} />{offers.length ? <div className="functional-list">{offers.map((offer) => <article key={offer.id} className="functional-card"><div className="functional-card-main"><strong>{offer.carrier?.company_name ?? t("Carrier")}</strong><span>{shipmentRouteLabel(offer.shipment)} · {offer.truck?.label ?? t("Truck unavailable")}</span><StatusTag value={offer.status} /></div><strong className="functional-money">{offer.offered_price_mad.toLocaleString(currentLocale())} {t("MAD")}</strong></article>)}</div> : <EmptyState title="No offers yet" detail="Carrier quotes will appear here as they are submitted." />}</section></>}
    {activePage === "pricing" && <><PageTitle kicker="SIFTLI OPERATIONS" title="Pricing model" description="Edit the assumptions used by public search, shipper quotes and carrier load estimates." /><form className="panel functional-panel" onSubmit={props.onSavePricing}><PanelHeader title="Cost inputs" description="Changes apply to future estimates and shipment requests." /><div className="functional-pricing-grid">{[
      ["diesel_price_mad", "Diesel price (MAD/L)"], ["flatbed_consumption_l_per_100km", "Container truck fuel (L/100 km)"], ["curtainsider_consumption_l_per_100km", "Curtainsider fuel (L/100 km)"], ["box_truck_consumption_l_per_100km", "Tanker truck fuel (L/100 km)"], ["refrigerated_consumption_l_per_100km", "Refrigerated fuel (L/100 km)"], ["driver_cost_per_hour_mad", "Driver cost (MAD/hour)"], ["vehicle_cost_per_km_mad", "Vehicle cost (MAD/km)"], ["loading_cost_mad", "Loading cost (MAD/trip)"], ["carrier_margin_percent", "Carrier margin (%)"], ["platform_fee_percent", "Platform fee (%)"],
    ].map(([key, label]) => <label key={key}>{t(label)}<input type="number" step="0.01" min="0" required value={props.pricingDraft[key] ?? String(pricing[key as keyof PricingParameters] ?? "")} onChange={(event) => props.setPricingDraft({ ...props.pricingDraft, [key]: event.target.value })} /></label>)}</div><div className="functional-note"><ShieldCheck size={15} />{t("Toll costs now come from the ADM gate tariff grid by vehicle class. The old per-kilometre reserve is no longer used.")}</div><div className="functional-note"><Fuel size={15} /><div><strong>{t("Daily fuel price check")}</strong><br />{t("Siftli checks the source daily; the publication date shows when its price was last updated.")}<br />{t(pricing.diesel_price_sync_status === "error" ? "Fuel source check failed; the last saved price is kept." : pricing.diesel_price_sync_status === "manual" ? "The diesel price was entered manually; daily source checks continue." : pricing.diesel_price_sync_status === "fresh" ? "Source check succeeded." : "Waiting for the first source check")}<br />{t("Last check")}: {pricing.diesel_price_last_checked_at ? new Date(pricing.diesel_price_last_checked_at).toLocaleString(currentLocale()) : "—"}{pricing.diesel_price_data_as_of && <> · {t("Data as of")} {new Date(pricing.diesel_price_data_as_of).toLocaleDateString(currentLocale())}</>}{pricing.diesel_price_source && <> · {pricing.diesel_price_source_url ? <a href={pricing.diesel_price_source_url} target="_blank" rel="noreferrer">{pricing.diesel_price_source}</a> : pricing.diesel_price_source}</>}</div></div><div className="functional-note"><CircleHelp size={15} />{t("TomTom calculates commercial truck routes using road restrictions and current traffic. Route details may differ when a carrier vehicle has other dimensions.")}</div><Button disabled={props.busy}>{t("Save pricing parameters")}</Button><p className="functional-updated">{pricing.updated_at ? `${t("Last updated")} ${new Date(pricing.updated_at).toLocaleString(currentLocale())}` : ""}</p></form></>}
  </>;
}

function PanelHeader({ title, description, action }: { title: string; description: string; action?: ReactNode }) {
  return <div className="panel-heading"><div><h2>{t(title)}</h2><p>{t(description)}</p></div>{action}</div>;
}

function EmptyState({ title, detail }: { title: string; detail: string }) {
  return <div className="functional-empty"><span className="empty-icon"><CircleHelp size={19} /></span><strong>{t(title)}</strong><p>{t(detail)}</p></div>;
}

function ShipmentToolbar({ query, setQuery, status, setStatus }: { query: string; setQuery: (value: string) => void; status: string; setStatus: (value: string) => void }) {
  return <div className="shipment-toolbar"><label className="search-field"><span className="sr-only">{t("Search shipments")}</span><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder={t("Search by route, cargo or ID")} /></label><label className="filter-control"><span className="sr-only">{t("Filter shipment status")}</span><select value={status} onChange={(event) => setStatus(event.target.value)}><option value="all">{t("All status")}</option>{shipmentStatuses.map((value) => <option key={value} value={value}>{statusLabel(value)}</option>)}</select></label></div>;
}

function ShipmentTable({ shipments, showCompany, offerCountByShipment, onViewOffers }: { shipments: ShipmentRow[]; showCompany: boolean; offerCountByShipment: Record<string, number>; onViewOffers: (shipmentId: string) => void }) {
  const emptyColSpan = showCompany ? 8 : 7;
  return <div className="shipment-table-wrap"><table className="shipment-table"><thead><tr><th>{t("SHIPMENT")}</th><th>{t("ROUTE")}</th><th>{t("PICKUP")}</th><th>{t("STATUS")}</th>{showCompany && <th>{t("COMPANY")}</th>}<th>{t("OFFERS")}</th><th>{t("PRICE")}</th><th><span className="sr-only">{t("Actions")}</span></th></tr></thead><tbody>{shipments.map((shipment) => <tr key={shipment.id}><td><strong className="shipment-id">{shipmentReference(shipment.id)}</strong><span className="shipment-cargo">{t(shipment.cargo_type)} · {shipment.weight_tonnes} {t("t")}</span></td><td><span className="table-route">{t(shipment.origin)}<ArrowRight size={12} />{t(shipment.destination)}</span></td><td><span>{dateLabel(shipment.pickup_date)}</span><small className="shipment-cadence">{shipmentFrequencyLabel(shipment.frequency, shipment.frequency_days)}</small></td><td><StatusTag value={shipment.status} /></td>{showCompany && <td>{shipment.shipper?.company_name ?? t("Shipper")}</td>}<td><span className="count-badge">{offerCountByShipment[shipment.id] ?? 0}</span></td><td>{shipment.indicative_price_mad.toLocaleString(currentLocale())} {t("MAD")}</td><td><button className="text-action" type="button" onClick={() => onViewOffers(shipment.id)}>{t("View offers")}</button></td></tr>)}{!shipments.length && <tr><td className="empty-state" colSpan={emptyColSpan}>{t("No shipment requests match this view.")}</td></tr>}</tbody></table></div>;
}
function ShipmentForm({ onSubmit, busy, pricing }: { onSubmit: (event: FormEvent<HTMLFormElement>) => void; busy: boolean; pricing: PricingParameters }) {
  const [origin, setOrigin] = useState("Casablanca");
  const [destination, setDestination] = useState("Marrakech");
  const [pickupDate, setPickupDate] = useState("");
  const [cargo, setCargo] = useState<(typeof cargoTypes)[number]>("General cargo");
  const [weight, setWeight] = useState("10");
  const [vehicleType, setVehicleType] = useState<(typeof truckTypes)[number]>("Container truck");
  const [frequency, setFrequency] = useState<ShipmentFrequency>("once");
  const [frequencyDays, setFrequencyDays] = useState<number[]>([]);
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [groupageAllowed, setGroupageAllowed] = useState(false);
  const [admTollQuote, setAdmTollQuote] = useState<AdmTollQuote | null>(null);
  useEffect(() => { setPickupDate(localTodayString()); }, []);
  const routeState = useRouteEstimate(origin, destination);
  const routeDistanceKm = routeState.route?.distanceKm ?? null;
  useEffect(() => {
    let active = true;
    setAdmTollQuote(null);
    if (routeDistanceKm === null) return () => { active = false; };
    void fetchAdmTollQuote(origin, destination, 3, routeDistanceKm)
      .then((quote) => { if (active) setAdmTollQuote(quote); })
      .catch(() => { if (active) setAdmTollQuote(null); });
    return () => { active = false; };
  }, [origin, destination, routeDistanceKm]);
  const estimate = routeState.route
    ? calculateTransportPrice(routeState.route.distanceKm, vehicleType, pricing, Number(weight), admTollQuote, routeState.route.durationHours)
    : null;
  const frequencyError = shipmentFrequencyError(frequency, frequencyDays);
  const usesWeekdays = frequency === "weekly" || frequency === "custom";
  const fuelPrice = Number(pricing.diesel_price_mad).toLocaleString(currentLocale(), { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const truckOptions: { value: (typeof truckTypes)[number]; image: string; consumption: number }[] = [
    { value: "Refrigerated", image: "/vehicles/refrigerated-cutout.webp", consumption: pricing.refrigerated_consumption_l_per_100km },
    { value: "Curtainsider", image: "/vehicles/curtainsider-cutout.webp", consumption: pricing.curtainsider_consumption_l_per_100km },
    { value: "Container truck", image: "/vehicles/container-truck-cutout.webp", consumption: pricing.flatbed_consumption_l_per_100km },
    { value: "Tanker truck", image: "/vehicles/tanker-truck-cutout.webp", consumption: pricing.box_truck_consumption_l_per_100km },
  ];
  function toggleFrequencyDay(day: number) {
    setFrequencyDays((selected) => selected.includes(day) ? selected.filter((item) => item !== day) : [...selected, day].sort((first, second) => first - second));
  }
  function resetForm() {
    setOrigin("Casablanca");
    setDestination("Marrakech");
    setPickupDate(localTodayString());
    setCargo("General cargo");
    setWeight("10");
    setVehicleType("Container truck");
    setFrequency("once");
    setFrequencyDays([]);
    setScheduleOpen(false);
    setGroupageAllowed(false);
  }
  return <form className="shipper-request-layout" onSubmit={onSubmit} onReset={resetForm}>
    <section className="shipper-request-main">
      <header className="shipper-request-heading">
        <span className="shipper-request-eyebrow">{t("NEW SHIPMENT REQUEST")}</span>
        <h2>{t("Create a shipment request")}</h2>
        <p>{t("Verified carriers can review your route and send a price offer.")}</p>
      </header>
      <div className="shipper-route-fields">
        <CitySelect label="Pickup city" value={origin} onChange={setOrigin} />
        <CitySelect label="Delivery city" value={destination} onChange={setDestination} />
        <label>{t("Pickup date")}<input type="date" name="pickupDate" min={localTodayString()} value={pickupDate} onChange={(event) => setPickupDate(event.target.value)} required /></label>
      </div>
      <fieldset className="shipper-truck-picker">
        <legend>{t("Truck type")}</legend>
        <div className="shipper-truck-options">
          {truckOptions.map(({ value, image, consumption }) => <label className={`shipper-truck-option ${vehicleType === value ? "is-selected" : ""}`} key={value}>
            <input type="radio" name="vehicleType" value={value} checked={vehicleType === value} onChange={() => setVehicleType(value)} />
            <span className="shipper-truck-option-visual">
              <Image className="shipper-truck-option-image" src={image} alt="" width={240} height={120} sizes="(max-width: 600px) 42vw, (max-width: 1120px) 24vw, 12vw" />
              <strong>{t(value)}</strong>
            </span>
            <span className="shipper-truck-option-copy"><small>{t("Estimated consumption")}</small><strong>{consumption.toLocaleString(currentLocale())} {t("L/100 km")}</strong></span>
            {vehicleType === value && <Check className="shipper-truck-selected" size={18} aria-hidden="true" />}
          </label>)}
        </div>
      </fieldset>
      <div className="shipper-load-fields">
        <label>{t("Cargo type")}<select name="cargo" value={cargo} onChange={(event) => setCargo(event.target.value as (typeof cargoTypes)[number])}>{cargoTypes.map((item) => <option key={item} value={item}>{t(item)}</option>)}</select></label>
        <label>{t("Weight (tonnes)")}<input type="number" name="weight" min="0.1" max="100" step="0.1" required value={weight} onChange={(event) => setWeight(event.target.value)} /></label>
      </div>
      {scheduleOpen && <section id="shipper-schedule-options" className="shipper-schedule-options">
        <label>{t("Frequency")}<select name="frequency" value={frequency} onChange={(event) => {
          const next = event.target.value as ShipmentFrequency;
          setFrequency(next);
          if (next === "once" || next === "daily") setFrequencyDays([]);
        }}>
          <option value="once">{t("One-time")}</option>
          <option value="daily">{t("Daily")}</option>
          <option value="weekly">{t("Weekly")}</option>
          <option value="custom">{t("Custom days")}</option>
        </select></label>
        {usesWeekdays && <>
          <span className="shipment-frequency-hint">{t("The pickup date is the first trip.")}</span>
          <span className="shipment-frequency-hint">{t(frequency === "weekly" ? "Choose exactly one day for weekly shipments." : "Choose at least 2 days for a custom schedule.")}</span>
          <div className="shipment-frequency-days">
            {shipmentWeekdays.map((weekday) => <label className={frequencyDays.includes(weekday.value) ? "is-selected" : ""} key={weekday.value}>
              <input type="checkbox" name="frequencyDays" value={weekday.value} checked={frequencyDays.includes(weekday.value)} onChange={() => toggleFrequencyDay(weekday.value)} />
              <span>{t(weekday.label)}</span>
            </label>)}
          </div>
        </>}
        {frequencyError && <span className="shipper-frequency-error" role="alert">{t(frequencyError)}</span>}
      </section>}
      {!scheduleOpen && <>
        <input type="hidden" name="frequency" value={frequency} />
        {frequencyDays.map((day) => <input key={day} type="hidden" name="frequencyDays" value={day} />)}
        {frequencyError && <span className="shipper-frequency-error" role="alert">{t(frequencyError)}</span>}
      </>}
      <details className="shipper-advanced-options">
        <summary>{t("More shipment options")}<ChevronDown size={16} aria-hidden="true" /></summary>
        <label className="shipment-groupage-option"><input type="checkbox" name="groupageAllowed" checked={groupageAllowed} onChange={(event) => setGroupageAllowed(event.target.checked)} /><span><strong>{t("Allow groupage on this shipment")}</strong><small>{t("Other compatible cargo may share the same truck on overlapping route segments. The carrier confirms that the loads can travel together.")}</small></span></label>
      </details>
      <input type="hidden" name="origin" value={origin} />
      <input type="hidden" name="destination" value={destination} />
    </section>
    <aside className="shipper-request-summary" aria-live="polite">
      <div className="shipper-request-summary-header">
        <span>{t("Itinerary")}</span>
        <strong>{t(origin)} <ArrowRight size={19} aria-hidden="true" /> {t(destination)}</strong>
        <small>{routeState.route ? `${routeState.route.distanceKm} ${t("km")} · ${t("Estimated duration: {duration}", { duration: formatRouteDuration(routeState.route.durationHours, currentLocale()) })} · ` : ""}{dateLabel(pickupDate)}</small>
      </div>
      <div className="shipper-request-summary-content">
        {estimate ? <>
          <section className="shipper-carrier-breakdown" aria-label={t("Carrier charge")}>
            <div className="shipper-carrier-breakdown-total"><span><Wallet size={17} aria-hidden="true" />{t("Carrier charge")}</span><strong>{estimate.carrierPriceMad.toLocaleString(currentLocale())} {t("MAD")}</strong></div>
            <p className="shipper-carrier-breakdown-note">{t(estimate.tollKnown ? "Cost details are included in the carrier amount and are not added again." : "Toll is excluded until confirmed; the other costs are included in the carrier amount.")}</p>
            <div className="shipper-cost-rows shipper-cost-rows-included">
              <div><span><Fuel size={17} aria-hidden="true" />{t("Fuel")} ({fuelPrice} MAD/L)</span><strong>{estimate.fuelMad.toLocaleString(currentLocale())} {t("MAD")}</strong></div>
              <div><span><UserRound size={17} aria-hidden="true" />{t("Driver cost")}</span><strong>{estimate.driverMad.toLocaleString(currentLocale())} {t("MAD")}</strong></div>
              <div><span><Truck size={17} aria-hidden="true" />{t("Vehicle cost")}</span><strong>{estimate.vehicleMad.toLocaleString(currentLocale())} {t("MAD")}</strong></div>
              <div><span><Route size={17} aria-hidden="true" />{t("ADM toll")} · {t("ADM class {class}", { class: 3 })}</span><strong>{estimate.tollKnown ? `${estimate.tollMad.toLocaleString(currentLocale())} ${t("MAD")}` : t("To confirm")}</strong></div>
              <div><span><Package size={17} aria-hidden="true" />{t("Loading cost (MAD/trip)")}</span><strong>{estimate.loadingMad.toLocaleString(currentLocale())} {t("MAD")}</strong></div>
            </div>
          </section>
          <div className="shipper-cost-rows shipper-cost-rows-fee">
            <div><span><Wallet size={17} aria-hidden="true" />{t("Siftli fee")}</span><strong>{estimate.platformFeeMad.toLocaleString(currentLocale())} {t("MAD")}</strong></div>
          </div>
          <div className="shipper-estimate-total">
            <span>{t(estimate.tollKnown ? "Recommended shipper price" : "Provisional estimate (ADM toll excluded)")}</span>
            <strong>{estimate.recommendedPriceMad.toLocaleString(currentLocale())} <small>{t("MAD")}</small></strong>
          </div>
          <p className="shipper-request-disclaimer">{t(estimate.tollKnown ? "Toll estimated with default ADM class 3; confirm the truck's actual class before booking." : "The price estimate excludes ADM toll because no tariff is available for this route.")}</p>
        </> : <div className="shipper-route-status" role="status">{routeState.loading ? <><span className="shipper-route-spinner" />{t("Calculating truck route and current traffic…")}</> : routeState.error ? t("TomTom could not calculate this truck route. Try again in a moment.") : t("Choose two different supported Moroccan cities to get a route estimate.")}</div>}
        <Button className="shipper-request-submit" type="submit" disabled={busy || !estimate || Boolean(frequencyError)}><Plus size={18} aria-hidden="true" />{busy ? t("Saving…") : t("Create shipment request")}<ArrowRight size={18} aria-hidden="true" /></Button>
        <Button className="shipper-request-schedule" variant="secondary" type="button" aria-expanded={scheduleOpen} aria-controls="shipper-schedule-options" onClick={() => {
          const opening = !scheduleOpen;
          setScheduleOpen(opening);
          if (opening) window.setTimeout(() => document.getElementById("shipper-schedule-options")?.scrollIntoView({ behavior: "smooth", block: "center" }), 0);
        }}><CalendarClock size={18} aria-hidden="true" />{t(scheduleOpen ? "Hide schedule options" : frequency === "once" ? "Schedule a recurring shipment" : shipmentFrequencyLabel(frequency, frequencyDays))}<ChevronDown className={scheduleOpen ? "is-open" : ""} size={17} aria-hidden="true" /></Button>
      </div>
    </aside>
  </form>;
}

function CitySelect({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  return <label>{t(label)}<select value={value} onChange={(event) => onChange(event.target.value)}>{cityNames.map((city) => <option key={city} value={city}>{t(city)}</option>)}</select></label>;
}


function ProfileForm({ profile }: { profile: Profile }) {
  return <div className="functional-form-grid"><label>{t("Contact name")}<input name="fullName" defaultValue={profile.full_name} required /></label><label>{t("Company name")}<input name="companyName" defaultValue={profile.company_name} required /></label><label>{t("Phone")}<input name="phone" defaultValue={profile.phone} /></label><label>{t("Account email")}<input value={profile.email ?? ""} disabled /></label></div>;
}

function LoadCard(props: { shipment: ShipmentRow; trucks: TruckRow[]; trips: CarrierTripRow[]; bookings: BookingRow[]; pricing: PricingParameters; ratingSummaries: Record<string, RatingSummary>; offerTarget: string | null; setOfferTarget: (value: string | null) => void; onSubmit: (event: FormEvent<HTMLFormElement>, shipment: ShipmentRow, truck: TruckRow, lane: TripLane | null) => void; busy: boolean }) {
  const { shipment } = props;
  const lanes = props.trips.flatMap((trip) => {
    const lane = tripLaneForShipment(trip, props.trucks.find((truck) => truck.id === trip.truck_id), shipment, props.bookings);
    return lane ? [lane] : [];
  });
  const directTruck = props.trucks.find((truck) => {
    if (!truckSupportsShipment(truck, shipment) || cityKey(truck.home_city) !== cityKey(shipment.origin)) return false;
    if (truck.destination_cities.length && !truck.destination_cities.some((city) => cityKey(city) === cityKey(shipment.destination))) return false;
    return !props.bookings.some((booking) => booking.truck_id === truck.id
      && activeCapacityBookingStatuses.has(booking.status)
      && booking.shipment?.pickup_date === shipment.pickup_date);
  });
  const [selectedTripId, setSelectedTripId] = useState(() => lanes[0]?.trip.id ?? "");
  const selectedLane = selectedTripId === "" ? null : lanes.find((lane) => lane.trip.id === selectedTripId) ?? lanes[0] ?? null;
  const matchingTruck = selectedLane?.truck ?? directTruck;
  const routeState = useRouteEstimate(shipment.origin, shipment.destination, props.offerTarget === shipment.id);
  const distance = routeState.route?.distanceKm ?? shipment.distance_km ?? 0;
  const [admTollQuote, setAdmTollQuote] = useState<AdmTollQuote | null>(null);
  const [admTollLoading, setAdmTollLoading] = useState(false);
  useEffect(() => {
    let active = true;
    if (!matchingTruck || !routeState.route) {
      setAdmTollQuote(null);
      setAdmTollLoading(false);
      return () => { active = false; };
    }
    setAdmTollQuote(null);
    setAdmTollLoading(true);
    void fetchAdmTollQuote(shipment.origin, shipment.destination, matchingTruck.adm_class ?? 3, distance)
      .then((quote) => { if (active) setAdmTollQuote(quote); })
      .catch(() => { if (active) setAdmTollQuote(null); })
      .finally(() => { if (active) setAdmTollLoading(false); });
    return () => { active = false; };
  }, [shipment.origin, shipment.destination, matchingTruck?.id, matchingTruck?.adm_class, distance, routeState.route]);
  const estimate = distance && matchingTruck && routeState.route
    ? calculateTransportPrice(distance, matchingTruck.vehicle_type as (typeof truckTypes)[number], props.pricing, shipment.weight_tonnes, admTollQuote, routeState.route.durationHours)
    : null;
  if (!matchingTruck) return null;
  const selectedLaneLabel = selectedLane?.trip.stop_cities.slice(selectedLane.pickupStopIndex - 1, selectedLane.deliveryStopIndex).map((city) => t(city)).join(" → ");
  return <article className="functional-card load-functional-card">
    <div className="functional-card-main">
      <span className="eyebrow">{t("SHIPMENT REQUEST")} · {shipmentReference(shipment.id)}</span>
      <strong>{t(shipment.origin)} <ArrowRight size={13} /> {t(shipment.destination)}</strong>
      <span>{shipment.shipper?.company_name ?? t("Shipper")}</span>
      <RatingSummaryBadge profileId={shipment.shipper_id} summaries={props.ratingSummaries} />
      <span>{t(shipment.cargo_type)} · {shipment.weight_tonnes} {t("tonnes")} · {dateLabel(shipment.pickup_date)} · {shipmentFrequencyLabel(shipment.frequency, shipment.frequency_days)}</span>
      {shipment.groupage_allowed && <small className="groupage-status">{t("Groupage allowed: compatible shipments may share free route segments.")}</small>}
      <small>{matchingTruck.label} · {matchingTruck.capacity_tonnes} {t("t")} {t(matchingTruck.vehicle_type)} · {t("ADM class {class}", { class: matchingTruck.adm_class ?? 3 })}</small>
      {selectedLane && <small className="groupage-status">{t("Planned segment")}: {selectedLaneLabel} · {t("{tonnes} t available on the tightest segment", { tonnes: selectedLane.remainingTonnes.toLocaleString(currentLocale()) })}</small>}
      {selectedLane?.overlappingLoads.length ? <small>{t("Already booked on the shared segment")}: {selectedLane.overlappingLoads.map((load) => `${t(load.cargo_type)} · ${load.weight_tonnes} ${t("t")}`).join("; ")}</small> : null}
      <StatusTag value="requested" />
      {estimate && <small className="adm-toll-inline">{estimate.tollKnown ? `${t("ADM toll")}: ${estimate.tollMad.toLocaleString(currentLocale())} ${t("MAD")}` : t("ADM toll to confirm; estimate excludes tolls.")}{estimate.tollSourceUrl && <> · <a href={estimate.tollSourceUrl} target="_blank" rel="noreferrer">{t("ADM source")}</a></>}</small>}
    </div>
    <div className="functional-card-price">
      <strong>{(estimate?.recommendedPriceMad ?? shipment.indicative_price_mad).toLocaleString(currentLocale())} <small>MAD</small></strong>
      <span>{estimate ? t(selectedLane ? "Suggested price for this shipment segment" : "Suggested carrier price per trip") : t("Shipper's indicative price")}</span>
      {props.offerTarget === shipment.id ? <form className="functional-offer-form" onSubmit={(event) => props.onSubmit(event, shipment, matchingTruck, selectedLane)}>
        {routeState.loading && <small role="status">{t("Calculating truck route and current traffic…")}</small>}
        {routeState.error && <small role="alert">{t("TomTom could not calculate this truck route. Try again in a moment.")}</small>}
        {admTollLoading && <small role="status">{t("Checking ADM toll tariffs…")}</small>}
        {lanes.length > 0 && <label>{t("Truck route for this offer")}<select value={selectedLane?.trip.id ?? ""} onChange={(event) => setSelectedTripId(event.target.value)}>{directTruck && <option value="">{t("Dedicate a truck to this full shipment")}: {directTruck.label}</option>}{lanes.map((lane) => <option key={lane.trip.id} value={lane.trip.id}>{lane.trip.stop_cities.map((city) => t(city)).join(" → ")} · {dateLabel(lane.trip.departure_date)}</option>)}</select></label>}
        {selectedLane && shipment.groupage_allowed && <label className="shipment-groupage-option"><input type="checkbox" name="groupageCompatibilityConfirmed" required /><span><strong>{t("Confirm that the cargo can share the truck on this segment.")}</strong><small>{t("Review any loads already booked above. Capacity is checked by weight for each shared segment.")}</small></span></label>}
        {estimate && !estimate.tollKnown && <small>{t("The suggestion excludes ADM toll. Check the toll before sending your final offer.")}</small>}
        <label>{t("Your price per trip (MAD)")}<input key={estimate?.recommendedPriceMad ?? shipment.indicative_price_mad} type="number" name="price" min="1" defaultValue={estimate?.recommendedPriceMad ?? shipment.indicative_price_mad} required /></label>
        <label>{t("Message (optional)")}<input name="note" maxLength={1000} placeholder={t("Add a short note")} /></label>
        <Button disabled={props.busy || (!routeState.route && !routeState.error) || admTollLoading}>{t("Send offer")}</Button>
        <button type="button" className="text-action" onClick={() => props.setOfferTarget(null)}>{t("Cancel")}</button>
      </form> : <Button onClick={() => props.setOfferTarget(shipment.id)}>{t("Quote this shipment")}</Button>}
    </div>
  </article>;
}
function TruckForm({ onSubmit, busy }: { onSubmit: (event: FormEvent<HTMLFormElement>) => void; busy: boolean }) {
  const [availableFrom, setAvailableFrom] = useState("");
  useEffect(() => { setAvailableFrom(localTodayString()); }, []);
  return <form className="functional-create-form" onSubmit={onSubmit}>
    <div className="functional-form-grid">
      <label>{t("Truck label / model")}<input name="label" placeholder="Volvo FH 460" required minLength={2} maxLength={100} /></label>
      <label>{t("Truck type")}<select name="vehicleType">{truckTypes.map((type) => <option key={type} value={type}>{t(type)}</option>)}</select></label>
      <label>{t("ADM vehicle class")}<select name="admClass" defaultValue="3" required>{[1, 2, 3].map((vehicleClass) => <option key={vehicleClass} value={vehicleClass}>{t("ADM class {class}", { class: vehicleClass })}</option>)}</select><small>{t("Typical semi-trailers with more than 2 axles and height over 1.30 m at the front axle use ADM class 3. Confirm the class for the full tractor-trailer combination.")}</small></label>
      <label>{t("Payload capacity (tonnes)")}<input name="capacity" type="number" min="0.1" max="100" step="0.1" required /></label>
      <CitySelectForm label="Current city" name="homeCity" />
    </div>
    <div className="functional-form-grid">
      <label>{t("Cargo types (comma-separated)")}<input name="cargoTypes" defaultValue={t("General cargo")} placeholder={t("For example: Steel & metal, General cargo")} /></label>
      <label>{t("Preferred destinations (comma-separated)")}<input name="destinations" placeholder={t("For example: Marrakech, Rabat")} /></label>
      <label>{t("Available from")}<input name="availableFrom" type="date" min={availableFrom || undefined} value={availableFrom} onChange={(event) => setAvailableFrom(event.target.value)} required /></label>
    </div>
    <div className="functional-form-submit"><span>{t("Truck listings are visible to shippers after carrier verification.")}</span><Button disabled={busy}><Plus size={15} />{t("Add to fleet")}</Button></div>
  </form>;
}

function CarrierTripForm({ trucks, onSubmit, busy }: { trucks: TruckRow[]; onSubmit: (event: FormEvent<HTMLFormElement>) => void; busy: boolean }) {
  const [stops, setStops] = useState<string[]>(["Casablanca", "Rabat"]);
  const [departureDate, setDepartureDate] = useState("");
  useEffect(() => { setDepartureDate(localTodayString()); }, []);
  function addStop() {
    const nextCity = cityNames.find((city) => !stops.some((stop) => cityKey(stop) === cityKey(city)));
    if (nextCity && stops.length < 20) setStops((current) => [...current, nextCity]);
  }
  function updateStop(index: number, city: string) {
    setStops((current) => current.map((stop, item) => item === index ? city : stop));
  }
  return <form className="functional-create-form carrier-trip-form" onSubmit={onSubmit}>
    <div className="functional-form-grid">
      <label>{t("Truck for this route")}<select name="truckId" required defaultValue={trucks[0]?.id ?? ""}>{trucks.map((truck) => <option key={truck.id} value={truck.id}>{truck.label} · {truck.capacity_tonnes} {t("tonnes")}</option>)}</select></label>
      <label>{t("Departure date")}<input name="departureDate" type="date" min={departureDate || undefined} value={departureDate} onChange={(event) => setDepartureDate(event.target.value)} required /></label>
    </div>
    <fieldset className="carrier-trip-stops">
      <legend>{t("Route stops in travel order")}</legend>
      {stops.map((stop, index) => <div className="carrier-trip-stop" key={index}>
        <label>{t("Stop {number}", { number: index + 1 })}<select name="stopCity" value={stop} onChange={(event) => updateStop(index, event.target.value)} required>
          {cityNames.map((city) => <option key={city} value={city} disabled={stops.some((other, otherIndex) => otherIndex !== index && cityKey(other) === cityKey(city))}>{t(city)}</option>)}
        </select></label>
        {stops.length > 2 && <button className="text-action text-action-danger" type="button" onClick={() => setStops((current) => current.filter((_, item) => item !== index))}>{t("Remove stop")}</button>}
      </div>)}
      <button className="text-action" type="button" onClick={addStop} disabled={stops.length >= 20}>{t("Add next stop")} <Plus size={13} /></button>
      <small>{t("Shippers can match a segment only when both cities appear in this order. Siftli checks the remaining weight on every shared road segment.")}</small>
    </fieldset>
    <div className="functional-form-submit"><span>{t("Planned trips reserve capacity only when an offer is selected for payment.")}</span><Button disabled={busy || trucks.length === 0}><Plus size={15} />{busy ? t("Saving…") : t("Publish planned route")}</Button></div>
  </form>;
}

function CitySelectForm({ label, name }: { label: string; name: string }) {
  return <label>{t(label)}<select name={name}>{cityNames.map((city) => <option key={city} value={city}>{t(city)}</option>)}</select></label>;
}

function RatingStars({ value, interactive = false, onSelect, label }: { value: number; interactive?: boolean; onSelect?: (rating: number) => void; label?: string }) {
  return <span className={`review-stars${interactive ? " review-stars-interactive" : ""}`} role={interactive ? "group" : "img"} aria-label={label ?? t("{rating} out of 5 stars", { rating: value })}>
    {[1, 2, 3, 4, 5].map((star) => interactive
      ? <button key={star} type="button" aria-label={t("Rate {rating} stars", { rating: star })} aria-pressed={value === star} onClick={() => onSelect?.(star)}><Star size={16} fill={star <= value ? "currentColor" : "none"} /></button>
      : <Star key={star} size={13} fill={star <= Math.round(value) ? "currentColor" : "none"} aria-hidden="true" />)}
  </span>;
}

function RatingSummaryBadge({ profileId, summaries }: { profileId: string; summaries: Record<string, RatingSummary> }) {
  const summary = summaries[profileId] ?? { average: 0, count: 0 };
  if (!summary.count) return <span className="rating-summary-empty"><Star size={12} />{t("No ratings yet")}</span>;
  return <span className="rating-summary"><RatingStars value={summary.average} /><strong>{summary.average.toLocaleString(currentLocale(), { minimumFractionDigits: 1, maximumFractionDigits: 1 })}</strong><span>({summary.count})</span></span>;
}

function BookingReviewPanel({ booking, reviewerId, reviews, summaries, onSubmit, busy }: {
  booking: BookingRow; reviewerId: string; reviews: BookingReviewRow[]; summaries: Record<string, RatingSummary>;
  onSubmit: (bookingId: string, rating: number, comment: string) => void; busy: boolean;
}) {
  const [rating, setRating] = useState(5);
  const [comment, setComment] = useState("");
  const revieweeId = reviewerId === booking.shipper_id ? booking.carrier_id : booking.shipper_id;
  const revieweeName = reviewerId === booking.shipper_id
    ? booking.carrier?.company_name ?? t("Carrier")
    : booking.shipper?.company_name ?? t("Shipper");
  const ownReview = reviews.find((review) => review.booking_id === booking.id && review.reviewer_id === reviewerId);
  const receivedReview = reviews.find((review) => review.booking_id === booking.id && review.reviewee_id === reviewerId);
  return <article className="booking-review-card">
    <div className="booking-review-heading"><div><strong>{shipmentRouteLabel(booking.shipment)}</strong><span>{t("Review {company}", { company: revieweeName })}</span></div><RatingSummaryBadge profileId={revieweeId} summaries={summaries} /></div>
    {ownReview ? <div className="review-posted"><strong><Check size={14} />{t("Your review is published")}</strong>{ownReview.is_demo && <span className="review-demo-badge">{t("Demonstration review")}</span>}<RatingStars value={ownReview.rating} /><p>{ownReview.comment || t("No written comment")}</p></div> : <form className="booking-review-form" onSubmit={(event) => { event.preventDefault(); onSubmit(booking.id, rating, comment); }}>
      <label>{t("Your rating")}</label><RatingStars value={rating} interactive onSelect={setRating} />
      <label className="review-comment-label">{t("Comment (optional)")}<textarea value={comment} onChange={(event) => setComment(event.target.value)} maxLength={1000} rows={3} placeholder={t("Share how the shipment went")} /></label>
      <div className="review-submit-row"><small>{comment.length}/1000</small><Button disabled={busy}>{t("Publish review")}</Button></div>
    </form>}
    {receivedReview && <div className="review-received"><strong>{t("Their review of you")}</strong>{receivedReview.is_demo && <span className="review-demo-badge">{t("Demonstration review")}</span>}<RatingStars value={receivedReview.rating} /><p>{receivedReview.comment || t("No written comment")}</p></div>}
  </article>;
}

function AccountReviewsPanel({ profileId, reviews, bookings, summaries }: {
  profileId: string; reviews: BookingReviewRow[]; bookings: BookingRow[]; summaries: Record<string, RatingSummary>;
}) {
  const [showAllReviews, setShowAllReviews] = useState(false);
  const received = reviews.filter((review) => review.reviewee_id === profileId);
  const visibleReviews = showAllReviews ? received : received.slice(0, 5);
  const summary = summaries[profileId] ?? { average: 0, count: 0 };
  return <section className="panel functional-panel account-reviews-panel">
    <PanelHeader title="Your customer rating" description="Star ratings and comments from completed bookings." action={<RatingSummaryBadge profileId={profileId} summaries={summaries} />} />
    <div className="account-rating-total"><RatingStars value={summary.average} /><strong>{summary.count ? summary.average.toLocaleString(currentLocale(), { minimumFractionDigits: 1, maximumFractionDigits: 1 }) : "—"}</strong><span>{t("{count} reviews", { count: summary.count })}</span></div>
    {received.length ? <><div className="received-review-list">{visibleReviews.map((review) => {
      const booking = bookings.find((item) => item.id === review.booking_id);
      const reviewerName = booking
        ? review.reviewer_id === booking.shipper_id ? booking.shipper?.company_name ?? t("Shipper") : booking.carrier?.company_name ?? t("Carrier")
        : t("Marketplace member");
      return <article className="received-review" key={review.id}><div><strong>{reviewerName}</strong><RatingStars value={review.rating} />{review.is_demo && <span className="review-demo-badge">{t("Demonstration review")}</span>}</div><p>{review.comment || t("No written comment")}</p><small>{booking ? shipmentRouteLabel(booking.shipment) : ""} · {dateLabel(review.created_at)}</small></article>;
    })}</div>{received.length > 5 && <button className="account-reviews-toggle" type="button" aria-expanded={showAllReviews} onClick={() => setShowAllReviews((expanded) => !expanded)}>{t(showAllReviews ? "Show fewer reviews" : "Show more reviews")}</button>}</> : <div className="functional-empty"><span className="empty-icon"><Star size={17} /></span><strong>{t("No reviews yet")}</strong><p>{t("Reviews from completed bookings will appear here.")}</p></div>}
  </section>;
}

function BookingPaymentCard({ booking, payment, onPay, onCancel, busy }: {
  booking: BookingRow;
  payment?: BookingPaymentRow;
  onPay: () => void;
  onCancel: () => void;
  busy: boolean;
}) {
  const activePayment = payment?.status === "creating" || (payment?.status === "pending" && (!payment.expires_at || Date.parse(payment.expires_at) > Date.now()));
  const paymentLabel = payment?.status === "paid" ? "Payment complete"
    : payment?.status === "pending" ? "Payment pending"
      : payment?.status === "failed" ? "Payment failed"
        : payment?.status === "expired" ? "Payment expired"
          : payment?.status === "creating" ? "Preparing payment"
            : "Unpaid";
  return <article className="functional-card">
    <div className="functional-card-main">
      <strong>{shipmentRouteLabel(booking.shipment)}</strong>
      <span>{booking.carrier?.company_name ?? t("Carrier")} · {booking.truck?.label ?? t("Truck unavailable")}</span>
      <small>{shipmentDetailsLabel(booking.shipment)}</small>
      {booking.trip_id && <small className="groupage-status">{t("Planned truck segment")}: {bookingSegmentLabel(booking.trip?.stop_cities, booking.pickup_stop_index, booking.delivery_stop_index)}</small>}
      <StatusTag value={booking.status} />
      <small>{t(paymentLabel)}</small>
      {booking.status === "payment_pending" && <small>{t("Other carriers can still send offers until payment is confirmed.")}</small>}
    </div>
    <div className="functional-card-price">
      <strong>{booking.accepted_price_mad.toLocaleString(currentLocale())} <small>MAD</small></strong>
      {payment?.status === "paid"
        ? <span className="form-success"><Check size={14} />{t("Payment complete")}</span>
        : <Button disabled={busy} onClick={onPay}><CreditCard size={15} />{t(payment?.status === "pending" && payment.checkout_url ? "Continue payment" : "Pay securely with ChariPay")}</Button>}
      {booking.status === "payment_pending" && <><Button variant="secondary" disabled={busy || activePayment} onClick={onCancel}>{t("Choose another offer")}</Button>{activePayment && <small>{t("Finish or wait for the active ChariPay payment session before changing the selected offer.")}</small>}</>}
    </div>
  </article>;
}

function BookingCard({ booking, onUpdate, busy }: { booking: BookingRow; onUpdate: (booking: BookingRow, status: "in_transit" | "delivered") => void; busy: boolean }) {
  return <article className="functional-card"><div className="functional-card-main"><strong>{shipmentRouteLabel(booking.shipment)}</strong><span>{shipmentDetailsLabel(booking.shipment)}</span><small className="shipment-cadence">{booking.shipment ? shipmentFrequencyLabel(booking.shipment.frequency, booking.shipment.frequency_days) : t("Schedule unavailable")}</small>{booking.trip_id && <small className="groupage-status">{t("Planned truck segment")}: {bookingSegmentLabel(booking.trip?.stop_cities, booking.pickup_stop_index, booking.delivery_stop_index)}</small>}<small>{booking.truck?.label ?? t("Truck unavailable")} · {booking.carrier?.company_name}</small><StatusTag value={booking.status} /></div><div className="functional-card-price"><strong>{booking.accepted_price_mad.toLocaleString(currentLocale())} <small>MAD</small></strong>{booking.status === "confirmed" && <Button disabled={busy} onClick={() => onUpdate(booking, "in_transit")}>{t("Start trip")}</Button>}{booking.status === "in_transit" && <Button disabled={busy} onClick={() => onUpdate(booking, "delivered")}>{t("Mark delivered")}</Button>}</div></article>;
}
function CarrierReviewList(props: { carriers: AdminProfile[]; trucks: TruckRow[]; documents: CarrierDocument[]; onReview: (carrier: AdminProfile, status: "approved" | "rejected" | "pending") => void; onOpenDocument: (document: CarrierDocument) => void; onReviewDocument: (document: CarrierDocument, status: "approved" | "rejected") => void; busy: boolean }) {
  return <div className="functional-list">{props.carriers.map((carrier) => {
    const files = props.documents.filter((document) => document.carrier_id === carrier.id);
    const carrierTrucks = props.trucks.filter((truck) => truck.carrier_id === carrier.id);
    const missingRequirements = missingCarrierDocumentRequirements(carrierTrucks, files);
    return <article className="functional-card carrier-review-card" key={carrier.id}>
      <div className="functional-card-main">
        <strong>{carrier.company_name || t("Unnamed carrier")}</strong>
        <span>{carrier.full_name} · {carrier.phone || t("Phone not provided")}</span>
        <StatusTag value={carrier.verification_status} />
        <div className="carrier-doc-list">
          {files.length ? files.map((document) => <div className="carrier-doc-row" key={document.id}>
            <span className="carrier-doc-review-copy">
              <strong>{t(carrierDocumentTypeLabel(document.document_type))}</strong>
              {document.document_detail && <small>{t(carrierDocumentDetailLabel(document.document_type, document.document_detail))}</small>}
              {document.truck_label && <small>{t("Truck concerned")}: {document.truck_label}</small>}
              {document.driver_name && <small>{t("Driver")}: {document.driver_name}</small>}
              {document.document_issued_at && <small>{t("Issued")}: {dateLabel(document.document_issued_at)}</small>}
              <StatusTag value={document.review_status} />
            </span>
            <button className="text-action" onClick={() => props.onOpenDocument(document)}>{t("Open file")}</button>
            {document.review_status === "pending" && <>
              <button className="text-action" disabled={props.busy} onClick={() => props.onReviewDocument(document, "approved")}>{t("Approve file")}</button>
              <button className="text-action text-action-danger" disabled={props.busy} onClick={() => props.onReviewDocument(document, "rejected")}>{t("Reject file")}</button>
            </>}
          </div>) : <small>{t("No documents submitted yet")}</small>}
        </div>
        {missingRequirements.length > 0 && <small className="carrier-review-rule">{t("Incomplete required document checks: {count}.", { count: missingRequirements.length })}</small>}
        {carrier.verification_status === "approved" && missingRequirements.length > 0 && <small className="carrier-review-rule">{t("This carrier is approved but has outstanding required documents. Return the profile to pending review until the dossier is complete.")}</small>}
      </div>
      <div className="functional-actions">
        <Button disabled={props.busy || carrier.verification_status === "approved"} title={carrier.verification_status === "approved" ? t("Carrier is already approved.") : undefined} onClick={() => props.onReview(carrier, "approved")}><BadgeCheck size={14} />{t(carrier.verification_status === "approved" ? "Carrier approved" : "Approve carrier")}</Button>
        {carrier.verification_status !== "approved" && missingRequirements.length > 0 && <small className="carrier-review-rule">{t("Approval is blocked until all required documents are uploaded and approved.")} ({missingRequirements.length})</small>}
        {carrier.verification_status === "approved" && missingRequirements.length > 0 && <Button variant="secondary" disabled={props.busy} onClick={() => props.onReview(carrier, "pending")}>{t("Return to pending review")}</Button>}
        <Button variant="secondary" disabled={props.busy || carrier.verification_status === "rejected"} onClick={() => props.onReview(carrier, "rejected")}>{t("Reject")}</Button>
      </div>
    </article>;
  })}</div>;
}
