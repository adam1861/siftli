-- Shippers may inspect verification files for a carrier that responded to one of
-- their own shipment requests. The files remain private to the owner, admins,
-- and the shipper who received that carrier's offer.
create index if not exists carrier_documents_carrier_created_idx
  on public.carrier_documents (carrier_id, created_at desc);

create policy "Shippers can read documents from carriers on their offers"
  on public.carrier_documents for select to authenticated
  using (
    exists (
      select 1
      from public.carrier_offers as offer
      join public.shipments as shipment on shipment.id = offer.shipment_id
      where offer.carrier_id = carrier_documents.carrier_id
        and shipment.shipper_id = (select auth.uid())
        and offer.status in ('pending', 'accepted')
        and (carrier_documents.truck_id is null or carrier_documents.truck_id = offer.truck_id)
    )
  );

create policy "Shippers can download documents from carriers on their offers"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'carrier-documents'
    and exists (
      select 1
      from public.carrier_documents as document
      join public.carrier_offers as offer on offer.carrier_id = document.carrier_id
      join public.shipments as shipment on shipment.id = offer.shipment_id
      where document.storage_path = storage.objects.name
        and shipment.shipper_id = (select auth.uid())
        and offer.status in ('pending', 'accepted')
        and (document.truck_id is null or document.truck_id = offer.truck_id)
    )
  );

-- Once an offer becomes a booking, its two parties can see each other's
-- contact profile so the carrier can coordinate loading with the shipper.
create policy "Booking participants can read each other's contact profiles"
  on public.profiles for select to authenticated
  using (
    exists (
      select 1
      from public.bookings as booking
      where (booking.shipper_id = (select auth.uid()) and booking.carrier_id = profiles.id)
         or (booking.carrier_id = (select auth.uid()) and booking.shipper_id = profiles.id)
    )
  );
