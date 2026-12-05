CREATE TABLE IF NOT EXISTS buyer_observation_orders (
    order_id TEXT PRIMARY KEY,
    request_id TEXT UNIQUE NOT NULL REFERENCES runner_requests(id),
    buyer_id TEXT NOT NULL,
    site_id TEXT NOT NULL,
    measurement TEXT NOT NULL,
    amount_cents INTEGER NOT NULL CHECK(amount_cents BETWEEN 50 AND CASE synthetic WHEN 1 THEN 800 ELSE 500 END),
    synthetic INTEGER NOT NULL CHECK(synthetic IN (0,1)),
    accepted_ms INTEGER,
    accepted_evidence_id TEXT,
    payment_intent_id TEXT UNIQUE,
    charge_id TEXT UNIQUE,
    paid_ms INTEGER
);
CREATE TABLE IF NOT EXISTS buyer_observation_grants (
    request_id TEXT PRIMARY KEY REFERENCES buyer_observation_orders(request_id),
    evidence_id TEXT NOT NULL UNIQUE,
    buyer_id TEXT NOT NULL,
    scope TEXT NOT NULL CHECK(scope='private_buyer_observation_research'),
    granted_ms INTEGER NOT NULL,
    source TEXT NOT NULL CHECK(source IN ('verified_runner_sms','synthetic_fixture'))
);
CREATE TABLE IF NOT EXISTS buyer_demo_runner_payables (
    payable_id TEXT PRIMARY KEY,
    order_id TEXT UNIQUE NOT NULL REFERENCES buyer_observation_orders(order_id),
    runner_id TEXT NOT NULL,
    amount_cents INTEGER NOT NULL CHECK(amount_cents > 0),
    recorded_ms INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS buyer_summary_purchases (
    order_id TEXT PRIMARY KEY,
    delivery_sha256 TEXT NOT NULL,
    accepted_ms INTEGER NOT NULL,
    payment_intent_id TEXT UNIQUE,
    charge_id TEXT UNIQUE
);
