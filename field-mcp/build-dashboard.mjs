// Builds dashboard.html, a self-contained page of the December 5 MSG evidence.
// Run from field-mcp: node build-dashboard.mjs
import { readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { resolve } from "node:path";

const here = import.meta.dirname;
const demo = (name) => resolve(here, "../demo", name);
const bytes = await readFile(demo("msg.json"));
const msg = JSON.parse(bytes);
const market = JSON.parse(await readFile(demo("msg-ticket-market.json"), "utf8"));
const receipt = JSON.parse(await readFile(demo("keg-wait-receipt.json"), "utf8"));
const photo = await readFile(demo("msg-seventh-and-32nd.jpg"));

function waitRange(r) {
  if (r.staff_estimate_minutes != null) return [r.staff_estimate_minutes, r.staff_estimate_minutes];
  if (r.staff_estimate_range_minutes) return r.staff_estimate_range_minutes;
  if (r.wait_minutes != null) return [r.wait_minutes, r.wait_minutes];
  if (r.wait_upper_bound_exclusive_minutes != null) return [0, r.wait_upper_bound_exclusive_minutes];
  return null;
}
function waitLabel(range) {
  if (!range) return "";
  const [lo, hi] = range;
  if (hi === 0) return "0 min";
  if (lo === 0) return `under ${hi} min`;
  return lo === hi ? `${hi} min` : `${lo}–${hi} min`;
}

const calls = [["restaurant", msg.restaurants], ["venue_desk", msg.venue_desks]]
  .flatMap(([kind, rows]) => rows.map((r) => {
    const range = waitRange(r);
    return {
      observed_at: r.observed_at, venue: r.venue, kind, phase: r.phase,
      outcome: !range ? "no estimate" : range[1] === 0 ? "no wait" : "numeric wait",
      wait_label: waitLabel(range), note: r.note || r.response || "", call_id: r.call_id,
    };
  }))
  .sort((a, b) => a.observed_at.localeCompare(b.observed_at));

const sweeps = new Map();
for (const c of msg.camera_samples) {
  const s = sweeps.get(c.sweep) ?? { observed_at: c.observed_at, cameras: 0, people: 0, vehicles: 0 };
  const counts = c.full_frame_counts || {};
  s.cameras += 1;
  s.people += counts.person || 0;
  s.vehicles += ["car", "truck", "bus", "motorcycle"].reduce((n, k) => n + (counts[k] || 0), 0);
  if (c.observed_at < s.observed_at) s.observed_at = c.observed_at;
  sweeps.set(c.sweep, s);
}

const daily = market.daily_lowest_ask;
const outliers = new Set(daily.outliers.map((o) => o.date + "|" + o.marketplace));
const snapshot = market.listing_snapshot;
const box = msg.event_context;

const data = {
  snapshot_sha256: createHash("sha256").update(bytes).digest("hex"),
  ticket_retrieved_at: market.retrieved_at,
  calls,
  game: msg.game.map((g) => ({ observed_at: g.observed_at, final: g.phase === "STATUS_FINAL", sju: +g.scores.SJU, ariz: +g.scores.ARIZ })),
  cameras: [...sweeps.values()].sort((a, b) => a.observed_at.localeCompare(b.observed_at)),
  bikes: msg.bike_stations.map((b) => ({ fetched_at: b.fetched_at, station: b.station_name, bikes: b.available_bikes })),
  receipts: msg.runner_receipts.map((r) => ({ observed_at: r.observed_at, media_kind: r.media_kind })),
  tickets: Object.entries(daily.series).flatMap(([m, rows]) => rows.map(([date, usd]) => ({
    date, marketplace: m, usd, outlier: outliers.has(date + "|" + m) }))),
  markets: snapshot.marketplaces.filter((m) => m.tickets),
  attendance: {
    capacity: snapshot.venue_capacity, primary_available: snapshot.primary_seats_available, as_of: snapshot.as_of_date,
    espn: box.current_box_score.reported_attendance, prior: box.historical_box_scores[0].reported_attendance,
  },
  payments: [
    { flow: "Buyer purchase · two Keg Room wait observations", party: "Gemini Hydrogen buyer agent",
      usd: receipt.purchase.amount_cents / 100, mode: "Stripe test mode", evidence: "demo/keg-wait-receipt.json" },
    // The runner credits are described in the README; the private phone worker holds their receipts.
    { flow: "Runner field-session credit", party: "MSG runner 1", usd: 5, mode: "Stripe sandbox balance credit", evidence: "README" },
    { flow: "Runner field-session credit", party: "MSG runner 2", usd: 5, mode: "Stripe sandbox balance credit", evidence: "README" },
  ],
  photo: "data:image/jpeg;base64," + photo.toString("base64"),
};

const template = await readFile(resolve(here, "dashboard.template.html"), "utf8");
const json = JSON.stringify(data).replace(/</g, "\\u003c");
const marker = "/*KENNY_DATA*/null";
if (!template.includes(marker)) throw Error("Template is missing the data marker");
await writeFile(resolve(here, "dashboard.html"), template.replace(marker, () => json));
console.log("Wrote dashboard.html from snapshot", data.snapshot_sha256.slice(0, 12));
