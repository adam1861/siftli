import { createClient, isSupabaseConfigured } from "@/lib/supabase/client";
import { canonicalCity, type AdmTollQuote } from "@/lib/pricing";

export async function fetchAdmTollQuote(
  origin: string,
  destination: string,
  vehicleClass: number | null,
  routeDistanceKm?: number | null,
): Promise<AdmTollQuote | null> {
  if (!isSupabaseConfigured()) return null;
  const { data, error } = await createClient().rpc("get_adm_toll_quote", {
    p_origin_city: canonicalCity(origin) ?? origin,
    p_destination_city: canonicalCity(destination) ?? destination,
    p_vehicle_class: vehicleClass,
    p_route_distance_km: routeDistanceKm ?? null,
  });
  if (error || !data) return null;
  const row = Array.isArray(data) ? data[0] : data;
  if (!row) return null;
  return {
    ...row,
    legs: Array.isArray(row.legs) ? row.legs : null,
  } as AdmTollQuote;
}
