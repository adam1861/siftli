-- Re-runnable Siftli demo data for the Supabase-backed workspaces.
-- Base fixtures use named demo accounts; expanded fixtures include Efaix when present.
-- Fixed IDs make reruns update this fixture instead of duplicating it.

do $seed$
declare
  v_shipper uuid;
  v_carrier uuid;
  v_admin uuid;
  v_truck_flatbed uuid := 'd0000000-0000-4000-8000-000000000001';
  v_truck_curtainsider uuid := 'd0000000-0000-4000-8000-000000000002';
  v_truck_refrigerated uuid := 'd0000000-0000-4000-8000-000000000003';
  v_truck_box uuid := 'd0000000-0000-4000-8000-000000000004';
  v_truck_marrakech uuid := 'd0000000-0000-4000-8000-000000000005';
  v_truck_rabat uuid := 'd0000000-0000-4000-8000-000000000006';
  v_truck_paused uuid := 'd0000000-0000-4000-8000-000000000007';
  v_s1 uuid := 'd1000000-0000-4000-8000-000000000001';
  v_s2 uuid := 'd1000000-0000-4000-8000-000000000002';
  v_s3 uuid := 'd1000000-0000-4000-8000-000000000003';
  v_s4 uuid := 'd1000000-0000-4000-8000-000000000004';
  v_s5 uuid := 'd1000000-0000-4000-8000-000000000005';
  v_s6 uuid := 'd1000000-0000-4000-8000-000000000006';
  v_s7 uuid := 'd1000000-0000-4000-8000-000000000007';
  v_s8 uuid := 'd1000000-0000-4000-8000-000000000008';
  v_s9 uuid := 'd1000000-0000-4000-8000-000000000009';
  v_s10 uuid := 'd1000000-0000-4000-8000-000000000010';
