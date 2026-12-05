import { z } from "zod";

const catalogUrl = "https://webcams.nyctmc.org/api/cameras";
const annotations = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true };
let cached;

async function cameras() {
  if (cached && Date.now() < cached.until) return cached.rows;
  const response = await fetch(catalogUrl, { signal: AbortSignal.timeout(7000) });
  if (!response.ok) throw new Error("NYC DOT camera catalog is unavailable.");
  const rows = await response.json();
  if (!Array.isArray(rows)) throw new Error("Unexpected NYC DOT camera catalog.");
  cached = { rows, until: Date.now() + 60000 };
  return rows;
}

function distance(camera, lat, lon) {
  const rad = Math.PI / 180;
  return Math.round(6371000 * 2 * Math.asin(Math.sqrt(
    Math.sin((camera.latitude - lat) * rad / 2) ** 2 +
    Math.cos(lat * rad) * Math.cos(camera.latitude * rad) * Math.sin((camera.longitude - lon) * rad / 2) ** 2
  )));
}


async function cameraFrame(camera_id) {
  const camera = (await cameras()).find(c => c.id === camera_id && String(c.isOnline) === "true");
  if (!camera) throw new Error("This camera is absent or marked offline by NYC DOT.");
  const url = catalogUrl + "/" + camera_id + "/image";
  const response = await fetch(url,{signal:AbortSignal.timeout(7000)});
  if (!response.ok || !response.headers.get("content-type")?.startsWith("image/jpeg")) throw new Error("NYC DOT has no JPEG available for this camera.");
  const image = Buffer.from(await response.arrayBuffer());
  if (image.length < 3 || image[0] !== 255 || image[1] !== 216 || image[2] !== 255) throw new Error("NYC DOT returned an invalid JPEG.");
  const info = {intersection:camera.name, camera_id, source:url, retrieved_at:new Date().toISOString(), captured_at:null};
  return {info,image};
}

const recent = new Map();
const pending = new Map();
const maxPendingCameras = 8;
let detectorTail = Promise.resolve();

export async function inspectStreetCamera(cameraId) {
  const hit = recent.get(cameraId);
  if (hit && Date.now() < hit.until) return hit.value;
  if (pending.has(cameraId)) return pending.get(cameraId);
  if (pending.size >= maxPendingCameras) {
    throw new Error("All 8 camera inspection slots are occupied. Retry this camera in a few seconds.");
  }
  const inspection = detectorTail.then(async () => {
    const {info,image} = await cameraFrame(cameraId);
    const {detectStreetObjects} = await import("./camera-vision.js");
    const detected = await detectStreetObjects(image);
    const value = {rawImage:image, image:detected.image, info:{...info,...detected.report}};
    recent.delete(cameraId);
    if (recent.size >= 8) recent.delete(recent.keys().next().value);
    recent.set(cameraId,{value,until:Date.now()+20000});
    return value;
  }).finally(() => pending.delete(cameraId));
  pending.set(cameraId, inspection);
  // A failed frame rejects its callers; later cameras still get a turn on the WASM detector.
  detectorTail = inspection.then(() => {}, () => {});
  return inspection;
}

export function registerCameraTools(server) {
  server.tool({
    name: "find_nyc_cameras", description: "Find online NYC DOT cameras closest to a coordinate, optionally filtered by an intersection or borough. Defaults to the Flatiron venue. Proximity does not establish what the lens sees.",
    inputSchema: z.object({
      center: z.object({latitude:z.number().min(-90).max(90), longitude:z.number().min(-180).max(180)}).default({latitude:40.74258, longitude:-73.98983}),
      query: z.string().max(120).default(""), limit:z.number().int().min(1).max(25).default(5),
    }), annotations,
  }, async ({ center, query, limit }) => {
    const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
    const rows = (await cameras()).filter(c => String(c.isOnline) === "true" &&
      Number.isFinite(c.latitude) && Number.isFinite(c.longitude) &&
      terms.every(term => (c.name + " " + c.area).toLowerCase().includes(term)));
    const hits = rows.map(c => ({camera_id:c.id, intersection:c.name, borough:c.area,
      distance_m:distance(c,center.latitude,center.longitude), image_url:catalogUrl + "/" + c.id + "/image"}))
      .sort((a,b) => a.distance_m - b.distance_m).slice(0,limit);
    return {content:[{type:"text",text:JSON.stringify(hits)}], structuredContent:{cameras:hits}};
  });
  server.tool({
    name: "get_nyc_camera_frame", description: "Return the latest available NYC DOT still image for one listed camera, so a vision-capable agent can inspect the intersection. Retrieval time does not establish when the image was captured.",
    inputSchema: z.object({camera_id:z.string().uuid()}), annotations,
  }, async ({camera_id}) => {
    const {info,image} = await cameraFrame(camera_id);
    return {content:[{type:"text",text:JSON.stringify(info)},{type:"image",mimeType:"image/jpeg",data:image.toString("base64")}],structuredContent:info};
  });
  server.tool({
    name: "detect_nyc_street_objects",
    description: "Inspect one NYC DOT still with OpenCV. The detector double-checks small, uncertain pedestrian candidates in a zoomed crop and reconciles overlapping vehicle classifications. Returns boxes in the original frame, scores, detection method, counts and an annotated JPEG. Use for scene context. Queue membership needs a visible entrance and independent verification.",
    inputSchema: z.object({camera_id:z.string().uuid()}), annotations,
  }, async ({camera_id}) => {
    const {info,image} = await inspectStreetCamera(camera_id);
    return {content:[{type:"text",text:JSON.stringify(info)},{type:"image",mimeType:"image/jpeg",data:image.toString("base64")}],structuredContent:info};
  });
}
