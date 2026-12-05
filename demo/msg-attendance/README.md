# Madison Square Garden historical attendance

Version 1.0.0. Collected December 5, 2026. Event cutoff: December 4, 2026.

## Files

- `msg_attendance.json`: canonical site and agent input. No external joins required.
- `msg_attendance.schema.json`: JSON Schema 2020-12 with field types, enums, units and null rules.
- `msg_events.csv`: the main event table, with the five requested display columns first, followed by capacity, provenance and scope.
- `msg_concert_aggregates.csv`: multi-night music reports, deliberately separate.
- `msg_related_college_games.csv`: game-level evidence associated with tournament sessions. Non-additive.
- `collection_coverage.json`: collection coverage, annual source controls, source conflicts and rejected music rows.
- `validation_report.json`: schema, ID, date, arithmetic and CSV reconciliation checks.

## Coverage

The current main arena only, opened in 1968. Earlier Gardens and The Theater at MSG are excluded. This is a partial collection of accessible historical records, not a complete venue calendar.

- NBA: 2,543 games, 1968-02-14 through 2026-11-29. Knicks regular season/playoffs plus the 1998 and 2015 NBA All-Star games. Preseason is not a complete series. Older home venues are sometimes inferred and explicitly identified in source_details. 493 attendance values are unknown, mostly before 1980–81.
- College: 484 main records, comprising BIG EAST tournament admission sessions and standalone college games, 1982-01-06 through 2026-11-15. BIG EAST sessions span 1983–2025. St. John's and official BIG EAST series histories provide complementary games. Other NCAA, NIT, college exhibitions and women's games are not comprehensively covered.
- Music: 129 usable individual concerts plus 148 multi-show reports, with combined historical coverage 1971–2026. One conflicting boxscore is quarantined in review_records. Public boxscores disproportionately cover successful/sold-out shows; the sample is not representative of all MSG concerts. Most older music entries are secondary compilations, explicitly labeled. Some newer totals are trade-source reports.

## Record grain and safe aggregation

`records` contains one observation per game, concert, or ticketed tournament admission session. A session can contain multiple games sharing the same crowd. Do not multiply its attendance by game count.

`aggregate_reports` contains concert totals across several performances. `reported_dates` preserves actual dates, including repeated dates for two shows on the same day. Never divide a total equally across nights or copy the total onto every night. These reports may overlap individual dates elsewhere and always have count_for_attendance_totals=false. Display them as a distinct series/report view.

`related_game_records` provides non-additive game evidence, with related_record_ids listing candidate session records on the same date. Two candidate IDs mean exact afternoon/evening linkage is unresolved. One 1984 source date conflicts with the bracket and has no matching session; its date is preserved and flagged. Related references may themselves describe overlapping source evidence.

`review_records` is excluded from normal display and totals until the source conflict is resolved.

Any sum measures reported admissions/tickets over observations, never unique people. Do not mix paid-ticket and reported-crowd measures without explaining the difference. Missing records do not imply no event occurred.

## Attendance and percentage semantics

- `attendance` is an integer or null. Null means unknown. Never coerce null to 0. Confirmed reported zeros are retained, including COVID-era reporting conventions.
- `attendance_measure` distinguishes reported basketball attendance from music tickets sold. Neither is an independently measured turnstile count.
- `attendance_pct_of_capacity = 100 * attendance / total_capacity`. The scale is 0–100: 100 means 100%. Precision is six decimal places, suitable for display rounded to one decimal.
- Basketball generally uses a historical nominal capacity benchmark selected by basketball season. `capacity_basis=historical_basketball_benchmark` marks a proxy, not event-specific capacity, available ticket inventory or COVID restrictions. The annual eras were mapped to seasons, not exact renovation reopening dates.
- Concert capacities are reported sellable/configured inventory when available. These are not a universal physical arena maximum. Multi-show denominators sum inventory across the reported shows.
- A percentage is null if attendance or capacity is unknown. Percentages above 100 are preserved and usually flag a benchmark mismatch or reporting convention; do not clamp them.
- `reported_approximate` marks explicitly rounded historical attendance. Do not present it as a precise count.
- Source specificity differs: official_primary, sports_data_provider, publisher_boxscore, and secondary_compilation. A source label is provenance, not an independent accuracy certification.

## Site display and agent ingestion

Read schema_version first. Use id as the row key and date for chronological sorting. Dates are local ISO dates in America/New_York; keep them as date-only values to avoid browser UTC shifts. Use the performance_type enum for filters. Store numbers as numbers, not strings with commas or percent signs.

Recommended columns: date, performance, performance_type, attendance, attendance_pct_of_capacity. Keep total_capacity, capacity_basis, record_scope and source_url available in a detail view or tooltip. Display null as “Not reported”, and label benchmark percentages “% of nominal capacity”. Display music values as reported tickets/boxscore attendance. Retain source links on the site.

```js
const data = await fetch('/data/msg_attendance.json').then(r => r.json());
if (data.schema_version !== '1.0.0') throw new Error('Unsupported schema');
const rows = data.records.toSorted((a, b) => a.date.localeCompare(b.date));
const attendanceLabel = row => row.attendance === null
  ? 'Not reported' : row.attendance.toLocaleString('en-US');
const percentageLabel = row => row.attendance_pct_of_capacity === null
  ? 'Not reported' : `${row.attendance_pct_of_capacity.toFixed(1)}%`;
```

For updates, collect source records, reconcile events by stable game ID or date plus both teams/artist and scope, then recalculate the percentage. Never deduplicate by source URL: one PDF page can describe many events. Preserve source conflicts and missing values. Validate against the schema and check game/session overlap before publishing a refreshed version.

## Source exceptions

The BIG EAST record book's printed cumulative MSG attendance total does not match its displayed annual session rows. Individual session facts are used; the stale cumulative number is not used as a total. One standalone college game has conflicting source attendance; the official series-history value is retained with the conflicting ESPN value documented. Source-specific notes and original verification labels remain in each record.
