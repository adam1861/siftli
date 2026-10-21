begin;

-- New bookings record the gross amount paid by the shipper to the carrier.
-- The carrier's commission is part of that amount and is remitted to Siftli
-- periodically, so derive it as the gross total minus the carrier's net share.
alter table public.bookings
  add column if not exists siftli_commission_included_in_total boolean not null default false;

comment on column public.bookings.siftli_commission_included_in_total is
  'True when the shipper cash total includes the Siftli commission that the carrier later remits. Existing bookings retain their original settlement model.';

comment on column public.bookings.siftli_commission_mad is
  'Commission included in the shipper-to-carrier cash total and owed by the carrier to Siftli for periodic remittance.';

create or replace function public.derive_booking_commission_from_total()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_rate numeric(5, 2);
  v_carrier_net_mad integer;
begin
  v_rate := greatest(coalesce(new.siftli_commission_percent, 0), 0);
  if new.accepted_price_mad is null or new.accepted_price_mad <= 0 then
    raise exception 'Booking total must be positive';
  end if;

  if v_rate = 0 then
    new.siftli_commission_mad := 0;
  else
    v_carrier_net_mad := round(new.accepted_price_mad::numeric * 100 / (100 + v_rate))::integer;
    new.siftli_commission_mad := greatest(new.accepted_price_mad - v_carrier_net_mad, 0);
  end if;
  new.siftli_commission_included_in_total := true;
  return new;
end;
$$;

revoke all on function public.derive_booking_commission_from_total() from public, anon, authenticated;

drop trigger if exists bookings_derive_commission_on_insert on public.bookings;
create trigger bookings_derive_commission_on_insert
before insert on public.bookings
for each row execute function public.derive_booking_commission_from_total();

drop trigger if exists bookings_derive_commission_on_price_update on public.bookings;
create trigger bookings_derive_commission_on_price_update
before update of accepted_price_mad, siftli_commission_percent on public.bookings
for each row execute function public.derive_booking_commission_from_total();

commit;
