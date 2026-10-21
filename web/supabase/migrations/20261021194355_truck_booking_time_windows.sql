begin;

alter table public.shipments
  add column pickup_time time without time zone not null default time '08:00',
  add column estimated_duration_hours numeric(6, 2) not null default 1;

update public.shipments
set estimated_duration_hours = greatest(1, round(coalesce(distance_km, 60) / 60.0, 2));

alter table public.shipments
  add constraint shipments_estimated_duration_positive
  check (estimated_duration_hours > 0);

comment on column public.shipments.pickup_time is
  'Local time in Morocco when loading starts.';
comment on column public.shipments.estimated_duration_hours is
  'Estimated truck reservation duration, in hours, from loading start.';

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
begin
  if p_pickup_date is null or p_pickup_time is null
    or p_estimated_duration_hours is null or p_estimated_duration_hours <= 0 then
    raise exception 'A valid shipment time and duration are required';
  end if;

  return query
  select truck.id
  from public.trucks as truck
  where not exists (
    select 1
    from public.bookings as booking
    join public.shipments as booked_shipment on booked_shipment.id = booking.shipment_id
    where booking.truck_id = truck.id
      and booking.status in ('confirmed', 'in_transit')
      and (booked_shipment.pickup_date + booked_shipment.pickup_time)
        < (p_pickup_date + p_pickup_time
           + interval '1 hour' * p_estimated_duration_hours::double precision)
      and (p_pickup_date + p_pickup_time)
        < (booked_shipment.pickup_date + booked_shipment.pickup_time
           + interval '1 hour' * booked_shipment.estimated_duration_hours::double precision)
  );
end;
$$;

revoke all on function public.get_truck_ids_available_at(date, time without time zone, numeric) from public;
grant execute on function public.get_truck_ids_available_at(date, time without time zone, numeric) to anon, authenticated;

create or replace function public.carrier_respond_to_shipment(
  p_shipment_id uuid,
  p_truck_id uuid,
  p_accept boolean
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_shipment public.shipments%rowtype;
  v_truck public.trucks%rowtype;
  v_offer_id uuid;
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
    raise exception 'Shipment has no valid recommended price';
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
    or lower(btrim(v_truck.home_city)) <> lower(btrim(v_shipment.origin))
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
  if exists (
    select 1
    from public.bookings as booking
    join public.shipments as booked_shipment on booked_shipment.id = booking.shipment_id
    where booking.truck_id = p_truck_id
      and booking.status in ('confirmed', 'in_transit')
            and (booked_shipment.pickup_date + coalesce(booked_shipment.pickup_time, time '08:00'))
        < (v_shipment.pickup_date + v_shipment.pickup_time
           + interval '1 hour' * coalesce(v_shipment.estimated_duration_hours, 1)::double precision)
      and (v_shipment.pickup_date + v_shipment.pickup_time)
        < (booked_shipment.pickup_date + coalesce(booked_shipment.pickup_time, time '08:00')
           + interval '1 hour' * coalesce(booked_shipment.estimated_duration_hours, 1)::double precision)
  ) then
    raise exception 'This truck is already booked during this shipment time';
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

  insert into public.carrier_offers (shipment_id, carrier_id, truck_id, offered_price_mad, note, status)
  values (
    p_shipment_id,
    auth.uid(),
    p_truck_id,
    v_shipment.indicative_price_mad,
    case when p_accept then '' else 'Carrier declined this fixed-price request.' end,
    case when p_accept then 'pending' else 'declined' end
  ) returning id into v_offer_id;

  insert into public.shipment_events (shipment_id, actor_id, event_type, details)
  values (
    v_shipment.id,
    auth.uid(),
    case when p_accept then 'carrier_acceptance_received' else 'offer_declined' end,
    case when p_accept
      then 'Carrier accepted the calculated fixed price. The shipper will review the documents and choose a carrier.'
      else 'Carrier declined the calculated fixed price.'
    end
  );

  return v_offer_id;
end;
$$;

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
  v_booking_id uuid;
  v_commission_percent numeric(5, 2);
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
  if v_offer.offered_price_mad <> v_shipment.indicative_price_mad then
    raise exception 'The recommended price changed. Ask the carrier to review the updated request';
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
    or lower(btrim(v_truck.home_city)) <> lower(btrim(v_shipment.origin))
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
  if exists (
    select 1
    from public.bookings as booking
    join public.shipments as booked_shipment on booked_shipment.id = booking.shipment_id
    where booking.truck_id = v_offer.truck_id
      and booking.status in ('confirmed', 'in_transit')
            and (booked_shipment.pickup_date + coalesce(booked_shipment.pickup_time, time '08:00'))
        < (v_shipment.pickup_date + v_shipment.pickup_time
           + interval '1 hour' * coalesce(v_shipment.estimated_duration_hours, 1)::double precision)
      and (v_shipment.pickup_date + v_shipment.pickup_time)
        < (booked_shipment.pickup_date + coalesce(booked_shipment.pickup_time, time '08:00')
           + interval '1 hour' * coalesce(booked_shipment.estimated_duration_hours, 1)::double precision)
  ) then
    raise exception 'The selected truck is already booked during this shipment time';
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
    v_offer.offered_price_mad, v_commission_percent,
    round(v_offer.offered_price_mad * v_commission_percent / 100.0)::integer,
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
    'Shipper selected the carrier after reviewing and confirming the company, driver and truck documents. The booking is at the fixed recommended price; shipper pays the carrier in cash.'
  );

  return v_booking_id;
end;
$$;

commit;
