# Field observation buyers

The local buyer agent requests a field observation, checks the delivered summary and its runner-granted rights, and pays the observation price in the NYC hackathon Stripe sandbox. The payment is a test-mode purchase of the observation. Runner compensation is a separate workflow.

## Completed MSG observation purchase

A Gemini 4 Hydrogen buyer selected the private MCP tool `buy_published_msg_wait_pair`. It bought two host-reported observations from The Keg Room for **$1 USD in Stripe test mode**. The evidence records a two-seat wait of zero minutes during the game and 10–15 minutes after the game. The buyer is the team's internal research agent. Its purchase covers the published factual summary for internal research. [Offer and source hashes](../demo/keg-wait-product.json) · [Payment and replay receipt](../demo/keg-wait-receipt.json)

1. The publisher matched the two provider call IDs to their private records and checked the SHA-256 of each record and its transcripts. The offer includes the two recorded questions, call times, game phases, estimates and source digests. [Pinned evidence feed](https://github.com/msmalls54/nyc-field-mcp/blob/528ffe724295976ac2999bb87e5016d5e6e480b1/demo/msg.json)
2. The buyer read the price, scope and field results and selected the MCP purchase tool. The tool reopened the archived MongoDB snapshot, recomputed its SHA-256, and verified each observation against the offer before settlement.
3. Stripe returned a successful test PaymentIntent and charge. The agent immediately retried the order. Its second receipt points to the same intent and charge. The persistent private order ledger and Stripe idempotency key bind retries to one purchase.

To replay the buyer on the configured private Field MCP, set `FIELD_MCP_URL` to the loopback MCP endpoint and supply the operator's existing `GEMINI_API_KEY_FILE` or `GEMINI_API_KEY`. Run `python3 field-mcp/run_wait_buyer.py` from the repository root. An existing paid order returns the recorded receipt. The source-record check uses SHA-256 of exact provider file bytes. The transcript digest uses UTF-8 JSON of its transcript array with sorted keys, compact separators and unescaped Unicode. The published receipt contains the two agent questions and summarized estimates.

## Rehearse with synthetic evidence

From the project root, run:

```sh
node field-mcp/buyer-agent.js demo
```

The demo creates an isolated database and requests a legible Citi Bike sign at W 21st Street and Sixth Avenue. It checks that no payment occurs before delivery or before consent. It then submits a $1 USD Stripe test payment and replays the order to verify the original receipt is reused. Each invocation creates a fresh synthetic order and test payment. The JSON output contains the request, evidence, PaymentIntent, and charge IDs. Save it locally if you need a copy of the receipt.

## Request and settle an assignment

Use the private runner database configured in the phone worker and field MCP:

```sh
export FIELD_RUNNER_DB="/path/to/the/private/runner.sqlite3"
node field-mcp/buyer-agent.js request flatiron-research-buyer demo-station-1 citibike-w21-6ave station_sign 100
node field-mcp/buyer-agent.js settle flatiron-research-buyer ORDER_ID
```

Replace `ORDER_ID` with the order ID returned by the request. The client key identifies the same assignment on retry. The station request requires a matching sign, delivery within the assignment window, and permission for Flatiron Research to use the observation summary in private research. An entrance queue request also requires a runner-reported count. The request command queues the assignment. Use the existing opt-in runner workflow to arrange delivery and capture the buyer-specific consent. The settlement command checks the observation and returns the current state or the Stripe test receipt. Reuse the original order ID when retrying settlement. If a payment remains unconfirmed 23 hours after initial acceptance, reconcile the original order in Stripe before any further action.

The buyer reads a buyer consent receipt from the authenticated phone worker via the shared SQLite schema in `buyer-schema.sql`. The receipt binds the runner request, delivered evidence, named buyer, scope and granting time. Archive consent is separate. Stripe gets opaque correlation IDs and the agreed test price. The observation summary remains in the private runner database.

## Show the buyer purchase and runner payable together

Run `node field-mcp/buyer-agent.js demo-with-payable` from the project root. This synthetic station-sign order charges $8 USD in Stripe test mode and records a $5 USD demo payable to the synthetic runner in the temporary SQLite ledger. The JSON shows the $3 difference before Stripe fees and replays both records to check their IDs are stable. Save that JSON to retain both records after the temporary demo database is removed. The test sandbox has no connected recipient and does not grant access to Transfers or Treasury. The payable has no transfer or payout ID, and no money moved.

## Use the private MCP

On the loopback MCP with `FIELD_ENABLE_RUNNER=1`, use `request_buyer_observation` with a stable `client_key` and the site and measurement. Use `settle_buyer_observation_sandbox` with the returned order ID and `confirm_stripe_test_payment: true` when authorizing the test payment. The settlement call returns an awaiting status until both qualifying evidence and buyer-specific consent are present. Both tools use the same SQLite state and retry keys as the CLI.
