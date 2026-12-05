import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import {
  ATTENDANCE_SOURCE, ATTENDANCE_SHA256, createAttendanceLoader,
  attendanceResult, createAttendanceHandler, registerAttendanceTool,
} from "./attendance.js";

const makeRecord = (id, date, type, attendance, percentage) => ({
  id, date, end_date: date, performance: `${id} performance`, performance_type: type,
  attendance, attendance_pct_of_capacity: percentage,
  total_capacity: 100, source_url: `https://example.com/${id}`,
  capacity_basis: "historical_basketball_benchmark", notes: ["Source context."],
});
const data = {
  schema_version: "1.0.0", dataset_id: "madison-square-garden-attendance", data_cutoff: "2026-12-04",
  records: [
    makeRecord("zero", "2025-01-01", "nba_basketball", 0, 0),
    makeRecord("unknown", "2025-01-02", "nba_basketball", null, null),
    makeRecord("college", "2025-01-03", "college_basketball", 100, 100),
    makeRecord("concert", "2025-01-04", "music", 110, 110),
  ],
  aggregate_reports: [{
    ...makeRecord("run", "2025-01-01", "music", 300, 100),
    end_date: "2025-01-05", show_count: 3, record_scope: "multi_show_aggregate",
  }],
};
const snapshot = { data, text: JSON.stringify(data) };
const digest = text => createHash("sha256").update(text).digest("hex");
const request = (path, method = "GET") => new Request(`https://kenny.test${path}`, { method });
const makeHandler = options => createAttendanceHandler({ loadSnapshot: async () => snapshot, ...options });

test("HTTP filters and pagination return matching rows with navigable same-filter links", async () => {
  const handle = makeHandler();
  const response = await handle(request("/api/msg-attendance?type=nba_basketball&limit=1&sort=date_asc"));
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("access-control-allow-origin"), "*");
  assert.equal(response.headers.get("x-content-type-options"), "nosniff");
  assert.match(response.headers.get("content-type"), /^application\/json/);
  const first = await response.json();
  assert.equal(first.matched_count, 2);
  assert.equal(first.returned_count, 1);
  assert.equal(first.records[0].attendance, 0);
  assert.equal(first.records[0].attendance_pct_of_capacity, 0);
  assert.equal(first.summary.missing_attendance_count, 1);
  assert.equal(first.semantics.coverage, "partial_public_records");
  assert.equal(first.source_snapshot.sha256, ATTENDANCE_SHA256);
  assert.match(first.links.schema, /^https:\/\/kenny.test\/attendance\//);
  const nextUrl = new URL(first.links.next);
  assert.equal(nextUrl.searchParams.get("type"), "nba_basketball");
  assert.equal(nextUrl.searchParams.get("sort"), "date_asc");
  assert.equal(nextUrl.searchParams.get("offset"), "1");
  const second = await (await handle(new Request(first.links.next))).json();
  assert.equal(second.records[0].id, "unknown");
  assert.equal(second.records[0].attendance, null);
  assert.equal(second.records[0].attendance_pct_of_capacity, null);
  assert.equal(second.links.next, null);
  assert.equal(second.next_offset, null);
});

test("invalid HTTP filters fail before loading a snapshot, with structured 400 errors", async () => {
  let loads = 0;
  const handle = makeHandler({ loadSnapshot: async () => { loads++; throw Error("should not load"); } });
  for (const query of ["from=2025-02-30", "from=2025-02-02&to=2025-01-01", "type=NBA", "limit=201", "offset=-1", "type=music&type=all", "unknown=value"]) {
    const response = await handle(request("/api/msg-attendance?" + query));
    assert.equal(response.status, 400, query);
    assert.equal(response.headers.get("cache-control"), "no-store");
    const body = await response.json();
    assert.equal(body.error.code, "INVALID_ATTENDANCE_FILTER");
    assert.equal(typeof body.error.field, "string");
  }
  assert.equal(loads, 0);
});

test("GET and HEAD use the same routes/status while HEAD has no body", async () => {
  const handle = makeHandler({ assets: { "index.html": { body: "<h1>Attendance</h1>", contentType: "text/html; charset=utf-8" } } });
  for (const path of ["/api/msg-attendance?limit=1", "/attendance/", "/attendance/msg_attendance.json"]) {
    const get = await handle(request(path));
    const head = await handle(request(path, "HEAD"));
    assert.equal(head.status, get.status);
    assert.equal(head.headers.get("content-type"), get.headers.get("content-type"));
    assert.equal(await head.text(), "");
    assert.notEqual(await get.text(), "");
  }
  const invalidHead = await handle(request("/api/msg-attendance?limit=0", "HEAD"));
  assert.equal(invalidHead.status, 400);
  assert.equal(await invalidHead.text(), "");
});

