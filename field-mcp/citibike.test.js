import assert from "node:assert/strict";
import { test } from "node:test";
import { getCitiBikeObservation, readCitiBikeStation } from "./citibike.js";

test("published disabled inventory survives an exact read and evidence lookup", async t => {
  const now = Math.floor(Date.now() / 1000);
  const info = {
    station_id: "test", name: "Test station", lat: 40.74, lon: -73.99, capacity: 71,
  };
  const status = {
    station_id: "test", last_reported: now - 10, is_installed: 1, is_renting: 1,
    is_returning: 1, num_bikes_available: 0, num_docks_available: 0,
    num_bikes_disabled: 71, num_docks_disabled: 0,
  };
  t.mock.method(globalThis, "fetch", async url => Response.json({
    last_updated: now, ttl: 0,
    data: { stations: [url.includes("station_status") ? status : info] },
  }));
  const observation = await readCitiBikeStation("test");
  const { station } = observation;
  assert.equal(station.available_bikes, 0);
  assert.equal(station.available_docks, 0);
  assert.equal(station.disabled_bikes, 71);
  assert.equal(station.disabled_docks, 0);
  assert.equal(station.available_ebikes, null);
  assert.equal(station.reported_at, new Date((now - 10) * 1000).toISOString());
  assert.deepEqual(getCitiBikeObservation(station.observation_id), observation);
  status.num_bikes_disabled = undefined;
  status.last_reported = now - 1000;
  const next = await readCitiBikeStation("test");
  assert.equal(next.station.disabled_bikes, null);
  assert.equal(next.station.report_is_stale, true);
  assert.notEqual(next.station.observation_id, station.observation_id);
  assert.deepEqual(getCitiBikeObservation(station.observation_id), observation);
});
