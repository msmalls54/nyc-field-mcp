import { z } from "zod";
import { queryAttendance, parseAttendanceParams, AttendanceQueryError } from "../demo/msg-attendance/query.js";

// Pin both bytes and version. Updating the dataset requires an explicit source revision.
export const ATTENDANCE_SOURCE = "https://raw.githubusercontent.com/msmalls54/nyc-field-mcp/8fe95dc0ea32e8ec3ddbd382ac75c77a0aef92d3/demo/msg-attendance/msg_attendance.json";
export const ATTENDANCE_SHA256 = "af815afb1d93680d8385f5797567ba0a5165d7076b2aa58d70481fcfca9c8fdb";

export function createAttendanceLoader({ source = ATTENDANCE_SOURCE, sha256 = ATTENDANCE_SHA256, fetcher = fetch } = {}) {
  let pending;
  return function load() {
    if (!pending) {
      pending = (async () => {
        const response = await fetcher(source, { signal: AbortSignal.timeout(15000), headers: { Accept: "application/json" } });
        if (!response.ok) throw new Error("Attendance snapshot returned HTTP " + response.status);
        const text = await response.text();
        if (text.length > 8000000) throw new Error("Attendance snapshot exceeds its size limit.");
        const bytes = new TextEncoder().encode(text);
        const digest = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)), n => n.toString(16).padStart(2, "0")).join("");
        if (digest !== sha256) throw new Error("Attendance snapshot checksum mismatch.");
        const data = JSON.parse(text);
        if (data.schema_version !== "1.0.0" || data.dataset_id !== "madison-square-garden-attendance"
          || !Array.isArray(data.records) || !Array.isArray(data.aggregate_reports)) {
          throw new Error("Unsupported attendance snapshot.");
        }
        return { data, text };
      })().catch(error => { pending = undefined; throw error; });
    }
    return pending;
  };
}

export const getAttendanceSnapshot = createAttendanceLoader();

const semantics = {
  coverage: "partial_public_records",
  timezone: "America/New_York",
  percentage_scale: "0–100; 100 means 100%",
  nulls: "Unknown, not zero. Reported zeros remain numeric zero.",
  capacity: "Historical basketball capacity is a nominal benchmark. Concert capacity is reported configured ticket inventory. Check each capacity_basis.",
  grain: "Games, concerts and admission sessions are distinct. Multi-show totals are separate and must not be allocated across nights or added to overlapping individual events.",
  attendance: "Basketball is reported attendance; music usually means tickets sold. Neither is an independently measured turnstile count.",
};

export function attendanceResult(dataset, filters, origin = "") {
  const result = queryAttendance(dataset, filters);
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(result.filters)) if (value !== null) params.set(key, String(value));
  const self = origin + "/api/msg-attendance?" + params;
  if (result.next_offset !== null) params.set("offset", String(result.next_offset));
  return {
    ...result, semantics, source_snapshot: { url: ATTENDANCE_SOURCE, sha256: ATTENDANCE_SHA256 },
    links: {
      self, next: result.next_offset === null ? null : origin + "/api/msg-attendance?" + params,
      schema: origin + "/attendance/msg_attendance.schema.json",
      dataset: origin + "/attendance/msg_attendance.json",
      explorer: origin + "/attendance/",
    },
  };
}

/** Explicit allowlist supplied by the entry point; no user-controlled filesystem paths. */
export function createAttendanceHandler({ assets = {}, loadSnapshot = getAttendanceSnapshot } = {}) {
  return async function handle(request) {
    const url = new URL(request.url);
    const path = url.pathname;
    if (path !== "/api/msg-attendance" && path !== "/attendance" && !path.startsWith("/attendance/")) return null;
    const headers = { "X-Content-Type-Options": "nosniff", "Access-Control-Allow-Origin": "*" };
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: { ...headers, "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS" } });
    if (!["GET", "HEAD"].includes(request.method)) return new Response("Method not allowed", { status: 405, headers: { ...headers, Allow: "GET, HEAD, OPTIONS" } });
    if (path === "/attendance") return new Response(null, { status: 308, headers: { ...headers, Location: "/attendance/" + url.search } });
    const respond = (body, contentType, status = 200, extra = {}) => new Response(request.method === "HEAD" ? null : body, {
      status, headers: { ...headers, "Content-Type": contentType, "Cache-Control": status === 200 ? "public, max-age=300" : "no-store", ...extra },
    });
    try {
      if (path === "/api/msg-attendance") {
        const filters = parseAttendanceParams(url.searchParams);
        const { data } = await loadSnapshot();
        return respond(JSON.stringify(attendanceResult(data, filters, url.origin)), "application/json; charset=utf-8");
      }
      if (path === "/attendance/msg_attendance.json") {
        const { text } = await loadSnapshot();
        return respond(text, "application/json; charset=utf-8", 200, { ETag: '"' + ATTENDANCE_SHA256 + '"' });
      }
      const name = path.slice("/attendance/".length) || "index.html";
      if (["msg_events.csv", "msg_concert_aggregates.csv", "msg_related_college_games.csv"].includes(name)) {
        return new Response(null, { status: 302, headers: { ...headers, Location: ATTENDANCE_SOURCE.replace(/msg_attendance\.json$/, name) } });
      }
      if (Object.hasOwn(assets, name)) {
        return respond(assets[name].body, assets[name].contentType);
      }
      return respond("Not found", "text/plain; charset=utf-8", 404);
    } catch (error) {
      const invalid = error instanceof AttendanceQueryError;
      return respond(JSON.stringify({ error: {
        code: invalid ? error.code : "ATTENDANCE_UNAVAILABLE",
        message: invalid ? error.message : "The verified attendance snapshot is temporarily unavailable. Please retry.",
        ...(invalid ? { field: error.field } : {}),
      } }), "application/json; charset=utf-8", invalid ? 400 : 503, invalid ? {} : { "Retry-After": "30" });
    }
  };
}

export function registerAttendanceTool(server, loadSnapshot = getAttendanceSnapshot) {
  server.tool({
    name: "query_msg_attendance",
    description: "Filter historical Madison Square Garden attendance by date, NBA/college basketball/music, and performance text. Returns reported values, nulls, nominal/event capacity percentages, sources and deterministic pagination. Concert multi-show totals use a separate view and are never combined with games or single concerts. Public-history coverage is incomplete.",
    inputSchema: z.object({
      type: z.enum(["all", "nba_basketball", "college_basketball", "music"]).optional(),
      from: z.string().optional(), to: z.string().optional(), q: z.string().max(200).optional(),
      view: z.enum(["events", "concert_aggregates"]).optional(),
      sort: z.enum(["date_desc", "date_asc", "attendance_desc", "capacity_desc"]).optional(),
      limit: z.number().int().min(1).max(100).optional(), offset: z.number().int().nonnegative().optional(),
    }).strict(),
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
  }, async args => {
    try {
      // Validate filters even when the remote snapshot is unavailable.
      queryAttendance({ records: [], aggregate_reports: [] }, args);
      const { data } = await loadSnapshot();
      const result = attendanceResult(data, { limit: 25, ...args });
      return { structuredContent: result, content: [{ type: "text", text: JSON.stringify(result) }] };
    } catch (error) {
      return { isError: true, content: [{ type: "text", text: error instanceof AttendanceQueryError ? error.message : "Attendance snapshot unavailable. Please retry." }] };
    }
  });
}
