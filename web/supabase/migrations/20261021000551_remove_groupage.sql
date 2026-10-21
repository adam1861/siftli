-- Keep historical trip data private, then retire all app-facing shared-route fields.
create table private.archived_carrier_routes as
select * from public.carrier_trips;

create table private.archived_offer_route_allocations as
select id as offer_id, trip_id, pickup_stop_index, delivery_stop_index, groupage_compatibility_confirmed
from public.carrier_offers
where trip_id is not null;

create table private.archived_booking_route_allocations as
select id as booking_id, trip_id, pickup_stop_index, delivery_stop_index, groupage_compatibility_confirmed
from public.bookings
where trip_id is not null;

create table private.archived_shipment_options as
select id as shipment_id, groupage_allowed as shared_cargo_preference
from public.shipments;

alter table private.archived_carrier_routes enable row level security;
alter table private.archived_offer_route_allocations enable row level security;
alter table private.archived_booking_route_allocations enable row level security;
alter table private.archived_shipment_options enable row level security;

revoke all on table private.archived_carrier_routes from public, anon, authenticated, service_role;
revoke all on table private.archived_offer_route_allocations from public, anon, authenticated, service_role;
revoke all on table private.archived_booking_route_allocations from public, anon, authenticated, service_role;
revoke all on table private.archived_shipment_options from public, anon, authenticated, service_role;

drop policy if exists "Carriers and admins can read planned trips" on public.carrier_trips;
drop policy if exists "Approved carriers can plan their own truck trips" on public.carrier_trips;
drop policy if exists "Carriers can close their own planned trips" on public.carrier_trips;
drop policy if exists "Shippers can read trip routes attached to their offers" on public.carrier_trips;
drop policy if exists "Approved carriers can quote compatible trip lanes" on public.carrier_offers;
drop policy if exists "Approved carriers can quote compatible shipments" on public.carrier_offers;

alter table public.carrier_offers
  drop constraint if exists carrier_offers_trip_lane_pair;
drop index if exists public.carrier_offers_trip_idx;
alter table public.carrier_offers
  drop column if exists trip_id,
  drop column if exists pickup_stop_index,
  drop column if exists delivery_stop_index,
  drop column if exists groupage_compatibility_confirmed;

alter table public.bookings
  drop constraint if exists bookings_trip_lane_pair;
drop index if exists public.bookings_trip_lane_status_idx;
alter table public.bookings
  drop column if exists trip_id,
  drop column if exists pickup_stop_index,
  drop column if exists delivery_stop_index,
  drop column if exists groupage_compatibility_confirmed;

alter table public.shipments
  drop column if exists groupage_allowed;

drop table public.carrier_trips;

create policy "Approved carriers can quote compatible shipments"
  on public.carrier_offers for insert to authenticated
  with check (
    carrier_id = (select auth.uid())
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
          where lower(btrim(cargo.value)) = lower(btrim(shipment.cargo_type))
            or lower(btrim(cargo.value)) = 'general cargo'
        ))
        and shipment.status = 'requested'
        and (shipment.target_carrier_id is null or shipment.target_carrier_id = (select auth.uid()))
        and (shipment.target_truck_id is null or shipment.target_truck_id = truck.id)
        and not exists (
          select 1
          from public.bookings as booking
          join public.shipments as booked_shipment on booked_shipment.id = booking.shipment_id
          where booking.truck_id = truck.id
            and booking.status in ('confirmed', 'in_transit')
            and booked_shipment.pickup_date = shipment.pickup_date
        )
    )
  );