test("OPTIONS advertises safe methods, writes return 405, unrelated routes remain unhandled", async () => {
  let loads = 0;
  const handle = makeHandler({ loadSnapshot: async () => { loads++; return snapshot; } });
  const options = await handle(request("/api/msg-attendance", "OPTIONS"));
  assert.equal(options.status, 204);
  assert.equal(options.headers.get("access-control-allow-methods"), "GET, HEAD, OPTIONS");
  assert.equal(await options.text(), "");
  for (const method of ["POST", "PUT", "PATCH", "DELETE"]) {
    const response = await handle(request("/api/msg-attendance", method));
    assert.equal(response.status, 405);
    assert.equal(response.headers.get("allow"), "GET, HEAD, OPTIONS");
  }
  assert.equal(await handle(request("/mcp")), null);
  assert.equal(await handle(request("/other")), null);
  assert.equal(loads, 0);
});

test("attendance redirect preserves filters and asset allowlist exposes only declared files", async () => {
  let loads = 0;
  const handle = makeHandler({
    assets: {
      "index.html": { body: "<h1>Explorer</h1>", contentType: "text/html" },
      "app.js": { body: "export const loaded=true;", contentType: "text/javascript" },
    },
    loadSnapshot: async () => { loads++; return snapshot; },
  });
  const redirect = await handle(request("/attendance?type=music"));
  assert.equal(redirect.status, 308);
  assert.equal(redirect.headers.get("location"), "/attendance/?type=music");
  const page = await handle(request("/attendance/"));
  assert.equal(await page.text(), "<h1>Explorer</h1>");
  const script = await handle(request("/attendance/app.js"));
  assert.equal(script.headers.get("content-type"), "text/javascript");
  for (const name of ["private.env", "__proto__", "constructor", "nested/app.js", "%2e%2e%2fsecret"]) {
    const response = await handle(request("/attendance/" + name));
    assert.equal(response.status, 404, name);
    assert.equal(response.headers.get("cache-control"), "no-store");
  }
  assert.equal(loads, 0);
});

test("upstream failure yields retryable generic 503 without leaking errors", async () => {
  const handle = makeHandler({ loadSnapshot: async () => { throw Error("private-host/password=secret"); } });
  for (const path of ["/api/msg-attendance", "/attendance/msg_attendance.json"]) {
    const response = await handle(request(path));
    assert.equal(response.status, 503);
    assert.equal(response.headers.get("retry-after"), "30");
    const body = await response.json();
    assert.equal(body.error.code, "ATTENDANCE_UNAVAILABLE");
    assert.doesNotMatch(JSON.stringify(body), /password|private-host/);
  }
});

test("raw snapshot response preserves UTF-8 bytes, whitespace, nulls and original zeros", async () => {
  const text = '{\r\n  "title": "Beyoncé — MSG", "attendance": null, "zero": 0\r\n}\n';
  const handle = makeHandler({ loadSnapshot: async () => ({ data, text }) });
  const response = await handle(request("/attendance/msg_attendance.json"));
  assert.deepEqual(new Uint8Array(await response.arrayBuffer()), new TextEncoder().encode(text));
  assert.equal(response.headers.get("etag"), `"${ATTENDANCE_SHA256}"`);
});

test("API keeps concert aggregates separate and reports full overlapping run without prorating", async () => {
  const result = attendanceResult(data, { view: "concert_aggregates", from: "2025-01-03", to: "2025-01-03" });
  assert.equal(result.returned_count, 1);
  assert.equal(result.records[0].attendance, 300);
  assert.equal(result.records[0].show_count, 3);
  assert.equal(result.records[0].end_date, "2025-01-05");
  assert.match(result.semantics.grain, /must not be allocated across nights/);
});

test("loader verifies a snapshot once and shares its in-flight/cached result", async () => {
  const text = JSON.stringify(data);
  let calls = 0;
  let resolveFetch;
  const gate = new Promise(resolve => { resolveFetch = resolve; });
  const load = createAttendanceLoader({ source: "https://example.com/pinned.json", sha256: digest(text), fetcher: async (url, options) => {
    calls++;
    assert.equal(url, "https://example.com/pinned.json");
    assert.equal(options.headers.Accept, "application/json");
    assert.ok(options.signal instanceof AbortSignal);
    await gate;
    return new Response(text);
  } });
  const first = load();
  const second = load();
  assert.equal(first, second);
  assert.equal(calls, 1);
  resolveFetch();
  const result = await first;
  assert.deepEqual(result.data, data);
  assert.equal(result.text, text);
  assert.equal(await load(), result);
  assert.equal(calls, 1);
});

