"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import {
  ArrowRight, BadgeCheck, Building2, CalendarDays, CalendarClock, Check, ChevronDown, ChevronLeft, ChevronRight, CircleHelp, Menu,
  FileCheck2, FileText, Fuel, RefreshCw, LayoutDashboard, MapPin, Package, Plus, Route, ShieldCheck,
  Star, Trash2, Truck, UserRound, UsersRound, PackageCheck, Wallet, X,
} from "lucide-react";
import type { AccountRole } from "@/lib/account-roles";
import type { WorkspacePage } from "@/lib/workspace-routes";
import { Button } from "@/components/ui/button";
import { LanguageToggle, currentLocale, t, useLanguage } from "@/lib/language";
import { createClient, isSupabaseConfigured } from "@/lib/supabase/client";
import { fetchAdmTollQuote } from "@/lib/adm-tolls";
import { calculateTransportPrice, canonicalCity, cityNames, commissionIncludedInGrossPrice, defaultPricingParameters, sanitizePricingParameters, type AdmTollQuote, type PricingParameters, type TruckType } from "@/lib/pricing";
import { fetchRouteEstimate, formatRouteDuration, useRouteEstimate } from "@/lib/route-estimates";
import { FreightMap, type FreightMapRoute } from "@/components/marketplace/freight-map";
import {
  carrierDocumentDetailLabel, carrierDocumentNeedsDriver, carrierDocumentNeedsIssueDate, missingCompanyDocumentRequirements,
  missingTruckDocumentRequirements, isTruckDocumentEligible, carrierDocumentNeedsTruck, carrierDocumentScope,
  carrierDocumentTypeLabel, getCarrierDocumentDetails, getCarrierDocumentTypes,
  companyDocumentRequirementNotes, truckDocumentRequirementNotes, type CarrierDocumentScope, type CarrierDocumentType,
} from "@/lib/carrier-documents";

type Profile = { id: string; role: AccountRole; full_name: string; company_name: string; phone: string; verification_status: string; email?: string };
type TruckRow = { id: string; carrier_id: string; label: string; vehicle_type: string; adm_class: number | null; capacity_tonnes: number; home_city: string; destination_cities: string[]; cargo_types: string[]; available_from: string; is_available: boolean; driver_name: string; driver_phone: string; created_at?: string };
type ShipmentFrequency = "once" | "daily" | "weekly" | "custom";
type ShipmentStatus = "requested" | "accepted" | "in_transit" | "delivered";
type BookingStatus = "confirmed" | "in_transit" | "delivered";
type PriceBreakdownSnapshot = {
  fuel_mad?: number | null; driver_mad?: number | null; vehicle_mad?: number | null; toll_mad?: number | null;
  toll_known?: boolean; rounding_adjustment_mad?: number | null; carrier_cost_mad?: number | null;
  carrier_price_mad?: number | null; carrier_profit_mad?: number | null; siftli_commission_percent?: number | null;
  siftli_commission_mad?: number | null; total_price_mad?: number | null; is_return_trip?: boolean;
};
type CarrierPriceBreakdown = {
  fuelMad: number; driverMad: number; vehicleMad: number; tollMad: number; tollKnown: boolean;
  roundingAdjustmentMad: number; operatingCostMad: number; carrierPriceMad: number; carrierProfitMad: number;
  commissionPercent: number; commissionMad: number; totalPriceMad: number; isReturnTrip: boolean; isExact: boolean;
};
type ShipmentRow = { id: string; shipper_id: string; origin: string; destination: string; cargo_type: string; pickup_date: string; pickup_time?: string | null; estimated_duration_hours?: number | null; frequency: ShipmentFrequency; frequency_days: number[]; weight_tonnes: number; vehicle_type: string; indicative_price_mad: number; carrier_cost_mad?: number | null; price_breakdown?: PriceBreakdownSnapshot | null; siftli_commission_included_in_price?: boolean; siftli_commission_percent?: number | null; siftli_commission_mad?: number | null; selected_truck_id: string | null; selected_carrier_name: string | null; selected_truck_label: string | null; target_carrier_id: string | null; target_truck_id: string | null; distance_km: number | null; status: ShipmentStatus; created_at: string; shipper?: { company_name?: string } | null; match_return_from_booking_id?: string | null };
type OfferRow = { id: string; shipment_id: string; carrier_id: string; truck_id: string; offered_price_mad: number; offered_commission_percent?: number | null; offered_commission_mad?: number | null; return_from_booking_id?: string | null; note?: string | null; status: "pending" | "accepted" | "declined" | string; created_at: string; shipment?: Pick<ShipmentRow, "origin" | "destination" | "cargo_type" | "pickup_date" | "pickup_time" | "estimated_duration_hours" | "frequency" | "frequency_days" | "weight_tonnes" | "indicative_price_mad"> | null; truck?: Pick<TruckRow, "label" | "vehicle_type"> | null; carrier?: { company_name?: string; verification_status?: string } | null };
type BookingContact = { full_name?: string; company_name?: string; phone?: string };
type BookingRow = { id: string; shipment_id: string; offer_id: string; shipper_id: string; carrier_id: string; truck_id: string; accepted_price_mad: number; siftli_commission_percent: number; siftli_commission_mad: number; siftli_commission_included_in_total?: boolean; siftli_commission_status: "legacy" | "due" | "received"; siftli_commission_received_at?: string | null; cash_due_from_shipper: boolean; status: BookingStatus; created_at: string; updated_at?: string; delivered_at?: string | null; shipment?: Pick<ShipmentRow, "origin" | "destination" | "cargo_type" | "pickup_date" | "pickup_time" | "estimated_duration_hours" | "frequency" | "frequency_days" | "weight_tonnes"> | null; truck?: Pick<TruckRow, "label" | "vehicle_type"> | null; carrier?: BookingContact | null; shipper?: BookingContact | null };
type BookingReviewRow = { id: string; booking_id: string; reviewer_id: string; reviewee_id: string; rating: number; comment: string; is_demo: boolean; created_at: string };
type RatingSummary = { average: number; count: number };
type EarningsPeriod = "today" | "last_3_days" | "this_week" | "this_month" | "all_time";

function addCalendarDays(date: Date, count: number) {
  const result = new Date(date);
  result.setDate(result.getDate() + count);
  return result;
}

function earningsPeriodWindow(period: EarningsPeriod, now = new Date()) {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const end = new Date(now);
  if (period === "all_time") {
    const start = new Date(0);
    return { start, end, previousStart: start, previousEnd: start };
  }
  if (period === "today") {
    const previousStart = addCalendarDays(today, -1);
    return { start: today, end, previousStart, previousEnd: new Date(previousStart.getTime() + end.getTime() - today.getTime()) };
  }
  if (period === "last_3_days") {
    const duration = 3 * 24 * 60 * 60 * 1000;
    const start = new Date(end.getTime() - duration);
    const previousStart = new Date(start.getTime() - duration);
    return { start, end, previousStart, previousEnd: start };
  }
  if (period === "this_week") {
    const start = addCalendarDays(today, -((today.getDay() + 6) % 7));
    const previousStart = addCalendarDays(start, -7);
    return { start, end, previousStart, previousEnd: new Date(previousStart.getTime() + end.getTime() - start.getTime()) };
  }
  const start = new Date(today.getFullYear(), today.getMonth(), 1);
  const previousStart = new Date(today.getFullYear(), today.getMonth() - 1, 1);
  const previousEnd = new Date(Math.min(previousStart.getTime() + end.getTime() - start.getTime(), start.getTime()));
  return { start, end, previousStart, previousEnd };
}

async function attachBookingCounterpartyContacts(bookings: BookingRow[], viewerRole: AccountRole) {
  if (!bookings.length || viewerRole === "admin") return { bookings, error: null as Error | null };
  const { data, error } = await createClient().rpc("get_booking_party_contacts", {
    p_booking_ids: bookings.map((booking) => booking.id),
  });
  if (error) return { bookings, error };
  const contacts = new Map(((data ?? []) as (BookingContact & { booking_id: string })[]).map((contact) => [contact.booking_id, contact]));
  const withContacts = bookings.map((booking) => {
    const contact = contacts.get(booking.id);
    if (!contact) return booking;
    return viewerRole === "carrier"
      ? { ...booking, shipper: contact }
      : { ...booking, carrier: { ...booking.carrier, ...contact } };
  });
  return { bookings: withContacts, error: null as Error | null };
}

const activeCapacityBookingStatuses = new Set(["confirmed", "in_transit"]);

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

type CarrierDocument = {
  id: string; carrier_id: string; document_type: string; document_detail: string; truck_id: string | null;
  truck_label?: string; driver_name: string; document_issued_at: string | null; storage_path: string;
  review_status: string; review_notes: string; created_at: string;
  carrier?: { company_name?: string; full_name?: string } | null;
};
type AdminProfile = Pick<Profile, "id" | "role" | "full_name" | "company_name" | "phone" | "verification_status"> & { created_at?: string };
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

function shipmentDetailsLabel(shipment?: Pick<ShipmentRow, "cargo_type" | "weight_tonnes" | "pickup_date" | "pickup_time"> | null) {
  if (!shipment) return t("Shipment details unavailable");
  const weight = Number(shipment.weight_tonnes);
  const weightLabel = Number.isFinite(weight) ? `${weight.toLocaleString(currentLocale())} ${t("t")}` : t("Weight unavailable");
  const pickup = shipment.pickup_date ? shipmentPickupLabel(shipment) : t("Pickup date unavailable");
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
const shipmentStatuses = ["requested", "accepted", "in_transit", "delivered"] as const;
const pricingFieldKeys = [
  "diesel_price_mad", "flatbed_consumption_l_per_100km", "curtainsider_consumption_l_per_100km",
  "box_truck_consumption_l_per_100km", "refrigerated_consumption_l_per_100km", "driver_cost_per_hour_mad",
  "vehicle_cost_per_km_mad", "carrier_margin_percent",
  "platform_fee_percent", "road_distance_factor", "average_speed_kmh",
] as const;

function initials(value: string) {
  return value.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join("").toUpperCase() || "SF";
}

function dateLabel(value: string) {
  if (!value) return t("Not set");
  return new Date(`${value.slice(0, 10)}T12:00:00`).toLocaleDateString(currentLocale(), { day: "numeric", month: "short", year: "numeric" });
}

function pickupTimeLabel(value?: string | null) {
  const match = /^(\d{2}):(\d{2})/.exec(value ?? "08:00");
  if (!match) return "08:00";
  return new Intl.DateTimeFormat(currentLocale(), { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "UTC" })
    .format(new Date(Date.UTC(2020, 0, 1, Number(match[1]), Number(match[2]))));
}

function shipmentStartTimestamp(shipment: Pick<ShipmentRow, "pickup_date" | "pickup_time">) {
  const date = /^(\d{4})-(\d{2})-(\d{2})$/.exec(shipment.pickup_date ?? "");
  const time = /^(\d{2}):(\d{2})/.exec(shipment.pickup_time ?? "08:00");
  if (!date || !time) return null;
  return Date.UTC(Number(date[1]), Number(date[2]) - 1, Number(date[3]), Number(time[1]), Number(time[2]));
}

function shipmentDurationHours(shipment: Pick<ShipmentRow, "estimated_duration_hours">) {
  const duration = Number(shipment.estimated_duration_hours ?? 1);
  return Number.isFinite(duration) && duration > 0 ? duration : 1;
}

function moroccoWallClockTimestamp(value: string | null | undefined) {
  const instant = value ? Date.parse(value) : Number.NaN;
  if (!Number.isFinite(instant)) return null;
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Casablanca", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
  }).formatToParts(new Date(instant));
  const part = (type: Intl.DateTimeFormatPartTypes) => Number(parts.find((item) => item.type === type)?.value ?? 0);
  return Date.UTC(part("year"), part("month") - 1, part("day"), part("hour"), part("minute"), part("second"));
}

function bookingTurnaroundEndTimestamp(booking: BookingRow) {
  const start = booking.shipment ? shipmentStartTimestamp(booking.shipment) : null;
  if (start === null) return null;
  const estimatedEnd = start + shipmentDurationHours(booking.shipment!) * 60 * 60 * 1000;
  const deliveredAt = moroccoWallClockTimestamp(booking.delivered_at);
  return Math.max(estimatedEnd, deliveredAt ?? Number.NEGATIVE_INFINITY) + 5 * 60 * 60 * 1000;
}

function shipmentPriceForCarrier(shipment: ShipmentRow, fallbackCommissionPercent = 8) {
  if (!shipment.match_return_from_booking_id) return Number(shipment.indicative_price_mad);
  const operatingCost = Number(shipment.carrier_cost_mad);
  if (!Number.isFinite(operatingCost) || operatingCost <= 0) return Number(shipment.indicative_price_mad);
  const commissionRate = Number(shipment.siftli_commission_percent ?? fallbackCommissionPercent);
  return operatingCost + Math.round(operatingCost * Math.max(0, commissionRate) / 100);
}

function shipmentCarrierProfit(shipment: ShipmentRow, fallbackCommissionPercent = 8, fallbackMarginPercent = 20) {
  if (shipment.match_return_from_booking_id) return 0;
  const snapshot = shipment.price_breakdown;
  if (snapshot?.carrier_profit_mad != null && Number.isFinite(Number(snapshot.carrier_profit_mad))) {
    return Number(snapshot.carrier_profit_mad);
  }
  const totalPriceMad = Number(snapshot?.total_price_mad ?? shipment.indicative_price_mad);
  if (!Number.isFinite(totalPriceMad)) return null;
  const commissionPercent = Number(snapshot?.siftli_commission_percent ?? shipment.siftli_commission_percent ?? fallbackCommissionPercent);
  const commissionMad = snapshot?.siftli_commission_mad != null
    ? Number(snapshot.siftli_commission_mad)
    : shipment.siftli_commission_mad != null
      ? Number(shipment.siftli_commission_mad)
      : shipment.siftli_commission_included_in_price === true
        ? commissionIncludedInGrossPrice(totalPriceMad, commissionPercent)
        : Math.round(totalPriceMad * Math.max(0, commissionPercent) / 100);
  const carrierPriceMad = totalPriceMad - commissionMad;
  const savedOperatingCostMad = Number(snapshot?.carrier_cost_mad ?? shipment.carrier_cost_mad);
  if (Number.isFinite(savedOperatingCostMad) && savedOperatingCostMad > 0) {
    return Math.round(carrierPriceMad - savedOperatingCostMad);
  }
  return Math.round(carrierPriceMad * Math.max(0, fallbackMarginPercent) / 100);
}

function bookingCarrierProfit(booking: BookingRow, shipment: ShipmentRow | undefined, isReturnTrip: boolean, fallbackMarginPercent: number) {
  if (isReturnTrip || shipment?.match_return_from_booking_id || shipment?.price_breakdown?.is_return_trip) return 0;
  const snapshot = shipment?.price_breakdown;
  if (snapshot?.carrier_profit_mad != null && Number.isFinite(Number(snapshot.carrier_profit_mad))) {
    return Number(snapshot.carrier_profit_mad);
  }

  const acceptedPriceMad = Number(booking.accepted_price_mad);
  if (!Number.isFinite(acceptedPriceMad)) return 0;
  const commissionIncluded = booking.siftli_commission_included_in_total
    ?? shipment?.siftli_commission_included_in_price
    ?? false;
  const commissionMad = Number(booking.siftli_commission_mad ?? snapshot?.siftli_commission_mad ?? shipment?.siftli_commission_mad ?? 0);
  const carrierPriceMad = acceptedPriceMad - (commissionIncluded && Number.isFinite(commissionMad) ? commissionMad : 0);
  const savedOperatingCostMad = Number(snapshot?.carrier_cost_mad ?? shipment?.carrier_cost_mad);
  if (Number.isFinite(savedOperatingCostMad) && savedOperatingCostMad > 0) {
    return Math.round(carrierPriceMad - savedOperatingCostMad);
  }
  return Math.round(carrierPriceMad * Math.max(0, fallbackMarginPercent) / 100);
}

function carrierPriceBreakdown(
  shipment: ShipmentRow,
  estimate: ReturnType<typeof calculateTransportPrice> | null,
  fallbackCommissionPercent: number,
): CarrierPriceBreakdown | null {
  const snapshot = shipment.price_breakdown;
  const isReturnTrip = Boolean(shipment.match_return_from_booking_id);
  const commissionPercent = Number(snapshot?.siftli_commission_percent ?? shipment.siftli_commission_percent ?? fallbackCommissionPercent);
  const finite = (value: unknown, fallback = 0) => value != null && Number.isFinite(Number(value)) ? Number(value) : fallback;

  if (snapshot && [snapshot.fuel_mad, snapshot.driver_mad, snapshot.vehicle_mad, snapshot.toll_mad].every((value) => value != null && Number.isFinite(Number(value)))) {
    const fuelMad = finite(snapshot.fuel_mad);
    const driverMad = finite(snapshot.driver_mad);
    const vehicleMad = finite(snapshot.vehicle_mad);
    const tollMad = finite(snapshot.toll_mad);
    const operatingCostMad = Math.max(0, finite(snapshot.carrier_cost_mad, finite(shipment.carrier_cost_mad)));
    const componentSum = fuelMad + driverMad + vehicleMad + tollMad;
    const totalPriceMad = isReturnTrip
      ? shipmentPriceForCarrier(shipment, commissionPercent)
      : finite(snapshot.total_price_mad, Number(shipment.indicative_price_mad));
    const commissionMad = isReturnTrip
      ? Math.max(0, totalPriceMad - operatingCostMad)
      : finite(snapshot.siftli_commission_mad, finite(shipment.siftli_commission_mad));
    const carrierPriceMad = totalPriceMad - commissionMad;
    return {
      fuelMad, driverMad, vehicleMad, tollMad, tollKnown: snapshot.toll_known === true,
      roundingAdjustmentMad: finite(snapshot.rounding_adjustment_mad, operatingCostMad - componentSum),
      operatingCostMad, carrierPriceMad,
      carrierProfitMad: isReturnTrip ? 0 : finite(snapshot.carrier_profit_mad, carrierPriceMad - operatingCostMad),
      commissionPercent, commissionMad, totalPriceMad, isReturnTrip, isExact: true,
    };
  }

  if (!estimate) return null;
  const fuelMad = Math.round(estimate.fuelMad);
  const driverMad = Math.round(estimate.driverMad);
  const vehicleMad = Math.round(estimate.vehicleMad);
  const tollMad = Math.round(estimate.tollMad);
  const componentSum = fuelMad + driverMad + vehicleMad + tollMad;
  const savedOperatingCostMad = finite(shipment.carrier_cost_mad, 0);
  const operatingCostMad = Math.max(0, Math.round(savedOperatingCostMad > 0 ? savedOperatingCostMad : estimate.carrierCostMad));
  const roundingAdjustmentMad = operatingCostMad - componentSum;

  if (isReturnTrip) {
    const commissionMad = Math.round(operatingCostMad * Math.max(0, commissionPercent) / 100);
    const totalPriceMad = operatingCostMad + commissionMad;
    return {
      fuelMad, driverMad, vehicleMad, tollMad, tollKnown: estimate.tollKnown,
      roundingAdjustmentMad, operatingCostMad, carrierPriceMad: operatingCostMad, carrierProfitMad: 0,
      commissionPercent, commissionMad, totalPriceMad, isReturnTrip, isExact: false,
    };
  }

  const totalPriceMad = Number(shipment.indicative_price_mad);
  const commissionMad = shipment.siftli_commission_mad != null
    ? Math.max(0, Number(shipment.siftli_commission_mad))
    : shipment.siftli_commission_included_in_price === true
      ? commissionIncludedInGrossPrice(totalPriceMad, commissionPercent)
      : Math.round(totalPriceMad * commissionPercent / 100);
  const carrierPriceMad = totalPriceMad - commissionMad;
  return {
    fuelMad, driverMad, vehicleMad, tollMad, tollKnown: estimate.tollKnown,
    roundingAdjustmentMad, operatingCostMad, carrierPriceMad, carrierProfitMad: carrierPriceMad - operatingCostMad,
    commissionPercent, commissionMad, totalPriceMad, isReturnTrip, isExact: false,
  };
}

function shipmentPickupLabel(shipment: Pick<ShipmentRow, "pickup_date" | "pickup_time">) {
  return `${dateLabel(shipment.pickup_date)} · ${pickupTimeLabel(shipment.pickup_time)}`;
}

function truckHasBookingConflict(truckId: string, shipment: ShipmentRow, bookings: BookingRow[]) {
  const requestStart = shipmentStartTimestamp(shipment);
  if (requestStart === null) return false;
  const requestEnd = requestStart + shipmentDurationHours(shipment) * 60 * 60 * 1000;
  return bookings.some((booking) => {
    if (booking.truck_id !== truckId
      || !["confirmed", "in_transit", "delivered"].includes(booking.status)
      || !booking.shipment) return false;
    const bookedStart = shipmentStartTimestamp(booking.shipment);
    const blockedUntil = bookingTurnaroundEndTimestamp(booking);
    return bookedStart !== null && blockedUntil !== null
      && bookedStart < requestEnd && requestStart < blockedUntil;
  });
}

function truckHasActiveBooking(truckId: string, bookings: BookingRow[]) {
  return bookings.some((booking) => booking.truck_id === truckId && activeCapacityBookingStatuses.has(booking.status));
}

function defaultPickupSchedule() {
  const start = new Date();
  start.setSeconds(0, 0);
  start.setMinutes(Math.ceil(start.getMinutes() / 15) * 15);
  const date = new Date(start.getTime() - start.getTimezoneOffset() * 60_000).toISOString();
  return { date: date.slice(0, 10), time: `${String(start.getHours()).padStart(2, "0")}:${String(start.getMinutes()).padStart(2, "0")}` };
}

function localTodayString() {
  const date = new Date();
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
}

function statusLabel(value: string) {
  const labels: Record<string, string> = {
    requested: "Matching", accepted: "Booked", confirmed: "Booked", in_transit: "In transit",
    delivered: "Delivered", pending: "Pending review",
    declined: "Declined", approved: "Approved", rejected: "Rejected", not_required: "Not required",
    available: "Available", reserved: "Reserved", paused: "Paused", legacy: "Legacy settlement", due: "Commission due", received: "Commission received",
  };
  return t(labels[value] ?? value);
}

function StatusTag({ value, label }: { value: string; label?: string }) {
  return <span className={`market-status market-status-${value.replaceAll("_", "-")}`}>{t(label ?? statusLabel(value))}</span>;
}

function PageTitle({ kicker, title, description, action }: { kicker: string; title: string; description: string; action?: ReactNode }) {
  return <section className="welcome-row page-heading"><div><div className="eyebrow">{t(kicker)}</div><h1>{t(title)}</h1><p>{t(description)}</p></div>{action}</section>;
}

function Metric({ label, value, detail, icon: Icon }: { label: string; value: ReactNode; detail: string; icon: typeof Truck }) {
  return <article className="metric-card"><div className="metric-top"><span>{t(label)}</span><span className="metric-icon metric-icon-teal"><Icon size={17} /></span></div><div className="metric-value">{value}</div><div className="metric-caption">{t(detail)}</div></article>;
}

