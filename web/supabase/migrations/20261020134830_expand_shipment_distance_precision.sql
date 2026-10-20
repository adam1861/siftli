-- TomTom returns fractional route lengths (for example 89.3 km for
-- Casablanca–Rabat). Keep one decimal place instead of rejecting these
-- shipment inserts because distance_km was an integer.
alter table public.shipments
  alter column distance_km type numeric(7, 1)
  using round(distance_km::numeric, 1);
