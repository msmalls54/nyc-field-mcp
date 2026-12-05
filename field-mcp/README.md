# Kenny

This server gives MCP-compatible research agents tools to collect and buy field observations. The public service exposes city cameras, computer vision, station inventory and evidence-market discovery. The private service adds runner requests, evidence history and Stripe sandbox settlement. Gemini handles calls, texts and runner media through the operator’s phone worker. [Product and demo](../README.md) · [Runner tools](RUNNER.md) · [Buyer tools](BUYER.md)

## Connect your agent for the live demo

**Server URL** · `https://nyc-field-production.up.railway.app/mcp`

**Transport** · Streamable HTTP · **Authentication** · No sign-in

Use the hosted server from your own computer. A repo clone, API key and local server are unnecessary for the camera demo.

**Stage prompt** · “Ask Kenny for its field desk phone number and assignment email. Then pull the MSG attendance, ticket asking prices and Keg Room waits with their timestamps.”

The agent calls `get_field_desk_contact` and `get_msg_event_context`. Assigned runners can call or text **(240) 226-1926** and send media to **neon@green-slate.primitive.email**.

### Claude on the web or desktop

1. Go to **Customize → Connectors → Add → Custom → Web**.
2. Name the connector **Kenny**, paste the full server URL above, and choose **No sign-in**. Save the connector.
3. Start a new chat, enable **Kenny** in the chat’s tools or connectors menu, and paste the stage prompt below. If your team workspace restricts custom connectors, a workspace owner can add Kenny for the team. [Claude connector guide](https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp)

### Claude Code