function AdminOverviewMetric({ label, value, detail, icon: Icon, change }: {
  label: string; value: ReactNode; detail: string; icon: typeof Truck;
  change?: { label: string; tone: "positive" | "negative" | "neutral"; title?: string };
}) {
  return <article className="admin-overview-metric">
    <div className="admin-overview-metric-top"><span>{t(label)}</span><span className="admin-overview-metric-icon"><Icon size={18} /></span></div>
    <div className="admin-overview-metric-value">{value}{change && <span className={`admin-overview-metric-change ${change.tone}`} title={t(change.title ?? "Compared with the previous period")}>{change.label}</span>}</div>
    <small>{t(detail)}</small>
  </article>;
}

function adminCommissionChartBuckets(period: EarningsPeriod, window: ReturnType<typeof earningsPeriodWindow>, bookings: BookingRow[]) {
  if (period === "today") {
    const start = new Date(window.start);
    return Array.from({ length: 24 }, (_, hour) => {
      const bucket = new Date(start);
      bucket.setHours(hour, 0, 0, 0);
      return bucket;
    });
  }
  if (period === "last_3_days") {
    const day = 24 * 60 * 60 * 1000;
    return Array.from({ length: 3 }, (_, index) => new Date(window.start.getTime() + index * day));
  }
  if (period === "this_week") return Array.from({ length: 7 }, (_, index) => addCalendarDays(window.start, index));
  if (period === "all_time") {
    const timestamps = bookings.map((booking) => Date.parse(booking.created_at))
      .filter((timestamp) => Number.isFinite(timestamp) && timestamp >= window.start.getTime() && timestamp < window.end.getTime());
    const firstDate = new Date(timestamps.length ? Math.min(...timestamps) : window.end.getTime());
    const firstMonth = new Date(firstDate.getFullYear(), firstDate.getMonth(), 1);
    const lastMonth = new Date(window.end.getFullYear(), window.end.getMonth(), 1);
    const monthCount = Math.max(1, (lastMonth.getFullYear() - firstMonth.getFullYear()) * 12 + lastMonth.getMonth() - firstMonth.getMonth() + 1);
    return Array.from({ length: monthCount }, (_, index) => new Date(firstMonth.getFullYear(), firstMonth.getMonth() + index, 1));
  }
  const dayCount = new Date(window.start.getFullYear(), window.start.getMonth() + 1, 0).getDate();
  return Array.from({ length: dayCount }, (_, index) => new Date(window.start.getFullYear(), window.start.getMonth(), index + 1));
}

