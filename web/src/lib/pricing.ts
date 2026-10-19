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

export type AdmTollLeg = {
  entry_gate: string;
  exit_gate: string;
  amount_mad: number | null;
  source_url: string | null;
  source_checked_at: string | null;
  mapping_method?: "verified_city_route" | "estimated_gate_network";
};

export type AdmTollQuote = {
  quote_status: "priced" | "route_unmapped" | "class_required" | "tariff_unavailable";
  total_amount_mad: number | null;
  vehicle_class: number | null;
  legs: AdmTollLeg[] | null;
  source_url: string | null;
  source_checked_at: string | null;
};

export type PriceEstimate = {
  distanceKm: number;
  durationHours: number;
  fuelMad: number;
  driverMad: number;
  vehicleMad: number;
  tollMad: number;
  tollKnown: boolean;
  tollQuoteStatus: AdmTollQuote["quote_status"] | "not_loaded";
  tollLegs: AdmTollLeg[];
  tollSourceUrl: string | null;
  tollSourceCheckedAt: string | null;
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

export function sanitizePricingParameters(parameters?: Partial<PricingParameters> | null): PricingParameters {
  const input = parameters ?? {};
  const value = (key: keyof PricingParameters, fallback: number, minimum: number, maximum: number) => {
    const parsed = Number(input[key]);
    return Number.isFinite(parsed) && parsed >= minimum && parsed <= maximum ? parsed : fallback;
  };

  return {
    ...defaultPricingParameters,
    ...input,
    diesel_price_mad: value("diesel_price_mad", defaultPricingParameters.diesel_price_mad, 0.01, 1000),
    flatbed_consumption_l_per_100km: value("flatbed_consumption_l_per_100km", defaultPricingParameters.flatbed_consumption_l_per_100km, 0.01, 500),
    curtainsider_consumption_l_per_100km: value("curtainsider_consumption_l_per_100km", defaultPricingParameters.curtainsider_consumption_l_per_100km, 0.01, 500),
    box_truck_consumption_l_per_100km: value("box_truck_consumption_l_per_100km", defaultPricingParameters.box_truck_consumption_l_per_100km, 0.01, 500),
    refrigerated_consumption_l_per_100km: value("refrigerated_consumption_l_per_100km", defaultPricingParameters.refrigerated_consumption_l_per_100km, 0.01, 500),
    driver_cost_per_hour_mad: value("driver_cost_per_hour_mad", defaultPricingParameters.driver_cost_per_hour_mad, 0, 100_000),
    vehicle_cost_per_km_mad: value("vehicle_cost_per_km_mad", defaultPricingParameters.vehicle_cost_per_km_mad, 0, 100_000),
    toll_reserve_per_km_mad: value("toll_reserve_per_km_mad", defaultPricingParameters.toll_reserve_per_km_mad, 0, 100_000),
    loading_cost_mad: value("loading_cost_mad", defaultPricingParameters.loading_cost_mad, 0, 1_000_000),
    carrier_margin_percent: value("carrier_margin_percent", defaultPricingParameters.carrier_margin_percent, 0, 89.99),
    platform_fee_percent: value("platform_fee_percent", defaultPricingParameters.platform_fee_percent, 0, 100),
    road_distance_factor: value("road_distance_factor", defaultPricingParameters.road_distance_factor, 0.01, 20),
    average_speed_kmh: value("average_speed_kmh", defaultPricingParameters.average_speed_kmh, 1, 200),
  };
}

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
  const roadFactor = sanitizePricingParameters(parameters).road_distance_factor;
  return Math.max(1, Math.round(directDistance * roadFactor));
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
  admTollQuote: AdmTollQuote | null = null,
): PriceEstimate {
  const safeParameters = sanitizePricingParameters(parameters);
  const consumptionKey: Record<TruckType, keyof PricingParameters> = {
    Flatbed: "flatbed_consumption_l_per_100km",
    Curtainsider: "curtainsider_consumption_l_per_100km",
    "Box truck": "box_truck_consumption_l_per_100km",
    Refrigerated: "refrigerated_consumption_l_per_100km",
  };
  const selectedTruckType = truckType === "Any compatible truck" ? "Flatbed" : canonicalTruckType(truckType);
  const baseConsumption = Number(safeParameters[consumptionKey[selectedTruckType]]);
  const safeWeight = Number.isFinite(weightTonnes) ? Math.min(Math.max(weightTonnes, 0), 100) : 20;
  const safeDistance = Number.isFinite(distanceKm) ? Math.max(distanceKm, 0) : 0;
  const loadFactor = 0.9 + Math.min(safeWeight, 40) * 0.005;
  const consumption = baseConsumption * loadFactor;
  const durationHours = safeDistance / safeParameters.average_speed_kmh + 2;
  const fuelMad = safeDistance * (consumption / 100) * safeParameters.diesel_price_mad;
  const driverMad = durationHours * safeParameters.driver_cost_per_hour_mad;
  const vehicleMad = safeDistance * safeParameters.vehicle_cost_per_km_mad;
  const tollKnown = admTollQuote?.quote_status === "priced"
    && admTollQuote.total_amount_mad !== null
    && Number.isFinite(Number(admTollQuote.total_amount_mad))
    && Number(admTollQuote.total_amount_mad) >= 0;
  const tollMad = tollKnown ? Number(admTollQuote?.total_amount_mad) : 0;
  const loadingMad = safeParameters.loading_cost_mad;
  const carrierCostMad = fuelMad + driverMad + vehicleMad + tollMad + loadingMad;
  const margin = safeParameters.carrier_margin_percent / 100;
  const carrierPriceMad = carrierCostMad / (1 - margin);
  const platformFeeMad = carrierPriceMad * (safeParameters.platform_fee_percent / 100);
  const recommendedPriceMad = Math.round((carrierPriceMad + platformFeeMad) / 50) * 50;

  return {
    distanceKm: safeDistance,
    durationHours,
    fuelMad: Math.round(fuelMad),
    driverMad: Math.round(driverMad),
    vehicleMad: Math.round(vehicleMad),
    tollMad: Math.round(tollMad),
    tollKnown,
    tollQuoteStatus: admTollQuote?.quote_status ?? "not_loaded",
    tollLegs: admTollQuote?.legs ?? [],
    tollSourceUrl: admTollQuote?.source_url ?? null,
    tollSourceCheckedAt: admTollQuote?.source_checked_at ?? null,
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
