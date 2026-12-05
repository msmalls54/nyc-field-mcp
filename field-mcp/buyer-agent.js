import { execFileSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { accessSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { pathToFileURL } from 'node:url';
import { z } from 'zod';
import { MongoClient } from 'mongodb';
import { extractWaitPair, pairProduct } from './wait-pair.js';
import { requestRunnerObservation } from './runner.js';

const buyerSchema = readFileSync(new URL('./buyer-schema.sql', import.meta.url), 'utf8');
const scope = 'private_buyer_observation_research';
const stripeAccount = 'acct_1UicIgD0C3QSk8On';
const maximumRetryAgeMs = 23 * 60 * 60 * 1000;

function buyerDb() {
  const path = process.env.FIELD_RUNNER_DB || join(homedir(), '.local', 'share', 'neon-fielddesk', 'runner.sqlite3');
  accessSync(path);
  const db = new DatabaseSync(path);
  try {
    db.exec('PRAGMA busy_timeout=5000; PRAGMA foreign_keys=ON;');
    db.exec(buyerSchema);
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}

function transaction(db, callback) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = callback();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

export function requestBuyerObservation({
  buyerId, clientKey, siteId, measurement, amountCents = 100, synthetic = false, sourceEvidenceId,
}) {
  if (!/^[a-z0-9][a-z0-9-]{0,63}$/.test(buyerId ?? '') || !/^[a-zA-Z0-9_-]{1,64}$/.test(clientKey ?? '')) {
    throw new Error('Supply a buyer ID and stable client key.');
  }
  const limit = synthetic ? 800 : 500;
  if (!Number.isInteger(amountCents) || amountCents < 50 || amountCents > limit) {
    throw new Error('The test observation price must be 50 to ' + limit + ' USD cents.');
  }
  const orderId = 'bo_' + createHash('sha256').update(JSON.stringify([buyerId, clientKey, synthetic])).digest('hex');
  const { request_id: requestId } = requestRunnerObservation({
    site_id: siteId, measurement, client_request_id: orderId, source_evidence_id: sourceEvidenceId,
  });
  const db = buyerDb();
  try {
    return transaction(db, () => {
      db.prepare(`INSERT INTO buyer_observation_orders
        (order_id,request_id,buyer_id,site_id,measurement,amount_cents,synthetic)
        VALUES (?,?,?,?,?,?,?) ON CONFLICT(order_id) DO NOTHING`)
        .run(orderId, requestId, buyerId, siteId, measurement, amountCents, Number(synthetic));
      const order = readOrder(db, orderId, buyerId);
      if (order.amount_cents !== amountCents) throw new Error('This client key already has a different price.');
      return {
        order_id: orderId, request_id: requestId, buyer_id: buyerId, site_id: siteId, measurement,
        requirements: ['requested sign visible', 'submitted within the assignment window', 'explicit buyer-specific research rights',
          ...(measurement === 'entrance_queue' ? ['runner-reported instantaneous count'] : [])],
        amount_cents: amountCents, currency: 'usd', mode: 'stripe_test', synthetic,
      };
    });
  } finally {
    db.close();
  }
}

function readOrder(db, orderId, buyerId) {
  const order = db.prepare('SELECT * FROM buyer_observation_orders WHERE order_id=? AND buyer_id=?').get(orderId, buyerId);
  if (!order) throw new Error('Unknown order for this buyer.');
  return order;
}

function checkDelivery(order, delivery, grant) {
  if (!delivery?.finished_ms || !delivery.evidence_id) return 'awaiting_delivery';
  const expectedKind = order.measurement === 'station_sign' ? 'storefront_sign' : order.measurement;
  if (delivery.site_id !== order.site_id || delivery.kind !== expectedKind ||
      !delivery.matched_ms || delivery.matched_ms < delivery.created_ms ||
      delivery.matched_ms > delivery.finished_ms || delivery.finished_ms > delivery.expires_ms) {
    return 'delivery_requirements_failed';
  }
  if (expectedKind === 'entrance_queue' &&
      (!Number.isInteger(delivery.queue_count) || !delivery.count_ms ||
       delivery.count_ms < delivery.created_ms || delivery.count_ms > delivery.finished_ms)) {
    return 'delivery_requirements_failed';
  }
  const grantSource = order.synthetic ? 'synthetic_fixture' : 'verified_runner_sms';
  if (!grant || grant.buyer_id !== order.buyer_id || grant.evidence_id !== delivery.evidence_id ||
      grant.scope !== scope || grant.source !== grantSource || grant.granted_ms < delivery.finished_ms ||
      grant.granted_ms > Date.now()) return 'awaiting_buyer_rights';
  return 'accepted';
}

function runStripe(args) {
  // Pin the named profile and ignore inherited key overrides. The CLI defaults to test mode.
  const { STRIPE_API_KEY: ignored, STRIPE_DEVICE_NAME: ignoredDevice, ...env } = process.env;
  try {
    return JSON.parse(execFileSync('stripe', ['--project-name', 'nyc-hackathon', ...args], {
      env, encoding: 'utf8', timeout: 30000, stdio: ['ignore', 'pipe', 'pipe'],
    }));
  } catch {
    throw new Error('Stripe test request could not be verified. Rerun settlement with the same order.');
  }
}

function stripeTestPayment(order) {
  const metadata = [
    ['buyer_order_id', order.order_id], ['runner_request_id', order.request_id],
    ['runner_evidence_id', order.accepted_evidence_id], ['buyer_id', order.buyer_id],
    ['transaction_type', 'buyer_observation_purchase'], ['synthetic_evidence', String(Boolean(order.synthetic))],
  ];
  return createTestPayment(order, metadata);
}

function createTestPayment(order, metadata) {
  if (runStripe(['get', '/v1/account']).id !== stripeAccount) throw new Error('Stripe sandbox account mismatch.');
  return runStripe([
    'payment_intents', 'create', '--idempotency', order.order_id,
    '-d', 'amount=' + order.amount_cents, '-d', 'currency=usd', '-d', 'payment_method=pm_card_visa',
    '-d', 'confirm=true', '-d', 'return_url=http://localhost:4242/stripe/return',
    ...metadata.flatMap(([key, value]) => ['-d', 'metadata[' + key + ']=' + value]),
  ]);
}

function verifyPayment(payment, order) {
  if (payment?.status !== 'succeeded' || payment.livemode !== false ||
      !/^pi_[a-zA-Z0-9]+$/.test(payment.id ?? '') || !/^ch_[a-zA-Z0-9]+$/.test(payment.latest_charge ?? '') ||
      payment.amount_received !== order.amount_cents || payment.currency !== 'usd' ||
      payment.metadata?.buyer_order_id !== order.order_id ||
      payment.metadata?.runner_evidence_id !== order.accepted_evidence_id ||
      payment.metadata?.runner_request_id !== order.request_id || payment.metadata?.buyer_id !== order.buyer_id ||
      payment.metadata?.transaction_type !== 'buyer_observation_purchase' ||
      payment.metadata?.synthetic_evidence !== String(Boolean(order.synthetic))) {
    throw new Error('Stripe test payment response did not match the accepted observation.');
  }
}

function receipt(order, replayed) {
  return {
    status: 'paid_test', order_id: order.order_id, request_id: order.request_id, buyer_id: order.buyer_id,
    evidence_id: order.accepted_evidence_id, stripe_payment_intent_id: order.payment_intent_id,
    stripe_charge_id: order.charge_id, amount_cents: order.amount_cents, currency: 'usd',
    stripe_mode: 'test', runner_payout: 'none', synthetic_evidence: Boolean(order.synthetic), replayed,
  };
}

export function settleBuyerObservation({ buyerId, orderId }) {
  const db = buyerDb();
  try {
    const preparation = transaction(db, () => {
      const order = readOrder(db, orderId, buyerId);
      if (order.payment_intent_id) return { result: receipt(order, true) };
      const delivery = db.prepare('SELECT * FROM runner_requests WHERE id=?').get(order.request_id);
      const grant = db.prepare('SELECT * FROM buyer_observation_grants WHERE request_id=?').get(order.request_id);
      const status = checkDelivery(order, delivery, grant);
      if (status !== 'accepted') return { result: { status, order_id: orderId, request_id: order.request_id } };
      if (order.accepted_evidence_id && order.accepted_evidence_id !== delivery.evidence_id) {
        throw new Error('The delivered evidence changed after acceptance.');
      }
      if (order.accepted_ms && Date.now() - order.accepted_ms >= maximumRetryAgeMs) {
        throw new Error('Reconcile the original order in Stripe before retrying. The automatic idempotency window has closed.');
      }
      if (!order.accepted_ms) {
        db.prepare('UPDATE buyer_observation_orders SET accepted_ms=?,accepted_evidence_id=? WHERE order_id=?')
          .run(Date.now(), delivery.evidence_id, orderId);
      }
      return { order: readOrder(db, orderId, buyerId) };
    });
    if (preparation.result) return preparation.result;
    const payment = stripeTestPayment(preparation.order);
    verifyPayment(payment, preparation.order);
    return transaction(db, () => {
      const current = readOrder(db, orderId, buyerId);
      if (current.payment_intent_id) {
        if (current.payment_intent_id !== payment.id) throw new Error('Conflicting Stripe intent for this order.');
        return receipt(current, true);
      }
      db.prepare('UPDATE buyer_observation_orders SET payment_intent_id=?, charge_id=?, paid_ms=? WHERE order_id=?')
        .run(payment.id, payment.latest_charge, Date.now(), orderId);
      return receipt(readOrder(db, orderId, buyerId), false);
    });
  } finally {
    db.close();
  }
}

// One purchase for this buyer and product, even if the feed is refreshed later.
const waitPairOrder = 'bo_' + createHash('sha256').update('field-desk-internal/401909745/keg/two-seat-wait/v1').digest('hex');

export async function buyPublishedWaitPair() {
  const mongo = new MongoClient(process.env.FIELD_MONGODB_URI || 'mongodb://127.0.0.1:39767', {serverSelectionTimeoutMS:5000});
  let delivery;
  try {
    const snapshot = await mongo.db('nyc_field').collection('interface_snapshots').findOne({_id:pairProduct.snapshot_sha256});
    if (!snapshot) throw new Error('Pinned MSG evidence snapshot is unavailable.');
    delivery = extractWaitPair(snapshot.payload);
  } finally {
    await mongo.close();
  }

  const db = buyerDb();
  try {
    const order = transaction(db, () => {
      db.prepare(`INSERT INTO buyer_summary_purchases (order_id, delivery_sha256, accepted_ms)
        VALUES (?, ?, ?) ON CONFLICT(order_id) DO NOTHING`).run(waitPairOrder, delivery.sha256, Date.now());
      return db.prepare('SELECT * FROM buyer_summary_purchases WHERE order_id=?').get(waitPairOrder);
    });
    if (delivery.sha256 !== order.delivery_sha256) throw new Error('Published delivery has changed for the accepted order.');
    const base = {status:'paid_test', order_id:waitPairOrder, buyer_id:pairProduct.buyer_id, amount_cents:100,
      currency:'usd', stripe_mode:'test', synthetic_evidence:false, scope:pairProduct.scope,
      snapshot_sha256:pairProduct.snapshot_sha256, delivery_sha256:delivery.sha256, delivery:delivery.summary};
    if (order.payment_intent_id) return {...base, stripe_payment_intent_id:order.payment_intent_id, stripe_charge_id:order.charge_id, replayed:true};
    if (Date.now() - order.accepted_ms >= maximumRetryAgeMs) throw new Error('Reconcile the previously accepted purchase in Stripe before retrying.');
    const metadata = {buyer_order_id:waitPairOrder, buyer_id:base.buyer_id, transaction_type:'published_wait_pair',
      evidence_sha256:delivery.sha256, snapshot_sha256:base.snapshot_sha256, synthetic_evidence:'false'};
    const payment = createTestPayment({order_id:waitPairOrder,amount_cents:100}, Object.entries(metadata));
    if (payment.status !== 'succeeded' || payment.livemode !== false || payment.amount_received !== 100 ||
        payment.currency !== 'usd' || !/^pi_[a-zA-Z0-9]+$/.test(payment.id) || !/^ch_[a-zA-Z0-9]+$/.test(payment.latest_charge) ||
        Object.entries(metadata).some(([k,v]) => payment.metadata?.[k] !== v)) throw new Error('Stripe did not confirm this evidence purchase.');
    const updated = db.prepare(`UPDATE buyer_summary_purchases SET payment_intent_id=?,charge_id=? WHERE order_id=? AND payment_intent_id IS NULL`)
      .run(payment.id,payment.latest_charge,waitPairOrder);
    const saved = db.prepare('SELECT * FROM buyer_summary_purchases WHERE order_id=?').get(waitPairOrder);
    if (saved.payment_intent_id !== payment.id || saved.charge_id !== payment.latest_charge) throw new Error('Conflicting settlement for this order.');
    return {...base, stripe_payment_intent_id:saved.payment_intent_id, stripe_charge_id:saved.charge_id, replayed:updated.changes === 0};
  } finally { db.close(); }
}

export function registerBuyerTools(server) {
  const buyerId = 'flatiron-research-buyer';
  const result = (data) => ({ structuredContent: data, content: [{ type: 'text', text: JSON.stringify(data) }] });
  server.tool({
    name:'buy_published_msg_wait_pair',
    description:'Internal Field Desk buyer. Verify the pinned Keg Room during/postgame factual summary and settle the fixed one-dollar USD Stripe sandbox order. Replay returns its original receipt.',
    inputSchema:z.object({confirm_stripe_test_payment:z.literal(true)}),
    annotations:{readOnlyHint:false, destructiveHint:false, idempotentHint:true, openWorldHint:true},
  }, async ({confirm_stripe_test_payment}) => {
    if (confirm_stripe_test_payment !== true) throw new Error('Confirm the sandbox purchase.');
    return result(await buyPublishedWaitPair());
  });
  server.tool({
    name: 'request_buyer_observation',
    description: 'Queue a private observation for Flatiron Research, with a price in Stripe test USD cents. This queues the assignment. Use a stable client key for retries.',
    inputSchema: z.object({
      client_key: z.string().regex(/^[a-zA-Z0-9_-]{1,64}$/),
      site_id: z.string().min(1).max(64),
      measurement: z.enum(['station_sign', 'storefront_sign', 'entrance_queue']),
      amount_cents: z.number().int().min(50).max(500).default(100),
      source_evidence_id: z.string().regex(/^[a-f0-9]{64}$/).optional(),
    }),
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  }, async (input) => result(requestBuyerObservation({
    buyerId, clientKey: input.client_key, siteId: input.site_id, measurement: input.measurement,
    amountCents: input.amount_cents, sourceEvidenceId: input.source_evidence_id,
  })));
  server.tool({
    name: 'settle_buyer_observation_sandbox',
    description: 'Check an order against its evidence and Flatiron Research rights. An accepted order triggers a Stripe TEST purchase when the required confirmation is true. Retrying the same order reuses any successful payment.',
    inputSchema: z.object({
      order_id: z.string().regex(/^bo_[a-f0-9]{64}$/),
      confirm_stripe_test_payment: z.literal(true),
    }),
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
  }, async (input) => {
    if (input.confirm_stripe_test_payment !== true) throw new Error('Confirm the Stripe test payment to settle the order.');
    return result(settleBuyerObservation({ buyerId, orderId: input.order_id }));
  });
}

function syntheticDelivery(requestId, buyerId, grantRights) {
  const db = buyerDb();
  try {
    const order = db.prepare('SELECT * FROM buyer_observation_orders WHERE request_id=?').get(requestId);
    if (!order?.synthetic || order.buyer_id !== buyerId) throw new Error('The fixture requires a synthetic order.');
    const now = Date.now();
    transaction(db, () => {
      const request = db.prepare('SELECT evidence_id FROM runner_requests WHERE id=?').get(requestId);
      const evidenceId = request.evidence_id ?? 're_' + randomUUID().replaceAll('-', '');
      if (!request.evidence_id) {
        db.prepare('UPDATE runner_requests SET matched_ms=?,evidence_id=?,finished_ms=? WHERE id=?')
          .run(now, evidenceId, now, requestId);
      }
      if (grantRights) {
        db.prepare(`INSERT INTO buyer_observation_grants (request_id,evidence_id,buyer_id,scope,granted_ms,source)
          VALUES (?,?,?,?,?,'synthetic_fixture')`).run(requestId, evidenceId, buyerId, scope, now);
      }
    });
  } finally {
    db.close();
  }
}

function recordDemoRunnerPayable({ buyerId, orderId, runnerId, amountCents }) {
  const db = buyerDb();
  try {
    return transaction(db, () => {
      const order = readOrder(db, orderId, buyerId);
      if (!order.synthetic || !order.payment_intent_id) {
        throw new Error('A recorded synthetic test purchase is required for the demo payable.');
      }
      const payableId = 'rp_' + orderId.slice(3);
      const result = db.prepare(`INSERT INTO buyer_demo_runner_payables
        (payable_id,order_id,runner_id,amount_cents,recorded_ms)
        VALUES (?,?,?,?,?) ON CONFLICT(order_id) DO NOTHING`)
        .run(payableId, orderId, runnerId, amountCents, Date.now());
      const payable = db.prepare('SELECT * FROM buyer_demo_runner_payables WHERE order_id=?').get(orderId);
      if (payable.runner_id !== runnerId || payable.amount_cents !== amountCents) {
        throw new Error('This order already has a different runner payable.');
      }
      return {
        status: 'recorded_demo_payable', payable_id: payable.payable_id, order_id: orderId,
        runner_id: payable.runner_id, currency: 'usd', amount_cents: payable.amount_cents,
        buyer_amount_cents: order.amount_cents,
        difference_before_stripe_fees_cents: order.amount_cents - payable.amount_cents,
        stripe_transfer_id: null, stripe_payout_id: null, replayed: result.changes === 0,
      };
    });
  } finally {
    db.close();
  }
}

function demo(withRunnerPayable = false) {
  const directory = mkdtempSync(join(tmpdir(), 'nyc-buyer-'));
  process.env.FIELD_RUNNER_DB = join(directory, 'runner.sqlite3');
  try {
    const buyerId = 'flatiron-research-buyer';
    const order = requestBuyerObservation({
      buyerId, clientKey: randomUUID(), siteId: 'citibike-w21-6ave',
      measurement: 'station_sign', synthetic: true, amountCents: withRunnerPayable ? 800 : 100,
    });
    const key = { buyerId, orderId: order.order_id };
    const waiting = settleBuyerObservation(key);
    syntheticDelivery(order.request_id, buyerId, false);
    const deniedWithoutRights = settleBuyerObservation(key);
    if (waiting.status !== 'awaiting_delivery' || deniedWithoutRights.status !== 'awaiting_buyer_rights') {
      throw new Error('Synthetic evidence gates failed.');
    }
    syntheticDelivery(order.request_id, buyerId, true);
    const paid = settleBuyerObservation(key);
    const replay = settleBuyerObservation(key);
    if (!replay.replayed || replay.stripe_payment_intent_id !== paid.stripe_payment_intent_id) {
      throw new Error('The synthetic settlement replay did not match the original payment.');
    }
    const purchase = { order, waiting, denied_without_rights: deniedWithoutRights, paid, replay };
    if (!withRunnerPayable) return purchase;
    const payableArgs = { ...key, runnerId: 'synthetic-runner', amountCents: 500 };
    const runnerPayable = recordDemoRunnerPayable(payableArgs);
    const runnerPayableReplay = recordDemoRunnerPayable(payableArgs);
    if (runnerPayable.replayed || !runnerPayableReplay.replayed ||
        runnerPayableReplay.payable_id !== runnerPayable.payable_id) {
      throw new Error('The demo payable replay did not match the original entry.');
    }
    return { ...purchase, runner_payable: runnerPayable, runner_payable_replay: runnerPayableReplay };
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const [command, buyerId, clientKey, siteId, measurement, cents, sourceEvidenceId] = process.argv.slice(2);
    let result;
    if (command === 'buy-published-msg' && buyerId === '--confirm-stripe-test') result = await buyPublishedWaitPair();
    else if (command === 'demo') result = demo();
    else if (command === 'demo-with-payable') result = demo(true);
    else if (command === 'request') {
      result = requestBuyerObservation({
        buyerId, clientKey, siteId, measurement, amountCents: cents === undefined ? undefined : Number(cents), sourceEvidenceId,
      });
    } else if (command === 'settle') result = settleBuyerObservation({ buyerId, orderId: clientKey });
    else throw new Error('Use demo, demo-with-payable, request BUYER CLIENT_KEY SITE MEASUREMENT [CENTS] [ARCHIL_EVIDENCE_ID], or settle BUYER ORDER_ID.');
    console.log(JSON.stringify(result, null, 2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
