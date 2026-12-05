import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdir, writeFile, rename } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { approachTraffic } from "./approach-traffic.js";
import { MongoClient } from "mongodb";

const repo = "msmalls54/nyc-field-mcp";
const day = "2026-12-05";
const bikeIds = ["66ddbd20-0aca-11e7-82f6-3863bb44ef7c","66dc686c-0aca-11e7-82f6-3863bb44ef7c"];
const options = new Set(process.argv.slice(2));
const mongo = new MongoClient(process.env.FIELD_MONGODB_URI || "mongodb://127.0.0.1:39767", {serverSelectionTimeoutMS:5000});
const db = mongo.db("nyc_field");
const project = (row, fields) => Object.fromEntries(fields.map(k => [k, row[k] ?? null]));

async function buildFeed() {
  const rows = await db.collection("watch_observations").find({observed_at:{
    $gte:new Date(day+"T05:00:00Z"), $lt:new Date("2026-12-06T05:00:00Z")
  }}).sort({observed_at:1,_id:1}).toArray();
  if (!rows.length) throw new Error("No field observations in MongoDB");
  const topic = name => rows.filter(r => r.topic === name);
  const cameraRows = topic("msg_camera");
  const coordinates = new Map();
  try {
    const response = await fetch("https://webcams.nyctmc.org/api/cameras",{signal:AbortSignal.timeout(6000)});
    if (response.ok) for (const c of await response.json()) coordinates.set(c.id,[c.latitude,c.longitude]);
  } catch { /* Geometry is optional when the carrier feed is offline. */ }
  const cameraSamples = cameraRows.map(r => ({
    ...project(r, ["camera_id","intersection","observed_at","captured_at","full_frame_counts","same_as_previous","sweep"]),
    coordinates_lat_lon:coordinates.get(r.camera_id) ?? null, view:r.review?.view ?? null,
    observation:r.review?.observation ?? null, image_sha256:r.photo_sha256 ?? null,
    latest_dot_image:r.source
  }));
  const phones = name => topic(name).map(r=>({
    ...project(r,["observed_at","venue","phase","question","question_evidence","call_id","transcript_sha256","call_record_sha256","staff_estimate_minutes","staff_estimate_range_minutes","note",
      "staff_expected_walk_ins","staff_expectation_quote","response","wait_minutes","wait_upper_bound_exclusive_minutes","access_without_ticket"]),
    source:r.location_source ?? r.source
  }));
  const target = topic("target_camera").filter(r=>r.slot).at(-1);
  const latestSweep = cameraRows.at(-1)?.sweep;
  const camera = cameraRows.find(r=>r.sweep===latestSweep && r.photo_sha256 && r.intersection.includes("33"));
  const photos = [];
  for (const row of [camera,target].filter(Boolean)) {
    const photo = await db.collection("watch_photos").findOne({_id:row.photo_sha256});
    if (photo) photos.push({topic:row.topic,observed_at:row.observed_at,sha256:row.photo_sha256,
      kind:row.photo_kind,data_url:"data:image/jpeg;base64,"+Buffer.from(photo.bytes.buffer).toString("base64")});
  }
  const bikes = await db.collection("station_evidence").find({station_id:{$in:bikeIds},fetched_at:{$gte:day, $lt:"2026-12-06"}}).sort({fetched_at:1,_id:1}).toArray();
  const eventContext=await db.collection("event_context").findOne({_id:"401909745"},{projection:{_id:0}});
  const approachWindow=await db.collection("approach_windows").findOne({_id:"401909745-seventh-32nd-late-game"});
  const approachSamples=approachWindow ? await db.collection("approach_samples").find({window_id:approachWindow._id},
    {projection:{_id:0,window_id:0}}).sort({slot:1}).toArray() : [];
  return {schema_version:1,event_context:eventContext,approach_window:approachWindow ? {
    ...project(approachWindow,["start","end_exclusive","interval_seconds","intersection","source"]),samples:approachSamples
  } : null,event_id:"401909745",venue:"Madison Square Garden",timezone:"America/New_York",
    game:topic("msg_game").map(r=>project(r,["observed_at","phase","period","clock","scores","source"])),
    approach_traffic:await approachTraffic(cameraRows, db.collection("watch_photos")),
    camera_samples:cameraSamples,restaurants:phones("msg_restaurant"),venue_desks:phones("msg_venue_desk"),
    bike_stations:bikes.map(r=>project(r,["station_id","station_name","reported_at","fetched_at","available_bikes","available_docks","disabled_bikes","disabled_docks"])),
    runner_receipts:topic("msg_runner").map(r=>({...project(r,["observed_at","phase","media_kind","verified_receipt","runner_reported_count","interval_seconds"]),
      game_phase_at_receipt:r.game_context?.phase_at_receipt ?? null})),
    target:target ? {...project(target,["observed_at","full_frame_counts","sidewalk_person_candidates","store_entries","store_exits"]),review:target.review} : null,
    photos};
}

async function publish(bytes, digest) {
  const endpoint = "repos/"+repo+"/contents/demo/msg.json";
  const current = JSON.parse(execFileSync("gh",["api",endpoint+"?ref=field-data"],{encoding:"utf8",maxBuffer:8*1024*1024}));
  if (createHash("sha256").update(Buffer.from(current.content,"base64")).digest("hex")===digest) return;
  const payload = {message:"Refresh MSG interface observations",branch:"field-data",sha:current.sha,content:bytes.toString("base64")};
  execFileSync("gh",["api","--method","PUT",endpoint,"--input","-","--silent"],{input:JSON.stringify(payload)});
}

try {
  const payload = await buildFeed();
  const bytes = Buffer.from(JSON.stringify(payload,null,2)+"\n");
  const digest = createHash("sha256").update(bytes).digest("hex");
  await db.collection("interface_snapshots").updateOne({_id:digest},{$setOnInsert:{event_id:payload.event_id,created_at:new Date(),payload:JSON.parse(bytes)}},{upsert:true});
  if (options.has("--seed")) {
    const dest = resolve(import.meta.dirname,"../demo/msg.json");
    await mkdir(dirname(dest),{recursive:true});
    await writeFile(dest+".tmp",bytes);
    await rename(dest+".tmp",dest);
  }
  if (options.has("--github")) await publish(bytes,digest);
  console.log("Interface snapshot",digest,bytes.length,"bytes");
} finally { await mongo.close(); }