test("failed checksum clears loader cache and allows a later verified retry", async () => {
  const text = JSON.stringify(data);
  let calls = 0;
  const load = createAttendanceLoader({ sha256: digest(text), fetcher: async () => new Response(++calls === 1 ? text + " " : text) });
  await assert.rejects(load(), /checksum mismatch/);
  assert.deepEqual((await load()).data, data);
  await load();
  assert.equal(calls, 2);
});

test("loader rejects upstream errors, malformed content, incompatible versions and oversized snapshots", async () => {
  const incompatible = JSON.stringify({ ...data, schema_version: "2.0.0" });
  const malformed = "not JSON";
  const cases = [
    { text: "", response: () => new Response("unavailable", { status: 503 }), error: /HTTP 503/ },
    { text: malformed, error: /Unexpected token/ },
    { text: incompatible, error: /Unsupported attendance snapshot/ },
    { text: JSON.stringify({ ...data, dataset_id: "different-dataset" }), error: /Unsupported attendance snapshot/ },
    { text: " ".repeat(8000001), error: /size limit/ },
  ];
  for (const value of cases) {
    const load = createAttendanceLoader({ sha256: digest(value.text), fetcher: async () => value.response ? value.response() : new Response(value.text) });
    await assert.rejects(load(), value.error);
  }
});

test("pinned loader checksum agrees with the committed public snapshot bytes", async () => {
  const bytes = await readFile(new URL("../demo/msg-attendance/msg_attendance.json", import.meta.url));
  assert.equal(createHash("sha256").update(bytes).digest("hex"), ATTENDANCE_SHA256);
  assert.match(ATTENDANCE_SOURCE, /\/8fe95dc0ea32e8ec3ddbd382ac75c77a0aef92d3\//);
});

function captureTool(loader) {
  let tool;
  registerAttendanceTool({ tool: (definition, handler) => { tool = { definition, handler }; } }, loader);
  return tool;
}

test("MCP tool advertises a read-only strict filter schema and defaults to a bounded page of 25", async () => {
  const { definition, handler } = captureTool(async () => snapshot);
  assert.equal(definition.name, "query_msg_attendance");
  assert.equal(definition.annotations.readOnlyHint, true);
  assert.equal(definition.annotations.destructiveHint, false);
  assert.equal(definition.inputSchema.safeParse({ limit: 100 }).success, true);
  assert.equal(definition.inputSchema.safeParse({ limit: 101 }).success, false);
  assert.equal(definition.inputSchema.safeParse({ type: "NBA" }).success, false);
  const result = await handler({});
  assert.equal(result.isError, undefined);
  assert.equal(result.structuredContent.limit, 25);
  assert.equal(result.structuredContent.matched_count, 4);
  assert.deepEqual(JSON.parse(result.content[0].text), result.structuredContent);
});

test("MCP tool returns filtered provenance and rejects invalid filters before fetching", async () => {
  let loads = 0;
  const { handler } = captureTool(async () => { loads++; return snapshot; });
  const result = await handler({ type: "nba_basketball", from: "2025-01-01", to: "2025-01-01" });
  assert.equal(result.structuredContent.records[0].attendance, 0);
  assert.deepEqual(result.structuredContent.records[0].notes, ["Source context."]);
  assert.equal(loads, 1);
  const invalid = await handler({ from: "2025-02-30" });
  assert.equal(invalid.isError, true);
  assert.match(invalid.content[0].text, /actual calendar date/);
  assert.equal(loads, 1);
  const unknown = await handler({ unexpected: true });
  assert.equal(unknown.isError, true);
  assert.match(unknown.content[0].text, /Unknown attendance filter/);
  assert.equal(loads, 1);
});

test("MCP failures produce a generic retry message instead of exposing internal details", async () => {
  const { handler } = captureTool(async () => { throw Error("password=private"); });
  const result = await handler({});
  assert.equal(result.isError, true);
  assert.equal(result.structuredContent, undefined);
  assert.match(result.content[0].text, /unavailable/);
  assert.doesNotMatch(result.content[0].text, /password|private/);
});
