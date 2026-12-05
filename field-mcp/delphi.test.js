import assert from "node:assert/strict";
import { test } from "node:test";
import { selectMarkets } from "./delphi.js";

test("Delphi excludes expired, flagged-closed and settled markets and keeps exact payout precision", () => {
  const now = Date.parse("2026-12-05T12:00:00Z");
  const base = {
    status: "open", evidenceOpen: true, question: "Central Park temperature for NYC?",
    evidenceCutoffAt: "2026-12-09T05:00:00Z", closesAt: "2026-12-11T05:00:00Z",
    pots: { judgement: "20000000", settlement: "30000000" },
    potsRemaining: { judgement: "13987996", settlement: "0" },
  };
  const catalog = [base, { ...base, status: "settled" }, { ...base, evidenceOpen: false },
    { ...base, evidenceCutoffAt: new Date(now).toISOString() }, { ...base, closesAt: "2026-12-05T00:00:00Z" }];
  const result = selectMarkets(catalog, {query: "New York City / Central Park"}, now);
  assert.equal(result.listed_count, 5);
  assert.equal(result.matched_count, 1);
  assert.deepEqual(result.markets[0].initial_bounty_pots, { judgment: "20", settlement: "30" });
  assert.deepEqual(result.markets[0].remaining_bounty_pots, { judgment: "13.987996", settlement: "0" });
  assert.equal(selectMarkets(catalog, {cutoff_within_hours: 1}, now).matched_count, 0);
});
