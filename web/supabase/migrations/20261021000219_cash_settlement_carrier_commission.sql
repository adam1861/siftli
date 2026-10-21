-- Freight is settled in cash between shipper and carrier. Siftli records and
-- collects its commission separately from the carrier.

alter table public.bookings
  add column if not exists siftli_commission_percent numeric(5, 2) not null default 8,
  add column if not exists siftli_commission_mad integer not null default 0,
  add column if not exists siftli_commission_status text not null default 'legacy',
  add column if not exists siftli_commission_received_at timestamptz,
  add column if not exists cash_due_from_shipper boolean not null default true;

alter table public.bookings drop constraint if exists bookings_siftli_commission_status_check;
alter table public.bookings add constraint bookings_siftli_commission_status_check
  check (siftli_commission_status in ('legacy', 'due', 'received'));

update public.bookings as booking
set siftli_commission_percent = coalesce((
      select parameters.platform_fee_percent
      from public.pricing_parameters as parameters
      where parameters.id = 1
    ), 8),
    siftli_commission_mad = round(
      booking.accepted_price_mad * coalesce((
        select parameters.platform_fee_percent
        from public.pricing_parameters as parameters
        where parameters.id = 1
      ), 8) / 100.0
    )::integer
where booking.siftli_commission_mad = 0;

-- A legacy successful checkout is not a new cash collection or a carrier
-- commission receivable under the direct-settlement model.
update public.bookings as booking
set cash_due_from_shipper = false,
    siftli_commission_status = 'legacy'
where exists (
  select 1 from public.booking_payments as payment
  where payment.booking_id = booking.id and payment.status = 'paid'
);

-- Convert any previously selected booking to the new direct-cash flow.
alter table public.bookings drop constraint if exists bookings_status_check;
update public.bookings as booking
set status = 'confirmed',
    siftli_commission_status = case when booking.cash_due_from_shipper then 'due' else 'legacy' end,
    updated_at = now()
where booking.status = 'payment_pending';
alter table public.bookings add constraint bookings_status_check
  check (status in ('confirmed', 'in_transit', 'delivered', 'cancelled'));

update public.shipments as shipment
set status = 'accepted',
    selected_truck_id = booking.truck_id::text,
    target_truck_id = booking.truck_id,
    target_carrier_id = booking.carrier_id,
    selected_carrier_name = (select profile.company_name from public.profiles as profile where profile.id = booking.carrier_id),
    selected_truck_label = (select truck.label from public.trucks as truck where truck.id = booking.truck_id),
    indicative_price_mad = booking.accepted_price_mad,
    updated_at = now()
from public.bookings as booking
where booking.shipment_id = shipment.id
  and booking.status = 'confirmed'
  and shipment.status = 'requested';

update public.carrier_offers as offer
set status = 'declined', updated_at = now()
from public.bookings as booking
where booking.shipment_id = offer.shipment_id
  and booking.offer_id <> offer.id
  and booking.status = 'confirmed'
  and offer.status in ('pending', 'countered');

-- Retire the online payment functions and archive their data for accounting history.
drop function if exists public.create_booking_payment_attempt(uuid, uuid, text, integer);
drop function if exists public.apply_charipay_payment_event(text, text, uuid);
drop function if exists public.cancel_booking_selection(uuid);

alter table public.booking_payments rename to legacy_online_payment_attempts;
alter table public.charipay_webhook_events rename to legacy_online_payment_webhook_events;
alter table public.legacy_online_payment_attempts set schema private;
alter table public.legacy_online_payment_webhook_events set schema private;
alter index private.booking_payments_booking_created_idx rename to legacy_online_payment_attempts_booking_created_idx;
alter index private.booking_payments_one_active_per_booking_idx rename to legacy_online_payment_attempts_one_active_idx;
alter index private.charipay_webhook_events_payment_id_idx rename to legacy_online_payment_webhook_events_payment_id_idx;
drop policy if exists "Shippers and admins can read booking payment status" on private.legacy_online_payment_attempts;
drop policy if exists "Service role can manage ChariPay webhook events" on private.legacy_online_payment_webhook_events;
revoke all on table private.legacy_online_payment_attempts from public, anon, authenticated, service_role;
revoke all on table private.legacy_online_payment_webhook_events from public, anon, authenticated, service_role;

