import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { extractWaitPair, pairProduct } from './wait-pair.js';

const receipt = JSON.parse(readFileSync(new URL('../demo/keg-wait-receipt.json', import.meta.url), 'utf8'));
function fixture() {
  const offer = structuredClone(pairProduct);
  const restaurants = offer.observations.map(row => ({
    ...row, venue: offer.venue, source: offer.venue_source, question_evidence: 'captured',
  }));
  const payload = {event_id: offer.event_id, restaurants};
  offer.snapshot_sha256 = createHash('sha256').update(JSON.stringify(payload, null, 2) + '\n').digest('hex');
  return {payload, offer};
}

test('factual pair reproduces the separately receipted product digest', () => {
  const {payload, offer} = fixture();
  const delivery = extractWaitPair(payload, offer);
  assert.equal(delivery.sha256, receipt.purchase.delivery_sha256);
  assert.deepEqual(delivery.summary, receipt.purchase.delivery);
  assert.equal(pairProduct.snapshot_sha256, receipt.purchase.snapshot_sha256);
});

test('an altered snapshot, mismatched evidence, buyer or price fails before payment', () => {
  const {payload, offer} = fixture();
  const changedPayload = structuredClone(payload);
  changedPayload.restaurants[1].staff_estimate_range_minutes = [20, 30];
  assert.throws(() => extractWaitPair(changedPayload, offer), /checksum/);
  const changedOffer = structuredClone(offer);
  changedOffer.observations[1].transcript_sha256 = '0'.repeat(64);
  assert.throws(() => extractWaitPair(payload, changedOffer), /requirements/);
  assert.throws(() => extractWaitPair(payload, {...offer, buyer_id:'another-buyer'}), /rights/);
  assert.throws(() => extractWaitPair(payload, {...offer, price_usd_cents:500}), /price/);
});
