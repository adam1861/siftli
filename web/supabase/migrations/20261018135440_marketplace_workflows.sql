-- Functional carrier, shipper and operations workflows for the Siftli MVP.
-- All user-facing data stays behind RLS; privileged workflow changes use
-- narrowly scoped RPCs that verify the caller's persisted profile role.

alter table public.profiles
  add column if not exists phone text not null default '',
  add column if not exists verification_status text not null default 'not_required'
    check (verification_status in ('not_required', 'pending', 'approved', 'rejected'));

create or replace function private.create_profile_for_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_role text;
begin
  -- Only customer and carrier self-registration is permitted. Admin accounts
  -- must be promoted by a project owner in the database.
  v_role := case
    when new.raw_user_meta_data ->> 'account_role' = 'carrier' then 'carrier'
    else 'shipper'
  end;

  insert into public.profiles (id, full_name, company_name, role, verification_status)
  values (
    new.id,
    coalesce(nullif(trim(new.raw_user_meta_data ->> 'full_name'), ''), ''),
    coalesce(nullif(trim(new.raw_user_meta_data ->> 'company_name'), ''), ''),
    v_role,
    case when v_role = 'carrier' then 'pending' else 'not_required' end
  );
  return new;
end;
$$;

revoke all on function private.create_profile_for_new_user() from public, anon, authenticated, service_role;
grant update (phone) on public.profiles to authenticated;
grant select (id, company_name, role, verification_status) on public.profiles to anon;

-- Avoid recursive RLS checks when a policy needs the caller's role.
create or replace function private.current_profile_role()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select profile.role from public.profiles as profile where profile.id = (select auth.uid())
$$;
revoke all on function private.current_profile_role() from public, service_role;
grant usage on schema private to anon, authenticated;
grant execute on function private.current_profile_role() to anon, authenticated;

create policy "Public can view approved carrier directory entries"
  on public.profiles for select to anon, authenticated
  using (role = 'carrier' and verification_status = 'approved');

create policy "Admins can review all profiles"
  on public.profiles for select to authenticated
  using (private.current_profile_role() = 'admin');

