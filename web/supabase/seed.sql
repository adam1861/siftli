-- Re-runnable Siftli demo data for the Supabase-backed workspaces.
-- Uses only the named demo accounts; real shipper profiles are left untouched.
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
    (v_truck_flatbed, v_carrier, 'Volvo FH 460 · T-101', 'Flatbed', 32, 'Casablanca', array['Marrakech','Rabat','Fes'], array['Steel & metal','Construction materials','General cargo'], current_date - 20, true),
    (v_truck_curtainsider, v_carrier, 'Mercedes Actros · T-202', 'Curtainsider', 20, 'Tangier', array['Rabat','Casablanca','Agadir'], array['Construction materials','General cargo'], current_date - 14, true),
    (v_truck_refrigerated, v_carrier, 'Scania P410 Frigo · T-303', 'Refrigerated', 12, 'Agadir', array['Casablanca','Marrakech'], array['Food & produce','Refrigerated goods'], current_date - 10, true),
    (v_truck_box, v_carrier, 'Iveco Eurocargo · T-404', 'Box truck', 8, 'Fes', array['Casablanca','Rabat','Meknes'], array['Wood & furniture','General cargo'], current_date - 8, true),
    (v_truck_marrakech, v_carrier, 'Renault Trucks T · T-505', 'Curtainsider', 22, 'Marrakech', array['Tangier','Rabat','Casablanca'], array['General cargo','Construction materials'], current_date - 5, true),
    (v_truck_rabat, v_carrier, 'MAN TGL · T-606', 'Box truck', 5, 'Rabat', array['Fes','Casablanca','Kenitra'], array['Wood & furniture','General cargo'], current_date - 3, true),
    (v_truck_paused, v_carrier, 'DAF CF · T-707', 'Flatbed', 18, 'Kenitra', array['Casablanca','Fes'], array['Steel & metal','General cargo'], current_date + 7, false)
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
    (v_s1, v_shipper, 'Casablanca', 'Marrakech', 33.5731, -7.5898, 'Steel & metal', current_date + 2, 18.50, 'Flatbed', null, null, null, 4380, 'requested', null, null, 243, now() - interval '1 hour', now()),
    (v_s2, v_shipper, 'Tangier', 'Rabat', 35.7595, -5.8340, 'Construction materials', current_date + 4, 12.00, 'Curtainsider', null, null, null, 3920, 'requested', null, null, 250, now() - interval '2 hours', now()),
    (v_s3, v_shipper, 'Agadir', 'Casablanca', 30.4278, -9.5981, 'Food & produce', current_date + 5, 8.00, 'Refrigerated', null, null, null, 4960, 'requested', null, null, 466, now() - interval '3 hours', now()),
    (v_s4, v_shipper, 'Fes', 'Casablanca', 34.0181, -5.0078, 'Wood & furniture', current_date + 3, 4.80, 'Box truck', null, null, null, 2860, 'requested', null, null, 292, now() - interval '4 hours', now()),
    (v_s5, v_shipper, 'Casablanca', 'Rabat', 33.5731, -7.5898, 'Steel & metal', current_date + 1, 20.00, 'Flatbed', v_truck_flatbed::text, 'Atlas Transport Demo', 'Volvo FH 460 · T-101', 3650, 'accepted', v_carrier, v_truck_flatbed, 87, now() - interval '2 days', now()),
    (v_s6, v_shipper, 'Marrakech', 'Tangier', 31.6295, -7.9811, 'General cargo', current_date - 1, 10.00, 'Curtainsider', v_truck_marrakech::text, 'Atlas Transport Demo', 'Renault Trucks T · T-505', 6220, 'in_transit', v_carrier, v_truck_marrakech, 580, now() - interval '4 days', now()),
    (v_s7, v_shipper, 'Rabat', 'Fes', 34.0209, -6.8416, 'Wood & furniture', current_date - 7, 4.00, 'Box truck', v_truck_rabat::text, 'Atlas Transport Demo', 'MAN TGL · T-606', 3140, 'delivered', v_carrier, v_truck_rabat, 207, now() - interval '10 days', now()),
    (v_s8, v_shipper, 'Casablanca', 'Fes', 33.5731, -7.5898, 'Construction materials', current_date - 10, 16.00, 'Flatbed', v_truck_flatbed::text, 'Atlas Transport Demo', 'Volvo FH 460 · T-101', 4780, 'cancelled', v_carrier, v_truck_flatbed, 289, now() - interval '12 days', now()),
    (v_s9, v_shipper, 'Casablanca', 'Marrakech', 33.5731, -7.5898, 'General cargo', current_date + 6, 7.00, 'Flatbed', null, null, null, 3460, 'requested', null, null, 243, now() - interval '30 minutes', now()),
    (v_s10, v_shipper, 'Fes', 'Meknes', 34.0181, -5.0078, 'General cargo', current_date + 7, 3.50, 'Box truck', null, null, null, 1840, 'requested', null, null, 65, now() - interval '20 minutes', now())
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
