begin;

alter table public.shipments
  add column if not exists price_breakdown jsonb
    check (price_breakdown is null or jsonb_typeof(price_breakdown) = 'object');

comment on column public.shipments.price_breakdown is
  'Component amounts saved when the fixed shipment price is calculated, so the carrier can review the exact quote.';

create or replace function public.set_shipment_price_from_cost_model()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pricing public.pricing_parameters%rowtype;
  v_vehicle_type text;
  v_consumption numeric;
  v_load_factor numeric;
  v_toll_class smallint := 3;
  v_toll numeric := 0;
  v_fuel numeric;
  v_driver numeric;
  v_vehicle numeric;
  v_cost numeric;
  v_cost_mad integer;
  v_margin numeric;
  v_fee numeric;
  v_carrier_price integer;
  v_commission integer;
  v_toll_known boolean := false;
  v_fuel_mad integer;
  v_driver_mad integer;
  v_vehicle_mad integer;
  v_toll_mad integer;
begin
  v_vehicle_type := new.vehicle_type;
  if new.distance_km is null or new.distance_km <= 0
    or new.estimated_duration_hours is null or new.estimated_duration_hours <= 0 then
    raise exception 'A route distance and duration are required to calculate the shipment price';
  end if;

  select * into v_pricing from public.pricing_parameters where id = 1;
  if new.target_truck_id is not null then
    select coalesce(truck.adm_class, 3), truck.vehicle_type
    into v_toll_class, v_vehicle_type
    from public.trucks as truck where truck.id = new.target_truck_id;
    v_toll_class := coalesce(v_toll_class, 3);
    v_vehicle_type := coalesce(v_vehicle_type, new.vehicle_type);
  end if;

  select quote.total_amount_mad, quote.quote_status = 'priced'
  into v_toll, v_toll_known
  from public.get_adm_toll_quote(new.origin, new.destination, v_toll_class, new.distance_km) as quote
  where quote.quote_status = 'priced'
  limit 1;
  v_toll := coalesce(v_toll, 0);
  v_toll_known := coalesce(v_toll_known, false);

  v_consumption := case v_vehicle_type
    when 'Refrigerated' then coalesce(v_pricing.refrigerated_consumption_l_per_100km, 34)
    when 'Curtainsider' then coalesce(v_pricing.curtainsider_consumption_l_per_100km, 31)
    when 'Box truck' then coalesce(v_pricing.box_truck_consumption_l_per_100km, 28)
    when 'Tanker truck' then coalesce(v_pricing.box_truck_consumption_l_per_100km, 28)
    else coalesce(v_pricing.flatbed_consumption_l_per_100km, 32)
  end;
  v_load_factor := 0.9 + least(new.weight_tonnes, 40) * 0.005;
  v_fuel := new.distance_km * (v_consumption * v_load_factor / 100)
    * coalesce(v_pricing.diesel_price_mad, 12);
  v_driver := (new.estimated_duration_hours + 2)
    * coalesce(v_pricing.driver_cost_per_hour_mad, 45);
  v_vehicle := new.distance_km * coalesce(v_pricing.vehicle_cost_per_km_mad, 3.5);

  v_fuel_mad := round(v_fuel)::integer;
  v_driver_mad := round(v_driver)::integer;
  v_vehicle_mad := round(v_vehicle)::integer;
  v_toll_mad := round(v_toll)::integer;
  v_cost := v_fuel + v_driver + v_vehicle + v_toll;
  v_cost_mad := greatest(round(v_cost)::integer, 1);
  v_margin := greatest(least(coalesce(v_pricing.carrier_margin_percent, 20), 89.99), 0) / 100;
  v_fee := greatest(coalesce(v_pricing.platform_fee_percent, 8), 0);
  v_carrier_price := (round((v_cost / (1 - v_margin)) / 50.0) * 50)::integer;
  v_commission := round(v_carrier_price * v_fee / 100.0)::integer;

  if v_carrier_price <= 0 or v_carrier_price + v_commission <= 0 then
    raise exception 'The calculated shipment price must be positive';
  end if;

  new.carrier_cost_mad := v_cost_mad;
  new.indicative_price_mad := v_carrier_price + v_commission;
  new.siftli_commission_included_in_price := true;
  new.siftli_commission_percent := v_fee;
  new.siftli_commission_mad := v_commission;
  new.price_breakdown := jsonb_build_object(
    'fuel_mad', v_fuel_mad,
    'driver_mad', v_driver_mad,
    'vehicle_mad', v_vehicle_mad,
    'toll_mad', v_toll_mad,
    'toll_known', v_toll_known,
    'rounding_adjustment_mad', v_cost_mad - (v_fuel_mad + v_driver_mad + v_vehicle_mad + v_toll_mad),
    'carrier_cost_mad', v_cost_mad,
    'carrier_price_mad', v_carrier_price,
    'carrier_profit_mad', v_carrier_price - v_cost_mad,
    'siftli_commission_percent', v_fee,
    'siftli_commission_mad', v_commission,
    'total_price_mad', v_carrier_price + v_commission,
    'is_return_trip', false
  );
  return new;
end;
$$;

revoke all on function public.set_shipment_price_from_cost_model() from public, anon, authenticated;

commit;
