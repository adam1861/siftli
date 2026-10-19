-- Preserve explicit verified city routes, then use the published tariff gate network
-- to find a best-effort route for other supported city pairs.

create table if not exists public.adm_city_toll_access_gates (
  city text not null,
  gate text not null,
  connection_note text not null,
  primary key (city, gate)
);

create table if not exists public.adm_toll_gate_connectors (
  gate_a text not null,
  gate_b text not null,
  connection_note text not null,
  primary key (gate_a, gate_b),
  check (upper(gate_a) <> upper(gate_b))
);

alter table public.adm_city_toll_access_gates enable row level security;
alter table public.adm_toll_gate_connectors enable row level security;
revoke all on table public.adm_city_toll_access_gates from public, anon, authenticated;
revoke all on table public.adm_toll_gate_connectors from public, anon, authenticated;

insert into public.adm_city_toll_access_gates (city, gate, connection_note)
values
  ('Casablanca', 'CASABLANCA', 'Casablanca city access to the ADM network'),
  ('Casablanca', 'NOUACEUR', 'A3 access serving Casablanca'),
  ('Marrakech', 'MARRAKECH PALMERAIE', 'Marrakech access to the ADM network'),
  ('Rabat', 'RABAT', 'Rabat access to the ADM network'),
  ('Tangier', 'TANGER OUEST', 'Tangier access to the ADM A5 corridor'),
  ('Fès', 'FES', 'Fès access to the ADM A2 corridor'),
  ('Agadir', 'AGADIR', 'Agadir access to the ADM A7 corridor'),
  ('Kenitra', 'KENITRA', 'Kénitra access to the ADM A5 corridor'),
  ('Oujda', 'OUJDA', 'Oujda access to the ADM A2 corridor'),
  ('Meknès', 'MEKNES OUEST', 'Meknès access to the ADM A2 corridor'),
  ('Safi', 'SAFI', 'Safi access to the ADM network'),
  ('ElJadida', 'EL JADIDA EST', 'El Jadida access to the ADM network'),
  ('Settat', 'SETTAT NORD', 'Settat access to the Casablanca corridor'),
  ('Settat', 'SETTAT CENTRE', 'Settat access to the Marrakech corridor'),
  ('BeniMellal', 'BENI MELLAL', 'Beni Mellal access to the ADM A4 corridor'),
  ('Tétouan', 'TETOUAN', 'Tétouan access to the ADM A7 corridor'),
  ('Tétouan', 'TANGER OUEST', 'Road access from Tétouan to the northern ADM A5 corridor'),
  ('Nador', 'GUERCIF', 'Road access from Nador to the ADM A2 corridor at Guercif'),
  ('Nador', 'OUJDA', 'Road access from Nador to the ADM A2 corridor at Oujda'),
  ('Laayoune', 'AGADIR', 'Non-tolled approach from Laayoune to the southern ADM network')
on conflict (city, gate) do update
set connection_note = excluded.connection_note;

insert into public.adm_toll_gate_connectors (gate_a, gate_b, connection_note)
values
  ('KENITRA', 'KENITRA NORD', 'ADM A5 corridor transition at Kénitra; no separate connecting tariff is published'),
  ('RABAT', 'SIDI ALLAL EL BAHRAOUI', 'Road access from Rabat to the ADM A2 corridor; no separate connecting tariff is published'),
  ('CASABLANCA', 'NOUACEUR', 'Road access from Casablanca to the ADM A3 corridor; no separate connecting tariff is published'),
  ('AMSKROUD', 'ECHANGEUR AMSKROUD', 'ADM A3/A7 interchange; no separate connecting tariff is published')
on conflict (gate_a, gate_b) do update
set connection_note = excluded.connection_note;

drop function if exists public.get_adm_toll_quote(text, text, smallint);

