import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { queryAttendance, parseAttendanceParams, AttendanceQueryError } from "./query.js";

const row = (id, date, type, attendance, percentage = null) => ({
  id, date, end_date: date, performance: `${id} St. John's vs. Knicks`,
  performance_type: type, attendance, attendance_pct_of_capacity: percentage,
  source_url: `https://example.com/${id}`, notes: ["Original source note."],
});
const dataset = {
  schema_version: "1.0.0", dataset_id: "test-attendance", data_cutoff: "2026-12-04",
  records: [
    row("b", "2025-02-01", "nba_basketball", 0, 0),
    row("a", "2025-02-01", "college_basketball", 100, 110),
    row("unknown", "2025-02-03", "nba_basketball", null),
    row("concert", "2024-12-31", "music", 100, 100),
  ],
  aggregate_reports: [{
    ...row("run", "2025-01-30", "music", 300, 100),
    end_date: "2025-02-02", show_count: 3,
  }],
  related_game_records: [row("related", "2025-02-01", "college_basketball", 100)],
  review_records: [row("review", "2025-02-01", "music", 500)],
};

const rejectsFilter = (filters, field) => assert.throws(() => queryAttendance(dataset, filters), error => {
  assert.ok(error instanceof AttendanceQueryError);
  assert.equal(error.status, 400);
  assert.equal(error.code, "INVALID_ATTENDANCE_FILTER");
  if (field !== undefined) assert.equal(error.field, field);
  return true;
});

test("defaults query only event records, preserve zero/null, and summarize all matches", () => {
  const result = queryAttendance(dataset, { limit: 1 });
  assert.equal(result.total_count, 4);
  assert.equal(result.matched_count, 4);
  assert.equal(result.returned_count, 1);
  assert.equal(result.next_offset, 1);
  assert.equal(result.records[0].id, "unknown");
  assert.equal(result.records[0].attendance, null);
  assert.deepEqual(result.summary, {
    scope: "all_matched_records", reported_count: 3, missing_attendance_count: 1,
    capacity_percentage_count: 3, missing_capacity_percentage_count: 1,
    date_from: "2024-12-31", date_through: "2025-02-03",
    by_type: { nba_basketball: 2, college_basketball: 1, music: 1 },
  });
  assert.equal(queryAttendance(dataset, { type: "nba_basketball", from: "2025-02-01", to: "2025-02-01" }).records[0].attendance, 0);
});

test("all event types and inclusive date boundaries filter correctly", () => {
  for (const [type, count] of [["nba_basketball", 2], ["college_basketball", 1], ["music", 1]]) {
    assert.equal(queryAttendance(dataset, { type }).matched_count, count);
  }
  const result = queryAttendance(dataset, { from: "2025-02-01", to: "2025-02-01" });
  assert.deepEqual(result.records.map(r => r.id), ["a", "b"]);
  assert.equal(queryAttendance(dataset, { from: "2025-03-01" }).matched_count, 0);
  assert.equal(queryAttendance(dataset, { to: "2024-12-31" }).matched_count, 1);
});

test("reject impossible dates and reversed ranges rather than rolling dates forward", () => {
  for (const from of ["2025-02-29", "2024-02-30", "1900-02-29", "2025-04-31", "2025-13-01", "2025-01-00", "2025-2-01", "0000-01-01", "2025-02-01T00:00:00Z", ""]) {
    rejectsFilter({ from }, "from");
  }
  assert.equal(queryAttendance(dataset, { from: "2000-02-29", to: "2024-02-29" }).matched_count, 0);
  rejectsFilter({ from: "2025-02-03", to: "2025-02-01" }, "to");
});

test("reject malformed enums, unknown fields, pagination and search values", () => {
  for (const filters of [
    { type: "NBA" }, { type: ["music"] }, { view: "all" }, { sort: "attendance_asc" },
    { unexpected: "ignored?" }, { limit: 0 }, { limit: 201 }, { limit: 1.5 },
    { limit: "10" }, { offset: -1 }, { offset: NaN }, { offset: Infinity },
    { offset: Number.MAX_SAFE_INTEGER + 1 }, { q: null }, { q: "x".repeat(201) },
  ]) rejectsFilter(filters);
  rejectsFilter(null);
  rejectsFilter([]);
});

test("strict URL parsing converts documented numeric params and rejects duplicate/unknown params", () => {
  const filters = parseAttendanceParams(new URLSearchParams("type=music&limit=2&offset=3&from=2025-01-01&q=show"));
  assert.equal(filters.limit, 2);
  assert.equal(filters.offset, 3);
  assert.equal(filters.type, "music");
  assert.equal(filters.to, null);
  for (const query of ["type=music&type=all", "page=2", "limit=2e1", "offset=1.0", "offset=-1", "limit=", "limit=01", "from="]) {
    assert.throws(() => parseAttendanceParams(new URLSearchParams(query)), AttendanceQueryError);
  }
});

