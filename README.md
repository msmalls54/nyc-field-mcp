# NYC Field MCP

NYC Field MCP gives a trader’s research agent a way to collect alternative data on demand. When the answer to a question is out on the street, the agent can check a camera or commission an observation from someone on the ground. Neon, the field desk’s phone agent, can call a business for a measurement. The buyer receives evidence with a time and source and can pay for it through Stripe.

| What the agent needs | How the field desk gets it |
| --- | --- |
| Eyes on a location | NYC DOT supplies street-camera stills. OpenCV detects people and vehicles in each frame. Gemini Hydrogen reviews the image and describes what the camera angle actually shows. |
| An answer from a person | AgentPhone gives Neon a phone number for calls and texts. Gemini Hydrogen handles the business survey conversation. A host’s wait estimate gets its own timestamp and source. |
| A better view | The private MCP queues a task for an opt-in runner. Luma carries the invitation when an event is used. Runners can send Neon a photo or short video. Primitive provides an email upload and confirmation channel during phone assignments. |
| Evidence a buyer can check | MongoDB stores the observation history, camera photos and interface snapshots. Archil archives selected station readings and runner-approved summaries under a content hash that another agent can verify. |
| A purchase receipt | After checking the evidence and the runner’s permission, the buyer tool makes a Stripe sandbox purchase. The runner demo records the amount owed. The phone rehearsal can also post a Stripe test credit and send a confirmation through Primitive. [Buyer and runner payment flow](field-mcp/BUYER.md) |

The server uses `mcp-use` and exposes its public tools on Railway over Streamable HTTP. Any compatible agent can connect. The operator runs the private tools and the phone service. [System map](https://nyc-field-production.up.railway.app/) · [Connect an MCP client](field-mcp/README.md)

**Trading context is optional.** Neon can look up holdings through the operator’s Alpaca paper connection and read Kalshi quotes and settlement rules through a separate local market service. The public MCP can search Gensyn Delphi for open evidence bounties and their deadlines. A buyer can commission an observation directly through the private MCP, independently of those markets.

### Demo at Madison Square Garden

Did nearby walk-in waits change after the game? Neon asks for a table-for-two estimate before and after. A camera shows how busy the approach looks, and a runner can capture a signed doorway when the camera angle misses it. A trader can inspect each observation and decide how much weight to give it. The interface below reads the demo’s JSON feed.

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
| `camera_samples` | Group by `camera_id`, then by sweep. `observed_at` is retrieval time. `coordinates_lat_lon` is [latitude, longitude]. OpenCV counts are per frame. Check `same_as_previous` and camera angle before comparing. |
| `photos` | Saved representative MSG and Target JPEGs. The hash and timestamp identify the observation. The DOT URL in a camera sample points to the latest public view. |
| `restaurants`, `venue_desks` | Match the venue across phases. Preserve zero, unknown, ranges, and exclusive upper bounds. A valet estimate under ten minutes has an exclusive upper bound of 10. |
| `bike_stations` | Plot reported availability by station and timestamp. Inventory can change through trips or rebalancing. |
| `runner_receipts` | Submitted evidence metadata. An empty list means no verified submission is present. Photos, clips and conversations stay on the operator's private system. |
| `target` | The latest Target camera review. Store entries and exits are unknown unless an actual threshold crossing can be verified. |

## Run the MCP

The [Field MCP README](field-mcp/README.md) covers local setup and the [public Railway endpoint](https://nyc-field-production.up.railway.app/mcp). It supplies live public camera and station tools. Credentials for the phone, payment and private MongoDB integrations live in the operator environment.

The operator's MongoDB database is `nyc_field`. It holds the underlying evidence and the exact UI payload in `interface_snapshots`, keyed by the SHA-256 of the exported JSON. The operator can run `node field-mcp/interface-feed.js --github` after a collection round to archive and publish the current payload. The local SMS/voice service and its private runtime are separate from this repository.