create function public.get_adm_toll_quote(
  p_origin_city text,
  p_destination_city text,
  p_vehicle_class smallint default null,
  p_route_distance_km numeric default null
)
returns table (
  quote_status text,
  total_amount_mad numeric,
  vehicle_class smallint,
  legs jsonb,
  source_url text,
  source_checked_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_leg_count integer;
  v_tariff_count integer;
  v_total numeric;
  v_legs jsonb;
  v_checked_at timestamptz;
  v_origin_gates text[];
  v_destination_gates text[];
  v_distances jsonb := '{}'::jsonb;
  v_predecessors jsonb := '{}'::jsonb;
  v_visited text[] := array[]::text[];
  v_current_gate text;
  v_current_distance numeric;
  v_neighbor_gate text;
  v_previous_gate text;
  v_alternative numeric;
  v_reached_gate text;
  v_path text[];
  v_path_cost numeric;
  v_routing_class smallint := 3;
  v_edge record;
begin
  if p_vehicle_class is not null and p_vehicle_class not in (1, 2, 3) then
    raise exception 'ADM vehicle class must be 1, 2 or 3';
  end if;

  -- Explicit mappings are maintained for routes checked against ADM's published grid.
  select
    count(*)::integer,
    count(t.entry_gate)::integer,
    sum(case p_vehicle_class when 1 then t.class_1_mad when 2 then t.class_2_mad when 3 then t.class_3_mad else null end),
    jsonb_agg(jsonb_build_object(
      'entry_gate', l.entry_gate,
      'exit_gate', l.exit_gate,
      'amount_mad', case p_vehicle_class when 1 then t.class_1_mad when 2 then t.class_2_mad when 3 then t.class_3_mad else null end,
      'source_url', t.source_url,
      'source_checked_at', t.source_checked_at,
      'mapping_method', 'verified_city_route'
    ) order by l.leg_order),
    max(t.source_checked_at)
  into v_leg_count, v_tariff_count, v_total, v_legs, v_checked_at
  from public.adm_city_route_toll_legs as l
  left join public.adm_toll_tariffs as t
    on (upper(t.entry_gate) = upper(l.entry_gate) and upper(t.exit_gate) = upper(l.exit_gate))
    or (upper(t.entry_gate) = upper(l.exit_gate) and upper(t.exit_gate) = upper(l.entry_gate))
  where lower(btrim(l.origin_city)) = lower(btrim(coalesce(p_origin_city, '')))
    and lower(btrim(l.destination_city)) = lower(btrim(coalesce(p_destination_city, '')));

  if v_leg_count > 0 then
    if v_tariff_count <> v_leg_count then
      return query select 'tariff_unavailable', null::numeric, p_vehicle_class, v_legs,
        'https://www.adm.co.ma/fr/grille-tarifaire-sur-le-reseau'::text, v_checked_at;
      return;
    end if;
    if p_vehicle_class is null then
      return query select 'class_required', null::numeric, null::smallint, v_legs,
        'https://www.adm.co.ma/fr/grille-tarifaire-sur-le-reseau'::text, v_checked_at;
      return;
    end if;
    return query select 'priced', coalesce(v_total, 0), p_vehicle_class, v_legs,
      'https://www.adm.co.ma/fr/grille-tarifaire-sur-le-reseau'::text, v_checked_at;
    return;
  end if;

  -- Resolve an approximate toll path from the published ADM gate-to-gate graph.
  select array_agg(a.gate order by a.gate)
  into v_origin_gates
  from public.adm_city_toll_access_gates as a
  where lower(btrim(a.city)) = lower(btrim(coalesce(p_origin_city, '')));

  select array_agg(a.gate order by a.gate)
  into v_destination_gates
  from public.adm_city_toll_access_gates as a
  where lower(btrim(a.city)) = lower(btrim(coalesce(p_destination_city, '')));

  if coalesce(array_length(v_origin_gates, 1), 0) = 0
    or coalesce(array_length(v_destination_gates, 1), 0) = 0 then
    return query select 'route_unmapped', null::numeric, p_vehicle_class, null::jsonb,
      'https://www.adm.co.ma/fr/grille-tarifaire-sur-le-reseau'::text, null::timestamptz;
    return;
  end if;

  -- Shared ADM access point means the city-to-city approach uses no ADM toll section.
  if v_origin_gates && v_destination_gates then
    if p_vehicle_class is null then
      return query select 'class_required', null::numeric, null::smallint, '[]'::jsonb,
        'https://www.adm.co.ma/fr/grille-tarifaire-sur-le-reseau'::text, null::timestamptz;
    else
      return query select 'priced', 0::numeric, p_vehicle_class, '[]'::jsonb,
        'https://www.adm.co.ma/fr/grille-tarifaire-sur-le-reseau'::text, null::timestamptz;
    end if;
    return;
  end if;

  select jsonb_object_agg(gate, 0)
  into v_distances
  from unnest(v_origin_gates) as gates(gate);

  loop
    select d.key, d.value::numeric
    into v_current_gate, v_current_distance
    from jsonb_each_text(v_distances) as d(key, value)
    where not (d.key = any(v_visited))
    order by d.value::numeric
    limit 1;

    if v_current_gate is null then
      exit;
    end if;

    if v_current_gate = any(v_destination_gates) then
      v_reached_gate := v_current_gate;
      exit;
    end if;

    v_visited := array_append(v_visited, v_current_gate);

    for v_edge in
      select candidate.neighbor_gate, min(candidate.amount_mad) as amount_mad
      from (
        select
          case when upper(t.entry_gate) = upper(v_current_gate) then t.exit_gate else t.entry_gate end as neighbor_gate,
          case v_routing_class when 1 then t.class_1_mad when 2 then t.class_2_mad else t.class_3_mad end as amount_mad
        from public.adm_toll_tariffs as t
        where upper(t.entry_gate) = upper(v_current_gate)
          or upper(t.exit_gate) = upper(v_current_gate)

        union all

        select
          case when upper(c.gate_a) = upper(v_current_gate) then c.gate_b else c.gate_a end as neighbor_gate,
          0::numeric as amount_mad
        from public.adm_toll_gate_connectors as c
        where (upper(c.gate_a) = upper(v_current_gate) or upper(c.gate_b) = upper(v_current_gate))
          and not exists (
            select 1
            from public.adm_toll_tariffs as t
            where (upper(t.entry_gate) = upper(c.gate_a) and upper(t.exit_gate) = upper(c.gate_b))
              or (upper(t.entry_gate) = upper(c.gate_b) and upper(t.exit_gate) = upper(c.gate_a))
          )
      ) as candidate
      group by candidate.neighbor_gate
    loop
      v_neighbor_gate := v_edge.neighbor_gate;
      if v_neighbor_gate = any(v_visited) then
        continue;
      end if;

      v_alternative := v_current_distance + v_edge.amount_mad;
      if not (v_distances ? v_neighbor_gate)
        or v_alternative < (v_distances ->> v_neighbor_gate)::numeric then
        v_distances := jsonb_set(v_distances, array[v_neighbor_gate], to_jsonb(v_alternative), true);
        v_predecessors := jsonb_set(v_predecessors, array[v_neighbor_gate], to_jsonb(v_current_gate), true);
      end if;
    end loop;
  end loop;

  if v_reached_gate is null then
    return query select 'route_unmapped', null::numeric, p_vehicle_class, null::jsonb,
      'https://www.adm.co.ma/fr/grille-tarifaire-sur-le-reseau'::text, null::timestamptz;
    return;
  end if;

  v_path_cost := (v_distances ->> v_reached_gate)::numeric;
  v_path := array[v_reached_gate];
  while not (v_path[1] = any(v_origin_gates)) loop
    v_previous_gate := v_predecessors ->> v_path[1];
    if v_previous_gate is null then
      return query select 'route_unmapped', null::numeric, p_vehicle_class, null::jsonb,
        'https://www.adm.co.ma/fr/grille-tarifaire-sur-le-reseau'::text, null::timestamptz;
      return;
    end if;
    v_path := array_prepend(v_previous_gate, v_path);
  end loop;

  -- Reject a toll-only detour when its class-3 cost is implausibly high for the
  -- road distance estimate; explicit ADM city routes above remain authoritative.
  if p_route_distance_km is not null and p_route_distance_km > 0
    and v_path_cost > p_route_distance_km * 0.90 then
    return query select 'route_unmapped', null::numeric, p_vehicle_class, null::jsonb,
      'https://www.adm.co.ma/fr/grille-tarifaire-sur-le-reseau'::text, null::timestamptz;
    return;
  end if;

  select
    coalesce(jsonb_agg(jsonb_build_object(
      'entry_gate', pair.entry_gate,
      'exit_gate', pair.exit_gate,
      'amount_mad', case when p_vehicle_class is null then null else tariff.amount_mad end,
      'source_url', tariff.source_url,
      'source_checked_at', tariff.source_checked_at,
      'mapping_method', 'estimated_gate_network'
    ) order by pair.step_order) filter (where tariff.entry_gate is not null), '[]'::jsonb),
    max(tariff.source_checked_at)
  into v_legs, v_checked_at
  from (
    select a.gate as entry_gate, b.gate as exit_gate, a.ordinality as step_order
    from unnest(v_path) with ordinality as a(gate, ordinality)
    join unnest(v_path) with ordinality as b(gate, ordinality)
      on b.ordinality = a.ordinality + 1
  ) as pair
  left join lateral (
    select
      t.entry_gate,
      t.exit_gate,
      case p_vehicle_class when 1 then t.class_1_mad when 2 then t.class_2_mad when 3 then t.class_3_mad else null end as amount_mad,
      t.source_url,
      t.source_checked_at
    from public.adm_toll_tariffs as t
    where (upper(t.entry_gate) = upper(pair.entry_gate) and upper(t.exit_gate) = upper(pair.exit_gate))
      or (upper(t.entry_gate) = upper(pair.exit_gate) and upper(t.exit_gate) = upper(pair.entry_gate))
    order by case v_routing_class when 1 then t.class_1_mad when 2 then t.class_2_mad else t.class_3_mad end,
      t.entry_gate, t.exit_gate
    limit 1
  ) as tariff on true;

  if p_vehicle_class is null then
    return query select 'class_required', null::numeric, null::smallint, v_legs,
      'https://www.adm.co.ma/fr/grille-tarifaire-sur-le-reseau'::text, v_checked_at;
    return;
  end if;

  select coalesce(sum((leg ->> 'amount_mad')::numeric), 0)
  into v_total
  from jsonb_array_elements(v_legs) as items(leg);

  return query select 'priced', v_total, p_vehicle_class, v_legs,
    'https://www.adm.co.ma/fr/grille-tarifaire-sur-le-reseau'::text, v_checked_at;
end;
$$;

revoke all on function public.get_adm_toll_quote(text, text, smallint, numeric) from public;
grant execute on function public.get_adm_toll_quote(text, text, smallint, numeric) to anon, authenticated;
