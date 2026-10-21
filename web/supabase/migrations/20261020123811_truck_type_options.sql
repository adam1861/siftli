-- Keep the historical values available for existing rows while allowing the
-- four canonical vehicle types used by new fleet and shipment records.
alter table public.trucks
  drop constraint if exists trucks_vehicle_type_check;

alter table public.trucks
  add constraint trucks_vehicle_type_check
  check (vehicle_type in (
    'Flatbed',
    'Curtainsider',
    'Box truck',
    'Refrigerated',
    'Container truck',
    'Tanker truck'
  ));
