# Kenny

**Kenny is the MCP that lets a trader’s agent collect real-world data on demand.** Ask how busy a venue is. The agent can retrieve a city camera frame, call a business for its current wait, or commission a person to record what the camera misses. Each observation comes back with a source and a time. At Madison Square Garden, the team combined all three methods in one research workflow.

**How a runner fits in.** Luma carries the assignment invitation. A real person uses their phone to ask questions and send a photo or clip. The field desk records what arrived, and Stripe issues the runner’s sandbox credit. The phone, invitation, contributor and payment each play a distinct part in collecting the evidence. [Runner workflow](field-mcp/RUNNER.md)

The same MCP could later give an agent a satellite view. A proposed SkyFi tool would let a freight analyst request archived imagery of a port and compare two dated scenes. [Satellite example](#beyond-nyc--a-proposed-satellite-connection)

[Open the presentation and try the live MSG camera](https://nyc-field-production.up.railway.app/slides)

## How Kenny can earn revenue

These illustrative USD prices show what a research desk would buy. The Stripe sandbox transactions below have their own recorded amounts.

| Product | Illustrative price | What the desk gets | Included (not billed again) |
| --- | ---: | --- | --- |
| **Hosted MCP access** | **$99 per desk per month** | Connect a research agent and run up to 1,000 public-camera or station lookups. | Those 1,000 lookups and retrieval of their results. |
| **Commission fieldwork** | **$25 per accepted assignment** | One timestamped clip from an agreed location, with delivery criteria and a deadline. | Runner compensation, collection, review and a private-research license to that delivery. |
| **License an existing dataset** | **$49 per desk per snapshot** | A dated venue-wait dataset for internal research under the contributors’ permissions. | The agreed snapshot and repeat downloads. The desk can reuse the snapshot throughout its license term. |

```mermaid
flowchart TD
    Desk["Research desk (buyer)"] --> Kenny["Kenny MCP"]
    Kenny --> Tools["Use the tools"]
    Kenny --> Commission["Pay for a new observation"]
    Kenny --> License["License existing data"]
    Tools --> Access["Subscription or metered use"]
    Commission --> Delivery["Fee per completed assignment"]
    License --> Dataset["Historical license or recurring feed"]
```

**[Connect Claude or Codex and run the live MSG camera demo →](field-mcp/README.md#connect-your-agent-for-the-live-demo)**

The public demo exposes the field desk contact card, MSG event context and historical attendance, NYC street cameras, Citi Bike and Delphi tools. The field desk operates the phone, runner and payment tools through its private MCP connection. [Inspect the public tools](field-mcp/README.md)

See the [sourced pitch numbers](docs/pitch-numbers.md) for alternative-data spending estimates and illustrative customer billings at different adoption levels.

## What the agent observed at MSG

At the December 5, 2026 Agentic Finance Hack in New York, we asked whether nearby bars quoted longer waits after the St. John’s game at Madison Square Garden. Gemini called hosts through AgentPhone and asked how long two people would wait for a table. At 12:58 p.m. ET, The Keg Room reported **no wait for two**. At 2:39 p.m. ET, the same bar quoted **10–15 minutes**. Both records include the survey question, call start time, host-reported estimate and a SHA-256 fingerprint of the private provider record. [Inspect the pinned MSG snapshot](https://github.com/msmalls54/nyc-field-mcp/blob/528ffe724295976ac2999bb87e5016d5e6e480b1/demo/msg.json)

We built Kenny for the event’s **Markets & Trading** and **Agentic Payments** tracks. The public endpoint lets another agent repeat the camera lookup. [Hackathon brief](https://luma.com/financehack) · [Open the system map](https://nyc-field-production.up.railway.app/) · [Connect an MCP client](field-mcp/README.md)

Gemini called **16 restaurants and bars** during the game. Six hosts quoted no wait for a walk-in party of two. In its first round of callbacks after the final, Gemini called seven restaurants. The Keg Room gave the only numeric wait in that round. Tír na Nóg gave a seating availability update, two calls yielded no estimate, and three went unanswered. Two venue desks were tracked separately.

| Measurement | During the game | After the game |
| --- | --- | --- |
| The Keg Room · table for two | No wait | 10–15 minutes. Asked whether they expected more walk-ins over the next half hour, the host said “We do.” |
| Tír na Nóg · table for two | No wait | Staff said they could take tables again around 6:30–7 p.m. |
| PENN 1 valet · time to retrieve a car | Under 10 minutes | About 20 minutes |

![The Keg Room quoted zero minutes at 12:58 p.m. and 10–15 minutes at 2:39 p.m. Numeric waits came from six of 16 in-game calls and one of seven first-round callbacks.](demo/msg-waits-dec5.png)

At 3:37 p.m. ET, The Keg Room initially said the wait could exceed two hours, then checked and revised its estimate to about an hour without a guarantee. PENN 1 valet quoted five minutes to retrieve a car, following estimates of under ten minutes during the game and about 20 minutes just after it. The Penrose went to voicemail on the first comparison call and quoted about 35 minutes on the second. The Stumble Inn initially gave no estimate. On its callback, 20 minutes was audible and the start of the estimate was unclear. The field snapshot contains 40 venue and service calls. [Inspect the later call wave](https://github.com/msmalls54/nyc-field-mcp/blob/f014bf29884bf5da4a3fff3c2bbefcbb7438b014/demo/msg.json)

**What did the ticket market show?** On December 3, Ticket Market Data reported 4,122 primary seats listed on Ticketmaster, starting at $58 including fees. The listing shows available inventory. Completed sales would require transaction records. ESPN reported attendance of 16,358, compared with 19,812 at each of two St. John's games at MSG in February 2025. The cheapest Hello Tickets listing, fees included, fell from $238 on October 6 to $72 on game day. These are listed prices, not completed sales. They fit the six in-game "no wait" quotes, but they don't measure the crowd on their own. [Ticket market snapshot](demo/msg-ticket-market.json)

**How much weight should a trader give it?** The three Keg Room calls establish a change in what one venue quoted. Numeric coverage was **6 of 16** in-game calls and **1 of 7** restaurant calls in the first callback round. The selection favors venues that answered earlier. A study of neighborhood demand needs repeated measurements across venues and comparable Saturdays.

**Baseline plan.** On Saturday, December 12, 2026, repeat the table-for-two question at the same seven venues at their December 5 call times, label that sample as preceding evening shows at both MSG venues, and repeat on a schedule-cleared Saturday and on later game days to test whether the difference recurs. [Arena calendar](https://msg.com/madison-square-garden) · [Theater event](https://www.msg.com/events-tickets/warriors-boxing-professional-boxing-infosys-theater-at-madison-square-garden-december-2026/3B0065568E6424E4)

At Seventh Avenue and West 32nd Street, Penn Station and the Garden share a frontage. OpenCV marked people and vehicles in the crosswalk view. Two runners photographed and filmed the area from the sidewalk, submitting **seven field receipts**. MongoDB put those receipts on the same timeline as the frames and calls. [Runner workflow](field-mcp/RUNNER.md) · [Evidence writer](field-mcp/watch-evidence.js)

![OpenCV boxes around pedestrians and vehicles on the Seventh Avenue approach to MSG](demo/msg-seventh-and-32nd.jpg)

*Seventh Avenue at West 32nd Street. NYC DOT frame retrieved December 5 at 2:22 p.m. ET. Each box marks a detection in this still.*

The final field watch archived **638 camera sample records across 29 sweeps**. The last sweep started at 4:16 p.m. ET. Pedestrian detections moved in different directions across the two Eighth Avenue approaches. These counts describe people visible in individual frames. [Field watch recap](https://github.com/msmalls54/nyc-field-mcp/blob/0a63907f32cae4c5eef6dc44ca4a49c918a8f410/demo/msg-watch-recap.md)

## How the research gets bought

Our internal buyer, running Gemini Hydrogen, ordered the two Keg Room wait estimates for a party of two. Kenny checked the venue, game phases, timestamps, questions and evidence fingerprints against the pinned offer. The order covered the factual summaries for internal research. Stripe confirmed **$1.00 USD in test mode**. A second settlement request returned the original payment and charge IDs. [Buyer’s offer](demo/keg-wait-product.json) · [Delivery and payment receipt](demo/keg-wait-receipt.json) · [Buyer code](field-mcp/buyer-agent.js)

Runner compensation had its own receipts. The private phone worker issued a **$5 Stripe sandbox customer-balance credit** to each of the two MSG runners for their field session. The buyer walkthrough also includes the earlier **$8 synthetic station-sign order**. [Buyer walkthrough](field-mcp/BUYER.md)

## How we used the hackathon partners

| Partner | Decision we made | What you can inspect |
| --- | --- | --- |
| **Google DeepMind · Gemini Hydrogen** | OpenCV locates objects. We gave Hydrogen the annotated frame to describe what a researcher could see from that corner. At Seventh and 32nd it identified street activity and flagged the distant doorway. Gemini used the Hydrogen model to handle hosts’ replies during the wait survey. | Read the camera review beside its detections, then compare the venue’s numeric wait with the host’s separate outlook. [Vision collector](field-mcp/msg_camera_watch.py) · [MSG observations](https://github.com/msmalls54/nyc-field-mcp/blob/528ffe724295976ac2999bb87e5016d5e6e480b1/demo/msg.json) |
| **MongoDB Community** | A host can quote a range of 10–15 minutes. A camera produces a JPEG and detections. A runner submits a clip. We kept each observation in its natural form and queried the records by time and source to build one interface. | The published JSON includes restaurant ranges, camera timestamps and seven runner receipts. The operator can retrieve the exact export from `interface_snapshots` by its SHA-256. [Evidence writer](field-mcp/watch-evidence.js) · [Feed exporter](field-mcp/interface-feed.js) |
| **Archil** | Citi Bike updates its station feed throughout the day. We saved the original bytes of a station reading to a persistent disk so another agent could inspect the reading after the feed changed. | A fresh read-only mount reproduced the digest for **W 21 St & 6 Ave**. Inspect the verifier below. On the operator’s private MCP, call `verify_citibike_evidence` with `db7d38d7afba3500f78569469c987fe7fb8b0837d21d6aac11b64c63059f3dde`. [Archive and verifier](field-mcp/archil.js) |

**Gensyn’s Delphi** supplies a buyer’s research question from the other direction. We connected its public evidence-bounty catalog so an agent can inspect a market’s cutoff and resolution source before deciding whether it can obtain useful evidence in time. Gensyn participated in the event’s speaker lineup. [Delphi tool](field-mcp/delphi.js) · [Event program](https://luma.com/financehack)

## How the agent reaches the street

- **Manufact’s `mcp-use` and Railway** expose the public field desk contact, MSG research, camera, Citi Bike and Delphi tools over Streamable HTTP. The operator runs the phone, payment and evidence tools on a private connection. [MCP setup](field-mcp/README.md)
- **NYC DOT and OpenCV** provide the street images and detections. **AgentPhone** gives Gemini a number for voice, texts and runner media. Gemini sent the MSG assignments to the runners’ individual text threads. The private worker uses **Primitive** for email uploads and receipts. **Luma** carried the practice invitations. [Runner workflow](field-mcp/RUNNER.md)
- The operator connects privately to **Alpaca paper and Kalshi** for portfolio holdings and market rules. They give the trader a starting question and a way to decide which local observation is worth buying.

## Beyond NYC · a proposed satellite connection

On March 26, 2024, the *Dali* struck Baltimore’s Francis Scott Key Bridge. Maxar satellite imagery published that day showed the ship and the collapsed span. A freight analyst could ask, “What was obstructing the channel entrance, and when was it last visible?” [Contemporaneous report and Maxar image](https://news.usni.org/2024/03/26/coast-guard-heading-search-and-rescue-effort-after-container-ship-collapses-baltimore-bridge)

A proposed **SkyFi** tool would let the agent search that footprint before and after the collision, compare acquisition times, resolution and cloud cover, and return available scene IDs and licensed previews. A buyer could pair the observation with a port authority notice establishing which vessels could pass. [SkyFi archive API](https://app.skyfi.com/platform-api/docs)

<details>
<summary>Production roadmap with other event partners</summary>

| Partner | Use case to test |
| --- | --- |
| **Coder** | Give a second research desk a reproducible workspace to replay a saved observation. |
| **Monk** | Match accepted evidence deliveries to a desk’s invoice and reconcile payment. |
| **Nimble** | Collect permitted ticket-listing snapshots seven days, 24 hours and two hours before an event. |
| **Cognee** | Connect events, entrances and past assignments so the next runner can use a prior sightline. |
| **You.com** | Find candidate primary sources, such as an official venue calendar or a box score, before commissioning fieldwork. |

</details>

## Build the interface

Clone the public repository and start the local preview.

```sh
git clone https://github.com/msmalls54/nyc-field-mcp.git
cd nyc-field-mcp
python3 -m http.server 8080 --bind 127.0.0.1
```

Open [the starter data](http://127.0.0.1:8080/demo/msg.json). From a page on the same origin, use `fetch('/demo/msg.json').then(r => r.json())`. The committed snapshot includes both game phases and all seven runner receipts. It works offline. Sample photos are ready to render using `<img src={photo.data_url}>`.

The [field watch dashboard](demo/index.html), contributed by [@jooozhu320-nyu](https://github.com/jooozhu320-nyu), visualizes a fixed snapshot of pedestrian detections, the score, Citi Bike dock availability and in-game restaurant calls. Open it at `http://127.0.0.1:8080/demo/` with internet access for Chart.js.

During the December 5 watch, the desk publishes the latest shared snapshot to the public **field-data** branch. Refresh the local preview from the repository root.

```sh
curl -fsSL 'https://raw.githubusercontent.com/msmalls54/nyc-field-mcp/field-data/demo/msg.json' \
  -o demo/msg.json.tmp && mv demo/msg.json.tmp demo/msg.json
```

| JSON field | How to use it |
| --- | --- |
| `game` | ESPN checks in time order. Use the last item for score and clock. |
| `approach_traffic` | Compare visible person detections between the latest two distinct stills at each MSG approach. Pairs must pass a background similarity check. The counts measure people visible in each frame. Direction requires a sequence that shows movement. |
| `camera_samples` | Group by `camera_id`, then by sweep. `observed_at` is retrieval time. `coordinates_lat_lon` is [latitude, longitude]. OpenCV counts are per frame. Check `same_as_previous` and camera angle before comparing. |
| `photos` | Saved representative MSG and Target JPEGs. The hash and timestamp identify the observation. The DOT URL in a camera sample points to the latest public view. |
| `restaurants`, `venue_desks` | Match the venue across phases. Use `call_id` to identify the provider call. For `question_evidence: captured`, the question comes from the agent side of the transcript. For `script_only`, the field gives the planned question. `call_record_sha256` covers the original private file. `transcript_sha256` covers its transcript array serialized as UTF-8 JSON with sorted keys, compact separators and literal Unicode. Empty transcripts have a null digest. Preserve zero, unknown, ranges, and exclusive upper bounds. A valet estimate under ten minutes has an exclusive upper bound of 10. |
| `bike_stations` | Plot reported availability by station and timestamp. Inventory can change through trips or rebalancing. |
| `runner_receipts` | Submitted evidence metadata. An empty list means no verified submission is present. Photos, clips and conversations stay on the operator's private system. |
| `target` | The latest Target camera review. Store entries and exits are unknown unless an actual threshold crossing can be verified. |

## Historical MSG attendance

Open the [attendance explorer](https://nyc-field-production.up.railway.app/attendance/) for date, NBA, college basketball and concert filters, source details, pagination, and filtered JSON/CSV downloads. The same page works in the repository preview at `/demo/msg-attendance/`. Filter URLs are shareable and preserve the current view.

Agents can call the hosted MCP tool `query_msg_attendance` or use the paginated read-only API: `/api/msg-attendance?type=college_basketball&from=2025-01-01&to=2025-12-31&limit=25`. The API returns matched-result coverage, source records and a `links.next` URL. Use `view=concert_aggregates` for multi-show totals. [Query contract and deployment](field-mcp/README.md#historical-attendance-explorer)

The [historical attendance package](demo/msg-attendance/README.md), contributed by [@whaslettiv](https://github.com/whaslettiv), contains 3,156 game, concert and tournament-session records spanning 1968–2026, plus 148 separate multi-show concert reports. It includes source links, explicit unknowns, capacity provenance and validation results. Coverage is partial; 510 event attendance figures are unknown.

Use the [JSON dataset](demo/msg-attendance/msg_attendance.json) for the site and agents, validate it against the [JSON Schema](demo/msg-attendance/msg_attendance.schema.json), or inspect the [event CSV](demo/msg-attendance/msg_events.csv). From the repository-root preview, load `fetch("/demo/msg-attendance/msg_attendance.json").then(r => r.json())`. Percentages use a 0–100 scale and identify nominal basketball-capacity benchmarks. Multi-show totals and related tournament game references are non-additive and remain separate from the main records.

## Run the MCP

The [Kenny setup guide](field-mcp/README.md) covers local setup and the [public Railway endpoint](https://nyc-field-production.up.railway.app/mcp). It supplies live public camera and station tools. Credentials for the phone, payment and private MongoDB integrations live in the operator environment.

The operator's MongoDB database is `nyc_field`. It holds the underlying evidence and the exact UI payload in `interface_snapshots`, keyed by the SHA-256 of the exported JSON. The operator can run `node field-mcp/interface-feed.js --github` after a collection round to archive and publish the current payload. The local SMS/voice service and its private runtime are separate from this repository.
