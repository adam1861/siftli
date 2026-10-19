create table public.booking_payments (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null references public.bookings (id) on delete cascade,
  external_id text not null unique,
  provider_session_id text unique,
  checkout_url text,
  amount_mad integer not null check (amount_mad > 0),
  status text not null default 'creating' check (status in ('creating', 'pending', 'paid', 'failed', 'expired')),
  expires_at timestamptz,
  paid_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index booking_payments_booking_created_idx
  on public.booking_payments (booking_id, created_at desc);
create unique index booking_payments_one_active_per_booking_idx
  on public.booking_payments (booking_id)
  where status in ('creating', 'pending');

alter table public.booking_payments enable row level security;
revoke all on table public.booking_payments from public, anon, authenticated;
grant select on table public.booking_payments to authenticated;
grant all on table public.booking_payments to service_role;

create policy "Shippers and admins can read booking payment status"
  on public.booking_payments for select to authenticated
  using (
    exists (
      select 1 from public.bookings as booking
      where booking.id = booking_payments.booking_id
        and booking.shipper_id = (select auth.uid())
    )
    or exists (
      select 1 from public.profiles as actor
      where actor.id = (select auth.uid()) and actor.role = 'admin'
    )
  );

create table public.charipay_webhook_events (
  event_id text primary key,
  event_type text not null check (event_type in ('payment.succeeded', 'payment.failed')),
  payment_id uuid not null references public.booking_payments (id) on delete cascade,
  received_at timestamptz not null default now()
);

alter table public.charipay_webhook_events enable row level security;
revoke all on table public.charipay_webhook_events from public, anon, authenticated;
grant all on table public.charipay_webhook_events to service_role;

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
begin
  if p_event_id is null or length(p_event_id) < 1 or length(p_event_id) > 200
     or p_event_type not in ('payment.succeeded', 'payment.failed')
     or p_payment_id is null then
    raise exception 'Invalid ChariPay event';
  end if;

  insert into public.charipay_webhook_events (event_id, event_type, payment_id)
    values (p_event_id, p_event_type, p_payment_id)
    on conflict (event_id) do nothing;
  if not found then return 'duplicate'; end if;

  select * into v_payment from public.booking_payments where id = p_payment_id for update;
  if not found then raise exception 'Payment attempt not found'; end if;

  if p_event_type = 'payment.succeeded' then
    update public.booking_payments
      set status = 'paid', paid_at = coalesce(paid_at, now()), updated_at = now()
      where id = p_payment_id;
  elsif v_payment.status in ('creating', 'pending') then
    update public.booking_payments
      set status = 'failed', updated_at = now()
      where id = p_payment_id;
  end if;

  return 'processed';
end;
$$;

revoke execute on function public.apply_charipay_payment_event(text, text, uuid) from public, anon, authenticated;
grant execute on function public.apply_charipay_payment_event(text, text, uuid) to service_role;
