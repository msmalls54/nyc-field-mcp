import { z } from "zod";

const feed = "https://raw.githubusercontent.com/msmalls54/nyc-field-mcp/field-data/demo/msg.json";
const ticketArchive = "https://tixinfo.com/history/sg-18405277.json";
const readOnly = { readOnlyHint: true, destructiveHint: false, idempotentHint: true };

function result(data) {
  return { structuredContent: data, content: [{ type: "text", text: JSON.stringify(data) }] };
}

export function registerFieldDeskTools(server) {
  server.tool({
    name: "get_field_desk_contact",
    description: "Get Kenny’s demo phone number and assignment email for a field runner. Includes voice, text and photo/video submission instructions. Reading this card sends no messages.",
    inputSchema: z.object({}), annotations: { ...readOnly, openWorldHint: false },
  }, async () => result({
    phone: "+12402261926", phone_display: "(240) 226-1926", voice: "tel:+12402261926",
    sms: "sms:+12402261926", email: "neon@green-slate.primitive.email",
    assignment_access: "Assigned runners use their registered number to call, text questions or submit photos and short MP4 clips. An assignment email can also accept a photo or video.",
    public_demo: "Anyone connected to this MCP can retrieve the contact card and use the public camera tools.",
  }));

  server.tool({
    name: "get_msg_event_context",
    description: "Read the December 5 MSG demo’s reported attendance, final or latest score, nearby event schedule, historical attendance, archived daily ticket asks and staff-reported Keg Room waits with observation times.",
    inputSchema: z.object({}), annotations: { ...readOnly, openWorldHint: true },
  }, async () => {
    try {
      const response = await fetch(feed, { signal: AbortSignal.timeout(9000) });
      if (!response.ok) throw new Error("Published field feed returned HTTP " + response.status);
      const data = await response.json();
      const context = data.event_context;
      return result({
        source: feed, observed_at: context.observed_at, event: context.event?.title,
        score: data.game.at(-1), attendance: context.current_box_score, comparisons: context.historical_box_scores,
        calendar: context.published_same_day_listings, ticket_checkpoints: context.ticket_checkpoints,
        available_seats: context.latest_ticket_observation?.available_seats ?? null,
        ticket_history: {
          source: ticketArchive, marketplace: "HelloTickets", currency: "USD",
          measurement: "Archived daily lowest asking price. The source reports calendar dates without an intraday timestamp.",
          readings: [{ date: "2026-11-28", ask: 84 }, { date: "2026-12-04", ask: 72 }, { date: "2026-12-05", ask: 72 }],
        },
        keg_room: data.restaurants.filter(row => row.venue === "The Keg Room").map(row => ({
          observed_at: row.observed_at, phase: row.phase, question: row.question,
          staff_estimate_minutes: row.staff_estimate_minutes ?? null,
          staff_estimate_range_minutes: row.staff_estimate_range_minutes ?? null,
          response: row.response, call_id: row.call_id,
        })),
      });
    } catch (error) {
      return { isError: true, content: [{ type: "text", text: "MSG context unavailable. " + error.message }] };
    }
  });
}
