import {createHash} from "node:crypto";
import {setTimeout as sleep} from "node:timers/promises";
import jpeg from "jpeg-js";
import {MongoClient} from "mongodb";

const mongo = new MongoClient(process.env.FIELD_MONGODB_URI || "mongodb://127.0.0.1:39767");
const db = mongo.db("nyc_field");
const windowId = "401909745-seventh-32nd-late-game";
const source = "https://webcams.nyctmc.org/api/cameras/1e60ade7-c760-48cf-acd9-d9d6cbfa9420/image";
const minute = 60000;
try {
  const windows = db.collection("approach_windows");
  const start = Math.floor(Date.now() / minute) * minute;
  if (!await windows.findOne({_id:windowId}) && new Date(start).toISOString().slice(0,10) !== "2026-12-05") {
    throw Error("This collection window is for the December 5 demo.");
  }
  await windows.updateOne({_id:windowId}, {$setOnInsert:{
    event_id:"401909745", intersection:"7 Ave @ 32 St", start:new Date(start),
    end_exclusive:new Date(start + 15 * minute), interval_seconds:60, source
  }}, {upsert:true});
  const window = await windows.findOne({_id:windowId});
  const samples = db.collection("approach_samples");
  for (let t = window.start.valueOf(); t < window.end_exclusive.valueOf(); t += minute) {
    if (Date.now() >= t + minute) continue;
    await sleep(Math.max(0,t-Date.now()));
    const id = windowId + "|" + t;
    if (await samples.findOne({_id:id})) continue;
    const row = {window_id:windowId, slot:new Date(t), retrieved_at:new Date(), captured_at:null};
    try {
      const response = await fetch(source,{signal:AbortSignal.timeout(8000),cache:"no-store"});
      if (!response.ok) throw Error("DOT HTTP " + response.status);
      const bytes = Buffer.from(await response.arrayBuffer());
      if (bytes.length > 3000000) throw Error("Oversized DOT image");
      const {width,height} = jpeg.decode(bytes,{maxResolutionInMP:5,maxMemoryUsageInMB:64});
      const hash = createHash("sha256").update(bytes).digest("hex");
      await db.collection("watch_photos").updateOne({_id:hash},{$setOnInsert:{bytes,mime_type:"image/jpeg"}},{upsert:true});
      Object.assign(row,{status:"available",photo_sha256:hash,width,height});
    } catch (error) {Object.assign(row,{status:"unavailable",reason:error.message});}
    await samples.updateOne({_id:id},{$setOnInsert:row},{upsert:true});
    console.log(row.slot.toISOString(),row.status);
  }
} finally {await mongo.close();}
