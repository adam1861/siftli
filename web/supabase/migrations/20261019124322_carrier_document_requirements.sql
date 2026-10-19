-- Expand carrier verification documents into reviewable, per-file requirements.
alter table public.carrier_documents
  drop constraint carrier_documents_document_type_check;

alter table public.carrier_documents
  add constraint carrier_documents_document_type_check check (
    document_type in (
      'company_registration',
      'transport_license',
      'vehicle_registration',
      'insurance',
      'driver_documents',
      'technical_visit',
      'other'
    )
  );

alter table public.carrier_documents
  add column document_detail text not null default '',
  add column truck_id uuid references public.trucks (id) on delete set null,
  add column driver_name text not null default '',
  add column document_issued_at date;

alter table public.carrier_documents
  add constraint carrier_documents_document_detail_check check (
    length(document_detail) <= 80
    and (
      document_detail = ''
      or (document_type = 'company_registration' and document_detail in ('rc', 'ice', 'if'))
      or (document_type = 'transport_license' and document_detail = 'transport_permit')
      or (document_type = 'insurance' and document_detail in ('professional_liability', 'goods_cover_under_1m_mad'))
      or (document_type = 'vehicle_registration' and document_detail = 'registration_card')
      or (document_type = 'driver_documents' and document_detail in ('cin', 'driving_license'))
      or (document_type = 'technical_visit' and document_detail in ('technical_inspection', 'atp_certificate'))
      or (document_type = 'other' and document_detail in (
        'truck_photo_front', 'truck_photo_back', 'truck_photo_left', 'truck_photo_right',
        'gps_proof', 'recent_kbis', 'cnss_certificate'
      ))
    )
  );

alter table public.carrier_documents
  add constraint carrier_documents_document_context_check check (
    length(driver_name) <= 120
    and (
      document_detail = ''
      or (
        document_type in ('vehicle_registration', 'technical_visit')
        and truck_id is not null
      )
      or (
        document_type = 'other'
        and document_detail in ('truck_photo_front', 'truck_photo_back', 'truck_photo_left', 'truck_photo_right', 'gps_proof')
        and truck_id is not null
      )
      or (
        document_type = 'driver_documents'
        and length(btrim(driver_name)) between 2 and 120
      )
      or (
        document_type not in ('vehicle_registration', 'technical_visit', 'driver_documents')
        and not (document_type = 'other' and document_detail in ('truck_photo_front', 'truck_photo_back', 'truck_photo_left', 'truck_photo_right', 'gps_proof'))
        and driver_name = ''
      )
    )
  );

create index carrier_documents_truck_idx on public.carrier_documents (truck_id, document_type, document_detail);
create index carrier_documents_driver_idx on public.carrier_documents (carrier_id, lower(btrim(driver_name)))
  where document_type = 'driver_documents';

drop policy "Carriers can submit their own documents" on public.carrier_documents;
create policy "Carriers can submit their own documents"
  on public.carrier_documents for insert to authenticated
  with check (
    carrier_id = (select auth.uid())
    and exists (
      select 1 from public.profiles as carrier
      where carrier.id = (select auth.uid()) and carrier.role = 'carrier'
    )
    and (
      truck_id is null
      or exists (
        select 1 from public.trucks as truck
        where truck.id = carrier_documents.truck_id
          and truck.carrier_id = (select auth.uid())
      )
    )
  );

create or replace function private.carrier_document_requirements_complete(p_carrier_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select
    exists (
      select 1 from public.trucks as truck where truck.carrier_id = p_carrier_id
    )
    and not exists (
      select 1
      from (values
        ('company_registration', 'rc'),
        ('company_registration', 'ice'),
        ('company_registration', 'if'),
        ('transport_license', 'transport_permit'),
        ('insurance', 'professional_liability'),
        ('insurance', 'goods_cover_under_1m_mad'),
        ('other', 'recent_kbis'),
        ('other', 'cnss_certificate')
      ) as required(document_type, document_detail)
      where not exists (
        select 1 from public.carrier_documents as document
        where document.carrier_id = p_carrier_id
          and document.document_type = required.document_type
          and document.document_detail = required.document_detail
          and document.review_status = 'approved'
          and (required.document_detail <> 'recent_kbis'
            or (document.document_issued_at >= (current_date - interval '3 months')::date
              and document.document_issued_at <= current_date))
      )
    )
    and not exists (
      select 1
      from public.trucks as truck
      cross join (values
        ('vehicle_registration', 'registration_card'),
        ('technical_visit', 'technical_inspection'),
        ('other', 'truck_photo_front'),
        ('other', 'truck_photo_back'),
        ('other', 'truck_photo_left'),
        ('other', 'truck_photo_right'),
        ('other', 'gps_proof')
      ) as required(document_type, document_detail)
      where truck.carrier_id = p_carrier_id
        and not exists (
          select 1 from public.carrier_documents as document
          where document.carrier_id = p_carrier_id
            and document.truck_id = truck.id
            and document.document_type = required.document_type
            and document.document_detail = required.document_detail
            and document.review_status = 'approved'
        )
    )
    and not exists (
      select 1 from public.trucks as truck
      where truck.carrier_id = p_carrier_id
        and truck.vehicle_type = 'Refrigerated'
        and not exists (
          select 1 from public.carrier_documents as document
          where document.carrier_id = p_carrier_id
            and document.truck_id = truck.id
            and document.document_type = 'technical_visit'
            and document.document_detail = 'atp_certificate'
            and document.review_status = 'approved'
        )
    )
    and exists (
      select 1 from public.carrier_documents as document
      where document.carrier_id = p_carrier_id
        and document.document_type = 'driver_documents'
        and length(btrim(document.driver_name)) > 0
    )
    and not exists (
      select 1
      from (
        select distinct lower(btrim(document.driver_name)) as driver_name
        from public.carrier_documents as document
        where document.carrier_id = p_carrier_id
          and document.document_type = 'driver_documents'
          and length(btrim(document.driver_name)) > 0
      ) as driver
      cross join (values ('cin'), ('driving_license')) as required(document_detail)
      where not exists (
        select 1 from public.carrier_documents as document
        where document.carrier_id = p_carrier_id
          and document.document_type = 'driver_documents'
          and lower(btrim(document.driver_name)) = driver.driver_name
          and document.document_detail = required.document_detail
          and document.review_status = 'approved'
      )
    );
$$;
revoke all on function private.carrier_document_requirements_complete(uuid) from public, anon, authenticated;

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
    raise exception 'Carrier documents are incomplete or still awaiting approval';
  end if;
  update public.profiles set verification_status = p_status, updated_at = now()
    where id = p_carrier_id and role = 'carrier';
  if not found then raise exception 'Carrier not found'; end if;
end;
$$;
