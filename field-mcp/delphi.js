import { z } from "zod";

const MARKETS = "https://competition.delphi.fyi/markets.json";
const RULES = "https://github.com/gensyn-ai/gensyn-delphi-skills/blob/main/reference/competition.md";

function amount(raw) {
  if (typeof raw !== "string" || !/^\d+$/.test(raw)) return null;
  const digits = raw.padStart(7, "0");
  const fraction = digits.slice(-6).replace(/0+$/, "");
  return digits.slice(0, -6) + (fraction ? "." + fraction : "");
}

function pot(raw) {
  return { judgment: amount(raw?.judgement), settlement: amount(raw?.settlement) };
}

function searchText(text) {
  return text.toLowerCase().replace(/\bnew york(?: city)?\b/g, "nyc").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

export function selectMarkets(rows, { query = "", limit = 8, cutoff_within_hours }, now) {
  const terms = searchText(query).split(" ").filter(Boolean);
  const eligible = rows.filter(m => m.status === "open" && m.evidenceOpen === true
    && Date.parse(m.evidenceCutoffAt) > now && Date.parse(m.closesAt) > now);
  const horizon = cutoff_within_hours === undefined ? Infinity : now + cutoff_within_hours * 3600000;
  const matches = eligible.filter(m => {
    const text = searchText([m.question, m.categoryLabel, m.resolutionCriteria].join(" "));
    return Date.parse(m.evidenceCutoffAt) <= horizon && terms.every(term => text.includes(term));
  }).sort((a, b) => Date.parse(a.evidenceCutoffAt) - Date.parse(b.evidenceCutoffAt));
  return {
    source_url: MARKETS, rules_url: RULES, checked_at: new Date(now).toISOString(),
    listed_count: rows.length, eligible_count: eligible.length, matched_count: matches.length,
    markets: matches.slice(0, limit).map(m => ({
      question: m.question, market_url: m.delphiUrl, category: m.categoryLabel,
      evidence_cutoff_at: m.evidenceCutoffAt, closes_at: m.closesAt,
      resolution_criteria: m.resolutionCriteria, resolution_sources: m.dataSources,
      bounty_currency: "USDC.e", initial_bounty_pots: pot(m.pots), remaining_bounty_pots: pot(m.potsRemaining),
    })),
  };
}

export function registerDelphiTool(server) {
  server.tool({
    name: "find_delphi_evidence_markets",
    description: "Search Gensyn Delphi's public evidence-mining markets still accepting evidence, ordered by cutoff. Query terms match market questions, categories and settlement rules. Returns the exact Delphi market, its settlement sources, evidence deadline and published USDC.e pots. A pot is shared across participants.",
    inputSchema: z.object({
      query: z.string().trim().max(180).optional(),
      cutoff_within_hours: z.number().positive().max(720).optional(),
      limit: z.number().int().min(1).max(25).optional(),
    }),
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
  }, async args => {
    try {
      const response = await fetch(MARKETS, { headers: {
        Accept: "application/json", "User-Agent": "NYC Field Observations MCP/0.1",
      }, signal: AbortSignal.timeout(9000) });
      if (!response.ok) throw new Error("Delphi market feed returned HTTP " + response.status);
      const rows = await response.json();
      if (!Array.isArray(rows)) throw new Error("Unexpected Delphi market catalog.");
      const data = selectMarkets(rows, args, Date.now());
      return { content: [{ type: "text", text: JSON.stringify(data) }], structuredContent: data };
    } catch (error) {
      return { isError: true, content: [{ type: "text", text: error.message }] };
    }
  });
}
