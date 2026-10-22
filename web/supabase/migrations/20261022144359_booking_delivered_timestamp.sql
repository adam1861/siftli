begin;

alter table public.bookings
  add column delivered_at timestamptz;

update public.bookings as booking
set delivered_at = coalesce(
  (
    select max(delivery_event.created_at)
    from public.shipment_events as delivery_event
    where delivery_event.booking_id = booking.id
      and delivery_event.event_type = 'delivered'
  ),
  booking.updated_at
)
where booking.status = 'delivered';

comment on column public.bookings.delivered_at is
  'Timestamp when the carrier marked this booking delivered; used for earnings reporting.';

create index bookings_carrier_delivered_at_idx
  on public.bookings (carrier_id, delivered_at desc)
  where status = 'delivered';

create or replace function public.set_booking_delivered_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.status = 'delivered' then
    if tg_op = 'INSERT' then
      new.delivered_at := coalesce(new.delivered_at, now());
    elsif old.status is distinct from 'delivered' then
      new.delivered_at := coalesce(new.delivered_at, now());
    elsif new.delivered_at is null then
      new.delivered_at := now();
    end if;
  else
    new.delivered_at := null;
  end if;
  return new;
end;
$$;

revoke all on function public.set_booking_delivered_at() from public, anon, authenticated, service_role;

create trigger bookings_set_delivered_at
  before insert or update of status, delivered_at on public.bookings
  for each row execute function public.set_booking_delivered_at();

commit;
