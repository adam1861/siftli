import type { AccountRole } from "./account-roles";

export type Profile = { id: string; role: AccountRole; full_name: string; company_name: string; phone: string; verification_status: string; email?: string };
export type TruckRow = { id: string; carrier_id: string; label: string; vehicle_type: string; adm_class: number | null; capacity_tonnes: number; home_city: string; destination_cities: string[]; cargo_types: string[]; available_from: string; is_available: boolean; driver_name: string; driver_phone: string; created_at?: string };
export type ShipmentFrequency = "once" | "daily" | "weekly" | "custom";
export type ShipmentStatus = "requested" | "accepted" | "in_transit" | "delivered";
export type BookingStatus = "confirmed" | "in_transit" | "delivered";
export type PriceBreakdownSnapshot = {
  fuel_mad?: number | null; driver_mad?: number | null; vehicle_mad?: number | null; toll_mad?: number | null;
  toll_known?: boolean; rounding_adjustment_mad?: number | null; carrier_cost_mad?: number | null;
  carrier_price_mad?: number | null; carrier_profit_mad?: number | null; siftli_commission_percent?: number | null;
  siftli_commission_mad?: number | null; total_price_mad?: number | null; is_return_trip?: boolean;
};
export type CarrierPriceBreakdown = {
  fuelMad: number; driverMad: number; vehicleMad: number; tollMad: number; tollKnown: boolean;
  roundingAdjustmentMad: number; operatingCostMad: number; carrierPriceMad: number; carrierProfitMad: number;
  commissionPercent: number; commissionMad: number; totalPriceMad: number; isReturnTrip: boolean; isExact: boolean;
};
export type ShipmentRow = { id: string; shipper_id: string; origin: string; destination: string; cargo_type: string; pickup_date: string; pickup_time?: string | null; estimated_duration_hours?: number | null; frequency: ShipmentFrequency; frequency_days: number[]; weight_tonnes: number; vehicle_type: string; indicative_price_mad: number; carrier_cost_mad?: number | null; price_breakdown?: PriceBreakdownSnapshot | null; siftli_commission_included_in_price?: boolean; siftli_commission_percent?: number | null; siftli_commission_mad?: number | null; selected_truck_id: string | null; selected_carrier_name: string | null; selected_truck_label: string | null; target_carrier_id: string | null; target_truck_id: string | null; distance_km: number | null; status: ShipmentStatus; created_at: string; shipper?: { company_name?: string } | null; match_return_from_booking_id?: string | null };
export type OfferRow = { id: string; shipment_id: string; carrier_id: string; truck_id: string; offered_price_mad: number; offered_commission_percent?: number | null; offered_commission_mad?: number | null; return_from_booking_id?: string | null; note?: string | null; status: "pending" | "accepted" | "declined" | string; created_at: string; shipment?: Pick<ShipmentRow, "origin" | "destination" | "cargo_type" | "pickup_date" | "pickup_time" | "estimated_duration_hours" | "frequency" | "frequency_days" | "weight_tonnes" | "indicative_price_mad"> | null; truck?: Pick<TruckRow, "label" | "vehicle_type"> | null; carrier?: { company_name?: string; verification_status?: string } | null };
export type BookingContact = { full_name?: string; company_name?: string; phone?: string };
export type BookingRow = { id: string; shipment_id: string; offer_id: string; shipper_id: string; carrier_id: string; truck_id: string; accepted_price_mad: number; siftli_commission_percent: number; siftli_commission_mad: number; siftli_commission_included_in_total?: boolean; siftli_commission_status: "legacy" | "due" | "received"; siftli_commission_received_at?: string | null; cash_due_from_shipper: boolean; status: BookingStatus; created_at: string; updated_at?: string; delivered_at?: string | null; shipment?: Pick<ShipmentRow, "origin" | "destination" | "cargo_type" | "pickup_date" | "pickup_time" | "estimated_duration_hours" | "frequency" | "frequency_days" | "weight_tonnes"> | null; truck?: Pick<TruckRow, "label" | "vehicle_type"> | null; carrier?: BookingContact | null; shipper?: BookingContact | null };
export type BookingReviewRow = { id: string; booking_id: string; reviewer_id: string; reviewee_id: string; rating: number; comment: string; is_demo: boolean; created_at: string };
export type RatingSummary = { average: number; count: number };
export type CarrierDocument = {
  id: string; carrier_id: string; document_type: string; document_detail: string; truck_id: string | null;
  truck_label?: string; driver_name: string; document_issued_at: string | null; storage_path: string;
  review_status: string; review_notes: string; created_at: string;
  carrier?: { company_name?: string; full_name?: string } | null;
};
export type AdminProfile = Pick<Profile, "id" | "role" | "full_name" | "company_name" | "phone" | "verification_status"> & { created_at?: string };
