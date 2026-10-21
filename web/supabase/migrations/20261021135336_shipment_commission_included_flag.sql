begin;

-- Preserve the earlier cash model for existing requests, while marking new
-- requests whose fixed shipper price already includes Siftli's commission.
alter table public.shipments
  add column if not exists siftli_commission_included_in_price boolean not null default false;

comment on column public.shipments.siftli_commission_included_in_price is
  'True when indicative_price_mad is the total cash amount paid by the shipper, including the Siftli commission.';

create or replace function public.derive_booking_commission_from_total()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_rate numeric(5, 2);
  v_carrier_net_mad integer;
  v_commission_included boolean;
begin
  v_rate := greatest(coalesce(new.siftli_commission_percent, 0), 0);
  if new.accepted_price_mad is null or new.accepted_price_mad <= 0 then
    raise exception 'Booking total must be positive';
  end if;

  select coalesce(shipment.siftli_commission_included_in_price, false)
  into v_commission_included
  from public.shipments as shipment
  where shipment.id = new.shipment_id;
  if not found then
    raise exception 'Booking shipment was not found';
  end if;

  if v_rate = 0 then
    new.siftli_commission_mad := 0;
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