function AdminCommissionChart({ bookings, period }: { bookings: BookingRow[]; period: EarningsPeriod }) {
  const window = earningsPeriodWindow(period);
  const buckets = adminCommissionChartBuckets(period, window, bookings);
  const totals = buckets.map(() => 0);
  for (const booking of bookings) {
    const timestamp = Date.parse(booking.created_at);
    if (!Number.isFinite(timestamp) || timestamp < window.start.getTime() || timestamp >= window.end.getTime()) continue;
    const createdAt = new Date(timestamp);
    const bucketIndex = period === "today"
      ? createdAt.getHours()
      : period === "last_3_days"
        ? Math.floor((timestamp - window.start.getTime()) / (24 * 60 * 60 * 1000))
        : period === "this_week"
          ? Math.round((Date.UTC(createdAt.getFullYear(), createdAt.getMonth(), createdAt.getDate()) - Date.UTC(window.start.getFullYear(), window.start.getMonth(), window.start.getDate())) / (24 * 60 * 60 * 1000))
          : period === "this_month"
            ? createdAt.getDate() - 1
            : (createdAt.getFullYear() - buckets[0].getFullYear()) * 12 + createdAt.getMonth() - buckets[0].getMonth();
    if (bucketIndex >= 0 && bucketIndex < totals.length) totals[bucketIndex] += Number(booking.siftli_commission_mad) || 0;
  }
  const highestBucket = Math.max(...totals);
  const chartStep = highestBucket > 0 ? 10 ** Math.floor(Math.log10(highestBucket)) : 1;
  const chartMaximum = highestBucket > 0 ? Math.ceil(highestBucket / chartStep) * chartStep : 1;
  const plot = { left: 76, right: 980, top: 16, bottom: 165 };
  const points = totals.map((amount, index) => ({
    x: plot.left + index * ((plot.right - plot.left) / (totals.length - 1)),
    y: plot.bottom - (amount / chartMaximum) * (plot.bottom - plot.top),
  }));
  const linePath = points.map((point, index) => `${index === 0 ? "M" : "L"} ${point.x} ${point.y}`).join(" ");
  const areaPath = `${linePath} L ${plot.right} ${plot.bottom} L ${plot.left} ${plot.bottom} Z`;
  const axisFormatter = new Intl.NumberFormat(currentLocale(), { notation: "compact", maximumFractionDigits: 1 });
  const monthDayFormatter = new Intl.DateTimeFormat(currentLocale(), { day: "numeric", month: "short" });
  const monthYearFormatter = new Intl.DateTimeFormat(currentLocale(), { month: "short", year: "2-digit" });
  const weekdayFormatter = new Intl.DateTimeFormat(currentLocale(), { weekday: "short" });
  const hourFormatter = new Intl.DateTimeFormat(currentLocale(), { hour: "2-digit" });
  const visibleLabel = (index: number) => period === "today"
    ? index % 3 === 0
    : period === "last_3_days" || period === "this_week"
      ? true
      : period === "all_time"
        ? index % Math.ceil(totals.length / 8) === 0 || index === totals.length - 1
      : index % 4 === 0 || index === totals.length - 1;
  const labelFor = (index: number) => period === "today"
    ? hourFormatter.format(buckets[index])
    : period === "this_week"
      ? weekdayFormatter.format(buckets[index])
      : period === "this_month"
        ? String(index + 1)
        : period === "all_time"
          ? monthYearFormatter.format(buckets[index])
          : monthDayFormatter.format(buckets[index]);

  return <section className="panel admin-overview-chart">
    <header className="admin-overview-chart-heading">
      <div><h2>{t("Siftli commissions during selected period")}</h2><p>{t("Commission generated by bookings created during this period.")}</p></div>
      <span className="admin-overview-chart-year">{t(period === "today" ? "Today" : period === "last_3_days" ? "Last 3 days" : period === "this_week" ? "This week" : period === "this_month" ? "This month" : "All time")}</span>
    </header>
    <div className="admin-overview-chart-plot">
      <svg className="admin-commission-chart" viewBox="0 0 1000 215" role="img" aria-label={t("Siftli commissions during selected period")}>
        <defs><linearGradient id="admin-commission-area" x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stopColor="#2563eb" stopOpacity=".2" /><stop offset="100%" stopColor="#2563eb" stopOpacity="0" /></linearGradient></defs>
        {[0, 0.25, 0.5, 0.75, 1].map((fraction) => {
          const y = plot.bottom - fraction * (plot.bottom - plot.top);
          return <g key={fraction}><line className="admin-chart-gridline" x1={plot.left} x2={plot.right} y1={y} y2={y} /><text className="admin-chart-axis-label" x={plot.left - 12} y={y + 4} textAnchor="end">{axisFormatter.format(chartMaximum * fraction)}</text></g>;
        })}
        <path className="admin-chart-area" d={areaPath} />
        <path className="admin-chart-line" d={linePath} />
        {totals.map((_, index) => visibleLabel(index) && <text key={index} className="admin-chart-month-label" x={points[index].x} y="202" textAnchor="middle">{labelFor(index)}</text>)}
      </svg>
      {!totals.some(Boolean) && <p className="admin-overview-chart-empty">{t("No carrier commissions recorded in this period.")}</p>}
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
  const [shipments, setShipments] = useState<ShipmentRow[]>([]);
  const [offers, setOffers] = useState<OfferRow[]>([]);
  const [bookings, setBookings] = useState<BookingRow[]>([]);
  const [bookingReviews, setBookingReviews] = useState<BookingReviewRow[]>([]);
  const [ratingSummaries, setRatingSummaries] = useState<Record<string, RatingSummary>>({});
  const [documents, setDocuments] = useState<CarrierDocument[]>([]);
  const [carrierProfiles, setCarrierProfiles] = useState<AdminProfile[]>([]);
  const [shipperProfiles, setShipperProfiles] = useState<AdminProfile[]>([]);
  const [pricing, setPricing] = useState<PricingParameters>(defaultPricingParameters);
  const [loading, setLoading] = useState(true);
  const [carrierRealtimeConnected, setCarrierRealtimeConnected] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [pageError, setPageErrorState] = useState("");
  const [pageErrorPage, setPageErrorPage] = useState<WorkspacePage | "workspace">(activePage);
  const [reloadKey, setReloadKey] = useState(0);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [newTruckOpen, setNewTruckOpen] = useState(false);
  const [docFile, setDocFile] = useState<File | null>(null);
  const [docType, setDocType] = useState<CarrierDocumentType>("company_registration");
  const [docDetail, setDocDetail] = useState("rc");
  const [docTruckId, setDocTruckId] = useState("");
  const [documentScope, setDocumentScope] = useState<CarrierDocumentScope>("company");
  const [docIssueDate, setDocIssueDate] = useState("");
  const [documentViewer, setDocumentViewer] = useState<{ document: CarrierDocument; url: string | null; loading: boolean } | null>(null);
  const [profileSaved, setProfileSaved] = useState(false);
  const [statusFilter, setStatusFilter] = useState("all");
  const [query, setQuery] = useState("");
  const [offerShipmentId, setOfferShipmentId] = useState<string | null>(null);
  const [pricingDraft, setPricingDraft] = useState<Record<string, string>>({});

  useEffect(() => {
    try {
      setSidebarCollapsed(window.localStorage.getItem(`siftli-sidebar-${role}`) === "collapsed");
    } catch {
      setSidebarCollapsed(false);
    }
  }, [role]);

  function toggleSidebar() {
    setSidebarCollapsed((collapsed) => {
      const nextCollapsed = !collapsed;
      try {
        window.localStorage.setItem(`siftli-sidebar-${role}`, nextCollapsed ? "collapsed" : "expanded");
      } catch {
        // The sidebar still works for this session when browser storage is unavailable.
      }
      return nextCollapsed;
    });
  }

  function setPageError(message: string, scope: WorkspacePage | "workspace" = activePage) {
    const providerErrorPrefixes = [
      "Some workspace data could not be loaded:",
      "Shipment request was not saved:",
      "Carrier response failed:",
      "Carrier selection failed:",
      "Trip status was not updated:",
      "Review was not saved:",
      "Truck was not saved:",
      "ADM vehicle class was not updated:",
      "Availability was not updated:",
      "Truck was not removed:",
      "Shipment request was not removed:",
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
      const [truckResult, shipmentResult, offerResult, bookingResult, documentResult, pricingResult, profileResult, shipperResult] = await Promise.all([
        role === "admin" ? supabase.from("trucks").select("*").order("created_at", { ascending: false }) : supabase.from("trucks").select("*").eq("carrier_id", auth.user.id).order("created_at", { ascending: false }),
        supabase.from("shipments").select("*,shipper:profiles!shipments_shipper_id_fkey(company_name)").order("created_at", { ascending: false }),
        supabase.from("carrier_offers").select("*,shipment:shipments!carrier_offers_shipment_id_fkey(origin,destination,cargo_type,pickup_date,pickup_time,estimated_duration_hours,frequency,frequency_days,weight_tonnes,indicative_price_mad),truck:trucks!carrier_offers_truck_id_fkey(label,vehicle_type),carrier:profiles!carrier_offers_carrier_id_fkey(company_name,verification_status)").order("created_at", { ascending: false }),
        role === "admin"
          ? supabase.from("bookings").select("*,shipment:shipments!bookings_shipment_id_fkey(origin,destination,cargo_type,pickup_date,pickup_time,estimated_duration_hours,frequency,frequency_days,weight_tonnes),truck:trucks!bookings_truck_id_fkey(label,vehicle_type),carrier:profiles!bookings_carrier_id_fkey(company_name),shipper:profiles!bookings_shipper_id_fkey(company_name,full_name,phone)").order("created_at", { ascending: false })
          : supabase.from("bookings").select("*,shipment:shipments!bookings_shipment_id_fkey(origin,destination,cargo_type,pickup_date,pickup_time,estimated_duration_hours,frequency,frequency_days,weight_tonnes),truck:trucks!bookings_truck_id_fkey(label,vehicle_type),carrier:profiles!bookings_carrier_id_fkey(company_name)").order("created_at", { ascending: false }),
        role === "admin" ? supabase.from("carrier_documents").select("*,carrier:profiles!carrier_documents_carrier_id_fkey(company_name,full_name)").order("created_at", { ascending: false }) : role === "shipper" ? supabase.from("carrier_documents").select("*").order("created_at", { ascending: false }) : supabase.from("carrier_documents").select("*").eq("carrier_id", auth.user.id).order("created_at", { ascending: false }),
        supabase.from("pricing_parameters").select("*").eq("id", 1).maybeSingle(),
        role === "admin" ? supabase.from("profiles").select("id,role,full_name,company_name,phone,verification_status,created_at").eq("role", "carrier").order("created_at", { ascending: false }) : Promise.resolve({ data: null, error: null }),
        role === "admin" ? supabase.from("profiles").select("id,role,full_name,company_name,phone,verification_status,created_at").eq("role", "shipper").order("created_at", { ascending: false }) : Promise.resolve({ data: null, error: null }),
      ]);
      if (!active) return;
      const firstError = [truckResult, shipmentResult, offerResult, bookingResult, documentResult, pricingResult, profileResult, shipperResult].find((item) => item.error)?.error;
      if (firstError) setPageError(`Some workspace data could not be loaded: ${firstError.message}`, "workspace");
      const loadedShipments = (shipmentResult.data ?? []) as ShipmentRow[];
      const loadedOffers = (offerResult.data ?? []) as OfferRow[];
      const rawBookings = (bookingResult.data ?? []) as BookingRow[];
      const bookingContacts = await attachBookingCounterpartyContacts(rawBookings, role);
      if (bookingContacts.error) setPageError(`Some workspace data could not be loaded: ${bookingContacts.error.message}`, "workspace");
      const loadedBookings = bookingContacts.bookings;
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
      setShipments(loadedShipments);
      setOffers(loadedOffers);
      setBookings(loadedBookings);
      setBookingReviews((reviewResult.data ?? []) as BookingReviewRow[]);
      setRatingSummaries(Object.fromEntries(((ratingResult.data ?? []) as { profile_id: string; average_rating: number; review_count: number }[]).map((item) => [item.profile_id, { average: Number(item.average_rating) || 0, count: Number(item.review_count) || 0 }])));
      const loadedDocuments = (documentResult.data ?? []) as CarrierDocument[];
      setDocuments(loadedDocuments.map((document) => ({
        ...document,
        truck_label: loadedTrucks.find((truck) => truck.id === document.truck_id)?.label,
      })));
      setCarrierProfiles((profileResult.data ?? []) as AdminProfile[]);
      setShipperProfiles((shipperResult.data ?? []) as AdminProfile[]);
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
    if (role !== "carrier" || !profile?.id || !isSupabaseConfigured()) {
      setCarrierRealtimeConnected(false);
      return;
    }

    const supabase = createClient();
    let active = true;
    let subscribed = false;
    const refreshCarrierMarketplace = async () => {
      const [shipmentResult, offerResult, bookingResult] = await Promise.all([
        supabase.from("shipments").select("*,shipper:profiles!shipments_shipper_id_fkey(company_name)").order("created_at", { ascending: false }),
        supabase.from("carrier_offers").select("*,shipment:shipments!carrier_offers_shipment_id_fkey(origin,destination,cargo_type,pickup_date,pickup_time,estimated_duration_hours,frequency,frequency_days,weight_tonnes,indicative_price_mad),truck:trucks!carrier_offers_truck_id_fkey(label,vehicle_type),carrier:profiles!carrier_offers_carrier_id_fkey(company_name,verification_status)").eq("carrier_id", profile.id).order("created_at", { ascending: false }),
        supabase.from("bookings").select("*,shipment:shipments!bookings_shipment_id_fkey(origin,destination,cargo_type,pickup_date,pickup_time,estimated_duration_hours,frequency,frequency_days,weight_tonnes),truck:trucks!bookings_truck_id_fkey(label,vehicle_type),carrier:profiles!bookings_carrier_id_fkey(company_name)").eq("carrier_id", profile.id).order("created_at", { ascending: false }),
      ]);
      if (active && !shipmentResult.error) setShipments((shipmentResult.data ?? []) as ShipmentRow[]);
      if (active && !offerResult.error) setOffers((offerResult.data ?? []) as OfferRow[]);
      if (active && !bookingResult.error) {
        const contacts = await attachBookingCounterpartyContacts((bookingResult.data ?? []) as BookingRow[], "carrier");
        if (active) setBookings(contacts.bookings);
      }
    };
    const channel = supabase
      .channel(`carrier-marketplace-shipments-${profile.id}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "shipments" }, () => {
        void refreshCarrierMarketplace();
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "bookings", filter: `carrier_id=eq.${profile.id}` }, () => {
        void refreshCarrierMarketplace();
      })
      .subscribe((status) => {
        subscribed = status === "SUBSCRIBED";
        if (active) setCarrierRealtimeConnected(subscribed);
      });
    const fallbackTimer = window.setInterval(() => {
      if (!subscribed) void refreshCarrierMarketplace();
    }, 45_000);

    return () => {
      active = false;
      window.clearInterval(fallbackTimer);
      void supabase.removeChannel(channel);
    };
  }, [role, profile?.id]);

  useEffect(() => {
    if (role !== "shipper" || !profile?.id || !isSupabaseConfigured()) return;

    const supabase = createClient();
    let active = true;
    let subscribed = false;
    const refreshShipperOffers = () => {
      if (active) setReloadKey((key) => key + 1);
    };
    const channel = supabase
      .channel(`shipper-marketplace-offers-${profile.id}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "carrier_offers" }, refreshShipperOffers)
      .on("postgres_changes", { event: "*", schema: "public", table: "shipments", filter: `shipper_id=eq.${profile.id}` }, refreshShipperOffers)
      .on("postgres_changes", { event: "*", schema: "public", table: "bookings", filter: `shipper_id=eq.${profile.id}` }, refreshShipperOffers)
      .subscribe((status) => { subscribed = status === "SUBSCRIBED"; });
    const fallbackTimer = window.setInterval(() => {
      if (!subscribed) refreshShipperOffers();
    }, 45_000);

    return () => {
      active = false;
      window.clearInterval(fallbackTimer);
      void supabase.removeChannel(channel);
    };
  }, [role, profile?.id]);

  const myShipments = useMemo(() => role === "shipper" ? shipments.filter((shipment) => shipment.shipper_id === profile?.id) : shipments, [role, shipments, profile?.id]);
  const myOffers = useMemo(() => role === "carrier" ? offers.filter((offer) => offer.carrier_id === profile?.id) : offers, [role, offers, profile?.id]);
  const pendingOffers = offers.filter((offer) => offer.status === "pending"
    && myShipments.some((shipment) => shipment.id === offer.shipment_id && shipment.status === "requested"));
  const completedBookings = bookings.filter((booking) => booking.status === "delivered");
  const activeBookings = bookings.filter((booking) => booking.status === "confirmed" || booking.status === "in_transit");
  const pendingCarriers = carrierProfiles.filter((carrier) => carrier.verification_status === "pending");
  const roleLabel = role === "shipper" ? "Shipper" : role === "carrier" ? "Carrier" : "Admin";
  const person = profile?.full_name || t("Account owner");

  const pageItems: PageItem[] = role === "shipper" ? [
    { id: "overview", label: "Requests", icon: LayoutDashboard }, { id: "shipments", label: "Shipments", icon: Package },
    { id: "offers", label: "Carrier responses", icon: FileText }, { id: "reviews", label: "Reviews", icon: Star }, { id: "profile", label: "Company profile", icon: Building2 },
  ] : role === "carrier" ? [
    { id: "overview", label: "Overview", icon: LayoutDashboard }, { id: "loads", label: "Load board", icon: Package },
    { id: "offers", label: "Responses & bookings", icon: FileText }, { id: "reviews", label: "Reviews", icon: Star }, { id: "fleet", label: "Fleet & availability", icon: Truck },
    { id: "documents", label: "Documents", icon: FileCheck2 }, { id: "earnings", label: "Earnings", icon: Wallet }, { id: "profile", label: "Company profile", icon: Building2 },
  ] : [
    { id: "overview", label: "Overview", icon: LayoutDashboard }, { id: "carriers", label: "Carriers", icon: Truck },
    { id: "operations", label: "Offers by shipment", icon: Package }, { id: "transactions", label: "Transactions", icon: Wallet }, { id: "pricing", label: "Pricing settings", icon: Wallet },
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
    const pickupDate = String(values.get("pickupDate") ?? "");
    const pickupTime = String(values.get("pickupTime") ?? "");
    const vehicleTypes = values.getAll("vehicleType").map(String);
    const quantities = values.getAll("quantity").map(Number);
    const cargos = values.getAll("cargo").map(String);
    const weights = values.getAll("weight").map(Number);
    if (!pickupDate || !/^([01]\d|2[0-3]):[0-5]\d$/.test(pickupTime) || !vehicleTypes.length || vehicleTypes.length > 100
      || quantities.length !== vehicleTypes.length || cargos.length !== vehicleTypes.length || weights.length !== vehicleTypes.length) {
      setPageError(t("Add at least one valid truck group and a pickup date."));
      return;
    }
    if (new Date(`${pickupDate}T${pickupTime}:00`).getTime() <= Date.now()) {
      setPageError(t("Choose a pickup time in the future."));
      return;
    }
    if (vehicleTypes.some((type) => !truckTypes.includes(type as (typeof truckTypes)[number]))
      || cargos.some((cargo) => !cargoTypes.includes(cargo as (typeof cargoTypes)[number]))
      || quantities.some((quantity) => !Number.isInteger(quantity) || quantity < 1 || quantity > 100)
      || weights.some((weight) => !Number.isFinite(weight) || weight < 0.1 || weight > 100)) {
      setPageError(t("Enter a valid truck type, quantity, cargo type and weight for every group."));
      return;
    }
    const totalTrucks = quantities.reduce((total, quantity) => total + quantity, 0);
    if (totalTrucks > 100) {
      setPageError(t("A grouped request can include up to 100 trucks."));
      return;
    }
    const submittedFrequency = String(values.get("frequency") ?? "once");
    const frequencyDays = [...new Set(values.getAll("frequencyDays").map(Number))].sort((first, second) => first - second);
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
    const durationHours = Math.round(routeEstimate.durationHours * 100) / 100;
    const defaultAdmToll = await fetchAdmTollQuote(origin, destination, 3, distanceKm).catch(() => null);
    const shipmentRows = vehicleTypes.flatMap((vehicleType, index) => {
      const estimate = calculateTransportPrice(distanceKm, vehicleType as (typeof truckTypes)[number], pricing, weights[index], defaultAdmToll, durationHours);
      return Array.from({ length: quantities[index] }, () => ({
        origin, destination, cargo_type: cargos[index], pickup_date: pickupDate, pickup_time: pickupTime,
        estimated_duration_hours: durationHours, weight_tonnes: weights[index],
        frequency: submittedFrequency, frequency_days: frequencyDays, vehicle_type: vehicleType,
        indicative_price_mad: estimate.recommendedPriceMad, carrier_cost_mad: estimate.carrierCostMad, siftli_commission_included_in_price: true,
        siftli_commission_percent: pricing.platform_fee_percent, siftli_commission_mad: estimate.carrierCommissionMad, distance_km: distanceKm,
        selected_truck_id: null, selected_carrier_name: null, selected_truck_label: null,
      }));
    });
    if (shipmentRows.some((row) => !Number.isSafeInteger(row.indicative_price_mad) || row.indicative_price_mad <= 0)) {
      setBusy(false);
      setPageError("The route estimate is unavailable. Check the pricing settings and try again.");
      return;
    }
    const { error } = await createClient().from("shipments").insert(shipmentRows);
    setBusy(false);
    if (error) { setPageError(`Shipment request was not saved: ${error.message}`); return; }
    form.reset();
    setReloadKey((key) => key + 1);
    navigateToPage("shipments");
    ping("Truck requests created at their calculated fixed prices. Carriers can accept or decline each one.");
  }

  async function removeShipmentRequest(shipment: ShipmentRow) {
    if (!profile || role !== "shipper" || shipment.shipper_id !== profile.id) return;
    if (shipment.status !== "requested" || bookings.some((booking) => booking.shipment_id === shipment.id)) {
      setPageError("Only an open shipment request without a confirmed booking can be removed.");
      return;
    }
    if (!window.confirm(t("Remove this open request? Its carrier responses will also be removed."))) return;

    setPageError("");
    setBusy(true);
    const { error } = await createClient().rpc("remove_unbooked_shipment", { p_shipment_id: shipment.id });
    setBusy(false);
    if (error) { setPageError(`Shipment request was not removed: ${error.message}`); return; }
    if (offerShipmentId === shipment.id) setOfferShipmentId(null);
    setReloadKey((key) => key + 1);
    ping("Open shipment request removed.");
  }

  async function respondToShipment(shipment: ShipmentRow, truck: TruckRow, accept: boolean) {
    setBusy(true);
    const { data: offerId, error } = await createClient().rpc("carrier_respond_to_shipment", {
      p_shipment_id: shipment.id,
      p_truck_id: truck.id,
      p_accept: accept,
      p_return_from_booking_id: shipment.match_return_from_booking_id ?? null,
    });
    setBusy(false);
    if (error) { setPageError(`Carrier response failed: ${error.message}`); return; }
    if (accept && typeof offerId !== "string") { setPageError("The offer could not be saved. Refresh the page and try again."); return; }
    setReloadKey((key) => key + 1);
    ping(accept ? "Your fixed-price response was sent. The shipper will review your documents and choose a carrier." : "Shipment declined.");
  }

  async function selectCarrierOffer(offer: OfferRow) {
    setBusy(true);
    const { error } = await createClient().rpc("shipper_select_carrier_offer", {
      p_offer_id: offer.id,
      p_documents_verified: true,
    });
    setBusy(false);
    if (error) { setPageError(`Carrier selection failed: ${error.message}`); return; }
    setReloadKey((key) => key + 1);
    setOfferShipmentId(null);
    ping("Carrier selected. The shipment is now booked at the fixed recommended price.");
  }

  async function updateTrip(booking: BookingRow, status: "in_transit" | "delivered") {
    setBusy(true);
    const { error } = await createClient().rpc("update_booking_status", { p_booking_id: booking.id, p_status: status });
    setBusy(false);
    if (error) { setPageError(`Trip status was not updated: ${error.message}`); return; }
    setReloadKey((key) => key + 1);
    ping(status === "delivered" ? "Trip marked delivered." : "Trip marked in transit.");
  }

  async function setCommissionReceived(booking: BookingRow, received: boolean) {
    setBusy(true);
    const { error } = await createClient().rpc("admin_update_carrier_commission", {
      p_booking_id: booking.id,
      p_received: received,
    });
    setBusy(false);
    if (error) { setPageError(`Carrier commission status was not updated: ${error.message}`); return; }
    setReloadKey((key) => key + 1);
    ping(received ? "Carrier commission marked as received." : "Carrier commission marked as due.");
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

  async function addTruck(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(event.currentTarget);
    if (!profile || profile.verification_status !== "approved" || missingCompanyDocumentRequirements(documents).length > 0) {
      setPageError("Company documents must be approved before you can add a truck.");
      navigateToPage("documents");
      return;
    }
    const cargo = String(values.get("cargoTypes") ?? "General cargo").split(",").map((value) => {
      const trimmed = value.trim();
      return cargoTypes.find((item) => t(item).toLocaleLowerCase() === trimmed.toLocaleLowerCase()) ?? trimmed;
    }).filter(Boolean);
    const destinations = String(values.get("destinations") ?? "").split(",").map((value) => {
      const trimmed = value.trim();
      return cityNames.find((city) => t(city).toLocaleLowerCase() === trimmed.toLocaleLowerCase()) ?? canonicalCity(trimmed) ?? trimmed;
    }).filter(Boolean);
    setBusy(true);
    const { data: addedTruck, error } = await createClient().from("trucks").insert({
      carrier_id: profile?.id, label: String(values.get("label") ?? "").trim(),
      vehicle_type: String(values.get("vehicleType") ?? "Container truck"),
      adm_class: Number(values.get("admClass")),
      capacity_tonnes: Number(values.get("capacity") ?? 0), home_city: String(values.get("homeCity") ?? "").trim(),
      destination_cities: destinations, cargo_types: cargo,
      driver_name: String(values.get("driverName") ?? "").trim(),
      driver_phone: String(values.get("driverPhone") ?? "").trim(),
      available_from: String(values.get("availableFrom") ?? new Date().toISOString().slice(0, 10)), is_available: true,
    }).select("id").single();
    setBusy(false);
    if (error) { setPageError(`Truck was not saved: ${error.message}`); return; }
    form.reset();
    setNewTruckOpen(false);
    setDocTruckId(addedTruck.id);
    setDocType("vehicle_registration");
    setDocDetail("registration_card");
    setDocumentScope("truck");
    setReloadKey((key) => key + 1);
    navigateToPage("documents");
    ping("Truck added. Submit its vehicle and driver documents for approval to make it eligible.");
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
    const scope = carrierDocumentScope(docType, docDetail);
    const needsTruck = carrierDocumentNeedsTruck(docType, docDetail);
    const needsDriver = carrierDocumentNeedsDriver(docType);
    const needsIssueDate = carrierDocumentNeedsIssueDate(docType, docDetail);
    const assignedTruck = trucks.find((truck) => truck.id === docTruckId);
    const issueDate = String(new FormData(form).get("documentIssuedAt") ?? "");
    if (scope !== documentScope) { setPageError("Choose a document type from the selected document category."); return; }
    if (needsTruck && !docTruckId) { setPageError("Choose the truck this document belongs to."); return; }
    if (needsDriver && (!assignedTruck || assignedTruck.driver_name.trim().length < 2)) { setPageError("Add the assigned driver's information to this truck first."); return; }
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
      driver_name: needsDriver ? assignedTruck!.driver_name.trim() : "",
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
      setPageError("Diesel and fuel consumption must be positive; carrier margin must be below 90% and carrier commission at most 100%.");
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
    if (!isTruckDocumentEligible(truck, documents)) return false;
    if (cityKey(truck.home_city) !== cityKey(shipment.origin)) return false;
    if (truck.destination_cities.length && !truck.destination_cities.some((city) => cityKey(city) === cityKey(shipment.destination))) return false;
    return !truckHasBookingConflict(truck.id, shipment, bookings);
  });
  const returnBookingForTruck = (shipment: ShipmentRow, truck: TruckRow) => {
    if (!Number.isFinite(Number(shipment.carrier_cost_mad)) || Number(shipment.carrier_cost_mad) <= 0
      || !truckSupportsShipment(truck, shipment)
      || !isTruckDocumentEligible(truck, documents)
      || (truck.destination_cities.length && !truck.destination_cities.some((city) => cityKey(city) === cityKey(shipment.destination)))) return null;
    const requestStart = shipmentStartTimestamp(shipment);
    if (requestStart === null) return null;
    return bookings.find((booking) => {
      if (booking.truck_id !== truck.id || booking.carrier_id !== profile?.id
        || !["confirmed", "in_transit", "delivered"].includes(booking.status)
        || !booking.shipment) return false;
      if (cityKey(booking.shipment.destination) !== cityKey(shipment.origin)
        || cityKey(booking.shipment.origin) !== cityKey(shipment.destination)) return false;
      const readyAt = bookingTurnaroundEndTimestamp(booking);
      return readyAt !== null && requestStart >= readyAt && !truckHasBookingConflict(truck.id, shipment, bookings);
    }) ?? null;
  };
  const carrierMatchForShipment = (shipment: ShipmentRow) => {
    const directTruck = directCompatibleTrucksFor(shipment)[0];
    if (directTruck) return { truck: directTruck, returnFromBooking: null as BookingRow | null };
    for (const truck of trucks) {
      const returnFromBooking = returnBookingForTruck(shipment, truck);
      if (returnFromBooking) return { truck, returnFromBooking };
    }
    return null;
  };
  const carrierMissingCompanyDocuments = role === "carrier" && profile
    ? missingCompanyDocumentRequirements(documents)
    : [];
  const carrierTruckDocumentIssueCount = role === "carrier" && profile?.verification_status === "approved"
    ? trucks.filter((truck) => truck.carrier_id === profile.id && missingTruckDocumentRequirements(truck, documents).length > 0).length
    : 0;
  const carrierCanBrowseLoads = role !== "carrier"
    || (profile?.verification_status === "approved" && carrierMissingCompanyDocuments.length === 0);
  const carrierCanRespondToLoads = role !== "carrier"
    || (profile?.verification_status === "approved" && carrierMissingCompanyDocuments.length === 0);
  const matchingShipments = carrierCanBrowseLoads
    ? shipments.flatMap((shipment) => {
      if (shipment.status !== "requested"
        || offers.some((offer) => offer.shipment_id === shipment.id && offer.carrier_id === profile?.id)) return [];
      const match = carrierMatchForShipment(shipment);
      return match ? [{ ...shipment, match_return_from_booking_id: match.returnFromBooking?.id ?? null }] : [];
    })
    : [];
  const filteredShipments = myShipments.filter((shipment) => {
    const matchesQuery = !query || `${shipment.id} ${shipment.origin} ${shipment.destination} ${shipment.cargo_type}`.toLowerCase().includes(query.toLowerCase());
    return matchesQuery && (statusFilter === "all" || shipment.status === statusFilter);
  });
  return (
    <div className={`dashboard-shell functional-workspace workspace-no-topbar ${sidebarCollapsed ? "workspace-sidebar-collapsed" : ""}`} id={`workspace-${role}`} data-language={language}>
      <aside className={`sidebar ${mobileNavOpen ? "sidebar-open" : ""}`}>
        <div className="sidebar-brand-row">
          <button className="brand-lockup functional-brand" type="button" onClick={onBackToMarketplace} title={t("Siftli workspace home")}>
            <img className="brand-mark" src="/brand/siftli-mark.svg" alt="" />
            <span className="brand-copy"><strong className="brand-name">{t("siftli")}</strong><span className="brand-descriptor">{t("FREIGHT, IN MOTION")}</span></span>
          </button>
          <button className="icon-button sidebar-collapse-toggle" type="button" aria-label={t(sidebarCollapsed ? "Expand navigation" : "Collapse navigation")} title={t(sidebarCollapsed ? "Expand navigation" : "Collapse navigation")} onClick={toggleSidebar}>
            {language === "ar"
              ? sidebarCollapsed ? <ChevronLeft size={17} /> : <ChevronRight size={17} />
              : sidebarCollapsed ? <ChevronRight size={17} /> : <ChevronLeft size={17} />}
          </button>
          <button className="icon-button mobile-close" aria-label={t("Close navigation")} onClick={() => setMobileNavOpen(false)}><X size={18} /></button>
        </div>
        <div className="nav-label">{t("WORKSPACE")}</div>
        <nav className="side-nav" aria-label={`${t(roleLabel)} ${t("Navigation")}`}>
          {pageItems.map(({ id, label, icon: Icon }) => {
            const count = id === "loads" && role === "carrier"
              ? matchingShipments.length
              : id === "offers" && role === "shipper"
                ? pendingOffers.filter((offer) => myShipments.some((shipment) => shipment.id === offer.shipment_id)).length
                : null;
            return (
              <button
                className={`nav-item nav-button ${activePage === id ? "nav-item-active" : ""}`}
                key={id}
                type="button"
                aria-label={t(label)}
                aria-current={activePage === id ? "page" : undefined}
                title={sidebarCollapsed ? t(label) : undefined}
                onClick={() => navigateToPage(id)}
              >
                <Icon size={19} />
                <span className="nav-item-label">{t(label)}</span>
                {count !== null && <span className="nav-count">{count}</span>}
              </button>
            );
          })}
        </nav>
        <div className="sidebar-controls">
          <div className="sidebar-language"><LanguageToggle /></div>
          <button className="icon-button sidebar-refresh" type="button" aria-label={t("Refresh workspace data")} title={t("Refresh workspace data")} disabled={loading || busy} onClick={() => setReloadKey((key) => key + 1)}><RefreshCw size={16} /></button>
        </div>
        {carrierTruckDocumentIssueCount > 0 && <button className="sidebar-doc-warning" type="button" title={t("Review fleet documents")} aria-label={t("Truck documents need attention") + ` (${carrierTruckDocumentIssueCount})`} onClick={() => navigateToPage("fleet")}>
          <ShieldCheck className="sidebar-doc-warning-icon" size={17} aria-hidden="true" />
          <span className="sidebar-doc-warning-copy"><strong>{t("Truck documents need attention")}</strong></span>
          <ArrowRight className="sidebar-doc-warning-arrow" size={14} aria-hidden="true" />
        </button>}
        <div className="sidebar-spacer" />
        <div className="sidebar-profile"><div className="avatar">{initials(person)}</div><span className="profile-copy"><strong>{person}</strong><small>{t(roleLabel)} {t("account")}</small></span><button type="button" className="functional-signout" onClick={signOut} aria-label={t("Sign out")}><X size={15} /></button></div>
      </aside>
      {mobileNavOpen && <button className="sidebar-scrim" aria-label={t("Close navigation")} onClick={() => setMobileNavOpen(false)} />}
      <main className="dashboard-main">
        <div className="dashboard-content functional-content">
          <button className="icon-button workspace-mobile-menu" type="button" aria-label={t("Open navigation")} onClick={() => setMobileNavOpen(true)}><Menu size={18} /></button>
          {loading && <div className="functional-empty"><span className="empty-icon"><CircleHelp size={19} /></span><strong>{t("Loading your workspace…")}</strong></div>}
          {!loading && pageError && (pageErrorPage === "workspace" || pageErrorPage === activePage) && <div className="functional-alert" role="alert"><CircleHelp size={16} />{t(pageError)}{pageError.includes("Sign in") && <Button variant="secondary" onClick={onBackToMarketplace}>{t("Back to Siftli")}</Button>}</div>}
          {!loading && profile && (!pageError || (pageErrorPage !== "workspace" && pageErrorPage !== activePage)) && <>
            {role === "shipper" && <ShipperPages activePage={activePage} onNavigate={navigateToPage} onViewOffersForShipment={navigateToShipmentOffers} onRemoveShipmentRequest={removeShipmentRequest} onSelectCarrierOffer={selectCarrierOffer} offerShipmentId={offerShipmentId} profile={profile} shipments={myShipments} offers={offers.filter((offer) => myShipments.some((shipment) => shipment.id === offer.shipment_id))} bookings={bookings.filter((booking) => booking.shipper_id === profile.id)} documents={documents} onOpenDocument={openDocument} bookingReviews={bookingReviews} ratingSummaries={ratingSummaries} onSubmitReview={submitBookingReview} pricing={pricing} filteredShipments={filteredShipments} query={query} setQuery={setQuery} statusFilter={statusFilter} setStatusFilter={setStatusFilter} onCreateShipment={saveShipment} busy={busy} onSaveProfile={saveCompany} profileSaved={profileSaved} />}
            {role === "carrier" && <CarrierPages activePage={activePage} profile={profile} trucks={trucks.filter((truck) => truck.carrier_id === profile.id)} shipments={shipments} loads={matchingShipments} canRespondToLoads={carrierCanRespondToLoads} offers={myOffers} bookings={bookings.filter((booking) => booking.carrier_id === profile.id)} bookingReviews={bookingReviews} ratingSummaries={ratingSummaries} onSubmitReview={submitBookingReview} documents={documents} pricing={pricing} busy={busy} realtimeConnected={carrierRealtimeConnected} onNavigate={navigateToPage} onRespondToShipment={respondToShipment} onUpdateTrip={updateTrip} onAddTruck={addTruck} onSetTruckAdmClass={updateTruckAdmClass} newTruckOpen={newTruckOpen} setNewTruckOpen={setNewTruckOpen} onToggleTruck={toggleTruck} onRemoveTruck={removeTruck} docFile={docFile} setDocFile={setDocFile} docType={docType} setDocType={setDocType} docDetail={docDetail} setDocDetail={setDocDetail} docTruckId={docTruckId} setDocTruckId={setDocTruckId} documentScope={documentScope} setDocumentScope={setDocumentScope} docIssueDate={docIssueDate} setDocIssueDate={setDocIssueDate} onUploadDocument={uploadDocument} onSaveProfile={saveCompany} profileSaved={profileSaved} />}
            {role === "admin" && <AdminPages activePage={activePage} onNavigate={navigateToPage} pendingCarriers={pendingCarriers} carriers={carrierProfiles} shippers={shipperProfiles} trucks={trucks} documents={documents} shipments={shipments} offers={offers} bookings={bookings} pricing={pricing} pricingDraft={pricingDraft} setPricingDraft={setPricingDraft} busy={busy} onReviewCarrier={reviewCarrier} onOpenDocument={openDocument} onReviewDocument={reviewDocument} onUpdateShipment={updateAdminShipment} onSavePricing={savePricing} onSetCommissionReceived={setCommissionReceived} />}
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
  activePage: string; onNavigate: (page: WorkspacePage) => void; onViewOffersForShipment: (shipmentId: string) => void; onRemoveShipmentRequest: (shipment: ShipmentRow) => void; onSelectCarrierOffer: (offer: OfferRow) => void; offerShipmentId: string | null; profile: Profile; shipments: ShipmentRow[]; offers: OfferRow[]; bookings: BookingRow[]; documents: CarrierDocument[]; onOpenDocument: (document: CarrierDocument) => void; bookingReviews: BookingReviewRow[]; ratingSummaries: Record<string, RatingSummary>; onSubmitReview: (bookingId: string, rating: number, comment: string) => void; pricing: PricingParameters; filteredShipments: ShipmentRow[];
  query: string; setQuery: (value: string) => void; statusFilter: string; setStatusFilter: (value: string) => void;
  onCreateShipment: (event: FormEvent<HTMLFormElement>) => void; busy: boolean;
  onSaveProfile: (event: FormEvent<HTMLFormElement>) => void; profileSaved: boolean;
}) {
  const { activePage, shipments, offers, bookings, profile } = props;
  const focusedShipment = shipments.find((shipment) => shipment.id === props.offerShipmentId) ?? null;
  const confirmedBookings = bookings.filter((booking) => booking.status === "confirmed" || booking.status === "in_transit");
  const scopedConfirmedBookings = props.offerShipmentId
    ? confirmedBookings.filter((booking) => booking.shipment_id === props.offerShipmentId)
    : confirmedBookings;
  const activeShipmentIds = new Set(shipments.filter((shipment) => shipment.status === "requested").map((shipment) => shipment.id));
  const openOffers = offers.filter((offer) => activeShipmentIds.has(offer.shipment_id) && offer.status === "pending");
  const offersToDisplay = props.offerShipmentId
    ? openOffers.filter((offer) => offer.shipment_id === props.offerShipmentId)
    : openOffers;
  const groupedOffers = new Map<string, OfferRow[]>();
  for (const offer of offersToDisplay) groupedOffers.set(offer.shipment_id, [...(groupedOffers.get(offer.shipment_id) ?? []), offer]);
  const groupedBookings = new Map<string, BookingRow[]>();
  for (const booking of scopedConfirmedBookings) groupedBookings.set(booking.shipment_id, [...(groupedBookings.get(booking.shipment_id) ?? []), booking]);
  const offerCountByShipment = offers.reduce<Record<string, number>>((counts, offer) => {
    counts[offer.shipment_id] = (counts[offer.shipment_id] ?? 0) + 1;
    return counts;
  }, {});
  const pendingOfferCount = openOffers.length;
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
      <PageTitle kicker="SHIPPER WORKSPACE" title={t("Good to see you, {name}", { name: profile.full_name || profile.company_name })} description="Create shipment requests, review carrier responses and track confirmed trips." action={<Button onClick={() => props.onNavigate("overview")}><Plus size={16} />{t("New shipment")}</Button>} />
      <div className="metrics-grid"><Metric label="Open shipments" value={shipments.filter((item) => item.status === "requested").length} detail="Waiting for carrier decisions" icon={Package} /><Metric label="Offers awaiting your choice" value={pendingOfferCount} detail="Review documents, then choose a carrier" icon={FileText} /><Metric label="Confirmed trips" value={confirmed.length} detail="Bookings linked to your company" icon={Truck} /><Metric label="Completed freight" value={`${bookings.filter((item) => item.status === "delivered").reduce((sum, item) => sum + item.accepted_price_mad, 0).toLocaleString(currentLocale())} MAD`} detail="Delivered booking value" icon={Wallet} /></div>
      <section className="panel functional-panel"><PanelHeader title="Your shipments" description="Search your requests, check carrier responses and follow each trip." /><ShipmentToolbar query={props.query} setQuery={props.setQuery} status={props.statusFilter} setStatus={props.setStatusFilter} /><ShipmentTable shipments={props.filteredShipments} showCompany={false} offerCountByShipment={offerCountByShipment} bookedShipmentIds={new Set(bookings.map((booking) => booking.shipment_id))} busy={props.busy} onViewOffers={props.onViewOffersForShipment} onRemoveRequest={props.onRemoveShipmentRequest} /><div className="functional-panel-foot"><span>{props.filteredShipments.length} {t("shipments shown")}</span><button type="button" onClick={() => props.onNavigate("overview")}>{t("Create shipment")} <ArrowRight size={13} /></button></div></section>
    </>}
    {activePage === "offers" && <>
      <PageTitle kicker="SHIPPER WORKSPACE" title="Carrier responses" description="Review the documents of carriers who accepted your fixed price, then choose one to book." />
      <section className="panel functional-panel" id="selected-offers">
        <PanelHeader title="Booked shipments" description="A shipment is booked only after you choose one of the carriers who accepted." />
        {groupedBookings.size ? <div className="shipment-offer-groups">{[...groupedBookings].map(([shipmentId, shipmentBookings]) => { const shipment = shipments.find((item) => item.id === shipmentId); return <section className="shipment-offer-group" key={shipmentId}><div className="shipment-offer-group-heading"><div><strong>{shipment ? `${shipmentReference(shipment.id)} · ${shipmentRouteLabel(shipment)}` : t("Shipment unavailable")}</strong>{shipment && <small>{shipmentDetailsLabel(shipment)}</small>}</div><span className="count-badge">{shipmentBookings.length}</span></div><div className="functional-list">{shipmentBookings.map((booking) => <BookingCashCard key={booking.id} booking={booking} documents={props.documents} onOpenDocument={props.onOpenDocument} isReturnTrip={offers.some((offer) => offer.id === booking.offer_id && Boolean(offer.return_from_booking_id))} />)}</div></section>; })}</div> : <EmptyState title="No confirmed shipments yet" detail="Your chosen carriers and bookings will appear here." />}
      </section>
      <section className="panel functional-panel">
        <PanelHeader title={focusedShipment ? "Responses for this shipment" : "Offers awaiting your choice"} description={focusedShipment ? `${shipmentReference(focusedShipment.id)} · ${shipmentRouteLabel(focusedShipment)}` : "Review every carrier's documents before booking one for each shipment."} action={focusedShipment ? <Button variant="secondary" onClick={() => props.onNavigate("offers")}>{t("View all responses")}</Button> : <span className="count-badge">{pendingOfferCount}</span>} />
        {groupedOffers.size ? <div className="shipment-offer-groups">{[...groupedOffers].map(([shipmentId, shipmentOffers]) => { const shipment = shipments.find((item) => item.id === shipmentId); if (!shipment) return null; return <section className="shipment-offer-group" key={shipmentId}><div className="shipment-offer-group-heading"><div><strong>{`${shipmentReference(shipment.id)} · ${shipmentRouteLabel(shipment)}`}</strong><small>{shipmentDetailsLabel(shipment)} · {shipmentFrequencyLabel(shipment.frequency, shipment.frequency_days)}</small></div><span className="count-badge">{shipmentOffers.length}</span></div><div className="functional-list">{shipmentOffers.map((offer) => <CarrierResponseCard key={offer.id} offer={offer} documents={props.documents} onOpenDocument={props.onOpenDocument} onSelect={props.onSelectCarrierOffer} busy={props.busy} />)}</div></section>; })}</div> : <EmptyState title={props.offerShipmentId ? "No carrier responses for this shipment" : "No offers waiting for your choice"} detail={props.offerShipmentId ? "Carriers who accept the fixed price will appear here." : "Carriers who accept your fixed price will appear here. Review their documents and select the carrier you prefer."} />}
      </section>
    </>}
    {activePage === "profile" && <><PageTitle kicker="SHIPPER WORKSPACE" title="Company profile" description="Update the contact details for your shipper account." /><form className="panel functional-panel functional-profile-form" onSubmit={props.onSaveProfile}><PanelHeader title="Account details" description="Changes are saved to your Supabase profile." /><ProfileForm profile={profile} /><div className="functional-save-row"><Button disabled={props.busy}>{t("Save profile")}</Button>{props.profileSaved && <span>{t("Profile saved")}</span>}</div></form></>}
  </>;
}

