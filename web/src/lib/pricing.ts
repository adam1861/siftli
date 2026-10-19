export type TruckType = "Flatbed" | "Curtainsider" | "Box truck" | "Refrigerated";

export type PricingParameters = {
  id: number;
  diesel_price_mad: number;
  flatbed_consumption_l_per_100km: number;
  curtainsider_consumption_l_per_100km: number;
  box_truck_consumption_l_per_100km: number;
  refrigerated_consumption_l_per_100km: number;
  driver_cost_per_hour_mad: number;
  vehicle_cost_per_km_mad: number;
  toll_reserve_per_km_mad: number;
  loading_cost_mad: number;
  carrier_margin_percent: number;
  platform_fee_percent: number;
  road_distance_factor: number;
  average_speed_kmh: number;
  updated_at?: string;
  updated_by?: string | null;
  diesel_price_source?: string | null;
  diesel_price_source_url?: string | null;
  diesel_price_data_as_of?: string | null;
  diesel_price_last_checked_at?: string | null;
  diesel_price_sync_status?: "pending" | "fresh" | "error" | "manual";
};

export type PriceEstimate = {
  distanceKm: number;
  durationHours: number;
  fuelMad: number;
  driverMad: number;
  vehicleMad: number;
  tollMad: number;
  loadingMad: number;
  carrierCostMad: number;
  carrierPriceMad: number;
  platformFeeMad: number;
  recommendedPriceMad: number;
  lowPriceMad: number;
  highPriceMad: number;
};

export const moroccanCities = {
  Casablanca: { lat: 33.5731, lon: -7.5898 },
  Marrakech: { lat: 31.6295, lon: -7.9811 },
  Rabat: { lat: 34.0209, lon: -6.8416 },
  Tangier: { lat: 35.7595, lon: -5.834 },
  Fès: { lat: 34.0331, lon: -5.0003 },
  Agadir: { lat: 30.4278, lon: -9.5981 },
  Kenitra: { lat: 34.261, lon: -6.5802 },
  Oujda: { lat: 34.6814, lon: -1.9086 },
  Meknès: { lat: 33.895, lon: -5.5473 },
  Safi: { lat: 32.2994, lon: -9.2372 },
  ElJadida: { lat: 33.2316, lon: -8.5007 },
  Settat: { lat: 33.001, lon: -7.6166 },
  BeniMellal: { lat: 32.3373, lon: -6.3498 },
  Tétouan: { lat: 35.5889, lon: -5.3626 },
  Nador: { lat: 35.1681, lon: -2.9335 },
  Laayoune: { lat: 27.1536, lon: -13.2033 },
} as const;

export const cityNames = Object.keys(moroccanCities);

