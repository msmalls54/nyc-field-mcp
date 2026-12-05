import { randomInt, randomUUID } from 'node:crypto';
import { chmodSync, mkdirSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { z } from 'zod';

const sites = JSON.parse(readFileSync(new URL('./runner-sites.json', import.meta.url),'utf8'));
const schema = readFileSync(new URL('./runner-schema.sql', import.meta.url),'utf8');
const siteIds = Object.keys(sites);
const measurementsFor = (site) => site.site_type === 'bike_station' ? ['station_sign'] : ['storefront_sign','entrance_queue'];
const measurementOf = (row) => sites[row.site_id].site_type === 'bike_station' ? 'station_sign' : row.kind;
const iso = (ms) => new Date(ms).toISOString();
const opaque = (prefix) => prefix + randomUUID().replaceAll('-', '');
let database;

function db() {
  if (database) return database;
  const path = process.env.FIELD_RUNNER_DB || join(homedir(), '.local', 'share', 'neon-fielddesk', 'runner.sqlite3');
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  const opened = new DatabaseSync(path);
  try {
    chmodSync(path, 0o600);
    opened.exec('PRAGMA busy_timeout=5000');
    opened.exec(schema);
    database = opened;
    return database;
  } catch (err) {
    opened.close();
    throw err;
  }
}

function linkedContext(id) {
  const row = db().prepare('SELECT * FROM runner_context WHERE request_id=?').get(id);
  const invite = db().prepare('SELECT url,claim_channel FROM runner_luma_invites WHERE request_id=?').get(id);
  return {
    ...(invite && { invitation_url: invite.url, claim_channel: invite.claim_channel }),
    ...(row?.source_evidence_id && {source_evidence_id:row.source_evidence_id}),
    ...(row?.notice_report && {runner_reported_notice:row.notice_report,notice_reported_at:iso(row.notice_ms),notice_independently_verified:false}),
  };
}

function describe(row) {
  const site = sites[row.site_id];
  const completed = Boolean(row.finished_ms);
  let status = 'awaiting_runner';
  if (completed) status = 'completed';
  else if (row.expires_ms <= Date.now()) status = 'expired';
  else if (row.matched_ms) status = 'awaiting_runner_count';
  else if (row.slot) status = 'awaiting_matching_photo';
  const invited = Boolean(db().prepare('SELECT 1 FROM runner_invitation_deliveries WHERE request_id=? LIMIT 1').get(row.id));
  return {
    ...linkedContext(row.id), request_id: row.id, site_id: row.site_id, site_name: site.label, ticker: site.ticker,
    public_address: site.address, measurement: measurementOf(row), status, requested_at: iso(row.created_ms),
    expires_at: iso(row.expires_ms), evidence_id: row.evidence_id,
    photo_status: row.matched_ms ? 'requested_sign_text_visible' : row.photo_attempt_ms ? 'requested_sign_not_confirmed' : 'no_photo',
    runner_count_received: row.queue_count !== null,
    archive_consent: row.consent_ms ? 'explicit_private_archil' : 'none',
    evidence_access: 'local_summary_only', raw_media_access: 'private_not_exposed',
    ...(status === 'awaiting_runner' && {
      runner_action: `Reply to Gemini in your own words to take the ${site.label} assignment. Gemini will confirm who has it.`,
      claim_code: row.claim_code,
      dispatch_status: invited ? 'invitation_delivered' : 'queued_for_runner_opt_in',
      outbound_contact_sent: invited, payment_initiated: false,
    }),
  };
}

function evidence(row) {
  return {
    ...linkedContext(row.id), evidence_id: row.evidence_id, request_id: row.id, site_id: row.site_id, measurement: measurementOf(row),
    photo_review: 'Gemini detected the requested sign name in the submitted photo.',
    photo_submitted_at: iso(row.matched_ms), location_basis: 'runner-selected assignment; address not independently verified',
    ...(row.kind === 'entrance_queue' && {
      count: row.queue_count, count_submitted_at: iso(row.count_ms), interval_seconds: 0,
      measurement_method: 'runner-reported instantaneous queue length', count_verified_from_photo: false,
    }),
    visibility: 'local_summary_only', raw_media_access: 'private_not_exposed',
    archil_consent: row.consent_ms ? 'explicit_private_archil' : 'none',
  };
}

export function getConsentedRunnerObservation(evidenceId) {
  if (typeof evidenceId !== 'string' || !/^re_[0-9a-f]{32}$/.test(evidenceId)) return null;
  const row = db().prepare("SELECT * FROM runner_requests WHERE evidence_id=? AND consent_ms IS NOT NULL AND finished_ms IS NOT NULL AND kind='entrance_queue'").get(evidenceId);
  if (!row) return null;
  return { schema:'runner_queue_snapshot.v1', evidence_id:row.evidence_id, site_id:row.site_id,
    submitted_at:iso(row.count_ms), count:row.queue_count, interval_seconds:0,
    method:'runner-reported instantaneous queue length', consent:'explicit', consent_scope:'private_archil_field_evidence' };
}

export function requestRunnerObservation({site_id, measurement, client_request_id, source_evidence_id}) {
  if (!sites[site_id] || !measurementsFor(sites[site_id]).includes(measurement)) throw new Error('Unknown public site or measurement');
  const dbKind = measurement === 'station_sign' ? 'storefront_sign' : measurement;
  const store = db();
  store.exec('BEGIN IMMEDIATE');
  try {
    const existing = client_request_id && store.prepare('SELECT * FROM runner_requests WHERE client_key=?').get(client_request_id);
    if (existing && (existing.site_id !== site_id || existing.kind !== dbKind || (linkedContext(existing.id).source_evidence_id || null) !== (source_evidence_id || null))) throw new Error('The request key already belongs to a different assignment');
    let row = existing;
    if (!row) {
      const now = Date.now();
      const active = store.prepare('SELECT COUNT(*) AS n FROM runner_requests WHERE finished_ms IS NULL AND expires_ms>?').get(now).n;
      if (active >= 40) throw new Error('Runner queue is full. Read existing requests or wait for expiry.');
      const id = opaque('rq_');
      let code;
      do { code = String(randomInt(100000, 1000000)); } while (store.prepare('SELECT 1 FROM runner_requests WHERE claim_code=?').get(code));
      store.prepare('INSERT INTO runner_requests(id,claim_code,client_key,site_id,kind,created_ms,expires_ms) VALUES(?,?,?,?,?,?,?)')
        .run(id,code,client_request_id || null,site_id,dbKind,now,now+2*60*60*1000);
      store.prepare('INSERT INTO runner_context(request_id,source_evidence_id) VALUES(?,?)').run(id,source_evidence_id || null);
      row = store.prepare('SELECT * FROM runner_requests WHERE id=?').get(id);
    }
    store.exec('COMMIT');
    return describe(row);
  } catch (error) {
    store.exec('ROLLBACK');
    throw error;
  }
}

const result = (data) => ({ structuredContent:data, content:[{type:'text',text:JSON.stringify(data)}] });
const read = {readOnlyHint:true, destructiveHint:false, openWorldHint:false};

export function registerRunnerTools(server) {
  db();
  server.tool({ name:'list_runner_sites', description:'List supported public locations, tickers, and measurements for opt-in runner observations.', inputSchema:z.object({}), annotations:read },
    async () => result({ sites:siteIds.map(id=>({site_id:id,name:sites[id].label,address:sites[id].address,ticker:sites[id].ticker,measurements:measurementsFor(sites[id])})), measurements:['storefront_sign','station_sign','entrance_queue'] }));
  server.tool({ name:'request_runner_observation', description:'Queue a local field request. An invited runner accepts in conversation with Gemini. Give the runner the site and task in ordinary language. The optional legacy claim code is for older integrations. Use a stable client_request_id when retrying.',
    inputSchema:z.object({site_id:z.enum(siteIds),measurement:z.enum(['storefront_sign','station_sign','entrance_queue']),client_request_id:z.string().min(1).max(90).optional(),source_evidence_id:z.string().regex(/^[a-f0-9]{64}$/).optional().describe('Optional originating Archil snapshot ID for this observation question.')}),
    annotations:{readOnlyHint:false,destructiveHint:false,openWorldHint:false} },
    async (input) => result(requestRunnerObservation(input)));
  server.tool({ name:'get_runner_observation', description:'Check the state of an opt-in assignment. Only completed observations have an evidence ID.',inputSchema:z.object({request_id:z.string().regex(/^rq_[a-f0-9]{32}$/)}), annotations:read },
    async ({request_id}) => {
      const row=db().prepare('SELECT * FROM runner_requests WHERE id=?').get(request_id);
      return result(row ? describe(row) : {status:'unknown_request'});
    });
  server.tool({ name:'get_runner_evidence',description:'Read a completed local observation by opaque evidence ID. Returns a structured private summary, distinguishes reported counts from photo verification, and never exposes raw media.',
    inputSchema:z.object({evidence_id:z.string().regex(/^re_[a-f0-9]{32}$/)}),annotations:read },
    async ({evidence_id}) => {
      const row=db().prepare('SELECT * FROM runner_requests WHERE evidence_id=? AND finished_ms IS NOT NULL').get(evidence_id);
      return result(row ? evidence(row) : {status:'unknown_evidence'});
    });
}
