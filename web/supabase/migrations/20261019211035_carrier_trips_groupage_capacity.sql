alter table public.shipments
  add column if not exists groupage_allowed boolean not null default false;

create table public.carrier_trips (
  id uuid primary key default gen_random_uuid(),
  carrier_id uuid not null references public.profiles (id) on delete cascade,
  truck_id uuid not null references public.trucks (id) on delete cascade,
  departure_date date not null,
  stop_cities text[] not null,
  status text not null default 'open' check (status in ('open', 'closed', 'cancelled')),
  created_at timestamptz not null default now(),
  constraint carrier_trips_route_length check (cardinality(stop_cities) between 2 and 20),
  constraint carrier_trips_distinct_endpoints check (
    lower(btrim(stop_cities[1])) <> lower(btrim(stop_cities[cardinality(stop_cities)]))
  ),
  constraint carrier_trips_nonempty_stops check (
    array_position(stop_cities, '') is null
    and array_position(stop_cities, null::text) is null
  ),
  unique (truck_id, departure_date, stop_cities)
);

create index carrier_trips_carrier_date_idx
  on public.carrier_trips (carrier_id, departure_date, status);
create index carrier_trips_truck_date_idx
  on public.carrier_trips (truck_id, departure_date, status);

alter table public.carrier_trips enable row level security;
revoke all on public.carrier_trips from public, anon, authenticated;
grant select, insert on public.carrier_trips to authenticated;
grant update (status) on public.carrier_trips to authenticated;

create policy "Carriers and admins can read planned trips"
  on public.carrier_trips for select to authenticated
  using (
    carrier_id = (select auth.uid())
    or exists (
      select 1 from public.profiles as actor
      where actor.id = (select auth.uid()) and actor.role = 'admin'
    )
  );

create policy "Approved carriers can plan their own truck trips"
  on public.carrier_trips for insert to authenticated
  with check (
    carrier_id = (select auth.uid())
    and departure_date >= current_date
    and status = 'open'
    and array_position(stop_cities, '') is null
    and array_position(stop_cities, null::text) is null
    and (select count(distinct lower(btrim(stop_city.city))) from unnest(stop_cities) as stop_city(city)) = cardinality(stop_cities)
    and exists (
      select 1
      from public.profiles as carrier
      join public.trucks as truck on truck.carrier_id = carrier.id
      where carrier.id = (select auth.uid())
        and carrier.role = 'carrier'
        and carrier.verification_status = 'approved'
        and truck.id = carrier_trips.truck_id
        and truck.is_available
        and truck.available_from <= carrier_trips.departure_date
    )
  );

create policy "Carriers can close their own planned trips"
  on public.carrier_trips for update to authenticated
  using (
    carrier_id = (select auth.uid())
    and exists (
      select 1 from public.profiles as carrier
      where carrier.id = (select auth.uid()) and carrier.role = 'carrier'
    )
  )
  with check (
    carrier_id = (select auth.uid())
    and status in ('open', 'closed', 'cancelled')
    and exists (
      select 1 from public.profiles as carrier
      where carrier.id = (select auth.uid()) and carrier.role = 'carrier'
    )
  );

alter table public.carrier_offers
  add column trip_id uuid references public.carrier_trips (id) on delete restrict,
  add column pickup_stop_index integer,
  add column delivery_stop_index integer,
  add column groupage_compatibility_confirmed boolean not null default false,
  add constraint carrier_offers_trip_lane_pair check (
    (trip_id is null and pickup_stop_index is null and delivery_stop_index is null)
    or (trip_id is not null and pickup_stop_index is not null and delivery_stop_index is not null
      and pickup_stop_index >= 1 and delivery_stop_index > pickup_stop_index)
  );

create index carrier_offers_trip_idx on public.carrier_offers (trip_id) where trip_id is not null;

create policy "Shippers can read trip routes attached to their offers"
  on public.carrier_trips for select to authenticated
  using (
    exists (
      select 1
      from public.carrier_offers as offer
      join public.shipments as shipment on shipment.id = offer.shipment_id
      where offer.trip_id = carrier_trips.id
        and shipment.shipper_id = (select auth.uid())
    )
  );

alter table public.bookings
  add column trip_id uuid references public.carrier_trips (id) on delete restrict,
  add column pickup_stop_index integer,
  add column delivery_stop_index integer,
  add column groupage_compatibility_confirmed boolean not null default false,
  add constraint bookings_trip_lane_pair check (
    (trip_id is null and pickup_stop_index is null and delivery_stop_index is null)
    or (trip_id is not null and pickup_stop_index is not null and delivery_stop_index is not null
      and pickup_stop_index >= 1 and delivery_stop_index > pickup_stop_index)
  );