function CarrierOverview({ loads, trucks, bookings, pricing, realtimeConnected, canRespond, busy, onBrowseLoads, onRespond }: {
  loads: ShipmentRow[];
  trucks: TruckRow[];
  bookings: BookingRow[];
  pricing: PricingParameters;
  realtimeConnected: boolean;
  canRespond: boolean;
  busy: boolean;
  onBrowseLoads: () => void;
  onRespond: (shipment: ShipmentRow, truck: TruckRow, accept: boolean) => void;
}) {
  const { language } = useLanguage();
  const [selectedId, setSelectedId] = useState<string | null>(loads[0]?.id ?? null);
  const [priceDetailsOpen, setPriceDetailsOpen] = useState(false);
  const closePriceDetails = useCallback(() => setPriceDetailsOpen(false), []);
  const [roadRoute, setRoadRoute] = useState<FreightMapRoute | null>(null);
  const [admTollQuote, setAdmTollQuote] = useState<AdmTollQuote | null>(null);
  const [admTollLoaded, setAdmTollLoaded] = useState(false);
  const [mapStatus, setMapStatus] = useState<"loading" | "ready" | "error" | "unavailable" | "empty">("empty");
  const selected = loads.find((shipment) => shipment.id === selectedId) ?? loads[0] ?? null;
  const routeEstimate = useRouteEstimate(selected?.origin ?? "", selected?.destination ?? "", Boolean(selected));
  const selectedPricingTruck = selected?.target_truck_id
    ? trucks.find((truck) => truck.id === selected.target_truck_id) ?? null
    : null;
  const pricingTruckType = (selectedPricingTruck?.vehicle_type ?? selected?.vehicle_type ?? "Any compatible truck") as TruckType | "Any compatible truck";
  const pricingAdmClass = selectedPricingTruck?.adm_class ?? 3;

  useEffect(() => {
    if (!selected || !routeEstimate.route) {
      setAdmTollQuote(null);
      setAdmTollLoaded(false);
      return;
    }
    let active = true;
    setAdmTollQuote(null);
    setAdmTollLoaded(false);
    void fetchAdmTollQuote(selected.origin, selected.destination, pricingAdmClass, routeEstimate.route.distanceKm)
      .then((quote) => { if (active) setAdmTollQuote(quote); })
      .catch(() => { if (active) setAdmTollQuote(null); })
      .finally(() => { if (active) setAdmTollLoaded(true); });
    return () => { active = false; };
  }, [selected?.id, selected?.origin, selected?.destination, selected?.target_truck_id, pricingAdmClass, routeEstimate.route?.distanceKm]);

  useEffect(() => {
    if (selectedId && loads.some((shipment) => shipment.id === selectedId)) return;
    setSelectedId(loads[0]?.id ?? null);
  }, [loads, selectedId]);

  useEffect(() => setPriceDetailsOpen(false), [selected?.id]);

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

  const returnFromBooking = selected?.match_return_from_booking_id
    ? bookings.find((booking) => booking.id === selected.match_return_from_booking_id) ?? null
    : null;
  const selectedTruck = selected ? (returnFromBooking
    ? trucks.find((truck) => truck.id === returnFromBooking.truck_id) ?? null
    : trucks.find((truck) => {
      if (!truck.is_available || !truckSupportsShipment(truck, selected) || cityKey(truck.home_city) !== cityKey(selected.origin)) return false;
      if (truck.destination_cities.length && !truck.destination_cities.some((city) => cityKey(city) === cityKey(selected.destination))) return false;
      return !truckHasBookingConflict(truck.id, selected, bookings);
    }) ?? null) : null;
  const mapRoutes = selected && roadRoute?.id === selected.id ? [roadRoute] : [];
  const routeLabel = useCallback(() => selected ? `${t(selected.origin)} → ${t(selected.destination)}` : t("Selected road route"), [selected?.id, selected?.origin, selected?.destination, language]);
  const estimatedDelivery = selected && routeEstimate.route
    ? (() => {
      const start = shipmentStartTimestamp(selected);
      if (start === null) return null;
      const date = new Date(start + routeEstimate.route.durationHours * 60 * 60 * 1000);
      return date.toLocaleDateString(currentLocale(), { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
    })()
    : null;
  const priceEstimate = selected && routeEstimate.route && admTollLoaded
    ? calculateTransportPrice(
      routeEstimate.route.distanceKm,
      pricingTruckType,
      pricing,
      selected.weight_tonnes,
      admTollQuote,
      routeEstimate.route.durationHours,
    )
    : null;
  const priceBreakdown = selected ? carrierPriceBreakdown(selected, priceEstimate, pricing.platform_fee_percent) : null;
  const estimatedCarrierMargin = priceBreakdown?.carrierProfitMad ?? null;

  return <>
    <div className="carrier-overview-grid">
      <section className="panel carrier-live-requests" aria-label={t("Live shipment requests")}>
        <header className="carrier-live-heading">
          <div><span className="eyebrow">{t("LIVE LOAD BOARD")}</span><h2>{t("Live requests")}</h2><p>{t("Requests that match your fleet and availability.")}</p></div>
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
            <span className="carrier-request-footer"><span>{shipmentPickupLabel(shipment)}</span><strong>{shipmentPriceForCarrier(shipment, pricing.platform_fee_percent).toLocaleString(currentLocale())} <small>MAD</small></strong></span>
          </button>)}
          {!loads.length && <div className="carrier-requests-empty"><Package size={23} /><strong>{t("No matching requests right now")}</strong><p>{t("Matching open requests will appear here as soon as your fleet and availability fit.")}</p></div>}
        </div>
        <button className="carrier-live-browse" type="button" onClick={onBrowseLoads}>{t("Open all matching requests")} <ArrowRight size={14} /></button>
      </section>

      <section className="panel carrier-route-panel" aria-label={t("Selected shipment route")}>
        <header className="carrier-route-heading">
          <div>
            <span className="eyebrow">{t("SHIPMENT ROUTE")}</span>
            {selected ? <><h2>{t(selected.origin)} <ArrowRight size={20} aria-hidden="true" /> {t(selected.destination)}</h2><p>{routeEstimate.route ? `${routeEstimate.route.distanceKm.toLocaleString(currentLocale())} ${t("km")} · ${formatRouteDuration(routeEstimate.route.durationHours, currentLocale())}` : `${t("Pickup")}: ${shipmentPickupLabel(selected)}`}</p></> : <><h2>{t("Morocco route map")}</h2><p>{t("Choose a request to display its road route on the map.")}</p></>}
          </div>
          {selected && <span className="carrier-route-date"><CalendarDays size={14} />{shipmentPickupLabel(selected)}</span>}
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
                <div><span>{t("Pickup")}</span><strong>{shipmentPickupLabel(selected)}</strong></div>
                <div><span>{t("Distance")}</span><strong>{routeEstimate.route ? `${routeEstimate.route.distanceKm.toLocaleString(currentLocale())} ${t("km")}` : routeEstimate.loading ? t("Calculating…") : t("Unavailable")}</strong></div>
                <div><span>{t("Estimated duration")}</span><strong>{routeEstimate.route ? formatRouteDuration(routeEstimate.route.durationHours, currentLocale()) : routeEstimate.loading ? t("Calculating…") : t("Unavailable")}</strong></div>
                <div><span>{t("Compatible truck")}</span><strong>{selectedTruck ? selectedTruck.label : t("Match pending")}</strong></div>
              </div>
              <div className="carrier-route-price"><span>{t("Price")}</span><strong>{shipmentPriceForCarrier(selected, pricing.platform_fee_percent).toLocaleString(currentLocale())} <small>MAD</small></strong></div>
              {returnFromBooking?.shipment && <div className="carrier-return-match-note"><Route size={14} /><span>{t("Return load after {route}", { route: shipmentRouteLabel(returnFromBooking.shipment) })} · {t("5-hour turnaround")}</span></div>}
              {estimatedCarrierMargin !== null && <div className={`carrier-margin-estimate${estimatedCarrierMargin < 0 ? " carrier-margin-estimate-negative" : ""}`}><span>{t("Profit")}</span><strong>{estimatedCarrierMargin.toLocaleString(currentLocale())} <small>MAD</small></strong></div>}
              <div className="carrier-price-details-control">
                <Button className="carrier-route-offer" aria-haspopup="dialog" aria-expanded={priceDetailsOpen} onClick={() => setPriceDetailsOpen(true)}><FileText size={15} />{t("View price details")}</Button>
              </div>
              <div className="carrier-overview-response-actions">
                <Button disabled={busy || !canRespond || !selectedTruck} title={!canRespond ? t("Carrier documents need attention") : undefined} onClick={() => { if (selected && selectedTruck) onRespond(selected, selectedTruck, true); }}>{t("Accept at this price")}</Button>
                <button className="text-action text-action-danger" type="button" disabled={busy || !canRespond || !selectedTruck} title={!canRespond ? t("Carrier documents need attention") : undefined} onClick={() => { if (selected && selectedTruck) onRespond(selected, selectedTruck, false); }}>{t("Decline")}</button>
              </div>
            </> : <div className="carrier-route-analysis-empty"><p>{t("Select a compatible request to inspect its cargo, truck match, distance and duration.")}</p></div>}
          </aside>
        </div>
        <section className="panel carrier-delivery-timeline">
          <PanelHeader title="Delivery timeline" description="Estimated milestones for the selected request. Actual progress starts after the shipper reviews your documents and chooses you." />
          {selected ? <div className="carrier-timeline" aria-label={t("Estimated delivery timeline")}>
            <article className="carrier-timeline-step carrier-timeline-step-complete"><span className="carrier-timeline-icon"><Package size={16} /></span><div><strong>{t("Request available")}</strong><small>{dateLabel(selected.created_at)}</small></div></article>
            <span className="carrier-timeline-connector" aria-hidden="true" />
            <article className="carrier-timeline-step"><span className="carrier-timeline-icon"><MapPin size={16} /></span><div><strong>{t("Pickup planned")}</strong><small>{shipmentPickupLabel(selected)} · {t(selected.origin)}</small></div></article>
            <span className="carrier-timeline-connector" aria-hidden="true" />
            <article className="carrier-timeline-step"><span className="carrier-timeline-icon"><Truck size={16} /></span><div><strong>{t("On the road")}</strong><small>{routeEstimate.route ? formatRouteDuration(routeEstimate.route.durationHours, currentLocale()) : routeEstimate.loading ? t("Calculating route duration…") : t("Duration unavailable")}</small></div></article>
            <span className="carrier-timeline-connector" aria-hidden="true" />
            <article className="carrier-timeline-step"><span className="carrier-timeline-icon"><Check size={16} /></span><div><strong>{t("Delivery estimate")}</strong><small>{estimatedDelivery ?? t("Estimate pending")}{estimatedDelivery && ` · ${t(selected.destination)}`}</small></div></article>
          </div> : <EmptyState title="Select a request" detail="Select a live shipment request to see its pickup, route duration and estimated delivery." />}
        </section>
      </section>
    </div>
    {priceDetailsOpen && selected && <CarrierPriceBreakdownDialog breakdown={priceBreakdown} origin={selected.origin} destination={selected.destination} onClose={closePriceDetails} />}
  </>;
}

function CarrierPriceBreakdownDialog({ breakdown, origin, destination, onClose }: {
  breakdown: CarrierPriceBreakdown | null;
  origin: string;
  destination: string;
  onClose: () => void;
}) {
  const dialogRef = useRef<HTMLElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    closeButtonRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") { onClose(); return; }
      if (event.key !== "Tab") return;
      const focusable = dialogRef.current?.querySelectorAll<HTMLElement>('button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])');
      if (!focusable?.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = previousOverflow;
      previousFocus?.focus();
    };
  }, [onClose]);

  return <div className="auth-overlay carrier-price-breakdown-overlay" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <section ref={dialogRef} className="carrier-price-breakdown-dialog" role="dialog" aria-modal="true" aria-labelledby="carrier-price-breakdown-heading">
      <header className="carrier-price-breakdown-dialog-header">
        <div><span>{t("Price details")}</span><h2 id="carrier-price-breakdown-heading">{t(origin)} <ArrowRight size={16} aria-hidden="true" /> {t(destination)}</h2></div>
        <button ref={closeButtonRef} className="icon-button" type="button" aria-label={t("Close")} onClick={onClose}><X size={18} /></button>
      </header>
      <div className="carrier-price-breakdown-dialog-content"><CarrierPriceBreakdownPanel breakdown={breakdown} /></div>
    </section>
  </div>;
}

function CarrierPriceBreakdownPanel({ breakdown, loading }: { breakdown: CarrierPriceBreakdown | null; loading?: boolean }) {
  if (!breakdown) {
    return <div className="carrier-price-breakdown-panel" role="status">
      <strong>{t("Price details")}</strong>
      <p>{t(loading ? "Calculating price detailsâ€¦" : "Price breakdown unavailable for this request.")}</p>
    </div>;
  }

  const mad = (amount: number) => `${Math.round(amount).toLocaleString(currentLocale())} ${t("MAD")}`;
  const row = (label: string, amount: number, icon: ReactNode, className = "") => <div className={className} key={label}>
    <span>{icon}{t(label)}</span><strong>{mad(amount)}</strong>
  </div>;

  return <section className="carrier-price-breakdown-panel" aria-label={t("Price details")}>
    <strong className="carrier-price-breakdown-title">{t("Price details")}</strong>
    <div className="carrier-price-breakdown-rows">
      {row("Fuel", breakdown.fuelMad, <Fuel size={14} aria-hidden="true" />)}
      {row("Driver", breakdown.driverMad, <UserRound size={14} aria-hidden="true" />)}
      {row("Truck operating cost", breakdown.vehicleMad, <Truck size={14} aria-hidden="true" />)}
      {breakdown.tollKnown
        ? row("Road tolls", breakdown.tollMad, <Route size={14} aria-hidden="true" />)
        : <div key="Road tolls" className="carrier-price-breakdown-muted"><span><Route size={14} aria-hidden="true" />{t("Road tolls")}</span><strong>{t("Not included")}</strong></div>}
      {breakdown.roundingAdjustmentMad !== 0 && row("Rounding adjustment", breakdown.roundingAdjustmentMad, <Wallet size={14} aria-hidden="true" />)}
      <div className="carrier-price-breakdown-subtotal"><span>{t("Carrier operating costs")}</span><strong>{mad(breakdown.operatingCostMad)}</strong></div>
      <div className={`carrier-price-breakdown-profit${breakdown.carrierProfitMad < 0 ? " is-negative" : ""}`}><span>{t("Profit")}</span><strong>{mad(breakdown.carrierProfitMad)}</strong></div>
      <div className="carrier-price-breakdown-subtotal"><span>{t("Transport price before Siftli fee")}</span><strong>{mad(breakdown.carrierPriceMad)}</strong></div>
      <div><span>{t("Siftli commission ({percent}%)", { percent: breakdown.commissionPercent.toLocaleString(currentLocale(), { maximumFractionDigits: 2 }) })}</span><strong>{mad(breakdown.commissionMad)}</strong></div>
      <div className="carrier-price-breakdown-total"><span>{t("Total price")}</span><strong>{mad(breakdown.totalPriceMad)}</strong></div>
    </div>
    {breakdown.isReturnTrip && <p className="carrier-price-breakdown-note">{t("Return price includes no carrier profit.")}</p>}
    {!breakdown.isExact && <p className="carrier-price-breakdown-note">{t("Breakdown estimate uses current pricing settings; the saved price does not change.")}</p>}
    {!breakdown.tollKnown && <p className="carrier-price-breakdown-note">{t("No ADM toll was included in this price because the toll amount was unavailable.")}</p>}
  </section>;
}

type CarrierDetailSelection =
  | { kind: "request"; shipment: ShipmentRow; truck: TruckRow; returnFromBooking?: BookingRow | null }
  | { kind: "response"; offer: OfferRow; shipment: ShipmentRow | undefined; truck: TruckRow | undefined; booking: BookingRow | undefined };

