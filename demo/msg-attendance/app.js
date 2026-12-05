import { queryAttendance, parseAttendanceParams } from './query.js';

const $ = id => document.getElementById(id);
const form = $('filter-form');
const formatNumber = new Intl.NumberFormat('en-US');
const formatDate = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
const typeLabels = { all: 'All events', nba_basketball: 'NBA', college_basketball: 'College basketball', music: 'Concert' };
const scopeLabels = { single_game: 'Single game', multi_game_session: 'Ticketed session', single_concert: 'Single concert', multi_show_aggregate: 'Combined concert report' };
const sourceLabels = { official_primary: 'Official source', sports_data_provider: 'Sports data provider', publisher_boxscore: 'Trade boxscore', secondary_compilation: 'Secondary compilation' };
const basisLabels = { historical_basketball_benchmark: 'Historical nominal basketball capacity', reported_event_capacity: 'Reported event configuration', reported_aggregate_available_tickets: 'Reported available inventory across shows', unknown: 'Capacity not reported' };
let dataset;
let result;
let activeFilters;
let loading = false;
let initialQueryError;

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function link(text, href, className) {
  const node = el('a', className, text);
  try {
    const url = new URL(href, location.href);
    if (!['https:', 'http:'].includes(url.protocol)) return el('span', className, text);
    node.href = url.href;
    if (url.origin !== location.origin) {
      node.target = '_blank';
      node.rel = 'noopener noreferrer';
    }
  } catch { return el('span', className, text); }
  return node;
}

function dateLabel(date) {
  return formatDate.format(new Date(date + 'T12:00:00Z'));
}

function readControls() {
  return {
    type: form.elements.type.value,
    view: form.elements.view.value,
    from: form.elements.from.value || null,
    to: form.elements.to.value || null,
    q: form.elements.q.value.trim(),
    sort: form.elements.sort.value,
    limit: 50,
    offset: 0,
  };
}

function writeControls(filters) {
  form.elements.type.value = filters.type || 'all';
  form.elements.view.value = filters.view || 'events';
  form.elements.from.value = filters.from || '';
  form.elements.to.value = filters.to || '';
  form.elements.q.value = filters.q || '';
  form.elements.sort.value = filters.sort || 'date_desc';
  syncViewControls();
}

function syncViewControls() {
  const aggregates = form.elements.view.value === 'concert_aggregates';
  for (const radio of form.querySelectorAll('input[name="type"]')) radio.disabled = aggregates && radio.value !== 'music';
  if (aggregates) form.elements.type.value = 'music';
  const note = $('scope-note');
  note.classList.toggle('aggregate', aggregates);
  note.querySelector('p').textContent = aggregates
    ? 'Combined figures cover multiple shows. Dates match report-range overlap; attendance is not allocated to your selected dates. Do not add these reports to individual events.'
    : 'College attendance may cover a ticketed session with several games. Multi-show concert totals have their own view.';
}

function searchParams(filters, includePage = true) {
  const params = new URLSearchParams();
  if (filters.type !== 'all') params.set('type', filters.type);
  if (filters.view !== 'events') params.set('view', filters.view);
  if (filters.from) params.set('from', filters.from);
  if (filters.to) params.set('to', filters.to);
  if (filters.q) params.set('q', filters.q);
  if (filters.sort !== 'date_desc') params.set('sort', filters.sort);
  if (includePage && filters.limit !== 50) params.set('limit', String(filters.limit));
  if (includePage && filters.offset) params.set('offset', String(filters.offset));
  return params;
}

function writeLocation(filters, replace = false) {
  const url = new URL(location.href);
  url.search = searchParams(filters).toString();
  history[replace ? 'replaceState' : 'pushState'](null, '', url);
}

function showFilterError(error) {
  $('filter-error').textContent = 'Filters were not applied. ' + (error.message || 'Check the selected filters.');
  $('filter-error').hidden = false;
  for (const id of ['from', 'to', 'q']) $(id).removeAttribute('aria-invalid');
  if (error.field && $(error.field)) $(error.field).setAttribute('aria-invalid', 'true');
}

function clearFilterError() {
  $('filter-error').hidden = true;
  $('filter-error').textContent = '';
  for (const id of ['from', 'to', 'q']) $(id).removeAttribute('aria-invalid');
}

