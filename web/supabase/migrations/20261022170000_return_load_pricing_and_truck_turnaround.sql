begin;

-- Keep the operating cost used for the original quote. A return quote uses
-- those same costs, but deliberately does not add the carrier margin.
alter table public.shipments
  add column if not exists carrier_cost_mad integer
    check (carrier_cost_mad is null or carrier_cost_mad > 0);

comment on column public.shipments.carrier_cost_mad is
  'Operating-cost snapshot used for the fixed quote; return offers use this cost without carrier margin.';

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
  v_margin numeric;
  v_fee numeric;
  v_carrier_price integer;
  v_commission integer;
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

  select quote.total_amount_mad into v_toll
  from public.get_adm_toll_quote(new.origin, new.destination, v_toll_class, new.distance_km) as quote
  where quote.quote_status = 'priced'
  limit 1;
  v_toll := coalesce(v_toll, 0);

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
  v_cost := v_fuel + v_driver + v_vehicle + v_toll;
  v_margin := greatest(least(coalesce(v_pricing.carrier_margin_percent, 20), 89.99), 0) / 100;
  v_fee := greatest(coalesce(v_pricing.platform_fee_percent, 8), 0);
  v_carrier_price := (round((v_cost / (1 - v_margin)) / 50.0) * 50)::integer;
  v_commission := round(v_carrier_price * v_fee / 100.0)::integer;

  if v_carrier_price <= 0 or v_carrier_price + v_commission <= 0 then
    raise exception 'The calculated shipment price must be positive';
  end if;

  new.carrier_cost_mad := greatest(round(v_cost)::integer, 1);
  new.indicative_price_mad := v_carrier_price + v_commission;
  new.siftli_commission_included_in_price := true;
  new.siftli_commission_percent := v_fee;
  new.siftli_commission_mad := v_commission;
  return new;
end;
$$;

revoke all on function public.set_shipment_price_from_cost_model() from public, anon, authenticated;

drop trigger if exists shipments_set_fixed_price on public.shipments;
create trigger shipments_set_fixed_price
  before insert on public.shipments
  for each row execute function public.set_shipment_price_from_cost_model();

alter table public.carrier_offers
  add column if not exists return_from_booking_id uuid
    references public.bookings (id) on delete restrict,
  add column if not exists offered_commission_percent numeric(5, 2)
    check (offered_commission_percent is null or offered_commission_percent between 0 and 100),
  add column if not exists offered_commission_mad integer
    check (offered_commission_mad is null or offered_commission_mad >= 0);

comment on column public.carrier_offers.return_from_booking_id is
  'Previous booked trip that places this truck at the return request origin.';
comment on column public.carrier_offers.offered_commission_mad is
  'Commission snapshot for this offer; return-trip commission is recalculated on the no-margin carrier amount.';

create index if not exists carrier_offers_return_from_booking_idx
  on public.carrier_offers (return_from_booking_id)
  where return_from_booking_id is not null;

-- A five-hour handling and delay buffer follows every booked trip. Delivered
-- trips use the later of the estimate and recorded delivery time.
create or replace function public.get_truck_ids_available_at(
  p_pickup_date date,
  p_pickup_time time without time zone,
  p_estimated_duration_hours numeric
)
returns setof uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_request_start timestamp without time zone;
  v_request_end timestamp without time zone;
begin
  if p_pickup_date is null or p_pickup_time is null
    or p_estimated_duration_hours is null or p_estimated_duration_hours <= 0 then
    raise exception 'A valid shipment time and duration are required';
  end if;

  v_request_start := p_pickup_date + p_pickup_time;
  v_request_end := v_request_start
    + interval '1 hour' * p_estimated_duration_hours::double precision;

  return query
  select truck.id
  from public.trucks as truck
  where not exists (
    select 1
    from public.bookings as booking
    join public.shipments as booked_shipment on booked_shipment.id = booking.shipment_id
    where booking.truck_id = truck.id
      and booking.status in ('confirmed', 'in_transit', 'delivered')
      and booked_shipment.pickup_date + coalesce(booked_shipment.pickup_time, time '08:00') < v_request_end
      and v_request_start < greatest(
        booked_shipment.pickup_date + coalesce(booked_shipment.pickup_time, time '08:00')
          + interval '1 hour' * coalesce(booked_shipment.estimated_duration_hours, 1)::double precision,
        coalesce(booking.delivered_at at time zone 'Africa/Casablanca', '-infinity'::timestamp without time zone)
      ) + interval '5 hours'
  );