function CarrierPages(props: {
  activePage: string; profile: Profile; trucks: TruckRow[]; shipments: ShipmentRow[]; loads: ShipmentRow[]; canRespondToLoads: boolean; offers: OfferRow[]; bookings: BookingRow[]; bookingReviews: BookingReviewRow[]; ratingSummaries: Record<string, RatingSummary>; onSubmitReview: (bookingId: string, rating: number, comment: string) => void; documents: CarrierDocument[]; pricing: PricingParameters; busy: boolean; realtimeConnected: boolean;
  onNavigate: (page: WorkspacePage) => void;
  onRespondToShipment: (shipment: ShipmentRow, truck: TruckRow, accept: boolean) => void;
  onUpdateTrip: (booking: BookingRow, status: "in_transit" | "delivered") => void;
  onAddTruck: (event: FormEvent<HTMLFormElement>) => void; onSetTruckAdmClass: (truck: TruckRow, value: string) => void; newTruckOpen: boolean; setNewTruckOpen: (value: boolean) => void; onToggleTruck: (truck: TruckRow) => void; onRemoveTruck: (truck: TruckRow) => void;
  docFile: File | null; setDocFile: (file: File | null) => void; docType: CarrierDocumentType; setDocType: (value: CarrierDocumentType) => void;
  docDetail: string; setDocDetail: (value: string) => void; docTruckId: string; setDocTruckId: (value: string) => void;
  documentScope: CarrierDocumentScope; setDocumentScope: (value: CarrierDocumentScope) => void;
  docIssueDate: string; setDocIssueDate: (value: string) => void;
  onUploadDocument: (event: FormEvent<HTMLFormElement>) => void;
  onSaveProfile: (event: FormEvent<HTMLFormElement>) => void; profileSaved: boolean;
}) {
  const [detailSelection, setDetailSelection] = useState<CarrierDetailSelection | null>(null);
  const [earningsPeriod, setEarningsPeriod] = useState<EarningsPeriod>("this_month");
  const closeDetails = useCallback(() => setDetailSelection(null), []);
  const { profile, trucks, loads, offers, bookings, documents, activePage } = props;
  const completed = bookings.filter((booking) => booking.status === "delivered");
  const earningsWindow = earningsPeriodWindow(earningsPeriod);
  const bookingDeliveryTimestamp = (booking: BookingRow) => Date.parse(booking.delivered_at ?? booking.updated_at ?? booking.created_at);
  const earningsBookings = completed.filter((booking) => {
    const deliveredAt = bookingDeliveryTimestamp(booking);
    return deliveredAt >= earningsWindow.start.getTime() && deliveredAt < earningsWindow.end.getTime();
  });
  const previousEarningsBookings = completed.filter((booking) => {
    const deliveredAt = bookingDeliveryTimestamp(booking);
    return deliveredAt >= earningsWindow.previousStart.getTime() && deliveredAt < earningsWindow.previousEnd.getTime();
  });
  const earningsRevenue = earningsBookings.reduce((sum, booking) => sum + booking.accepted_price_mad, 0);
  const previousEarningsRevenue = previousEarningsBookings.reduce((sum, booking) => sum + booking.accepted_price_mad, 0);
  const profitForBooking = (booking: BookingRow) => {
    const shipment = props.shipments.find((item) => item.id === booking.shipment_id);
    const isReturnTrip = Boolean(shipment?.match_return_from_booking_id || offers.some((offer) => offer.id === booking.offer_id && offer.return_from_booking_id));
    return bookingCarrierProfit(booking, shipment, isReturnTrip, props.pricing.carrier_margin_percent);
  };
  const earningsProfit = earningsBookings.reduce((sum, booking) => sum + profitForBooking(booking), 0);
  const earningsChangePercent = earningsPeriod === "all_time"
    ? null
    : previousEarningsRevenue === 0
      ? earningsRevenue === 0 ? 0 : null
    : ((earningsRevenue - previousEarningsRevenue) / previousEarningsRevenue) * 100;
  const roundedEarningsChange = earningsChangePercent === null ? null : Math.round(earningsChangePercent * 10) / 10;
  const earningsChangeLabel = earningsPeriod === "all_time"
    ? "—"
    : roundedEarningsChange === null
      ? t("New")
    : `${roundedEarningsChange > 0 ? "+" : ""}${roundedEarningsChange.toLocaleString(currentLocale(), { maximumFractionDigits: 1 })}%`;
  const earningsChangeTone = earningsPeriod === "all_time" || roundedEarningsChange === 0
    ? "neutral"
    : roundedEarningsChange === null || roundedEarningsChange > 0 ? "positive" : "negative";
  const earningsChangeDetail = earningsPeriod === "all_time"
    ? "No comparison available for all time"
    : previousEarningsRevenue === 0 && earningsRevenue > 0 ? "No revenue in the previous period" : "Compared with the previous period";
  const verification = profile.verification_status;
  const missingCompanyDocuments = missingCompanyDocumentRequirements(documents);
  const truckDocumentStatus = new Map(trucks.map((truck) => [truck.id, missingTruckDocumentRequirements(truck, documents)]));
  const truckIsEligible = (truck: TruckRow) => verification === "approved"
    && missingCompanyDocuments.length === 0
    && isTruckDocumentEligible(truck, documents);
  const eligibleTrucks = trucks.filter(truckIsEligible);
  const canRespondToLoads = props.canRespondToLoads && verification === "approved" && missingCompanyDocuments.length === 0;
  const selectedDocumentTruck = trucks.find((truck) => truck.id === props.docTruckId);
  const documentTypes = getCarrierDocumentTypes(props.documentScope);
  const documentDetails = getCarrierDocumentDetails(props.docType, selectedDocumentTruck?.vehicle_type, props.documentScope);
  const needsTruck = carrierDocumentNeedsTruck(props.docType, props.docDetail);
  const needsIssueDate = carrierDocumentNeedsIssueDate(props.docType, props.docDetail);
  const scopedDocuments = props.documentScope === "company"
    ? documents.filter((document) => document.truck_id === null && document.document_type !== "driver_documents")
    : documents.filter((document) => Boolean(selectedDocumentTruck) && document.truck_id === selectedDocumentTruck?.id);
  const scopedMissingRequirements = props.documentScope === "company"
    ? missingCompanyDocuments
    : selectedDocumentTruck ? truckDocumentStatus.get(selectedDocumentTruck.id) ?? [] : [];
  const earliestKbisDate = new Date();
  earliestKbisDate.setMonth(earliestKbisDate.getMonth() - 3);
  const earliestKbisInputDate = new Date(earliestKbisDate.getTime() - earliestKbisDate.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
  const todayInputDate = localTodayString();
  const setDocumentType = (type: CarrierDocumentType) => {
    props.setDocType(type);
    props.setDocDetail(getCarrierDocumentDetails(type, selectedDocumentTruck?.vehicle_type, props.documentScope)[0]?.value ?? "");
    props.setDocIssueDate("");
  };
  const setDocumentScope = (scope: CarrierDocumentScope) => {
    props.setDocumentScope(scope);
    const nextType = scope === "company" ? "company_registration" : "vehicle_registration";
    props.setDocType(nextType);
    props.setDocDetail(scope === "company" ? "rc" : "registration_card");
    props.setDocTruckId(scope === "company" ? "" : props.docTruckId || trucks[0]?.id || "");
    props.setDocIssueDate("");
  };
  return <>
    {activePage === "reviews" && <>
      <PageTitle kicker="CARRIER WORKSPACE" title="Reviews" description="Rate shippers after completed trips and see feedback on your company." />
      {completed.length > 0 && <section className="panel functional-panel"><PanelHeader title="Rate your shippers" description="Leave a star rating and a comment after each delivered shipment." />{completed.map((booking) => <BookingReviewPanel key={booking.id} booking={booking} reviewerId={profile.id} reviews={props.bookingReviews} summaries={props.ratingSummaries} onSubmit={props.onSubmitReview} busy={props.busy} />)}</section>}
      <AccountReviewsPanel profileId={profile.id} reviews={props.bookingReviews} bookings={bookings} summaries={props.ratingSummaries} />
    </>}
    {activePage === "overview" && <>
      {(verification !== "approved" || missingCompanyDocuments.length > 0) && <div className={`verification-banner verification-${verification}`}><ShieldCheck size={17} /><span><strong>{t(verification === "approved" ? "Company documents need attention" : verification === "rejected" ? "Verification needs an update" : "Carrier verification pending")}</strong><small>{t(verification === "approved" ? "Approved carrier has incomplete company document checks: {count}." : "Upload company documents. Siftli operations must approve them before you can add trucks.", { count: missingCompanyDocuments.length })}</small></span><button className="text-action" onClick={() => props.onNavigate("documents")}>{t("Upload company documents")} <ArrowRight size={13} /></button></div>}
      <CarrierOverview loads={loads} trucks={eligibleTrucks} bookings={bookings} pricing={props.pricing} realtimeConnected={props.realtimeConnected} canRespond={canRespondToLoads} busy={props.busy} onBrowseLoads={() => props.onNavigate("loads")} onRespond={props.onRespondToShipment} />
    </>}
    {activePage === "loads" && <>
      <PageTitle kicker="CARRIER WORKSPACE" title="Load board" description="Review matching shipment requests and accept or decline Siftli’s recommended fixed price." />
      <div id="carrier-loads" className="panel functional-panel">
        <PanelHeader title="Matching shipments" description={`${loads.length} ${t("compatible requests")}`} action={<StatusTag value={verification} label={verification === "pending" ? "Carrier verification pending" : undefined} />} />
        {verification !== "approved" ? <EmptyState title="Verification required" detail="Your documents must be reviewed and your carrier profile approved before you can access shipper requests." />
          : loads.length ? <>
            <div className="functional-list">{loads.map((shipment) => <LoadCard key={shipment.id} shipment={shipment} trucks={eligibleTrucks} bookings={bookings} ratingSummaries={props.ratingSummaries} commissionPercent={props.pricing.platform_fee_percent} marginPercent={props.pricing.carrier_margin_percent} onOpenDetails={(request, truck) => setDetailSelection({ kind: "request", shipment: request, truck, returnFromBooking: request.match_return_from_booking_id ? bookings.find((booking) => booking.id === request.match_return_from_booking_id) ?? null : null })} onRespond={props.onRespondToShipment} canRespond={canRespondToLoads} busy={props.busy} />)}</div>
          </>
              : eligibleTrucks.length === 0 && trucks.length > 0
                ? <EmptyState title="Truck and driver files need approval" detail="Your trucks will appear here after the vehicle and assigned driver's documents are approved." />
                : <EmptyState title="No open requests match your fleet" detail="Check the truck's current city, destination, type, cargo support, date and availability." />}
      </div>
    </>}
    {activePage === "offers" && <>
      <PageTitle kicker="CARRIER WORKSPACE" title="Request responses" description="Track responses awaiting a shipper's choice, declined requests and confirmed shipments." />
      <section className="panel functional-panel">
        <PanelHeader title="Your responses" description={`${offers.length} ${t("requests answered by this account")}`} />
        {offers.length ? <div className="functional-list">{offers.map((offer) => {
          const fullShipment = props.shipments.find((shipment) => shipment.id === offer.shipment_id);
          const responseTruck = trucks.find((truck) => truck.id === offer.truck_id);
          const selectedBooking = bookings.find((booking) => booking.offer_id === offer.id);
          const wasDeclined = offer.status === "declined";
          const responseLabel = selectedBooking
            ? "Selected and booked"
            : wasDeclined
              ? offer.note?.includes("Another carrier was selected by the shipper") ? "Another carrier was selected" : "Declined by you"
              : "Waiting for shipper choice";
          const openResponseDetails = () => setDetailSelection({ kind: "response", offer, shipment: fullShipment, truck: responseTruck, booking: selectedBooking });
          return <article className="functional-card functional-card-clickable" key={offer.id} onClick={openResponseDetails}>
            <button className="functional-card-main functional-card-open" type="button" onClick={(event) => { event.stopPropagation(); openResponseDetails(); }} aria-label={`${t("View details")}: ${shipmentRouteLabel(offer.shipment)}`}>
              <strong>{shipmentRouteLabel(offer.shipment)}</strong>
              <span>{shipmentDetailsLabel(offer.shipment)} {"\u00b7"} {offer.truck?.label ?? t("Truck unavailable")} {"\u00b7"} {offer.shipment ? shipmentFrequencyLabel(offer.shipment.frequency, offer.shipment.frequency_days) : t("Schedule unavailable")}</span>
              <StatusTag value={selectedBooking ? "accepted" : offer.status} label={responseLabel} />
              {selectedBooking && <small className="booking-shipper-contact"><strong>{t("Shipper contact")}:</strong> {selectedBooking.shipper?.full_name || t("Name not provided")} {"\u00b7"} {selectedBooking.shipper?.company_name || t("Company not provided")} {"\u00b7"} {selectedBooking.shipper?.phone || t("Phone not provided")}</small>}
              <span className="functional-card-open-hint"><ChevronRight size={14} />{t("View details")}</span>
            </button>
            <div className="functional-card-price">
              <strong>{offer.offered_price_mad.toLocaleString(currentLocale())} <small>MAD</small></strong>
              {offer.return_from_booking_id && <small className="carrier-no-margin-label">{t("Return trip · no carrier margin")}</small>}
              {offer.return_from_booking_id && <div className="carrier-margin-estimate"><span>{t("Profit")}</span><strong>0 <small>{t("MAD")}</small></strong></div>}
            </div>
          </article>;
        })}</div> : <EmptyState title="No responses yet" detail="Accepted or declined shipment requests will appear here." />}
      </section>
      <section className="panel functional-panel"><PanelHeader title="Confirmed shipments" description="Update a booking as you collect and deliver the cargo." />{props.bookings.length ? <div className="functional-list">{props.bookings.map((booking) => <BookingCard key={booking.id} booking={booking} onUpdate={props.onUpdateTrip} busy={props.busy} isReturnTrip={offers.some((offer) => offer.id === booking.offer_id && Boolean(offer.return_from_booking_id))} />)}</div> : <EmptyState title="No bookings yet" detail="A booking is created after the shipper chooses your fixed-price response." />}</section>
    </>}
    {activePage === "fleet" && <>
      <PageTitle kicker="CARRIER WORKSPACE" title="Fleet and availability" description="Register trucks with their assigned driver. Each vehicle needs its own approved documents before it can receive requests." action={<Button disabled={verification !== "approved" || missingCompanyDocuments.length > 0} title={verification !== "approved" || missingCompanyDocuments.length > 0 ? t("Approve the company dossier before adding a truck.") : undefined} onClick={() => props.setNewTruckOpen(!props.newTruckOpen)}><Plus size={16} />{t("Add truck")}</Button>} />
      {(verification !== "approved" || missingCompanyDocuments.length > 0) && <div className="functional-note functional-note-warning"><ShieldCheck size={15} /><span>{t("Siftli must approve the company documents before you can register trucks.")}</span><button className="text-action" onClick={() => { setDocumentScope("company"); props.onNavigate("documents"); }}>{t("Manage company documents")}</button></div>}
      {props.newTruckOpen && verification === "approved" && missingCompanyDocuments.length === 0 && <section className="panel functional-panel"><PanelHeader title="Register a truck" description="Enter the vehicle details and its assigned driver's contact information. The truck will become eligible after all its files are approved." /><TruckForm onSubmit={props.onAddTruck} busy={props.busy} /></section>}
      <section className="panel functional-panel">
        <PanelHeader title="Your registered trucks" description={trucks.length + " " + t("vehicles in your fleet")} />
        {trucks.length ? <div className="functional-list">{trucks.map((truck) => {
          const hasActiveBooking = truckHasActiveBooking(truck.id, bookings);
          const nextBooking = bookings.filter((booking) => booking.truck_id === truck.id
            && activeCapacityBookingStatuses.has(booking.status) && booking.shipment)
            .sort((first, second) => (shipmentStartTimestamp(first.shipment!) ?? 0) - (shipmentStartTimestamp(second.shipment!) ?? 0))[0];
          return <article className="functional-card" key={truck.id}>
          <span className="fleet-truck-icon"><Truck size={18} /></span>
          <div className="functional-card-main">
            <strong>{truck.label}</strong>
            <span>{t(truck.vehicle_type)} · {truck.capacity_tonnes} {t("tonnes")} · {t(truck.home_city)}</span>
            <small>{t("Destinations")} {truck.destination_cities.length ? truck.destination_cities.map((city) => t(city)).join(", ") : t("Any city")} · {t("From")} {dateLabel(truck.available_from)}</small>
            <small>{t("Assigned driver")}: {truck.driver_name} Â· {truck.driver_phone}</small>
            <label className="fleet-adm-class">{t("ADM vehicle class")}<select value={truck.adm_class ?? 3} onChange={(event) => props.onSetTruckAdmClass(truck, event.target.value)}>{[1, 2, 3].map((vehicleClass) => <option key={vehicleClass} value={vehicleClass}>{t("ADM class {class}", { class: vehicleClass })}</option>)}</select><small>{t("Typical semi-trailers with more than 2 axles and height over 1.30 m at the front axle use ADM class 3. Confirm the class for the full tractor-trailer combination.")}</small></label>
            <StatusTag value={truckIsEligible(truck) ? (truck.is_available ? hasActiveBooking ? "reserved" : "available" : "paused") : "pending"} label={truckIsEligible(truck) ? undefined : "Truck documents pending"} />
            {hasActiveBooking && nextBooking?.shipment && <small>{shipmentPickupLabel(nextBooking.shipment)} · {formatRouteDuration(shipmentDurationHours(nextBooking.shipment), currentLocale())}</small>}
            {!truckIsEligible(truck) && <small className="carrier-review-rule">{t("{count} vehicle or driver document checks still need approval.", { count: (truckDocumentStatus.get(truck.id)?.length ?? 0) + (missingCompanyDocuments.length ? 1 : 0) })}</small>}
          </div>
          <div className="functional-actions"><Button variant="secondary" onClick={() => { props.setDocTruckId(truck.id); setDocumentScope("truck"); props.onNavigate("documents"); }}>{t("Manage truck documents")}</Button><Button variant="secondary" disabled={!truck.is_available && !truckIsEligible(truck)} title={!truck.is_available && !truckIsEligible(truck) ? t("Approve this truck's documents before making it available.") : undefined} onClick={() => props.onToggleTruck(truck)}>{t(truck.is_available ? "Pause availability" : "Set available")}</Button><button className="text-action text-action-danger" onClick={() => props.onRemoveTruck(truck)}>{t("Remove")}</button></div>
        </article>;
        })}</div> : <EmptyState title="No vehicles registered" detail="Add a truck so Siftli can compare its capacity and route with new shipments." />}
      </section>
    </>}
    {activePage === "documents" && <>
      <PageTitle kicker="CARRIER WORKSPACE" title="Verification documents" description="Company documents are approved once per account. Every truck and its assigned driver have a separate review." />
      <section className="panel functional-panel" id="carrier-documents">
        <PanelHeader title="Verification status" description={props.documentScope === "company" ? "The company account must be approved before trucks can be registered." : "Each truck and assigned driver must pass review before the truck appears in requests."} action={<StatusTag value={props.documentScope === "company" ? verification : selectedDocumentTruck && truckIsEligible(selectedDocumentTruck) ? "approved" : "pending"} />} />
        <div className="document-scope-tabs" role="tablist" aria-label={t("Document category")}>
          <button type="button" role="tab" aria-selected={props.documentScope === "company"} className={props.documentScope === "company" ? "document-scope-tab active" : "document-scope-tab"} onClick={() => setDocumentScope("company")}><Building2 size={15} />{t("Company documents")}</button>
          <button type="button" role="tab" aria-selected={props.documentScope === "truck"} className={props.documentScope === "truck" ? "document-scope-tab active" : "document-scope-tab"} onClick={() => setDocumentScope("truck")}><Truck size={15} />{t("Truck and driver documents")}</button>
        </div>
        {props.documentScope === "company" ? <>
          <div className="functional-note"><ShieldCheck size={15} />{t(verification === "approved" ? "Your company dossier is approved. You can add trucks." : "Upload these company files. Admin approval unlocks truck registration.")}</div>
          <div className="carrier-document-requirements"><strong>{t("Company file checklist")}</strong><ul>{companyDocumentRequirementNotes.map((requirement) => <li key={requirement}>{t(requirement)}</li>)}</ul></div>
        </> : <>
          {trucks.length > 0 ? <label className="document-truck-select">{t("Truck concerned")}<select value={props.docTruckId} onChange={(event) => props.setDocTruckId(event.target.value)}>{trucks.map((truck) => <option key={truck.id} value={truck.id}>{truck.label} · {t(truck.vehicle_type)}</option>)}</select></label> : <EmptyState title="Add a truck after company approval" detail="Truck-specific documents can be uploaded after your company dossier has been approved and a truck is registered." />}
          {selectedDocumentTruck && <>
            <div className="functional-note"><Truck size={15} /><span><strong>{selectedDocumentTruck.label}</strong> · {t("Assigned driver")}: {selectedDocumentTruck.driver_name} ({selectedDocumentTruck.driver_phone})</span></div>
            <div className="carrier-document-requirements"><strong>{t("Truck and driver file checklist")}</strong><ul>{truckDocumentRequirementNotes.map((requirement) => <li key={requirement}>{t(requirement)}</li>)}</ul></div>
          </>}
        </>}
        {scopedMissingRequirements.length > 0 && <div className="functional-note functional-note-warning" role="status"><CircleHelp size={15} /><span>{t("{count} required files are missing or still need admin approval.", { count: scopedMissingRequirements.length })}</span></div>}
        <form className="functional-upload-form functional-document-form" onSubmit={props.onUploadDocument}>
          <label>{t("Document category")}
            <select value={props.docType} onChange={(event) => setDocumentType(event.target.value as CarrierDocumentType)}>
              {documentTypes.map((option) => <option key={option.value} value={option.value}>{t(option.label)}</option>)}
            </select>
          </label>
          <label>{t("File to upload")}
            <select value={props.docDetail} onChange={(event) => { props.setDocDetail(event.target.value); props.setDocIssueDate(""); }}>
              {documentDetails.map((option) => <option key={option.value} value={option.value}>{t(option.label)}</option>)}
            </select>
          </label>
          {needsIssueDate && <label>{t("Issue date on the Kbis extract")}
            <input name="documentIssuedAt" type="date" min={earliestKbisInputDate} max={todayInputDate} value={props.docIssueDate} onChange={(event) => props.setDocIssueDate(event.target.value)} required />
          </label>}
          <label>{t("Choose a file")}
            <input type="file" accept="application/pdf,image/jpeg,image/png" onChange={(event) => props.setDocFile(event.target.files?.[0] ?? null)} required />
          </label>
          <Button disabled={props.busy || !props.docFile || (props.documentScope === "truck" && !selectedDocumentTruck) || (needsTruck && !props.docTruckId)}><FileCheck2 size={15} />{t(props.documentScope === "company" ? "Upload company file for review" : "Upload truck or driver file for review")}</Button>
          {props.documentScope === "company" && verification !== "approved" && <small className="document-upload-hint">{t("Admin review of the company dossier is required before truck registration.")}</small>}
        </form>
      </section>
      <section className="panel functional-panel">
        <PanelHeader title={props.documentScope === "company" ? "Company files" : "Truck and driver files"} description={`${scopedDocuments.length} ${t("submitted files in this category")}`} />
        {scopedDocuments.length ? <div className="functional-list">{scopedDocuments.map((document) => <article className="functional-card" key={document.id}>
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
        </article>)}</div> : <EmptyState title="No files submitted in this category" detail={props.documentScope === "company" ? "Upload the company registration, transport authorization, insurance, Kbis and CNSS files." : "Select a truck and upload its vehicle and assigned driver's documents."} />}
      </section>
    </>}
    {activePage === "earnings" && <>
      <PageTitle kicker="CARRIER WORKSPACE" title="Completed trips" description="See the value of bookings marked delivered by your fleet." />
      <section className="panel functional-panel">
        <div className="functional-earnings-toolbar">
          <label htmlFor="carrier-earnings-period">{t("Date range")}</label>
          <select id="carrier-earnings-period" value={earningsPeriod} onChange={(event) => setEarningsPeriod(event.target.value as EarningsPeriod)}>
            <option value="today">{t("Today")}</option>
            <option value="last_3_days">{t("Last 3 days")}</option>
            <option value="this_week">{t("This week")}</option>
            <option value="this_month">{t("This month")}</option>
            <option value="all_time">{t("All time")}</option>
          </select>
        </div>
        <div className="functional-earnings-total">
          <div className="functional-earnings-main">
            <span>{t("Cash received from shippers")}</span>
            <div className="functional-earnings-amount-row">
              <strong>{earningsRevenue.toLocaleString(currentLocale())} {t("MAD")}</strong>
              <span className={`functional-earnings-change ${earningsChangeTone}`} title={t(earningsChangeDetail)}>
                {earningsChangeLabel}
              </span>
            </div>
            <small>{t(earningsChangeDetail)}</small>
          </div>
          <div className="functional-earnings-main functional-earnings-profit">
            <span>{t("Profit")}</span>
            <strong>{earningsProfit.toLocaleString(currentLocale())} {t("MAD")}</strong>
          </div>
          <div className="functional-earnings-count"><strong>{earningsBookings.length}</strong><span>{t("Completed trips")}</span></div>
        </div>
        {earningsBookings.length ? <div className="functional-list">{earningsBookings.map((booking) => <BookingCard key={booking.id} booking={booking} onUpdate={props.onUpdateTrip} busy={props.busy} isReturnTrip={offers.some((offer) => offer.id === booking.offer_id && Boolean(offer.return_from_booking_id))} />)}</div> : <EmptyState title="No trips in this period" detail="Delivered trips will appear here when they fall within the selected dates." />}
      </section>
    </>}
    {activePage === "profile" && <><PageTitle kicker="CARRIER WORKSPACE" title="Company profile" description="Maintain the company and contact details for this carrier account." /><form className="panel functional-panel functional-profile-form" onSubmit={props.onSaveProfile}><PanelHeader title="Organization details" description="These details are saved to your Supabase profile." /><ProfileForm profile={profile} /><div className="functional-save-row"><Button disabled={props.busy}>{t("Save profile")}</Button>{props.profileSaved && <span>{t("Profile saved")}</span>}</div></form></>}
    {detailSelection && <CarrierDetailDialog selection={detailSelection} onClose={closeDetails} onRespond={props.onRespondToShipment} canRespond={canRespondToLoads} busy={props.busy} />}
  </>;
}

function CarrierDetailDialog({ selection, onClose, onRespond, canRespond, busy, adminMode = false, adminCarrier, adminShipper, documents = [], onOpenDocument }: {
  selection: CarrierDetailSelection;
  onClose: () => void;
  onRespond: (shipment: ShipmentRow, truck: TruckRow, accept: boolean) => void;
  canRespond: boolean;
  busy: boolean;
  adminMode?: boolean;
  adminCarrier?: AdminProfile;
  adminShipper?: AdminProfile;
  documents?: CarrierDocument[];
  onOpenDocument?: (document: CarrierDocument) => void;
}) {
  const { language } = useLanguage();
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLElement>(null);
  const isRequest = selection.kind === "request";
  const shipment = selection.shipment;
  const responseShipment = !isRequest ? selection.offer.shipment : null;
  const origin = shipment?.origin ?? responseShipment?.origin ?? "";
  const destination = shipment?.destination ?? responseShipment?.destination ?? "";
  const routeEstimate = useRouteEstimate(origin, destination, Boolean(origin && destination));
  const [roadRoute, setRoadRoute] = useState<FreightMapRoute | null>(null);
  const [mapState, setMapState] = useState<"loading" | "ready" | "unavailable">("loading");
  const shipmentId = isRequest ? selection.shipment.id : selection.offer.shipment_id;
  const cargoType = shipment?.cargo_type ?? responseShipment?.cargo_type ?? "";
  const weight = shipment?.weight_tonnes ?? responseShipment?.weight_tonnes;
  const pickupDate = shipment?.pickup_date ?? responseShipment?.pickup_date ?? "";
  const pickupTime = shipment?.pickup_time ?? responseShipment?.pickup_time;
  const frequency = shipment?.frequency ?? responseShipment?.frequency;
  const frequencyDays = shipment?.frequency_days ?? responseShipment?.frequency_days;
  const price = isRequest
    ? shipmentPriceForCarrier(selection.shipment)
    : selection.offer.offered_price_mad;
  const assignedTruck = selection.truck;
  const returnFromBooking = isRequest ? selection.returnFromBooking ?? null : null;
  const booking = isRequest ? undefined : selection.booking;
  const offer = isRequest ? undefined : selection.offer;
  const responseOffer = isRequest ? null : selection.offer;
  const responseLabel = booking
    ? "Selected and booked"
    : offer?.status === "declined"
      ? offer.note?.includes("Another carrier was selected by the shipper") ? "Another carrier was selected" : "Declined by you"
      : "Waiting for shipper choice";
  const reference = shipmentReference(shipmentId);
  const routeLabel = useCallback(() => `${t(origin)} → ${t(destination)}`, [origin, destination, language]);

  useEffect(() => {
    if (!origin || !destination) {
      setRoadRoute(null);
      setMapState("unavailable");
      return;
    }
    let active = true;
    const controller = new AbortController();
    setRoadRoute(null);
    setMapState("loading");
    void fetch("/api/road-routes", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ routes: [{ origin, destination }], shipmentId }),
      signal: controller.signal,
    }).then(async (response) => {
      const result = await response.json() as { routes?: { origin: string; destination: string; coordinates: FreightMapRoute["coordinates"] }[] };
      if (!response.ok) throw new Error("Road route unavailable");
      if (!active) return;
      const route = result.routes?.find((item) => item.coordinates.length >= 2);
      if (!route) { setMapState("unavailable"); return; }
      setRoadRoute({ id: shipmentId, origin: route.origin, destination: route.destination, truckCount: 1, coordinates: route.coordinates });
      setMapState("ready");
    }).catch(() => { if (active) setMapState("unavailable"); });
    return () => { active = false; controller.abort(); };
  }, [origin, destination, shipmentId]);

  useEffect(() => {
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeButtonRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") { onClose(); return; }
      if (event.key !== "Tab") return;
      const focusable = dialogRef.current?.querySelectorAll<HTMLElement>('button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])');
      if (!focusable?.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      previousFocus?.focus();
    };
  }, [onClose]);

  const requestStatus = isRequest ? selection.shipment.status : booking ? "accepted" : offer?.status ?? "pending";
  const statusLabelText = isRequest ? undefined : responseLabel;
  const distance = routeEstimate.route?.distanceKm ?? shipment?.distance_km ?? null;
  const duration = routeEstimate.route ? formatRouteDuration(routeEstimate.route.durationHours, currentLocale()) : routeEstimate.loading ? t("Calculating…") : t("Unavailable");

  return <div className="auth-overlay carrier-detail-overlay" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <section ref={dialogRef} className="carrier-detail-dialog" role="dialog" aria-modal="true" aria-labelledby="carrier-detail-title">
      <header className="carrier-detail-header">
        <div className="carrier-detail-heading">
          <span className="carrier-detail-kicker">{t(isRequest ? "Request details" : adminMode ? "Offer details" : "Response details")} <i aria-hidden="true">·</i> {reference}</span>
          <h2 id="carrier-detail-title">{t(origin)} <ArrowRight size={21} aria-hidden="true" /> {t(destination)}</h2>
          <p>{cargoType ? t(cargoType) : t("Cargo")} · {weight != null ? `${Number(weight).toLocaleString(currentLocale())} ${t("tonnes")}` : t("Weight unavailable")}</p>
        </div>
        <div className="carrier-detail-price"><span>{t("Price")}</span><strong>{Number(price).toLocaleString(currentLocale())} <small>{t("MAD")}</small></strong>{isRequest && selection.shipment.match_return_from_booking_id && <small className="carrier-no-margin-label">{t("Return price · no carrier margin")}</small>}<StatusTag value={requestStatus} label={statusLabelText} /></div>
        <button ref={closeButtonRef} className="icon-button carrier-detail-close" type="button" aria-label={t("Close")} onClick={onClose}><X size={18} /></button>
      </header>
      <div className="carrier-detail-content">
        <section className="carrier-detail-route-card">
          <div className="carrier-detail-section-title"><span className="carrier-detail-icon"><Route size={17} /></span><div><small>{t("Route and timing")}</small><h3>{t("Shipment route")}</h3></div></div>
          <div className="carrier-detail-map map-frame-wrap">
            <FreightMap routes={roadRoute ? [roadRoute] : []} routeLabel={routeLabel} label={t("Selected shipment road map", undefined, language)} zoomInLabel={t("Zoom in", undefined, language)} zoomOutLabel={t("Zoom out", undefined, language)} routeAttributionLabel={t("Route calculation by", undefined, language)} focusRoute />
            {mapState !== "ready" && <div className="carrier-detail-map-message" role="status">{mapState === "loading" ? t("Loading the road route…") : t("Route map unavailable")}</div>}
          </div>
          <div className="carrier-detail-route-stats">
            <div><span>{t("Distance")}</span><strong>{distance !== null ? `${Number(distance).toLocaleString(currentLocale())} ${t("km")}` : routeEstimate.loading ? t("Calculating…") : t("Unavailable")}</strong></div>
            <div><span>{t("Estimated duration")}</span><strong>{duration}</strong></div>
            <div><span>{t("Pickup date")}</span><strong>{pickupDate ? shipmentPickupLabel({ pickup_date: pickupDate, pickup_time: pickupTime }) : t("Not set")}</strong></div>
          </div>
          {returnFromBooking?.shipment && <div className="carrier-return-match-note"><Route size={14} /><span>{t("Return load after {route}", { route: shipmentRouteLabel(returnFromBooking.shipment) })} · {t("Pickup starts at least 5 hours after estimated arrival for unloading and loading.")}</span></div>}
        </section>
        <div className="carrier-detail-side">
          <section className="carrier-detail-facts-card">
            <div className="carrier-detail-section-title"><span className="carrier-detail-icon"><Package size={17} /></span><div><small>{t("Request information")}</small><h3>{t("Load details")}</h3></div></div>
            <div className="carrier-detail-facts">
              <div><span>{t("Cargo")}</span><strong>{cargoType ? t(cargoType) : t("Unavailable")}</strong></div>
              <div><span>{t("Weight")}</span><strong>{weight != null ? `${Number(weight).toLocaleString(currentLocale())} ${t("tonnes")}` : t("Unavailable")}</strong></div>
              <div><span>{t("Truck type")}</span><strong>{t(shipment?.vehicle_type ?? "Any compatible truck")}</strong></div>
              <div><span>{t("Schedule")}</span><strong>{shipmentFrequencyLabel(frequency, frequencyDays)}</strong></div>
              {shipment?.created_at && <div><span>{t("Request date")}</span><strong>{dateLabel(shipment.created_at)}</strong></div>}
              {!isRequest && <div><span>{t("Response date")}</span><strong>{dateLabel(selection.offer.created_at)}</strong></div>}
            </div>
            {!isRequest && offer?.note && <div className="carrier-detail-note"><strong>{t("Response note")}</strong><p>{offer.note}</p></div>}
          </section>
          <section className="carrier-detail-truck-card">
            <div className="carrier-detail-section-title"><span className="carrier-detail-icon"><Truck size={17} /></span><div><small>{t("Truck and driver")}</small><h3>{assignedTruck?.label ?? t("Truck unavailable")}</h3></div></div>
            {assignedTruck ? <div className="carrier-detail-facts">
              <div><span>{t("Truck type")}</span><strong>{t(assignedTruck.vehicle_type)}</strong></div>
              <div><span>{t("Payload capacity (tonnes)")}</span><strong>{assignedTruck.capacity_tonnes.toLocaleString(currentLocale())} {t("tonnes")}</strong></div>
              <div><span>{t("Current city")}</span><strong>{t(assignedTruck.home_city)}</strong></div>
              <div><span>{t("Driver")}</span><strong>{assignedTruck.driver_name || t("Name not provided")}</strong></div>
              <div><span>{t("Phone")}</span><strong>{assignedTruck.driver_phone || t("Phone not provided")}</strong></div>
              <div><span>{t("ADM vehicle class")}</span><strong>{t("ADM class {class}", { class: assignedTruck.adm_class ?? 3 })}</strong></div>
              {adminMode && <>
                <div><span>{t("Available from")}</span><strong>{dateLabel(assignedTruck.available_from)}</strong></div>
                <div><span>{t("Destinations")}</span><strong>{assignedTruck.destination_cities.length ? assignedTruck.destination_cities.map((city) => t(city)).join(", ") : t("Any city")}</strong></div>
                <div><span>{t("Cargo types")}</span><strong>{assignedTruck.cargo_types.length ? assignedTruck.cargo_types.map((cargo) => t(cargo)).join(", ") : t("Any cargo")}</strong></div>
              </>}
            </div> : <p className="carrier-detail-empty">{t("Truck information is not available for this response.")}</p>}
          </section>
          {adminMode ? <section className="carrier-detail-customer-card carrier-detail-admin-carrier-card">
            <div className="carrier-detail-section-title"><span className="carrier-detail-icon"><Building2 size={17} /></span><div><small>{t("Carrier")}</small><h3>{adminCarrier?.company_name ?? responseOffer?.carrier?.company_name ?? t("Company not provided")}</h3></div></div>
            <div className="carrier-detail-facts">
              <div><span>{t("Contact name")}</span><strong>{adminCarrier?.full_name || t("Name not provided")}</strong></div>
              <div><span>{t("Phone")}</span><strong>{adminCarrier?.phone || t("Phone not provided")}</strong></div>
              <div><span>{t("Verification")}</span><StatusTag value={adminCarrier?.verification_status ?? responseOffer?.carrier?.verification_status ?? "pending"} /></div>
              <div><span>{t("Availability")}</span><strong>{t(assignedTruck?.is_available ? "Available" : "Paused")}</strong></div>
            </div>
            {responseOffer && assignedTruck && onOpenDocument && <CarrierOfferDocumentsDisclosure carrierId={responseOffer.carrier_id} carrierName={adminCarrier?.company_name ?? responseOffer.carrier?.company_name ?? t("Carrier")} truckId={responseOffer.truck_id} truckLabel={assignedTruck.label} truckType={assignedTruck.vehicle_type} documents={documents} onOpenDocument={onOpenDocument} />}
          </section> : <section className="carrier-detail-customer-card">
            <div className="carrier-detail-section-title"><span className="carrier-detail-icon"><UserRound size={17} /></span><div><small>{t("Shipper")}</small><h3>{shipment?.shipper?.company_name ?? booking?.shipper?.company_name ?? t("Company not provided")}</h3></div></div>
            {booking?.shipper && <div className="carrier-detail-facts">
              <div><span>{t("Contact name")}</span><strong>{booking.shipper.full_name || t("Name not provided")}</strong></div>
              <div><span>{t("Phone")}</span><strong>{booking.shipper.phone || t("Phone not provided")}</strong></div>
            </div>}
            {!booking && <p className="carrier-detail-empty">{t("The shipper's contact details appear after they choose your response.")}</p>}
          </section>}
          {adminMode && <section className="carrier-detail-customer-card">
            <div className="carrier-detail-section-title"><span className="carrier-detail-icon"><UserRound size={17} /></span><div><small>{t("Shipper")}</small><h3>{adminShipper?.company_name ?? shipment?.shipper?.company_name ?? t("Company not provided")}</h3></div></div>
            <div className="carrier-detail-facts">
              <div><span>{t("Contact name")}</span><strong>{adminShipper?.full_name || t("Name not provided")}</strong></div>
              <div><span>{t("Phone")}</span><strong>{adminShipper?.phone || t("Phone not provided")}</strong></div>
            </div>
          </section>}
        </div>
      </div>
      {isRequest && <footer className="carrier-detail-footer">
        <span>{returnFromBooking ? t("This return pickup is scheduled after the five-hour turnaround buffer.") : t("Review the details before answering this request.")}</span>
        <div><button className="text-action text-action-danger" type="button" disabled={busy || !canRespond} title={!canRespond ? t("Carrier documents need attention") : undefined} onClick={() => { onRespond(selection.shipment, selection.truck, false); onClose(); }}>{t("Decline")}</button><Button disabled={busy || !canRespond} title={!canRespond ? t("Carrier documents need attention") : undefined} onClick={() => { onRespond(selection.shipment, selection.truck, true); onClose(); }}>{t("Accept at this price")}</Button></div>
      </footer>}
    </section>
  </div>;
}

