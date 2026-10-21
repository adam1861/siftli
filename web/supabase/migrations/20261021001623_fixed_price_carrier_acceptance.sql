-- Carrier responses are decisions on the shipper's calculated price.
-- The carrier can accept that fixed price (creating the booking) or decline.

drop function if exists public.respond_to_carrier_offer(uuid, text, integer);
drop function if exists public.respond_to_carrier_counter(uuid, boolean);

drop policy if exists "Approved carriers can quote compatible shipments" on public.carrier_offers;
revoke insert on table public.carrier_offers from authenticated;

-- Retire open legacy quotes and counter-offers as fixed-price decisions.
update public.carrier_offers as offer
set status = 'pending',
    offered_price_mad = shipment.indicative_price_mad,
    note = '',
    updated_at = now()
from public.shipments as shipment
where shipment.id = offer.shipment_id
  and offer.status in ('pending', 'countered');

alter table public.carrier_offers
  drop constraint if exists carrier_offers_status_check;
alter table public.carrier_offers
  add constraint carrier_offers_status_check
  check (status in ('pending', 'accepted', 'declined'));
alter table public.carrier_offers
  drop column if exists counter_price_mad;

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
  v_offer public.carrier_offers%rowtype;
  v_booking_id uuid;
  v_price integer;
  v_commission_percent numeric;
  v_has_offer boolean;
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
    where carrier.id = auth.uid()
      and carrier.role = 'carrier'
      and carrier.verification_status = 'approved'
  ) then
    raise exception 'Carrier is no longer verified';
  end if;
  select * into v_truck
  from public.trucks as truck
  where truck.id = p_truck_id and truck.carrier_id = auth.uid()
  for update;
  if not found then
    raise exception 'Truck does not belong to this carrier';
  end if;
  if not v_truck.is_available
    or v_truck.available_from > v_shipment.pickup_date
    or v_truck.capacity_tonnes < v_shipment.weight_tonnes
    or (v_shipment.vehicle_type <> 'Any compatible truck' and v_truck.vehicle_type <> v_shipment.vehicle_type)
    or lower(btrim(v_truck.home_city)) <> lower(btrim(v_shipment.origin))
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

  select * into v_offer
  from public.carrier_offers as offer
  where offer.shipment_id = p_shipment_id
    and offer.carrier_id = auth.uid()
  for update;
  v_has_offer := found;

  if v_has_offer and v_offer.status <> 'pending' then
    raise exception 'You have already responded to this shipment';
  end if;

  v_price := v_shipment.indicative_price_mad;
  if p_accept then
    if exists (
      select 1 from public.bookings as booking
      where booking.shipment_id = p_shipment_id and booking.status <> 'cancelled'
    ) then
      raise exception 'Another carrier already booked this shipment';
    end if;
    perform private.reserve_dedicated_truck(p_shipment_id, p_truck_id, auth.uid());

    select coalesce(parameters.platform_fee_percent, 8)
    into v_commission_percent
    from public.pricing_parameters as parameters
    where parameters.id = 1;
    v_commission_percent := coalesce(v_commission_percent, 8);
  end if;

  if v_has_offer then
    update public.carrier_offers as offer
    set truck_id = p_truck_id,
        offered_price_mad = v_price,
        note = '',
        status = case when p_accept then 'accepted' else 'declined' end,
        updated_at = now()
    where offer.id = v_offer.id
    returning * into v_offer;
  else
    insert into public.carrier_offers (
      shipment_id, carrier_id, truck_id, offered_price_mad, note, status
    ) values (
      p_shipment_id, auth.uid(), p_truck_id, v_price, '',
      case when p_accept then 'accepted' else 'declined' end
    ) returning * into v_offer;
  end if;

  if not p_accept then
    insert into public.shipment_events (shipment_id, actor_id, event_type, details)
    values (p_shipment_id, auth.uid(), 'offer_declined', 'Carrier declined the fixed recommended price.');
    return null;
  end if;

  insert into public.bookings (
    shipment_id, offer_id, shipper_id, carrier_id, truck_id, accepted_price_mad,
    siftli_commission_percent, siftli_commission_mad, siftli_commission_status, status
  ) values (
    p_shipment_id, v_offer.id, v_shipment.shipper_id, auth.uid(), p_truck_id, v_price,
    v_commission_percent, round(v_price * v_commission_percent / 100.0)::integer, 'due', 'confirmed'
  ) returning id into v_booking_id;

  update public.shipments as shipment
  set status = 'accepted',
      selected_truck_id = p_truck_id::text,
      target_truck_id = p_truck_id,
      target_carrier_id = auth.uid(),
      selected_carrier_name = (select carrier.company_name from public.profiles as carrier where carrier.id = auth.uid()),
      selected_truck_label = (select truck.label from public.trucks as truck where truck.id = p_truck_id),
      updated_at = now()
  where shipment.id = p_shipment_id;

  update public.carrier_offers as offer
  set status = 'declined', updated_at = now()
  where offer.shipment_id = p_shipment_id
    and offer.id <> v_offer.id
    and offer.status = 'pending';

  insert into public.shipment_events (shipment_id, booking_id, actor_id, event_type, details)
  values (
    p_shipment_id,
    v_booking_id,
    auth.uid(),
    'booking_confirmed',
    'Carrier accepted the fixed recommended price; shipper pays the carrier in cash and the carrier owes Siftli commission.'
  );
  return v_booking_id;
end;
$$;

revoke all on function public.carrier_respond_to_shipment(uuid, uuid, boolean) from public, anon;
grant execute on function public.carrier_respond_to_shipment(uuid, uuid, boolean) to authenticated;

comment on column public.carrier_offers.offered_price_mad is
  'Fixed recommended shipment price; carrier responses cannot set or negotiate a different amount.';
