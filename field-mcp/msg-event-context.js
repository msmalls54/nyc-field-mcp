import {MongoClient} from "mongodb";

const arena = "https://www.msg.com/madison-square-garden";
const theater = "https://www.msg.com/infosys-theater-at-msg";
const eventPage = "https://www.msg.com/events-tickets/st-johns-red-storm-mens-basketball-arizona-wildcats-mens-basketball-college-basketball-at-madison-square-garden-basketball-hall-of-fame-madison-square-garden-december-2026/3B00654DE5B98143";
const espn = "https://site.api.espn.com/apis/site/v2/sports/basketball/mens-college-basketball/summary?event=";
const gameId = "401909745";
const mongo = new MongoClient(process.env.FIELD_MONGODB_URI || "mongodb://127.0.0.1:39767");
const db = mongo.db("nyc_field");
const observed = new Date();
const targets = [{label:"7d",hours:168},{label:"24h",hours:24},{label:"2h",hours:2}];

async function fetchOK(url) {
  const response = await fetch(url,{signal:AbortSignal.timeout(10000)});
  if (!response.ok) throw Error("Source returned HTTP " + response.status);
  return response;
}
async function pageData(url) {
  const html = await (await fetchOK(url)).text();
  const script = html.match(/<script[^>]+id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
  if (!script) throw Error("MSG event data missing from " + url);
  return JSON.parse(script[1]).props.pageProps;
}
async function calendar(url, venue) {
  const data = await pageData(url);
  const entries = data.vlpData.upcoming_events.events;
  return entries.flatMap(e => e.show_times.filter(s=>s.id && Number.isFinite(s.date_time)).map(s => ({
    id:s.id, title:e.name, venue, starts_at:new Date(s.date_time), sale_status:s.sales_status ?? e.sales_status ?? null,
    event_url:new URL(e.msg_edp_url,url).href, source:url
  })));
}
async function attendance(id) {
  const source = espn+id;
  const body = await (await fetchOK(source)).json();
  if (String(body.header.id)!==id) throw Error("Unexpected ESPN event");
  const info = body.gameInfo;
  if (info.venue.fullName!=="Madison Square Garden") throw Error("Unexpected attendance venue");
  const game = body.header.competitions[0];
  return {id, teams:game.competitors.map(c=>c.team.displayName),starts_at:new Date(game.date),
    venue:info.venue.fullName,reported_attendance:Number.isInteger(info.attendance) && info.attendance>0 ? info.attendance : null, source};
}
async function collect() {
  const [page, home, shows, ...boxScores] = await Promise.all([
    pageData(eventPage),calendar(arena,"Madison Square Garden"),calendar(theater,"Infosys Theater at MSG"),
    ...[gameId,"401719156","401719148"].map(attendance)
  ]);
  const g = page.eventData;
  if (g.event_id!=="3B00654DE5B98143" || !Number.isFinite(g.date_time)) throw Error("Unrecognized MSG event");
  const event = {id:g.event_id,title:g.name,venue:g.venue.venue_name,starts_at:new Date(g.date_time),
    doors_local:g.formatted_doors_open_time,timezone:g.timezone,source:eventPage,event_url:eventPage,sale_status:g.sales_status,
    ticket_url:g.ticketmaster_url,entrance_map:arena+"/entrances",seating_chart:arena+"/seating/"};
  const entries = [...new Map([...home,...shows,event].map(e=>[e.id,e])).values()];
  const slots = db.collection("ticket_checkpoints");
  for (const e of entries) {
    for (const {label,hours} of targets) {
      const due = new Date(e.starts_at.valueOf()-hours*3600000);
      const id = e.id+"|"+label;
      await slots.updateOne({_id:id},{$setOnInsert:{event_id:e.id,lead:label,due_at:due,status:"scheduled"}},{upsert:true});
      const lag=observed-due;
      if (lag<0) continue;
      const value = lag<300000 ? {status:"captured",observed_at:observed,source:e.source,venue_sale_status:e.sale_status}
        : {status:"missed"};
      await slots.updateOne({_id:id,status:"scheduled"},{$set:value});
    }
  }
  // The venue listing describes the sale. It does not expose sell-through or resale inventory.
  const previous=await db.collection("ticket_observations").findOne({event_id:g.event_id},{sort:{observed_at:-1}});
  let ticketStatus=previous?.ticket_page_http_status ?? null;
  let ticketCheckedAt=previous?.ticket_page_checked_at ?? previous?.observed_at ?? null;
  if (![401,403].includes(ticketStatus)) {
    const direct=await fetch(g.ticketmaster_url,{signal:AbortSignal.timeout(8000)}).catch(()=>null);
    ticketStatus=direct?.status ?? null;
    ticketCheckedAt=new Date();
    if (direct?.body) await direct.body.cancel();
  }
  const snap={event_id:g.event_id,observed_at:observed,venue_sale_status:g.sales_status,source:eventPage,
    ticket_url:g.ticketmaster_url,ticket_page_http_status:ticketStatus,ticket_page_checked_at:ticketCheckedAt,available_seats:null,resale_ask:null,resale_supply:null};
  await db.collection("ticket_observations").insertOne(snap);
  const sameDay=entries.filter(e=>e.starts_at.toLocaleDateString("en-US",{timeZone:"America/New_York"})===event.starts_at.toLocaleDateString("en-US",{timeZone:"America/New_York"}));
  await db.collection("event_context").updateOne({_id:gameId},{$set:{observed_at:observed,event,
    published_same_day_listings:sameDay,calendar_sources:[arena,theater],theater_next_listed:shows[0] ?? null,
    calendar_coverage:"Upcoming listings shown on each venue page. Earlier or unlisted shows can be absent.",
    confirmed_theater_overlap:null,current_box_score:boxScores[0],historical_box_scores:boxScores.slice(1),
    ticket_checkpoints:await slots.find({event_id:g.event_id},{projection:{_id:0}}).sort({due_at:1}).toArray(),
    latest_ticket_observation:snap}},{upsert:true});
  console.log("Saved MSG context,",entries.length,"published events,",boxScores.length-1,"historical box scores; ticket page HTTP",ticketStatus);
}
try {await collect();} finally {await mongo.close();}
