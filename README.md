# Kenny

**Kenny is an alternative-data MCP for traders.** A research desk connects its own agent to Kenny to call businesses, inspect cameras, and commission fieldwork. The desk can ask for a new observation or buy access to a dataset Kenny has already collected.

## How Kenny can earn revenue

A research desk can pay for tool access, a specific field assignment, or the right to use data already collected.

| What the buyer wants | What Kenny would charge for | Example |
| --- | --- | --- |
| **Use the hosted MCP** | A desk subscription or metered tool calls. The desk’s agent runs its own research. | Check a street camera each Saturday and compare the observations. |
| **Commission a new observation** | A quoted fee for a completed assignment. The buyer defines the evidence and deadline. The quote covers collection, including runner compensation when needed. | Request a timestamped clip of one venue entrance before tipoff. |
| **License existing data** | A one-time historical license or a subscription to updates, within the rights granted by sources and contributors. | License a series of venue wait estimates for game days and comparable Saturdays. |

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

The public demo exposes camera, Citi Bike and Delphi tools. The field desk operates the phone, runner and payment tools through its private MCP connection. [Inspect the public tools](field-mcp/README.md)

## What the agent found at MSG

At the December 5, 2026 Agentic Finance Hack in New York, we asked whether nearby bars quoted longer waits after the St. John’s game at Madison Square Garden. Neon, our phone agent, used AgentPhone and Gemini Hydrogen to ask hosts directly. At 12:58 p.m. ET, The Keg Room reported **no wait for two**. At 2:39 p.m. ET, the same bar quoted **10–15 minutes**. A trader can open the two observations, see the question and compare the answers. [Inspect the MSG evidence](https://github.com/msmalls54/nyc-field-mcp/blob/field-data/demo/msg.json)

We built Kenny for the event’s **Markets & Trading** and **Agentic Payments** tracks. The MSG study demonstrates field collection. In the buyer demo, an agent specified what counted as delivery, checked research permission, and settled the agreed price in Stripe’s sandbox. [Hackathon brief](https://luma.com/financehack) · [Open the system map](https://nyc-field-production.up.railway.app/) · [Connect an MCP client](field-mcp/README.md)

Neon called **16 restaurants and bars** during the game. Six hosts quoted no wait for a walk-in party of two. After the final, Neon called seven venues back with the same question. It also followed up with two venue desks. The clearest comparisons came from three places.

| Measurement | During the game | After the game |
| --- | --- | --- |
| The Keg Room · table for two | No wait | 10–15 minutes. Asked whether they expected more walk-ins over the next half hour, the host said “We do.” |
| Tír na Nóg · table for two | No wait | Staff said they could take tables again around 6:30–7 p.m. |
| PENN 1 garage · time to retrieve a car | Under 10 minutes | About 20 minutes |

For a trader following live-event demand, The Keg Room is now worth sampling on a Saturday without a game. Repeating the same question at the same hour would show whether a 10–15 minute wait is unusual there.

The cameras covered a different part of the story. At Seventh Avenue and West 32nd Street, Penn Station and the Garden share a frontage. OpenCV marked people and vehicles in the crosswalk view. Two runners photographed and filmed the area from the sidewalk, submitting **seven field receipts**. MongoDB put those receipts on the same timeline as the frames and calls. [Runner workflow](field-mcp/RUNNER.md) · [Evidence writer](field-mcp/watch-evidence.js)

![OpenCV boxes around pedestrians and vehicles on the Seventh Avenue approach to MSG](demo/msg-seventh-and-32nd.jpg)

*Seventh Avenue at West 32nd Street. NYC DOT frame retrieved December 5 at 2:22 p.m. ET. Each box marks a detection in this still.*

## How the research gets bought

The two MSG runners each received a **$5 Stripe sandbox customer-balance credit** and a receipt for their field session. We tested the buyer’s side with a separate **$8 synthetic order** for a Citi Bike station-sign observation. The buyer agent checked the submission against the assignment and verified the runner’s permission for that buyer to use the summary. Stripe then issued the test payment receipt. Replaying the order returned the same receipt. [Buyer walkthrough](field-mcp/BUYER.md)

## How we used the hackathon partners

| Partner | Decision we made | What you can inspect |
| --- | --- | --- |
| **Google DeepMind · Gemini Hydrogen** | OpenCV locates objects. We gave Hydrogen the annotated frame to describe what a researcher could see from that corner. At Seventh and 32nd it identified street activity and flagged the distant doorway. Hydrogen also handled conversational turns when hosts answered Neon’s wait question. | Read the camera review beside its detections, then compare the venue’s numeric wait with the host’s separate outlook. [Vision collector](field-mcp/msg_camera_watch.py) · [MSG observations](https://github.com/msmalls54/nyc-field-mcp/blob/field-data/demo/msg.json) |
| **MongoDB Community** | A host can quote a range of 10–15 minutes. A camera produces a JPEG and detections. A runner submits a clip. We kept each observation in its natural form and queried the records by time and source to build one interface. | The published JSON includes restaurant ranges, camera timestamps and seven runner receipts. The operator can retrieve the exact export from `interface_snapshots` by its SHA-256. [Evidence writer](field-mcp/watch-evidence.js) · [Feed exporter](field-mcp/interface-feed.js) |
| **Archil** | Citi Bike updates its station feed throughout the day. We saved the original bytes of a station reading to a persistent disk so another agent could inspect the reading after the feed changed. | A fresh read-only mount reproduced the digest for **W 21 St & 6 Ave**. Inspect the verifier below. On the operator’s private MCP, call `verify_citibike_evidence` with `db7d38d7afba3500f78569469c987fe7fb8b0837d21d6aac11b64c63059f3dde`. [Archive and verifier](field-mcp/archil.js) |

**Gensyn’s Delphi** supplies a buyer’s research question from the other direction. We connected its public evidence-bounty catalog so an agent can inspect a market’s cutoff and resolution source before deciding whether it can obtain useful evidence in time. Gensyn participated in the event’s speaker lineup. [Delphi tool](field-mcp/delphi.js) · [Event program](https://luma.com/financehack)

## How the agent reaches the street

- **Manufact’s `mcp-use` and Railway** expose the public camera, Citi Bike and Delphi tools over Streamable HTTP. The operator runs the phone, payment and evidence tools on a private connection. [MCP setup](field-mcp/README.md)
- **NYC DOT and OpenCV** provide the street images and detections. **AgentPhone** gives Neon a number for voice, texts and runner media. Neon sent the MSG assignments to the runners’ individual text threads. **Primitive** handles email uploads and receipts. **Luma** carried the practice invitations. [Runner workflow](field-mcp/RUNNER.md)
- **Alpaca paper and Kalshi** give the operator’s agent portfolio holdings and market rules. They give the trader a starting question and a way to decide which local observation is worth buying.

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

Open [the starter data](http://127.0.0.1:8080/demo/msg.json). From a page on the same origin, use `fetch('/demo/msg.json').then(r => r.json())`. The committed snapshot works offline. Sample photos are ready to render using `<img src={photo.data_url}>`.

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
| `restaurants`, `venue_desks` | Match the venue across phases. Preserve zero, unknown, ranges, and exclusive upper bounds. A valet estimate under ten minutes has an exclusive upper bound of 10. |
| `bike_stations` | Plot reported availability by station and timestamp. Inventory can change through trips or rebalancing. |
| `runner_receipts` | Submitted evidence metadata. An empty list means no verified submission is present. Photos, clips and conversations stay on the operator's private system. |
| `target` | The latest Target camera review. Store entries and exits are unknown unless an actual threshold crossing can be verified. |

## Run the MCP

The [Kenny setup guide](field-mcp/README.md) covers local setup and the [public Railway endpoint](https://nyc-field-production.up.railway.app/mcp). It supplies live public camera and station tools. Credentials for the phone, payment and private MongoDB integrations live in the operator environment.

The operator's MongoDB database is `nyc_field`. It holds the underlying evidence and the exact UI payload in `interface_snapshots`, keyed by the SHA-256 of the exported JSON. The operator can run `node field-mcp/interface-feed.js --github` after a collection round to archive and publish the current payload. The local SMS/voice service and its private runtime are separate from this repository.