begin
  select id into v_shipper
  from public.profiles
  where role = 'shipper'
    and full_name = 'Demo Shipper'
    and company_name = 'Atlas Steel Trading'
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
    raise exception 'Seed requires the Demo Shipper, Demo Carrier and Demo Admin accounts created in Supabase Auth.';
  end if;

  -- Make this demo fleet searchable. Only the named demo carrier is affected.
  update public.profiles
  set verification_status = 'approved'
  where id = v_carrier and verification_status <> 'approved';

  insert into public.trucks (
    id, carrier_id, label, vehicle_type, capacity_tonnes, home_city,
    destination_cities, cargo_types, available_from, is_available
  ) values
    (v_truck_flatbed, v_carrier, 'Volvo FH 460 · T-101', 'Container truck', 32, 'Casablanca', array['Marrakech','Rabat','Fes'], array['Steel & metal','Construction materials','General cargo'], current_date - 20, true),
    (v_truck_curtainsider, v_carrier, 'Mercedes Actros · T-202', 'Curtainsider', 20, 'Tangier', array['Rabat','Casablanca','Agadir'], array['Construction materials','General cargo'], current_date - 14, true),
    (v_truck_refrigerated, v_carrier, 'Scania P410 Frigo · T-303', 'Refrigerated', 12, 'Agadir', array['Casablanca','Marrakech'], array['Food & produce','Refrigerated goods'], current_date - 10, true),
    (v_truck_box, v_carrier, 'Iveco Eurocargo · T-404', 'Tanker truck', 8, 'Fes', array['Casablanca','Rabat','Meknes'], array['Wood & furniture','General cargo'], current_date - 8, true),
    (v_truck_marrakech, v_carrier, 'Renault Trucks T · T-505', 'Curtainsider', 22, 'Marrakech', array['Tangier','Rabat','Casablanca'], array['General cargo','Construction materials'], current_date - 5, true),
    (v_truck_rabat, v_carrier, 'MAN TGL · T-606', 'Tanker truck', 5, 'Rabat', array['Fes','Casablanca','Kenitra'], array['Wood & furniture','General cargo'], current_date - 3, true),
    (v_truck_paused, v_carrier, 'DAF CF · T-707', 'Container truck', 18, 'Kenitra', array['Casablanca','Fes'], array['Steel & metal','General cargo'], current_date + 7, false)
  on conflict (id) do update set
    carrier_id = excluded.carrier_id,
    label = excluded.label,
    vehicle_type = excluded.vehicle_type,
    capacity_tonnes = excluded.capacity_tonnes,
    home_city = excluded.home_city,
    destination_cities = excluded.destination_cities,
    cargo_types = excluded.cargo_types,
    available_from = excluded.available_from,
    is_available = excluded.is_available;

  insert into public.shipments (
    id, shipper_id, origin, destination, pickup_latitude, pickup_longitude,
    cargo_type, pickup_date, weight_tonnes, vehicle_type,
    selected_truck_id, selected_carrier_name, selected_truck_label,
    indicative_price_mad, status, target_carrier_id, target_truck_id,
    distance_km, created_at, updated_at
  ) values
    (v_s1, v_shipper, 'Casablanca', 'Marrakech', 33.5731, -7.5898, 'Steel & metal', current_date + 2, 18.50, 'Container truck', null, null, null, 4380, 'requested', null, null, 243, now() - interval '1 hour', now()),
    (v_s2, v_shipper, 'Tangier', 'Rabat', 35.7595, -5.8340, 'Construction materials', current_date + 4, 12.00, 'Curtainsider', null, null, null, 3920, 'requested', null, null, 250, now() - interval '2 hours', now()),
    (v_s3, v_shipper, 'Agadir', 'Casablanca', 30.4278, -9.5981, 'Food & produce', current_date + 5, 8.00, 'Refrigerated', null, null, null, 4960, 'requested', null, null, 466, now() - interval '3 hours', now()),
    (v_s4, v_shipper, 'Fes', 'Casablanca', 34.0181, -5.0078, 'Wood & furniture', current_date + 3, 4.80, 'Tanker truck', null, null, null, 2860, 'requested', null, null, 292, now() - interval '4 hours', now()),
    (v_s5, v_shipper, 'Casablanca', 'Rabat', 33.5731, -7.5898, 'Steel & metal', current_date + 1, 20.00, 'Container truck', v_truck_flatbed::text, 'Atlas Transport Demo', 'Volvo FH 460 · T-101', 3650, 'accepted', v_carrier, v_truck_flatbed, 87, now() - interval '2 days', now()),
    (v_s6, v_shipper, 'Marrakech', 'Tangier', 31.6295, -7.9811, 'General cargo', current_date - 1, 10.00, 'Curtainsider', v_truck_marrakech::text, 'Atlas Transport Demo', 'Renault Trucks T · T-505', 6220, 'in_transit', v_carrier, v_truck_marrakech, 580, now() - interval '4 days', now()),
    (v_s7, v_shipper, 'Rabat', 'Fes', 34.0209, -6.8416, 'Wood & furniture', current_date - 7, 4.00, 'Tanker truck', v_truck_rabat::text, 'Atlas Transport Demo', 'MAN TGL · T-606', 3140, 'delivered', v_carrier, v_truck_rabat, 207, now() - interval '10 days', now()),
    (v_s8, v_shipper, 'Casablanca', 'Fes', 33.5731, -7.5898, 'Construction materials', current_date - 10, 16.00, 'Container truck', v_truck_flatbed::text, 'Atlas Transport Demo', 'Volvo FH 460 · T-101', 4780, 'cancelled', v_carrier, v_truck_flatbed, 289, now() - interval '12 days', now()),
    (v_s9, v_shipper, 'Casablanca', 'Marrakech', 33.5731, -7.5898, 'General cargo', current_date + 6, 7.00, 'Container truck', null, null, null, 3460, 'requested', null, null, 243, now() - interval '30 minutes', now()),
    (v_s10, v_shipper, 'Fes', 'Meknes', 34.0181, -5.0078, 'General cargo', current_date + 7, 3.50, 'Tanker truck', null, null, null, 1840, 'requested', null, null, 65, now() - interval '20 minutes', now())
  on conflict (id) do update set
    shipper_id = excluded.shipper_id,
    origin = excluded.origin,
    destination = excluded.destination,
    pickup_latitude = excluded.pickup_latitude,
    pickup_longitude = excluded.pickup_longitude,
    cargo_type = excluded.cargo_type,
    pickup_date = excluded.pickup_date,
    weight_tonnes = excluded.weight_tonnes,
    vehicle_type = excluded.vehicle_type,
    selected_truck_id = excluded.selected_truck_id,
    selected_carrier_name = excluded.selected_carrier_name,
    selected_truck_label = excluded.selected_truck_label,
    indicative_price_mad = excluded.indicative_price_mad,
    status = excluded.status,
    target_carrier_id = excluded.target_carrier_id,
    target_truck_id = excluded.target_truck_id,
    distance_km = excluded.distance_km,
    created_at = excluded.created_at,
    updated_at = excluded.updated_at;

  insert into public.carrier_offers (
    id, shipment_id, carrier_id, truck_id, offered_price_mad,
    counter_price_mad, note, status, created_at, updated_at
  ) values
    ('d2000000-0000-4000-8000-000000000001', v_s2, v_carrier, v_truck_curtainsider, 3810, null, 'Demo quote · delivery window confirmed.', 'pending', now() - interval '90 minutes', now()),
    ('d2000000-0000-4000-8000-000000000002', v_s5, v_carrier, v_truck_flatbed, 3650, null, 'Demo accepted offer.', 'accepted', now() - interval '2 days', now()),
    ('d2000000-0000-4000-8000-000000000003', v_s6, v_carrier, v_truck_marrakech, 6220, null, 'Demo trip currently in transit.', 'accepted', now() - interval '4 days', now()),
    ('d2000000-0000-4000-8000-000000000004', v_s7, v_carrier, v_truck_rabat, 3140, null, 'Demo completed delivery.', 'accepted', now() - interval '10 days', now()),
    ('d2000000-0000-4000-8000-000000000005', v_s8, v_carrier, v_truck_flatbed, 4780, null, 'Demo booking later cancelled.', 'accepted', now() - interval '12 days', now()),
    ('d2000000-0000-4000-8000-000000000006', v_s9, v_carrier, v_truck_flatbed, 3460, 3290, 'Demo counter-offer awaiting the carrier response.', 'countered', now() - interval '20 minutes', now()),
    ('d2000000-0000-4000-8000-000000000007', v_s10, v_carrier, v_truck_box, 1840, null, 'Demo declined offer.', 'declined', now() - interval '15 minutes', now())
  on conflict (id) do update set
    shipment_id = excluded.shipment_id,
    carrier_id = excluded.carrier_id,
    truck_id = excluded.truck_id,
    offered_price_mad = excluded.offered_price_mad,
    counter_price_mad = excluded.counter_price_mad,
    note = excluded.note,
    status = excluded.status,
    created_at = excluded.created_at,
    updated_at = excluded.updated_at;

  insert into public.bookings (
    id, shipment_id, offer_id, shipper_id, carrier_id, truck_id,
    accepted_price_mad, status, created_at, updated_at
  ) values
    ('d3000000-0000-4000-8000-000000000001', v_s5, 'd2000000-0000-4000-8000-000000000002', v_shipper, v_carrier, v_truck_flatbed, 3650, 'confirmed', now() - interval '2 days', now()),
    ('d3000000-0000-4000-8000-000000000002', v_s6, 'd2000000-0000-4000-8000-000000000003', v_shipper, v_carrier, v_truck_marrakech, 6220, 'in_transit', now() - interval '4 days', now()),
    ('d3000000-0000-4000-8000-000000000003', v_s7, 'd2000000-0000-4000-8000-000000000004', v_shipper, v_carrier, v_truck_rabat, 3140, 'delivered', now() - interval '10 days', now()),
    ('d3000000-0000-4000-8000-000000000004', v_s8, 'd2000000-0000-4000-8000-000000000005', v_shipper, v_carrier, v_truck_flatbed, 4780, 'cancelled', now() - interval '12 days', now())
  on conflict (id) do update set
    shipment_id = excluded.shipment_id,
    offer_id = excluded.offer_id,
    shipper_id = excluded.shipper_id,
    carrier_id = excluded.carrier_id,
    truck_id = excluded.truck_id,
    accepted_price_mad = excluded.accepted_price_mad,
    status = excluded.status,
    created_at = excluded.created_at,
    updated_at = excluded.updated_at;

  -- These rows exercise every required document detail and review state.
  -- Demo paths open clearly labeled previews; real uploads use private signed URLs.
  insert into public.carrier_documents (
    id, carrier_id, document_type, document_detail, truck_id, driver_name,
    document_issued_at, storage_path, review_status, review_notes,
    reviewed_by, reviewed_at, created_at
  ) values
    ('d4000000-0000-4000-8000-000000000001', v_carrier, 'company_registration', 'rc', null, '', null, 'demo-seed/company-registration.pdf', 'pending', '', null, null, now() - interval '3 days'),
    ('d4000000-0000-4000-8000-000000000002', v_carrier, 'insurance', 'professional_liability', null, '', null, 'demo-seed/insurance.pdf', 'approved', 'Demo record reviewed.', v_admin, now() - interval '2 days', now() - interval '5 days'),
    ('d4000000-0000-4000-8000-000000000003', v_carrier, 'transport_license', 'transport_permit', null, '', null, 'demo-seed/transport-license.pdf', 'rejected', 'Demo record: replace with a current authorization.', v_admin, now() - interval '1 day', now() - interval '4 days'),
    ('d4000000-0000-4000-8000-000000000004', v_carrier, 'vehicle_registration', 'registration_card', v_truck_flatbed, '', null, 'demo-seed/vehicle-registration.pdf', 'approved', 'Demo record reviewed.', v_admin, now() - interval '2 days', now() - interval '6 days'),
    ('d4000000-0000-4000-8000-000000000005', v_carrier, 'other', 'recent_kbis', null, '', current_date - 30, 'demo-seed/kbis.pdf', 'pending', '', null, null, now() - interval '1 day'),
    ('d4000000-0000-4000-8000-000000000006', v_carrier, 'company_registration', 'ice', null, '', null, 'demo-seed/company-registration-ice.pdf', 'approved', 'Demo record reviewed.', v_admin, now() - interval '2 days', now() - interval '5 days'),
    ('d4000000-0000-4000-8000-000000000007', v_carrier, 'company_registration', 'if', null, '', null, 'demo-seed/company-registration-if.pdf', 'pending', '', null, null, now() - interval '2 days'),
    ('d4000000-0000-4000-8000-000000000008', v_carrier, 'insurance', 'goods_cover_under_1m_mad', null, '', null, 'demo-seed/insurance-goods.pdf', 'pending', '', null, null, now() - interval '2 days'),
    ('d4000000-0000-4000-8000-000000000009', v_carrier, 'other', 'cnss_certificate', null, '', null, 'demo-seed/cnss.pdf', 'approved', 'Demo record reviewed.', v_admin, now() - interval '2 days', now() - interval '3 days'),
    ('d4000000-0000-4000-8000-000000000010', v_carrier, 'driver_documents', 'cin', null, 'Youssef Amrani', null, 'demo-seed/driver-cin.pdf', 'pending', '', null, null, now() - interval '2 days'),
    ('d4000000-0000-4000-8000-000000000011', v_carrier, 'driver_documents', 'driving_license', null, 'Youssef Amrani', null, 'demo-seed/driver-license.pdf', 'approved', 'Demo record reviewed.', v_admin, now() - interval '2 days', now() - interval '3 days'),
    ('d4000000-0000-4000-8000-000000000012', v_carrier, 'technical_visit', 'technical_inspection', v_truck_flatbed, '', null, 'demo-seed/technical-visit-flatbed.pdf', 'approved', 'Demo record reviewed.', v_admin, now() - interval '2 days', now() - interval '5 days'),
    ('d4000000-0000-4000-8000-000000000013', v_carrier, 'technical_visit', 'technical_inspection', v_truck_refrigerated, '', null, 'demo-seed/technical-visit-refrigerated.pdf', 'pending', '', null, null, now() - interval '2 days'),
    ('d4000000-0000-4000-8000-000000000014', v_carrier, 'technical_visit', 'atp_certificate', v_truck_refrigerated, '', null, 'demo-seed/atp-certificate.pdf', 'pending', '', null, null, now() - interval '2 days'),
    ('d4000000-0000-4000-8000-000000000015', v_carrier, 'other', 'truck_photo_front', v_truck_flatbed, '', null, 'demo-seed/truck-photo-front.jpg', 'approved', 'Demo record reviewed.', v_admin, now() - interval '2 days', now() - interval '3 days'),
    ('d4000000-0000-4000-8000-000000000016', v_carrier, 'other', 'truck_photo_back', v_truck_flatbed, '', null, 'demo-seed/truck-photo-back.jpg', 'pending', '', null, null, now() - interval '2 days'),
    ('d4000000-0000-4000-8000-000000000017', v_carrier, 'other', 'truck_photo_left', v_truck_flatbed, '', null, 'demo-seed/truck-photo-left.jpg', 'approved', 'Demo record reviewed.', v_admin, now() - interval '2 days', now() - interval '3 days'),
    ('d4000000-0000-4000-8000-000000000018', v_carrier, 'other', 'truck_photo_right', v_truck_flatbed, '', null, 'demo-seed/truck-photo-right.jpg', 'pending', '', null, null, now() - interval '2 days'),
    ('d4000000-0000-4000-8000-000000000019', v_carrier, 'other', 'gps_proof', v_truck_flatbed, '', null, 'demo-seed/gps-proof.pdf', 'approved', 'Demo record reviewed.', v_admin, now() - interval '2 days', now() - interval '3 days')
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

  insert into public.shipment_events (
    id, shipment_id, booking_id, actor_id, event_type, details, created_at
  ) overriding system value values
    (990000001, v_s1, null, v_shipper, 'request_submitted', 'Demo shipment request created.', now() - interval '1 hour'),
    (990000002, v_s2, null, v_shipper, 'request_submitted', 'Demo shipment request created.', now() - interval '2 hours'),
    (990000003, v_s2, null, v_carrier, 'offer_submitted', 'Demo carrier offer sent.', now() - interval '90 minutes'),
    (990000004, v_s5, 'd3000000-0000-4000-8000-000000000001', v_shipper, 'booking_confirmed', 'Demo offer accepted.', now() - interval '2 days'),
    (990000005, v_s6, 'd3000000-0000-4000-8000-000000000002', v_shipper, 'booking_confirmed', 'Demo offer accepted.', now() - interval '4 days'),
    (990000006, v_s6, 'd3000000-0000-4000-8000-000000000002', v_carrier, 'in_transit', 'Demo carrier started the trip.', now() - interval '1 day'),
    (990000007, v_s7, 'd3000000-0000-4000-8000-000000000003', v_shipper, 'booking_confirmed', 'Demo offer accepted.', now() - interval '10 days'),
    (990000008, v_s7, 'd3000000-0000-4000-8000-000000000003', v_carrier, 'in_transit', 'Demo carrier started the trip.', now() - interval '8 days'),
    (990000009, v_s7, 'd3000000-0000-4000-8000-000000000003', v_carrier, 'delivered', 'Demo delivery completed.', now() - interval '7 days'),
    (990000010, v_s8, 'd3000000-0000-4000-8000-000000000004', v_shipper, 'booking_confirmed', 'Demo offer accepted.', now() - interval '12 days'),
    (990000011, v_s8, 'd3000000-0000-4000-8000-000000000004', v_admin, 'cancelled', 'Demo booking cancelled.', now() - interval '11 days'),
    (990000012, v_s9, null, v_shipper, 'request_submitted', 'Demo shipment request created.', now() - interval '30 minutes'),
    (990000013, v_s9, null, v_carrier, 'counter_offer_sent', 'Demo counter-offer awaiting response.', now() - interval '20 minutes'),
    (990000014, v_s10, null, v_shipper, 'request_submitted', 'Demo shipment request created.', now() - interval '20 minutes'),
    (990000015, v_s10, null, v_carrier, 'offer_declined', 'Demo carrier offer declined.', now() - interval '15 minutes')
  on conflict (id) do update set
    shipment_id = excluded.shipment_id,
    booking_id = excluded.booking_id,
    actor_id = excluded.actor_id,
    event_type = excluded.event_type,
    details = excluded.details,
    created_at = excluded.created_at;