test("search is case, punctuation and accent insensitive and matches all terms", () => {
  assert.equal(queryAttendance(dataset, { q: "ST JOHN’S" }).matched_count, 4);
  assert.equal(queryAttendance(dataset, { q: "knicks john" }).matched_count, 4);
  assert.equal(queryAttendance(dataset, { q: "unknown johns" }).matched_count, 0);
  assert.equal(queryAttendance(dataset, { q: "  concert  " }).records[0].id, "concert");
  const accented = { ...dataset, records: [{ ...dataset.records[0], performance: "Beyoncé" }] };
  assert.equal(queryAttendance(accented, { q: "beyonce" }).matched_count, 1);
});

test("sorts are stable with deterministic IDs, and missing numbers sort after real zero", () => {
  assert.deepEqual(queryAttendance(dataset, { sort: "date_asc" }).records.map(r => r.id), ["concert", "a", "b", "unknown"]);
  assert.deepEqual(queryAttendance(dataset, { sort: "date_desc" }).records.map(r => r.id), ["unknown", "a", "b", "concert"]);
  assert.deepEqual(queryAttendance(dataset, { sort: "attendance_desc" }).records.map(r => r.id), ["a", "concert", "b", "unknown"]);
  const percentages = queryAttendance(dataset, { sort: "capacity_desc" });
  assert.deepEqual(percentages.records.map(r => r.id), ["a", "concert", "b", "unknown"]);
  assert.equal(percentages.records[0].attendance_pct_of_capacity, 110);
  const reversed = { ...dataset, records: [...dataset.records].reverse() };
  assert.deepEqual(queryAttendance(reversed).records, queryAttendance(dataset).records);
});

test("pagination has no duplicates, summary remains allmatched, and offset beyond end is empty", () => {
  const first = queryAttendance(dataset, { limit: 2 });
  const second = queryAttendance(dataset, { limit: 2, offset: first.next_offset });
  assert.equal(second.next_offset, null);
  assert.equal(new Set([...first.records, ...second.records].map(r => r.id)).size, 4);
  assert.deepEqual(first.summary, second.summary);
  const empty = queryAttendance(dataset, { offset: 999 });
  assert.equal(empty.returned_count, 0);
  assert.equal(empty.matched_count, 4);
  assert.equal(empty.next_offset, null);
});

test("multi-show reports match overlapping date ranges and never mix with individual events", () => {
  assert.equal(queryAttendance(dataset, { view: "events", type: "music" }).records[0].id, "concert");
  const result = queryAttendance(dataset, { view: "concert_aggregates", from: "2025-02-01", to: "2025-02-01" });
  assert.equal(result.records[0].id, "run");
  assert.equal(result.total_count, 1);
  assert.equal(result.records[0].attendance, 300);
  assert.equal(result.records[0].show_count, 3);
  assert.equal(queryAttendance(dataset, { view: "concert_aggregates", from: "2025-02-03" }).matched_count, 0);
  assert.equal(queryAttendance(dataset, { view: "concert_aggregates", type: "nba_basketball" }).matched_count, 0);
});

test("empty result summary has no fabricated date or missing-count values", () => {
  const result = queryAttendance(dataset, { q: "not present" });
  assert.equal(result.summary.date_from, null);
  assert.equal(result.summary.date_through, null);
  assert.equal(result.summary.reported_count, 0);
  assert.equal(result.summary.missing_attendance_count, 0);
  assert.equal(result.next_offset, null);
});

test("query does not mutate rows, notes, input array or caller filters", () => {
  const before = JSON.stringify(dataset);
  const filters = Object.freeze({ q: "  Knicks ", sort: "attendance_desc" });
  const result = queryAttendance(dataset, filters);
  assert.equal(JSON.stringify(dataset), before);
  assert.equal(filters.q, "  Knicks ");
  assert.equal(result.records[0], dataset.records[1]);
  assert.equal(result.records[0].source_url, "https://example.com/a");
  assert.equal(result.records[0].notes[0], "Original source note.");
});

test("real dataset scope and coverage agree with the published manifest", async () => {
  const real = JSON.parse(await readFile(new URL("./msg_attendance.json", import.meta.url), "utf8"));
  const result = queryAttendance(real);
  assert.equal(result.total_count, 3156);
  assert.equal(result.summary.reported_count, 2646);
  assert.equal(result.summary.missing_attendance_count, 510);
  assert.equal(queryAttendance(real, { type: "nba_basketball" }).matched_count, 2543);
  assert.equal(queryAttendance(real, { type: "college_basketball" }).matched_count, 484);
  assert.equal(queryAttendance(real, { type: "music" }).matched_count, 129);
  const runs = queryAttendance(real, { view: "concert_aggregates", limit: 200 });
  assert.equal(runs.total_count, 148);
  assert.ok(runs.records.every(r => r.record_scope === "multi_show_aggregate"));
  assert.ok(result.records.every(r => r.record_scope !== "multi_show_aggregate"));
});
