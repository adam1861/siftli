-- Keep a shipment open while its shipper has selected an offer but has not paid.
-- Only a successful ChariPay webhook commits the shipment and closes competing offers.

alter table public.bookings drop constraint if exists bookings_shipment_id_key;
alter table public.bookings drop constraint if exists bookings_offer_id_key;
alter table public.bookings drop constraint if exists bookings_status_check;
alter table public.bookings add constraint bookings_status_check
  check (status in ('payment_pending', 'confirmed', 'in_transit', 'delivered', 'cancelled'));

create unique index bookings_one_active_per_shipment_idx
  on public.bookings (shipment_id)
  where status <> 'cancelled';
create unique index bookings_one_active_per_offer_idx
  on public.bookings (offer_id)
  where status <> 'cancelled';

-- Serialize payment-session creation with a shipper changing the selected offer.
create or replace function public.create_booking_payment_attempt(
  p_booking_id uuid,
  p_payment_id uuid,
  p_external_id text,
  p_amount_mad integer
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_booking public.bookings%rowtype;
begin
  if auth.role() <> 'service_role'
     or p_booking_id is null or p_payment_id is null
     or p_external_id is null or length(p_external_id) < 1 or length(p_external_id) > 200
     or p_amount_mad is null or p_amount_mad <= 0 then
    raise exception 'Invalid payment attempt';
  end if;
  select * into v_booking from public.bookings where id = p_booking_id for update;
  if not found or v_booking.status not in ('payment_pending', 'confirmed') then
    raise exception 'Booking is not available for payment';
  end if;
  if v_booking.accepted_price_mad <> p_amount_mad then raise exception 'Payment amount does not match the booking'; end if;
  insert into public.booking_payments (id, booking_id, external_id, amount_mad, status)
    values (p_payment_id, v_booking.id, p_external_id, p_amount_mad, 'creating');
end;
$$;

create or replace function public.respond_to_carrier_offer(p_offer_id uuid, p_action text, p_counter_price_mad integer default null)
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
  v_price := v_offer.offered_price_mad;
  update public.carrier_offers set status = 'accepted', updated_at = now() where id = p_offer_id;
  insert into public.bookings (shipment_id, offer_id, shipper_id, carrier_id, truck_id, accepted_price_mad, status)
    values (v_shipment.id, v_offer.id, v_shipment.shipper_id, v_offer.carrier_id, v_offer.truck_id, v_price, 'payment_pending')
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
  update public.carrier_offers set status = 'accepted', updated_at = now() where id = p_offer_id;
  insert into public.bookings (shipment_id, offer_id, shipper_id, carrier_id, truck_id, accepted_price_mad, status)
    values (v_shipment.id, v_offer.id, v_shipment.shipper_id, v_offer.carrier_id, v_offer.truck_id, v_offer.counter_price_mad, 'payment_pending')
    returning id into v_booking_id;
  insert into public.shipment_events (shipment_id, booking_id, actor_id, event_type, details)
    values (v_shipment.id, v_booking_id, auth.uid(), 'offer_selected', 'Carrier accepted shipper counter-offer; awaiting ChariPay payment');
  return v_booking_id;
end;
$$;

create or replace function public.cancel_booking_selection(p_booking_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_booking public.bookings%rowtype;
  v_shipment public.shipments%rowtype;
begin
  if auth.uid() is null then raise exception 'Not permitted'; end if;
  select * into v_booking from public.bookings where id = p_booking_id for update;
  if not found or v_booking.shipper_id <> auth.uid() or v_booking.status <> 'payment_pending' then
    raise exception 'This offer selection cannot be changed';
  end if;
  select * into v_shipment from public.shipments where id = v_booking.shipment_id for update;
  if not found or v_shipment.status <> 'requested' then raise exception 'Shipment is no longer open'; end if;
  if exists (
    select 1 from public.booking_payments as payment
    where payment.booking_id = v_booking.id
      and payment.status in ('creating', 'pending')
      and (payment.status = 'creating' or payment.expires_at is null or payment.expires_at > now())
  ) then
    raise exception 'Finish or wait for the active ChariPay payment session before changing the selected offer';
  end if;

  update public.bookings set status = 'cancelled', updated_at = now() where id = v_booking.id;
  update public.carrier_offers
    set status = case when counter_price_mad is null then 'pending' else 'countered' end, updated_at = now()
    where id = v_booking.offer_id and status = 'accepted';
  insert into public.shipment_events (shipment_id, booking_id, actor_id, event_type, details)
    values (v_booking.shipment_id, v_booking.id, auth.uid(), 'offer_selection_cancelled', 'Shipper changed the selected offer');
end;
$$;

create or replace function public.apply_charipay_payment_event(
  p_event_id text,
  p_event_type text,
  p_payment_id uuid
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_payment public.booking_payments%rowtype;
  v_booking public.bookings%rowtype;
  v_shipment public.shipments%rowtype;
begin
  if p_event_id is null or length(p_event_id) < 1 or length(p_event_id) > 200
     or p_event_type not in ('payment.succeeded', 'payment.failed')
     or p_payment_id is null then
    raise exception 'Invalid ChariPay event';
  end if;

  select * into v_payment from public.booking_payments where id = p_payment_id for update;
  if not found then raise exception 'Payment attempt not found'; end if;
  select * into v_booking from public.bookings where id = v_payment.booking_id for update;
  if not found then raise exception 'Booking not found'; end if;
  select * into v_shipment from public.shipments where id = v_booking.shipment_id for update;
  if not found then raise exception 'Shipment not found'; end if;

  insert into public.charipay_webhook_events (event_id, event_type, payment_id)
    values (p_event_id, p_event_type, p_payment_id)
    on conflict (event_id) do nothing;
  if not found then return 'duplicate'; end if;

  if p_event_type = 'payment.succeeded' then
    if v_payment.status = 'paid' then return 'already_paid'; end if;
    if v_booking.status = 'payment_pending' and v_shipment.status = 'requested' then
      update public.bookings set status = 'confirmed', updated_at = now() where id = v_booking.id;
      update public.shipments set status = 'accepted', selected_truck_id = v_booking.truck_id::text,
        target_truck_id = v_booking.truck_id, target_carrier_id = v_booking.carrier_id,
        selected_carrier_name = (select company_name from public.profiles where id = v_booking.carrier_id),
        selected_truck_label = (select label from public.trucks where id = v_booking.truck_id),
        indicative_price_mad = v_booking.accepted_price_mad, updated_at = now()
        where id = v_shipment.id;
      update public.carrier_offers
        set status = 'declined', updated_at = now()
        where shipment_id = v_shipment.id and id <> v_booking.offer_id and status in ('pending', 'countered');
      insert into public.shipment_events (shipment_id, booking_id, actor_id, event_type, details)
        values (v_shipment.id, v_booking.id, null, 'booking_confirmed', 'ChariPay payment confirmed; shipment assigned to carrier');
    elsif not (v_booking.status = 'confirmed' and v_shipment.status in ('accepted', 'in_transit', 'delivered')) then
      raise exception 'Booking is no longer available to complete payment';
    end if;
    update public.booking_payments
      set status = 'paid', paid_at = coalesce(paid_at, now()), updated_at = now()
      where id = p_payment_id;
  elsif v_payment.status in ('creating', 'pending') then
    update public.booking_payments set status = 'failed', updated_at = now() where id = p_payment_id;
  end if;
  return 'processed';
end;
$$;

revoke execute on function public.cancel_booking_selection(uuid) from public, anon;
grant execute on function public.cancel_booking_selection(uuid) to authenticated;
revoke execute on function public.create_booking_payment_attempt(uuid, uuid, text, integer) from public, anon, authenticated;
grant execute on function public.create_booking_payment_attempt(uuid, uuid, text, integer) to service_role;
revoke execute on function public.apply_charipay_payment_event(text, text, uuid) from public, anon, authenticated;
grant execute on function public.apply_charipay_payment_event(text, text, uuid) to service_role;
