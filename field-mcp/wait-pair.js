import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

export const pairProduct = JSON.parse(readFileSync(new URL('../demo/keg-wait-product.json', import.meta.url), 'utf8'));
const hash = bytes => createHash('sha256').update(bytes).digest('hex');

// The internal buyer accepts only this publisher's narrow, fixed-price offer.
export function extractWaitPair(payload, offer = pairProduct) {
  if (hash(JSON.stringify(payload, null, 2) + '\n') !== offer.snapshot_sha256) {
    throw new Error('Snapshot checksum mismatch.');
  }
  if (offer.price_usd_cents !== 100 || offer.party_size !== 2 ||
      offer.scope !== 'internal_research_demo_factual_wait_summary_only' || offer.buyer_id !== 'field-desk-internal') {
    throw new Error('The offered price, buyer or research rights do not match the purchase.');
  }
  if (payload.event_id !== offer.event_id) throw new Error('Unexpected event.');
  const calls = offer.observations.map(expected => {
    const matches = payload.restaurants.filter(row => row.venue === offer.venue && row.phase === expected.phase);
    if (matches.length !== 1) throw new Error('Expected one venue observation for each phase.');
    const row = matches[0];
    if (row.question_evidence !== 'captured' || row.question !== expected.question || row.source !== offer.venue_source ||
        row.call_id !== expected.call_id || row.observed_at !== expected.observed_at ||
        row.call_record_sha256 !== expected.call_record_sha256 || row.transcript_sha256 !== expected.transcript_sha256 ||
        row.staff_estimate_minutes !== expected.staff_estimate_minutes ||
        JSON.stringify(row.staff_estimate_range_minutes) !== JSON.stringify(expected.staff_estimate_range_minutes)) {
      throw new Error('Observation does not meet the published buyer requirements.');
    }
    return {...expected};
  });
  if (calls.length !== 2 || calls[0].phase !== 'during_game' || calls[1].phase !== 'after_game' ||
      calls[0].call_id === calls[1].call_id || !(Date.parse(calls[0].observed_at) < Date.parse(calls[1].observed_at))) {
    throw new Error('Expected distinct observations in event order.');
  }
  const summary = {
    event_id: offer.event_id, venue: offer.venue, venue_source: offer.venue_source,
    party_size: offer.party_size, measurement: offer.measurement, observations: calls,
  };
  return {summary, sha256: hash(JSON.stringify(summary))};
}
