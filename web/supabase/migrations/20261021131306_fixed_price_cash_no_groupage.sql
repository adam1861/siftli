begin;

-- Siftli now uses one calculated price. A carrier either accepts it and books
-- the request immediately, or declines it. Shippers pay carriers in cash;
-- carriers settle the Siftli commission separately.

-- Retire legacy payment, offer-selection, counter-offer and trip-lane RPCs
-- before removing the tables and columns they depended on.
drop function if exists public.apply_charipay_payment_event(text, text, uuid);
drop function if exists public.create_booking_payment_attempt(uuid, uuid, text, integer);
drop function if exists public.respond_to_carrier_offer(uuid, text, integer);
drop function if exists public.respond_to_carrier_counter(uuid, boolean);
drop function if exists public.cancel_booking_selection(uuid);
drop function if exists private.reserve_trip_lane_capacity(uuid, uuid, uuid, uuid, integer, integer, boolean);

-- The two payment tables are empty in production. Remove the unused gateway
-- state rather than keeping a dormant payment surface in the database.
drop table if exists public.charipay_webhook_events;
drop table if exists public.booking_payments;

-- There are no trip-lane allocations in current bookings or offers. Remove the
-- shared-route model and its direct-write policies entirely.
drop policy if exists "Approved carriers can plan their own truck trips" on public.carrier_trips;
drop policy if exists "Carriers and admins can read planned trips" on public.carrier_trips;
drop policy if exists "Carriers can close their own planned trips" on public.carrier_trips;
drop policy if exists "Shippers can read trip routes attached to their open requests" on public.carrier_trips;
drop policy if exists "Shippers can read trip routes attached to their offers" on public.carrier_trips;
drop policy if exists "Approved carriers can quote compatible shipments" on public.carrier_offers;
drop policy if exists "Approved carriers can quote compatible trip lanes" on public.carrier_offers;

alter table public.bookings
  drop constraint if exists bookings_trip_id_fkey,
  drop constraint if exists bookings_trip_lane_pair,
  drop column if exists trip_id,
  drop column if exists pickup_stop_index,
  drop column if exists delivery_stop_index,
  drop column if exists groupage_compatibility_confirmed;

alter table public.carrier_offers
  drop constraint if exists carrier_offers_trip_id_fkey,
  drop constraint if exists carrier_offers_trip_lane_pair,
  drop column if exists trip_id,
  drop column if exists pickup_stop_index,
  drop column if exists delivery_stop_index,
  drop column if exists groupage_compatibility_confirmed;

alter table public.shipments
  drop column if exists groupage_allowed,
  drop column if exists request_batch_id;
drop table if exists public.carrier_trips;

-- Normalize any old payment-pending rows before removing that state. The
-- production inventory had none, but this keeps a previously selected booking
-- valid if one is present when this migration runs.
update public.bookings set status = 'confirmed', updated_at = now()
where status = 'payment_pending';

update public.shipments as shipment
set status = 'accepted', updated_at = now()
where shipment.status = 'requested'
  and exists (
    select 1 from public.bookings as booking
    where booking.shipment_id = shipment.id and booking.status = 'confirmed'
  );

alter table public.bookings drop constraint if exists bookings_status_check;
alter table public.bookings
  add constraint bookings_status_check
  check (status in ('confirmed', 'in_transit', 'delivered'));

alter table public.shipments drop constraint if exists shipments_status_check;
alter table public.shipments
  add constraint shipments_status_check
  check (status in ('requested', 'accepted', 'in_transit', 'delivered'));

-- Keep legacy records visible while recording future cash settlement and
-- carrier commission independently from the shipper's cash amount.
alter table public.bookings
  add column if not exists siftli_commission_percent numeric(5, 2) not null default 8,
  add column if not exists siftli_commission_mad integer not null default 0,
  add column if not exists siftli_commission_status text not null default 'legacy',
  add column if not exists siftli_commission_received_at timestamptz,
  add column if not exists cash_due_from_shipper boolean not null default false;

alter table public.bookings
  add constraint bookings_siftli_commission_status_check
  check (siftli_commission_status in ('legacy', 'due', 'received'));

alter table public.bookings alter column cash_due_from_shipper set default true;

comment on column public.bookings.siftli_commission_mad is
  'Commission owed by the carrier to Siftli; it is separate from the cash price paid by the shipper.';
comment on column public.bookings.siftli_commission_status is
  'Manual tracking of whether the carrier has paid Siftli outside the platform.';
comment on column public.bookings.cash_due_from_shipper is
  'True when the shipper pays the carrier directly in cash for this booking.';

-- Old quotes/counter-offers are preserved as closed responses; the live model
-- has only the two final carrier decisions.
update public.carrier_offers set status = 'declined', updated_at = now()
where status in ('pending', 'countered');

alter table public.carrier_offers drop constraint if exists carrier_offers_status_check;
alter table public.carrier_offers
  add constraint carrier_offers_status_check
  check (status in ('accepted', 'declined'));

