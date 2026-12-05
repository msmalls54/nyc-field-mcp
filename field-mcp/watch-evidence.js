import { createHash } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { MongoClient } from "mongodb";
import { z } from "zod";
import { inspectStreetCamera } from "./cameras.js";

const root = fileURLToPath(new URL("../outputs/", import.meta.url));
const target = "42799ffa-1718-43ff-947f-9b678cbf41c5";
const topics = z.enum(["msg_camera","target_camera","msg_game","msg_restaurant","msg_runner","msg_venue_desk"]);
const json = async path => JSON.parse(await readFile(path,"utf8"));
let connection;
function database() {
  if (!connection) {
    const client = new MongoClient(process.env.FIELD_MONGODB_URI,{serverSelectionTimeoutMS:5000});
    connection = (async () => {
      await client.connect();
      const db = client.db("nyc_field");
      await db.collection("watch_observations").createIndex({topic:1,observed_at:-1});
      return db;
    })().catch(async error => { connection=undefined; await client.close(); throw error; });
  }
  return connection;
}
async function entries(path, pattern) {
  try { return (await readdir(path)).filter(n=>pattern.test(n)).sort(); }
  catch (error) { if (error.code==="ENOENT") return []; throw error; }
}
async function sync() {
  const db=await database(), records=[], photos=db.collection("watch_photos");
  const seenPhotos=new Set();
  async function photo(path, expected) {
    if (!/^[a-f0-9]{64}$/.test(expected)) throw new Error("Invalid camera photo reference");
    if (seenPhotos.has(expected)) return expected;
    const bytes=await readFile(path);
    if (createHash("sha256").update(bytes).digest("hex")!==expected) throw new Error("Camera JPEG checksum mismatch");
    await photos.updateOne({_id:expected},{$setOnInsert:{bytes,mime_type:"image/jpeg"}},{upsert:true});
    seenPhotos.add(expected);
    return expected;
  }
  function add(topic,key,time,data) {
    const observed_at=new Date(time);
    if (Number.isNaN(observed_at.valueOf())) throw new Error("Observation has no valid retrieval time");
    records.push({updateOne:{filter:{_id:topic+"|"+key},update:{$set:{topic,observed_at,...data}},upsert:true}});
  }
  const msg=join(root,"msg-camera-watch");
  for (const folder of await entries(msg,/^\d{8}-\d{6}$/)) {
    const dir=join(msg,folder);
    if (!(await entries(dir,/^sweep\.json$/)).length) continue;
    const sweep=await json(join(dir,"sweep.json"));
    if (sweep.folder!==folder) continue;
    for (const c of sweep.cameras) {
      const jpeg=c.file===c.id+".jpg" && /^[a-f0-9-]{36}$/.test(c.id)
        ? await photo(join(dir,c.file),c.sha256) : null;
      add("msg_camera",folder+"|"+c.id,c.retrieved_at??sweep.retrieved_from_et,{
        camera_id:c.id,intersection:c.intersection,source:"https://webcams.nyctmc.org/api/cameras/"+c.id+"/image",
        captured_at:c.captured_at??null,full_frame_counts:c.counts??null,review:c.hydrogen??null,
        same_as_previous:c.same_as_previous??false,photo_sha256:jpeg,photo_kind:"opencv_annotated",
        capture_error:c.frame_error??null,sweep:folder});
    }
  }
  for (const name of await entries(join(msg,"game-status"),/^\d{8}-\d{6}\.json$/)) {
    const g=await json(join(msg,"game-status",name));
    add("msg_game",name,g.checked_at,{event:g.event,source:g.source,phase:g.phase,detail:g.detail,scores:g.scores,period:g.period,clock:g.clock});
  }
  const comparison=await json(join(root,"msg-game-wait-comparison-2026-12-05.json"));
  for (const r of comparison.observations) for (const phase of ["during_game","after_game"]) {
    const o=r[phase];
    if (o?.call_started_et) add("msg_restaurant",r.key+"|"+phase,o.call_started_et,{
      venue:r.restaurant,phase,question:comparison.question,location_source:r.location_source,...o});
  }
  for (const desk of comparison.desk_observations ?? []) for (const phase of ["during_game","after_game"]) {
    const observation=desk[phase];
    if (observation?.call_started_et) add("msg_venue_desk",desk.key+"|"+phase,observation.call_started_et,{
      venue:desk.name,phase,question:desk.question,source:desk.source,...observation});
  }
  const audit=join(root,"storefront-audit");
  const list=await json(join(audit,"sweep/catalog.json"));
  const first=list.find(c=>c.id===target);
  if(first) {
    const path=join(audit,"sweep",target+".jpg");
    const digest=createHash("sha256").update(await readFile(path)).digest("hex");
    add("target_camera","audit|"+first.retrieved,first.retrieved,{ticker:"TGT",site:"400 Grand St",camera_id:target,
      source:first.source,photo_kind:"original",photo_sha256:await photo(path,digest),
      review:{observation:"Target and Trader Joe’s signs visible; a store-specific threshold is unverified."},
      store_entries:null,store_exits:null,sidewalk_person_candidates:null});
  }
  const csv=await readFile(join(audit,"target-sidewalk.csv"),"utf8");
  for (const line of csv.trim().split(/\r?\n/).slice(1)) {
    const [time,hash,full,sidewalk]=line.split(",");
    add("target_camera","pilot|"+time,time,{ticker:"TGT",site:"400 Grand St",camera_id:target,
      source:"https://webcams.nyctmc.org/api/cameras/"+target+"/image",photo_kind:"original",
      photo_sha256:await photo(join(audit,"pilots",target,hash+".jpg"),hash),
      full_frame_counts:{person:Number(full)},sidewalk_person_candidates:Number(sidewalk),
      method:"OpenCV YOLOX, registered Grand/Clinton sidewalk polygon in pilot camera angle",store_entries:null,store_exits:null});
  }
  const targetDir=join(root,"target-watch");
  for(const folder of await entries(targetDir,/^\d{8}T\d{4}Z$/)) {
    const dir=join(targetDir,folder);
    if (!(await entries(dir,/^observation\.json$/)).length) continue;
    const t=await json(join(dir,"observation.json"));
    if(t.camera_id!==target || t.frame_file!=="frame.jpg") throw new Error("Unexpected Target photo identity");
    add("target_camera",folder,t.retrieved_at,{ticker:"TGT",site:"400 Grand St",camera_id:target,
      source:t.source,captured_at:t.captured_at??null,photo_kind:"original",photo_sha256:await photo(join(dir,"frame.jpg"),t.frame_sha256),
      review:t.review,full_frame_counts:t.full_frame_counts,sidewalk_person_candidates:t.sidewalk_person_candidates??null,
      sidewalk_registration:t.sidewalk_registration,detector:t.detector,source_observation_id:t.observation_id,
      same_frame_as:t.same_frame_as??null,width:t.width,height:t.height,
      store_entries:null,store_exits:null,slot:folder});
  }
  const runnerDir=join(root,"msg-runner-observations");
  for (const name of await entries(runnerDir,/^[a-f0-9]{64}\.json$/)) {
    const r=await json(join(runnerDir,name));
    if(r.verified_receipt!==true || !["photo","video"].includes(r.media_kind)) continue;
    add("msg_runner",name.slice(0,-5),r.received_at,{site:"Madison Square Garden",
      phase:r.phase??null,media_kind:r.media_kind,verified_receipt:true,
      runner_reported_count:r.runner_reported_count??null,interval_seconds:r.interval_seconds??null});
  }
  const collection=db.collection("watch_observations");
  const outcome=await collection.bulkWrite(records,{ordered:true});
  const totals=await collection.aggregate([{$group:{_id:"$topic",count:{$sum:1}}}]).toArray();
  return {inserted:outcome.upsertedCount,matched:outcome.matchedCount,totals:Object.fromEntries(totals.map(t=>[t._id,t.count]))};
}
const textResult=data=>({structuredContent:data,content:[{type:"text",text:JSON.stringify(data)}]});
export function registerWatchEvidence(server) {
  server.tool({name:"get_target_camera_frame",description:"Retrieve the original Grand and Clinton public DOT JPEG and OpenCV detections computed from that exact image.",inputSchema:z.object({}),
    annotations:{readOnlyHint:true}},async()=>{
    const {rawImage,info}=await inspectStreetCamera(target);
    return {...textResult(info),content:[{type:"text",text:JSON.stringify(info)},{type:"image",mimeType:"image/jpeg",data:rawImage.toString("base64")}]};
  });
  server.tool({name:"sync_watch_evidence",description:"Save completed MSG and Target camera evidence, game checks and surveyed wait times from the private field desk into MongoDB. Safe to replay.",
    inputSchema:z.object({}),annotations:{idempotentHint:true,destructiveHint:false}},async()=>textResult(await sync()));
  server.tool({name:"get_watch_history",description:"Read recorded MongoDB observations by subject, newest first. Camera image hashes can be reopened with get_watch_photo.",
    inputSchema:z.object({topic:topics,limit:z.number().int().min(1).max(200).default(10)}),annotations:{readOnlyHint:true}},
    async({topic,limit})=>textResult({observations:await (await database()).collection("watch_observations").find({topic}).sort({observed_at:-1,_id:1}).limit(limit).toArray()}));
  server.tool({name:"get_watch_photo",description:"Read a MongoDB camera JPEG by its recorded SHA-256.",
    inputSchema:z.object({sha256:z.string().regex(/^[a-f0-9]{64}$/)}),annotations:{readOnlyHint:true}},async({sha256})=>{
      const doc=await (await database()).collection("watch_photos").findOne({_id:sha256});
      if(!doc) throw new Error("Photo not found");
      const bytes=Buffer.from(doc.bytes.buffer);
      return {content:[{type:"image",mimeType:"image/jpeg",data:bytes.toString("base64")}]};
    });
}
