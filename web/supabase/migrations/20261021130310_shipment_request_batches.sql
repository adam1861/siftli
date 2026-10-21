alter table public.shipments
  add column request_batch_id uuid;

comment on column public.shipments.request_batch_id is
  'Groups per-truck shipment requests submitted together from one daily request form.';

create index shipments_request_batch_id_idx
  on public.shipments (request_batch_id)
  where request_batch_id is not null;
