-- Fix city names whose accents were lost while importing the original ADM route map.
update public.adm_city_route_toll_legs
set origin_city = case
      when origin_city = 'F?s' then U&'F\00E8s'
      when origin_city = 'Mekn?s' then U&'Mekn\00E8s'
      else origin_city
    end,
    destination_city = case
      when destination_city = 'F?s' then U&'F\00E8s'
      when destination_city = 'Mekn?s' then U&'Mekn\00E8s'
      else destination_city
    end
where origin_city in ('F?s', 'Mekn?s')
   or destination_city in ('F?s', 'Mekn?s');