function AdminPages(props: {
  activePage: string; onNavigate: (page: WorkspacePage) => void; pendingCarriers: AdminProfile[]; carriers: AdminProfile[]; shippers: AdminProfile[]; trucks: TruckRow[]; documents: CarrierDocument[]; shipments: ShipmentRow[]; offers: OfferRow[]; bookings: BookingRow[];
  pricing: PricingParameters; pricingDraft: Record<string, string>; setPricingDraft: (value: Record<string, string>) => void; busy: boolean;
  onReviewCarrier: (carrier: AdminProfile, status: "approved" | "rejected" | "pending") => void; onOpenDocument: (document: CarrierDocument) => void; onReviewDocument: (document: CarrierDocument, status: "approved" | "rejected") => void;
  onUpdateShipment: (shipment: ShipmentRow, status: string) => void; onSavePricing: (event: FormEvent<HTMLFormElement>) => void; onSetCommissionReceived: (booking: BookingRow, received: boolean) => void;
}) {
  const [period, setPeriod] = useState<EarningsPeriod>("this_month");
  const { activePage, carriers, shippers, trucks, documents, shipments, offers, bookings, pricing } = props;
  const commissionBookings = bookings.filter((booking) => booking.siftli_commission_status !== "legacy");
  const periodWindow = earningsPeriodWindow(period);
  const isInPeriod = (value: string | null | undefined, start: Date, end: Date) => {
    if (!value) return false;
    const timestamp = Date.parse(value);
    return Number.isFinite(timestamp) && timestamp >= start.getTime() && timestamp < end.getTime();
  };
  const currentPeriodBookings = bookings.filter((booking) => isInPeriod(booking.created_at, periodWindow.start, periodWindow.end));
  const previousPeriodBookings = bookings.filter((booking) => isInPeriod(booking.created_at, periodWindow.previousStart, periodWindow.previousEnd));
  const commissionDueBookings = commissionBookings.filter((booking) => booking.siftli_commission_status === "due");
  const commissionReceivedBookings = commissionBookings.filter((booking) => booking.siftli_commission_status === "received");
  const commissionDue = commissionDueBookings.filter((booking) => isInPeriod(booking.created_at, periodWindow.start, periodWindow.end)).reduce((sum, booking) => sum + Number(booking.siftli_commission_mad || 0), 0);
  const previousCommissionDue = commissionDueBookings.filter((booking) => isInPeriod(booking.created_at, periodWindow.previousStart, periodWindow.previousEnd)).reduce((sum, booking) => sum + Number(booking.siftli_commission_mad || 0), 0);
  const commissionReceived = commissionReceivedBookings.filter((booking) => isInPeriod(booking.siftli_commission_received_at, periodWindow.start, periodWindow.end)).reduce((sum, booking) => sum + Number(booking.siftli_commission_mad || 0), 0);
  const previousCommissionReceived = commissionReceivedBookings.filter((booking) => isInPeriod(booking.siftli_commission_received_at, periodWindow.previousStart, periodWindow.previousEnd)).reduce((sum, booking) => sum + Number(booking.siftli_commission_mad || 0), 0);
  const madMetric = (amount: number) => <>{Math.round(amount).toLocaleString(currentLocale())}<small>{t("MAD")}</small></>;
  const periodChange = (current: number, previous: number) => {
    if (period === "all_time") return { label: "—", tone: "neutral" as const, title: "No comparison available for all time" };
    if (previous === 0) return { label: current === 0 ? "0%" : t("New"), tone: current === 0 ? "neutral" as const : "positive" as const };
    const rounded = Math.round(((current - previous) / previous) * 1000) / 10;
    const change = rounded === 0 ? 0 : rounded;
    return {
      label: `${change > 0 ? "+" : ""}${change.toLocaleString(currentLocale(), { maximumFractionDigits: 1 })}%`,
      tone: change > 0 ? "positive" as const : change < 0 ? "negative" as const : "neutral" as const,
    };
  };
  const periodShipments = shipments.filter((shipment) => isInPeriod(shipment.created_at, periodWindow.start, periodWindow.end));
  const previousPeriodShipments = shipments.filter((shipment) => isInPeriod(shipment.created_at, periodWindow.previousStart, periodWindow.previousEnd));
  const approvedCarrierIds = new Set(carriers.filter((carrier) => carrier.verification_status === "approved").map((carrier) => carrier.id));
  const approvedCarrierTrucksInPeriod = trucks.filter((truck) => approvedCarrierIds.has(truck.carrier_id) && isInPeriod(truck.created_at, periodWindow.start, periodWindow.end));
  const approvedCarrierTrucksPreviousPeriod = trucks.filter((truck) => approvedCarrierIds.has(truck.carrier_id) && isInPeriod(truck.created_at, periodWindow.previousStart, periodWindow.previousEnd));
  const shippersInPeriod = shippers.filter((shipper) => isInPeriod(shipper.created_at, periodWindow.start, periodWindow.end));
  const shippersPreviousPeriod = shippers.filter((shipper) => isInPeriod(shipper.created_at, periodWindow.previousStart, periodWindow.previousEnd));
  const reservedLoadsInPeriod = new Set(currentPeriodBookings.map((booking) => booking.shipment_id)).size;
  const reservedLoadsPreviousPeriod = new Set(previousPeriodBookings.map((booking) => booking.shipment_id)).size;
  const recentTransactions = [...bookings]
    .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))
    .slice(0, 5);
  const adminStatusesFor = (shipment: ShipmentRow) => {
    const booking = bookings.find((item) => item.shipment_id === shipment.id);
    if (!booking) return ["requested"];
    if (booking.status === "confirmed") return ["accepted", "in_transit"];
    if (booking.status === "in_transit") return ["in_transit", "delivered"];
    return ["delivered"];
  };
  return <>
    {activePage === "overview" && <>
      <PageTitle kicker="SIFTLI OPERATIONS" title="Admin overview" description="A clear snapshot of marketplace activity and carrier commissions." action={
        <div className="admin-overview-period-filter">
          <label htmlFor="admin-overview-period">{t("Date range")}</label>
          <select id="admin-overview-period" value={period} onChange={(event) => setPeriod(event.target.value as EarningsPeriod)}>
            <option value="today">{t("Today")}</option>
            <option value="last_3_days">{t("Last 3 days")}</option>
            <option value="this_week">{t("This week")}</option>
            <option value="this_month">{t("This month")}</option>
            <option value="all_time">{t("All time")}</option>
          </select>
        </div>
      } />
      <div className="admin-overview-metrics">
        <AdminOverviewMetric label="Carrier commission received" value={madMetric(commissionReceived)} change={periodChange(commissionReceived, previousCommissionReceived)} detail="Commission received during the selected period" icon={Wallet} />
        <AdminOverviewMetric label="Carrier commission due" value={madMetric(commissionDue)} change={periodChange(commissionDue, previousCommissionDue)} detail="Unpaid commission from bookings in the selected period" icon={Wallet} />
        <AdminOverviewMetric label="Shipment requests" value={periodShipments.length} change={periodChange(periodShipments.length, previousPeriodShipments.length)} detail="Requests created during the selected period" icon={Package} />
        <AdminOverviewMetric label="Trucks added" value={approvedCarrierTrucksInPeriod.length} change={periodChange(approvedCarrierTrucksInPeriod.length, approvedCarrierTrucksPreviousPeriod.length)} detail="Trucks added by approved carriers during the selected period" icon={Truck} />
        <AdminOverviewMetric label="New shippers" value={shippersInPeriod.length} change={periodChange(shippersInPeriod.length, shippersPreviousPeriod.length)} detail="Shippers registered during the selected period" icon={UsersRound} />
        <AdminOverviewMetric label="Reserved loads" value={reservedLoadsInPeriod} change={periodChange(reservedLoadsInPeriod, reservedLoadsPreviousPeriod)} detail="Loads reserved during the selected period" icon={PackageCheck} />
      </div>
      <AdminCommissionChart bookings={commissionBookings} period={period} />
      <section className="panel functional-panel admin-transactions-panel">
        <PanelHeader title="Recent carrier commissions" description="The shipper pays the full total to the carrier in cash. Commission is included; record it when the carrier remits it to Siftli." action={<Button variant="secondary" onClick={() => props.onNavigate("transactions")}>{t("See more")} <ArrowRight size={14} /></Button>} />
        <AdminCommissionTransactionsTable bookings={recentTransactions} busy={props.busy} onSetCommissionReceived={props.onSetCommissionReceived} />
      </section>
    </>}
    {activePage === "transactions" && <>
      <PageTitle kicker="SIFTLI OPERATIONS" title="Transactions" description="Review every booking transaction and its Siftli commission." />
      <section className="panel functional-panel admin-transactions-panel">
        <PanelHeader title="All transactions" description="Transactions are sorted from newest to oldest." />
        <AdminCommissionTransactionsTable bookings={[...bookings].sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))} busy={props.busy} onSetCommissionReceived={props.onSetCommissionReceived} />
      </section>
    </>}
    {activePage === "carriers" && <><PageTitle kicker="SIFTLI OPERATIONS" title="Carrier verification" description="Review private documents and approve or reject carrier profiles." /><section className="panel functional-panel"><PanelHeader title="All carrier accounts" description={`${carriers.length} ${t("registered carrier profiles")}`} />{carriers.length ? <CarrierReviewList carriers={carriers} trucks={trucks} documents={documents} onReview={props.onReviewCarrier} onOpenDocument={props.onOpenDocument} onReviewDocument={props.onReviewDocument} busy={props.busy} /> : <EmptyState title="No carriers registered" detail="Carrier signups create a pending profile here." />}</section></>}
    {activePage === "operations" && <AdminOperationsView shipments={shipments} offers={offers} bookings={bookings} trucks={trucks} carriers={carriers} shippers={shippers} documents={documents} onOpenDocument={props.onOpenDocument} busy={props.busy} onUpdateShipment={props.onUpdateShipment} adminStatusesFor={adminStatusesFor} />}
    {activePage === "pricing" && <><PageTitle kicker="SIFTLI OPERATIONS" title="Pricing model" description="Edit the assumptions used by public search and calculated shipment prices." /><form className="panel functional-panel" onSubmit={props.onSavePricing}><PanelHeader title="Cost inputs" description="Changes apply to future estimates and shipment requests." /><div className="functional-pricing-grid">{[
      ["diesel_price_mad", "Diesel price (MAD/L)"], ["flatbed_consumption_l_per_100km", "Container truck fuel (L/100 km)"], ["curtainsider_consumption_l_per_100km", "Curtainsider fuel (L/100 km)"], ["box_truck_consumption_l_per_100km", "Tanker truck fuel (L/100 km)"], ["refrigerated_consumption_l_per_100km", "Refrigerated fuel (L/100 km)"], ["driver_cost_per_hour_mad", "Driver cost (MAD/hour)"], ["vehicle_cost_per_km_mad", "Vehicle cost (MAD/km)"], ["carrier_margin_percent", "Carrier margin (%)"], ["platform_fee_percent", "Siftli commission (%)"],
    ].map(([key, label]) => <label key={key}>{t(label)}<input type="number" step="0.01" min="0" required value={props.pricingDraft[key] ?? String(pricing[key as keyof PricingParameters] ?? "")} onChange={(event) => props.setPricingDraft({ ...props.pricingDraft, [key]: event.target.value })} /></label>)}</div><div className="functional-note"><ShieldCheck size={15} />{t("Toll costs now come from the ADM gate tariff grid by vehicle class. The old per-kilometre reserve is no longer used.")}</div><div className="functional-note"><Fuel size={15} /><div><strong>{t("Daily fuel price check")}</strong><br />{t("Siftli checks the source daily; the publication date shows when its price was last updated.")}<br />{t(pricing.diesel_price_sync_status === "error" ? "Fuel source check failed; the last saved price is kept." : pricing.diesel_price_sync_status === "manual" ? "The diesel price was entered manually; daily source checks continue." : pricing.diesel_price_sync_status === "fresh" ? "Source check succeeded." : "Waiting for the first source check")}<br />{t("Last check")}: {pricing.diesel_price_last_checked_at ? new Date(pricing.diesel_price_last_checked_at).toLocaleString(currentLocale()) : "—"}{pricing.diesel_price_data_as_of && <> · {t("Data as of")} {new Date(pricing.diesel_price_data_as_of).toLocaleDateString(currentLocale())}</>}{pricing.diesel_price_source && <> · {pricing.diesel_price_source_url ? <a href={pricing.diesel_price_source_url} target="_blank" rel="noreferrer">{pricing.diesel_price_source}</a> : pricing.diesel_price_source}</>}</div></div><div className="functional-note"><CircleHelp size={15} />{t("TomTom calculates commercial truck routes using road restrictions and current traffic. Route details may differ when a carrier vehicle has other dimensions.")}</div><Button disabled={props.busy}>{t("Save pricing parameters")}</Button><p className="functional-updated">{pricing.updated_at ? `${t("Last updated")} ${new Date(pricing.updated_at).toLocaleString(currentLocale())}` : ""}</p></form></>}
  </>;
}

