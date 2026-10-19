-- Keep a daily checked, attributed national diesel reference in the existing
-- public pricing row. The upstream OpenVan dataset is refreshed less often.
create extension if not exists http with schema extensions;
create extension if not exists pg_cron;

alter table public.pricing_parameters
  add column if not exists diesel_price_source text,
  add column if not exists diesel_price_source_url text,
  add column if not exists diesel_price_data_as_of timestamptz,
  add column if not exists diesel_price_last_checked_at timestamptz,
  add column if not exists diesel_price_sync_status text not null default 'pending';

alter table public.pricing_parameters
  add constraint pricing_parameters_diesel_sync_status_check
  check (diesel_price_sync_status in ('pending', 'fresh', 'error', 'manual'));

comment on column public.pricing_parameters.diesel_price_data_as_of is
  'Timestamp reported by the upstream Moroccan national reference dataset; this is not a per-station price timestamp.';
comment on column public.pricing_parameters.diesel_price_last_checked_at is
  'Timestamp of Siftli''s daily check of the upstream fuel reference.';

create or replace function private.refresh_diesel_price_reference()
returns void
language plpgsql
security definer
set search_path = ''
set statement_timeout = '20s'
as $$
declare
  v_status integer;
  v_body jsonb;
  v_morocco jsonb;
  v_price numeric(8, 2);
  v_data_as_of timestamptz;
  v_checked_at timestamptz := now();
begin
  select response.status, response.content::jsonb
    into v_status, v_body
  from extensions.http_get('https://openvan.camp/api/fuel/prices?source=siftli-xi.vercel.app') as response;

  if v_status <> 200 then
    raise exception 'Fuel source returned HTTP %', v_status;
  end if;
  if coalesce((v_body ->> 'success')::boolean, false) is not true then
    raise exception 'Fuel source response was not successful';
  end if;

  v_morocco := v_body #> '{data,MA}';
  if v_morocco is null
     or v_morocco ->> 'currency' <> 'MAD'
     or v_morocco ->> 'unit' <> 'liter' then
    raise exception 'Fuel source did not return a Moroccan price in MAD per liter';
  end if;

  v_price := (v_morocco #>> '{prices,diesel}')::numeric;
  v_data_as_of := nullif(v_morocco ->> 'fetched_at', '')::timestamptz;
  if v_price is null or v_price not between 1 and 100 then
    raise exception 'Fuel source returned an invalid diesel price';
  end if;
  if v_data_as_of is null or v_data_as_of < v_checked_at - interval '10 days'
     or v_data_as_of > v_checked_at + interval '1 day' then
    raise exception 'Fuel source data is missing or older than 10 days';
  end if;

  update public.pricing_parameters
  set diesel_price_mad = v_price,
      diesel_price_source = 'OpenVan.camp',
      diesel_price_source_url = 'https://openvan.camp/',
      diesel_price_data_as_of = v_data_as_of,
      diesel_price_last_checked_at = v_checked_at,
      diesel_price_sync_status = 'fresh',
      updated_at = v_checked_at,
      updated_by = null
  where id = 1;
exception when others then
  update public.pricing_parameters
  set diesel_price_last_checked_at = v_checked_at,
      diesel_price_sync_status = 'error'
  where id = 1;
  raise warning 'Siftli diesel price refresh failed: %', sqlerrm;
end;
$$;

revoke all on function private.refresh_diesel_price_reference() from public, anon, authenticated;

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
    diesel_price_source = 'Manual admin entry',
    diesel_price_source_url = null,
    diesel_price_data_as_of = null,
    diesel_price_sync_status = 'manual',
    flatbed_consumption_l_per_100km = (p_parameters ->> 'flatbed_consumption_l_per_100km')::numeric,
    curtainsider_consumption_l_per_100km = (p_parameters ->> 'curtainsider_consumption_l_per_100km')::numeric,
    box_truck_consumption_l_per_100km = (p_parameters ->> 'box_truck_consumption_l_per_100km')::numeric,
    refrigerated_consumption_l_per_100km = (p_parameters ->> 'refrigerated_consumption_l_per_100km')::numeric,
    driver_cost_per_hour_mad = (p_parameters ->> 'driver_cost_per_hour_mad')::numeric,
    vehicle_cost_per_km_mad = (p_parameters ->> 'vehicle_cost_per_km_mad')::numeric,
    toll_reserve_per_km_mad = (p_parameters ->> 'toll_reserve_per_km_mad')::numeric,
    loading_cost_mad = (p_parameters ->> 'loading_cost_mad')::numeric,
    carrier_margin_percent = (p_parameters ->> 'carrier_margin_percent')::numeric,
    platform_fee_percent = (p_parameters ->> 'platform_fee_percent')::numeric,
    road_distance_factor = (p_parameters ->> 'road_distance_factor')::numeric,
    average_speed_kmh = (p_parameters ->> 'average_speed_kmh')::numeric,
    updated_at = now(), updated_by = auth.uid()
  where id = 1;
end;
$$;

do $$
begin
  if exists (select 1 from cron.job where jobname = 'siftli-diesel-price-daily') then
    perform cron.unschedule('siftli-diesel-price-daily');
  end if;
  perform cron.schedule(
    'siftli-diesel-price-daily',
    '0 5 * * *',
    'select private.refresh_diesel_price_reference();'
  );
end;
$$;
