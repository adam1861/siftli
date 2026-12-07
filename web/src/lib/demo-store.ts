import type { AccountRole } from "./account-roles";
import type { Profile, TruckRow, ShipmentRow, OfferRow, BookingRow, BookingReviewRow, CarrierDocument } from "./demo-types";
import { calculateTransportPrice, defaultPricingParameters, sanitizePricingParameters, type PricingParameters, type TruckType } from "./pricing";
import { carrierDocumentNeedsTruck, getCarrierDocumentDetails, carrierDocumentTypes, isTruckDocumentEligible, missingCompanyDocumentRequirements } from "./carrier-documents";
import { demoRoute, demoToll } from "./demo-routes";

export const DEMO_STORAGE_KEY = "siftli-demo-v1";
const CHANGE_EVENT = "siftli-demo-change";
export const demoProfileIds: Record<AccountRole, string> = { shipper: "demo-shipper", carrier: "demo-carrier", admin: "demo-admin" };
type Tables = {
  profiles: Profile[];
  trucks: TruckRow[];
  shipments: ShipmentRow[];
  carrier_offers: OfferRow[];
  bookings: BookingRow[];
  booking_reviews: BookingReviewRow[];
  carrier_documents: CarrierDocument[];
};
export type DemoState = Tables & { version: 1; pricing: PricingParameters };
let memory: DemoState | null = null;
let sessionOnly = false;
let temporaryFiles = false;
const memoryFiles = new Map<string, Blob>();
const now = () => new Date().toISOString();
const id = () => crypto.randomUUID();
const day = (offset: number) => {
  const date = new Date();
  date.setDate(date.getDate() + offset);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
};

function priceShipment(input: Partial<ShipmentRow>, pricing: PricingParameters, vehicleClass = 3): ShipmentRow {
  const route = demoRoute(input.origin ?? "Casablanca", input.destination ?? "Marrakech");
  const estimate = calculateTransportPrice(route.distanceKm, (input.vehicle_type ?? "Container truck") as TruckType,
    pricing, Number(input.weight_tonnes ?? 18), demoToll(route.origin, route.destination, vehicleClass), route.durationHours);
  return { shipper_id: demoProfileIds.shipper, cargo_type: "General cargo", pickup_date: day(1), pickup_time: "08:00",
    frequency: "once", frequency_days: [], weight_tonnes: 18, vehicle_type: "Container truck", selected_truck_id: null,
    selected_carrier_name: null, selected_truck_label: null, target_carrier_id: null, target_truck_id: null, status: "requested", created_at: now(),
    ...input, id: input.id ?? id(), origin: route.origin, destination: route.destination, distance_km: route.distanceKm, estimated_duration_hours: route.durationHours,
    indicative_price_mad: estimate.recommendedPriceMad, carrier_cost_mad: estimate.carrierCostMad,
    siftli_commission_included_in_price: true, siftli_commission_percent: pricing.platform_fee_percent, siftli_commission_mad: estimate.carrierCommissionMad,
    price_breakdown: { fuel_mad: estimate.fuelMad, driver_mad: estimate.driverMad, vehicle_mad: estimate.vehicleMad, toll_mad: estimate.tollMad,
      toll_known: estimate.tollKnown, carrier_cost_mad: estimate.carrierCostMad, carrier_price_mad: estimate.carrierPriceMad,
      carrier_profit_mad: estimate.carrierPriceMad - estimate.carrierCostMad, siftli_commission_percent: pricing.platform_fee_percent,
      siftli_commission_mad: estimate.carrierCommissionMad, total_price_mad: estimate.recommendedPriceMad, is_return_trip: false } };
}

