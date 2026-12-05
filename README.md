# NYC Field MCP

**Give a trader an agent that can go check.**

A trader following Madison Square Garden can look up the final score. What happened at the bars around the arena after the buzzer? Field MCP gives a research agent three ways to find out. It can inspect a street camera, call a host, or pay a local runner for a photo or clip. A second agent can retrieve the evidence and see who observed what, where and when.

**[Open the system map](https://nyc-field-production.up.railway.app/)** · **[Inspect the MSG evidence](https://github.com/msmalls54/nyc-field-mcp/blob/field-data/demo/msg.json)** · **[Connect an MCP client](field-mcp/README.md)**

## What happened at the Garden

During the St. John’s game, Neon called **16 restaurants and bars**. Six hosts reported **no wait for two**. At **The Keg Room**, the estimate went from **no wait during the game to 10–15 minutes afterward**. Asked if they expected more walk-ins in the next half hour, the host said “We do.” Tír na Nóg also reported no wait during the game. On the callback its host said they could take tables again around **6:30–7 p.m.** Those are two venue-level changes a trader can check against the call times. [Field observations](https://github.com/msmalls54/nyc-field-mcp/blob/field-data/demo/msg.json)

The street cameras answered a different question. They showed pedestrians at Seventh Avenue and West 32nd Street, where Penn Station and the Garden share a frontage. Two runners submitted **seven field receipts** from the area. Their photos and clips let the researcher inspect the scene from the sidewalk. Each runner received a **$5 Stripe sandbox credit** and a receipt. [Runner workflow](field-mcp/RUNNER.md)

![OpenCV boxes around visible people and vehicles on the Seventh Avenue approach to MSG](demo/msg-seventh-and-32nd.jpg)

*Seventh Avenue at West 32nd Street. NYC DOT frame retrieved December 5 at 2:22 p.m. ET. Each box marks a detection in this still.*

## From a research question to a receipt

1. **Ask for a measurement.** “How long would a walk-in party of two wait near MSG?” gives every host the same question.
2. **Choose a source.** Use a camera for visible street activity, a phone for a host’s estimate, or a runner when the view is blocked.
3. **Compare the evidence.** Match the restaurant or camera angle across observations. Keep each timestamp, source and unanswered question with the result.
4. **Deliver it to a buyer.** In a separate buyer demo, the agent checked delivery and research permissions before completing an **$8 Stripe sandbox purchase**. [Buyer walkthrough](field-mcp/BUYER.md)

```mermaid
flowchart LR
    A[Trader or buyer agent] --> M[Field MCP]
    M --> C[Inspect a camera]
    M --> V[Call a host]
    M --> R[Commission a runner]
    C --> E[Timestamped evidence]
    V --> E
    R --> E
    E --> B[Buyer reviews delivery]
    B --> P[Stripe settlement]
```

## A satellite question the same agent could ask

**Historical example · proposed SkyFi connection.** On March 26, 2024, the *Dali* struck Baltimore’s Francis Scott Key Bridge. Maxar satellite imagery published that day showed the ship and the collapsed span. A trader researching freight disruption could ask **what obstruction was visible at the channel entrance and when it was observed**. [Contemporaneous report and Maxar image](https://news.usni.org/2024/03/26/coast-guard-heading-search-and-rescue-effort-after-container-ship-collapses-baltimore-bridge)

With a SkyFi archive tool connected to Field MCP, an agent could search the same footprint before and after the collision, check acquisition times, resolution and cloud cover, then return suitable scene IDs, source attribution and permitted previews. A port authority notice would establish navigation restrictions. The imagery would document what was visible when the satellite passed. The published Maxar image establishes the historical example. Availability and licensing of a matching SkyFi scene would require an archive search. This is a proposed integration. The MSG demo used ground observations. [SkyFi archive API](https://app.skyfi.com/platform-api/docs)

## How we used the hackathon partners

At Seventh Avenue and West 32nd Street, the city camera could see taxis, pedestrians and a crosswalk. Could it see people coming through a **Garden door**? That distinction shaped how we used three of the event partners. [Agentic Finance Hack partner list](https://luma.com/financehack)

| Partner | What we used it for and why | What a judge can inspect |
| --- | --- | --- |
| **Google DeepMind · Gemini Hydrogen** | OpenCV draws boxes around street objects. We gave Hydrogen the frame and detections and asked whether both a signed MSG entrance and its threshold were visible. At Seventh and 32nd, it flagged the doorway as unverified. That gave us a specific shot to commission from the sidewalk. The same model handles host conversations, including the distinction between a wait for a table and time spent on hold. | Inspect the camera review beside its source image, then look at the timestamp on the runner’s field submission. [Vision prompt and collector](field-mcp/msg_camera_watch.py) · [Demo feed](https://github.com/msmalls54/nyc-field-mcp/blob/field-data/demo/msg.json) |
| **MongoDB · Community** | A camera returns an image hash and a retrieval time. A host can say “under ten minutes.” A runner sends a video. MongoDB keeps the original meaning of each observation in its own document while letting the interface query all three by time and subject. We also save the exact JSON the interface received, so another researcher can reopen the same view. | The MSG feed has seven field receipts from two runners. Compare a receipt timestamp with a camera sample or a venue estimate. The operator can reopen the exported payload in `interface_snapshots` by its SHA-256. [Evidence writer](field-mcp/watch-evidence.js) · [Feed exporter](field-mcp/interface-feed.js) |
| **Archil · persistent disks and sandboxes** | A buyer may inspect a rapidly changing signal after it has disappeared from the source. We wrote the exact bytes of a Citi Bike station reading to an Archil disk and named the file by its hash. A second agent can reopen that file on a fresh read-only mount and verify the bytes independently of the collecting agent’s memory. | We reopened the **W 21 St & 6 Ave** reading and verified its digest. On the private MCP, call `verify_citibike_evidence` with `db7d38d7afba3500f78569469c987fe7fb8b0837d21d6aac11b64c63059f3dde`. [Archive and verifier](field-mcp/archil.js) |

**Gensyn · Delphi** was represented in the event’s speaker lineup. We used its public evidence-bounty catalog to find requests for evidence a runner could deliver before the buyer’s deadline. The MCP returns the market, cutoff and resolution source so the agent can check the fit before paying a runner. We demonstrated discovery. The observation purchase in our demo used a separate research buyer and Stripe. [Delphi tool](field-mcp/delphi.js) · [Buyer flow](field-mcp/BUYER.md)

### Where the other event partners could fit

These are proposed extensions for a production build. Each addresses a specific piece of work that the demo leaves open.

| Partner | Use case we would test |
| --- | --- |
| **Coder** | Give a second research team a reproducible workspace with the camera tooling and public MCP client already configured. Test whether they can replay a saved observation without access to the operator’s Mac. |
| **Monk** | When a research desk buys observations on invoice, match accepted deliveries to that buyer’s receivable and reconcile the invoice when paid. Our hackathon buyer settles one sandbox purchase at a time. |
| **Nimble** | Collect permitted ticket-listing snapshots seven days, 24 hours and two hours before an event. Preserve timestamps and source coverage so a missing snapshot never looks like zero inventory. |
| **Cognee** | Connect events, venue aliases, entrances and prior assignments. A future agent asking about the Garden could then retrieve what previous runners learned about the adjacent Penn Station doors. |
| **You.com** | Find candidate sources for a new field question, such as an official box score or a venue calendar. Give the researcher the original source to check before spending money on fieldwork. |

## How the field desk reaches the street

- **Manufact’s `mcp-use` and Railway** expose the public camera, Citi Bike and Delphi tools over Streamable HTTP. Compatible agents can use the same interface. The operator runs the phone, evidence and payment services privately. [System map](https://nyc-field-production.up.railway.app/) · [Connect a client](field-mcp/README.md)
- **NYC DOT and OpenCV** supply the street stills and object detections. **AgentPhone** gives Neon a number for calls, texts and runner media. **Luma** carried practice invitations. For the MSG session, Neon sent two assignments directly to the runners’ individual text threads. **Primitive** provides email uploads and receipt delivery. [Runner workflow](field-mcp/RUNNER.md)
- **Stripe** makes the research purchase and runner compensation visible as separate transactions. The synthetic buyer completed an $8 sandbox purchase after evidence and research permission were available. For the MSG field session, each runner received a $5 Stripe sandbox customer-balance credit and a receipt. Live bank payouts remain future work. [Buyer settlement](field-mcp/BUYER.md)
- **Alpaca paper and Kalshi** give Neon portfolio holdings and contract rules through separate operator connections. They help a trader decide what to investigate. A field observation can be useful before anyone decides to trade.

## Build the interface

Clone the repository after accepting the GitHub invitation.

```sh
gh repo clone msmalls54/nyc-field-mcp
cd nyc-field-mcp
python3 -m http.server 8080 --bind 127.0.0.1
```

Open [the starter data](http://127.0.0.1:8080/demo/msg.json). From a page on the same origin, use `fetch('/demo/msg.json').then(r => r.json())`. The committed snapshot works offline. Sample photos are ready to render using `<img src={photo.data_url}>`.

During the December 5 watch, the desk publishes the latest shared snapshot to the private **field-data** branch. Run this command from the checkout to refresh your local file without switching your code branch. For a hosted frontend, fetch private GitHub content on its backend using a read-only credential.

```sh
gh api -H 'Accept: application/vnd.github.raw+json' \
  'repos/msmalls54/nyc-field-mcp/contents/demo/msg.json?ref=field-data' \
  > demo/msg.json.tmp && mv demo/msg.json.tmp demo/msg.json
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

The [Field MCP README](field-mcp/README.md) covers local setup and the [public Railway endpoint](https://nyc-field-production.up.railway.app/mcp). It supplies live public camera and station tools. Credentials for the phone, payment and private MongoDB integrations live in the operator environment.

The operator's MongoDB database is `nyc_field`. It holds the underlying evidence and the exact UI payload in `interface_snapshots`, keyed by the SHA-256 of the exported JSON. The operator can run `node field-mcp/interface-feed.js --github` after a collection round to archive and publish the current payload. The local SMS/voice service and its private runtime are separate from this repository.