create or replace function private.reserve_dedicated_truck(
  p_shipment_id uuid,
  p_truck_id uuid,
  p_carrier_id uuid
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_shipment public.shipments%rowtype;
  v_truck public.trucks%rowtype;
begin
  if auth.uid() is null then raise exception 'Not permitted'; end if;

  select * into v_truck
  from public.trucks
  where id = p_truck_id
  for update;
  if not found then raise exception 'Truck is unavailable'; end if;

  select * into v_shipment
  from public.shipments
  where id = p_shipment_id;
  if not found
     or v_truck.carrier_id <> p_carrier_id
     or not v_truck.is_available
     or v_truck.available_from > v_shipment.pickup_date
     or v_truck.capacity_tonnes < v_shipment.weight_tonnes
     or lower(btrim(v_truck.home_city)) <> lower(btrim(v_shipment.origin))
     or (cardinality(v_truck.destination_cities) > 0 and not exists (
       select 1 from unnest(v_truck.destination_cities) as destination(value)
       where lower(btrim(destination.value)) = lower(btrim(v_shipment.destination))
     ))
     or (v_shipment.vehicle_type <> 'Any compatible truck' and v_truck.vehicle_type <> v_shipment.vehicle_type)
     or (cardinality(v_truck.cargo_types) > 0 and not exists (
       select 1 from unnest(v_truck.cargo_types) as cargo(value)
       where lower(btrim(cargo.value)) = lower(btrim(v_shipment.cargo_type))
         or lower(btrim(cargo.value)) = 'general cargo'
     ))
     or (v_shipment.target_carrier_id is not null and v_shipment.target_carrier_id <> p_carrier_id)
     or (v_shipment.target_truck_id is not null and v_shipment.target_truck_id <> p_truck_id)
     or v_shipment.status <> 'requested' then
    raise exception 'The selected truck no longer matches this shipment';
  end if;

  if not exists (
    select 1 from public.profiles as carrier
    where carrier.id = p_carrier_id
      and carrier.role = 'carrier'
      and carrier.verification_status = 'approved'
  ) then
    raise exception 'Carrier is no longer verified';
  end if;

  if exists (
    select 1
    from public.bookings as booking
    join public.shipments as booked_shipment on booked_shipment.id = booking.shipment_id
    where booking.truck_id = p_truck_id
      and booking.status in ('confirmed', 'in_transit')
      and booked_shipment.pickup_date = v_shipment.pickup_date
  ) then
    raise exception 'This truck is already assigned to a booking on that date';
  end if;
end;
$$;

revoke all on function private.reserve_dedicated_truck(uuid, uuid, uuid)
  from public, anon, authenticated, service_role;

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
  v_booking_id uuid;
  v_price integer;
  v_commission_percent numeric;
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
    raise exception 'Another offer is already booked';
  end if;
  perform private.reserve_dedicated_truck(v_shipment.id, v_offer.truck_id, v_offer.carrier_id);

  v_price := v_offer.offered_price_mad;
  select coalesce(parameters.platform_fee_percent, 8) into v_commission_percent
  from public.pricing_parameters as parameters where parameters.id = 1;
  v_commission_percent := coalesce(v_commission_percent, 8);
  update public.carrier_offers set status = 'accepted', updated_at = now() where id = p_offer_id;
  insert into public.bookings (
    shipment_id, offer_id, shipper_id, carrier_id, truck_id, accepted_price_mad,
    siftli_commission_percent, siftli_commission_mad, siftli_commission_status, status
  ) values (
    v_shipment.id, v_offer.id, v_shipment.shipper_id, v_offer.carrier_id, v_offer.truck_id, v_price,
    v_commission_percent, round(v_price * v_commission_percent / 100.0)::integer, 'due', 'confirmed'
  ) returning id into v_booking_id;

  update public.shipments set status = 'accepted', selected_truck_id = v_offer.truck_id::text,
    target_truck_id = v_offer.truck_id, target_carrier_id = v_offer.carrier_id,
    selected_carrier_name = (select company_name from public.profiles where id = v_offer.carrier_id),
    selected_truck_label = (select label from public.trucks where id = v_offer.truck_id),
    indicative_price_mad = v_price, updated_at = now()
    where id = v_shipment.id;
  update public.carrier_offers set status = 'declined', updated_at = now()
    where shipment_id = v_shipment.id and id <> v_offer.id and status in ('pending', 'countered');
  insert into public.shipment_events (shipment_id, booking_id, actor_id, event_type, details)
    values (v_shipment.id, v_booking_id, auth.uid(), 'booking_confirmed', 'Offer accepted; shipper pays carrier in cash and carrier owes Siftli commission');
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
  v_booking_id uuid;
  v_commission_percent numeric;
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
    raise exception 'Another offer is already booked';
  end if;
  if v_offer.counter_price_mad is null then raise exception 'Counter offer has no valid price'; end if;
  perform private.reserve_dedicated_truck(v_shipment.id, v_offer.truck_id, v_offer.carrier_id);

  select coalesce(parameters.platform_fee_percent, 8) into v_commission_percent
  from public.pricing_parameters as parameters where parameters.id = 1;
  v_commission_percent := coalesce(v_commission_percent, 8);
  update public.carrier_offers set status = 'accepted', updated_at = now() where id = p_offer_id;
  insert into public.bookings (
    shipment_id, offer_id, shipper_id, carrier_id, truck_id, accepted_price_mad,
    siftli_commission_percent, siftli_commission_mad, siftli_commission_status, status
  ) values (
    v_shipment.id, v_offer.id, v_shipment.shipper_id, v_offer.carrier_id, v_offer.truck_id, v_offer.counter_price_mad,
    v_commission_percent, round(v_offer.counter_price_mad * v_commission_percent / 100.0)::integer, 'due', 'confirmed'
  ) returning id into v_booking_id;

  update public.shipments set status = 'accepted', selected_truck_id = v_offer.truck_id::text,
    target_truck_id = v_offer.truck_id, target_carrier_id = v_offer.carrier_id,
    selected_carrier_name = (select company_name from public.profiles where id = v_offer.carrier_id),
    selected_truck_label = (select label from public.trucks where id = v_offer.truck_id),
    indicative_price_mad = v_offer.counter_price_mad, updated_at = now()
    where id = v_shipment.id;
  update public.carrier_offers set status = 'declined', updated_at = now()
    where shipment_id = v_shipment.id and id <> v_offer.id and status in ('pending', 'countered');
  insert into public.shipment_events (shipment_id, booking_id, actor_id, event_type, details)
    values (v_shipment.id, v_booking_id, auth.uid(), 'booking_confirmed', 'Counter-offer accepted; shipper pays carrier in cash and carrier owes Siftli commission');
  return v_booking_id;
end;
$$;

revoke all on function public.respond_to_carrier_offer(uuid, text, integer) from public, anon;
grant execute on function public.respond_to_carrier_offer(uuid, text, integer) to authenticated;
revoke all on function public.respond_to_carrier_counter(uuid, boolean) from public, anon;
grant execute on function public.respond_to_carrier_counter(uuid, boolean) to authenticated;

drop function if exists private.reserve_trip_lane_capacity(uuid, uuid, uuid, uuid, integer, integer, boolean);