alter table public.carrier_offers
  drop constraint if exists carrier_offers_counter_price_mad_check,
  drop column if exists counter_price_mad;

-- Offer decisions must use the authenticated RPC, which rechecks compatibility
-- and locks the shipment so only one carrier can accept it.
drop policy if exists "Approved carriers can quote compatible shipments" on public.carrier_offers;
drop policy if exists "Approved carriers can quote compatible trip lanes" on public.carrier_offers;

-- Replace the pricing update RPC without the retired loading-cost field.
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

revoke all on function public.admin_update_pricing_parameters(jsonb) from public, anon;
grant execute on function public.admin_update_pricing_parameters(jsonb) to authenticated;

alter table public.pricing_parameters drop column if exists loading_cost_mad;

-- Only an administrator can record a carrier's separate commission payment.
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
  where id = p_booking_id and siftli_commission_status <> 'legacy';
  if not found then raise exception 'Booking not found'; end if;
end;
$$;

revoke all on function public.admin_update_carrier_commission(uuid, boolean) from public, anon;
grant execute on function public.admin_update_carrier_commission(uuid, boolean) to authenticated;

-- Update the admin status RPC so it cannot store a cancelled shipment.
create or replace function public.admin_update_shipment_status(
  p_shipment_id uuid,
  p_status text,
  p_details text default ''
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_booking public.bookings%rowtype;
begin
  if auth.uid() is null or p_status is null
     or p_status not in ('requested', 'accepted', 'in_transit', 'delivered')
     or not exists (select 1 from public.profiles where id = auth.uid() and role = 'admin') then
    raise exception 'Not permitted';
  end if;
  select * into v_booking from public.bookings where shipment_id = p_shipment_id for update;
  if v_booking.id is null and p_status <> 'requested' then
    raise exception 'A shipment needs a confirmed booking before it can enter this status';
  end if;
  if v_booking.id is not null and p_status = 'requested' then
    raise exception 'A confirmed booking cannot return to requested';
  end if;
  if p_status = 'accepted' and v_booking.status <> 'confirmed' then
    raise exception 'Only a confirmed booking can remain accepted';
  end if;
  if p_status = 'in_transit' and v_booking.status not in ('confirmed', 'in_transit') then
    raise exception 'A confirmed booking is required before transit';
  end if;
  if p_status = 'delivered' and v_booking.status not in ('in_transit', 'delivered') then
    raise exception 'The trip must be in transit before delivery';
  end if;
  update public.shipments set status = p_status, updated_at = now() where id = p_shipment_id;
  if not found then raise exception 'Shipment not found'; end if;
  if v_booking.id is not null then
    update public.bookings
    set status = case p_status when 'accepted' then 'confirmed' else p_status end,
        updated_at = now()
    where shipment_id = p_shipment_id;
  end if;
  insert into public.shipment_events (shipment_id, booking_id, actor_id, event_type, details)
  values (p_shipment_id, v_booking.id, auth.uid(), p_status, left(coalesce(p_details, ''), 1000));
end;
$$;

revoke all on function public.admin_update_shipment_status(uuid, text, text) from public, anon;
grant execute on function public.admin_update_shipment_status(uuid, text, text) to authenticated;

-- A successful carrier response creates the booking in the same transaction.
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
  v_booking_id uuid;
  v_commission_percent numeric(5, 2);
begin
  if auth.uid() is null or p_shipment_id is null or p_truck_id is null or p_accept is null then
    raise exception 'Not permitted';
  end if;

  select * into v_shipment from public.shipments where id = p_shipment_id for update;
  if not found or v_shipment.status <> 'requested' then
    raise exception 'Shipment is no longer available';
  end if;
  if v_shipment.indicative_price_mad is null or v_shipment.indicative_price_mad <= 0 then
    raise exception 'Shipment has no valid recommended price';
  end if;
  if not exists (
    select 1 from public.profiles as carrier
    where carrier.id = auth.uid() and carrier.role = 'carrier' and carrier.verification_status = 'approved'
  ) then raise exception 'Carrier is no longer verified'; end if;

  select * into v_truck from public.trucks
  where id = p_truck_id and carrier_id = auth.uid() for update;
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
    )) then raise exception 'Truck is not compatible with this shipment'; end if;
  if (v_shipment.target_carrier_id is not null and v_shipment.target_carrier_id <> auth.uid())
    or (v_shipment.target_truck_id is not null and v_shipment.target_truck_id <> p_truck_id) then
    raise exception 'Shipment is not available to this truck';
  end if;
  if exists (
    select 1 from public.bookings as booking
    join public.shipments as booked_shipment on booked_shipment.id = booking.shipment_id
    where booking.truck_id = p_truck_id
      and booking.status in ('confirmed', 'in_transit')
      and booked_shipment.pickup_date = v_shipment.pickup_date
  ) then raise exception 'This truck is already assigned to a booking on that date'; end if;
  if exists (select 1 from public.bookings where shipment_id = p_shipment_id) then
    raise exception 'Shipment already has a booking';
  end if;
  if exists (
    select 1 from public.carrier_offers
    where shipment_id = p_shipment_id and carrier_id = auth.uid()
  ) then raise exception 'You have already responded to this shipment'; end if;

  insert into public.carrier_offers (shipment_id, carrier_id, truck_id, offered_price_mad, note, status)
  values (
    p_shipment_id, auth.uid(), p_truck_id, v_shipment.indicative_price_mad,
    case when p_accept then '' else 'Carrier declined this fixed-price request.' end,
    case when p_accept then 'accepted' else 'declined' end
  ) returning id into v_offer_id;

  if p_accept then
    select platform_fee_percent into v_commission_percent
    from public.pricing_parameters where id = 1;
    v_commission_percent := coalesce(v_commission_percent, 8);

    insert into public.bookings (
      shipment_id, offer_id, shipper_id, carrier_id, truck_id, accepted_price_mad,
      siftli_commission_percent, siftli_commission_mad, siftli_commission_status,
      cash_due_from_shipper, status
    ) values (
      v_shipment.id, v_offer_id, v_shipment.shipper_id, auth.uid(), p_truck_id,
      v_shipment.indicative_price_mad, v_commission_percent,
      round(v_shipment.indicative_price_mad * v_commission_percent / 100.0)::integer,
      'due', true, 'confirmed'
    ) returning id into v_booking_id;

    update public.shipments set
      status = 'accepted',
      selected_truck_id = p_truck_id::text,
      selected_carrier_name = (select company_name from public.profiles where id = auth.uid()),
      selected_truck_label = v_truck.label,
      target_carrier_id = auth.uid(),
      target_truck_id = p_truck_id,
      updated_at = now()
    where id = v_shipment.id;

    update public.carrier_offers set status = 'declined', updated_at = now()
    where shipment_id = v_shipment.id and id <> v_offer_id;

    insert into public.shipment_events (shipment_id, booking_id, actor_id, event_type, details)
    values (
      v_shipment.id, v_booking_id, auth.uid(), 'booking_confirmed',
      'Carrier accepted the calculated fixed price. Shipper pays the carrier in cash; carrier commission is tracked separately.'
    );
  else
    insert into public.shipment_events (shipment_id, actor_id, event_type, details)
    values (v_shipment.id, auth.uid(), 'offer_declined', 'Carrier declined the calculated fixed price.');
  end if;

  return v_offer_id;
