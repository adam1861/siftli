create table if not exists public.booking_reviews (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null references public.bookings(id) on delete cascade,
  reviewer_id uuid not null references public.profiles(id) on delete cascade,
  reviewee_id uuid not null references public.profiles(id) on delete cascade,
  rating smallint not null check (rating between 1 and 5),
  comment text not null default '' check (char_length(comment) <= 1000),
  created_at timestamptz not null default now(),
  constraint booking_reviews_distinct_parties check (reviewer_id <> reviewee_id),
  constraint booking_reviews_one_per_reviewer unique (booking_id, reviewer_id)
);

create index if not exists booking_reviews_reviewee_created_idx
  on public.booking_reviews (reviewee_id, created_at desc);

alter table public.booking_reviews enable row level security;

revoke all on public.booking_reviews from anon, authenticated;
grant select on public.booking_reviews to authenticated;

drop policy if exists "Booking participants can read their reviews" on public.booking_reviews;
create policy "Booking participants can read their reviews"
  on public.booking_reviews
  for select
  to authenticated
  using (reviewer_id = (select auth.uid()) or reviewee_id = (select auth.uid()));

create or replace function public.submit_booking_review(
  p_booking_id uuid,
  p_rating integer,
  p_comment text default ''
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_shipper uuid;
  v_carrier uuid;
  v_status text;
  v_reviewee uuid;
  v_comment text := pg_catalog.btrim(coalesce(p_comment, ''));
  v_review_id uuid;
begin
  if v_actor is null then
    raise exception 'Authentication required';
  end if;

  if p_rating is null or p_rating < 1 or p_rating > 5 then
    raise exception 'Rating must be between 1 and 5';
  end if;

  if pg_catalog.char_length(v_comment) > 1000 then
    raise exception 'Review comment must be 1000 characters or fewer';
  end if;

  select b.shipper_id, b.carrier_id, b.status
    into v_shipper, v_carrier, v_status
    from public.bookings b
    where b.id = p_booking_id;

  if not found then
    raise exception 'Booking not found';
  end if;

  if v_status <> 'delivered' then
    raise exception 'Reviews are available after delivery';
  end if;

  if v_actor = v_shipper then
    v_reviewee := v_carrier;
  elsif v_actor = v_carrier then
    v_reviewee := v_shipper;
  else
    raise exception 'Only booking participants can leave a review';
  end if;

  insert into public.booking_reviews (booking_id, reviewer_id, reviewee_id, rating, comment)
  values (p_booking_id, v_actor, v_reviewee, p_rating, v_comment)
  returning id into v_review_id;

  return v_review_id;
end;
$$;

revoke all on function public.submit_booking_review(uuid, integer, text) from public, anon;
grant execute on function public.submit_booking_review(uuid, integer, text) to authenticated;

create or replace function public.get_profile_review_summaries(p_profile_ids uuid[])
returns table (profile_id uuid, average_rating numeric, review_count bigint)
language sql
stable
security definer
set search_path = ''
as $$
  select requested.profile_id,
         coalesce(pg_catalog.round(pg_catalog.avg(r.rating)::numeric, 1), 0) as average_rating,
         pg_catalog.count(r.id) as review_count
    from (
      select distinct candidate.profile_id
        from pg_catalog.unnest(coalesce(p_profile_ids, array[]::uuid[])) as candidate(profile_id)
        where candidate.profile_id is not null
      limit 200
    ) requested
    left join public.booking_reviews r on r.reviewee_id = requested.profile_id
    group by requested.profile_id;
$$;

revoke all on function public.get_profile_review_summaries(uuid[]) from public, anon;
grant execute on function public.get_profile_review_summaries(uuid[]) to authenticated;
