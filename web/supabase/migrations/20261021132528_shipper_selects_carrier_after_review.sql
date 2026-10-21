begin;

-- A carrier acceptance is a fixed-price response for the shipper to review,
-- not a reservation. Only the shipper's later selection creates a booking.
alter table public.carrier_offers drop constraint if exists carrier_offers_status_check;
alter table public.carrier_offers
  add constraint carrier_offers_status_check
  check (status in ('pending', 'accepted', 'declined'));

alter table public.bookings
  add column if not exists shipper_documents_verified_at timestamptz;
comment on column public.bookings.shipper_documents_verified_at is
  'When the shipper confirmed reviewing the carrier, driver and truck documents before booking.';

-- Shippers can inspect company, driver and truck documents after a carrier
-- accepts the fixed price, while the request is still awaiting their choice.
alter policy "Shippers can read documents from carriers on their offers"
  on public.carrier_documents
  using (
    exists (
      select 1
      from public.carrier_offers as offer
      join public.shipments as shipment on shipment.id = offer.shipment_id
      where offer.carrier_id = carrier_documents.carrier_id
        and shipment.shipper_id = (select auth.uid())
        and offer.status in ('pending', 'accepted')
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
        and offer.status in ('pending', 'accepted')
        and (document.truck_id is null or document.truck_id = offer.truck_id)
    )
  );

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
      and booked_shipment.pickup_date = v_shipment.pickup_date
  ) then
    raise exception 'This truck is already assigned to a booking on that date';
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

revoke all on function public.carrier_respond_to_shipment(uuid, uuid, boolean) from public, anon;
grant execute on function public.carrier_respond_to_shipment(uuid, uuid, boolean) to authenticated;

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
      and booked_shipment.pickup_date = v_shipment.pickup_date
  ) then
    raise exception 'The selected truck is already assigned to a booking on that date';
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

revoke all on function public.shipper_select_carrier_offer(uuid, boolean) from public, anon;
grant execute on function public.shipper_select_carrier_offer(uuid, boolean) to authenticated;

commit;