end;
$seed$;

-- Expanded, re-runnable fixtures for exercising the larger marketplace.
-- Adds 24 trucks and 60 shipments with offers and booking states across Morocco.
-- Shipments are split evenly between the named demo shipper and the Efaix test
-- account when it exists (otherwise all shipments stay with the demo shipper).
do $expanded_demo_seed$
declare
  v_demo_shipper uuid;
  v_efaix_shipper uuid;
  v_carrier uuid;
  v_cities text[] := array[
    'Casablanca', 'Rabat', 'Marrakech', 'Fes', 'Tangier', 'Agadir', 'Oujda',
    'Tetouan', 'Meknes', 'Kenitra', 'Safi', 'El Jadida', 'Laayoune',
    'Beni Mellal', 'Nador', 'Dakhla', 'Ouarzazate', 'Settat', 'Khouribga', 'Errachidia'
  ];
  v_latitudes double precision[] := array[
    33.5731, 34.0209, 31.6295, 34.0181, 35.7595, 30.4278, 34.6814,
    35.5889, 33.8935, 34.2610, 32.2994, 33.2316, 27.1536,
    32.3373, 35.1681, 23.6848, 30.9335, 33.0010, 32.8811, 31.9314
  ];
  v_longitudes double precision[] := array[
    -7.5898, -6.8416, -7.9811, -5.0078, -5.8340, -9.5981, -1.9086,
    -5.3626, -5.5473, -6.5800, -9.2372, -8.5007, -13.2033,
    -6.3498, -2.9335, -15.9570, -6.9370, -7.6166, -6.9063, -4.4266
  ];
  v_cargo_types text[] := array[
    'Steel & metal', 'Construction materials', 'Food & produce',
    'Wood & furniture', 'General cargo', 'Refrigerated goods'
  ];
  v_vehicle_types text[] := array['Refrigerated', 'Curtainsider', 'Container truck', 'Tanker truck'];
  v_demo_cargo_types text[] := array[
    'Steel & metal', 'Construction materials', 'Food & produce',
    'Wood & furniture', 'General cargo', 'Refrigerated goods'
  ];
  v_origin_index integer;
  v_destination_index integer;
  v_capacity numeric(7,2);
  v_weight numeric(7,2);
  v_distance integer;
  v_pickup_date date;
  v_created_at timestamptz;
  v_shipment_status text;
  v_offer_status text;
  v_booking_status text;
  v_frequency text;
  v_frequency_days smallint[];
  v_vehicle_type text;
  v_truck_id uuid;
  v_truck_label text;
  v_shipment_id uuid;
  v_offer_id uuid;
  v_booking_id uuid;
  v_shipper_id uuid;
  v_offer_price integer;
  i integer;
