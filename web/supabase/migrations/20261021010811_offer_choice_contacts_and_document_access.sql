-- Keep carrier quotes and counter-offers available. A carrier's fixed-price
-- response is an offer for the shipper to choose, not an automatic booking.

alter policy "Shippers can read documents from carriers on their offers"
  on public.carrier_documents
  using (
    exists (
      select 1
      from public.carrier_offers as offer
      join public.shipments as shipment on shipment.id = offer.shipment_id
      where offer.carrier_id = carrier_documents.carrier_id
        and shipment.shipper_id = (select auth.uid())
        and offer.status in ('pending', 'countered', 'accepted')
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
        and shipment.shipper_id = (select auth.uid())
        and offer.status in ('pending', 'countered', 'accepted')
        and (document.truck_id is null or document.truck_id = offer.truck_id)
    )
  );

-- Return only the other party's name and phone once an offer has been chosen
-- (including while the shipper is completing payment). Do not expose the full
-- profile row through the client.
drop policy if exists "Booking participants can read each other's contact profiles"
  on public.profiles;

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
      when booking.shipper_id = (select auth.uid()) then booking.carrier_id
      else booking.shipper_id
    end
  where booking.id = any(coalesce(p_booking_ids, array[]::uuid[]))
    and (select auth.uid()) is not null
    and (booking.shipper_id = (select auth.uid()) or booking.carrier_id = (select auth.uid()))
    and booking.status in ('payment_pending', 'confirmed', 'in_transit', 'delivered');
$$;

revoke all on function public.get_booking_party_contacts(uuid[]) from public, anon;
grant execute on function public.get_booking_party_contacts(uuid[]) to authenticated;

-- The shipper refreshes as carrier offers arrive, and both parties refresh
-- when the selected booking changes status. RLS still limits visible rows.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (
       select 1 from pg_publication_tables
       where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'carrier_offers'
     ) then
    execute 'alter publication supabase_realtime add table public.carrier_offers';
  end if;
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (
       select 1 from pg_publication_tables
       where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'bookings'
     ) then
    execute 'alter publication supabase_realtime add table public.bookings';
  end if;
end
$$;

-- A carrier can either send a price or submit the Siftli recommended price.
-- Both remain open offers until the shipper chooses one; booking creation and
-- truck reservation happen in the existing shipper offer-selection RPC.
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
  v_existing_offer public.carrier_offers%rowtype;
begin
  if auth.uid() is null or p_shipment_id is null or p_truck_id is null or p_accept is null then
    raise exception 'Not permitted';
  end if;

  select * into v_shipment
  from public.shipments as shipment
  where shipment.id = p_shipment_id
  for update;
  if not found or v_shipment.status <> 'requested' then
    raise exception 'Shipment is no longer available';
  end if;
  if v_shipment.indicative_price_mad is null or v_shipment.indicative_price_mad <= 0 then
    raise exception 'Shipment has no valid recommended price';
  end if;
  if not exists (
    select 1 from public.profiles as carrier
    where carrier.id = (select auth.uid())
      and carrier.role = 'carrier'
      and carrier.verification_status = 'approved'
  ) then
    raise exception 'Carrier is no longer verified';
  end if;

  select * into v_truck
  from public.trucks as truck
  where truck.id = p_truck_id and truck.carrier_id = (select auth.uid())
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
  if (v_shipment.target_carrier_id is not null and v_shipment.target_carrier_id <> (select auth.uid()))
    or (v_shipment.target_truck_id is not null and v_shipment.target_truck_id <> p_truck_id) then
    raise exception 'Shipment is not available to this truck';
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
  if exists (
    select 1 from public.bookings as booking
    where booking.shipment_id = p_shipment_id
      and booking.status in ('confirmed', 'in_transit', 'delivered')
  ) then
    raise exception 'Shipment already has a booking';
  end if;

  select * into v_existing_offer
  from public.carrier_offers as offer
  where offer.shipment_id = p_shipment_id and offer.carrier_id = (select auth.uid())
  for update;
  if found then raise exception 'You have already responded to this shipment'; end if;

  insert into public.carrier_offers (
    shipment_id, carrier_id, truck_id, offered_price_mad, note, status
  ) values (
    p_shipment_id, (select auth.uid()), p_truck_id, v_shipment.indicative_price_mad,
    case when p_accept then '' else 'Carrier declined this shipment request.' end,
    case when p_accept then 'pending' else 'declined' end
  ) returning id into v_offer_id;

  insert into public.shipment_events (shipment_id, actor_id, event_type, details)
  values (
    p_shipment_id,
    (select auth.uid()),
    case when p_accept then 'offer_submitted' else 'offer_declined' end,
    case when p_accept
      then 'Carrier submitted an offer at the recommended price; the shipper can compare and choose it.'
      else 'Carrier declined the shipment request.'
    end
  );
  return v_offer_id;
end;
$$;

revoke all on function public.carrier_respond_to_shipment(uuid, uuid, boolean) from public, anon;
grant execute on function public.carrier_respond_to_shipment(uuid, uuid, boolean) to authenticated;

create or replace function public.remove_unbooked_shipment(p_shipment_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or p_shipment_id is null
     or not exists (
       select 1 from public.profiles as actor
       where actor.id = (select auth.uid()) and actor.role = 'shipper'
     ) then
    raise exception 'Not permitted';
  end if;

  delete from public.shipments as shipment
  where shipment.id = p_shipment_id
    and shipment.shipper_id = (select auth.uid())
    and shipment.status = 'requested'
    and not exists (
      select 1 from public.bookings as booking
      where booking.shipment_id = shipment.id
    );
  if not found then raise exception 'Only an open shipment request without a booking can be removed'; end if;
end;
$$;

revoke all on function public.remove_unbooked_shipment(uuid) from public, anon;
grant execute on function public.remove_unbooked_shipment(uuid) to authenticated;

