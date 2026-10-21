begin;

-- Freeze the commission rate and amount used to produce each new fixed-price
-- shipment so later pricing-setting changes cannot alter an accepted quote.
alter table public.shipments
  add column if not exists siftli_commission_percent numeric(5, 2),
  add column if not exists siftli_commission_mad integer;

comment on column public.shipments.siftli_commission_percent is
  'Commission rate used when indicative_price_mad was calculated; null for older requests.';

comment on column public.shipments.siftli_commission_mad is
  'Exact Siftli commission included in indicative_price_mad when the request was created.';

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
  if not found then
    raise exception 'Booking shipment was not found';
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
