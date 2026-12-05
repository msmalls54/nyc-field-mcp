import { createHash } from "node:crypto";
import { z } from "zod";

const evidenceId = z.string().regex(/^[a-f0-9]{64}$/);
const runnerId = z.string().regex(/^re_[a-f0-9]{32}$/);
const consentedDisk = "dsk-000000000026c50b";
const types = {
  citibike: "citibike_station_snapshot.v1",
  runner_queue: "runner_queue_snapshot.v1",
};

const aggregate = z.strictObject({
  schema: z.literal(types.runner_queue),
  evidence_id: runnerId,
  site_id: z.enum(["lulu-flatiron", "lulu-meatpacking", "shak-madison-square-park", "esrt-observatory"]),
  submitted_at: z.iso.datetime(),
  count: z.number().int().min(0).max(999),
  interval_seconds: z.literal(0),
  method: z.literal("runner-reported instantaneous queue length"),
  consent: z.literal("explicit"),
  consent_scope: z.literal("private_archil_field_evidence"),
});

function sha256(data) {
  return createHash("sha256").update(data).digest("hex");
}

function evidenceDisk(kind) {
  const diskId = process.env.ARCHIL_DISK_ID;
  if (!diskId || !process.env.ARCHIL_API_KEY) {
    throw new Error("Archil unavailable: configure ARCHIL_DISK_ID and ARCHIL_API_KEY on the private server.");
  }
  if (kind === "runner_queue" && diskId !== consentedDisk) {
    throw new Error("The configured disk is outside the runner's consent scope.");
  }
  return diskId;
}

async function openClient() {
  const { Archil } = await import("disk");
  return new Archil({ apiKey: process.env.ARCHIL_API_KEY, region: process.env.ARCHIL_REGION || "aws-us-east-1" });
}

function parseRecord(kind, id, record) {
  if (kind === "runner_queue") {
    const checked = aggregate.safeParse(record);
    if (!checked.success || checked.data.evidence_id !== id) {
      throw new Error("No eligible, explicitly consented queue snapshot found for this record.");
    }
    return checked.data;
  }
  if (!record || record.station?.observation_id !== id || !record.source?.station_status_url ||
      !record.source?.station_information_url || !record.fetched_at || !record.feed_updated_at) {
    throw new Error("That station observation is unavailable. Read a station first, then use its returned observation ID.");
  }
  // This record comes from the server-owned public-feed cache, never from an MCP caller.
  return record;
}

const evidenceDir = (kind) => `field-evidence/${types[kind]}`;

async function store(kind, id, lookup) {
  const diskId = evidenceDisk(kind);
  const record = parseRecord(kind, id, await lookup(id));
  const bytes = Buffer.from(JSON.stringify({ type: types[kind], observation: record }) + "\n");
  if (bytes.length > 32768) throw new Error("The observation exceeds the evidence record limit.");
  const digest = sha256(bytes);
  const client = await openClient();
  const disk = await client.disks.get(diskId);
  await disk.putObject(`${evidenceDir(kind)}/${digest}.json`, bytes, "application/json");
  const receipt = { stored: true, provider: "Archil", evidence_id: digest, sha256: digest, observation_id: id, bytes: bytes.length };
  if (kind === "citibike" && process.env.FIELD_MONGODB_URI) {
    try {
      const { rememberStationEvidence } = await import("./evidence-history.js");
      await rememberStationEvidence(digest, record);
      receipt.history_indexed = true;
    } catch {
      receipt.history_indexed = false;
    }
  }
  return receipt;
}

async function verify(kind, id) {
  evidenceId.parse(id);
  const diskId = evidenceDisk(kind);
  const client = await openClient();
  const file = `/mnt/archil/evidence/${id}.json`;
  // Both path components come from a closed type set or a 64-character hex digest.
  // Restrict the microVM to just one evidence category on its read-only mount.
  const result = await client.exec({
    disks: { evidence: { disk: diskId, subdirectory: evidenceDir(kind), readOnly: true } },
    command: `test -f ${file} && test ! -L ${file} && test "$(wc -c < ${file})" -le 32768 && sha256sum ${file} && cat ${file}`,
  });
  if (result.exitCode !== 0) throw new Error("Archil could not reopen this evidence file on its read-only mount.");
  const line = result.stdout.indexOf("\n");
  const remoteDigest = result.stdout.slice(0, line).split(/\s+/)[0];
  const bytes = result.stdout.slice(line + 1);
  if (line < 0 || id !== remoteDigest || sha256(bytes) !== id) {
    throw new Error("Evidence failed its SHA-256 check.");
  }
  const saved = JSON.parse(bytes);
  if (saved.type !== types[kind]) throw new Error("Evidence type does not match.");
  const originalId = kind === "runner_queue" ? saved.observation?.evidence_id : saved.observation?.station?.observation_id;
  const observation = parseRecord(kind, originalId, saved.observation);
  return { verified: true, provider: "Archil", verification: "serverless read-only mount", evidence_id: id,
    sha256: remoteDigest, bytes: Buffer.byteLength(bytes), observation };
}

function registerPair(server, kind, lookup, idSchema, description) {
  const attach = (name, schema, text, readOnly, handler) => {
    server.tool({ name, description: text, inputSchema: schema,
      annotations: { readOnlyHint: readOnly, destructiveHint: false, idempotentHint: true } },
    async (args) => {
      const data = await handler(args);
      return { content: [{ type: "text", text: JSON.stringify(data) }], structuredContent: data };
    });
  };
  attach(`save_${kind}_evidence`, z.strictObject({ observation_id: idSchema }), description, false,
    ({ observation_id }) => store(kind, observation_id, lookup));
  attach(`verify_${kind}_evidence`, z.strictObject({ evidence_id: evidenceId }),
    "Reopen a previously saved observation in a fresh, read-only Archil microVM and verify its SHA-256.", true,
    ({ evidence_id }) => verify(kind, evidence_id));
}

export function registerArchilTools(server, { getCitiBikeObservation, getConsentedRunnerObservation }) {
  registerPair(server, "citibike", getCitiBikeObservation, z.string().min(1).max(256),
    "Save the exact public Citi Bike observation returned by this server to private Archil evidence storage.");
  if (getConsentedRunnerObservation) {
    registerPair(server, "runner_queue", getConsentedRunnerObservation, runnerId,
      "Save a runner's explicitly opted-in, instantaneous venue queue count to Mike's private nyc-field-evidence Archil disk.");
  }
}