export function normalizePlace(value: string) {
  return value.trim().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[’']/g, "").toLowerCase();
}

export function canonicalCity(value: string) {
  const aliases: Record<string, string> = { fez: "Fès", eljadida: "ElJadida", "beni mellal": "BeniMellal", "el jadida": "ElJadida" };
  const normalized = normalizePlace(value);
  if (aliases[normalized]) return aliases[normalized];
  return cityNames.find((city) => normalizePlace(city) === normalized) ?? null;
}

export function routeDistanceKm(origin: string, destination: string, parameters: PricingParameters) {
  const originCity = canonicalCity(origin);
  const destinationCity = canonicalCity(destination);
  if (!originCity || !destinationCity || originCity === destinationCity) return null;
  const a = moroccanCities[originCity as keyof typeof moroccanCities];
  const b = moroccanCities[destinationCity as keyof typeof moroccanCities];
  const radians = (value: number) => (value * Math.PI) / 180;
  const latitudeDelta = radians(b.lat - a.lat);
  const longitudeDelta = radians(b.lon - a.lon);
  const haversine = Math.sin(latitudeDelta / 2) ** 2
    + Math.cos(radians(a.lat)) * Math.cos(radians(b.lat)) * Math.sin(longitudeDelta / 2) ** 2;
  const directDistance = 2 * 6371 * Math.asin(Math.sqrt(haversine));
  return Math.max(1, Math.round(directDistance * Number(parameters.road_distance_factor)));
}

function canonicalTruckType(value: string): TruckType {
  const normalized = normalizePlace(value);
  const aliases: Record<string, TruckType> = {
    flatbed: "Flatbed",
    plateau: "Flatbed",
    curtainsider: "Curtainsider",
    bache: "Curtainsider",
    "box truck": "Box truck",
    fourgon: "Box truck",
    refrigerated: "Refrigerated",
    frigorifique: "Refrigerated",
    "شاحنة مسطحة": "Flatbed",
    "شاحنة بستائر جانبية": "Curtainsider",
    "شاحنة مغلقة": "Box truck",
    "شاحنة مبردة": "Refrigerated",
  };
  return aliases[normalized] ?? "Flatbed";
}

export function calculateTransportPrice(
  distanceKm: number,
  truckType: TruckType | "Any compatible truck",
  parameters: PricingParameters,
  weightTonnes = 20,
): PriceEstimate {
  const consumptionKey: Record<TruckType, keyof PricingParameters> = {
    Flatbed: "flatbed_consumption_l_per_100km",
    Curtainsider: "curtainsider_consumption_l_per_100km",
    "Box truck": "box_truck_consumption_l_per_100km",
    Refrigerated: "refrigerated_consumption_l_per_100km",
  };
  const selectedTruckType = truckType === "Any compatible truck" ? "Flatbed" : canonicalTruckType(truckType);
  const baseConsumption = Number(parameters[consumptionKey[selectedTruckType]]);
  const loadFactor = 0.9 + Math.min(Math.max(weightTonnes, 0), 40) * 0.005;
  const consumption = baseConsumption * loadFactor;
  const durationHours = distanceKm / Number(parameters.average_speed_kmh) + 2;
  const fuelMad = distanceKm * (consumption / 100) * Number(parameters.diesel_price_mad);
  const driverMad = durationHours * Number(parameters.driver_cost_per_hour_mad);
  const vehicleMad = distanceKm * Number(parameters.vehicle_cost_per_km_mad);
  const tollMad = distanceKm * Number(parameters.toll_reserve_per_km_mad);
  const loadingMad = Number(parameters.loading_cost_mad);
  const carrierCostMad = fuelMad + driverMad + vehicleMad + tollMad + loadingMad;
  const margin = Number(parameters.carrier_margin_percent) / 100;
  const carrierPriceMad = carrierCostMad / (1 - margin);
  const platformFeeMad = carrierPriceMad * (Number(parameters.platform_fee_percent) / 100);
  const recommendedPriceMad = Math.round((carrierPriceMad + platformFeeMad) / 50) * 50;

  return {
    distanceKm,
    durationHours,
    fuelMad: Math.round(fuelMad),
    driverMad: Math.round(driverMad),
    vehicleMad: Math.round(vehicleMad),
    tollMad: Math.round(tollMad),
    loadingMad: Math.round(loadingMad),
    carrierCostMad: Math.round(carrierCostMad),
    carrierPriceMad: Math.round(carrierPriceMad),
    platformFeeMad: Math.round(platformFeeMad),
    recommendedPriceMad,
    lowPriceMad: Math.round((recommendedPriceMad * 0.94) / 50) * 50,
    highPriceMad: Math.round((recommendedPriceMad * 1.06) / 50) * 50,
  };
}

export const defaultPricingParameters: PricingParameters = {
  id: 1,
  diesel_price_mad: 12,
  flatbed_consumption_l_per_100km: 32,
  curtainsider_consumption_l_per_100km: 31,
  box_truck_consumption_l_per_100km: 28,
  refrigerated_consumption_l_per_100km: 34,
  driver_cost_per_hour_mad: 45,
  vehicle_cost_per_km_mad: 3.5,
  toll_reserve_per_km_mad: 1.3,
  loading_cost_mad: 250,
  carrier_margin_percent: 20,
  platform_fee_percent: 8,
  road_distance_factor: 1.28,
  average_speed_kmh: 55,
};