function AdminCommissionTransactionsTable({ bookings, busy, onSetCommissionReceived }: {
  bookings: BookingRow[];
  busy: boolean;
  onSetCommissionReceived: (booking: BookingRow, received: boolean) => void;
}) {
  const adminMoney = (amount: number) => Math.round(amount).toLocaleString(currentLocale());
  return <div className="shipment-table-wrap admin-transactions-table-wrap">
    <table className="shipment-table admin-transactions-table">
      <thead><tr><th>{t("ID")}</th><th>{t("Shipper")}</th><th>{t("Carrier")}</th><th>{t("Total paid by shipper")}</th><th>{t("Siftli commission")}</th><th>{t("STATUS")}</th><th>{t("Action")}</th></tr></thead>
      <tbody>{bookings.length ? bookings.map((booking) => <tr key={booking.id}>
        <td><strong className="admin-transaction-id">{shipmentReference(booking.shipment_id)}</strong></td>
        <td>{booking.shipper?.company_name || t("Unknown shipper")}</td>
        <td>{booking.carrier?.company_name || t("Unknown carrier")}</td>
        <td><strong className="admin-transaction-amount">{adminMoney(Number(booking.accepted_price_mad || 0))} {t("MAD")}</strong></td>
        <td><strong className="admin-transaction-cut">{adminMoney(Number(booking.siftli_commission_mad || 0))} {t("MAD")}</strong><small>{booking.siftli_commission_percent}% · {t(booking.siftli_commission_included_in_total ? "Commission included in total paid by shipper" : "Remitted separately by carrier")}</small></td>
        <td><StatusTag value={booking.siftli_commission_status} /></td>
        <td><Button variant="secondary" disabled={busy || booking.siftli_commission_status === "legacy"} onClick={() => onSetCommissionReceived(booking, booking.siftli_commission_status !== "received")}>{t(booking.siftli_commission_status === "received" ? "Mark commission due" : "Mark commission received")}</Button></td>
      </tr>) : <tr><td className="empty-state" colSpan={7}>{t("No carrier commissions yet")}</td></tr>}</tbody>
    </table>
  </div>;
}