begin
  select id into v_demo_shipper
  from public.profiles
  where role = 'shipper'
    and full_name = 'Demo Shipper'
    and company_name = 'Atlas Steel Trading'
  order by created_at
  limit 1;

  select id into v_efaix_shipper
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

  if v_demo_shipper is null or v_carrier is null then
    raise exception 'Expanded demo seed requires the Demo Shipper and Demo Carrier accounts.';
  end if;
  v_efaix_shipper := coalesce(v_efaix_shipper, v_demo_shipper);

  -- Give the demo carrier broad city coverage and a realistic vehicle mix.
  for i in 1..24 loop
    v_origin_index := ((i - 1) % cardinality(v_cities)) + 1;
    v_vehicle_type := v_vehicle_types[((i - 1) % cardinality(v_vehicle_types)) + 1];
    v_capacity := 18 + ((i % 5) * 3);

    insert into public.trucks (
      id, carrier_id, label, vehicle_type, adm_class, capacity_tonnes,
      home_city, destination_cities, cargo_types, available_from, is_available
    ) values (
      ('f0000000-0000-4000-8000-' || lpad(i::text, 12, '0'))::uuid,
      v_carrier,
      'Siftli Demo Fleet T-' || (800 + i)::text,
      v_vehicle_type,
      case when v_vehicle_type = 'Tanker truck' then 2 else 3 end,
      v_capacity,
      v_cities[v_origin_index],
      array_remove(v_cities, v_cities[v_origin_index]),
      v_demo_cargo_types,
      current_date - (i % 14),
      (i <= cardinality(v_cities) or (i % 8) <> 0)
    )
    on conflict (id) do update set
      carrier_id = excluded.carrier_id,
      label = excluded.label,
      vehicle_type = excluded.vehicle_type,
      adm_class = excluded.adm_class,
      capacity_tonnes = excluded.capacity_tonnes,
      home_city = excluded.home_city,
      destination_cities = excluded.destination_cities,
      cargo_types = excluded.cargo_types,
      available_from = excluded.available_from,
      is_available = excluded.is_available;
  end loop;

  for i in 1..60 loop
    v_origin_index := ((i * 7 - 1) % cardinality(v_cities)) + 1;
    v_destination_index := ((i * 11 + 4) % cardinality(v_cities)) + 1;
    if v_destination_index = v_origin_index then
      v_destination_index := (v_destination_index % cardinality(v_cities)) + 1;
    end if;

    v_weight := 2 + ((i % 9) * 1.4);
    v_distance := 90 + ((i * 137) % 1500);
    v_vehicle_type := 'Any compatible truck';
    v_shipper_id := case when i % 2 = 0 then v_efaix_shipper else v_demo_shipper end;
    v_shipment_id := ('f1000000-0000-4000-8000-' || lpad(i::text, 12, '0'))::uuid;
    v_offer_id := ('f2000000-0000-4000-8000-' || lpad(i::text, 12, '0'))::uuid;
    v_booking_id := ('f3000000-0000-4000-8000-' || lpad(i::text, 12, '0'))::uuid;

    if i <= 30 then
      v_shipment_status := 'requested';
      v_pickup_date := current_date + 1 + (i % 14);
      v_created_at := now() - ((i % 24 + 1) * interval '1 hour');
    elsif i <= 36 then
      v_shipment_status := 'accepted';
      v_pickup_date := current_date - 1;
      v_created_at := now() - ((i % 20 + 2) * interval '1 day');
    elsif i <= 44 then
      v_shipment_status := 'in_transit';
      v_pickup_date := current_date - (i % 12 + 1);
      v_created_at := now() - ((i % 24 + 5) * interval '1 day');
    elsif i <= 52 then
      v_shipment_status := 'delivered';
      v_pickup_date := current_date - (i % 25 + 8);
      v_created_at := now() - ((i % 35 + 14) * interval '1 day');
    else
      v_shipment_status := 'cancelled';
      v_pickup_date := current_date - (i % 20 + 3);
      v_created_at := now() - ((i % 30 + 10) * interval '1 day');
    end if;

    if i % 4 = 0 then
      v_frequency := 'once';
      v_frequency_days := array[]::smallint[];
    elsif i % 4 = 1 then
      v_frequency := 'daily';
      v_frequency_days := array[]::smallint[];
    elsif i % 4 = 2 then
      v_frequency := 'weekly';
      v_frequency_days := array[((i % 7) + 1)::smallint];
    else
      v_frequency := 'custom';
      v_frequency_days := array[1, 3, 5]::smallint[];
    end if;

    select id, label into v_truck_id, v_truck_label
    from public.trucks
    where carrier_id = v_carrier
      and home_city = v_cities[v_origin_index]
      and is_available
      and capacity_tonnes >= v_weight
    order by capacity_tonnes desc, id
    limit 1;
    if v_truck_id is null then
      raise exception 'No seeded truck covers % for shipment %.', v_cities[v_origin_index], i;
    end if;

    insert into public.shipments (
      id, shipper_id, origin, destination, pickup_latitude, pickup_longitude,
      cargo_type, pickup_date, weight_tonnes, vehicle_type,
      selected_truck_id, selected_carrier_name, selected_truck_label,
      indicative_price_mad, status, target_carrier_id, target_truck_id,
      distance_km, frequency, frequency_days, created_at, updated_at
    ) values (
      v_shipment_id,
      v_shipper_id,
      v_cities[v_origin_index],
      v_cities[v_destination_index],
      v_latitudes[v_origin_index],
      v_longitudes[v_origin_index],
      v_cargo_types[((i - 1) % cardinality(v_cargo_types)) + 1],
      v_pickup_date,
      v_weight,
      v_vehicle_type,
      case when v_shipment_status = 'requested' then null else v_truck_id::text end,
      case when v_shipment_status = 'requested' then null else 'Atlas Transport Demo' end,
      case when v_shipment_status = 'requested' then null else v_truck_label end,
      1800 + (v_distance * 7) + round(v_weight * 18)::integer,
      v_shipment_status,
      null,
      null,
      v_distance,
      v_frequency,
      v_frequency_days,
      v_created_at,
      now()
    )
    on conflict (id) do update set
      shipper_id = excluded.shipper_id,
      origin = excluded.origin,
      destination = excluded.destination,
      pickup_latitude = excluded.pickup_latitude,
      pickup_longitude = excluded.pickup_longitude,
      cargo_type = excluded.cargo_type,
      pickup_date = excluded.pickup_date,
      weight_tonnes = excluded.weight_tonnes,
      vehicle_type = excluded.vehicle_type,
      selected_truck_id = excluded.selected_truck_id,
      selected_carrier_name = excluded.selected_carrier_name,
      selected_truck_label = excluded.selected_truck_label,
      indicative_price_mad = excluded.indicative_price_mad,
      status = excluded.status,
      target_carrier_id = excluded.target_carrier_id,
      target_truck_id = excluded.target_truck_id,
      distance_km = excluded.distance_km,
      frequency = excluded.frequency,
      frequency_days = excluded.frequency_days,
      created_at = excluded.created_at,
      updated_at = excluded.updated_at;

    if i <= 24 or i > 30 then
      if i <= 8 then
        v_offer_status := 'pending';
      elsif i <= 16 then
        v_offer_status := 'countered';
      elsif i <= 24 then
        v_offer_status := 'declined';
      else
        v_offer_status := 'accepted';
      end if;

      v_offer_price := 1800 + (v_distance * 7) + round(v_weight * 18)::integer;
      insert into public.carrier_offers (
        id, shipment_id, carrier_id, truck_id, offered_price_mad,
        counter_price_mad, note, status, created_at, updated_at
      ) values (
        v_offer_id,
        v_shipment_id,
        v_carrier,
        v_truck_id,
        v_offer_price,
        case when v_offer_status = 'countered' then round(v_offer_price * 0.97)::integer else null end,
        'Siftli demo offer for carrier workflow testing.',
        v_offer_status,
        v_created_at + interval '30 minutes',
        now()
      )
      on conflict (id) do update set
        shipment_id = excluded.shipment_id,
        carrier_id = excluded.carrier_id,
        truck_id = excluded.truck_id,
        offered_price_mad = excluded.offered_price_mad,
        counter_price_mad = excluded.counter_price_mad,
        note = excluded.note,
        status = excluded.status,
        created_at = excluded.created_at,
        updated_at = excluded.updated_at;

      if v_shipment_status <> 'requested' then
        v_booking_status := case v_shipment_status
          when 'accepted' then 'confirmed'
          when 'in_transit' then 'in_transit'
          when 'delivered' then 'delivered'
          else 'cancelled'
        end;
        insert into public.bookings (
          id, shipment_id, offer_id, shipper_id, carrier_id, truck_id,
          accepted_price_mad, status, created_at, updated_at
        ) values (
          v_booking_id, v_shipment_id, v_offer_id, v_shipper_id, v_carrier,
          v_truck_id, v_offer_price, v_booking_status, v_created_at, now()
        )
        on conflict (id) do update set
          shipment_id = excluded.shipment_id,
          offer_id = excluded.offer_id,
          shipper_id = excluded.shipper_id,
          carrier_id = excluded.carrier_id,
          truck_id = excluded.truck_id,
          accepted_price_mad = excluded.accepted_price_mad,
          status = excluded.status,
          created_at = excluded.created_at,
          updated_at = excluded.updated_at;
      end if;
    end if;
  end loop;

  -- Seed a compact activity history without duplicating it on reruns.
  update public.shipment_events e
  set actor_id = s.shipper_id
  from public.shipments s
  where e.shipment_id = s.id
    and s.id::text like 'f1000000-%'
    and e.event_type = 'request_submitted'
    and e.details = 'Demo request seeded for Siftli testing.';

  insert into public.shipment_events (shipment_id, actor_id, event_type, details, created_at)
  select s.id, s.shipper_id, 'request_submitted',
         'Demo request seeded for Siftli testing.', s.created_at
  from public.shipments s
  where s.id::text like 'f1000000-%'
    and not exists (
      select 1 from public.shipment_events e
      where e.shipment_id = s.id and e.event_type = 'request_submitted'
        and e.details = 'Demo request seeded for Siftli testing.'
    );

  insert into public.shipment_events (shipment_id, actor_id, event_type, details, created_at)
  select o.shipment_id, o.carrier_id, 'offer_submitted',
         'Demo carrier offer submitted.', o.created_at
  from public.carrier_offers o
  where o.id::text like 'f2000000-%'
    and not exists (
      select 1 from public.shipment_events e
      where e.shipment_id = o.shipment_id and e.event_type = 'offer_submitted'
        and e.details = 'Demo carrier offer submitted.'
    );
