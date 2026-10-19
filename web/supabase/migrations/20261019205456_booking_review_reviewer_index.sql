create index if not exists booking_reviews_reviewer_created_idx
  on public.booking_reviews (reviewer_id, created_at desc);