-- Existing capacity reservations remain active until cancelled, but no longer
-- depend on the retired payment-pending state.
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

  select * into v_truck from public.trucks where id = p_truck_id for update;
  if not found then raise exception 'Truck is unavailable'; end if;

  select * into v_trip from public.carrier_trips where id = p_trip_id for update;
  if not found or v_trip.truck_id <> v_truck.id or v_trip.carrier_id <> p_carrier_id
     or v_truck.carrier_id <> p_carrier_id or v_trip.status <> 'open' then
    raise exception 'This carrier trip is no longer available';
  end if;

  select * into v_shipment from public.shipments where id = p_shipment_id;
  if not found or v_trip.departure_date <> v_shipment.pickup_date
     or p_pickup_stop_index < 1 or p_delivery_stop_index <= p_pickup_stop_index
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
     or not v_truck.is_available or v_truck.available_from > v_shipment.pickup_date
     or v_shipment.weight_tonnes > v_truck.capacity_tonnes then
    raise exception 'The selected trip no longer matches this shipment';
  end if;

  if not v_shipment.groupage_allowed and (
    p_pickup_stop_index <> 1 or p_delivery_stop_index <> cardinality(v_trip.stop_cities)
  ) then raise exception 'This shipment requires a dedicated truck'; end if;
  if v_shipment.groupage_allowed and not coalesce(p_groupage_compatibility_confirmed, false) then
    raise exception 'Confirm that the cargo can share the truck on this segment';
  end if;

  if exists (
    select 1 from public.bookings as booking
    join public.shipments as booked_shipment on booked_shipment.id = booking.shipment_id
    where booking.truck_id = p_truck_id and booking.trip_id is distinct from p_trip_id
      and booking.status in ('confirmed', 'in_transit')
      and booked_shipment.pickup_date = v_trip.departure_date
  ) then raise exception 'This truck is already assigned to another booking on that date'; end if;

  if not v_shipment.groupage_allowed and exists (
    select 1 from public.bookings as booking
    where booking.trip_id = p_trip_id and booking.status in ('confirmed', 'in_transit')
  ) then raise exception 'This trip already carries another shipment'; end if;

  v_new_allocation := case when v_shipment.groupage_allowed then v_shipment.weight_tonnes else v_truck.capacity_tonnes end;
  for v_segment in p_pickup_stop_index..(p_delivery_stop_index - 1) loop
    select coalesce(sum(case when booked_shipment.groupage_allowed
      then booked_shipment.weight_tonnes else v_truck.capacity_tonnes end), 0)
    into v_reserved
    from public.bookings as booking
    join public.shipments as booked_shipment on booked_shipment.id = booking.shipment_id
    where booking.trip_id = p_trip_id and booking.status in ('confirmed', 'in_transit')
      and booking.pickup_stop_index <= v_segment and booking.delivery_stop_index > v_segment;

    if v_reserved + v_new_allocation > v_truck.capacity_tonnes then
      raise exception 'Not enough truck capacity remains on segment % to %',
        v_trip.stop_cities[v_segment], v_trip.stop_cities[v_segment + 1];
    end if;
  end loop;