export function createDemoState(): DemoState {
  const profiles: Profile[] = [
    { id: demoProfileIds.shipper, role: "shipper", full_name: "Demo Shipper", company_name: "Demo Shipper Company", phone: "", email: "shipper@example.com", verification_status: "approved" },
    { id: demoProfileIds.carrier, role: "carrier", full_name: "Demo Carrier", company_name: "Demo Carrier Company", phone: "", email: "carrier@example.com", verification_status: "approved" },
    { id: demoProfileIds.admin, role: "admin", full_name: "Demo Admin", company_name: "Demo Operations", phone: "", email: "admin@example.com", verification_status: "approved" },
    { id: "demo-pending-carrier", role: "carrier", full_name: "Demo Pending Carrier", company_name: "Demo Pending Carrier Company", phone: "", verification_status: "pending" },
  ];
  const trucks: TruckRow[] = ["Container truck", "Curtainsider", "Refrigerated", "Tanker truck"].map((vehicle_type, index) => ({
    id: `demo-truck-${index}`, carrier_id: demoProfileIds.carrier, label: `${vehicle_type} ${index + 1} · Demo`, vehicle_type,
    adm_class: 3, capacity_tonnes: index === 2 ? 22 : 30, home_city: "Casablanca", destination_cities: [], cargo_types: ["General cargo"],
    available_from: day(-30), is_available: true, driver_name: `Demo Driver ${index + 1}`, driver_phone: "DEMO", created_at: now(),
  }));
  const documents: CarrierDocument[] = [];
  for (const truck of [null, ...trucks]) {
    for (const type of carrierDocumentTypes) {
      for (const detail of getCarrierDocumentDetails(type.value, truck?.vehicle_type, truck ? "truck" : "company")) {
        if (carrierDocumentNeedsTruck(type.value, detail.value) !== Boolean(truck)) continue;
        documents.push({ id: `demo-doc-${documents.length}`, carrier_id: demoProfileIds.carrier, document_type: type.value,
          document_detail: detail.value, truck_id: truck?.id ?? null, driver_name: type.value === "driver_documents" ? truck!.driver_name : "",
          document_issued_at: day(-2), storage_path: `demo-seed/${type.value}.html`, review_status: "approved", review_notes: "Fictional sample", created_at: now() });
      }
    }
  }
  documents.push({ ...documents[0], id: "demo-pending-document", carrier_id: "demo-pending-carrier", review_status: "pending" });
  const pricing = { ...defaultPricingParameters, diesel_price_source: "Demo assumption", diesel_price_sync_status: "manual" as const };
  const shipments = [
    priceShipment({ id: "demo-outbound", origin: "Casablanca", destination: "Marrakech", pickup_date: day(1), vehicle_type: "Container truck", status: "accepted" }, pricing),
    priceShipment({ id: "demo-return", origin: "Marrakech", destination: "Casablanca", pickup_date: day(2), vehicle_type: "Container truck" }, pricing),
    priceShipment({ id: "demo-open", origin: "Casablanca", destination: "Tangier", pickup_date: day(3), vehicle_type: "Curtainsider" }, pricing),
    priceShipment({ id: "demo-response", origin: "Casablanca", destination: "Rabat", pickup_date: day(4), vehicle_type: "Refrigerated", weight_tonnes: 12, cargo_type: "Refrigerated goods" }, pricing),
    priceShipment({ id: "demo-completed", origin: "Casablanca", destination: "Agadir", pickup_date: day(-2), vehicle_type: "Container truck", status: "delivered" }, pricing),
  ];
  const offers: OfferRow[] = [0, 3, 4].map((index) => ({ id: `demo-offer-${index}`, shipment_id: shipments[index].id,
    carrier_id: demoProfileIds.carrier, truck_id: trucks[index === 3 ? 2 : 0].id, offered_price_mad: shipments[index].indicative_price_mad,
    offered_commission_percent: pricing.platform_fee_percent, offered_commission_mad: shipments[index].siftli_commission_mad,
    return_from_booking_id: null, status: index === 3 ? "pending" : "accepted", created_at: now() }));
  const bookings: BookingRow[] = [0, 4].map((index) => ({ id: `demo-booking-${index}`, shipment_id: shipments[index].id,
    offer_id: `demo-offer-${index}`, shipper_id: demoProfileIds.shipper, carrier_id: demoProfileIds.carrier, truck_id: trucks[0].id,
    accepted_price_mad: shipments[index].indicative_price_mad, siftli_commission_percent: pricing.platform_fee_percent,
    siftli_commission_mad: shipments[index].siftli_commission_mad!, siftli_commission_included_in_total: true,
    siftli_commission_status: "due", cash_due_from_shipper: index !== 4, status: index === 4 ? "delivered" : "confirmed",
    created_at: new Date(`${day(index === 4 ? -3 : 0)}T08:00:00`).toISOString(), delivered_at: index === 4 ? new Date(`${day(-2)}T17:00:00`).toISOString() : null }));
  return { version: 1, profiles, trucks, shipments, carrier_offers: offers, bookings, booking_reviews: [], carrier_documents: documents, pricing };
}

