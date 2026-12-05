# Runner observations

A field runner is a person who collects an observation for the agent. Kenny coordinates the invitation, conversation, submission and receipt across four parts.

| Part | Role in the field workflow |
| --- | --- |
| Luma | The operator creates a private, one-place assignment page through the authorized Luma MCP and links it to a Kenny request. The page carries the public location and field instructions. |
| AgentPhone and Gemini | The runner calls or texts questions and claims the assignment from the invited number. Kenny records the first eligible claim and confirms it over SMS. |
| Human runner | The runner goes to the site and sends the requested photo or clip. At Madison Square Garden, two runners submitted four photos and three videos by MMS. |
| Stripe | After the MSG field sessions the operator issued each runner a $5 Stripe sandbox customer-balance credit. The phone worker sent receipts, including one by email. |

## Retrieve a linked Luma assignment

Call `get_runner_observation` on the private MCP with the `request_id` returned by `request_runner_observation`. After the operator links the Luma event, the result includes `invitation_url`, `claim_channel` and `status`. For the Citi Bike rehearsal, the private tool returned the verified Luma page and `claim_channel` of `verified_sms`. The runner reads the brief on Luma, then claims the request in the verified phone conversation. A standalone example event becomes part of this lookup when the operator links it to a request.

## Queue a request


The private MCP and the authenticated Gemini phone worker share a local SQLite file. Start the MCP with `FIELD_ENABLE_RUNNER=1` on loopback. By default the file is `~/.local/share/neon-fielddesk/runner.sqlite3`. Set `FIELD_RUNNER_DB` to the same private path for both processes if using a different location.

Use `list_runner_sites` to discover the available questions. Call `request_runner_observation` with a supported site, measurement, and stable `client_request_id`. An optional `source_evidence_id` links an existing Archil snapshot. The call queues a two-hour request. Once invited, the runner can reply in their own words, such as “I’ll take the bike station.” Gemini confirms the claim from the runner’s registered number. If the reply could refer to two invitations, Gemini asks which one they mean. The Luma page has the location and invitation details.

- For a storefront sign, send a photo where the business name is legible.
- For an entrance queue, send a sign photo and describe the number of people waiting at that moment, for example “There are four people in line.” Gemini attributes the count to the runner.
- For a bike station, send a photo of the station branding. A message such as “There’s no notice posted” records what the runner saw. The photo check assesses whether the station name is legible.

Use `get_runner_observation` to follow an assignment and `get_runner_evidence` to read the completed summary. After an entrance count, Gemini can ask whether the runner wants to share this count, public site, time and method with authorized MCP clients through Mike’s private Archil disk. Consent applies to that record. The photo and conversation remain private.

## Phone worker connection

The demo Mac already loads `runner_phone.py` inside the existing 240 worker. For another authorized host, expose this module on the private phone worker’s Python path. Call `handle_runner_message(event_id, runner, text, attachments, received_at)` only **after** verifying the provider webhook signature, intended phone line and the existing participant allowlist. The bridge uses original provider event IDs and receipt times. If it returns a string, use the worker’s existing idempotent reply transport. On `None`, continue the ordinary Gemini conversation. For image review it imports the existing private worker’s media fetch and photo reviewer; tests can inject a reviewer function.

Run `PYTHONDONTWRITEBYTECODE=1 python3 tests/runner_flow.py` for the isolated queue, photo-review classification boundary, state, consent and archive-lookup checks. These checks use synthetic inputs and send no messages.
