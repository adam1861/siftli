import { demoToll } from "./demo-routes";
import type { AdmTollQuote } from "./pricing";

export async function fetchAdmTollQuote(origin: string, destination: string, vehicleClass: number | null, _routeDistanceKm?: number | null): Promise<AdmTollQuote> {
  void _routeDistanceKm;
  return demoToll(origin, destination, vehicleClass);
}
