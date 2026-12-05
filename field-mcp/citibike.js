import { createHash } from "node:crypto";
import { z } from "zod";

const FEED_BASE = "https://gbfs.lyft.com/gbfs/2.3/bkn/en/";
const SOURCE = {
  provider: "Citi Bike / Lyft",
  discovery_url: "https://gbfs.citibikenyc.com/gbfs/2.3/gbfs.json",
  station_status_url: FEED_BASE + "station_status.json",
  station_information_url: FEED_BASE + "station_information.json",
};
const VENUE = { latitude: 40.742577731125, longitude: -73.989833775393 };
const STALE_AFTER_MS = 5 * 60_000;
const RETAIN_MS = 30 * 60_000;
const recentObservations = new Map();
let cached;
let inFlight;

function sourceTime(seconds) {
  return typeof seconds === "number" && Number.isFinite(seconds) && seconds > 0
    ? new Date(seconds * 1000).toISOString() : null;
}

async function fetchFeed(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(9000) });
  if (!response.ok) throw new Error("Citi Bike feed returned HTTP " + response.status);
  const feed = await response.json();
  if (!Array.isArray(feed.data?.stations) || !sourceTime(feed.last_updated)) {
    throw new Error("Citi Bike returned an incomplete feed.");
  }
  return feed;
}

async function refresh() {
  const [info, status] = await Promise.all([
    fetchFeed(SOURCE.station_information_url), fetchFeed(SOURCE.station_status_url),
  ]);
  const infos = new Map(info.data.stations.map(station => [station.station_id, station]));
  const rows = new Map();
  for (const availability of status.data.stations) {
    const location = infos.get(availability.station_id);
    if (location && Number.isFinite(location.lat) && Number.isFinite(location.lon)) {
      rows.set(availability.station_id, { location, availability });
    }
  }
  if (!rows.size) throw new Error("No station records could be joined across the Citi Bike feeds.");
  const fetched = Date.now();
  const ttlSeconds = Math.min(info.ttl ?? 0, status.ttl ?? 0, 25);
  cached = {
    expires: fetched + Math.max(0, ttlSeconds) * 1000,
    source: SOURCE, fetched_at: new Date(fetched).toISOString(),
    feed_updated_at: sourceTime(status.last_updated),
    information_updated_at: sourceTime(info.last_updated),
    feed_is_stale: fetched - status.last_updated * 1000 > STALE_AFTER_MS,
    rows,
  };
  return cached;
}

function getFeed() {
  if (cached && Date.now() < cached.expires) return cached;
  inFlight ??= refresh().finally(() => { inFlight = undefined; });
  return inFlight;
}

function distanceMeters(center, location) {
  const rad = Math.PI / 180;
  const dLat = (location.lat - center.latitude) * rad;
  const dLon = (location.lon - center.longitude) * rad;
  const a = Math.sin(dLat / 2) ** 2
    + Math.cos(center.latitude * rad) * Math.cos(location.lat * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.sqrt(Math.min(1, a)));
}

function metadata(feed) {
  const { source, fetched_at, feed_updated_at, information_updated_at, feed_is_stale } = feed;
  return { source, fetched_at, feed_updated_at, information_updated_at, feed_is_stale };
}

function flag(value) {
  return value === 1 || value === true ? true : value === 0 || value === false ? false : null;
}

function count(value) {
  return Number.isSafeInteger(value) && value >= 0 ? value : null;
}

function observe(feed, { location, availability }) {
  const station = {
    station_id: location.station_id, station_name: location.name,
    latitude: location.lat, longitude: location.lon, capacity: count(location.capacity),
    available_bikes: count(availability.num_bikes_available),
    available_ebikes: count(availability.num_ebikes_available),
    available_docks: count(availability.num_docks_available),
    disabled_bikes: count(availability.num_bikes_disabled),
    disabled_docks: count(availability.num_docks_disabled),
    installed: flag(availability.is_installed), renting: flag(availability.is_renting),
    returning: flag(availability.is_returning), reported_at: sourceTime(availability.last_reported),
  };
  station.report_is_stale = !station.reported_at
    || Date.parse(feed.fetched_at) - Date.parse(station.reported_at) > STALE_AFTER_MS;
  const envelope = { ...metadata(feed), station };
  const id = "citibike_" + createHash("sha256").update(JSON.stringify(envelope)).digest("hex");
  station.observation_id = id;
  const now = Date.now();
  if (!recentObservations.has(id)) {
    for (const [oldId, item] of recentObservations) {
      if (item.expires > now && recentObservations.size < 4096) break;
      recentObservations.delete(oldId);
    }
    recentObservations.set(id, { expires: now + RETAIN_MS, envelope });
  }
  return envelope;
}

export function getCitiBikeObservation(id) {
  const item = recentObservations.get(id);
  return item && item.expires > Date.now() ? structuredClone(item.envelope) : null;
}

export async function readCitiBikeStation(stationId) {
  const feed = await getFeed();
  const row = feed.rows.get(stationId);
  if (!row) throw new Error("Station ID was not found in the joined Citi Bike feed.");
  return observe(feed, row);
}

function matches(row, availability) {
  if (availability === "all") return true;
  const status = row.availability;
  if (flag(status.is_installed) !== true) return false;
  return availability === "no_bikes"
    ? flag(status.is_renting) === true && status.num_bikes_available === 0
    : flag(status.is_returning) === true && status.num_docks_available === 0;
}

async function nearby({ center = VENUE, radius_m = 800, limit = 5, availability = "all" }) {
  const feed = await getFeed();
  const withinRadius = [];
  for (const row of feed.rows.values()) {
    if (!matches(row, availability)) continue;
    const distance = distanceMeters(center, row.location);
    if (distance <= radius_m) withinRadius.push({ row, distance });
  }
  withinRadius.sort((a, b) => a.distance - b.distance);
  return {
    ...metadata(feed), center, radius_m, availability, matched_stations: withinRadius.length,
    stations: withinRadius.slice(0, limit).map(({ row, distance }) => ({
      ...observe(feed, row).station, distance_m: Math.round(distance),
    })),
  };
}

function result(callback) {
  return async args => {
    try {
      const data = await callback(args);
      return { content: [{ type: "text", text: JSON.stringify(data) }], structuredContent: data };
    } catch (error) {
      return { isError: true, content: [{ type: "text", text: error.message }] };
    }
  };
}

const annotations = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true };
export function registerCitiBikeTools(server) {
  server.tool({
    name: "find_citibike_stations",
    description: "Find current Citi Bike station inventory within a straight-line radius. Defaults to 19 W 24th St, Manhattan. Counts reflect rides, service, and rebalancing. Inspect disabled bikes/docks and service flags before interpreting empty stations. Available bikes include e-bikes. Results include feed and station timestamps, freshness, and source links.",
    inputSchema: z.object({
      center: z.object({ latitude: z.number().min(-90).max(90), longitude: z.number().min(-180).max(180) }).optional(),
      radius_m: z.number().int().min(1).max(20000).optional(),
      limit: z.number().int().min(1).max(25).optional(),
      availability: z.enum(["all", "no_bikes", "no_docks"]).optional(),
    }), annotations,
  }, result(nearby));
  server.tool({
    name: "get_citibike_station",
    description: "Read the latest published availability for one exact station_id from find_citibike_stations. Returns a source-linked, timestamped observation with an ID that can be saved on an evidence-enabled server.",
    inputSchema: z.object({ station_id: z.string().min(1).max(160) }), annotations,
  }, result(({ station_id }) => readCitiBikeStation(station_id)));
}
