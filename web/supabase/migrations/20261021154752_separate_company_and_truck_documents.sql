begin;

-- Keep the assigned driver identity with the specific vehicle.  A driver's
-- identity files are stored against that same truck in carrier_documents.
alter table public.trucks
  add column driver_name text not null default '',
  add column driver_phone text not null default '';

grant insert (driver_name, driver_phone) on public.trucks to authenticated;
grant update (driver_name, driver_phone) on public.trucks to authenticated;

-- Approval of the carrier account now depends only on company-level files.
create or replace function private.carrier_document_requirements_complete(p_carrier_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select
    not exists (
      select 1
      from (values
        ('company_registration', 'rc'),
        ('company_registration', 'ice'),
        ('company_registration', 'if'),
        ('transport_license', 'transport_permit'),
        ('insurance', 'professional_liability'),
        ('insurance', 'goods_cover_under_1m_mad'),
        ('other', 'cnss_certificate')
      ) as required(document_type, document_detail)
      where not exists (
        select 1
        from public.carrier_documents as document
        where document.carrier_id = p_carrier_id
          and document.truck_id is null
          and document.document_type = required.document_type
          and document.document_detail = required.document_detail
          and document.review_status = 'approved'
      )
    )
    and exists (
      select 1
      from public.carrier_documents as document
      where document.carrier_id = p_carrier_id
        and document.truck_id is null
        and document.document_type = 'other'
        and document.document_detail = 'recent_kbis'
        and document.review_status = 'approved'
        and document.document_issued_at >= (current_date - interval '3 months')::date
        and document.document_issued_at <= current_date
    );
$$;
revoke all on function private.carrier_document_requirements_complete(uuid) from public, anon, authenticated;

create or replace function private.truck_document_requirements_complete(p_truck_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.trucks as truck
    join public.profiles as carrier on carrier.id = truck.carrier_id
    where truck.id = p_truck_id
      and carrier.role = 'carrier'
      and carrier.verification_status = 'approved'
      and length(btrim(truck.driver_name)) between 2 and 120
      and length(btrim(truck.driver_phone)) between 7 and 30
      and private.carrier_document_requirements_complete(truck.carrier_id)
      and not exists (
        select 1
        from (values
          ('vehicle_registration', 'registration_card'),
          ('technical_visit', 'technical_inspection'),
          ('other', 'truck_photo_front'),
          ('other', 'truck_photo_back'),
          ('other', 'truck_photo_left'),
          ('other', 'truck_photo_right'),
          ('other', 'gps_proof')
        ) as required(document_type, document_detail)
        where not exists (
          select 1
          from public.carrier_documents as document
          where document.carrier_id = truck.carrier_id
            and document.truck_id = truck.id
            and document.document_type = required.document_type
            and document.document_detail = required.document_detail
            and document.review_status = 'approved'
        )
      )
      and (
        truck.vehicle_type <> 'Refrigerated'
        or exists (
          select 1
          from public.carrier_documents as document
          where document.carrier_id = truck.carrier_id
            and document.truck_id = truck.id
            and document.document_type = 'technical_visit'
            and document.document_detail = 'atp_certificate'
            and document.review_status = 'approved'
        )
      )
      and not exists (
        select 1
        from (values ('cin'), ('driving_license')) as required(document_detail)
        where not exists (
          select 1
          from public.carrier_documents as document
          where document.carrier_id = truck.carrier_id
            and document.truck_id = truck.id
            and document.document_type = 'driver_documents'
            and document.document_detail = required.document_detail
            and lower(btrim(document.driver_name)) = lower(btrim(truck.driver_name))
            and document.review_status = 'approved'
        )
      )
  );
$$;
revoke all on function private.truck_document_requirements_complete(uuid) from public;
grant execute on function private.truck_document_requirements_complete(uuid) to anon, authenticated;

create or replace function private.current_carrier_can_add_truck()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles as carrier
    where carrier.id = (select auth.uid())
      and carrier.role = 'carrier'
      and carrier.verification_status = 'approved'
      and private.carrier_document_requirements_complete(carrier.id)
  );
