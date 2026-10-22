-- Siftli demo fixtures, version 2.
-- Re-runnable: only deterministic rows in this file's UUID namespaces are
-- inserted or updated. Existing user requests, accounts and other data remain.
-- Uses the three existing test roles: Adam Lachkar (shipper), Atlas Transport
-- Demo (carrier), and Demo Admin (admin). No auth users are created.
--
-- The carrier-document paths intentionally begin with demo-seed/. The app
-- opens these as clearly marked fictional previews when no private file exists.
-- They are not real identity, insurance, registration or permit documents.

begin;

do $seed$
declare
  v_shipper uuid;
  v_carrier uuid;
  v_admin uuid;
  v_commission_percent numeric(5,2);
  v_truck_bache uuid := '9eed0000-0000-4000-8000-000000000001';
  v_truck_frigo uuid := '9eed0000-0000-4000-8000-000000000002';
  v_truck_container uuid := '9eed0000-0000-4000-8000-000000000003';
  v_truck_citerne uuid := '9eed0000-0000-4000-8000-000000000004';
  v_truck_pending uuid := '9eed0000-0000-4000-8000-000000000005';
  v_truck_unavailable uuid := '9eed0000-0000-4000-8000-000000000006';
begin
  select id into v_shipper
  from public.profiles
  where role = 'shipper'
    and full_name = 'Adam Lachkar'
    and company_name = 'Efaix'
  order by created_at
  limit 1;

  select id into v_carrier
  from public.profiles
  where role = 'carrier'
    and full_name = 'Demo Carrier'
    and company_name = 'Atlas Transport Demo'
  order by created_at
  limit 1;

  select id into v_admin
  from public.profiles
  where role = 'admin'
    and full_name = 'Demo Admin'
    and company_name = 'Siftli Operations'
  order by created_at
  limit 1;

  if v_shipper is null or v_carrier is null or v_admin is null then
    raise exception 'Demo seed needs the existing Efaix shipper, Atlas Transport Demo carrier, and Siftli Operations admin profiles.';
  end if;

  select coalesce(platform_fee_percent, 8)
  into v_commission_percent
  from public.pricing_parameters
  where id = 1;
  v_commission_percent := coalesce(v_commission_percent, 8);

  -- The company file set below is complete and approved, so this existing
  -- carrier account can add and offer its eligible demo trucks.
  insert into public.carrier_documents (
    id, carrier_id, document_type, document_detail, truck_id, driver_name,
    document_issued_at, storage_path, review_status, review_notes,
    reviewed_by, reviewed_at, created_at
  ) values
    ('8eed0000-0000-4000-8000-000000000001', v_carrier, 'company_registration', 'rc', null, '', current_date - 40, 'demo-seed/v2/company/company-registration.pdf', 'approved', 'Fictional demo preview.', v_admin, now() - interval '12 days', now() - interval '14 days'),
    ('8eed0000-0000-4000-8000-000000000002', v_carrier, 'company_registration', 'ice', null, '', current_date - 40, 'demo-seed/v2/company/company-registration-ice.pdf', 'approved', 'Fictional demo preview.', v_admin, now() - interval '12 days', now() - interval '14 days'),
    ('8eed0000-0000-4000-8000-000000000003', v_carrier, 'company_registration', 'if', null, '', current_date - 40, 'demo-seed/v2/company/company-registration-if.pdf', 'approved', 'Fictional demo preview.', v_admin, now() - interval '12 days', now() - interval '14 days'),
    ('8eed0000-0000-4000-8000-000000000004', v_carrier, 'transport_license', 'transport_permit', null, '', current_date - 35, 'demo-seed/v2/company/transport-license.pdf', 'approved', 'Fictional demo preview.', v_admin, now() - interval '12 days', now() - interval '14 days'),
    ('8eed0000-0000-4000-8000-000000000005', v_carrier, 'insurance', 'professional_liability', null, '', current_date - 30, 'demo-seed/v2/company/insurance.pdf', 'approved', 'Fictional demo preview.', v_admin, now() - interval '12 days', now() - interval '14 days'),
    ('8eed0000-0000-4000-8000-000000000006', v_carrier, 'insurance', 'goods_cover_under_1m_mad', null, '', current_date - 30, 'demo-seed/v2/company/insurance-goods.pdf', 'approved', 'Fictional demo preview.', v_admin, now() - interval '12 days', now() - interval '14 days'),
    ('8eed0000-0000-4000-8000-000000000007', v_carrier, 'other', 'cnss_certificate', null, '', current_date - 30, 'demo-seed/v2/company/cnss.pdf', 'approved', 'Fictional demo preview.', v_admin, now() - interval '12 days', now() - interval '14 days'),
    ('8eed0000-0000-4000-8000-000000000008', v_carrier, 'other', 'recent_kbis', null, '', current_date - 35, 'demo-seed/v2/company/kbis.pdf', 'approved', 'Fictional demo preview.', v_admin, now() - interval '12 days', now() - interval '14 days'),
    ('8eed0000-0000-4000-8000-000000000009', v_carrier, 'other', 'recent_kbis', null, '', current_date - 1, 'demo-seed/v2/company/other-document.pdf', 'pending', 'Fictional renewal waiting for review.', null, null, now() - interval '1 day')
  on conflict (id) do update set
    carrier_id = excluded.carrier_id,
    document_type = excluded.document_type,
    document_detail = excluded.document_detail,
    truck_id = excluded.truck_id,
    driver_name = excluded.driver_name,
    document_issued_at = excluded.document_issued_at,
    storage_path = excluded.storage_path,
    review_status = excluded.review_status,
    review_notes = excluded.review_notes,
    reviewed_by = excluded.reviewed_by,
    reviewed_at = excluded.reviewed_at,
    created_at = excluded.created_at;

  update public.profiles
  set verification_status = 'approved', updated_at = now()
  where id = v_carrier and verification_status <> 'approved';

  insert into public.trucks (
    id, carrier_id, label, vehicle_type, capacity_tonnes, home_city,
    destination_cities, cargo_types, available_from, is_available,
    adm_class, driver_name, driver_phone
  ) values
    (v_truck_bache, v_carrier, 'Camion bache - T-101', 'Curtainsider', 24, 'Casablanca',
      array['Marrakech','Fes','Rabat','Agadir','Kenitra','Safi'], array['General cargo','Construction materials','Wood & furniture','Steel & metal'], current_date - 14, true, 3, 'Youssef Demo', '+212600000101'),
    (v_truck_frigo, v_carrier, 'Camion frigorifique - T-202', 'Refrigerated', 22, 'Agadir',
      array['Casablanca','Marrakech','Laayoune','Rabat'], array['General cargo','Food & produce','Refrigerated goods'], current_date - 10, true, 3, 'Salma Demo', '+212600000202'),
    (v_truck_container, v_carrier, 'Porte-conteneur - T-303', 'Container truck', 32, 'Tangier',
      array['Rabat','Marrakech','Fes','Casablanca','Agadir'], array['General cargo','Steel & metal','Construction materials'], current_date - 8, true, 3, 'Hassan Demo', '+212600000303'),
    (v_truck_citerne, v_carrier, 'Porteur citerne - T-404', 'Tanker truck', 24, 'Rabat',
      array['Fes','Meknes','Safi','Casablanca','Tangier'], array['General cargo','Agricultural products'], current_date - 7, true, 3, 'Amina Demo', '+212600000404'),
    (v_truck_pending, v_carrier, 'Camion bache - T-505', 'Curtainsider', 20, 'Marrakech',
      array['Casablanca','Rabat','Agadir'], array['General cargo','Construction materials'], current_date - 2, true, 3, 'Amine Demo', '+212600000505'),
    (v_truck_unavailable, v_carrier, 'Porte-conteneur - T-606', 'Container truck', 28, 'Casablanca',
      array['Fes','Rabat','Agadir'], array['General cargo','Steel & metal'], current_date - 2, false, 3, 'Imane Demo', '+212600000606')
  on conflict (id) do update set
    carrier_id = excluded.carrier_id,
    label = excluded.label,
    vehicle_type = excluded.vehicle_type,
    capacity_tonnes = excluded.capacity_tonnes,
    home_city = excluded.home_city,
    destination_cities = excluded.destination_cities,
    cargo_types = excluded.cargo_types,
    available_from = excluded.available_from,
    is_available = excluded.is_available,
    adm_class = excluded.adm_class,
    driver_name = excluded.driver_name,
    driver_phone = excluded.driver_phone;

  -- Every required company, truck and driver file has an explicit record.
  -- The fifth truck has one pending file; the sixth is unavailable and has a
  -- rejected driver file, so the carrier and admin screens show both cases.
  with required_files(document_type, document_detail, file_name, applies_to) as (
    values
      ('vehicle_registration','registration_card','vehicle-registration.pdf','truck'),
      ('technical_visit','technical_inspection','technical-visit-flatbed.pdf','truck'),
      ('other','truck_photo_front','truck-photo-front.jpg','truck'),
      ('other','truck_photo_back','truck-photo-back.jpg','truck'),
      ('other','truck_photo_left','truck-photo-left.jpg','truck'),
      ('other','truck_photo_right','truck-photo-right.jpg','truck'),
      ('other','gps_proof','gps-proof.pdf','truck'),
      ('driver_documents','cin','driver-cin.pdf','driver'),
      ('driver_documents','driving_license','driver-license.pdf','driver'),
      ('technical_visit','atp_certificate','atp-certificate.pdf','refrigerated')
  ),
  file_rows as (
    select
      truck.id as truck_id,
      truck.driver_name,
      truck.vehicle_type,
      required.document_type,
      required.document_detail,
      required.file_name,
      case
        when truck.id = v_truck_pending and required.document_detail = 'gps_proof' then 'pending'
        when truck.id = v_truck_unavailable and required.document_detail = 'driving_license' then 'rejected'
        else 'approved'
      end as review_status,
      row_number() over (order by truck.id, required.document_detail)::integer as file_number
    from public.trucks as truck
    cross join required_files as required
    where truck.id in (v_truck_bache, v_truck_frigo, v_truck_container, v_truck_citerne, v_truck_pending, v_truck_unavailable)
      and (required.applies_to in ('truck','driver')
        or (required.applies_to = 'refrigerated' and truck.vehicle_type = 'Refrigerated'))
  )
  insert into public.carrier_documents (
    id, carrier_id, document_type, document_detail, truck_id, driver_name,
    document_issued_at, storage_path, review_status, review_notes,
    reviewed_by, reviewed_at, created_at
  )
  select
    ('8eed0000-0000-4000-8000-' || lpad((100 + file_number)::text, 12, '0'))::uuid,
    v_carrier,
    document_type,
    document_detail,
    truck_id,
    case when document_type = 'driver_documents' then driver_name else '' end,
    current_date - 20,
    'demo-seed/v2/trucks/' || truck_id::text || '/' || file_name,
    review_status,
    case
      when review_status = 'pending' then 'Fictional demo file waiting for review.'
      when review_status = 'rejected' then 'Fictional demo file to replace.'
      else 'Fictional demo preview.'
    end,
    case when review_status = 'pending' then null else v_admin end,
    case when review_status = 'pending' then null else now() - interval '3 days' end,
    now() - interval '5 days'
  from file_rows
  on conflict (id) do update set
    carrier_id = excluded.carrier_id,
    document_type = excluded.document_type,
    document_detail = excluded.document_detail,
    truck_id = excluded.truck_id,
    driver_name = excluded.driver_name,
    document_issued_at = excluded.document_issued_at,
    storage_path = excluded.storage_path,
    review_status = excluded.review_status,
    review_notes = excluded.review_notes,
    reviewed_by = excluded.reviewed_by,
    reviewed_at = excluded.reviewed_at,
    created_at = excluded.created_at;

  -- Thirty-six requests spread across routes, shipment statuses, and pickup
  -- dates. Twelve delivered requests make bilateral ratings possible; three
  -- are reserved, two are in progress, nine await the shipper's choice, and
  -- the rest remain open or show a carrier refusal.
  with routes(route_no, origin, destination, cargo_type, vehicle_type, truck_id, weight_tonnes, distance_km, latitude, longitude) as (
    values
      (1,'Casablanca','Marrakech','Construction materials','Curtainsider',v_truck_bache,15.0,240.0,33.5731,-7.5898),
      (2,'Agadir','Casablanca','Food & produce','Refrigerated',v_truck_frigo,8.0,466.0,30.4278,-9.5981),
      (3,'Tangier','Rabat','Steel & metal','Container truck',v_truck_container,20.0,250.0,35.7595,-5.8340),
      (4,'Rabat','Fes','General cargo','Tanker truck',v_truck_citerne,6.0,207.0,34.0209,-6.8416),
      (5,'Casablanca','Fes','Wood & furniture','Curtainsider',v_truck_bache,12.0,290.0,33.5731,-7.5898),
      (6,'Agadir','Marrakech','Food & produce','Refrigerated',v_truck_frigo,10.0,255.0,30.4278,-9.5981),
      (7,'Tangier','Marrakech','Construction materials','Container truck',v_truck_container,22.0,580.0,35.7595,-5.8340),
      (8,'Rabat','Meknes','General cargo','Tanker truck',v_truck_citerne,9.0,65.0,34.0209,-6.8416),
      (9,'Casablanca','Rabat','Steel & metal','Curtainsider',v_truck_bache,18.0,87.0,33.5731,-7.5898),
      (10,'Agadir','Laayoune','Food & produce','Refrigerated',v_truck_frigo,7.0,600.0,30.4278,-9.5981),
      (11,'Tangier','Fes','General cargo','Container truck',v_truck_container,24.0,300.0,35.7595,-5.8340),
      (12,'Rabat','Safi','General cargo','Tanker truck',v_truck_citerne,8.0,270.0,34.0209,-6.8416),
      (13,'Fes','Casablanca','Wood & furniture','Curtainsider',v_truck_bache,12.0,290.0,34.0331,-5.0003)
  ),
  generated as (
    select
      i,
      route.*,
      round(route.distance_km * 12.5 + route.weight_tonnes * 18 + 700)::integer as price_mad,
      case
        when i <= 12 then 'delivered'
        when i <= 14 then 'in_transit'
        when i <= 17 then 'accepted'
        else 'requested'
      end as shipment_status,
      case
        when i = 36 then current_date + 4
        when i <= 12 then current_date - (26 - 2 * i)
        when i = 13 then current_date - 2
        when i = 14 then current_date - 1
        else current_date + (i - 14)
      end as pickup_on,
      case when i = 36 then time '18:00' else time '08:00' end as pickup_at,
      greatest(1, round(route.distance_km / 65.0, 2)) as duration_hours,
      case
        when i <= 12 then (current_date - (26 - 2 * i))::timestamptz - interval '3 days'
        when i <= 14 then (current_date - (15 - i))::timestamptz - interval '3 days'
        when i <= 17 then current_date::timestamptz - interval '4 days'
        else now() - make_interval(hours => ((i - 17) * 2))
      end as created_on
    from generate_series(1,36) as series(i)
    join routes as route on route.route_no = case
      when series.i = 36 then 13
      else ((series.i - 1) % 12) + 1
    end
  )
  insert into public.shipments (
    id, shipper_id, origin, destination, pickup_latitude, pickup_longitude,
    cargo_type, pickup_date, pickup_time, estimated_duration_hours, weight_tonnes, vehicle_type,
    selected_truck_id, selected_carrier_name, selected_truck_label,
    indicative_price_mad, status, target_carrier_id, target_truck_id,
    distance_km, frequency, frequency_days, siftli_commission_included_in_price,
    siftli_commission_percent, siftli_commission_mad, created_at, updated_at
  )
  select
    ('5eed0000-0000-4000-8000-' || lpad(i::text, 12, '0'))::uuid,
    v_shipper, origin, destination, latitude, longitude, cargo_type,
    pickup_on, pickup_at, duration_hours, weight_tonnes, vehicle_type,
    case when i <= 17 then truck_id::text else null end,
    case when i <= 17 then (select company_name from public.profiles where id = v_carrier) else null end,
    case when i <= 17 then (select label from public.trucks where id = truck_id) else null end,
    price_mad,
    shipment_status,
    case when i <= 17 then v_carrier else null end,
    case when i <= 17 then truck_id else null end,
    distance_km,
    case i % 4 when 0 then 'weekly' when 1 then 'once' when 2 then 'daily' else 'custom' end,
    case i % 4 when 0 then array[3]::smallint[] when 3 then array[2,4]::smallint[] else array[]::smallint[] end,
    true,
    v_commission_percent,
    round(price_mad::numeric * v_commission_percent / (100 + v_commission_percent))::integer,
    created_on,
    created_on
  from generated
  on conflict (id) do update set
    shipper_id = excluded.shipper_id,
    origin = excluded.origin,
    destination = excluded.destination,
    pickup_latitude = excluded.pickup_latitude,
    pickup_longitude = excluded.pickup_longitude,
    cargo_type = excluded.cargo_type,
    pickup_date = excluded.pickup_date,
    pickup_time = excluded.pickup_time,
    estimated_duration_hours = excluded.estimated_duration_hours,
    weight_tonnes = excluded.weight_tonnes,
    vehicle_type = excluded.vehicle_type,
    selected_truck_id = excluded.selected_truck_id,
    selected_carrier_name = excluded.selected_carrier_name,
    selected_truck_label = excluded.selected_truck_label,
    indicative_price_mad = excluded.indicative_price_mad,
    carrier_cost_mad = excluded.carrier_cost_mad,
    price_breakdown = excluded.price_breakdown,
    status = excluded.status,
    target_carrier_id = excluded.target_carrier_id,
    target_truck_id = excluded.target_truck_id,
    distance_km = excluded.distance_km,
    frequency = excluded.frequency,
    frequency_days = excluded.frequency_days,
    siftli_commission_included_in_price = excluded.siftli_commission_included_in_price,
    siftli_commission_percent = excluded.siftli_commission_percent,
    siftli_commission_mad = excluded.siftli_commission_mad,
    created_at = excluded.created_at,
    updated_at = excluded.updated_at;

  -- Carrier acceptances remain pending until the shipper reviews documents
  -- and chooses one. This seed has one carrier account, so it does not invent
  -- several competing carriers for the same request.
  with generated as (
    select
      i,
      ('5eed0000-0000-4000-8000-' || lpad(i::text, 12, '0'))::uuid as shipment_id,
      ('6eed0000-0000-4000-8000-' || lpad(i::text, 12, '0'))::uuid as offer_id,
      ('9eed0000-0000-4000-8000-' || lpad((((i - 1) % 4) + 1)::text, 12, '0'))::uuid as truck_id,
      s.indicative_price_mad,
      s.created_at,
      case when i between 26 and 28 then 'declined' else case when i <= 17 then 'accepted' else 'pending' end end as offer_status
    from generate_series(1,28) as series(i)
    join public.shipments as s
      on s.id = ('5eed0000-0000-4000-8000-' || lpad(series.i::text, 12, '0'))::uuid
  )
  insert into public.carrier_offers (
    id, shipment_id, carrier_id, truck_id, offered_price_mad, note,
    status, created_at, updated_at
  )
  select
    offer_id, shipment_id, v_carrier, truck_id, indicative_price_mad,
    case
      when offer_status = 'declined' then 'Le transporteur a refuse le prix recommande.'
      when offer_status = 'accepted' then 'Prix fixe accepte; reservation creee apres le choix de l expediteur.'
      else 'Le transporteur accepte le prix fixe; l expediteur doit verifier les documents et choisir.'
    end,
    offer_status, created_at + interval '1 hour', created_at + interval '1 hour'
  from generated
  on conflict (id) do update set
    shipment_id = excluded.shipment_id,
    carrier_id = excluded.carrier_id,
    truck_id = excluded.truck_id,
    offered_price_mad = excluded.offered_price_mad,
    note = excluded.note,
    status = excluded.status,
    created_at = excluded.created_at,
    updated_at = excluded.updated_at;

  with generated as (
    select
      i,
      ('5eed0000-0000-4000-8000-' || lpad(i::text, 12, '0'))::uuid as shipment_id,
      ('6eed0000-0000-4000-8000-' || lpad(i::text, 12, '0'))::uuid as offer_id,
      ('7eed0000-0000-4000-8000-' || lpad(i::text, 12, '0'))::uuid as booking_id,
      s.shipper_id, s.target_truck_id as truck_id, s.indicative_price_mad,
      s.siftli_commission_percent, s.siftli_commission_mad, s.pickup_date, s.created_at
    from generate_series(1,17) as series(i)
    join public.shipments as s
      on s.id = ('5eed0000-0000-4000-8000-' || lpad(series.i::text, 12, '0'))::uuid
  )
  insert into public.bookings (
    id, shipment_id, offer_id, shipper_id, carrier_id, truck_id,
    accepted_price_mad, status, siftli_commission_percent, siftli_commission_mad,
    siftli_commission_status, siftli_commission_received_at, cash_due_from_shipper,
    shipper_documents_verified_at, siftli_commission_included_in_total,
    created_at, updated_at, delivered_at
  )
  select
    booking_id, shipment_id, offer_id, shipper_id, v_carrier, truck_id,
    indicative_price_mad,
    case when i <= 12 then 'delivered' when i <= 14 then 'in_transit' else 'confirmed' end,
    coalesce(siftli_commission_percent, v_commission_percent),
    coalesce(siftli_commission_mad, round(indicative_price_mad::numeric * v_commission_percent / (100 + v_commission_percent))::integer),
    case when i <= 12 and i % 2 = 0 then 'received' else 'due' end,
    case when i <= 12 and i % 2 = 0 then pickup_date::timestamptz + interval '30 hours' else null end,
    true,
    created_at + interval '2 hours',
    true,
    created_at + interval '2 hours',
    created_at + interval '2 hours',
    case when i <= 12 then pickup_date::timestamptz + interval '24 hours' else null end
  from generated
  on conflict (id) do update set
    shipment_id = excluded.shipment_id,
    offer_id = excluded.offer_id,
    shipper_id = excluded.shipper_id,
    carrier_id = excluded.carrier_id,
    truck_id = excluded.truck_id,
    accepted_price_mad = excluded.accepted_price_mad,
    status = excluded.status,
    siftli_commission_percent = excluded.siftli_commission_percent,
    siftli_commission_mad = excluded.siftli_commission_mad,
    siftli_commission_status = excluded.siftli_commission_status,
    siftli_commission_received_at = excluded.siftli_commission_received_at,
    cash_due_from_shipper = excluded.cash_due_from_shipper,
    shipper_documents_verified_at = excluded.shipper_documents_verified_at,
    siftli_commission_included_in_total = excluded.siftli_commission_included_in_total,
    created_at = excluded.created_at,
    updated_at = excluded.updated_at,
    delivered_at = excluded.delivered_at;

  -- Show the return-load flow in the demo: truck T-101 finishes its booked
  -- Casablanca -> Fes trip, waits five hours, then accepts the Fes -> Casablanca load.
  insert into public.carrier_offers (
    id, shipment_id, carrier_id, truck_id, offered_price_mad, note, status,
    return_from_booking_id, offered_commission_percent, offered_commission_mad,
    created_at, updated_at
  )
  select
    '6eed0000-0000-4000-8000-000000000029'::uuid,
    shipment.id,
    v_carrier,
    v_truck_bache,
    shipment.carrier_cost_mad + round(shipment.carrier_cost_mad * shipment.siftli_commission_percent / 100.0)::integer,
    'Return price covers operating costs and Siftli commission, without carrier margin.',
    'pending',
    '7eed0000-0000-4000-8000-000000000017'::uuid,
    shipment.siftli_commission_percent,
    round(shipment.carrier_cost_mad * shipment.siftli_commission_percent / 100.0)::integer,
    now(), now()
  from public.shipments as shipment
  where shipment.id = '5eed0000-0000-4000-8000-000000000036'::uuid
    and shipment.carrier_cost_mad is not null
  on conflict (id) do update set
    shipment_id = excluded.shipment_id,
    carrier_id = excluded.carrier_id,
    truck_id = excluded.truck_id,
    offered_price_mad = excluded.offered_price_mad,
    note = excluded.note,
    status = excluded.status,
    return_from_booking_id = excluded.return_from_booking_id,
    offered_commission_percent = excluded.offered_commission_percent,
    offered_commission_mad = excluded.offered_commission_mad,
    created_at = excluded.created_at,
    updated_at = excluded.updated_at;

  -- Twelve completed jobs provide twelve two-sided, clearly synthetic reviews.
  with comments as (
    select * from (values
      (1,'Livraison dans les delais et communication claire.','Chargement pret a l heure, echange facile.'),
      (2,'Marchandise recue en bon etat.','Consignes simples et chargement bien prepare.'),
      (3,'Chauffeur ponctuel et professionnel.','Bonne communication pendant tout le trajet.'),
      (4,'Trajet bien suivi, livraison conforme.','Adresse claire et reception organisee.'),
      (5,'Tres bonne experience, je recommande.','Equipe disponible et marchandise prete.'),
      (6,'Livraison rapide et sans incident.','Chargement simple, documents prets.'),
      (7,'Bon suivi du depart jusqu a l arrivee.','Client serieux et facile a joindre.'),
      (8,'Service correct et chauffeur courtois.','Reception a l heure prevue.'),
      (9,'La marchandise est arrivee comme prevu.','Echange clair avant le depart.'),
      (10,'Bonne organisation du transport.','Chargement et dechargement bien coordonnes.'),
      (11,'Ponctuel, camion adapte a la marchandise.','Bon accueil au chargement et a la livraison.'),
      (12,'Livraison conforme, je referai appel a ce transporteur.','Demande complete et consignes faciles a suivre.')
    ) as review_text(i, shipper_comment, carrier_comment)
  ),
  review_rows as (
    select
      comments.i,
      comments.shipper_comment as comment,
      v_shipper as reviewer_id,
      v_carrier as reviewee_id
    from comments
    union all
    select
      comments.i,
      comments.carrier_comment,
      v_carrier,
      v_shipper
    from comments
  )
  insert into public.booking_reviews (
    id, booking_id, reviewer_id, reviewee_id, rating, comment, created_at, is_demo
  )
  select
    ('4eed0000-0000-4000-8000-' || lpad((i + case when reviewer_id = v_carrier then 100 else 0 end)::text, 12, '0'))::uuid,
    ('7eed0000-0000-4000-8000-' || lpad(i::text, 12, '0'))::uuid,
    reviewer_id,
    reviewee_id,
    case when i in (3,6,9,12) then 4 else 5 end,
    comment,
    (select pickup_date::timestamptz + interval '1 day' from public.shipments where id = ('5eed0000-0000-4000-8000-' || lpad(i::text, 12, '0'))::uuid),
    true
  from review_rows
  on conflict (id) do update set
    booking_id = excluded.booking_id,
    reviewer_id = excluded.reviewer_id,
    reviewee_id = excluded.reviewee_id,
    rating = excluded.rating,
    comment = excluded.comment,
    created_at = excluded.created_at,
    is_demo = true;

  -- Rebuild demo timelines with stable event IDs and dates that match each job.
  with event_rows as (
    select
      966000000 + series.i as event_id,
      shipment.id as shipment_id,
      null::uuid as booking_id,
      v_shipper as actor_id,
      'request_submitted'::text as event_type,
      'DEMO - demande de transport creee.'::text as details,
      shipment.created_at as event_at
    from generate_series(1,36) as series(i)
    join public.shipments as shipment
      on shipment.id = ('5eed0000-0000-4000-8000-' || lpad(series.i::text, 12, '0'))::uuid
    union all
    select
      967000000 + i,
      ('5eed0000-0000-4000-8000-' || lpad(i::text, 12, '0'))::uuid,
      null::uuid,
      v_carrier,
      case when i between 26 and 28 then 'offer_declined' else 'carrier_acceptance_received' end,
      case when i between 26 and 28 then 'DEMO - le transporteur refuse le prix fixe recommande.' else 'DEMO - le transporteur accepte le prix fixe; choix a faire par l expediteur.' end,
      created_at + interval '1 hour'
    from generate_series(1,28) as series(i)
    join public.shipments on id = ('5eed0000-0000-4000-8000-' || lpad(series.i::text, 12, '0'))::uuid
    union all
    select
      968000000 + i,
      ('5eed0000-0000-4000-8000-' || lpad(i::text, 12, '0'))::uuid,
      ('7eed0000-0000-4000-8000-' || lpad(i::text, 12, '0'))::uuid,
      v_shipper,
      'booking_confirmed',
      'DEMO - l expediteur a choisi le transporteur apres verification des documents.',
      created_at + interval '2 hours'
    from generate_series(1,17) as series(i)
    join public.shipments on id = ('5eed0000-0000-4000-8000-' || lpad(series.i::text, 12, '0'))::uuid
    union all
    select
      969000000 + i,
      ('5eed0000-0000-4000-8000-' || lpad(i::text, 12, '0'))::uuid,
      ('7eed0000-0000-4000-8000-' || lpad(i::text, 12, '0'))::uuid,
      v_carrier,
      'in_transit',
      'DEMO - le camion a commence le trajet.',
      pickup_date::timestamptz + interval '8 hours'
    from generate_series(13,14) as series(i)
    join public.shipments on id = ('5eed0000-0000-4000-8000-' || lpad(series.i::text, 12, '0'))::uuid
    union all
    select
      970000000 + i,
      ('5eed0000-0000-4000-8000-' || lpad(i::text, 12, '0'))::uuid,
      ('7eed0000-0000-4000-8000-' || lpad(i::text, 12, '0'))::uuid,
      v_carrier,
      'delivered',
      'DEMO - livraison terminee.',
      pickup_date::timestamptz + interval '24 hours'
    from generate_series(1,12) as series(i)
    join public.shipments on id = ('5eed0000-0000-4000-8000-' || lpad(series.i::text, 12, '0'))::uuid
  )
  insert into public.shipment_events (
    id, shipment_id, booking_id, actor_id, event_type, details, created_at
  )
  overriding system value
  select event_id, shipment_id, booking_id, actor_id, event_type, details, event_at
  from event_rows
  on conflict (id) do update set
    shipment_id = excluded.shipment_id,
    booking_id = excluded.booking_id,
    actor_id = excluded.actor_id,
    event_type = excluded.event_type,
    details = excluded.details,
    created_at = excluded.created_at;
end;
$seed$;

commit;
