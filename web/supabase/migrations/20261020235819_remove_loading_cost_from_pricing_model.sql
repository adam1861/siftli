create or replace function public.admin_update_pricing_parameters(p_parameters jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null
     or not exists (select 1 from public.profiles where id = auth.uid() and role = 'admin') then
    raise exception 'Not permitted';
  end if;
  update public.pricing_parameters set
    diesel_price_mad = (p_parameters ->> 'diesel_price_mad')::numeric,
    diesel_price_source = case
      when diesel_price_mad is distinct from (p_parameters ->> 'diesel_price_mad')::numeric then 'Manual admin entry'
      else diesel_price_source
    end,
    diesel_price_source_url = case
      when diesel_price_mad is distinct from (p_parameters ->> 'diesel_price_mad')::numeric then null
      else diesel_price_source_url
    end,
    diesel_price_data_as_of = case
      when diesel_price_mad is distinct from (p_parameters ->> 'diesel_price_mad')::numeric then null
      else diesel_price_data_as_of
    end,
    diesel_price_sync_status = case
      when diesel_price_mad is distinct from (p_parameters ->> 'diesel_price_mad')::numeric then 'manual'
      else diesel_price_sync_status
    end,
    flatbed_consumption_l_per_100km = (p_parameters ->> 'flatbed_consumption_l_per_100km')::numeric,
    curtainsider_consumption_l_per_100km = (p_parameters ->> 'curtainsider_consumption_l_per_100km')::numeric,
    box_truck_consumption_l_per_100km = (p_parameters ->> 'box_truck_consumption_l_per_100km')::numeric,
    refrigerated_consumption_l_per_100km = (p_parameters ->> 'refrigerated_consumption_l_per_100km')::numeric,
    driver_cost_per_hour_mad = (p_parameters ->> 'driver_cost_per_hour_mad')::numeric,
    vehicle_cost_per_km_mad = (p_parameters ->> 'vehicle_cost_per_km_mad')::numeric,
    toll_reserve_per_km_mad = (p_parameters ->> 'toll_reserve_per_km_mad')::numeric,
    carrier_margin_percent = (p_parameters ->> 'carrier_margin_percent')::numeric,
    platform_fee_percent = (p_parameters ->> 'platform_fee_percent')::numeric,
    road_distance_factor = (p_parameters ->> 'road_distance_factor')::numeric,
    average_speed_kmh = (p_parameters ->> 'average_speed_kmh')::numeric,
    updated_at = now(), updated_by = auth.uid()
  where id = 1;
end;
$$;

alter table public.pricing_parameters
  drop column if exists loading_cost_mad;