end;
$$;

revoke all on function public.get_truck_ids_available_at(date, time without time zone, numeric) from public;
grant execute on function public.get_truck_ids_available_at(date, time without time zone, numeric) to anon, authenticated;

drop function if exists public.carrier_respond_to_shipment(uuid, uuid, boolean);

create function public.carrier_respond_to_shipment(
  p_shipment_id uuid,
  p_truck_id uuid,
  p_accept boolean,
  p_return_from_booking_id uuid default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_shipment public.shipments%rowtype;
  v_truck public.trucks%rowtype;
  v_return_booking public.bookings%rowtype;
  v_return_shipment public.shipments%rowtype;
  v_offer_id uuid;
  v_offer_price integer;
  v_return_commission_percent numeric(5, 2);
  v_return_commission_mad integer;
  v_request_start timestamp without time zone;
  v_request_end timestamp without time zone;
  v_return_available_at timestamp without time zone;
begin
  if auth.uid() is null or p_shipment_id is null or p_truck_id is null or p_accept is null then
    raise exception 'Not permitted';
  end if;

  select * into v_shipment
  from public.shipments
  where id = p_shipment_id
  for update;
  if not found or v_shipment.status <> 'requested' then
    raise exception 'Shipment is no longer available';
  end if;
  if v_shipment.indicative_price_mad is null or v_shipment.indicative_price_mad <= 0 then
    raise exception 'Shipment has no valid calculated price';
  end if;
  if not exists (
    select 1 from public.profiles as carrier
    where carrier.id = auth.uid()
      and carrier.role = 'carrier'
      and carrier.verification_status = 'approved'
  ) then
    raise exception 'Carrier is no longer verified';
  end if;

  select * into v_truck
  from public.trucks
  where id = p_truck_id and carrier_id = auth.uid()
  for update;
  if not found then raise exception 'Truck does not belong to this carrier'; end if;
  if not v_truck.is_available
    or v_truck.available_from > v_shipment.pickup_date
    or v_truck.capacity_tonnes < v_shipment.weight_tonnes
    or (v_shipment.vehicle_type <> 'Any compatible truck' and v_truck.vehicle_type <> v_shipment.vehicle_type)
    or (cardinality(v_truck.destination_cities) > 0 and not exists (
      select 1 from unnest(v_truck.destination_cities) as destination(value)
      where lower(btrim(destination.value)) = lower(btrim(v_shipment.destination))
    ))
    or (cardinality(v_truck.cargo_types) > 0 and not exists (
      select 1 from unnest(v_truck.cargo_types) as cargo(value)
      where lower(btrim(cargo.value)) = lower(btrim(v_shipment.cargo_type))
        or lower(btrim(cargo.value)) = 'general cargo'
    )) then
    raise exception 'Truck is not compatible with this shipment';
  end if;
  if (v_shipment.target_carrier_id is not null and v_shipment.target_carrier_id <> auth.uid())
    or (v_shipment.target_truck_id is not null and v_shipment.target_truck_id <> p_truck_id) then
    raise exception 'Shipment is not available to this truck';
  end if;

  v_request_start := v_shipment.pickup_date + v_shipment.pickup_time;
  v_request_end := v_request_start
    + interval '1 hour' * coalesce(v_shipment.estimated_duration_hours, 1)::double precision;

  if p_return_from_booking_id is null then
    if lower(btrim(v_truck.home_city)) <> lower(btrim(v_shipment.origin)) then
      raise exception 'Truck is not at the shipment origin';
    end if;
    v_offer_price := v_shipment.indicative_price_mad;
  else
    select * into v_return_booking
    from public.bookings
    where id = p_return_from_booking_id
      and carrier_id = auth.uid()
      and truck_id = p_truck_id
      and status in ('confirmed', 'in_transit', 'delivered')
    for update;
    if not found then raise exception 'The earlier truck trip is no longer available'; end if;

    select * into v_return_shipment
    from public.shipments
    where id = v_return_booking.shipment_id;
    if not found
      or v_return_shipment.id = v_shipment.id
      or lower(btrim(v_return_shipment.destination)) <> lower(btrim(v_shipment.origin))
      or lower(btrim(v_return_shipment.origin)) <> lower(btrim(v_shipment.destination)) then
      raise exception 'This shipment is not the return route for the selected trip';
    end if;

    v_return_available_at := greatest(
      v_return_shipment.pickup_date + coalesce(v_return_shipment.pickup_time, time '08:00')
        + interval '1 hour' * coalesce(v_return_shipment.estimated_duration_hours, 1)::double precision,
      coalesce(v_return_booking.delivered_at at time zone 'Africa/Casablanca', '-infinity'::timestamp without time zone)
    ) + interval '5 hours';
    if v_request_start < v_return_available_at then
      raise exception 'The return pickup must be at least five hours after the earlier trip arrives';
    end if;
    if v_shipment.carrier_cost_mad is null or v_shipment.carrier_cost_mad <= 0 then
      raise exception 'This request has no saved cost estimate for a return price';
    end if;

    select platform_fee_percent into v_return_commission_percent
    from public.pricing_parameters
    where id = 1;
    v_return_commission_percent := greatest(coalesce(v_shipment.siftli_commission_percent, v_return_commission_percent, 8), 0);
    v_return_commission_mad := round(v_shipment.carrier_cost_mad * v_return_commission_percent / 100.0)::integer;
    v_offer_price := v_shipment.carrier_cost_mad + v_return_commission_mad;
  end if;

  if exists (
    select 1
    from public.bookings as booking
    join public.shipments as booked_shipment on booked_shipment.id = booking.shipment_id
    where booking.truck_id = p_truck_id
      and booking.status in ('confirmed', 'in_transit', 'delivered')
      and booked_shipment.pickup_date + coalesce(booked_shipment.pickup_time, time '08:00') < v_request_end
      and v_request_start < greatest(
        booked_shipment.pickup_date + coalesce(booked_shipment.pickup_time, time '08:00')
          + interval '1 hour' * coalesce(booked_shipment.estimated_duration_hours, 1)::double precision,
        coalesce(booking.delivered_at at time zone 'Africa/Casablanca', '-infinity'::timestamp without time zone)
      ) + interval '5 hours'
  ) then
    raise exception 'This truck is booked or in its five-hour turnaround period';
  end if;
  if exists (select 1 from public.bookings where shipment_id = p_shipment_id) then
    raise exception 'Shipment already has a booking';
  end if;
  if exists (
    select 1 from public.carrier_offers
    where shipment_id = p_shipment_id and carrier_id = auth.uid()
  ) then
    raise exception 'You have already responded to this shipment';
  end if;

  insert into public.carrier_offers (
    shipment_id, carrier_id, truck_id, offered_price_mad, note, status,
    return_from_booking_id, offered_commission_percent, offered_commission_mad
  ) values (
    p_shipment_id,
    auth.uid(),
    p_truck_id,
    v_offer_price,
    case when p_accept then '' else 'Carrier declined this calculated fixed-price request.' end,
    case when p_accept then 'pending' else 'declined' end,
    p_return_from_booking_id,
    case when p_return_from_booking_id is not null then v_return_commission_percent else null end,
    case when p_return_from_booking_id is not null then v_return_commission_mad else null end
  ) returning id into v_offer_id;

  insert into public.shipment_events (shipment_id, actor_id, event_type, details)
  values (
    v_shipment.id,
    auth.uid(),
    case when p_accept then 'carrier_acceptance_received' else 'offer_declined' end,
    case when p_accept and p_return_from_booking_id is not null
      then 'Carrier accepted the no-margin return-trip price. The shipper will review the documents and choose a carrier.'
      when p_accept
      then 'Carrier accepted the calculated fixed price. The shipper will review the documents and choose a carrier.'
      else 'Carrier declined the calculated fixed price.'
    end
  );

  return v_offer_id;
end;
$$;

revoke all on function public.carrier_respond_to_shipment(uuid, uuid, boolean, uuid) from public, anon;
grant execute on function public.carrier_respond_to_shipment(uuid, uuid, boolean, uuid) to authenticated;

create or replace function public.shipper_select_carrier_offer(
  p_offer_id uuid,
  p_documents_verified boolean
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_shipment public.shipments%rowtype;
  v_offer public.carrier_offers%rowtype;
  v_truck public.trucks%rowtype;
  v_return_booking public.bookings%rowtype;
  v_return_shipment public.shipments%rowtype;
  v_booking_id uuid;
  v_commission_percent numeric(5, 2);
  v_expected_return_commission integer;
  v_expected_return_total integer;
  v_request_start timestamp without time zone;
  v_request_end timestamp without time zone;
  v_return_available_at timestamp without time zone;
begin
  if auth.uid() is null or p_offer_id is null or p_documents_verified is distinct from true then
    raise exception 'Review and confirm the carrier, driver and truck documents before booking';
  end if;
  if not exists (
    select 1 from public.profiles as shipper
    where shipper.id = auth.uid() and shipper.role = 'shipper'
  ) then
    raise exception 'Only the shipper can choose a carrier';
  end if;

  select * into v_shipment
  from public.shipments
  where id = (select shipment_id from public.carrier_offers where id = p_offer_id)
  for update;
  if not found or v_shipment.shipper_id <> auth.uid() or v_shipment.status <> 'requested' then
    raise exception 'Shipment is no longer available to this shipper';
  end if;

  select * into v_offer
  from public.carrier_offers
  where id = p_offer_id
  for update;
  if not found or v_offer.shipment_id <> v_shipment.id or v_offer.status <> 'pending' then
    raise exception 'This carrier response is no longer available';
  end if;
  if v_offer.return_from_booking_id is null then
    if v_offer.offered_price_mad <> v_shipment.indicative_price_mad then
      raise exception 'The calculated price changed. Ask the carrier to review the updated request';
    end if;
  else
    if v_shipment.carrier_cost_mad is null or v_shipment.carrier_cost_mad <= 0 then
      raise exception 'This request no longer has a valid return-trip cost';
    end if;
    select * into v_return_booking
    from public.bookings
    where id = v_offer.return_from_booking_id
      and carrier_id = v_offer.carrier_id
      and truck_id = v_offer.truck_id
      and status in ('confirmed', 'in_transit', 'delivered')
    for update;
    if not found then raise exception 'The earlier truck trip is no longer available'; end if;
    select * into v_return_shipment from public.shipments where id = v_return_booking.shipment_id;
    if not found
      or v_return_shipment.id = v_shipment.id
      or lower(btrim(v_return_shipment.destination)) <> lower(btrim(v_shipment.origin))
      or lower(btrim(v_return_shipment.origin)) <> lower(btrim(v_shipment.destination)) then
      raise exception 'This shipment is no longer the return route for that truck';
    end if;
    v_request_start := v_shipment.pickup_date + v_shipment.pickup_time;
    v_return_available_at := greatest(
      v_return_shipment.pickup_date + coalesce(v_return_shipment.pickup_time, time '08:00')
        + interval '1 hour' * coalesce(v_return_shipment.estimated_duration_hours, 1)::double precision,
      coalesce(v_return_booking.delivered_at at time zone 'Africa/Casablanca', '-infinity'::timestamp without time zone)
    ) + interval '5 hours';
    if v_request_start < v_return_available_at then
      raise exception 'The return pickup must be at least five hours after the earlier trip arrives';
    end if;
    v_commission_percent := greatest(coalesce(v_shipment.siftli_commission_percent, v_offer.offered_commission_percent, 8), 0);
    v_expected_return_commission := round(v_shipment.carrier_cost_mad * v_commission_percent / 100.0)::integer;
    v_expected_return_total := v_shipment.carrier_cost_mad + v_expected_return_commission;
    if v_offer.offered_commission_percent is distinct from v_commission_percent
      or v_offer.offered_commission_mad is distinct from v_expected_return_commission
      or v_offer.offered_price_mad <> v_expected_return_total then
      raise exception 'The return price changed. Ask the carrier to review the updated request';
    end if;
  end if;
  if exists (select 1 from public.bookings where shipment_id = v_shipment.id) then
    raise exception 'Shipment already has a booking';
  end if;
  if not exists (
    select 1 from public.profiles as carrier
    where carrier.id = v_offer.carrier_id
      and carrier.role = 'carrier'
      and carrier.verification_status = 'approved'
  ) then
    raise exception 'Carrier is no longer verified';
  end if;

  select * into v_truck
  from public.trucks
  where id = v_offer.truck_id and carrier_id = v_offer.carrier_id
  for update;
  if not found then raise exception 'The selected truck is no longer available'; end if;
  if not v_truck.is_available
    or v_truck.available_from > v_shipment.pickup_date
    or v_truck.capacity_tonnes < v_shipment.weight_tonnes
    or (v_offer.return_from_booking_id is null and lower(btrim(v_truck.home_city)) <> lower(btrim(v_shipment.origin)))
    or (v_shipment.vehicle_type <> 'Any compatible truck' and v_truck.vehicle_type <> v_shipment.vehicle_type)
    or (cardinality(v_truck.destination_cities) > 0 and not exists (
      select 1 from unnest(v_truck.destination_cities) as destination(value)
      where lower(btrim(destination.value)) = lower(btrim(v_shipment.destination))
    ))
    or (cardinality(v_truck.cargo_types) > 0 and not exists (
      select 1 from unnest(v_truck.cargo_types) as cargo(value)
      where lower(btrim(cargo.value)) = lower(btrim(v_shipment.cargo_type))
        or lower(btrim(cargo.value)) = 'general cargo'
    )) then
    raise exception 'The selected truck is no longer compatible with this shipment';
  end if;

  v_request_start := v_shipment.pickup_date + v_shipment.pickup_time;
  v_request_end := v_request_start
    + interval '1 hour' * coalesce(v_shipment.estimated_duration_hours, 1)::double precision;
  if exists (
    select 1
    from public.bookings as booking
    join public.shipments as booked_shipment on booked_shipment.id = booking.shipment_id
    where booking.truck_id = v_offer.truck_id
      and booking.status in ('confirmed', 'in_transit', 'delivered')
      and booked_shipment.pickup_date + coalesce(booked_shipment.pickup_time, time '08:00') < v_request_end
      and v_request_start < greatest(
        booked_shipment.pickup_date + coalesce(booked_shipment.pickup_time, time '08:00')
          + interval '1 hour' * coalesce(booked_shipment.estimated_duration_hours, 1)::double precision,
        coalesce(booking.delivered_at at time zone 'Africa/Casablanca', '-infinity'::timestamp without time zone)
      ) + interval '5 hours'
  ) then
    raise exception 'The selected truck is booked or in its five-hour turnaround period';
  end if;

  select platform_fee_percent into v_commission_percent
  from public.pricing_parameters
  where id = 1;
  v_commission_percent := coalesce(v_commission_percent, 8);

  insert into public.bookings (
    shipment_id, offer_id, shipper_id, carrier_id, truck_id, accepted_price_mad,
    siftli_commission_percent, siftli_commission_mad, siftli_commission_status,
    cash_due_from_shipper, shipper_documents_verified_at, status
  ) values (
    v_shipment.id, v_offer.id, v_shipment.shipper_id, v_offer.carrier_id, v_offer.truck_id,
    v_offer.offered_price_mad,
    coalesce(v_offer.offered_commission_percent, v_commission_percent),
    coalesce(v_offer.offered_commission_mad, round(v_offer.offered_price_mad * v_commission_percent / 100.0)::integer),
    'due', true, now(), 'confirmed'
  ) returning id into v_booking_id;

  update public.carrier_offers
  set status = 'accepted', updated_at = now()
  where id = v_offer.id;
  update public.carrier_offers
  set status = 'declined',
      note = 'Another carrier was selected by the shipper.',
      updated_at = now()
  where shipment_id = v_shipment.id
    and id <> v_offer.id
    and status = 'pending';

  update public.shipments
  set status = 'accepted',
      selected_truck_id = v_offer.truck_id::text,
      selected_carrier_name = (select company_name from public.profiles where id = v_offer.carrier_id),
      selected_truck_label = v_truck.label,
      target_carrier_id = v_offer.carrier_id,
      target_truck_id = v_offer.truck_id,
      updated_at = now()
  where id = v_shipment.id;

  insert into public.shipment_events (shipment_id, booking_id, actor_id, event_type, details)
  values (
    v_shipment.id,
    v_booking_id,
    auth.uid(),
    'booking_confirmed',
    case when v_offer.return_from_booking_id is not null
      then 'Shipper chose this return-trip carrier after reviewing the company, driver and truck documents. The price covers operating costs and Siftli commission without a carrier margin.'
      else 'Shipper selected the carrier after reviewing and confirming the company, driver and truck documents. The booking is at the fixed calculated price; shipper pays the carrier in cash.'
    end
  );

  return v_booking_id;
end;
$$;

revoke all on function public.shipper_select_carrier_offer(uuid, boolean) from public, anon;
grant execute on function public.shipper_select_carrier_offer(uuid, boolean) to authenticated;

create or replace function public.derive_booking_commission_from_total()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_rate numeric(5, 2);
  v_carrier_net_mad integer;
  v_commission_included boolean;
  v_quoted_commission_percent numeric(5, 2);
  v_quoted_commission_mad integer;
  v_return_from_booking_id uuid;
  v_offer_commission_percent numeric(5, 2);
  v_offer_commission_mad integer;
begin
  if new.accepted_price_mad is null or new.accepted_price_mad <= 0 then
    raise exception 'Booking total must be positive';
  end if;

  select coalesce(shipment.siftli_commission_included_in_price, false),
         shipment.siftli_commission_percent,
         shipment.siftli_commission_mad
  into v_commission_included, v_quoted_commission_percent, v_quoted_commission_mad
  from public.shipments as shipment
  where shipment.id = new.shipment_id;
  if not found then raise exception 'Booking shipment was not found'; end if;

  select offer.return_from_booking_id, offer.offered_commission_percent, offer.offered_commission_mad
  into v_return_from_booking_id, v_offer_commission_percent, v_offer_commission_mad
  from public.carrier_offers as offer
  where offer.id = new.offer_id;
  if not found then raise exception 'Booking offer was not found'; end if;

  if v_return_from_booking_id is not null then
    if v_offer_commission_percent is null or v_offer_commission_mad is null then
      raise exception 'Return offer is missing its commission snapshot';
    end if;
    new.siftli_commission_percent := greatest(v_offer_commission_percent, 0);
    new.siftli_commission_mad := greatest(v_offer_commission_mad, 0);
    new.siftli_commission_included_in_total := true;
    return new;
  end if;

  v_rate := greatest(coalesce(v_quoted_commission_percent, new.siftli_commission_percent, 0), 0);
  new.siftli_commission_percent := v_rate;
  if v_rate = 0 then
    new.siftli_commission_mad := 0;
  elsif v_commission_included and v_quoted_commission_mad is not null then
    new.siftli_commission_mad := greatest(v_quoted_commission_mad, 0);
  elsif v_commission_included then
    v_carrier_net_mad := round(new.accepted_price_mad::numeric * 100 / (100 + v_rate))::integer;
    new.siftli_commission_mad := greatest(new.accepted_price_mad - v_carrier_net_mad, 0);
  else
    new.siftli_commission_mad := round(new.accepted_price_mad::numeric * v_rate / 100)::integer;
  end if;
  new.siftli_commission_included_in_total := v_commission_included;
  return new;
end;
$$;

revoke all on function public.derive_booking_commission_from_total() from public, anon, authenticated;

commit;