export function readDemo(): DemoState {
  if (typeof window === "undefined") return createDemoState();
  if (!sessionOnly) {
    try {
      const saved = window.localStorage.getItem(DEMO_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as DemoState;
        if (parsed.version === 1 && parsed.pricing && ["profiles", "trucks", "shipments", "carrier_offers", "bookings", "booking_reviews", "carrier_documents"]
          .every((key) => Array.isArray(parsed[key as keyof Tables])) && Object.values(demoProfileIds).every((profileId) => parsed.profiles.some((profile) => profile.id === profileId))) {
          memory = parsed;
          return structuredClone(parsed);
        }
      }
    } catch { /* Recover from unavailable storage or malformed saved JSON. */ }
  }
  if (!memory) {
    memory = createDemoState();
    persist(memory);
  }
  return structuredClone(memory);
}

function persist(state: DemoState) {
  memory = state;
  try {
    window.localStorage.setItem(DEMO_STORAGE_KEY, JSON.stringify(state));
    sessionOnly = false;
  } catch { sessionOnly = true; }
}

export function isDemoSessionOnly() { return sessionOnly || temporaryFiles; }

export function subscribeDemo(listener: () => void) {
  const storageListener = (event: StorageEvent) => { if (event.key === DEMO_STORAGE_KEY || event.key === null) { memory = null; listener(); } };
  window.addEventListener(CHANGE_EVENT, listener);
  window.addEventListener("storage", storageListener);
  return () => { window.removeEventListener(CHANGE_EVENT, listener); window.removeEventListener("storage", storageListener); };
}

function change<T>(update: (state: DemoState) => T): { data: T; error: null } | { data: null; error: Error } {
  try {
    const state = readDemo();
    const data = update(state);
    persist(state);
    window.dispatchEvent(new Event(CHANGE_EVENT));
    return { data, error: null };
  } catch (error) { return { data: null, error: error instanceof Error ? error : new Error("The demo action failed.") }; }
}

export function resetDemo() {
  memoryFiles.clear();
  temporaryFiles = false;
  return change((state) => { Object.assign(state, createDemoState()); void openFiles().then((db) => { const transaction = db.transaction("files", "readwrite"); transaction.objectStore("files").clear(); transaction.oncomplete = () => db.close(); }).catch(() => {}); });
}

export function demoWorkspace(role: AccountRole) {
  const state = readDemo();
  const profile = state.profiles.find((item) => item.id === demoProfileIds[role])!;
  const shipments = state.shipments.map((item) => ({ ...item, shipper: state.profiles.find((p) => p.id === item.shipper_id) }));
  const offers = state.carrier_offers.map((item) => ({ ...item, shipment: shipments.find((s) => s.id === item.shipment_id),
    truck: state.trucks.find((t) => t.id === item.truck_id), carrier: state.profiles.find((p) => p.id === item.carrier_id) }));
  const bookings = state.bookings.filter((item) => role === "admin" || (role === "shipper" ? item.shipper_id : item.carrier_id) === profile.id)
    .map((item) => ({ ...item, shipment: shipments.find((s) => s.id === item.shipment_id), truck: state.trucks.find((t) => t.id === item.truck_id),
      carrier: state.profiles.find((p) => p.id === item.carrier_id), shipper: state.profiles.find((p) => p.id === item.shipper_id) }));
  const ratingSummaries = Object.fromEntries(state.profiles.map((p) => {
    const reviews = state.booking_reviews.filter((r) => r.reviewee_id === p.id);
    return [p.id, { average: reviews.length ? reviews.reduce((sum, r) => sum + r.rating, 0) / reviews.length : 0, count: reviews.length }];
  }));
  return { profile, shipments, offers: role === "carrier" ? offers.filter((o) => o.carrier_id === profile.id) : offers,
    bookings, trucks: role === "carrier" ? state.trucks.filter((t) => t.carrier_id === profile.id) : state.trucks,
    documents: state.carrier_documents.filter((d) => role !== "carrier" || d.carrier_id === profile.id).map((d) => ({ ...d,
      truck_label: state.trucks.find((t) => t.id === d.truck_id)?.label, carrier: state.profiles.find((p) => p.id === d.carrier_id) })),
    pricing: state.pricing, carrierProfiles: state.profiles.filter((p) => p.role === "carrier"), shipperProfiles: state.profiles.filter((p) => p.role === "shipper"),
    bookingReviews: state.booking_reviews.filter((r) => r.reviewer_id === profile.id || r.reviewee_id === profile.id), ratingSummaries };
}