$$;
revoke all on function private.current_carrier_can_add_truck() from public, anon;
grant execute on function private.current_carrier_can_add_truck() to authenticated;

-- The admin approval action approves the company dossier only.  Vehicle and
-- driver files are reviewed independently and gate each truck's eligibility.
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
  if p_status = 'approved' and not private.carrier_document_requirements_complete(p_carrier_id) then
    raise exception 'Company documents are incomplete or still awaiting approval';
  end if;
  update public.profiles set verification_status = p_status, updated_at = now()
    where id = p_carrier_id and role = 'carrier';
  if not found then raise exception 'Carrier not found'; end if;
end;
$$;

-- New driver documents must be linked to the truck whose assigned driver they
-- identify.  NOT VALID preserves old uploads, which do not satisfy eligibility.
alter table public.carrier_documents
  add constraint carrier_driver_documents_require_truck_check
  check (document_type <> 'driver_documents' or truck_id is not null) not valid;

drop policy if exists "Carriers can manage their own trucks" on public.trucks;
create policy "Carriers can read their own trucks"
  on public.trucks for select to authenticated
  using (carrier_id = (select auth.uid()));
create policy "Approved carriers with approved company files can add trucks"
  on public.trucks for insert to authenticated
  with check (
    carrier_id = (select auth.uid())
    and length(btrim(driver_name)) between 2 and 120
    and length(btrim(driver_phone)) between 7 and 30
    and (select private.current_carrier_can_add_truck())
  );
create policy "Carriers can update their own trucks"
  on public.trucks for update to authenticated
  using (carrier_id = (select auth.uid()))
  with check (carrier_id = (select auth.uid()));
create policy "Carriers can delete their own trucks"
  on public.trucks for delete to authenticated
  using (carrier_id = (select auth.uid()));

drop policy if exists "Visitors can see available trucks from approved carriers" on public.trucks;
create policy "Visitors can see eligible trucks from approved carriers"
  on public.trucks for select to anon, authenticated
  using (
    is_available
    and private.truck_document_requirements_complete(id)
  );

drop policy if exists "Carriers can submit their own documents" on public.carrier_documents;
create policy "Carriers can submit company or assigned truck documents"
  on public.carrier_documents for insert to authenticated
  with check (
    carrier_id = (select auth.uid())
    and exists (
      select 1 from public.profiles as carrier
      where carrier.id = (select auth.uid()) and carrier.role = 'carrier'
    )
    and (
      (
        truck_id is null
        and (
          document_type in ('company_registration', 'transport_license', 'insurance')
          or (document_type = 'other' and document_detail in ('recent_kbis', 'cnss_certificate'))
        )
        and driver_name = ''
      )
      or exists (
        select 1 from public.trucks as truck
        where truck.id = carrier_documents.truck_id
          and truck.carrier_id = (select auth.uid())
          and (
            document_type in ('vehicle_registration', 'technical_visit')
            or (document_type = 'driver_documents'
              and lower(btrim(driver_name)) = lower(btrim(truck.driver_name)))
            or (document_type = 'other' and document_detail in (
              'truck_photo_front', 'truck_photo_back', 'truck_photo_left', 'truck_photo_right', 'gps_proof'
            ))
          )
      )
    )
  );

create or replace function private.guard_carrier_offer_truck_documents()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = 'pending' and not private.truck_document_requirements_complete(new.truck_id) then
    raise exception 'Truck and driver documents are incomplete or still awaiting approval';
  end if;
  return new;
end;
$$;
revoke all on function private.guard_carrier_offer_truck_documents() from public, anon, authenticated;

drop trigger if exists carrier_offers_require_eligible_truck on public.carrier_offers;
create trigger carrier_offers_require_eligible_truck
  before insert or update of status, truck_id on public.carrier_offers
  for each row execute function private.guard_carrier_offer_truck_documents();

comment on column public.trucks.driver_name is 'Full name of the driver assigned to this truck.';
comment on column public.trucks.driver_phone is 'Contact phone for the driver assigned to this truck.';
comment on function private.truck_document_requirements_complete(uuid) is
  'True only when the carrier account and this truck’s vehicle and assigned driver documents are approved.';

commit;