function AdminOperationsView({
  shipments, offers, bookings, trucks, carriers, shippers, documents, onOpenDocument, busy, onUpdateShipment, adminStatusesFor,
}: {
  shipments: ShipmentRow[];
  offers: OfferRow[];
  bookings: BookingRow[];
  trucks: TruckRow[];
  carriers: AdminProfile[];
  shippers: AdminProfile[];
  documents: CarrierDocument[];
  onOpenDocument: (document: CarrierDocument) => void;
  busy: boolean;
  onUpdateShipment: (shipment: ShipmentRow, status: string) => void;
  adminStatusesFor: (shipment: ShipmentRow) => string[];
}) {
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [selectedOffer, setSelectedOffer] = useState<{ offer: OfferRow; shipment: ShipmentRow | undefined; truck: TruckRow | undefined; booking: BookingRow | undefined; carrier: AdminProfile | undefined; shipper: AdminProfile | undefined } | null>(null);
  const offersByShipment = useMemo(() => {
    const grouped = new Map<string, OfferRow[]>();
    for (const offer of offers) grouped.set(offer.shipment_id, [...(grouped.get(offer.shipment_id) ?? []), offer]);
    return grouped;
  }, [offers]);
  const filteredShipments = shipments.filter((shipment) => {
    const shipmentOffers = offersByShipment.get(shipment.id) ?? [];
    const searchText = [
      shipmentReference(shipment.id), shipment.origin, shipment.destination, shipment.cargo_type,
      shipment.shipper?.company_name ?? "",
      ...shipmentOffers.flatMap((offer) => [offer.carrier?.company_name ?? "", offer.truck?.label ?? ""]),
    ].join(" ").toLocaleLowerCase();
    return (!query || searchText.includes(query.toLocaleLowerCase()))
      && (statusFilter === "all" || shipment.status === statusFilter);
  });

  return <>
    <PageTitle kicker="SIFTLI OPERATIONS" title="Offers by shipment" description="Review carrier offers alongside each shipment request, its status, pickup date and fixed price." />
    <section className="panel functional-panel admin-shipment-offers-panel">
      <PanelHeader title="Offers grouped by shipment" description={`${shipments.length} ${t("shipment requests")} · ${offers.length} ${t("carrier responses")}`} />
      <ShipmentToolbar query={query} setQuery={setQuery} status={statusFilter} setStatus={setStatusFilter} />
      <div className="admin-shipment-offer-groups">
        {filteredShipments.length ? filteredShipments.map((shipment) => {
          const shipmentOffers = offersByShipment.get(shipment.id) ?? [];
          const booking = bookings.find((item) => item.shipment_id === shipment.id);
          return <details className="admin-shipment-offer-group" key={shipment.id} open={shipmentOffers.length > 0}>
            <summary className="admin-shipment-offer-summary">
              <div className="admin-shipment-summary-main">
                <strong>{shipmentReference(shipment.id)}</strong>
                <span>{shipmentRouteLabel(shipment)}</span>
                <small>{shipment.shipper?.company_name ?? t("Shipper")} · {shipmentPickupLabel(shipment)}</small>
              </div>
              <div className="admin-shipment-summary-meta">
                <StatusTag value={shipment.status} />
                {booking && <StatusTag value={booking.status} label="Booked" />}
                <span className="count-badge">{shipmentOffers.length} {t("carrier responses")}</span>
                <strong>{Math.round(shipment.indicative_price_mad).toLocaleString(currentLocale())} {t("MAD")}</strong>
                <ChevronDown size={17} aria-hidden="true" />
              </div>
            </summary>
            <div className="admin-shipment-offer-content">
              <div className="admin-shipment-offer-context">
                <span><small>{t("CARGO")}</small><strong>{t(shipment.cargo_type)} · {shipment.weight_tonnes} {t("t")}</strong></span>
                <span><small>{t("PICKUP")}</small><strong>{shipmentPickupLabel(shipment)} · {shipmentFrequencyLabel(shipment.frequency, shipment.frequency_days)}</strong></span>
                <label><span>{t("Update shipment status")}</span><select aria-label={t("Update shipment status")} disabled={busy} value={shipment.status} onChange={(event) => onUpdateShipment(shipment, event.target.value)}>{adminStatusesFor(shipment).map((status) => <option key={status} value={status}>{statusLabel(status)}</option>)}</select></label>
              </div>
              {shipmentOffers.length ? <div className="admin-carrier-offers">{shipmentOffers.map((offer) => <button className="admin-carrier-offer admin-carrier-offer-button" type="button" key={offer.id} onClick={() => setSelectedOffer({
                offer,
                shipment,
                truck: trucks.find((item) => item.id === offer.truck_id),
                booking: bookings.find((item) => item.offer_id === offer.id),
                carrier: carriers.find((item) => item.id === offer.carrier_id),
                shipper: shippers.find((item) => item.id === shipment.shipper_id),
              })} aria-label={`${t("View details")}: ${offer.carrier?.company_name ?? t("Carrier")} · ${shipmentRouteLabel(shipment)}`}>
                <div className="admin-carrier-offer-main">
                  <strong>{offer.carrier?.company_name ?? t("Carrier")} <StatusTag value={offer.status} label={offer.status === "pending" ? "Awaiting shipper choice" : undefined} /></strong>
                  <span><Truck size={14} />{offer.truck?.label ?? t("Truck unavailable")} · {offer.truck?.vehicle_type ?? ""}</span>
                  <small>{t("Response received")}: {dateLabel(offer.created_at)}</small>
                  {offer.note && <p>{offer.note}</p>}
                  <span className="admin-carrier-offer-open-hint"><ChevronRight size={14} />{t("View details")}</span>
                </div>
                <strong className="admin-carrier-offer-price">{Math.round(Number(offer.offered_price_mad || shipment.indicative_price_mad)).toLocaleString(currentLocale())} <small>{t("MAD")}</small></strong>
              </button>)}</div> : <p className="admin-no-carrier-offers">{t("No carrier offers for this shipment yet.")}</p>}
            </div>
          </details>;
        }) : <EmptyState title={query || statusFilter !== "all" ? "No shipment requests match this view." : "No shipment requests yet"} detail={query || statusFilter !== "all" ? "Try a different search or status." : "New requests appear when a shipper submits one."} />}
      </div>
    </section>
    {selectedOffer && <CarrierDetailDialog
      selection={{ kind: "response", offer: selectedOffer.offer, shipment: selectedOffer.shipment, truck: selectedOffer.truck, booking: selectedOffer.booking }}
      onClose={() => setSelectedOffer(null)}
      onRespond={() => undefined}
      canRespond={false}
      busy={busy}
      adminMode
      adminCarrier={selectedOffer.carrier}
      adminShipper={selectedOffer.shipper}
      documents={documents}
      onOpenDocument={onOpenDocument}
    />}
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

function ShipmentTable({ shipments, showCompany, offerCountByShipment, bookedShipmentIds, busy, onViewOffers, onRemoveRequest }: { shipments: ShipmentRow[]; showCompany: boolean; offerCountByShipment: Record<string, number>; bookedShipmentIds: Set<string>; busy: boolean; onViewOffers: (shipmentId: string) => void; onRemoveRequest: (shipment: ShipmentRow) => void }) {
  const emptyColSpan = showCompany ? 8 : 7;
  return <div className="shipment-table-wrap"><table className="shipment-table"><thead><tr><th>{t("SHIPMENT")}</th><th>{t("ROUTE")}</th><th>{t("PICKUP")}</th><th>{t("STATUS")}</th>{showCompany && <th>{t("COMPANY")}</th>}<th>{t("RESPONSES")}</th><th>{t("PRICE")}</th><th><span className="sr-only">{t("Actions")}</span></th></tr></thead><tbody>{shipments.length ? shipments.map((shipment) => <tr key={shipment.id}><td><strong className="shipment-id">{shipmentReference(shipment.id)}</strong><span className="shipment-cargo">{t(shipment.vehicle_type)} · {t(shipment.cargo_type)} · {shipment.weight_tonnes} {t("t")}</span></td><td><span className="table-route">{t(shipment.origin)}<ArrowRight size={12} />{t(shipment.destination)}</span></td><td><span>{shipmentPickupLabel(shipment)}</span><small className="shipment-cadence">{shipmentFrequencyLabel(shipment.frequency, shipment.frequency_days)}</small></td><td><StatusTag value={shipment.status} /></td>{showCompany && <td>{shipment.shipper?.company_name ?? t("Shipper")}</td>}<td><span className="count-badge">{offerCountByShipment[shipment.id] ?? 0}</span></td><td>{shipment.indicative_price_mad.toLocaleString(currentLocale())} {t("MAD")}</td><td><div className="shipment-table-actions"><button className="text-action" type="button" onClick={() => onViewOffers(shipment.id)}>{t("View responses")}</button>{!bookedShipmentIds.has(shipment.id) && shipment.status === "requested" && <button className="text-action text-action-danger" type="button" disabled={busy} onClick={() => onRemoveRequest(shipment)}><Trash2 size={12} />{t("Remove request")}</button>}</div></td></tr>) : <tr><td className="empty-state" colSpan={emptyColSpan}>{t("No shipment requests match this view.")}</td></tr>}</tbody></table></div>;
}

function ShipmentForm({ onSubmit, busy, pricing }: { onSubmit: (event: FormEvent<HTMLFormElement>) => void; busy: boolean; pricing: PricingParameters }) {
  type TruckGroup = { id: number; vehicleType: (typeof truckTypes)[number]; quantity: string; cargo: (typeof cargoTypes)[number]; weight: string };
  const truckOptions = [
    { type: "Refrigerated", image: "/vehicles/refrigerated-cutout.webp", consumption: pricing.refrigerated_consumption_l_per_100km },
    { type: "Curtainsider", image: "/vehicles/curtainsider-cutout.webp", consumption: pricing.curtainsider_consumption_l_per_100km },
    { type: "Container truck", image: "/vehicles/container-truck-cutout.webp", consumption: pricing.flatbed_consumption_l_per_100km },
    { type: "Tanker truck", image: "/vehicles/tanker-truck-cutout.webp", consumption: pricing.box_truck_consumption_l_per_100km },
  ] as const;
  const [origin, setOrigin] = useState("Casablanca");
  const [destination, setDestination] = useState("Marrakech");
  const [pickupDate, setPickupDate] = useState("");
  const [pickupTime, setPickupTime] = useState("08:00");
  const [truckGroups, setTruckGroups] = useState<TruckGroup[]>([{ id: 1, vehicleType: "Container truck", quantity: "1", cargo: "General cargo", weight: "10" }]);
  const [nextTruckGroupId, setNextTruckGroupId] = useState(2);
  const [frequency, setFrequency] = useState<ShipmentFrequency>("once");
  const [frequencyDays, setFrequencyDays] = useState<number[]>([]);
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [admTollQuote, setAdmTollQuote] = useState<AdmTollQuote | null>(null);
  useEffect(() => {
    const schedule = defaultPickupSchedule();
    setPickupDate(schedule.date);
    setPickupTime(schedule.time);
  }, []);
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
  const totalTruckCount = truckGroups.reduce((total, group) => total + (Number(group.quantity) || 0), 0);
  const truckGroupsValid = truckGroups.length > 0 && truckGroups.length <= 100
    && truckGroups.every((group) => Number.isInteger(Number(group.quantity)) && Number(group.quantity) >= 1 && Number(group.quantity) <= 100
      && Number.isFinite(Number(group.weight)) && Number(group.weight) >= 0.1 && Number(group.weight) <= 100)
    && totalTruckCount <= 100;
  const lineEstimates = routeState.route && truckGroupsValid
    ? truckGroups.map((group) => calculateTransportPrice(routeState.route!.distanceKm, group.vehicleType, pricing, Number(group.weight), admTollQuote, routeState.route!.durationHours))
    : [];
  const estimate = lineEstimates.length ? {
    carrierPriceMad: lineEstimates.reduce((sum, item, index) => sum + item.carrierPriceMad * Number(truckGroups[index].quantity), 0),
    recommendedPriceMad: lineEstimates.reduce((sum, item, index) => sum + item.recommendedPriceMad * Number(truckGroups[index].quantity), 0),
    carrierCommissionMad: lineEstimates.reduce((sum, item, index) => sum + item.carrierCommissionMad * Number(truckGroups[index].quantity), 0),
    fuelMad: lineEstimates.reduce((sum, item, index) => sum + item.fuelMad * Number(truckGroups[index].quantity), 0),
    driverMad: lineEstimates.reduce((sum, item, index) => sum + item.driverMad * Number(truckGroups[index].quantity), 0),
    vehicleMad: lineEstimates.reduce((sum, item, index) => sum + item.vehicleMad * Number(truckGroups[index].quantity), 0),
    tollMad: lineEstimates.reduce((sum, item, index) => sum + item.tollMad * Number(truckGroups[index].quantity), 0),
    tollKnown: lineEstimates.every((item) => item.tollKnown),
  } : null;
  const frequencyError = shipmentFrequencyError(frequency, frequencyDays);
  const usesWeekdays = frequency === "weekly" || frequency === "custom";
  const fuelPrice = Number(pricing.diesel_price_mad).toLocaleString(currentLocale(), { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  function toggleFrequencyDay(day: number) {
    setFrequencyDays((selected) => selected.includes(day) ? selected.filter((item) => item !== day) : [...selected, day].sort((first, second) => first - second));
  }
  function resetForm() {
    setOrigin("Casablanca");
    setDestination("Marrakech");
    const schedule = defaultPickupSchedule();
    setPickupDate(schedule.date);
    setPickupTime(schedule.time);
    setTruckGroups([{ id: 1, vehicleType: "Container truck", quantity: "1", cargo: "General cargo", weight: "10" }]);
    setNextTruckGroupId(2);
    setFrequency("once");
    setFrequencyDays([]);
    setScheduleOpen(false);
  }
  function updateTruckGroup(id: number, patch: Partial<Omit<TruckGroup, "id">>) {
    setTruckGroups((groups) => groups.map((group) => group.id === id ? { ...group, ...patch } : group));
  }
  function addTruckGroup() {
    if (truckGroups.length >= 100 || totalTruckCount >= 100) return;
    setTruckGroups((groups) => [...groups, { id: nextTruckGroupId, vehicleType: "Container truck", quantity: "1", cargo: "General cargo", weight: "10" }]);
    setNextTruckGroupId((id) => id + 1);
  }
  return <form className="shipper-request-layout" onSubmit={onSubmit} onReset={resetForm}>
    <section className="shipper-request-main">
      <header className="shipper-request-heading">
        <span className="shipper-request-eyebrow">{t("NEW SHIPMENT REQUEST")}</span>
        <h2>{t("Create a shipment request")}</h2>
        <p>{t("The calculated recommended price is fixed. Compatible carriers can accept it or decline the request.")}</p>
      </header>
      <div className="shipper-route-fields">
        <CitySelect label="Pickup city" value={origin} onChange={setOrigin} />
        <CitySelect label="Delivery city" value={destination} onChange={setDestination} />
        <label>{t("Pickup date")}<input type="date" name="pickupDate" min={localTodayString()} value={pickupDate} onChange={(event) => setPickupDate(event.target.value)} required /></label>
        <label>{t("Pickup time")}<input type="time" name="pickupTime" value={pickupTime} onChange={(event) => setPickupTime(event.target.value)} step="60" required /></label>
      </div>
      <fieldset className="shipper-truck-picker">
        <legend>{t("Truck groups")}</legend>
        <div className="shipper-truck-groups">
          {truckGroups.map((group, index) => <section className="shipper-truck-group" key={group.id}>
            <div className="shipper-truck-group-heading"><strong>{t("Truck group {number}", { number: index + 1 })}</strong>{truckGroups.length > 1 && <button className="shipper-remove-truck-group" type="button" aria-label={t("Remove truck group")} onClick={() => setTruckGroups((groups) => groups.filter((item) => item.id !== group.id))}><Trash2 size={14} />{t("Remove")}</button>}</div>
            <div className="shipper-truck-group-picker">
              <span className="shipper-truck-group-label">{t("Truck type")}</span>
              <input type="hidden" name="vehicleType" value={group.vehicleType} />
              <div className="shipper-truck-options">
                {truckOptions.map(({ type, image, consumption }) => <label className={`shipper-truck-option ${group.vehicleType === type ? "is-selected" : ""}`} key={type}>
                  <input type="radio" name={`truck-type-${group.id}`} value={type} checked={group.vehicleType === type} onChange={() => updateTruckGroup(group.id, { vehicleType: type })} />
                  <span className="shipper-truck-option-visual"><img className="shipper-truck-option-image" src={image} alt="" /><strong>{t(type)}</strong></span>
                  <span className="shipper-truck-option-copy"><small>{t("Estimated consumption · {litres} L/100 km", { litres: consumption })}</small></span>
                  {group.vehicleType === type && <Check className="shipper-truck-selected" size={18} aria-hidden="true" />}
                </label>)}
              </div>
            </div>
            <div className="shipper-truck-group-fields">
              <label>{t("Quantity")}<input name="quantity" type="number" min="1" max="100" step="1" required value={group.quantity} onChange={(event) => updateTruckGroup(group.id, { quantity: event.target.value })} /></label>
              <label>{t("Cargo type")}<select name="cargo" value={group.cargo} onChange={(event) => updateTruckGroup(group.id, { cargo: event.target.value as (typeof cargoTypes)[number] })}>{cargoTypes.map((item) => <option key={item} value={item}>{t(item)}</option>)}</select></label>
              <label>{t("Weight per truck (tonnes)")}<input name="weight" type="number" min="0.1" max="100" step="0.1" required value={group.weight} onChange={(event) => updateTruckGroup(group.id, { weight: event.target.value })} /></label>
            </div>
          </section>)}
        </div>
        <button className="shipper-add-truck-group" type="button" disabled={truckGroups.length >= 100 || totalTruckCount >= 100} onClick={addTruckGroup}><Plus size={15} />{t("Add another truck group")}</button>
        <p className="shipper-truck-groups-note">{t("All groups share this route, pickup date and schedule.")} {t("Each truck will be sent as a separate fixed-price request. Carriers can accept or decline each one.")}</p>
        {!truckGroupsValid && <span className="shipper-frequency-error" role="alert">{t("A grouped request can include up to 100 trucks; check each quantity and weight.")}</span>}
      </fieldset>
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
      <input type="hidden" name="origin" value={origin} />
      <input type="hidden" name="destination" value={destination} />
    </section>
    <aside className="shipper-request-summary" aria-live="polite">
      <div className="shipper-request-summary-header">
        <span>{t("Itinerary")}</span>
        <strong>{t(origin)} <ArrowRight size={19} aria-hidden="true" /> {t(destination)}</strong>
        <small>{routeState.route ? routeState.route.distanceKm + " " + t("km") + " · " + t("Estimated duration: {duration}", { duration: formatRouteDuration(routeState.route.durationHours, currentLocale()) }) + " · " : ""}{shipmentPickupLabel({ pickup_date: pickupDate, pickup_time: pickupTime })}</small>
      </div>
      <div className="shipper-request-summary-content">
        {estimate ? <>
          <div className="shipper-estimate-groups">
            {truckGroups.map((group, index) => <div key={group.id}><span><strong>{group.quantity} × {t(group.vehicleType)}</strong><small>{t(group.cargo)} · {group.weight} {t("t")}</small></span><b>{(lineEstimates[index].recommendedPriceMad * Number(group.quantity)).toLocaleString(currentLocale())} {t("MAD")}</b></div>)}
          </div>
          <section className="shipper-carrier-breakdown" aria-label={t("Carrier freight before Siftli commission")}>
            <div className="shipper-carrier-breakdown-total"><span><Wallet size={17} aria-hidden="true" />{t("Carrier freight before Siftli commission")}</span><strong>{estimate.carrierPriceMad.toLocaleString(currentLocale())} {t("MAD")}</strong></div>
            <p className="shipper-carrier-breakdown-note">{t(estimate.tollKnown ? "Cost details are included in the carrier amount and are not added again." : "Toll is excluded until confirmed; the other costs are included in the carrier amount.")}</p>
            <div className="shipper-cost-rows shipper-cost-rows-included">
              <div><span><Fuel size={17} aria-hidden="true" />{t("Fuel")} ({fuelPrice} MAD/L)</span><strong>{estimate.fuelMad.toLocaleString(currentLocale())} {t("MAD")}</strong></div>
              <div><span><UserRound size={17} aria-hidden="true" />{t("Driver cost")}</span><strong>{estimate.driverMad.toLocaleString(currentLocale())} {t("MAD")}</strong></div>
              <div><span><Truck size={17} aria-hidden="true" />{t("Vehicle cost")}</span><strong>{estimate.vehicleMad.toLocaleString(currentLocale())} {t("MAD")}</strong></div>
              <div><span><Route size={17} aria-hidden="true" />{t("ADM toll")} · {t("ADM class {class}", { class: 3 })}</span><strong>{estimate.tollKnown ? estimate.tollMad.toLocaleString(currentLocale()) + " " + t("MAD") : t("To confirm")}</strong></div>
            </div>
          </section>
          <section className="shipper-platform-commission" aria-label={t("Siftli commission")}>
            <div className="shipper-carrier-breakdown-total"><span><Wallet size={17} aria-hidden="true" />{t("Siftli commission")} ({pricing.platform_fee_percent}%)</span><strong>{estimate.carrierCommissionMad.toLocaleString(currentLocale())} {t("MAD")}</strong></div>
          </section>
          <div className="shipper-estimate-total">
            <span>{t(estimate.tollKnown ? "Total price paid to carrier" : "Total price paid to carrier (ADM toll excluded)")}</span>
            <strong>{estimate.recommendedPriceMad.toLocaleString(currentLocale())} <small>{t("MAD")}</small></strong>
          </div>
          <p className="shipper-request-disclaimer">{t("Pay the total recommended amount to the carrier in cash at delivery.")} {t(estimate.tollKnown ? "Toll estimated with default ADM class 3; confirm the truck's actual class before booking." : "The price estimate excludes ADM toll because no tariff is available for this route.")}</p>
        </> : <div className="shipper-route-status" role="status">{routeState.loading ? <><span className="shipper-route-spinner" />{t("Calculating truck route and current traffic…")}</> : routeState.error ? t("TomTom could not calculate this truck route. Try again in a moment.") : t("Choose two different supported Moroccan cities to get a route estimate.")}</div>}
        <Button className="shipper-request-submit" type="submit" disabled={busy || !estimate || !truckGroupsValid || Boolean(frequencyError)}><Plus size={18} aria-hidden="true" />{busy ? t("Saving…") : t("Create shipment request")}<ArrowRight size={18} aria-hidden="true" /></Button>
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

function LoadCard(props: {
  shipment: ShipmentRow; trucks: TruckRow[]; bookings: BookingRow[]; ratingSummaries: Record<string, RatingSummary>; commissionPercent: number; marginPercent: number;
  onOpenDetails: (shipment: ShipmentRow, truck: TruckRow) => void; onRespond: (shipment: ShipmentRow, truck: TruckRow, accept: boolean) => void; canRespond: boolean; busy: boolean;
}) {
  const { shipment } = props;
  const returnFromBooking = shipment.match_return_from_booking_id
    ? props.bookings.find((booking) => booking.id === shipment.match_return_from_booking_id) ?? null
    : null;
  const matchingTruck = returnFromBooking
    ? props.trucks.find((truck) => truck.id === returnFromBooking.truck_id
      && truckSupportsShipment(truck, shipment)
      && (!truck.destination_cities.length || truck.destination_cities.some((city) => cityKey(city) === cityKey(shipment.destination)))
      && !truckHasBookingConflict(truck.id, shipment, props.bookings))
    : props.trucks.find((truck) => {
      if (!truckSupportsShipment(truck, shipment) || cityKey(truck.home_city) !== cityKey(shipment.origin)) return false;
      if (truck.destination_cities.length && !truck.destination_cities.some((city) => cityKey(city) === cityKey(shipment.destination))) return false;
      return !truckHasBookingConflict(truck.id, shipment, props.bookings);
    });
  if (!matchingTruck) return null;
  const price = shipmentPriceForCarrier(shipment, props.commissionPercent);
  const profit = shipmentCarrierProfit(shipment, props.commissionPercent, props.marginPercent);
  const openDetails = () => props.onOpenDetails(shipment, matchingTruck);
  return <article className="functional-card functional-card-clickable load-functional-card" onClick={openDetails}>
    <button type="button" className="functional-card-main functional-card-open" onClick={(event) => { event.stopPropagation(); openDetails(); }} aria-label={`${t("View details")}: ${shipmentReference(shipment.id)} ${shipmentRouteLabel(shipment)}`}>
      <span className="eyebrow">{t("SHIPMENT REQUEST")} {"\u00b7"} {shipmentReference(shipment.id)}</span>
      <strong>{t(shipment.origin)} <ArrowRight size={13} /> {t(shipment.destination)}</strong>
      <span>{shipment.shipper?.company_name ?? t("Shipper")}</span>
      <RatingSummaryBadge profileId={shipment.shipper_id} summaries={props.ratingSummaries} />
      <span>{t(shipment.cargo_type)} {"\u00b7"} {shipment.weight_tonnes} {t("tonnes")} {"\u00b7"} {shipmentPickupLabel(shipment)} {"\u00b7"} {shipmentFrequencyLabel(shipment.frequency, shipment.frequency_days)}</span>
      <small>{matchingTruck.label} {"\u00b7"} {matchingTruck.capacity_tonnes} {t("t")} {t(matchingTruck.vehicle_type)} {"\u00b7"} {t("ADM class {class}", { class: matchingTruck.adm_class ?? 3 })}</small>
      {returnFromBooking?.shipment && <small className="return-load-label">{t("Return load after {route}", { route: shipmentRouteLabel(returnFromBooking.shipment) })} · {t("5-hour turnaround")}</small>}
      <StatusTag value="requested" />
      <span className="functional-card-open-hint"><ChevronRight size={14} />{t("View details")}</span>
    </button>
    <div className="functional-card-price">
      <strong>{price.toLocaleString(currentLocale())} <small>MAD</small></strong>
      {returnFromBooking && <small className="carrier-no-margin-label">{t("Return price · no carrier margin")}</small>}
      {profit !== null && <div className={`carrier-margin-estimate${profit < 0 ? " carrier-margin-estimate-negative" : ""}`}><span>{t("Profit")}</span><strong>{profit.toLocaleString(currentLocale())} <small>{t("MAD")}</small></strong></div>}
      <div className="functional-actions">
        <Button disabled={props.busy || !props.canRespond} title={!props.canRespond ? t("Carrier documents need attention") : undefined} onClick={(event) => { event.stopPropagation(); props.onRespond(shipment, matchingTruck, true); }}>{t("Accept at this price")}</Button>
        <button className="text-action text-action-danger" disabled={props.busy || !props.canRespond} title={!props.canRespond ? t("Carrier documents need attention") : undefined} onClick={(event) => { event.stopPropagation(); props.onRespond(shipment, matchingTruck, false); }}>{t("Decline")}</button>
      </div>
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
      <label>{t("Assigned driver full name")}<input name="driverName" autoComplete="name" required minLength={2} maxLength={120} /></label>
      <label>{t("Assigned driver phone")}<input name="driverPhone" type="tel" autoComplete="tel" required minLength={7} maxLength={30} /></label>
    </div>
    <div className="functional-form-grid">
      <label>{t("Cargo types (comma-separated)")}<input name="cargoTypes" defaultValue={t("General cargo")} placeholder={t("For example: Steel & metal, General cargo")} /></label>
      <label>{t("Preferred destinations (comma-separated)")}<input name="destinations" placeholder={t("For example: Marrakech, Rabat")} /></label>
      <label>{t("Available from")}<input name="availableFrom" type="date" min={availableFrom || undefined} value={availableFrom} onChange={(event) => setAvailableFrom(event.target.value)} required /></label>
    </div>
    <div className="functional-form-submit"><span>{t("Add the assigned driver now. Upload this truck's vehicle and driver files after registration; admin approval is required before requests appear.")}</span><Button disabled={busy}><Plus size={15} />{t("Add to fleet")}</Button></div>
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

function BookingCashCard({ booking, documents, onOpenDocument, isReturnTrip = false }: { booking: BookingRow; documents: CarrierDocument[]; onOpenDocument: (document: CarrierDocument) => void; isReturnTrip?: boolean }) {
  const cashDue = booking.cash_due_from_shipper;
  return <article className="functional-card">
    <div className="functional-card-main">
      <strong>{shipmentRouteLabel(booking.shipment)}</strong>
      <span>{booking.carrier?.company_name ?? t("Carrier")} {"\u00b7"} {booking.truck?.label ?? t("Truck unavailable")}</span>
      <small>{shipmentDetailsLabel(booking.shipment)}</small>
      {isReturnTrip && <StatusTag value="pending" label="Return trip" />}
      <StatusTag value={booking.status} />
      <CarrierOfferDocumentsDisclosure carrierId={booking.carrier_id} carrierName={booking.carrier?.company_name ?? t("Carrier")} truckId={booking.truck_id} truckLabel={booking.truck?.label ?? t("Truck unavailable")} truckType={booking.truck?.vehicle_type ?? ""} documents={documents} onOpenDocument={onOpenDocument} />
      <small>{cashDue ? t("Pay the total recommended amount to the carrier in cash at delivery.") : t("Settlement for this booking is not recorded in Siftli.")}</small>
    </div>
    <div className="functional-card-price">
      <strong>{booking.accepted_price_mad.toLocaleString(currentLocale())} <small>MAD</small></strong>
      <small>{cashDue ? t("Cash payable to carrier") : t("Settlement not tracked")}</small>
    </div>
  </article>;
}

function BookingCard({ booking, onUpdate, busy, isReturnTrip = false }: { booking: BookingRow; onUpdate: (booking: BookingRow, status: "in_transit" | "delivered") => void; busy: boolean; isReturnTrip?: boolean }) {
  const commissionIncluded = booking.siftli_commission_included_in_total === true;
  return <article className="functional-card">
    <div className="functional-card-main">
      <strong>{shipmentRouteLabel(booking.shipment)}</strong>
      <span>{shipmentDetailsLabel(booking.shipment)}</span>
      <small className="shipment-cadence">{booking.shipment ? shipmentFrequencyLabel(booking.shipment.frequency, booking.shipment.frequency_days) : t("Schedule unavailable")}</small>
      <small>{booking.truck?.label ?? t("Truck unavailable")} {"\u00b7"} {booking.carrier?.company_name}</small>
      {isReturnTrip && <StatusTag value="pending" label="Return trip" />}
      {isReturnTrip && <div className="carrier-margin-estimate"><span>{t("Profit")}</span><strong>0 <small>{t("MAD")}</small></strong></div>}
      <small className="booking-shipper-contact"><strong>{t("Shipper contact")}:</strong> {booking.shipper?.full_name || booking.shipper?.company_name || t("Shipper")} {"\u00b7"} {booking.shipper?.phone || t("Phone not provided")}</small>
      <StatusTag value={booking.status} />
      {booking.siftli_commission_status === "legacy" ? <small>{t("Commission settlement needs an operations review.")}</small> : <small>{t("Siftli commission")}: {Number(booking.siftli_commission_mad || 0).toLocaleString(currentLocale())} {t("MAD")} {"\u00b7"} {t(booking.siftli_commission_status)}</small>}
      {commissionIncluded && <small>{t("The shipper pays you this total in cash; remit the included Siftli commission periodically.")}</small>}
    </div>
    <div className="functional-card-price">
      <strong>{booking.accepted_price_mad.toLocaleString(currentLocale())} <small>MAD</small></strong>
      <small>{booking.cash_due_from_shipper ? t("Payable to you in cash by the shipper") : t("Settlement not tracked")}</small>
      {booking.status === "confirmed" && <Button disabled={busy} onClick={() => onUpdate(booking, "in_transit")}>{t("Start trip")}</Button>}
      {booking.status === "in_transit" && <Button disabled={busy} onClick={() => onUpdate(booking, "delivered")}>{t("Mark delivered")}</Button>}
    </div>
  </article>;
}

function CarrierOfferDocumentsDisclosure({ carrierId, carrierName, truckId, truckLabel, truckType, documents, onOpenDocument }: {
  carrierId: string;
  carrierName: string;
  truckId: string;
  truckLabel: string;
  truckType: string;
  documents: CarrierDocument[];
  onOpenDocument: (document: CarrierDocument) => void;
}) {
  const carrierDocuments = documents.filter((document) => document.carrier_id === carrierId);
  const sections = [
    { title: "Company documents", files: carrierDocuments.filter((document) => !document.truck_id && document.document_type !== "driver_documents") },
    { title: "Documents for this truck", files: carrierDocuments.filter((document) => document.truck_id === truckId && document.document_type !== "driver_documents") },
    { title: "Driver documents", files: carrierDocuments.filter((document) => document.document_type === "driver_documents" && document.truck_id === truckId) },
  ];

  return <details className="carrier-offer-documents">
    <summary><ShieldCheck size={14} /><span>{t("View carrier and vehicle documents")}</span><ChevronDown size={14} /></summary>
    <div className="carrier-offer-documents-content">
      <p>{carrierName} {"\u00b7"} {truckLabel} {"\u00b7"} {t(truckType)}</p>
      {sections.map((section) => <section className="carrier-offer-document-section" key={section.title}>
        <h4>{t(section.title)}</h4>
        {section.files.length ? <div className="carrier-offer-document-list">{section.files.map((document) => <article className="carrier-offer-document-row" key={document.id}>
          <div>
            <strong>{t(carrierDocumentTypeLabel(document.document_type))}{document.document_detail && ` \u00b7 ${t(carrierDocumentDetailLabel(document.document_type, document.document_detail))}`}</strong>
            {document.truck_label && <small>{t("Truck concerned")}: {document.truck_label}</small>}
            {document.driver_name && <small>{t("Driver")}: {document.driver_name}</small>}
            {document.document_issued_at && <small>{t("Issued")}: {dateLabel(document.document_issued_at)}</small>}
          </div>
          <StatusTag value={document.review_status} />
          <button className="text-action" type="button" onClick={() => onOpenDocument(document)}>{t("Open file")}</button>
        </article>)}</div> : <small>{t("No files available for this category.")}</small>}
      </section>)}
    </div>
  </details>;
}

function CarrierResponseCard({ offer, documents, onOpenDocument, onSelect, busy }: {
  offer: OfferRow;
  documents: CarrierDocument[];
  onOpenDocument: (document: CarrierDocument) => void;
  onSelect: (offer: OfferRow) => void;
  busy: boolean;
}) {
  const [documentsReviewed, setDocumentsReviewed] = useState(false);
  const carrierName = offer.carrier?.company_name ?? t("Carrier");
  const truckLabel = offer.truck?.label ?? t("Truck unavailable");
  const truckType = offer.truck?.vehicle_type ?? "";
  const price = offer.offered_price_mad;

  return <article className="functional-card carrier-response-card">
    <div className="functional-card-main">
      <strong>{carrierName}</strong>
      <span>{offer.shipment ? shipmentRouteLabel(offer.shipment) : t("Shipment unavailable")}</span>
      <small>{shipmentDetailsLabel(offer.shipment)} · {truckLabel} · {offer.shipment ? shipmentFrequencyLabel(offer.shipment.frequency, offer.shipment.frequency_days) : t("Schedule unavailable")}</small>
      {offer.return_from_booking_id && <StatusTag value="pending" label="Return trip" />}
      <StatusTag value="pending" label="Awaiting your choice" />
      <CarrierOfferDocumentsDisclosure carrierId={offer.carrier_id} carrierName={carrierName} truckId={offer.truck_id} truckLabel={truckLabel} truckType={truckType} documents={documents} onOpenDocument={onOpenDocument} />
      <label className="carrier-documents-confirmation">
        <input type="checkbox" checked={documentsReviewed} onChange={(event) => setDocumentsReviewed(event.target.checked)} />
        <span>{t("I have reviewed the carrier, driver and truck documents.")}</span>
      </label>
    </div>
    <div className="functional-card-price">
      <strong>{price.toLocaleString(currentLocale())} <small>MAD</small></strong>
      <small>{t("Price")}</small>
      <Button disabled={busy || !documentsReviewed} onClick={() => onSelect(offer)}>{t("Choose this carrier")}</Button>
    </div>
  </article>;
}

function CarrierAdminDocumentRows(props: { files: CarrierDocument[]; onOpenDocument: (document: CarrierDocument) => void; onReviewDocument: (document: CarrierDocument, status: "approved" | "rejected") => void; busy: boolean; reviewable?: boolean }) {
  return props.files.length ? <div className="carrier-doc-list">{props.files.map((document) => <div className="carrier-doc-row" key={document.id}>
    <span className="carrier-doc-review-copy">
      <strong>{t(carrierDocumentTypeLabel(document.document_type))}</strong>
      {document.document_detail && <small>{t(carrierDocumentDetailLabel(document.document_type, document.document_detail))}</small>}
      {document.truck_label && <small>{t("Truck concerned")}: {document.truck_label}</small>}
      {document.driver_name && <small>{t("Driver")}: {document.driver_name}</small>}
      {document.document_issued_at && <small>{t("Issued")}: {dateLabel(document.document_issued_at)}</small>}
      <StatusTag value={document.review_status} />
    </span>
    <button className="text-action" onClick={() => props.onOpenDocument(document)}>{t("Open file")}</button>
    {document.review_status === "pending" && props.reviewable !== false && <>
      <button className="text-action" disabled={props.busy} onClick={() => props.onReviewDocument(document, "approved")}>{t("Approve file")}</button>
      <button className="text-action text-action-danger" disabled={props.busy} onClick={() => props.onReviewDocument(document, "rejected")}>{t("Reject file")}</button>
    </>}
  </div>)}</div> : <small>{t("No documents submitted yet")}</small>;
}

function CarrierReviewList(props: { carriers: AdminProfile[]; trucks: TruckRow[]; documents: CarrierDocument[]; onReview: (carrier: AdminProfile, status: "approved" | "rejected" | "pending") => void; onOpenDocument: (document: CarrierDocument) => void; onReviewDocument: (document: CarrierDocument, status: "approved" | "rejected") => void; busy: boolean }) {
  return <div className="functional-list">{props.carriers.map((carrier) => {
    const files = props.documents.filter((document) => document.carrier_id === carrier.id);
    const carrierTrucks = props.trucks.filter((truck) => truck.carrier_id === carrier.id);
    const companyFiles = files.filter((document) => document.truck_id === null && document.document_type !== "driver_documents");
    const companyMissing = missingCompanyDocumentRequirements(companyFiles);
    const truckGroups = carrierTrucks.map((truck) => ({
      truck,
      files: files.filter((document) => document.truck_id === truck.id),
      missing: missingTruckDocumentRequirements(truck, files),
    }));
    const unlinkedDriverFiles = files.filter((document) => document.document_type === "driver_documents" && document.truck_id === null);
    return <article className="functional-card carrier-review-card" key={carrier.id}>
      <div className="functional-card-main">
        <strong>{carrier.company_name || t("Unnamed carrier")}</strong>
        <span>{carrier.full_name} · {carrier.phone || t("Phone not provided")}</span>
        <StatusTag value={carrier.verification_status} />
        <div className="carrier-admin-document-groups">
          <section className="carrier-admin-document-group carrier-admin-company-document-group">
            <div className="carrier-admin-document-heading">
              <span className="carrier-admin-document-icon"><Building2 size={16} /></span>
              <div><h4>{t("Company documents")}</h4><small>{t("For the carrier company account")}</small></div>
              <StatusTag value={companyMissing.length > 0 ? "pending" : "approved"} label={companyMissing.length > 0 ? "Company documents need attention" : "Approved"} />
            </div>
            <CarrierAdminDocumentRows files={companyFiles} onOpenDocument={props.onOpenDocument} onReviewDocument={props.onReviewDocument} busy={props.busy} />
            {companyMissing.length > 0 && <small className="carrier-review-rule">{t("Company dossier is missing or awaiting approval of {count} required files.", { count: companyMissing.length })}</small>}
          </section>
          {truckGroups.map(({ truck, files: truckFiles, missing }) => {
            const vehicleFiles = truckFiles.filter((document) => document.document_type !== "driver_documents");
            const driverFiles = truckFiles.filter((document) => document.document_type === "driver_documents");
            return <section className="carrier-admin-document-group carrier-admin-truck-document-group" key={truck.id}>
              <div className="carrier-admin-document-heading">
                <span className="carrier-admin-document-icon"><Truck size={16} /></span>
                <div><h4>{truck.label}</h4><small>{t(truck.vehicle_type)} · {truck.capacity_tonnes} {t("tonnes")} · {t(truck.home_city)}</small><small>{t("Assigned driver")}: {truck.driver_name || t("Name not provided")} · {truck.driver_phone || t("Phone not provided")}</small></div>
                <StatusTag value={missing.length > 0 ? "pending" : "approved"} label={missing.length > 0 ? "Truck documents pending" : "Approved"} />
              </div>
              <div className="carrier-admin-document-subgroups">
                <section><h5><Truck size={13} />{t("Truck documents")}</h5><CarrierAdminDocumentRows files={vehicleFiles} onOpenDocument={props.onOpenDocument} onReviewDocument={props.onReviewDocument} busy={props.busy} /></section>
                <section><h5><UserRound size={13} />{t("Driver documents")}</h5><CarrierAdminDocumentRows files={driverFiles} onOpenDocument={props.onOpenDocument} onReviewDocument={props.onReviewDocument} busy={props.busy} /></section>
              </div>
              {missing.length > 0 && <small className="carrier-review-rule">{t("{count} truck or driver files still need approval.", { count: missing.length })}</small>}
            </section>;
          })}
          {unlinkedDriverFiles.length > 0 && <section className="carrier-admin-document-group carrier-admin-unassigned-document-group"><div className="carrier-admin-document-heading"><span className="carrier-admin-document-icon"><UserRound size={16} /></span><div><h4>{t("Unassigned legacy driver files")}</h4><small>{t("These files are not linked to a truck.")}</small></div></div><CarrierAdminDocumentRows files={unlinkedDriverFiles} onOpenDocument={props.onOpenDocument} onReviewDocument={props.onReviewDocument} busy={props.busy} reviewable={false} /></section>}
        </div>
      </div>
      <div className="functional-actions">
        <Button disabled={props.busy || carrier.verification_status === "approved" || companyMissing.length > 0} title={carrier.verification_status === "approved" ? t("Carrier is already approved.") : companyMissing.length > 0 ? t("Company documents must be approved before adding trucks.") : undefined} onClick={() => props.onReview(carrier, "approved")}><BadgeCheck size={14} />{t(carrier.verification_status === "approved" ? "Carrier approved" : "Approve carrier")}</Button>
        {carrier.verification_status !== "approved" && companyMissing.length > 0 && <small className="carrier-review-rule">{t("Approval is blocked until all required company documents are uploaded and approved.")} ({companyMissing.length})</small>}
        <Button variant="secondary" disabled={props.busy || carrier.verification_status === "rejected"} onClick={() => props.onReview(carrier, "rejected")}>{t("Reject")}</Button>
      </div>
    </article>;
  })}</div>;
}
