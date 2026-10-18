-- Siftli MVP: real shipper accounts, private shipment requests, and carrier documents.

create schema if not exists private;
revoke all on schema private from public;

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  full_name text not null default '',
  company_name text not null default '',
  role text not null default 'shipper'
    check (role in ('shipper', 'carrier', 'admin')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.profiles enable row level security;

revoke all on table public.profiles from public, anon, authenticated;
grant select on table public.profiles to authenticated;
grant update (full_name, company_name) on table public.profiles to authenticated;

create policy "Users can read their own profile"
  on public.profiles
  for select
  to authenticated
  using ((select auth.uid()) = id);

create policy "Users can update their own profile"
  on public.profiles
  for update
  to authenticated
  using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id);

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

revoke all on function private.set_updated_at() from public, anon, authenticated, service_role;

create trigger profiles_set_updated_at
  before update on public.profiles
  for each row execute function private.set_updated_at();

create or replace function private.create_profile_for_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, full_name, company_name)
  values (
    new.id,
    coalesce(nullif(trim(new.raw_user_meta_data ->> 'full_name'), ''), ''),
    coalesce(nullif(trim(new.raw_user_meta_data ->> 'company_name'), ''), '')
  );
  return new;
end;
$$;

revoke all on function private.create_profile_for_new_user() from public, anon, authenticated, service_role;

create trigger on_auth_user_created_create_profile
  after insert on auth.users
  for each row execute function private.create_profile_for_new_user();

create table public.shipments (
  id uuid primary key default gen_random_uuid(),
  shipper_id uuid not null default auth.uid()
    references public.profiles (id) on delete cascade,
  origin text not null,
  destination text not null,
  pickup_latitude double precision,
  pickup_longitude double precision,
  cargo_type text not null,
  pickup_date date not null,
  weight_tonnes numeric(7, 2) not null
    check (weight_tonnes > 0 and weight_tonnes <= 100),
  vehicle_type text not null,
  selected_truck_id text not null,
  selected_carrier_name text not null,
  selected_truck_label text not null,
  indicative_price_mad integer not null check (indicative_price_mad > 0),
  status text not null default 'requested'
    check (status in ('requested', 'accepted', 'in_transit', 'delivered', 'cancelled')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint shipments_distinct_route check (lower(btrim(origin)) <> lower(btrim(destination))),
  constraint shipments_valid_pickup_coordinates check (
    (pickup_latitude is null and pickup_longitude is null)
    or (
      pickup_latitude between -90 and 90
      and pickup_longitude between -180 and 180
    )
  )
);

create index shipments_shipper_created_at_idx
  on public.shipments (shipper_id, created_at desc);

alter table public.shipments enable row level security;

revoke all on table public.shipments from public, anon, authenticated;
grant select, insert on table public.shipments to authenticated;

create policy "Shippers can read their own shipments and admins can review all"
  on public.shipments
  for select
  to authenticated
  using (
    shipper_id = (select auth.uid())
    or exists (
      select 1
      from public.profiles as profile
      where profile.id = (select auth.uid())
        and profile.role = 'admin'
    )
  );

create policy "Shippers can create their own shipment requests"
  on public.shipments
  for insert
  to authenticated
  with check (
    shipper_id = (select auth.uid())
    and exists (
      select 1
      from public.profiles as profile
      where profile.id = (select auth.uid())
        and profile.role = 'shipper'
    )
  );

-- Create a private Storage bucket named carrier-documents in the Supabase Dashboard.
-- These policies scope documents to a carrier's own user-id folder; admins can review them.
create policy "Carriers can upload documents into their own folder"
  on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id = 'carrier-documents'
    and (storage.foldername(name))[1] = (select auth.uid()::text)
    and exists (
      select 1
      from public.profiles as profile
      where profile.id = (select auth.uid())
        and profile.role = 'carrier'
    )
  );

create policy "Carriers and admins can read carrier documents"
  on storage.objects
  for select
  to authenticated
  using (
    bucket_id = 'carrier-documents'
    and (
      (storage.foldername(name))[1] = (select auth.uid()::text)
      or exists (
        select 1
        from public.profiles as profile
        where profile.id = (select auth.uid())
          and profile.role = 'admin'
      )
    )
  );

create policy "Carriers can update their own documents"
  on storage.objects
  for update
  to authenticated
  using (
    bucket_id = 'carrier-documents'
    and (storage.foldername(name))[1] = (select auth.uid()::text)
    and exists (
      select 1
      from public.profiles as profile
      where profile.id = (select auth.uid())
        and profile.role = 'carrier'
    )
  )
  with check (
    bucket_id = 'carrier-documents'
    and (storage.foldername(name))[1] = (select auth.uid()::text)
    and exists (
      select 1
      from public.profiles as profile
      where profile.id = (select auth.uid())
        and profile.role = 'carrier'
    )
  );

create policy "Carriers and admins can delete carrier documents"
  on storage.objects
  for delete
  to authenticated
  using (
    bucket_id = 'carrier-documents'
    and (
      (storage.foldername(name))[1] = (select auth.uid()::text)
      or exists (
        select 1
        from public.profiles as profile
        where profile.id = (select auth.uid())
          and profile.role = 'admin'
      )
    )
  );
