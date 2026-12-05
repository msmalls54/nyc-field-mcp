/**
 * Shared browser/server attendance query. Numbers and source records are returned
 * unchanged. An admission session and a multi-show report are different grains.
 */
const TYPES = new Set(["all", "nba_basketball", "college_basketball", "music"]);
const VIEWS = new Set(["events", "concert_aggregates"]);
const SORTS = new Set(["date_desc", "date_asc", "attendance_desc", "capacity_desc"]);
const FIELDS = new Set(["type", "from", "to", "q", "view", "sort", "limit", "offset"]);
const DEFAULTS = Object.freeze({
  type: "all", from: null, to: null, q: "", view: "events",
  sort: "date_desc", limit: 50, offset: 0,
});

export class AttendanceQueryError extends Error {
  constructor(message, field = null) {
    super(message);
    this.name = "AttendanceQueryError";
    this.code = "INVALID_ATTENDANCE_FILTER";
    this.status = 400;
    this.field = field;
  }
}

function invalid(field, message) {
  throw new AttendanceQueryError(message, field);
}

function validDate(value, field) {
  if (value === null || value === undefined) return null;
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith("0000-")) {
    invalid(field, `${field} must be an actual calendar date in YYYY-MM-DD format.`);
  }
  const parsed = new Date(`${value}T00:00:00.000Z`);
  if (!Number.isFinite(parsed.valueOf()) || parsed.toISOString().slice(0, 10) !== value) {
    invalid(field, `${field} must be an actual calendar date in YYYY-MM-DD format.`);
  }
  return value;
}

function normalizeFilters(filters) {
  if (!filters || typeof filters !== "object" || Array.isArray(filters)) {
    invalid(null, "Filters must be an object.");
  }
  for (const field of Object.keys(filters)) {
    if (!FIELDS.has(field)) invalid(field, `Unknown attendance filter: ${field}.`);
  }
  const result = { ...DEFAULTS };
  for (const field of FIELDS) {
    if (filters[field] !== undefined) result[field] = filters[field];
  }
  if (!TYPES.has(result.type)) invalid("type", "type must be all, nba_basketball, college_basketball, or music.");
  if (!VIEWS.has(result.view)) invalid("view", "view must be events or concert_aggregates.");
  if (!SORTS.has(result.sort)) invalid("sort", "sort must be date_desc, date_asc, attendance_desc, or capacity_desc.");
  result.from = validDate(result.from, "from");
  result.to = validDate(result.to, "to");
  if (result.from && result.to && result.from > result.to) invalid("to", "to must be on or after from.");
  if (typeof result.q !== "string" || result.q.length > 200) invalid("q", "q must be a string of at most 200 characters.");
  result.q = result.q.trim();
  if (!Number.isSafeInteger(result.limit) || result.limit < 1 || result.limit > 200) {
    invalid("limit", "limit must be an integer from 1 to 200.");
  }
  if (!Number.isSafeInteger(result.offset) || result.offset < 0) {
    invalid("offset", "offset must be a nonnegative safe integer.");
  }
  return result;
}

/** Parse only documented URL parameters; unknown/repeated parameters fail loudly. */
export function parseAttendanceParams(params) {
  if (!params || typeof params.entries !== "function") {
    invalid(null, "Expected URLSearchParams.");
  }
  const filters = {};
  const seen = new Set();
  for (const [key, value] of params.entries()) {
    if (!FIELDS.has(key)) invalid(key, `Unknown attendance filter: ${key}.`);
    if (seen.has(key)) invalid(key, `Repeated attendance filter: ${key}.`);
    seen.add(key);
    if (key === "limit" || key === "offset") {
      if (!/^(0|[1-9]\d*)$/.test(value)) invalid(key, `${key} must be a whole decimal integer.`);
      filters[key] = Number(value);
    } else {
      filters[key] = value;
    }
  }
  return normalizeFilters(filters);
}

function searchText(value) {
  return value.normalize("NFKD").replace(/\p{M}/gu, "").toLocaleLowerCase("en-US")
    .replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

function compareText(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

function compareRows(sort) {
  return (a, b) => {
    let comparison;
    if (sort === "date_asc" || sort === "date_desc") {
      comparison = compareText(a.date, b.date) * (sort === "date_asc" ? 1 : -1);
    } else {
      const field = sort === "attendance_desc" ? "attendance" : "attendance_pct_of_capacity";
      const aKnown = Number.isFinite(a[field]);
      const bKnown = Number.isFinite(b[field]);
      // A real zero stays ahead of an unknown value.
      comparison = aKnown !== bKnown ? (aKnown ? -1 : 1) : aKnown ? b[field] - a[field] : 0;
      if (!comparison) comparison = compareText(b.date, a.date);
    }
    return comparison || compareText(a.id, b.id);
  };
}

/**
 * Return one page plus coverage for all matched records, never just that page.
 * Date windows are inclusive and multi-show reports match on date overlap.
 * No totals or averaged percentages combine unlike attendance measurements.
 */
export function queryAttendance(dataset, filters = {}) {
  const normalized = normalizeFilters(filters);
  if (!dataset || !Array.isArray(dataset.records) || !Array.isArray(dataset.aggregate_reports)) {
    throw new TypeError("Attendance dataset must contain records and aggregate_reports arrays.");
  }
  const source = normalized.view === "concert_aggregates" ? dataset.aggregate_reports : dataset.records;
  const terms = searchText(normalized.q).split(" ").filter(Boolean);
  const matches = source.filter(row => {
    if (normalized.type !== "all" && row.performance_type !== normalized.type) return false;
    if (normalized.from && (row.end_date || row.date) < normalized.from) return false;
    if (normalized.to && row.date > normalized.to) return false;
    if (terms.length) {
      const haystack = searchText(row.performance);
      if (!terms.every(term => haystack.includes(term))) return false;
    }
    return true;
  });
  matches.sort(compareRows(normalized.sort));
  let reported = 0;
  let percentages = 0;
  let first = null;
  let last = null;
  const byType = { nba_basketball: 0, college_basketball: 0, music: 0 };
  for (const row of matches) {
    if (Number.isFinite(row.attendance)) reported++;
    if (Number.isFinite(row.attendance_pct_of_capacity)) percentages++;
    if (first === null || row.date < first) first = row.date;
    const through = row.end_date || row.date;
    if (last === null || through > last) last = through;
    if (Object.hasOwn(byType, row.performance_type)) byType[row.performance_type]++;
  }
  const records = matches.slice(normalized.offset, normalized.offset + normalized.limit);
  const nextOffset = normalized.offset + records.length;
  return {
    schema_version: dataset.schema_version,
    dataset_id: dataset.dataset_id,
    data_cutoff: dataset.data_cutoff,
    filters: normalized,
    total_count: source.length,
    matched_count: matches.length,
    returned_count: records.length,
    offset: normalized.offset,
    limit: normalized.limit,
    next_offset: nextOffset < matches.length ? nextOffset : null,
    summary: {
      scope: "all_matched_records",
      reported_count: reported,
      missing_attendance_count: matches.length - reported,
      capacity_percentage_count: percentages,
      missing_capacity_percentage_count: matches.length - percentages,
      date_from: first,
      date_through: last,
      by_type: byType,
    },
    records,
  };
}
