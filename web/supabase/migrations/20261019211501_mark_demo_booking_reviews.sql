alter table public.booking_reviews
  add column if not exists is_demo boolean not null default false;

comment on column public.booking_reviews.is_demo is
  'True for synthetic feedback inserted only to demonstrate ratings in Siftli demo accounts.';