export function insertDemo<K extends keyof Tables>(table: K, values: Partial<Tables[K][number]> | Partial<Tables[K][number]>[]) {
  return change((state) => {
    const rows = (Array.isArray(values) ? values : [values]).map((value) => table === "shipments"
      ? priceShipment(value as Partial<ShipmentRow>, state.pricing, state.trucks.find((truck) => truck.id === (value as Partial<ShipmentRow>).target_truck_id)?.adm_class ?? 3)
      : { id: id(), created_at: now(), ...(table === "carrier_documents" ? { review_status: "pending", review_notes: "" } : {}), ...value });
    (state[table] as unknown[]).push(...rows);
    return rows[0] as Tables[K][number];
  });
}

export function updateDemo<K extends keyof Tables>(table: K, rowId: string, values: Partial<Tables[K][number]>) {
  return change((state) => {
    const row = state[table].find((item) => item.id === rowId);
    if (!row) throw new Error("This demo record no longer exists.");
    Object.assign(row, values);
  });
}

export function removeDemoTruck(truckId: string) {
  return change((state) => {
    if (state.bookings.some((b) => b.truck_id === truckId && b.status !== "delivered")) throw new Error("This truck has an active booking.");
    state.trucks = state.trucks.filter((t) => t.id !== truckId);
    state.carrier_documents = state.carrier_documents.filter((d) => d.truck_id !== truckId);
  });
}

export function availableDemoTrucks(pickupDate: string, pickupTime: string, duration: number) {
  const state = readDemo();
  const start = new Date(`${pickupDate}T${pickupTime}`).getTime();
  const end = start + duration * 3600000;
  return state.trucks.filter((truck) => truck.is_available && truck.available_from <= pickupDate
    && state.profiles.some((p) => p.id === truck.carrier_id && p.verification_status === "approved")
    && isTruckDocumentEligible(truck, state.carrier_documents.filter((d) => d.carrier_id === truck.carrier_id))
    && !state.bookings.some((booking) => {
      const shipment = state.shipments.find((s) => s.id === booking.shipment_id);
      if (!shipment || booking.truck_id !== truck.id) return false;
      const bookedStart = new Date(`${shipment.pickup_date}T${shipment.pickup_time ?? "08:00"}`).getTime();
      const bookedEnd = Math.max(bookedStart + Number(shipment.estimated_duration_hours ?? 1) * 3600000,
        booking.delivered_at ? new Date(booking.delivered_at).getTime() : 0) + 5 * 3600000;
      return bookedStart < end && start < bookedEnd;
    })).map((truck) => ({ ...truck, profiles: state.profiles.find((p) => p.id === truck.carrier_id) }));
}

