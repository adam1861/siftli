-- Map Tétouan–Rabat to the ADM A5 legs used by the same northern corridor
-- as Tangier–Rabat. The approach from Tétouan to Tanger Ouest is not an ADM toll leg.
-- The amounts are resolved from the official gate tariff table by vehicle class.
insert into public.adm_city_route_toll_legs
  (origin_city, destination_city, leg_order, entry_gate, exit_gate, mapping_note)
values
  ('Tétouan', 'Rabat', 1, 'TANGER OUEST', 'KENITRA NORD', 'ADM A5 north corridor; access from Tétouan to Tanger Ouest is outside the tolled ADM legs'),
  ('Tétouan', 'Rabat', 2, 'KENITRA', 'RABAT', 'ADM A5 Rabat–Kénitra published corridor'),
  ('Rabat', 'Tétouan', 1, 'RABAT', 'KENITRA', 'ADM A5 Rabat–Kénitra published corridor'),
  ('Rabat', 'Tétouan', 2, 'KENITRA NORD', 'TANGER OUEST', 'ADM A5 north corridor; access from Tanger Ouest to Tétouan is outside the tolled ADM legs')
on conflict (origin_city, destination_city, leg_order) do update
set entry_gate = excluded.entry_gate,
    exit_gate = excluded.exit_gate,
    mapping_note = excluded.mapping_note;