Run both commands from the directory where you will start Claude Code. Look for **Connected** in the second command’s output, then launch `claude` in that directory. [Claude Code MCP guide](https://code.claude.com/docs/en/mcp)

```sh
claude mcp add --transport http kenny https://nyc-field-production.up.railway.app/mcp
claude mcp get kenny
```

### Codex

Register the server on the demo laptop, then start a fresh Codex session with the same configuration. Run `/mcp` in the CLI to see the available tools. [Codex MCP guide](https://developers.openai.com/codex/mcp/)

```sh
codex mcp add kenny --url https://nyc-field-production.up.railway.app/mcp
codex mcp get kenny
```

### Stage prompt

> Use Kenny to show us what is visible outside Madison Square Garden right now. Call `find_nyc_cameras` near 40.7505, -73.9934. Pick an online camera at Eighth Avenue and West 33rd Street, or the nearest available intersection. Call `get_nyc_camera_frame` with its returned camera ID. Show the JPEG, name the intersection, give the retrieval time in New York, and include the NYC DOT source link so we can open it on the projector. Describe two things you can actually see.

For a follow-up, ask **“Use `detect_nyc_street_objects` on that camera ID. Show the marked frame and tell us how many pedestrians and vehicles the detector picked up.”** The detector fetches its own still. Each count describes one frame. NYC DOT supplies snapshots and the retrieval time is when Kenny fetched the image.

**Stage rehearsal, December 5.** Claude Code confirmed the public connection from a clean configuration. At 3:17 p.m. ET, a fresh Codex session fetched the Eighth Avenue and West 33rd Street camera and described a yellow taxi and pedestrians at the crosswalk. A separate MCP client decoded both the original and the annotated 352 × 240 JPEGs.

**Projector fallback.** If the chat describes the image without displaying it, open the DOT source link returned by the tool. If the camera is unavailable, ask Kenny to fetch the next camera in the search. The public server also serves a browser-ready annotated view at a separate Flatiron intersection. [Open Fifth Avenue at 23rd Street](https://nyc-field-production.up.railway.app/vision/flatiron.jpg)

## Run the server locally

From this folder, with Node 22.22.2 or newer, install dependencies and start the public observation tools.

```sh
npm ci
npm test
npm start
```

Connect a Streamable HTTP MCP client to `http://127.0.0.1:39765/mcp`. In Gemini CLI, set `mcpServers.nycField.httpUrl` to that URL. The server runs independently of the model.

```sh
npx mcp-use client connect nyc-field-public http://127.0.0.1:39765/mcp --no-oauth
npx mcp-use client nyc-field-public tools call find_citibike_stations '{"radius_m":800,"limit":3}'
```

`find_citibike_stations` uses 19 W 24th St as its default center. `get_citibike_station` takes a returned `station_id`. Station coordinates, inventory, service flags, disabled inventory and timestamps come from the Citi Bike GBFS feed. Stations can update at different times. E-bikes count toward available bikes. A zero dock or bike count can reflect a service issue or rebalancing.

`find_delphi_evidence_markets` searches open Delphi evidence bounties by terms and cutoff. Each market includes its own resolution sources.

`find_nyc_cameras` lists online NYC DOT cameras near a coordinate. `get_nyc_camera_frame` returns the latest city JPEG as MCP image content for vision-capable clients. The retrieval timestamp records when the agent fetched it. Lens direction, capture time and visibility of a particular storefront can vary.

`detect_nyc_street_objects` applies OpenCV DNN and the OpenCV Zoo YOLOX street-object classes to one frame. It returns pixel boxes, scores and a marked JPEG. The Railway example at [Fifth Avenue and 23rd Street](https://nyc-field-production.up.railway.app/vision/flatiron.jpg) runs the same detector. Workers load the revision-pinned model at first use and verify its checksum. Results are reused for 20 seconds.

A low-confidence small pedestrian triggers one crop of that same frame. A result marked `crop_confirmed` passed the higher crop threshold and overlapped the first candidate. Heavily overlapping car, bus and truck boxes are counted once. Similar scores for different vehicle types produce the label `vehicle`. All reported coordinates use the original image. The two views are derived from the same pixels.

## Local runner and evidence tools

Kenny’s runner workflow connects a human contributor to the research agent. Luma carries the private assignment brief. Gemini uses AgentPhone for questions, claims and incoming media. The operator records the verified field session and issues the runner’s Stripe sandbox credit. For a linked assignment, the private `get_runner_observation` tool returns the Luma invitation URL and the channel for claiming the task. [Follow an assignment](RUNNER.md)

The operator can enable the runner module with `FIELD_ENABLE_RUNNER=1` and Archil with `FIELD_ENABLE_ARCHIL=1` on a loopback listener. Use a second `PORT` for this instance. Archil reads `ARCHIL_DISK_ID`, `ARCHIL_API_KEY` and optionally `ARCHIL_REGION` from its environment. Keep credentials in the operator's runtime.

To preserve a reading, call the station tool and then `save_citibike_evidence` with the returned `observation_id` on that same running instance. The instance holds up to 4,096 recent observations for at most 30 minutes. A second client can call `verify_citibike_evidence` with the saved evidence ID. The saved evidence persists independently of the local observation cache.

For a searchable station timeline, set `FIELD_MONGODB_URI` on the evidence-enabled instance. The local demo uses MongoDB Community at `mongodb://127.0.0.1:39767`. Each successful station save returns `history_indexed` when indexing is configured. If it is false, the Archil receipt is still valid and the same save can retry indexing. Call `get_station_evidence_history` with a station ID to find archived readings and their Archil evidence IDs. Missing disabled-inventory counts in older readings are returned as null.

## Railway deployment

### Historical attendance explorer

The Railway entry point serves `/attendance/`, its same-origin assets, and `/api/msg-attendance`. The static explorer also works at `/demo/msg-attendance/` when serving the repository with `python3 -m http.server 8080`. UI and API use `demo/msg-attendance/query.js` for identical filtering. The hosted MCP exposes `query_msg_attendance`; the standalone `index.js` server retains its existing tools.

The read-only API accepts these optional parameters. Unknown, repeated or invalid parameters return HTTP 400 with a structured error. Date values are inclusive local dates, not timestamps.

| Parameter | Values / default |
| --- | --- |
| `type` | `all` (default), `nba_basketball`, `college_basketball`, `music` |
| `from`, `to` | Real ISO calendar dates, `YYYY-MM-DD`; a multi-show report matches when its range overlaps the selected dates |
| `q` | Performance search, up to 200 characters |
| `view` | `events` (default), `concert_aggregates` |
| `sort` | `date_desc` (default), `date_asc`, `attendance_desc`, `capacity_desc` |
| `limit` | 1–200, default 50. MCP: 1–100, default 25 |
| `offset` | Nonnegative integer, default 0 |

`records` contains one page. `summary` describes all matched records, not just the page, and includes unknown-attendance counts. `links.next` is null at the last page. There is no combined attendance total or average capacity percentage across unlike event types. Nulls stay unknown, real zeros stay zero, and percentages above 100 are preserved. Percentages have a 0–100 scale. The original dataset schema is available at `/attendance/msg_attendance.schema.json`; API pagination and semantics wrap those unchanged source records.

The 5.5 MB dataset is not embedded in the Railway Function, which has a 96 KB source limit. `attendance.js` fetches the commit-pinned public snapshot once per process, verifies its SHA-256, and reuses that snapshot for UI, API and MCP requests. Failed loads can retry and return HTTP 503 rather than a false empty result. Updating the data requires changing both `ATTENDANCE_SOURCE` and `ATTENDANCE_SHA256`. UI assets are bundled, not fetched from a mutable branch.

Run `node --test demo/msg-attendance/query.test.js field-mcp/attendance.test.js` from the repository root before deployment.

The [system map](https://nyc-field-production.up.railway.app/) and the [public MCP endpoint](https://nyc-field-production.up.railway.app/mcp) run on the same Railway Function in the NYC Field MCP project. The public function registers the field desk contact card, MSG event context, NYC camera, Citi Bike and Delphi tools. The private service on the operator’s Mac handles runner requests, evidence writes, payment tools and history.

Build the single-file Railway Function source from this directory. Upload the generated file through Railway’s function source editor or its connector.

```sh
node build-web-assets.mjs
npx --yes esbuild@0.28.0 railway.ts --bundle --minify --format=esm --platform=node --target=es2022 --packages=external --alias:mcp-use=mcp-use@2.13.1 --alias:zod=zod@4.6.7 --alias:@techstark/opencv-js=@techstark/opencv-js@4.12.0-release.1 --alias:jpeg-js=jpeg-js@0.4.4 --loader:.html=text --outfile=/tmp/nyc-field-railway.tsx
```

Confirm the bundle is at most 96 KB before uploading. After deployment, check `/health`, `/attendance/` and `/api/msg-attendance?type=music&limit=1`, then connect an MCP client to `/mcp`, list the tools, and call `find_citibike_stations` with `{"limit":1}` and `query_msg_attendance` with `{"type":"nba_basketball","limit":1}`.

### MSG and Target watch

On the private field MCP, agents can call `sync_watch_evidence` to write completed camera sweeps, Target samples, game updates, restaurant wait surveys and acknowledged runner receipt summaries to MongoDB. Call `get_watch_history` with `msg_camera`, `target_camera`, `msg_game`, `msg_restaurant` or `msg_runner`. Use a camera observation’s `photo_sha256` with `get_watch_photo` for its saved JPEG. MSG camera photos have OpenCV annotations. Target camera photos preserve the original. Runner media stays in the phone worker’s private storage.

`get_target_camera_frame` returns an original DOT photo and detections computed from that image. Concurrent agent inspections share the detector queue. The December 5 local collector is `run_field_watch.py`. Supply the Gemini credential through `GEMINI_API_KEY_FILE` and use Python with Pillow to enable Target sidewalk angle matching.

### MSG event and ticket context

Run `node msg-event-context.js` to save the MSG arena and Infosys Theater calendar listings, event and entrance information, venue-reported sale status and ESPN attendance comparisons in MongoDB. The demo uses two earlier St. John’s home games at the same arena. The private interface feed exposes these records in `event_context`. The current box score's attendance stays null until the source reports it.

For events in the retrieved listings, `ticket_checkpoints` stores targets seven days, 24 hours and two hours before the scheduled start. When the collector runs in the first five minutes following a checkpoint it records the venue listing status and retrieval time. Elapsed checkpoints without a sample are marked missed. The demo watch runs through 4:17 p.m. ET on December 5; later checkpoints require a running collector. Remaining seats, resale asking prices and listing counts require an accessible inventory source. An off-sale listing supplies no sales count.

The bounded December 5 collector `node msg-approach-window.js` takes a DOT still each minute for 15 minutes from Seventh Avenue and West 32nd Street. The first invocation fixes the window in MongoDB. Restarts use the original window. Each `approach_window.samples` record includes the slot, retrieval time, availability and, for a saved JPEG, its hash. The hashes can be reopened with the private MCP’s `get_watch_photo`. Capture time is unknown. Runner media has separate receipt timestamps.