function detailsFor(row) {
  const layout = el('div', 'detail-layout');
  const measurement = el('div');
  measurement.append(el('h3', '', 'Attendance & capacity'));
  measurement.append(el('p', '', row.attendance_measure === 'reported_tickets_sold' ? 'Measure: reported tickets sold / boxscore attendance.' : 'Measure: reported attendance. Not an independently measured turnstile count.'));
  measurement.append(el('p', '', 'Capacity basis: ' + (basisLabels[row.capacity_basis] || row.capacity_basis) + '.'));
  measurement.append(el('p', '', 'Denominator: ' + (row.total_capacity === null ? 'not reported' : formatNumber.format(row.total_capacity)) + (row.record_scope === 'multi_show_aggregate' ? ' across this report.' : '.')));
  if (row.capacity_basis === 'historical_basketball_benchmark') measurement.append(el('p', '', 'The nominal benchmark is not an event-specific ticket inventory or a COVID admission limit.'));
  if (row.attendance_status === 'reported_approximate') measurement.append(el('p', '', 'The source reports an approximate or rounded attendance figure.'));
  if (row.attendance_pct_of_capacity > 100) measurement.append(el('p', '', 'Above 100%: the reported figure exceeds the recorded capacity basis. This ratio has not been capped.'));
  const provenance = el('div');
  provenance.append(el('h3', '', 'Record & provenance'));
  provenance.append(el('p', '', (scopeLabels[row.record_scope] || row.record_scope) + (row.record_scope === 'multi_show_aggregate' ? ' · ' + row.show_count + ' shows' : '')));
  provenance.append(el('p', '', 'Source type: ' + (sourceLabels[row.source_type] || row.source_type) + '.'));
  provenance.append(el('p', '', 'Record ID: ' + row.id));
  if (row.source_retrieved_at) provenance.append(el('p', '', 'Source retrieved: ' + row.source_retrieved_at.slice(0, 10)));
  if (row.source_locator) provenance.append(el('p', '', 'Source location: ' + row.source_locator));
  if (row.source_details?.venue_verification) provenance.append(el('p', '', 'Venue evidence: ' + row.source_details.venue_verification));
  if (row.reported_dates?.length) provenance.append(el('p', '', 'Reported show dates: ' + row.reported_dates.join(', ') + '. Repeated dates indicate multiple shows that day.'));
  const sources = el('div', 'source-links');
  sources.append(link('Attendance source ↗', row.source_url));
  if (row.capacity_source_url) sources.append(link('Capacity source ↗', row.capacity_source_url));
  if (row.api_source_url) sources.append(link('Source data API ↗', row.api_source_url));
  provenance.append(sources);
  layout.append(measurement, provenance);
  if (row.notes?.length) {
    const notes = el('div', 'detail-notes');
    notes.append(el('h3', '', 'Source notes'));
    const list = el('ul');
    for (const note of row.notes) list.append(el('li', '', note));
    notes.append(list);
    layout.append(notes);
  }
  return layout;
}

function rowNodes(row, index) {
  const tr = el('tr', 'event-row');
  const date = el('td', 'date-cell');
  const dateNode = el('time', '', dateLabel(row.date));
  dateNode.dateTime = row.date;
  date.append(dateNode);
  if (row.end_date !== row.date) date.append(el('span', 'date-end', 'through ' + dateLabel(row.end_date)));
  const performance = el('td', 'performance-cell');
  performance.append(el('span', 'performance-name', row.performance));
  const subline = el('div', 'record-subline');
  subline.append(el('span', '', row.record_scope === 'multi_show_aggregate' ? row.show_count + '-show report' : scopeLabels[row.record_scope] || row.record_scope));
  const toggle = el('button', 'detail-toggle', 'Details');
  toggle.type = 'button';
  toggle.setAttribute('aria-label', 'Details for ' + row.performance + ', ' + row.date);
  toggle.setAttribute('aria-expanded', 'false');
  const detailId = 'record-details-' + index;
  toggle.setAttribute('aria-controls', detailId);
  subline.append(toggle);
  performance.append(subline);
  const type = el('td', 'type-cell');
  type.append(el('span', 'type-label ' + row.performance_type, typeLabels[row.performance_type] || row.performance_type));
  const attendance = el('td', 'numeric');
  attendance.dataset.label = 'Attendance';
  const attendanceText = row.attendance === null ? 'Not reported' : formatNumber.format(row.attendance);
  attendance.append(el('span', 'number' + (row.attendance === null ? ' unknown' : ''), attendanceText));
  if (row.attendance_status === 'reported_approximate') attendance.append(el('span', 'number-note', 'Approximate'));
  else if (row.attendance !== null && row.attendance_measure === 'reported_tickets_sold') attendance.append(el('span', 'number-note', 'Reported tickets'));
  const capacity = el('td', 'numeric');
  capacity.dataset.label = 'Capacity percentage';
  capacity.append(el('span', 'number' + (row.attendance_pct_of_capacity === null ? ' unknown' : row.attendance_pct_of_capacity > 100 ? ' above' : ''), row.attendance_pct_of_capacity === null ? 'Not reported' : row.attendance_pct_of_capacity.toFixed(1) + '%'));
  if (row.attendance_pct_of_capacity !== null) {
    const label = row.capacity_basis === 'historical_basketball_benchmark' ? 'of nominal capacity' : 'of reported inventory';
    capacity.append(el('span', 'number-note', label));
    if (row.attendance_pct_of_capacity > 100) capacity.append(el('span', 'number-note', 'Exceeds capacity basis'));
  }
  const source = el('td', 'source-cell');
  let sourceName = 'Source';
  try { sourceName = new URL(row.source_url).hostname.replace(/^www\./, ''); } catch {}
  source.append(link(sourceName + ' ↗', row.source_url));
  source.append(el('span', 'source-kind', sourceLabels[row.source_type] || row.source_type));
  tr.append(date, performance, type, attendance, capacity, source);
  const detailRow = el('tr', 'detail-row');
  detailRow.id = detailId;
  detailRow.hidden = true;
  const detailCell = el('td');
  detailCell.colSpan = 6;
  detailRow.append(detailCell);
  toggle.addEventListener('click', () => {
    const open = toggle.getAttribute('aria-expanded') !== 'true';
    if (open && !detailCell.childNodes.length) detailCell.append(detailsFor(row));
    toggle.setAttribute('aria-expanded', String(open));
    toggle.textContent = open ? 'Hide details' : 'Details';
    detailRow.hidden = !open;
  });
  return [tr, detailRow];
}