// Commands keep each multi-record workflow in a single browser-storage write.
export function demoAction(command: string, args: Record<string, unknown>, role: AccountRole) {
  return change((state) => {
    const requireRow = <T,>(row: T | undefined): T => { if (!row) throw new Error("This demo record no longer exists."); return row; };
    const shipment = () => requireRow(state.shipments.find((s) => s.id === args.p_shipment_id));
    const booking = () => requireRow(state.bookings.find((b) => b.id === args.p_booking_id));
    switch (command) {
      case "remove_unbooked_shipment": {
        const s = shipment();
        if (s.status !== "requested" || state.bookings.some((b) => b.shipment_id === s.id)) throw new Error("Only an unbooked request can be removed.");
        state.shipments = state.shipments.filter((item) => item.id !== s.id);
        state.carrier_offers = state.carrier_offers.filter((o) => o.shipment_id !== s.id);
        break;
      }
      case "carrier_respond_to_shipment": {
        const s = shipment();
        const truck = requireRow(state.trucks.find((t) => t.id === args.p_truck_id));
        if (s.status !== "requested") throw new Error("This shipment is already booked.");
        if (truck.capacity_tonnes < s.weight_tonnes || !truck.is_available) throw new Error("This truck is unavailable or too small.");
        const returnId = args.p_return_from_booking_id as string | null;
        if (returnId) {
          const previous = requireRow(state.bookings.find((b) => b.id === returnId && b.truck_id === truck.id));
          const outbound = requireRow(state.shipments.find((item) => item.id === previous.shipment_id));
          if (outbound.origin !== s.destination || outbound.destination !== s.origin) throw new Error("The return route must reverse the outbound route.");
          const arrival = Math.max(new Date(`${outbound.pickup_date}T${outbound.pickup_time ?? "08:00"}`).getTime() + Number(outbound.estimated_duration_hours) * 3600000,
            previous.delivered_at ? new Date(previous.delivered_at).getTime() : 0);
          if (new Date(`${s.pickup_date}T${s.pickup_time ?? "08:00"}`).getTime() < arrival + 5 * 3600000) throw new Error("Allow five hours after the outbound arrival.");
        }
        const existing = state.carrier_offers.find((o) => o.shipment_id === s.id && o.carrier_id === truck.carrier_id);
        const rate = s.siftli_commission_percent ?? state.pricing.platform_fee_percent;
        const cost = Number(s.carrier_cost_mad);
        const commission = returnId ? Math.round(cost * rate / 100) : s.siftli_commission_mad!;
        const offer: OfferRow = { id: existing?.id ?? id(), shipment_id: s.id, carrier_id: truck.carrier_id, truck_id: truck.id,
          offered_price_mad: returnId ? cost + commission : s.indicative_price_mad, offered_commission_percent: rate,
          offered_commission_mad: commission, return_from_booking_id: returnId, status: args.p_accept ? "pending" : "declined", created_at: now() };
        if (existing) Object.assign(existing, offer); else state.carrier_offers.push(offer);
        return offer.id;
      }
      case "shipper_select_carrier_offer": {
        const offer = requireRow(state.carrier_offers.find((o) => o.id === args.p_offer_id));
        const s = requireRow(state.shipments.find((item) => item.id === offer.shipment_id));
        if (s.status !== "requested" || offer.status !== "pending" || state.bookings.some((b) => b.shipment_id === s.id)) throw new Error("This request is already booked or the response is closed.");
        const truck = requireRow(state.trucks.find((t) => t.id === offer.truck_id));
        const available = availableDemoTrucks(s.pickup_date, s.pickup_time ?? "08:00", Number(s.estimated_duration_hours));
        if (!available.some((t) => t.id === truck.id)) throw new Error("This truck is no longer available. Review its availability and documents.");
        const b: BookingRow = { id: id(), shipment_id: s.id, offer_id: offer.id, shipper_id: s.shipper_id, carrier_id: offer.carrier_id,
          truck_id: offer.truck_id, accepted_price_mad: offer.offered_price_mad, siftli_commission_percent: offer.offered_commission_percent ?? 0,
          siftli_commission_mad: offer.offered_commission_mad ?? 0, siftli_commission_included_in_total: true, siftli_commission_status: "due",
          cash_due_from_shipper: true, status: "confirmed", created_at: now() };
        state.bookings.push(b);
        s.status = "accepted";
        s.selected_truck_id = truck.id;
        s.selected_truck_label = truck.label;
        s.selected_carrier_name = state.profiles.find((p) => p.id === offer.carrier_id)?.company_name ?? "Demo Carrier";
        state.carrier_offers.filter((o) => o.shipment_id === s.id).forEach((o) => { o.status = o.id === offer.id ? "accepted" : "declined"; });
        return b.id;
      }
      case "update_booking_status": {
        const b = booking();
        if (!((b.status === "confirmed" && args.p_status === "in_transit") || (b.status === "in_transit" && args.p_status === "delivered"))) throw new Error("Follow the booking steps: confirmed, in transit, then delivered.");
        b.status = args.p_status as BookingRow["status"];
        b.updated_at = now();
        if (b.status === "delivered") { b.delivered_at = now(); b.cash_due_from_shipper = false; }
        requireRow(state.shipments.find((s) => s.id === b.shipment_id)).status = b.status === "delivered" ? "delivered" : "in_transit";
        break;
      }
      case "admin_update_carrier_commission": {
        const b = booking(); b.siftli_commission_status = args.p_received ? "received" : "due"; b.siftli_commission_received_at = args.p_received ? now() : null; break;
      }
      case "submit_booking_review": {
        const b = booking();
        if (b.status !== "delivered") throw new Error("Reviews are available after delivery.");
        const reviewer = demoProfileIds[role];
        if (state.booking_reviews.some((r) => r.booking_id === b.id && r.reviewer_id === reviewer)) throw new Error("You already reviewed this trip.");
        state.booking_reviews.push({ id: id(), booking_id: b.id, reviewer_id: reviewer, reviewee_id: role === "carrier" ? b.shipper_id : b.carrier_id,
          rating: Number(args.p_rating), comment: String(args.p_comment), is_demo: true, created_at: now() }); break;
      }
      case "admin_review_carrier": {
        const p = requireRow(state.profiles.find((p) => p.id === args.p_carrier_id));
        if (args.p_status === "approved" && missingCompanyDocumentRequirements(state.carrier_documents.filter((d) => d.carrier_id === p.id)).length) throw new Error("Carrier documents are incomplete");
        p.verification_status = String(args.p_status); break;
      }
      case "admin_review_carrier_document": {
        const d = requireRow(state.carrier_documents.find((d) => d.id === args.p_document_id));
        d.review_status = String(args.p_status); d.review_notes = String(args.p_notes ?? ""); break;
      }
      case "admin_update_shipment_status": {
        const s = shipment();
        const b = state.bookings.find((b) => b.shipment_id === s.id);
        if (args.p_status !== "requested" && !b) throw new Error("Choose a carrier before advancing this shipment.");
        s.status = args.p_status as ShipmentRow["status"];
        if (b) { b.status = s.status === "accepted" || s.status === "requested" ? "confirmed" : s.status; if (b.status === "delivered") { b.delivered_at = now(); b.cash_due_from_shipper = false; } }
        break;
      }
      case "admin_update_pricing_parameters": {
        const parameters = args.p_parameters as Partial<PricingParameters>;
        state.pricing = sanitizePricingParameters({ ...state.pricing, ...parameters, updated_at: now(), diesel_price_source: "Demo assumption", diesel_price_sync_status: "manual" }); break;
      }
      default: throw new Error("Unknown demo action.");
    }
    return null;
  });
}

function openFiles(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("siftli-demo-files", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("files");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function saveDemoFile(path: string, file: Blob) {
  try {
    const db = await openFiles();
    await new Promise<void>((resolve, reject) => {
      const transaction = db.transaction("files", "readwrite");
      transaction.objectStore("files").put(file, path);
      transaction.oncomplete = () => { db.close(); resolve(); };
      transaction.onerror = () => { db.close(); reject(transaction.error); };
      transaction.onabort = () => { db.close(); reject(transaction.error); };
    });
  } catch { memoryFiles.set(path, file); temporaryFiles = true; window.dispatchEvent(new Event(CHANGE_EVENT)); }
}

export async function readDemoFile(path: string): Promise<Blob | null> {
  if (memoryFiles.has(path)) return memoryFiles.get(path)!;
  try {
    const db = await openFiles();
    return await new Promise((resolve, reject) => {
      const request = db.transaction("files").objectStore("files").get(path);
      request.onsuccess = () => { db.close(); resolve(request.result ?? null); };
      request.onerror = () => { db.close(); reject(request.error); };
    });
  } catch { return null; }
}
