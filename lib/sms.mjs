// SMS Gateway for Android: server-only, clinic-scoped, opt-in reminders.
// Never sends clinical content, patient names, or signing tokens.
import crypto from "node:crypto";
import { store } from "./store.mjs";
import { HttpError } from "./api.mjs";

const roles = new Set(["Subadministrator", "Clinician", "Supervisor", "Nurse", "Front desk"]);
const allowedStatus = new Set(["Scheduled", "Confirmed"]);
const hash = (...parts) => crypto.createHash("sha256").update(JSON.stringify(parts)).digest("hex");
const nowIso = () => new Date().toISOString();
const fail = (status, message) => { throw new HttpError(status, message); };
const put = (coll, id, fields) => store.commit([{ coll, id, fields }]);
const idValid = s => typeof s === "string" && /^[a-zA-Z0-9_-]{1,100}$/.test(s);
const configDefaults = { mode: "disabled", hours24: true, hours2: false, forms: false };
const check = (me, clinic, settings = false) => {
  if (!idValid(clinic) || !me || !(me.kind === "admin" || (me.kind === "staff" && me.clinic === clinic && roles.has(me.role)))) fail(403, "SMS access is not permitted.");
  if (settings && !(me.kind === "admin" || me.kind === "staff" && me.role === "Subadministrator")) fail(403, "Only clinic administrators can manage SMS settings.");
};
async function record(coll, id, clinic) {
  if (!idValid(id)) return null;
  const doc = await store.get("records", coll + "__" + id);
  return doc && doc.coll === coll && (!clinic || doc.clinic === clinic) ? JSON.parse(doc.data) : null;
}
async function rows(coll, clinic) {
  return (await store.query("records", [["coll", coll], ["clinic", clinic]])).map(d => JSON.parse(d.data));
}
async function activeClinic(clinic) {
  const c = await record("clinics", clinic, clinic);
  if (!c || c.access?.status === "Suspended") fail(403, "Clinic is unavailable.");
  return c;
}
function gateway(clinic) {
  // Deployment operator provisions credentials via Secret Manager. Never accept a URL
  // or credentials through an EHR API, and reject HTTP and credential-bearing URLs.
  try {
    const all = JSON.parse(process.env.SMS_GATEWAYS_JSON || "{}");
    const g = Object.hasOwn(all, clinic) ? all[clinic] : null;
    if (!g || !g.url || !g.username || !g.password || !g.deviceId || !g.webhookSecret || g.webhookSecret.length < 16) return null;
    const url = new URL(g.url);
    if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash || !/\/3rdparty\/v1\/?$/.test(url.pathname)) return null;
    // Never use the public shared relay for live patient reminders; provision private infrastructure.
    if (url.hostname === "api.sms-gate.app" || url.hostname.endsWith(".sms-gate.app")) return null;
    if (Object.entries(all).some(([k,v]) => k !== clinic && v?.deviceId === g.deviceId)) return null;
    return { ...g, url: url.href.replace(/\/$/, "") };
  } catch { return null; }
}
async function getConfig(clinic) {
  const r = await store.get("smsSettings", clinic);
  if (!r) return { ...configDefaults };
  return { mode: ["disabled","test","live"].includes(r.mode) ? r.mode : "disabled", hours24: r.hours24 === "true", hours2: r.hours2 === "true", forms: r.forms === "true" };
}
export function normalizePhone(input) {
  let n = String(input || "").trim().replace(/[().\s-]/g, "");
  if (/^[2-9]\d{9}$/.test(n)) n = "+1" + n;
  else if (/^1[2-9]\d{9}$/.test(n)) n = "+" + n;
  return /^\+[1-9]\d{7,14}$/.test(n) ? n : "";
}
function comparable(a,b) {
  const x = Buffer.from(String(a || "")), y = Buffer.from(String(b || ""));
  return x.length === y.length && crypto.timingSafeEqual(x,y);
}
export function cronAllowed(req) { return !!process.env.SMS_CRON_KEY && comparable(req.headers["x-cron-key"], process.env.SMS_CRON_KEY); }
function localParts(date, timezone) {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year:"numeric", month:"2-digit", day:"2-digit", hour:"2-digit", minute:"2-digit", hourCycle:"h23" }).formatToParts(date);
  const p = Object.fromEntries(parts.map(({type,value})=>[type,value]));
  return { date: p.year+"-"+p.month+"-"+p.day, time: p.hour+":"+p.minute };
}
export function appointmentInstant(appt, tz) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(appt.date) || !/^\d{2}:\d{2}$/.test(appt.time) || !tz) return NaN;
  const base = Date.parse(appt.date+"T"+appt.time+":00Z");
  if (!Number.isFinite(base)) return NaN;
  try {
    // Consider offsets on both sides of DST changes; reject ambiguous/nonexistent times.
    const candidates = new Set();
    for (const sample of [base-864e5,base,base+864e5]) {
      const p = localParts(new Date(sample),tz);
      const offset = Date.parse(p.date+"T"+p.time+":00Z")-sample;
      const value=base-offset, hit=localParts(new Date(value),tz);
      if (hit.date===appt.date && hit.time===appt.time) candidates.add(value);
    }
    return candidates.size===1 ? [...candidates][0] : NaN;
  } catch { return NaN; }
}
export function appointmentText(a) {
  const [y,m,d] = a.date.split("-"), [h,min]=a.time.split(":").map(Number);
  return `Reminder: your appointment is ${m}/${d}/${y} at ${h%12||12}:${String(min).padStart(2,"0")} ${h>=12?"PM":"AM"} (clinic local time). Call your clinic with questions. Reply STOP to opt out.`;
}
const formText = "Reminder: please complete your outstanding forms using the secure link already sent or your patient portal. Call your clinic for help. Reply STOP to opt out.";
async function consentStatus(clinic,p) {
  const phone=normalizePhone(p.phone), c=await store.get("smsConsents",hash(clinic,p.id));
  const block=phone ? (await store.query("smsOptOutEvents",[["phoneKey",hash(clinic,phone)]])).sort((a,b)=>b.at.localeCompare(a.at))[0] : null;
  return { phone, enabled: !!(phone && c?.enabled==="true" && c.phone===phone && (!block || c.at>block.at)), at:c?.at||"", optedOut:!!block && (!c || c.at<=block.at) };
}
async function changeConsent(me,clinic,p,body) {
  if (typeof body.enabled!=="boolean") fail(400,"Select opt-in or opt-out.");
  const phone=normalizePhone(p.phone);
  if (body.enabled && (!phone || body.confirmed!==true)) fail(400,"Verify the mobile number and document the patient's explicit permission first.");
  const at=nowIso();
  const fields={clinic,patient:p.id,phone,enabled:String(body.enabled),at,by:me.uid};
  await store.commit([{coll:"smsConsents",id:hash(clinic,p.id),fields},{coll:"smsConsentEvents",id:crypto.randomUUID(),fields}]);
  return consentStatus(clinic,p);
}
async function gatewayCall(g,path,method="GET",payload) {
  const resp=await fetch(g.url+path,{
    method,headers:{Authorization:"Basic "+Buffer.from(g.username+":"+g.password).toString("base64"),"Content-Type":"application/json"},
    body:payload?JSON.stringify(payload):undefined,redirect:"error",signal:AbortSignal.timeout(10000)
  });
  if (!resp.ok) throw new Error("Gateway request unsuccessful ("+resp.status+").");
  return await resp.json();
}
async function formsDue(clinic,p) {
  const requests=await rows("signRequests",clinic);
  const pending=requests.some(r=>r.patient===p.id && r.status==="Pending");
  const recent=(p.intakes||[]).at(-1);
  const history=!recent||!Number.isFinite(Date.parse(recent.at))||Date.now()-Date.parse(recent.at)>365*864e5;
  const sent=await store.get("packetReminders",p.id);
  // Only remind patients who already have a route to the packet or pending forms.
  return (pending||history) && (sent?.clinic===clinic || (p.portalAccess?.status==="Enabled" && pending));
}
async function sendReminder({clinic,cfg,p,a,kind,key,actor,now=Date.now()}) {
  const id=hash(clinic,key).slice(0,32);
  const g=gateway(clinic);
  if (cfg.mode==="disabled") return {status:"Disabled"};
  if (cfg.mode==="live" && !g) return {status:"Not connected"};
  const consent=await consentStatus(clinic,p);
  if (!consent.enabled) return {status:"No SMS consent"};
  // Avoid sending appointment information to a number shared by multiple charts.
  if ((await rows("patients",clinic)).filter(x=>normalizePhone(x.phone)===consent.phone).length!==1) return {status:"Shared phone — review manually"};
  const message=kind==="forms"?formText:appointmentText(a);
  const fields={clinic,patient:p.id,appointment:a.id,kind,direction:"out",at:nowIso(),by:actor,status:cfg.mode==="test"?"Simulated":"Submitting"};
  if (!await store.create("smsLog",id,fields)) return {status:"Already queued"};
  if (cfg.mode==="test") return {status:"Simulated"};
  // Recheck current state immediately before an external side effect. Uncertain
  // submissions are intentionally not retried automatically (duplicate safety).
  let status="Needs review";
  try {
    const currentClinic=await activeClinic(clinic), current=await record("patients",p.id,clinic), visit=await record("appointments",a.id,clinic);
    if (!current||!visit||visit.patient!==p.id||visit.date!==a.date||visit.time!==a.time||!allowedStatus.has(visit.status)||
        appointmentInstant(visit,currentClinic.scheduling?.timezone)<=now || !Number.isFinite(appointmentInstant(visit,currentClinic.scheduling?.timezone))||
        (await getConfig(clinic)).mode!=="live"||!(await consentStatus(clinic,current)).enabled||
        normalizePhone(current.phone)!==consent.phone||(kind==="forms"&&!await formsDue(clinic,current))) status="Skipped — changed";
    else {
      const ttl=Math.min(900,Math.max(1,Math.floor((appointmentInstant(visit,currentClinic.scheduling?.timezone)-now)/1000)));
      await gatewayCall(g,"/messages","POST",{id,deviceId:g.deviceId,phoneNumbers:[consent.phone],textMessage:{text:message},ttl,withDeliveryReport:true});
      status="Accepted by gateway";
    }
  } catch { status="Needs review"; }
  // A fast signed webhook can report delivery before the response arrives.
  const latest=await store.get("smsLog",id);
  if (latest?.status==="Submitting") await put("smsLog",id,{...fields,status});
  return {status:latest?.status==="Submitting"?status:latest?.status||status};
}
export async function smsApi(me, path, method, query, body) {
  const clinic=String(method==="GET"?query.get("clinic")||"":body?.clinic||"");
  check(me,clinic,path==="settings"&&method==="POST"||path==="connection");
  const c=await activeClinic(clinic);
  if(path==="settings" && method==="GET") {
    return {config:await getConfig(clinic),connected:!!gateway(clinic),canConfigure:me.kind==="admin"||me.role==="Subadministrator"};
  }
  if(path==="settings" && method==="POST") {
    const mode=body.mode;
    if (!["disabled","test","live"].includes(mode)||["hours24","hours2","forms"].some(k=>typeof body[k]!=="boolean")) fail(400,"Invalid SMS settings.");
    if(mode==="live"&&(!gateway(clinic)||!process.env.SMS_CRON_KEY||body.acknowledged!==true)) fail(400,"Provision a private gateway and scheduler, then confirm clinic approval before enabling live SMS.");
    await put("smsSettings",clinic,{clinic,mode,hours24:body.hours24,hours2:body.hours2,forms:body.forms,at:nowIso(),by:me.uid});
    return {config:await getConfig(clinic)};
  }
  if(path==="connection" && method==="POST") {
    const g=gateway(clinic);
    if(!g) fail(400,"A private gateway has not been provisioned.");
    try {
      const devices=await gatewayCall(g,"/devices");
      const found=Array.isArray(devices)&&devices.find(d=>d.id===g.deviceId);
      return {reachable:!!found,lastSeen:found?.lastSeen||""};
    } catch { fail(502,"Unable to verify the configured gateway."); }
  }
  if(path==="patients" && method==="GET") {
    const p=await record("patients",query.get("patient"),clinic);
    if (!p) fail(404,"Patient not found.");
    const appointments=(await rows("appointments",clinic)).filter(a=>a.patient===p.id&&allowedStatus.has(a.status)&&appointmentInstant(a,c.scheduling?.timezone)>Date.now()).sort((a,b)=>(a.date+a.time).localeCompare(b.date+b.time));
    return {consent:await consentStatus(clinic,p),appointments:appointments.map(({id,date,time})=>({id,date,time})),formsDue:await formsDue(clinic,p)};
  }
  if(path==="consent" && method==="POST") {
    const p=await record("patients",body.patient,clinic);
    if(!p) fail(404,"Patient not found.");
    return changeConsent(me,clinic,p,body);
  }
  if(path==="send" && method==="POST") {
    const p=await record("patients",body.patient,clinic), a=await record("appointments",body.appointment,clinic);
    if(!p||!a||a.patient!==p.id||!allowedStatus.has(a.status)||!(appointmentInstant(a,c.scheduling?.timezone)>Date.now())) fail(400,"Choose an upcoming appointment.");
    if(!["appointment","forms"].includes(body.kind)) fail(400,"Choose a reminder template.");
    if(body.kind==="forms"&&!await formsDue(clinic,p)) fail(400,"No outstanding forms with an available completion route were found.");
    const cfg=await getConfig(clinic);
    const day=localParts(new Date(),c.scheduling.timezone).date;
    return sendReminder({clinic,cfg,p,a,kind:body.kind,key:[cfg.mode,"manual",p.id,a.id,a.date,a.time,body.kind,day],actor:me.uid});
  }
  if(path==="log" && method==="GET") {
    const logs=await store.query("smsLog",[["clinic",clinic]]);
    const patient=query.get("patient");
    if(patient&&!await record("patients",patient,clinic)) fail(404,"Patient not found.");
    // Separate inbox; do not load messages into ordinary patient portal data.
    return {entries:logs.filter(l=>!patient||l.patient===patient).sort((a,b)=>b.at.localeCompare(a.at)).slice(0,100).map(l=>({id:l._id,patient:l.patient||"",appointment:l.appointment||"",at:l.at,kind:l.kind,direction:l.direction,status:l.status,text:l.text||"",sender:l.sender||""}))};
  }
  fail(404,"Not found.");
}
export async function sweepSms(now=Date.now()) {
  const summary={attempted:0,accepted:0,simulated:0,skipped:0,errors:0};
  for(const { _id:clinic } of await store.query("smsSettings")) {
    try {
      const cfg=await getConfig(clinic);
      if(cfg.mode==="disabled"||cfg.mode==="live"&&!gateway(clinic)) continue;
      const c=await activeClinic(clinic);
      if(!c.scheduling?.timezone) continue;
      const local=localParts(new Date(now),c.scheduling.timezone);
      const appts=await rows("appointments",clinic);
      for(const a of appts) {
        if(!allowedStatus.has(a.status)) continue;
        const when=appointmentInstant(a,c.scheduling.timezone), mins=(when-now)/60000;
        if(!(mins>0)) continue;
        const due=[];
        if(cfg.hours24&&mins<=1440&&mins>1350) due.push(["appointment","24h"]);
        if(cfg.hours2&&mins<=120&&mins>60) due.push(["appointment","2h"]);
        // A single incomplete-form reminder 2–3 days before this appointment.
        if(cfg.forms&&mins<=4320&&mins>2880&&local.time>="09:00"&&local.time<"17:00") due.push(["forms","72h"]);
        if(!due.length) continue;
        try {
          const p=await record("patients",a.patient,clinic);
          if(!p) continue;
          for(const [kind,slot] of due) {
            if(kind==="forms"&&!await formsDue(clinic,p)) continue;
            summary.attempted++;
            const r=await sendReminder({clinic,cfg,p,a,kind,key:[cfg.mode,"automatic",a.id,a.date,a.time,slot],actor:"scheduler",now});
            if(r.status==="Accepted by gateway") summary.accepted++;
            else if(r.status==="Simulated") summary.simulated++;
            else summary.skipped++;
          }
        } catch { summary.errors++; }
      }
    } catch { summary.errors++; }
  }
  return summary;
}
export async function smsWebhook(clinic,headers,raw) {
  const g=idValid(clinic)&&gateway(clinic);
  if(!g||!/^\d{10}$/.test(String(headers["x-timestamp"]||""))) fail(403,"Invalid webhook.");
  const ts=String(headers["x-timestamp"]);
  if(Math.abs(Date.now()/1000-Number(ts))>300) fail(403,"Expired webhook.");
  const signature=crypto.createHmac("sha256",g.webhookSecret).update(raw).update(ts).digest("hex");
  if(!comparable(signature,headers["x-signature"])) fail(403,"Invalid webhook.");
  let body;
  try {body=JSON.parse(raw.toString("utf8"));} catch {fail(400,"Invalid payload.");}
  if(body.deviceId!==g.deviceId||!idValid(body.id)) fail(403,"Unknown device or event.");
  const data=body.payload||{};
  if(body.event==="sms:received") {
    const sender=normalizePhone(data.sender), text=String(data.message||"").slice(0,3000);
    if(!sender) return {ok:true};
    const optout=/^(STOP|STOPALL|UNSUBSCRIBE|CANCEL|END|QUIT|REVOKE|OPT OUT|OPT-OUT)$/i.test(text.trim());
    const eventId=hash(clinic,body.deviceId,data.messageId||body.id);
    if(optout) {
      // Update STOP first; replaying an event cannot undo an opt-out. Preserve its
      // original timestamp so replay cannot revoke a newly documented opt-in.
      await store.create("smsOptOutEvents",eventId,{clinic,phoneKey:hash(clinic,sender),at:nowIso(),by:"gateway"});
    }
    // Continue processing STOP even when sending is disabled or clinic is suspended.
    const cfg=await getConfig(clinic);
    if(cfg.mode!=="live") return {ok:true};
    try {await activeClinic(clinic);} catch {return {ok:true};}
    const matches=(await rows("patients",clinic)).filter(p=>normalizePhone(p.phone)===sender);
    await store.create("smsLog",eventId,{clinic,patient:matches.length===1?matches[0].id:"",sender,text,direction:"in",kind:optout?"opt-out":"reply",status:optout?"Opted out":"Review needed",at:nowIso()});
  } else if(["sms:sent","sms:delivered","sms:failed","sms:cancelled"].includes(body.event)) {
    const id=String(data.messageId||"");
    if(!/^[a-f0-9]{32}$/.test(id)) return {ok:true};
    const row=await store.get("smsLog",id);
    if(!row||row.clinic!==clinic||row.direction!=="out"||row.status==="Simulated") return {ok:true};
    const status={"sms:sent":"Sent by device","sms:delivered":"Delivered","sms:failed":"Failed","sms:cancelled":"Cancelled"}[body.event];
    // Avoid downgrading terminal delivery from a delayed sent callback.
    if(["Delivered","Failed","Cancelled"].includes(row.status)) return {ok:true};
    await put("smsLog",id,{...Object.fromEntries(Object.entries(row).filter(([k])=>k!=="_id")),status});
  }
  return {ok:true};
}