end;
$$;

revoke all on function public.carrier_respond_to_shipment(uuid, uuid, boolean) from public, anon;
grant execute on function public.carrier_respond_to_shipment(uuid, uuid, boolean) to authenticated;

-- Contact visibility remains limited to the booked parties.
create or replace function public.get_booking_party_contacts(p_booking_ids uuid[])
returns table (booking_id uuid, full_name text, company_name text, phone text)
language sql
stable
security definer
set search_path = ''
as $$
  select booking.id, contact.full_name, contact.company_name, contact.phone
  from public.bookings as booking
  join public.profiles as contact
    on contact.id = case
      when booking.shipper_id = auth.uid() then booking.carrier_id
      else booking.shipper_id
    end
  where booking.id = any(coalesce(p_booking_ids, array[]::uuid[]))
    and auth.uid() is not null
    and (booking.shipper_id = auth.uid() or booking.carrier_id = auth.uid())
    and booking.status in ('confirmed', 'in_transit', 'delivered');
$$;

revoke all on function public.get_booking_party_contacts(uuid[]) from public, anon;
grant execute on function public.get_booking_party_contacts(uuid[]) to authenticated;

-- A shipper can inspect the chosen carrier's documents after the booking is
-- made. A declined response does not expose private carrier files.
alter policy "Shippers can read documents from carriers on their offers"
  on public.carrier_documents
  using (
    exists (
      select 1 from public.carrier_offers as offer
      join public.shipments as shipment on shipment.id = offer.shipment_id
      where offer.carrier_id = carrier_documents.carrier_id
        and shipment.shipper_id = auth.uid()
        and offer.status = 'accepted'
        and (carrier_documents.truck_id is null or carrier_documents.truck_id = offer.truck_id)
    )
  );

alter policy "Shippers can download documents from carriers on their offers"
  on storage.objects
  using (
    bucket_id = 'carrier-documents'
    and exists (
      select 1
      from public.carrier_documents as document
      join public.carrier_offers as offer on offer.carrier_id = document.carrier_id
      join public.shipments as shipment on shipment.id = offer.shipment_id
      where document.storage_path = storage.objects.name
        and shipment.shipper_id = auth.uid()
        and offer.status = 'accepted'
        and (document.truck_id is null or document.truck_id = offer.truck_id)
    )
  );

commit;
