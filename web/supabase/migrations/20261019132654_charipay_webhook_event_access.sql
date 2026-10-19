create index charipay_webhook_events_payment_id_idx
  on public.charipay_webhook_events (payment_id);

create policy "Service role can manage ChariPay webhook events"
  on public.charipay_webhook_events for all to service_role
  using (true)
  with check (true);