end;
$$;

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
  if not exists (select 1 from public.profiles as carrier
    where carrier.id = v_offer.carrier_id and carrier.role = 'carrier' and carrier.verification_status = 'approved') then
    raise exception 'Carrier is no longer verified';
  end if;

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
  if v_offer.trip_id is not null then
    perform private.reserve_trip_lane_capacity(
      v_offer.trip_id, v_shipment.id, v_offer.truck_id, v_offer.carrier_id,
      v_offer.pickup_stop_index, v_offer.delivery_stop_index, v_offer.groupage_compatibility_confirmed
    );
  else
    select * into v_truck from public.trucks where id = v_offer.truck_id for update;
    if not found or not v_truck.is_available then raise exception 'Truck is unavailable'; end if;
    if exists (
      select 1 from public.bookings as booking
      join public.shipments as booked_shipment on booked_shipment.id = booking.shipment_id
      where booking.truck_id = v_offer.truck_id and booking.status in ('confirmed', 'in_transit')
        and booked_shipment.pickup_date = v_shipment.pickup_date
    ) then raise exception 'This truck is already assigned to a booking on that date'; end if;
  end if;

  v_price := v_offer.offered_price_mad;
  select coalesce(parameters.platform_fee_percent, 8) into v_commission_percent
  from public.pricing_parameters as parameters where parameters.id = 1;
  v_commission_percent := coalesce(v_commission_percent, 8);
  update public.carrier_offers set status = 'accepted', updated_at = now() where id = p_offer_id;
  insert into public.bookings (
    shipment_id, offer_id, shipper_id, carrier_id, truck_id, accepted_price_mad,
    siftli_commission_percent, siftli_commission_mad, siftli_commission_status,
    status, trip_id, pickup_stop_index, delivery_stop_index, groupage_compatibility_confirmed
  ) values (
    v_shipment.id, v_offer.id, v_shipment.shipper_id, v_offer.carrier_id, v_offer.truck_id, v_price,
    v_commission_percent, round(v_price * v_commission_percent / 100.0)::integer, 'due',
    'confirmed', v_offer.trip_id, v_offer.pickup_stop_index, v_offer.delivery_stop_index,
    v_offer.groupage_compatibility_confirmed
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
  v_truck public.trucks%rowtype;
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
  if not exists (select 1 from public.profiles as carrier
    where carrier.id = auth.uid() and carrier.role = 'carrier' and carrier.verification_status = 'approved') then
    raise exception 'Carrier is no longer verified';
  end if;
  if not p_accept then
    update public.carrier_offers set status = 'declined', updated_at = now() where id = p_offer_id;
    return null;
  end if;
  if exists (select 1 from public.bookings where shipment_id = v_shipment.id and status <> 'cancelled') then
    raise exception 'Another offer is already booked';
  end if;
  if v_offer.counter_price_mad is null then raise exception 'Counter offer has no valid price'; end if;
  if v_offer.trip_id is not null then
    perform private.reserve_trip_lane_capacity(
      v_offer.trip_id, v_shipment.id, v_offer.truck_id, v_offer.carrier_id,
      v_offer.pickup_stop_index, v_offer.delivery_stop_index, v_offer.groupage_compatibility_confirmed
    );
  else
    select * into v_truck from public.trucks where id = v_offer.truck_id for update;
    if not found or not v_truck.is_available then raise exception 'Truck is unavailable'; end if;
    if exists (
      select 1 from public.bookings as booking
      join public.shipments as booked_shipment on booked_shipment.id = booking.shipment_id
      where booking.truck_id = v_offer.truck_id and booking.status in ('confirmed', 'in_transit')
        and booked_shipment.pickup_date = v_shipment.pickup_date
    ) then raise exception 'This truck is already assigned to a booking on that date'; end if;
  end if;

  select coalesce(parameters.platform_fee_percent, 8) into v_commission_percent
  from public.pricing_parameters as parameters where parameters.id = 1;
  v_commission_percent := coalesce(v_commission_percent, 8);
  update public.carrier_offers set status = 'accepted', updated_at = now() where id = p_offer_id;
  insert into public.bookings (
    shipment_id, offer_id, shipper_id, carrier_id, truck_id, accepted_price_mad,
    siftli_commission_percent, siftli_commission_mad, siftli_commission_status,
    status, trip_id, pickup_stop_index, delivery_stop_index, groupage_compatibility_confirmed
  ) values (
    v_shipment.id, v_offer.id, v_shipment.shipper_id, v_offer.carrier_id, v_offer.truck_id, v_offer.counter_price_mad,
    v_commission_percent, round(v_offer.counter_price_mad * v_commission_percent / 100.0)::integer, 'due',
    'confirmed', v_offer.trip_id, v_offer.pickup_stop_index, v_offer.delivery_stop_index,
    v_offer.groupage_compatibility_confirmed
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

create or replace function public.admin_update_carrier_commission(p_booking_id uuid, p_received boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or p_booking_id is null or p_received is null
     or not exists (select 1 from public.profiles as actor where actor.id = auth.uid() and actor.role = 'admin') then
    raise exception 'Not permitted';
  end if;
  update public.bookings
  set siftli_commission_status = case when p_received then 'received' else 'due' end,
      siftli_commission_received_at = case when p_received then now() else null end,
      updated_at = now()
  where id = p_booking_id and status <> 'cancelled' and siftli_commission_status <> 'legacy';
  if not found then raise exception 'Booking not found'; end if;
end;
$$;

revoke all on function public.admin_update_carrier_commission(uuid, boolean) from public, anon;
grant execute on function public.admin_update_carrier_commission(uuid, boolean) to authenticated;

comment on column public.bookings.siftli_commission_mad is 'Commission owed by the carrier to Siftli; not part of the cash amount paid by the shipper.';
comment on column public.bookings.siftli_commission_status is 'Manual tracking of whether the carrier has paid Siftli outside the platform.';
