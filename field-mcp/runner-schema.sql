CREATE TABLE IF NOT EXISTS runner_requests (
    id TEXT PRIMARY KEY,
    claim_code TEXT UNIQUE NOT NULL,
    client_key TEXT UNIQUE,
    site_id TEXT NOT NULL,
    kind TEXT NOT NULL CHECK(kind IN ('storefront_sign','entrance_queue')),
    created_ms INTEGER NOT NULL,
    expires_ms INTEGER NOT NULL,
    slot TEXT,
    claimed_ms INTEGER,
    photo_attempt_ms INTEGER,
    matched_ms INTEGER,
    queue_count INTEGER CHECK(queue_count BETWEEN 0 AND 999),
    count_ms INTEGER,
    evidence_id TEXT UNIQUE,
    finished_ms INTEGER,
    consent_ms INTEGER
);
CREATE INDEX IF NOT EXISTS runner_active_slot ON runner_requests(slot,expires_ms);
CREATE TABLE IF NOT EXISTS runner_phone_events (
    event_key TEXT PRIMARY KEY,
    reply TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS runner_context (
    request_id TEXT PRIMARY KEY,
    source_evidence_id TEXT,
    notice_report TEXT CHECK(notice_report IN ('no_notice_visible','notice_visible')),
    notice_ms INTEGER
);
CREATE TABLE IF NOT EXISTS runner_luma_invites (
    request_id TEXT PRIMARY KEY REFERENCES runner_requests(id),
    event_id TEXT UNIQUE NOT NULL,
    url TEXT NOT NULL,
    claim_channel TEXT NOT NULL CHECK(claim_channel='verified_sms')
);
CREATE TABLE IF NOT EXISTS runner_invitation_deliveries (
    request_id TEXT NOT NULL REFERENCES runner_requests(id),
    slot TEXT NOT NULL,
    delivered_ms INTEGER NOT NULL,
    provider_id TEXT UNIQUE NOT NULL,
    PRIMARY KEY(request_id,slot)
);
CREATE TABLE IF NOT EXISTS runner_dialog_context (
    slot TEXT PRIMARY KEY,
    request_id TEXT NOT NULL,
    purpose TEXT NOT NULL,
    prompt_ms INTEGER NOT NULL
);