end;
$expanded_demo_seed$;

-- Clearly labeled sample feedback for the Efaix shipper and demo carrier.
-- Create only enough demo completed bookings to give each profile 12 received reviews.
-- Every review is marked is_demo so it cannot be mistaken for customer feedback.
do $demo_review_seed$
declare
  v_shipper uuid;
  v_carrier uuid;
  v_truck uuid;
  v_truck_type text;
  v_truck_label text;
  v_pair_count integer;
  v_next integer := 1;
  v_shipment_id uuid;
  v_offer_id uuid;
  v_booking_id uuid;
  v_origin text;
  v_destination text;
  v_weight numeric;
  v_price integer;
  v_routes text[] := array[
    'Casablanca|Rabat', 'Tangier|Casablanca', 'Agadir|Marrakech', 'Fes|Kenitra',
    'Marrakech|Casablanca', 'Rabat|Oujda', 'Safi|El Jadida', 'Meknes|Agadir',
    'Kenitra|Fes', 'Casablanca|Agadir', 'Rabat|Marrakech', 'Tangier|Fes'
  ];
begin
  select id into v_shipper
  from public.profiles
  where role = 'shipper' and full_name = 'Adam Lachkar' and company_name = 'Efaix'
  order by created_at limit 1;

  if v_shipper is null then
    select id into v_shipper
    from public.profiles
    where role = 'shipper' and full_name = 'Demo Shipper' and company_name = 'Atlas Steel Trading'
    order by created_at limit 1;
  end if;

  select id into v_carrier
  from public.profiles
  where role = 'carrier' and full_name = 'Demo Carrier' and company_name = 'Atlas Transport Demo'
  order by created_at limit 1;

  select id, vehicle_type, label into v_truck, v_truck_type, v_truck_label
  from public.trucks
  where carrier_id = v_carrier
  order by capacity_tonnes desc, id
  limit 1;

  if v_shipper is null or v_carrier is null or v_truck is null then
    raise exception 'Demo review seed requires a demo shipper, carrier, and truck.';
  end if;

  select count(*)::integer into v_pair_count
  from public.bookings
  where shipper_id = v_shipper and carrier_id = v_carrier and status = 'delivered';

  while v_pair_count < 12 loop
    v_shipment_id := ('e5000000-0000-4000-8000-' || lpad(v_next::text, 12, '0'))::uuid;
    v_offer_id := ('e5000001-0000-4000-8000-' || lpad(v_next::text, 12, '0'))::uuid;
    v_booking_id := ('e5000002-0000-4000-8000-' || lpad(v_next::text, 12, '0'))::uuid;

    if exists (
      select 1 from public.bookings
      where id = v_booking_id and shipper_id = v_shipper and carrier_id = v_carrier and status = 'delivered'
    ) then
      v_next := v_next + 1;
      continue;
    end if;

    v_origin := split_part(v_routes[((v_next - 1) % cardinality(v_routes)) + 1], '|', 1);
    v_destination := split_part(v_routes[((v_next - 1) % cardinality(v_routes)) + 1], '|', 2);
    v_weight := 4 + ((v_next % 6) * 2)::numeric;
    v_price := 1800 + (v_next * 175);

    insert into public.shipments (
      id, shipper_id, origin, destination, cargo_type, pickup_date, weight_tonnes,
      vehicle_type, selected_truck_id, selected_carrier_name, selected_truck_label,
      indicative_price_mad, status, target_carrier_id, target_truck_id, distance_km,
      created_at, updated_at
    ) values (
      v_shipment_id, v_shipper, v_origin, v_destination, 'General cargo', current_date - (50 + v_next), v_weight,
      v_truck_type, v_truck::text, 'Atlas Transport Demo', v_truck_label,
      v_price, 'delivered', v_carrier, v_truck, 100 + (v_next * 37),
      now() - ((50 + v_next) * interval '1 day'), now() - ((48 + v_next) * interval '1 day')
    )
    on conflict (id) do update set
      shipper_id = excluded.shipper_id,
      origin = excluded.origin,
      destination = excluded.destination,
      cargo_type = excluded.cargo_type,
      pickup_date = excluded.pickup_date,
      weight_tonnes = excluded.weight_tonnes,
      vehicle_type = excluded.vehicle_type,
      selected_truck_id = excluded.selected_truck_id,
      selected_carrier_name = excluded.selected_carrier_name,
      selected_truck_label = excluded.selected_truck_label,
      indicative_price_mad = excluded.indicative_price_mad,
      status = excluded.status,
      target_carrier_id = excluded.target_carrier_id,
      target_truck_id = excluded.target_truck_id,
      distance_km = excluded.distance_km,
      created_at = excluded.created_at,
      updated_at = excluded.updated_at;

    insert into public.carrier_offers (
      id, shipment_id, carrier_id, truck_id, offered_price_mad, note, status,
      created_at, updated_at
    ) values (
      v_offer_id, v_shipment_id, v_carrier, v_truck, v_price,
      'Demo uniquement · avis et trajet de démonstration.', 'accepted',
      now() - ((49 + v_next) * interval '1 day'), now() - ((48 + v_next) * interval '1 day')
    )
    on conflict (id) do update set
      shipment_id = excluded.shipment_id,
      carrier_id = excluded.carrier_id,
      truck_id = excluded.truck_id,
      offered_price_mad = excluded.offered_price_mad,
      note = excluded.note,
      status = excluded.status,
      created_at = excluded.created_at,
      updated_at = excluded.updated_at;

    insert into public.bookings (
      id, shipment_id, offer_id, shipper_id, carrier_id, truck_id,
      accepted_price_mad, status, created_at, updated_at
    ) values (
      v_booking_id, v_shipment_id, v_offer_id, v_shipper, v_carrier, v_truck,
      v_price, 'delivered', now() - ((48 + v_next) * interval '1 day'), now() - ((48 + v_next) * interval '1 day')
    )
    on conflict (id) do update set
      shipment_id = excluded.shipment_id,
      offer_id = excluded.offer_id,
      shipper_id = excluded.shipper_id,
      carrier_id = excluded.carrier_id,
      truck_id = excluded.truck_id,
      accepted_price_mad = excluded.accepted_price_mad,
      status = excluded.status,
      created_at = excluded.created_at,
      updated_at = excluded.updated_at;

    select count(*)::integer into v_pair_count
    from public.bookings
    where shipper_id = v_shipper and carrier_id = v_carrier and status = 'delivered';
    v_next := v_next + 1;
  end loop;

  with review_templates (ordinal, shipper_rating, shipper_comment, carrier_rating, carrier_comment) as (
    values
      (1, 5, 'Chargement prêt et consignes de livraison très claires.', 5, 'Informations complètes et équipe disponible au chargement.'),
      (2, 5, 'Transport fiable, livraison dans le créneau prévu.', 5, 'Bonne coordination et accès au site bien indiqué.'),
      (3, 4, 'Bonne prestation ; un suivi supplémentaire aurait été utile.', 4, 'Marchandise bien préparée, avec une attente un peu longue.'),
      (4, 5, 'Prise en charge rapide et marchandises reçues en bon état.', 5, 'Chargement organisé et consignes faciles à suivre.'),
      (5, 5, 'Échanges professionnels du départ à la livraison.', 5, 'Expéditeur réactif, les documents étaient prêts.'),
      (6, 4, 'Livraison conforme. Le léger retard a été signalé à l’avance.', 4, 'Bonne collaboration, les documents ont été transmis après enlèvement.'),
      (7, 5, 'Camion adapté au chargement et chauffeur ponctuel.', 5, 'Équipe accueillante et chargement effectué sans difficulté.'),
      (8, 5, 'Très bonne organisation entre le chargement et la réception.', 5, 'Communication fluide pendant toute la course.'),
      (9, 4, 'Prestation sérieuse et suivi satisfaisant.', 4, 'Expédition conforme, attente raisonnable au quai.'),
      (10, 5, 'Chauffeur courtois, marchandise livrée sans incident.', 5, 'Très bonne organisation et instructions précises.'),
      (11, 5, 'Nous referons appel à ce transporteur.', 5, 'Coordonnées et consignes de livraison correctes.'),
      (12, 4, 'Bonne expérience générale, livraison conforme à la demande.', 4, 'Collaboration professionnelle tout au long du transport.')
  ),
  ordered_bookings as (
    select b.id, b.created_at,
           row_number() over (order by b.created_at, b.id)::integer as ordinal
    from public.bookings b
    where b.shipper_id = v_shipper and b.carrier_id = v_carrier and b.status = 'delivered'
    order by b.created_at, b.id
    limit 12
  ),
  demo_reviews as (
    select b.id as booking_id, v_shipper as reviewer_id, v_carrier as reviewee_id,
           t.shipper_rating as rating, t.shipper_comment as comment, b.created_at + interval '1 day' as created_at
    from ordered_bookings b join review_templates t using (ordinal)
    union all
    select b.id, v_carrier, v_shipper, t.carrier_rating, t.carrier_comment, b.created_at + interval '1 day'
    from ordered_bookings b join review_templates t using (ordinal)
  )
  insert into public.booking_reviews (
    booking_id, reviewer_id, reviewee_id, rating, comment, is_demo, created_at
  )
  select booking_id, reviewer_id, reviewee_id, rating, comment, true, created_at
  from demo_reviews
  on conflict (booking_id, reviewer_id) do nothing;
end;
$demo_review_seed$;
