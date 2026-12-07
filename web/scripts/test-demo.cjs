/* eslint-disable @typescript-eslint/no-require-imports -- CommonJS is needed to reload the transpiled browser modules in these Node tests. */
const { test, beforeEach, after } = require('node:test');
const assert = require('node:assert/strict');
const { mkdtempSync, readFileSync, writeFileSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const ts = require('typescript');

// Run the actual browser domain code without a database or web server.
const output = mkdtempSync(join(tmpdir(), 'siftli-demo-test-'));
for (const file of ['demo-store', 'demo-routes', 'pricing', 'carrier-documents']) {
  writeFileSync(join(output, `${file}.js`), ts.transpileModule(readFileSync(join(__dirname, `../src/lib/${file}.ts`), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText);
}
after(() => rmSync(output, { recursive: true, force: true }));
const values = new Map();
global.window = new EventTarget();
window.localStorage = { getItem: (key) => values.get(key) ?? null, setItem: (key, value) => values.set(key, value), removeItem: (key) => values.delete(key) };
const store = require(join(output, 'demo-store.js'));
const { missingCompanyDocumentRequirements, isTruckDocumentEligible } = require(join(output, 'carrier-documents.js'));
const success = (result) => { assert.equal(result.error, null); return result.data; };
beforeEach(() => { success(store.resetDemo()); });

test('all roles open with usable fictional records and an eligible fleet', () => {
  for (const role of ['shipper', 'carrier', 'admin']) assert.equal(store.demoWorkspace(role).profile.role, role);
  const carrier = store.demoWorkspace('carrier');
  assert.deepEqual(missingCompanyDocumentRequirements(carrier.documents), []);
  assert.ok(carrier.trucks.every((truck) => isTruckDocumentEligible(truck, carrier.documents)));
  assert.ok(store.demoWorkspace('admin').carrierProfiles.some((p) => p.verification_status === 'pending'));
});

test('a request travels across roles through response, booking, delivery and review', () => {
  const template = store.readDemo().shipments.find((s) => s.id === 'demo-open');
  const created = success(store.insertDemo('shipments', { ...template, id: undefined, pickup_date: template.pickup_date, destination: 'Fès' }));
  // Generated IDs cannot be overwritten by an undefined value from an input object.
  assert.ok(created.id);
  const offerId = success(store.demoAction('carrier_respond_to_shipment', { p_shipment_id: created.id, p_truck_id: 'demo-truck-1', p_accept: true }, 'carrier'));
  assert.ok(store.demoWorkspace('shipper').offers.some((o) => o.id === offerId));
  const bookingId = success(store.demoAction('shipper_select_carrier_offer', { p_offer_id: offerId, p_documents_verified: true }, 'shipper'));
  const booking = store.demoWorkspace('carrier').bookings.find((b) => b.id === bookingId);
  assert.equal(booking.shipment.destination, 'Fès');
  assert.equal(booking.shipper.id, store.demoProfileIds.shipper);
  success(store.demoAction('update_booking_status', { p_booking_id: bookingId, p_status: 'in_transit' }, 'carrier'));
  success(store.demoAction('update_booking_status', { p_booking_id: bookingId, p_status: 'delivered' }, 'carrier'));
  success(store.demoAction('submit_booking_review', { p_booking_id: bookingId, p_rating: 5, p_comment: 'Demo delivery' }, 'shipper'));
  assert.equal(store.demoWorkspace('carrier').ratingSummaries[store.demoProfileIds.carrier].average, 5);
  assert.equal(store.demoWorkspace('admin').bookings.find((b) => b.id === bookingId).status, 'delivered');
});

test('the seeded return load gets a cheaper offer without the carrier margin', () => {
  const shipment = store.readDemo().shipments.find((s) => s.id === 'demo-return');
  const offerId = success(store.demoAction('carrier_respond_to_shipment', { p_shipment_id: shipment.id, p_truck_id: 'demo-truck-0', p_accept: true, p_return_from_booking_id: 'demo-booking-0' }, 'carrier'));
  const offer = store.demoWorkspace('shipper').offers.find((o) => o.id === offerId);
  assert.ok(offer.offered_price_mad < shipment.indicative_price_mad);
  assert.equal(offer.offered_price_mad, shipment.carrier_cost_mad + Math.round(shipment.carrier_cost_mad * shipment.siftli_commission_percent / 100));
  success(store.demoAction('shipper_select_carrier_offer', { p_offer_id: offerId }, 'shipper'));
});

test('return loads enforce the five-hour turnaround and reverse route', () => {
  const outbound = store.readDemo().shipments.find((s) => s.id === 'demo-outbound');
  success(store.updateDemo('shipments', 'demo-return', { pickup_date: outbound.pickup_date, pickup_time: '09:00' }));
  const result = store.demoAction('carrier_respond_to_shipment', { p_shipment_id: 'demo-return', p_truck_id: 'demo-truck-0', p_accept: true, p_return_from_booking_id: 'demo-booking-0' }, 'carrier');
  assert.match(result.error.message, /five hours/);
  assert.equal(store.readDemo().carrier_offers.some((o) => o.shipment_id === 'demo-return'), false);
});

test('a booking cannot be duplicated, removed, or skipped straight to delivery', () => {
  assert.ok(store.demoAction('shipper_select_carrier_offer', { p_offer_id: 'demo-offer-0' }, 'shipper').error);
  assert.ok(store.demoAction('remove_unbooked_shipment', { p_shipment_id: 'demo-outbound' }, 'shipper').error);
  assert.ok(store.demoAction('update_booking_status', { p_booking_id: 'demo-booking-0', p_status: 'delivered' }, 'carrier').error);
  assert.equal(store.readDemo().bookings.length, 2);
});

test('overlapping requests cannot book the same truck twice', () => {
  const template = store.readDemo().shipments.find((s) => s.id === 'demo-open');
  const first = success(store.insertDemo('shipments', { ...template, id: 'overlap-one' }));
  const second = success(store.insertDemo('shipments', { ...template, id: 'overlap-two' }));
  const respond = (shipment) => success(store.demoAction('carrier_respond_to_shipment', { p_shipment_id: shipment.id, p_truck_id: 'demo-truck-1', p_accept: true }, 'carrier'));
  const firstOffer = respond(first);
  const secondOffer = respond(second);
  success(store.demoAction('shipper_select_carrier_offer', { p_offer_id: firstOffer }, 'shipper'));
  assert.ok(store.demoAction('shipper_select_carrier_offer', { p_offer_id: secondOffer }, 'shipper').error);
});

test('pricing changes affect new quotes and retain existing price snapshots', () => {
  const old = store.readDemo().shipments.find((s) => s.id === 'demo-open');
  success(store.demoAction('admin_update_pricing_parameters', { p_parameters: { diesel_price_mad: 20 } }, 'admin'));
  const created = success(store.insertDemo('shipments', { origin: old.origin, destination: old.destination, weight_tonnes: old.weight_tonnes, vehicle_type: old.vehicle_type }));
  assert.ok(created.indicative_price_mad > old.indicative_price_mad);
  assert.equal(store.readDemo().shipments.find((s) => s.id === old.id).indicative_price_mad, old.indicative_price_mad);
});

test('edits persist across a fresh module load and reset restores sample data', () => {
  success(store.updateDemo('profiles', store.demoProfileIds.shipper, { company_name: 'Browser test company' }));
  delete require.cache[require.resolve(join(output, 'demo-store.js'))];
  const fresh = require(join(output, 'demo-store.js'));
  assert.equal(fresh.demoWorkspace('shipper').profile.company_name, 'Browser test company');
  success(store.resetDemo());
  assert.equal(store.demoWorkspace('shipper').profile.company_name, 'Demo Shipper Company');
});

test('unavailable browser storage leaves the demo usable for the current visit', () => {
  const setItem = window.localStorage.setItem;
  window.localStorage.setItem = () => { throw new Error('Storage blocked'); };
  try {
    success(store.updateDemo('profiles', store.demoProfileIds.shipper, { company_name: 'Session only' }));
    assert.equal(store.isDemoSessionOnly(), true);
    assert.equal(store.demoWorkspace('shipper').profile.company_name, 'Session only');
  } finally { window.localStorage.setItem = setItem; }
});

test('corrupted saved JSON recovers without crashing', () => {
  values.set(store.DEMO_STORAGE_KEY, '{invalid');
  delete require.cache[require.resolve(join(output, 'demo-store.js'))];
  const fresh = require(join(output, 'demo-store.js'));
  assert.equal(fresh.demoWorkspace('admin').profile.role, 'admin');
});