create table public.trucks (
  id uuid primary key default gen_random_uuid(),
  carrier_id uuid not null references public.profiles (id) on delete cascade,
  label text not null check (length(btrim(label)) between 2 and 100),
  vehicle_type text not null check (vehicle_type in ('Flatbed', 'Curtainsider', 'Box truck', 'Refrigerated')),
  capacity_tonnes numeric(7, 2) not null check (capacity_tonnes > 0 and capacity_tonnes <= 100),
  home_city text not null check (length(btrim(home_city)) between 2 and 100),
  destination_cities text[] not null default '{}',
  cargo_types text[] not null default array['General cargo']::text[],
  available_from date not null default current_date,
  is_available boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index trucks_carrier_available_idx on public.trucks (carrier_id, is_available);
create index trucks_city_capacity_idx on public.trucks (lower(home_city), capacity_tonnes) where is_available;
alter table public.trucks enable row level security;
revoke all on table public.trucks from public, anon, authenticated;
grant select on table public.trucks to anon, authenticated;
grant insert (carrier_id, label, vehicle_type, capacity_tonnes, home_city, destination_cities, cargo_types, available_from, is_available)
  on public.trucks to authenticated;
grant update (label, vehicle_type, capacity_tonnes, home_city, destination_cities, cargo_types, available_from, is_available)
  on public.trucks to authenticated;
grant delete on table public.trucks to authenticated;

create policy "Visitors can see available trucks from approved carriers"
  on public.trucks for select to anon, authenticated
  using (
    is_available
    and exists (
      select 1 from public.profiles as carrier
      where carrier.id = trucks.carrier_id
        and carrier.role = 'carrier'
        and carrier.verification_status = 'approved'
    )
  );

create policy "Carriers can manage their own trucks"
  on public.trucks for all to authenticated
  using (
    carrier_id = (select auth.uid())
    and exists (
      select 1 from public.profiles as carrier
      where carrier.id = (select auth.uid()) and carrier.role = 'carrier'
    )
  )
  with check (
    carrier_id = (select auth.uid())
    and exists (
      select 1 from public.profiles as carrier
      where carrier.id = (select auth.uid()) and carrier.role = 'carrier'
    )
  );

create policy "Admins can inspect all trucks"
  on public.trucks for select to authenticated
  using (private.current_profile_role() = 'admin');

alter table public.shipments
  alter column selected_truck_id drop not null,
  alter column selected_carrier_name drop not null,
  alter column selected_truck_label drop not null,
  add column target_carrier_id uuid references public.profiles (id) on delete set null,
  add column target_truck_id uuid references public.trucks (id) on delete set null,
  add column distance_km integer check (distance_km is null or distance_km > 0);

alter table public.shipments drop constraint if exists shipments_status_check;
alter table public.shipments add constraint shipments_status_check
  check (status in ('requested', 'accepted', 'in_transit', 'delivered', 'cancelled'));

drop policy if exists "Shippers can read their own shipments and admins can review all" on public.shipments;
create policy "Participants and admins can read shipments"
  on public.shipments for select to authenticated
  using (
    shipper_id = (select auth.uid())
    or exists (
      select 1 from public.profiles as actor
      where actor.id = (select auth.uid())
        and actor.role = 'admin'
    )
    or (
      status = 'requested'
      and (target_carrier_id is null or target_carrier_id = (select auth.uid()))
      and exists (
        select 1 from public.profiles as carrier
        where carrier.id = (select auth.uid())
          and carrier.role = 'carrier'
          and carrier.verification_status = 'approved'
      )
    )
  );

create policy "Shippers can create matching requests"
  on public.shipments for insert to authenticated
  with check (
    shipper_id = (select auth.uid())
    and status = 'requested'
    and pickup_date >= current_date
    and exists (
      select 1 from public.profiles as actor
      where actor.id = (select auth.uid()) and actor.role = 'shipper'
    )
    and (
      (target_truck_id is null and target_carrier_id is null)
      or exists (
        select 1 from public.trucks as truck
        join public.profiles as carrier on carrier.id = truck.carrier_id
        where truck.id = target_truck_id
          and truck.carrier_id = target_carrier_id
          and truck.is_available
          and truck.available_from <= public.shipments.pickup_date
          and truck.capacity_tonnes >= public.shipments.weight_tonnes
          and (public.shipments.vehicle_type = 'Any compatible truck' or truck.vehicle_type = public.shipments.vehicle_type)
          and lower(btrim(truck.home_city)) = lower(btrim(public.shipments.origin))
          and (cardinality(truck.cargo_types) = 0 or exists (
            select 1 from unnest(truck.cargo_types) as cargo(value)
            where lower(btrim(cargo.value)) = lower(btrim(public.shipments.cargo_type)) or lower(btrim(cargo.value)) = 'general cargo'
          ))
          and (cardinality(truck.destination_cities) = 0 or exists (
            select 1 from unnest(truck.destination_cities) as destination(value)
            where lower(btrim(destination.value)) = lower(btrim(public.shipments.destination))
          ))
          and carrier.role = 'carrier'
          and carrier.verification_status = 'approved'
      )
    )
  );

create policy "Admins can update shipments"
  on public.shipments for update to authenticated
  using (
    exists (select 1 from public.profiles as actor where actor.id = (select auth.uid()) and actor.role = 'admin')
  )
  with check (
    exists (select 1 from public.profiles as actor where actor.id = (select auth.uid()) and actor.role = 'admin')
  );
grant update on table public.shipments to authenticated;

create table public.carrier_offers (
  id uuid primary key default gen_random_uuid(),
  shipment_id uuid not null references public.shipments (id) on delete cascade,
  carrier_id uuid not null references public.profiles (id) on delete cascade,
  truck_id uuid not null references public.trucks (id) on delete restrict,
  offered_price_mad integer not null check (offered_price_mad > 0),
  counter_price_mad integer check (counter_price_mad is null or counter_price_mad > 0),
  note text not null default '' check (length(note) <= 1000),
  status text not null default 'pending' check (status in ('pending', 'countered', 'accepted', 'declined')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (shipment_id, carrier_id)
);

create index carrier_offers_shipment_idx on public.carrier_offers (shipment_id, status);
create index carrier_offers_carrier_idx on public.carrier_offers (carrier_id, created_at desc);
alter table public.carrier_offers enable row level security;
revoke all on table public.carrier_offers from public, anon, authenticated;
grant select, insert on table public.carrier_offers to authenticated;

create policy "Shippers carriers and admins can read offers"
  on public.carrier_offers for select to authenticated
  using (
    carrier_id = (select auth.uid())
    or exists (
      select 1 from public.shipments as shipment
      where shipment.id = carrier_offers.shipment_id
        and shipment.shipper_id = (select auth.uid())
    )
    or exists (
      select 1 from public.profiles as actor
      where actor.id = (select auth.uid()) and actor.role = 'admin'
    )
  );

create policy "Approved carriers can quote compatible shipments"
  on public.carrier_offers for insert to authenticated
  with check (
    carrier_id = (select auth.uid())
    and status = 'pending'
    and counter_price_mad is null
    and exists (
      select 1
      from public.profiles as carrier
      join public.trucks as truck on truck.carrier_id = carrier.id
      join public.shipments as shipment on shipment.id = carrier_offers.shipment_id
      where carrier.id = (select auth.uid())
        and carrier.role = 'carrier'
        and carrier.verification_status = 'approved'
        and truck.id = carrier_offers.truck_id
        and truck.is_available
        and truck.available_from <= shipment.pickup_date
        and truck.capacity_tonnes >= shipment.weight_tonnes
        and lower(btrim(truck.home_city)) = lower(btrim(shipment.origin))
        and (cardinality(truck.destination_cities) = 0 or exists (
          select 1 from unnest(truck.destination_cities) as destination(value)
          where lower(btrim(destination.value)) = lower(btrim(shipment.destination))
        ))
        and (shipment.vehicle_type = 'Any compatible truck' or truck.vehicle_type = shipment.vehicle_type)
        and (cardinality(truck.cargo_types) = 0 or exists (
          select 1 from unnest(truck.cargo_types) as cargo(value)
          where lower(btrim(cargo.value)) = lower(btrim(shipment.cargo_type)) or lower(btrim(cargo.value)) = 'general cargo'
        ))
        and shipment.status = 'requested'
        and (shipment.target_carrier_id is null or shipment.target_carrier_id = (select auth.uid()))
        and (shipment.target_truck_id is null or shipment.target_truck_id = truck.id)
    )
  );

create table public.bookings (
  id uuid primary key default gen_random_uuid(),
  shipment_id uuid not null unique references public.shipments (id) on delete cascade,
  offer_id uuid not null unique references public.carrier_offers (id) on delete restrict,
  shipper_id uuid not null references public.profiles (id) on delete cascade,
  carrier_id uuid not null references public.profiles (id) on delete cascade,
  truck_id uuid not null references public.trucks (id) on delete restrict,
  accepted_price_mad integer not null check (accepted_price_mad > 0),
  status text not null default 'confirmed' check (status in ('confirmed', 'in_transit', 'delivered', 'cancelled')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index bookings_carrier_status_idx on public.bookings (carrier_id, status, created_at desc);
create index bookings_shipper_status_idx on public.bookings (shipper_id, status, created_at desc);
alter table public.bookings enable row level security;
revoke all on table public.bookings from public, anon, authenticated;
grant select on table public.bookings to authenticated;
create policy "Booking participants and admins can read bookings"
  on public.bookings for select to authenticated
  using (
    shipper_id = (select auth.uid())
    or carrier_id = (select auth.uid())
    or exists (select 1 from public.profiles as actor where actor.id = (select auth.uid()) and actor.role = 'admin')
  );

create table public.shipment_events (
  id bigint generated always as identity primary key,
  shipment_id uuid not null references public.shipments (id) on delete cascade,
  booking_id uuid references public.bookings (id) on delete set null,
  actor_id uuid references public.profiles (id) on delete set null,
  event_type text not null,
  details text not null default '',
  created_at timestamptz not null default now()
);
create index shipment_events_shipment_idx on public.shipment_events (shipment_id, created_at desc);
alter table public.shipment_events enable row level security;
revoke all on table public.shipment_events from public, anon, authenticated;
grant select on table public.shipment_events to authenticated;
create policy "Shipment participants and admins can read events"
  on public.shipment_events for select to authenticated
  using (
    exists (
      select 1 from public.shipments as shipment
      where shipment.id = shipment_events.shipment_id
        and (shipment.shipper_id = (select auth.uid()) or shipment.target_carrier_id = (select auth.uid()))
    )
    or exists (
      select 1 from public.bookings as booking
      where booking.shipment_id = shipment_events.shipment_id
        and (booking.shipper_id = (select auth.uid()) or booking.carrier_id = (select auth.uid()))
    )
    or exists (select 1 from public.profiles as actor where actor.id = (select auth.uid()) and actor.role = 'admin')
  );

create table public.carrier_documents (
  id uuid primary key default gen_random_uuid(),
  carrier_id uuid not null references public.profiles (id) on delete cascade,
  document_type text not null check (document_type in ('company_registration', 'insurance', 'transport_license', 'vehicle_registration', 'other')),
  storage_path text not null unique,
  review_status text not null default 'pending' check (review_status in ('pending', 'approved', 'rejected')),
  review_notes text not null default '',
  reviewed_by uuid references public.profiles (id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now()
);
create index carrier_documents_status_idx on public.carrier_documents (review_status, created_at);
alter table public.carrier_documents enable row level security;
revoke all on table public.carrier_documents from public, anon, authenticated;
grant select, insert on table public.carrier_documents to authenticated;
create policy "Carriers can read and submit their own documents"
  on public.carrier_documents for select to authenticated
  using (carrier_id = (select auth.uid()));
create policy "Admins can read all carrier documents"
  on public.carrier_documents for select to authenticated
  using (exists (select 1 from public.profiles as actor where actor.id = (select auth.uid()) and actor.role = 'admin'));
create policy "Carriers can submit their own documents"
  on public.carrier_documents for insert to authenticated
  with check (
    carrier_id = (select auth.uid())
    and exists (select 1 from public.profiles as carrier where carrier.id = (select auth.uid()) and carrier.role = 'carrier')
  );

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('carrier-documents', 'carrier-documents', false, 15728640, array['application/pdf', 'image/jpeg', 'image/png'])
on conflict (id) do update set public = false, file_size_limit = 15728640,
  allowed_mime_types = array['application/pdf', 'image/jpeg', 'image/png'];

create table public.pricing_parameters (
  id integer primary key default 1 check (id = 1),
  diesel_price_mad numeric(8, 2) not null default 12.00 check (diesel_price_mad between 1 and 100),
  flatbed_consumption_l_per_100km numeric(6, 2) not null default 32 check (flatbed_consumption_l_per_100km between 5 and 100),
  curtainsider_consumption_l_per_100km numeric(6, 2) not null default 31 check (curtainsider_consumption_l_per_100km between 5 and 100),
  box_truck_consumption_l_per_100km numeric(6, 2) not null default 28 check (box_truck_consumption_l_per_100km between 5 and 100),
  refrigerated_consumption_l_per_100km numeric(6, 2) not null default 34 check (refrigerated_consumption_l_per_100km between 5 and 100),
  driver_cost_per_hour_mad numeric(8, 2) not null default 45 check (driver_cost_per_hour_mad between 1 and 1000),
  vehicle_cost_per_km_mad numeric(8, 2) not null default 3.50 check (vehicle_cost_per_km_mad between 0.1 and 100),
  toll_reserve_per_km_mad numeric(8, 2) not null default 1.30 check (toll_reserve_per_km_mad between 0 and 100),
  loading_cost_mad numeric(8, 2) not null default 250 check (loading_cost_mad between 0 and 100000),
  carrier_margin_percent numeric(5, 2) not null default 20 check (carrier_margin_percent between 0 and 70),
  platform_fee_percent numeric(5, 2) not null default 8 check (platform_fee_percent between 0 and 40),
  road_distance_factor numeric(5, 3) not null default 1.28 check (road_distance_factor between 1 and 2),
  average_speed_kmh numeric(5, 2) not null default 55 check (average_speed_kmh between 10 and 120),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles (id) on delete set null
);
insert into public.pricing_parameters (id) values (1) on conflict (id) do nothing;
alter table public.pricing_parameters enable row level security;
revoke all on table public.pricing_parameters from public, anon, authenticated;
grant select on table public.pricing_parameters to anon, authenticated;
create policy "Pricing inputs are readable for estimates"
  on public.pricing_parameters for select to anon, authenticated using (id = 1);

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
  select * into v_offer from public.carrier_offers where id = p_offer_id for update;
  if not found then raise exception 'Offer not found'; end if;
  select * into v_shipment from public.shipments where id = v_offer.shipment_id for update;
  if v_shipment.shipper_id <> auth.uid() then raise exception 'Not permitted'; end if;
  if v_offer.status <> 'pending' or v_shipment.status <> 'requested' then raise exception 'Offer is no longer available'; end if;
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

  v_price := v_offer.offered_price_mad;
  update public.carrier_offers set status = 'accepted', updated_at = now() where id = p_offer_id;
  update public.carrier_offers set status = 'declined', updated_at = now()
    where shipment_id = v_shipment.id and id <> p_offer_id and status in ('pending', 'countered');
  insert into public.bookings (shipment_id, offer_id, shipper_id, carrier_id, truck_id, accepted_price_mad)
    values (v_shipment.id, v_offer.id, v_shipment.shipper_id, v_offer.carrier_id, v_offer.truck_id, v_price)
    returning id into v_booking_id;
  update public.shipments set status = 'accepted', selected_truck_id = v_offer.truck_id::text,
    target_truck_id = v_offer.truck_id, target_carrier_id = v_offer.carrier_id,
    selected_carrier_name = (select company_name from public.profiles where id = v_offer.carrier_id),
    selected_truck_label = (select label from public.trucks where id = v_offer.truck_id),
    indicative_price_mad = v_price, updated_at = now()
    where id = v_shipment.id;
  insert into public.shipment_events (shipment_id, booking_id, actor_id, event_type, details)
    values (v_shipment.id, v_booking_id, auth.uid(), 'booking_confirmed', 'Carrier offer accepted');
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
  select * into v_offer from public.carrier_offers where id = p_offer_id for update;
  if not found then raise exception 'Offer not found'; end if;
  if v_offer.carrier_id <> auth.uid() or v_offer.status <> 'countered' then raise exception 'Not permitted'; end if;
  if not exists (
    select 1 from public.profiles as carrier
    where carrier.id = auth.uid() and carrier.role = 'carrier' and carrier.verification_status = 'approved'
  ) then raise exception 'Carrier is no longer verified'; end if;
  select * into v_shipment from public.shipments where id = v_offer.shipment_id for update;
  if v_shipment.status <> 'requested' then raise exception 'Shipment is no longer available'; end if;
  if not p_accept then
    update public.carrier_offers set status = 'declined', updated_at = now() where id = p_offer_id;
    return null;
  end if;
  update public.carrier_offers set status = 'accepted', updated_at = now() where id = p_offer_id;
  update public.carrier_offers set status = 'declined', updated_at = now()
    where shipment_id = v_shipment.id and id <> p_offer_id and status in ('pending', 'countered');
  insert into public.bookings (shipment_id, offer_id, shipper_id, carrier_id, truck_id, accepted_price_mad)
    values (v_shipment.id, v_offer.id, v_shipment.shipper_id, v_offer.carrier_id, v_offer.truck_id, v_offer.counter_price_mad)
    returning id into v_booking_id;
  update public.shipments set status = 'accepted', selected_truck_id = v_offer.truck_id::text,
    target_truck_id = v_offer.truck_id, target_carrier_id = v_offer.carrier_id,
    selected_carrier_name = (select company_name from public.profiles where id = v_offer.carrier_id),
    selected_truck_label = (select label from public.trucks where id = v_offer.truck_id),
    indicative_price_mad = v_offer.counter_price_mad, updated_at = now()
    where id = v_shipment.id;
  insert into public.shipment_events (shipment_id, booking_id, actor_id, event_type, details)
    values (v_shipment.id, v_booking_id, auth.uid(), 'booking_confirmed', 'Carrier accepted shipper counter-offer');
  return v_booking_id;
end;
$$;

create or replace function public.update_booking_status(p_booking_id uuid, p_status text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_booking public.bookings%rowtype;
begin
  if auth.uid() is null or p_status is null or p_status not in ('in_transit', 'delivered') then raise exception 'Not permitted'; end if;
  select * into v_booking from public.bookings where id = p_booking_id for update;
  if not found or v_booking.carrier_id <> auth.uid() then raise exception 'Not permitted'; end if;
  if (p_status = 'in_transit' and v_booking.status <> 'confirmed')
     or (p_status = 'delivered' and v_booking.status <> 'in_transit') then
    raise exception 'Invalid status transition';
  end if;
  update public.bookings set status = p_status, updated_at = now() where id = p_booking_id;
  update public.shipments set status = p_status, updated_at = now() where id = v_booking.shipment_id;
  insert into public.shipment_events (shipment_id, booking_id, actor_id, event_type, details)
    values (v_booking.shipment_id, p_booking_id, auth.uid(), p_status, 'Carrier updated trip status');
end;
$$;

create or replace function public.admin_review_carrier(p_carrier_id uuid, p_status text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or p_status is null or p_status not in ('pending', 'approved', 'rejected')
     or not exists (select 1 from public.profiles where id = auth.uid() and role = 'admin') then
    raise exception 'Not permitted';
  end if;
  update public.profiles set verification_status = p_status, updated_at = now()
    where id = p_carrier_id and role = 'carrier';
  if not found then raise exception 'Carrier not found'; end if;
end;
$$;

create or replace function public.admin_review_carrier_document(p_document_id uuid, p_status text, p_notes text default '')
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or p_status is null or p_status not in ('pending', 'approved', 'rejected')
     or not exists (select 1 from public.profiles where id = auth.uid() and role = 'admin') then
    raise exception 'Not permitted';
  end if;
  update public.carrier_documents set review_status = p_status, review_notes = left(coalesce(p_notes, ''), 1000),
    reviewed_by = auth.uid(), reviewed_at = now()
    where id = p_document_id;
  if not found then raise exception 'Document not found'; end if;
end;
$$;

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
    flatbed_consumption_l_per_100km = (p_parameters ->> 'flatbed_consumption_l_per_100km')::numeric,
    curtainsider_consumption_l_per_100km = (p_parameters ->> 'curtainsider_consumption_l_per_100km')::numeric,
    box_truck_consumption_l_per_100km = (p_parameters ->> 'box_truck_consumption_l_per_100km')::numeric,
    refrigerated_consumption_l_per_100km = (p_parameters ->> 'refrigerated_consumption_l_per_100km')::numeric,
    driver_cost_per_hour_mad = (p_parameters ->> 'driver_cost_per_hour_mad')::numeric,
    vehicle_cost_per_km_mad = (p_parameters ->> 'vehicle_cost_per_km_mad')::numeric,
    toll_reserve_per_km_mad = (p_parameters ->> 'toll_reserve_per_km_mad')::numeric,
    loading_cost_mad = (p_parameters ->> 'loading_cost_mad')::numeric,
    carrier_margin_percent = (p_parameters ->> 'carrier_margin_percent')::numeric,
    platform_fee_percent = (p_parameters ->> 'platform_fee_percent')::numeric,
    road_distance_factor = (p_parameters ->> 'road_distance_factor')::numeric,
    average_speed_kmh = (p_parameters ->> 'average_speed_kmh')::numeric,
    updated_at = now(), updated_by = auth.uid()
    where id = 1;
end;
$$;

create or replace function public.admin_update_shipment_status(p_shipment_id uuid, p_status text, p_details text default '')
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_booking public.bookings%rowtype;
begin
  if auth.uid() is null or p_status is null or p_status not in ('requested', 'accepted', 'in_transit', 'delivered', 'cancelled')
     or not exists (select 1 from public.profiles where id = auth.uid() and role = 'admin') then
    raise exception 'Not permitted';
  end if;
  select * into v_booking from public.bookings where shipment_id = p_shipment_id for update;
  if v_booking.id is null and p_status not in ('requested', 'cancelled') then
    raise exception 'A shipment needs a confirmed offer before it can enter this status';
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
    update public.bookings set status = case p_status when 'accepted' then 'confirmed' else p_status end, updated_at = now()
      where shipment_id = p_shipment_id returning * into v_booking;
  end if;
  insert into public.shipment_events (shipment_id, booking_id, actor_id, event_type, details)
    values (p_shipment_id, v_booking.id, auth.uid(), p_status, left(coalesce(p_details, ''), 1000));
end;
$$;

do $$
declare
  v_function text;
begin
  foreach v_function in array array[
    'public.respond_to_carrier_offer(uuid,text,integer)',
    'public.respond_to_carrier_counter(uuid,boolean)',
    'public.update_booking_status(uuid,text)',
    'public.admin_review_carrier(uuid,text)',
    'public.admin_review_carrier_document(uuid,text,text)',
    'public.admin_update_pricing_parameters(jsonb)',
    'public.admin_update_shipment_status(uuid,text,text)'
  ] loop
    execute format('revoke all on function %s from public, anon', v_function);
    execute format('grant execute on function %s to authenticated', v_function);
  end loop;
end;
$$;

create or replace function private.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create trigger trucks_set_updated_at before update on public.trucks
  for each row execute function private.set_updated_at();
create trigger carrier_offers_set_updated_at before update on public.carrier_offers
  for each row execute function private.set_updated_at();
create trigger bookings_set_updated_at before update on public.bookings
  for each row execute function private.set_updated_at();