create index bookings_trip_lane_status_idx
  on public.bookings (trip_id, status, pickup_stop_index, delivery_stop_index)
  where trip_id is not null;

create or replace function private.reserve_trip_lane_capacity(
  p_trip_id uuid,
  p_shipment_id uuid,
  p_truck_id uuid,
  p_carrier_id uuid,
  p_pickup_stop_index integer,
  p_delivery_stop_index integer,
  p_groupage_compatibility_confirmed boolean
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_trip public.carrier_trips%rowtype;
  v_truck public.trucks%rowtype;
  v_shipment public.shipments%rowtype;
  v_segment integer;
  v_reserved numeric;
  v_new_allocation numeric;
begin
  if auth.uid() is null then raise exception 'Not permitted'; end if;

  -- Lock the truck first so direct reservations and reservations on another trip
  -- cannot race for the same vehicle on the same departure date.
  select * into v_truck
  from public.trucks
  where id = p_truck_id
  for update;
  if not found then raise exception 'Truck is unavailable'; end if;

  select * into v_trip
  from public.carrier_trips
  where id = p_trip_id
  for update;
  if not found
     or v_trip.truck_id <> v_truck.id
     or v_trip.carrier_id <> p_carrier_id
     or v_truck.carrier_id <> p_carrier_id
     or v_trip.status <> 'open' then
    raise exception 'This carrier trip is no longer available';
  end if;

  select * into v_shipment
  from public.shipments
  where id = p_shipment_id;
  if not found
     or v_trip.departure_date <> v_shipment.pickup_date
     or p_pickup_stop_index < 1
     or p_delivery_stop_index <= p_pickup_stop_index
     or p_delivery_stop_index > cardinality(v_trip.stop_cities)
     or lower(btrim(v_trip.stop_cities[p_pickup_stop_index])) <> lower(btrim(v_shipment.origin))
     or lower(btrim(v_trip.stop_cities[p_delivery_stop_index])) <> lower(btrim(v_shipment.destination))
     or (v_shipment.vehicle_type <> 'Any compatible truck' and v_shipment.vehicle_type <> v_truck.vehicle_type)
     or (cardinality(v_truck.cargo_types) > 0 and not exists (
       select 1 from unnest(v_truck.cargo_types) as cargo(value)
       where lower(btrim(cargo.value)) = lower(btrim(v_shipment.cargo_type))
         or lower(btrim(cargo.value)) = 'general cargo'
     ))
     or (v_shipment.target_carrier_id is not null and v_shipment.target_carrier_id <> p_carrier_id)
     or (v_shipment.target_truck_id is not null and v_shipment.target_truck_id <> p_truck_id)
     or not v_truck.is_available
     or v_truck.available_from > v_shipment.pickup_date
     or v_shipment.weight_tonnes > v_truck.capacity_tonnes then
    raise exception 'The selected trip no longer matches this shipment';
  end if;

  if not v_shipment.groupage_allowed and (
    p_pickup_stop_index <> 1
    or p_delivery_stop_index <> cardinality(v_trip.stop_cities)
  ) then
    raise exception 'This shipment requires a dedicated truck';
  end if;

  if v_shipment.groupage_allowed and not coalesce(p_groupage_compatibility_confirmed, false) then
    raise exception 'Confirm that the cargo can share the truck on this segment';
  end if;

  if exists (
    select 1
    from public.bookings as booking
    join public.shipments as booked_shipment on booked_shipment.id = booking.shipment_id
    where booking.truck_id = p_truck_id
      and booking.trip_id is distinct from p_trip_id
      and booking.status in ('payment_pending', 'confirmed', 'in_transit')
      and booked_shipment.pickup_date = v_trip.departure_date
  ) then
    raise exception 'This truck is already assigned to another booking on that date';
  end if;

  if not v_shipment.groupage_allowed and exists (
    select 1 from public.bookings as booking
    where booking.trip_id = p_trip_id
      and booking.status in ('payment_pending', 'confirmed', 'in_transit')
  ) then
    raise exception 'This trip already carries another shipment';
  end if;

  v_new_allocation := case
    when v_shipment.groupage_allowed then v_shipment.weight_tonnes
    else v_truck.capacity_tonnes
  end;

  for v_segment in p_pickup_stop_index..(p_delivery_stop_index - 1) loop
    select coalesce(sum(
      case when booked_shipment.groupage_allowed
        then booked_shipment.weight_tonnes
        else v_truck.capacity_tonnes
      end
    ), 0)
    into v_reserved
    from public.bookings as booking
    join public.shipments as booked_shipment on booked_shipment.id = booking.shipment_id
    where booking.trip_id = p_trip_id
      and booking.status in ('payment_pending', 'confirmed', 'in_transit')
      and booking.pickup_stop_index <= v_segment
      and booking.delivery_stop_index > v_segment;

    if v_reserved + v_new_allocation > v_truck.capacity_tonnes then
      raise exception 'Not enough truck capacity remains on segment % to %',
        v_trip.stop_cities[v_segment], v_trip.stop_cities[v_segment + 1];
    end if;
  end loop;
end;
$$;

revoke all on function private.reserve_trip_lane_capacity(uuid, uuid, uuid, uuid, integer, integer, boolean)
  from public, anon, authenticated, service_role;

drop policy if exists "Approved carriers can quote compatible shipments" on public.carrier_offers;
create policy "Approved carriers can quote compatible shipments"
  on public.carrier_offers for insert to authenticated
  with check (
    trip_id is null
    and pickup_stop_index is null
    and delivery_stop_index is null
    and groupage_compatibility_confirmed = false
    and carrier_id = (select auth.uid())
    and status = 'pending'
    and counter_price_mad is null
    and exists (
      select 1
      from public.profiles as carrier
      join public.trucks as truck on truck.carrier_id = carrier.id
      join public.shipments as shipment on shipment.id = carrier_offers.shipment_id
      where carrier.id = (select auth.uid())
        and carrier.role = 'carrier'
        and carrier.verification_status = 'approved'
        and truck.id = carrier_offers.truck_id
        and truck.is_available
        and truck.available_from <= shipment.pickup_date
        and truck.capacity_tonnes >= shipment.weight_tonnes
        and lower(btrim(truck.home_city)) = lower(btrim(shipment.origin))
        and (cardinality(truck.destination_cities) = 0 or exists (
          select 1 from unnest(truck.destination_cities) as destination(value)
          where lower(btrim(destination.value)) = lower(btrim(shipment.destination))
        ))
        and (shipment.vehicle_type = 'Any compatible truck' or truck.vehicle_type = shipment.vehicle_type)
        and (cardinality(truck.cargo_types) = 0 or exists (
          select 1 from unnest(truck.cargo_types) as cargo(value)
          where lower(btrim(cargo.value)) = lower(btrim(shipment.cargo_type)) or lower(btrim(cargo.value)) = 'general cargo'
        ))
        and shipment.status = 'requested'
        and (shipment.target_carrier_id is null or shipment.target_carrier_id = (select auth.uid()))
        and (shipment.target_truck_id is null or shipment.target_truck_id = truck.id)
    )
  );

create policy "Approved carriers can quote compatible trip lanes"
  on public.carrier_offers for insert to authenticated
  with check (
    trip_id is not null
    and carrier_id = (select auth.uid())
    and status = 'pending'
    and counter_price_mad is null
    and exists (
      select 1
      from public.profiles as carrier
      join public.carrier_trips as trip on trip.carrier_id = carrier.id
      join public.trucks as truck on truck.id = trip.truck_id and truck.carrier_id = carrier.id
      join public.shipments as shipment on shipment.id = carrier_offers.shipment_id
      where carrier.id = (select auth.uid())
        and carrier.role = 'carrier'
        and carrier.verification_status = 'approved'
        and trip.id = carrier_offers.trip_id
        and trip.truck_id = carrier_offers.truck_id
        and trip.status = 'open'
        and trip.departure_date = shipment.pickup_date
        and trip.stop_cities[carrier_offers.pickup_stop_index] = shipment.origin
        and trip.stop_cities[carrier_offers.delivery_stop_index] = shipment.destination
        and carrier_offers.pickup_stop_index >= 1
        and carrier_offers.delivery_stop_index > carrier_offers.pickup_stop_index
        and carrier_offers.delivery_stop_index <= cardinality(trip.stop_cities)
        and array_position(trip.stop_cities, null::text) is null
        and array_position(trip.stop_cities, '') is null
        and (select count(distinct lower(btrim(stop_city.city))) from unnest(trip.stop_cities) as stop_city(city)) = cardinality(trip.stop_cities)
        and (shipment.groupage_allowed or (
          carrier_offers.pickup_stop_index = 1
          and carrier_offers.delivery_stop_index = cardinality(trip.stop_cities)
        ))
        and (not shipment.groupage_allowed or carrier_offers.groupage_compatibility_confirmed)
        and truck.is_available
        and truck.available_from <= shipment.pickup_date
        and truck.capacity_tonnes >= shipment.weight_tonnes
        and (shipment.vehicle_type = 'Any compatible truck' or truck.vehicle_type = shipment.vehicle_type)
        and (cardinality(truck.cargo_types) = 0 or exists (
          select 1 from unnest(truck.cargo_types) as cargo(value)
          where lower(btrim(cargo.value)) = lower(btrim(shipment.cargo_type)) or lower(btrim(cargo.value)) = 'general cargo'
        ))
        and shipment.status = 'requested'
        and (shipment.target_carrier_id is null or shipment.target_carrier_id = (select auth.uid()))
        and (shipment.target_truck_id is null or shipment.target_truck_id = truck.id)
    )
  );

create or replace function public.respond_to_carrier_offer(
  p_offer_id uuid,
  p_action text,
  p_counter_price_mad integer default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_offer public.carrier_offers%rowtype;
  v_shipment public.shipments%rowtype;
  v_truck public.trucks%rowtype;
  v_booking_id uuid;
  v_price integer;
begin
  if auth.uid() is null or p_action is null or p_action not in ('accept', 'decline', 'counter') then
    raise exception 'Not permitted';
  end if;

  select * into v_offer from public.carrier_offers where id = p_offer_id;
  if not found then raise exception 'Offer not found'; end if;
  select * into v_shipment from public.shipments where id = v_offer.shipment_id for update;
  if not found or v_shipment.shipper_id <> auth.uid() then raise exception 'Not permitted'; end if;
  select * into v_offer from public.carrier_offers where id = p_offer_id for update;
  if v_offer.shipment_id <> v_shipment.id or v_offer.status <> 'pending' or v_shipment.status <> 'requested' then
    raise exception 'Offer is no longer available';
  end if;
  if not exists (
    select 1 from public.profiles as carrier
    where carrier.id = v_offer.carrier_id and carrier.role = 'carrier' and carrier.verification_status = 'approved'
  ) then raise exception 'Carrier is no longer verified'; end if;

  if p_action = 'decline' then
    update public.carrier_offers set status = 'declined', updated_at = now() where id = p_offer_id;
    return null;
  elsif p_action = 'counter' then
    if p_counter_price_mad is null or p_counter_price_mad <= 0 then raise exception 'Enter a valid counter price'; end if;
    update public.carrier_offers set counter_price_mad = p_counter_price_mad, status = 'countered', updated_at = now() where id = p_offer_id;
    return null;
  end if;

  if exists (select 1 from public.bookings where shipment_id = v_shipment.id and status <> 'cancelled') then
    raise exception 'Another offer is selected. Pay it or change the selection first';
  end if;

  if v_offer.trip_id is not null then
    perform private.reserve_trip_lane_capacity(
      v_offer.trip_id, v_shipment.id, v_offer.truck_id, v_offer.carrier_id,
      v_offer.pickup_stop_index, v_offer.delivery_stop_index,
      v_offer.groupage_compatibility_confirmed
    );
  else
    select * into v_truck from public.trucks where id = v_offer.truck_id for update;
    if not found or not v_truck.is_available then raise exception 'Truck is unavailable'; end if;
    if exists (
      select 1 from public.bookings as booking
      join public.shipments as booked_shipment on booked_shipment.id = booking.shipment_id
      where booking.truck_id = v_offer.truck_id
        and booking.status in ('payment_pending', 'confirmed', 'in_transit')
        and booked_shipment.pickup_date = v_shipment.pickup_date
    ) then raise exception 'This truck is already assigned to a booking on that date'; end if;
  end if;

  v_price := v_offer.offered_price_mad;
  update public.carrier_offers set status = 'accepted', updated_at = now() where id = p_offer_id;
  insert into public.bookings (
    shipment_id, offer_id, shipper_id, carrier_id, truck_id, accepted_price_mad,
    status, trip_id, pickup_stop_index, delivery_stop_index, groupage_compatibility_confirmed
  )
    values (
      v_shipment.id, v_offer.id, v_shipment.shipper_id, v_offer.carrier_id, v_offer.truck_id,
      v_price, 'payment_pending', v_offer.trip_id, v_offer.pickup_stop_index, v_offer.delivery_stop_index,
      v_offer.groupage_compatibility_confirmed
    )
    returning id into v_booking_id;
  insert into public.shipment_events (shipment_id, booking_id, actor_id, event_type, details)
    values (v_shipment.id, v_booking_id, auth.uid(), 'offer_selected', 'Carrier offer selected; awaiting ChariPay payment');
  return v_booking_id;
end;
$$;

create or replace function public.respond_to_carrier_counter(p_offer_id uuid, p_accept boolean)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_offer public.carrier_offers%rowtype;
  v_shipment public.shipments%rowtype;
  v_truck public.trucks%rowtype;
  v_booking_id uuid;
begin
  if auth.uid() is null or p_accept is null then raise exception 'Not permitted'; end if;
  select * into v_offer from public.carrier_offers where id = p_offer_id;
  if not found then raise exception 'Offer not found'; end if;
  select * into v_shipment from public.shipments where id = v_offer.shipment_id for update;
  if not found or v_shipment.status <> 'requested' then raise exception 'Shipment is no longer available'; end if;
  select * into v_offer from public.carrier_offers where id = p_offer_id for update;
  if v_offer.shipment_id <> v_shipment.id or v_offer.carrier_id <> auth.uid() or v_offer.status <> 'countered' then
    raise exception 'Not permitted';
  end if;
  if not exists (
    select 1 from public.profiles as carrier
    where carrier.id = auth.uid() and carrier.role = 'carrier' and carrier.verification_status = 'approved'
  ) then raise exception 'Carrier is no longer verified'; end if;
  if not p_accept then
    update public.carrier_offers set status = 'declined', updated_at = now() where id = p_offer_id;
    return null;
  end if;
  if exists (select 1 from public.bookings where shipment_id = v_shipment.id and status <> 'cancelled') then
    raise exception 'Another offer is selected. The shipper must finish or change that selection first';
  end if;
  if v_offer.counter_price_mad is null then raise exception 'Counter offer has no valid price'; end if;

  if v_offer.trip_id is not null then
    perform private.reserve_trip_lane_capacity(
      v_offer.trip_id, v_shipment.id, v_offer.truck_id, v_offer.carrier_id,
      v_offer.pickup_stop_index, v_offer.delivery_stop_index,
      v_offer.groupage_compatibility_confirmed
    );
  else
    select * into v_truck from public.trucks where id = v_offer.truck_id for update;
    if not found or not v_truck.is_available then raise exception 'Truck is unavailable'; end if;
    if exists (
      select 1 from public.bookings as booking
      join public.shipments as booked_shipment on booked_shipment.id = booking.shipment_id
      where booking.truck_id = v_offer.truck_id
        and booking.status in ('payment_pending', 'confirmed', 'in_transit')
        and booked_shipment.pickup_date = v_shipment.pickup_date
    ) then raise exception 'This truck is already assigned to a booking on that date'; end if;
  end if;

  update public.carrier_offers set status = 'accepted', updated_at = now() where id = p_offer_id;
  insert into public.bookings (
    shipment_id, offer_id, shipper_id, carrier_id, truck_id, accepted_price_mad,
    status, trip_id, pickup_stop_index, delivery_stop_index, groupage_compatibility_confirmed
  )
    values (
      v_shipment.id, v_offer.id, v_shipment.shipper_id, v_offer.carrier_id, v_offer.truck_id,
      v_offer.counter_price_mad, 'payment_pending', v_offer.trip_id, v_offer.pickup_stop_index, v_offer.delivery_stop_index,
      v_offer.groupage_compatibility_confirmed
    )
    returning id into v_booking_id;
  insert into public.shipment_events (shipment_id, booking_id, actor_id, event_type, details)
    values (v_shipment.id, v_booking_id, auth.uid(), 'offer_selected', 'Carrier accepted shipper counter-offer; awaiting ChariPay payment');
  return v_booking_id;
end;
$$;

revoke all on function public.respond_to_carrier_offer(uuid, text, integer) from public, anon;
grant execute on function public.respond_to_carrier_offer(uuid, text, integer) to authenticated;
revoke all on function public.respond_to_carrier_counter(uuid, boolean) from public, anon;
grant execute on function public.respond_to_carrier_counter(uuid, boolean) to authenticated;