function render(next) {
  result = next;
  activeFilters = next.filters;
  $('result-content').hidden = false;
  $('load-state').hidden = true;
  $('load-error').hidden = true;
  $('results').setAttribute('aria-busy', 'false');
  $('results-heading').textContent = next.filters.view === 'concert_aggregates' ? 'Multi-show concert reports' : 'Attendance records';
  $('results-description').textContent = 'Partial public-record collection. Downloads include every matching record.';
  $('metric-total').textContent = formatNumber.format(next.matched_count);
  $('metric-reported').textContent = formatNumber.format(next.summary.reported_count);
  $('metric-missing').textContent = formatNumber.format(next.summary.missing_attendance_count);
  $('empty-state').hidden = next.matched_count !== 0;
  $('table-wrap').hidden = next.matched_count === 0;
  $('pagination').hidden = next.matched_count === 0;
  $('attendance-rows').replaceChildren(...next.records.flatMap(rowNodes));
  const start = next.returned_count ? next.offset + 1 : 0;
  const end = next.offset + next.returned_count;
  $('page-description').textContent = `${formatNumber.format(start)}–${formatNumber.format(end)} of ${formatNumber.format(next.matched_count)} records`;
  $('previous').disabled = next.offset === 0;
  $('next').disabled = next.next_offset === null;
  $('export-json').disabled = next.matched_count === 0;
  $('export-csv').disabled = next.matched_count === 0;
  if (location.pathname.startsWith('/attendance')) {
    $('api-link').href = '/api/msg-attendance?' + searchParams(next.filters).toString();
    $('api-link').hidden = false;
  }
}

function apply(filters = readControls(), { historyMode = 'push', focus = false } = {}) {
  if (!dataset) return;
  try {
    // The combined-report view contains concerts only. Keep the applied query,
    // controls and permalink consistent even for a contradictory incoming URL.
    if (filters.view === 'concert_aggregates' && filters.type !== 'music') {
      filters = { ...filters, type: 'music' };
      if (historyMode === 'none') historyMode = 'replace';
    }
    const next = queryAttendance(dataset, filters);
    // A permalink can point past the final page after the data changes.
    if (!next.returned_count && next.matched_count && next.offset) return apply({ ...next.filters, offset: 0 }, { historyMode: 'replace', focus });
    clearFilterError();
    writeControls(next.filters);
    render(next);
    if (historyMode !== 'none') writeLocation(next.filters, historyMode === 'replace');
    if (focus) $('results').focus({ preventScroll: true });
  } catch (error) { showFilterError(error); }
}

function allMatching() {
  const rows = [];
  let offset = 0;
  let page;
  do {
    page = queryAttendance(dataset, { ...activeFilters, offset, limit: 200 });
    rows.push(...page.records);
    offset = page.next_offset;
  } while (offset !== null);
  return rows;
}

