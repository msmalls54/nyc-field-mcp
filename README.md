# NYC Field MCP

The hackathon demo follows Madison Square Garden through a game and its aftermath. The field desk collects NYC DOT camera observations, local business wait estimates, Citi Bike inventory and optional runner observations. The member-facing interface can be built entirely from the JSON feed.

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
