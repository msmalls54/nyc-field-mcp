import { MongoClient } from "mongodb";
import { z } from "zod";

let collectionPromise;
function snapshots() {
  if (!collectionPromise) {
    const client = new MongoClient(process.env.FIELD_MONGODB_URI, { serverSelectionTimeoutMS: 3000 });
    collectionPromise = (async () => {
      await client.connect();
      const collection = client.db("nyc_field").collection("station_evidence");
      await collection.createIndex({ station_id: 1, reported_at: -1, fetched_at: -1 });
      return collection;
    })().catch(async error => {
      collectionPromise = undefined;
      await client.close();
      throw error;
    });
  }
  return collectionPromise;
}

export async function rememberStationEvidence(evidenceId, observation) {
  const { station } = observation;
  const snapshot = {
    station_id: station.station_id,
    station_name: station.station_name,
    reported_at: station.reported_at,
    fetched_at: observation.fetched_at,
    available_bikes: station.available_bikes,
    available_docks: station.available_docks,
    disabled_bikes: station.disabled_bikes ?? null,
    disabled_docks: station.disabled_docks ?? null,
    source_url: observation.source.station_status_url,
  };
  const collection = await snapshots();
  await collection.updateOne({ _id: evidenceId }, { $setOnInsert: snapshot }, { upsert: true });
}

export function registerEvidenceHistory(server) {
  server.tool({
    name: "get_station_evidence_history",
    description: "Find saved Citi Bike readings for one station, most recent first. Each evidence ID reopens the original in Archil. A missing disabled count is unknown. This history contains only observations the research desk archived.",
    inputSchema: z.object({
      station_id: z.string().min(1).max(160),
      limit: z.number().int().min(1).max(50).default(12),
    }),
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
  }, async ({ station_id, limit }) => {
    const collection = await snapshots();
    const documents = await collection.find({ station_id }).sort({ reported_at: -1, fetched_at: -1 }).limit(limit).toArray();
    const observations = documents.map(({ _id, ...row }) => ({ evidence_id: _id, ...row }));
    const result = { station_id, observations };
    return { structuredContent: result, content: [{ type: "text", text: JSON.stringify(result) }] };
  });
}