function download(name, content, type) {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const anchor = el('a');
  anchor.href = url;
  anchor.download = name;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

function exportJSON() {
  if (!result?.matched_count) return;
  const { offset, limit, ...filters } = activeFilters;
  const payload = {
    schema_version: dataset.schema_version, dataset_id: dataset.dataset_id,
    data_cutoff: dataset.data_cutoff, timezone: dataset.timezone,
    export_scope: 'all_matching_records', filters,
    matched_count: result.matched_count, summary: result.summary,
    coverage: dataset.coverage, records: allMatching(),
    exported_at: new Date().toISOString(),
  };
  download('msg-attendance-' + activeFilters.view + '.json', JSON.stringify(payload, null, 2) + '\n', 'application/json;charset=utf-8');
}

function csvCell(value) {
  if (value === null || value === undefined) return '';
  let text = typeof value === 'object' ? JSON.stringify(value) : String(value);
  // Spreadsheet programs can execute leading formula tokens in text values.
  if (typeof value === 'string' && /^[\s]*[=+@-]/.test(text)) text = "'" + text;
  return '"' + text.replaceAll('"', '""') + '"';
}

function exportCSV() {
  if (!result?.matched_count) return;
  const rows = allMatching();
  const leading = ['date', 'performance', 'performance_type', 'attendance', 'attendance_pct_of_capacity', 'total_capacity'];
  const fields = leading.concat(Object.keys(rows[0]).filter(k => !leading.includes(k)));
  const text = [fields.map(csvCell).join(','), ...rows.map(row => fields.map(k => csvCell(row[k])).join(','))].join('\r\n');
  download('msg-attendance-' + activeFilters.view + '.csv', '\uFEFF' + text + '\r\n', 'text/csv;charset=utf-8');
}

function reset() {
  writeControls({});
  apply(readControls());
}

function readLocation() {
  const params = new URLSearchParams(location.search);
  try { return parseAttendanceParams(params); }
  catch (error) {
    initialQueryError = error;
    // Preserve recognized values so an invalid permalink can be corrected in place.
    const editable = Object.fromEntries(['type', 'view', 'from', 'to', 'q', 'sort'].map(k => [k, params.get(k)]));
    writeControls(editable);
    return null;
  }
}

async function load() {
  if (loading) return;
  loading = true;
  $('load-state').hidden = false;
  $('load-error').hidden = true;
  $('results').setAttribute('aria-busy', 'true');
  try {
    const response = await fetch('./msg_attendance.json', { signal: AbortSignal.timeout(30000), headers: { Accept: 'application/json' } });
    if (!response.ok) throw new Error('The data request returned HTTP ' + response.status + '.');
    const data = await response.json();
    if (data.schema_version !== '1.0.0' || !Array.isArray(data.records) || !Array.isArray(data.aggregate_reports)) throw new Error('The data format is not supported by this explorer.');
    dataset = data;
    $('dataset-span').textContent = formatNumber.format(data.records.length) + ' event records · 1968–2026';
    $('dataset-cutoff').textContent = 'Events through ' + dateLabel(data.data_cutoff);
    $('footer-version').textContent = 'Dataset v' + data.schema_version + ' / America/New_York';
    for (const id of ['from', 'to']) { $(id).min = data.venue.opened; $(id).max = data.data_cutoff; }
    const filters = readLocation();
    if (filters) apply(filters, { historyMode: 'replace' });
    else {
      render(queryAttendance(dataset, {}));
      showFilterError(initialQueryError);
    }
  } catch (error) {
    $('load-state').hidden = true;
    $('load-error').hidden = false;
    $('result-content').hidden = true;
    $('results').setAttribute('aria-busy', 'false');
    $('load-error-message').textContent = error.name === 'TimeoutError' ? 'The request timed out. Check your connection and try again.' : error.message + ' Please try again, or use the full dataset link below.';
  } finally { loading = false; }
}

form.addEventListener('submit', event => { event.preventDefault(); apply(); });
form.addEventListener('change', event => {
  if (event.target.name === 'view') { syncViewControls(); apply(); }
  else if (event.target.name === 'type') apply();
});
$('reset').addEventListener('click', reset);
$('empty-reset').addEventListener('click', reset);
$('previous').addEventListener('click', () => apply({ ...activeFilters, offset: Math.max(0, result.offset - result.limit) }, { focus: true }));
$('next').addEventListener('click', () => apply({ ...activeFilters, offset: result.next_offset }, { focus: true }));
$('export-json').addEventListener('click', exportJSON);
$('export-csv').addEventListener('click', exportCSV);
$('retry').addEventListener('click', load);
window.addEventListener('popstate', () => {
  if (!dataset) return;
  initialQueryError = undefined;
  const filters = readLocation();
  if (filters) apply(filters, { historyMode: 'none' });
  else showFilterError(initialQueryError);
});
load();
