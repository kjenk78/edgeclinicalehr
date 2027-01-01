// Text messages through Twilio or SignalWire Compatibility REST API (no third-party packages).
// Configure on the Cloud Run service (never in the browser):
//   TWILIO_ACCOUNT_SID   (AC...)
//   TWILIO_AUTH_TOKEN    or TWILIO_API_KEY_SID + TWILIO_API_KEY_SECRET
//   TWILIO_MESSAGING_SERVICE_SID (MG..., preferred)  or  TWILIO_FROM (+1XXXXXXXXXX)
// Twilio handles STOP / HELP replies automatically for registered numbers.
const env = k => String(process.env[k] || "").trim();
import { createHash, createHmac, timingSafeEqual, randomUUID } from "node:crypto";
import { telnyxConfig, readTelnyx, postTelnyx } from "./telnyx.mjs";
import { store } from "./store.mjs";
// SIGNALWIRE_CLINIC_ID set to this means the number belongs to APRN Edge Inc. itself: staff
// sign-in codes only. No clinic matches it, so no patient can be texted from it.
export const COMPANY_LINE = "org-admins";
export const COMPANY_HELP = "EdgeClinical EHR (APRN Edge Inc.): For help with sign-in codes, email support@edgeclinicalehr.com. Message frequency varies. Msg & data rates may apply. Reply STOP to opt out.";
const MOCK = env("EDGE_SMS") === "mock"; // local testing only
export const smsOutbox = [];

function twilioConfigured() {
  if (MOCK) return true;
  const auth = env("TWILIO_AUTH_TOKEN") || (env("TWILIO_API_KEY_SID") && env("TWILIO_API_KEY_SECRET"));
  return !!(env("TWILIO_ACCOUNT_SID") && auth && (env("TWILIO_MESSAGING_SERVICE_SID") || env("TWILIO_FROM")));
}

function twilioSender() {
  if (MOCK) return { mode: "test", from: "mock" };
  const ms = env("TWILIO_MESSAGING_SERVICE_SID"), from = env("TWILIO_FROM");
  return ms ? { mode: "Messaging Service", from: ms.slice(0, 4) + "\u2026" + ms.slice(-4) } : from ? { mode: "Phone number", from: from.replace(/\d(?=\d{4})/g, "\u2022") } : { mode: "", from: "" };
}

// US-centric normalization to E.164. Returns "" when the number can't be used.
export function e164(phone) {
  const raw = String(phone || "").trim();
  if (/^\+[1-9]\d{7,14}$/.test(raw.replace(/[\s().-]/g, ""))) return raw.replace(/[\s().-]/g, "");
  const d = raw.replace(/\D/g, "");
  if (d.length === 10) return "+1" + d;
  if (d.length === 11 && d[0] === "1") return "+" + d;
  return "";
}
export const last4 = to => "\u2022\u2022\u2022" + String(to).slice(-4);

// SignalWire is explicitly scoped to one clinic for the initial rollout.
// A configured pilot may ONLY send the fixed test message to a designated staff phone.
export function signalwireConfig(clinic) {
  if (MOCK || !clinic || clinic !== env("SIGNALWIRE_CLINIC_ID")) return null;
  const host = env("SIGNALWIRE_SPACE").toLowerCase(), project = env("SIGNALWIRE_PROJECT_ID"),
    token = env("SIGNALWIRE_API_TOKEN"), signingKey = env("SIGNALWIRE_SIGNING_KEY"),
    from = e164(env("SIGNALWIRE_FROM")), testTo = e164(env("SIGNALWIRE_TEST_TO")),
    live = env("SIGNALWIRE_MODE") === "live", approved = env("SIGNALWIRE_LIVE_APPROVED") === "true";
  const url = "https://edgeclinicalehr.com/api/sms/signalwire/inbound";
  const statusUrl = "https://edgeclinicalehr.com/api/sms/signalwire/delivery";
  const brand = env("SIGNALWIRE_BRAND"), helpPhone = e164(env("SIGNALWIRE_HELP_PHONE"));
  const liveReady = /^[a-zA-Z0-9][a-zA-Z0-9 .&'-]{1,39}$/.test(brand) && (clinic === COMPANY_LINE || /^\+1[2-9]\d{9}$/.test(helpPhone));
  const retainReplies = live && approved && env("SIGNALWIRE_REPLY_BODY_APPROVED") === "true";
  const ready = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.signalwire\.com$/.test(host)
    && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(project) && !!token
    && /^\+1[2-9]\d{9}$/.test(from) && !!signingKey;
  return { host, project, token, signingKey, from, testTo, live, approved, ready, liveReady, brand, helpPhone, retainReplies, url, statusUrl, clinic };
}
export function messagingConfig(clinic) {
  return telnyxConfig(clinic) || signalwireConfig(clinic);
}
export function smsConfigured(clinic, test = false) {
  const tx=telnyxConfig(clinic,test);
  if(tx)return !!(tx.ready && (test ? tx.testTo : tx.live && tx.approved && tx.liveReady));
  const sw = signalwireConfig(clinic);
  if (sw && (test || sw.live)) return !!(sw.ready && (test ? sw.testTo : sw.approved && sw.liveReady));
  return twilioConfigured();
}
export function smsAnyConfigured() {
  return smsConfigured(env("TELNYX_CLINIC_ID")) || twilioConfigured() || smsConfigured(env("SIGNALWIRE_CLINIC_ID"));
}
export function smsSender(clinic) {
  const base=primarySender(clinic);
  if(!telnyxConfig(clinic,true)?.staffOnly)return base;
  return {...base,telnyxStaffOnly:true,testConfigured:smsConfigured(clinic,true)};
}
function primarySender(clinic) {
  const tx=telnyxConfig(clinic);
  if(tx)return {provider:"Telnyx",mode:smsConfigured(clinic)?"Live":tx.live?"Approval pending":"Pilot",
    pilot:!tx.live,from:tx.from?last4(tx.from):"",replyBodies:tx.retainReplies,
    liveReady:smsConfigured(clinic),testConfigured:smsConfigured(clinic,true),telnyxConfigured:tx.ready};
  const sw = signalwireConfig(clinic);
  if (!sw) return { ...twilioSender(), provider: MOCK ? "Mock" : "Twilio", testConfigured: twilioConfigured() };
  return { ...(sw.live ? { mode: sw.approved ? "Live" : "Approval pending", from: last4(sw.from) } : twilioSender()),
    provider: sw.live ? "SignalWire" : "Twilio", pilot: !sw.live, signalwireConfigured: !!sw.ready,
    signalwireFrom: sw.from ? last4(sw.from) : "", replyBodies: sw.retainReplies, liveReady: !!(sw.ready && sw.liveReady && sw.live && sw.approved), testConfigured: !!(sw.ready && sw.testTo) };
}
export const smsContactId = (clinic, num) => createHash("sha256").update(clinic + "|" + e164(num)).digest("hex");
const eventId = (project,sid) => createHash("sha256").update(project+"|"+sid).digest("hex");
export async function smsSuppressed(clinic, number) {
  if (!clinic || !e164(number)) return false;
  const contact = smsContactId(clinic,number);
  // Legacy suppressions are deliberately not cleared automatically.
  if (await store.get("smsSuppressions", contact)) return true;
  const events = await store.query("smsInboundEvents",[["contact",contact],["hold","true"]]);
  for (const e of events) if (!await store.get("smsResumes",e._id)) return true;
  return false;
}
// Immutable callback/event writes: provider retries don't duplicate records or
// restart a previously reviewed event. A genuinely new reply creates a new hold.
async function createOnce(coll,id,fields,extra=[]) {
  try { await store.commit([{coll,id,fields,createOnly:true},...extra]); return true; }
  catch (e) { if (await store.get(coll,id)) return false; throw e; }
}

// Compatibility webhooks use the configured canonical URL and sorted form fields;
// never trust caller-supplied Host/X-Forwarded-* or accept an unsigned request.
export function verifySignalwireForm(config, signature, raw) {
  if (!config?.ready || typeof signature !== "string" || signature.length > 128) return null;
  const form = new URLSearchParams(raw), fields = Object.create(null);
  for (const [k,v] of form) {
    if (Object.hasOwn(fields,k) || !/^[A-Za-z0-9_]+$/.test(k)) return null;
    fields[k] = v;
  }
  const data = config.url + Object.keys(fields).sort().map(k=>k+fields[k]).join("");
  const expected = createHmac("sha1",config.signingKey).update(data).digest("base64");
  const supplied = Buffer.from(signature), want = Buffer.from(expected);
  return supplied.length === want.length && timingSafeEqual(supplied,want) ? fields : null;
}
const validSid = sid => /^[A-Z0-9-]{10,100}$/i.test(sid||"");
const xmlEscape = t => String(t).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&apos;"}[c]));
export async function signalwireInbound(signature, raw) {
  const sw = signalwireConfig(env("SIGNALWIRE_CLINIC_ID"));
  const f = verifySignalwireForm(sw, signature, raw);
  if (!f || f.AccountSid !== sw.project || e164(f.To) !== sw.from || !e164(f.From) || !validSid(f.MessageSid||f.SmsSid))
    throw Object.assign(new Error("Invalid messaging callback."),{status:403});
  return recordInbound(sw,f,"SignalWire");
}

export async function telnyxCallback(headers,raw) {
  const {c,reply,sid,status,error}=readTelnyx(headers,raw);
  if(reply) return recordInbound(c,reply,"Telnyx");
  await createOnce("smsDeliveryEvents",eventId("telnyx:"+c.project,sid)+"-"+status,{
    clinic:c.clinic,sid,status,at:new Date().toISOString(),error
  });
}
async function recordInbound(sw,f,provider) {
  const from=e164(f.From), keyword=String(f.Body||"").trim().toUpperCase();
  const stop=/^(STOP|STOPALL|UNSUBSCRIBE|CANCEL|END|QUIT|REVOKE|OPT OUT|OPTOUT)\b/.test(keyword);
  const help=keyword==="HELP"||keyword==="INFO";
  const kind=stop?"opt-out":help?"help requested":/^(START|UNSTOP)$/.test(keyword)?"re-consent requested":"reply needs review";
  const event=eventId(provider==="Telnyx"?"telnyx:"+sw.project:sw.project,f.MessageSid||f.SmsSid),at=new Date().toISOString();
  const item={id:(provider==="Telnyx"?"tx-":"sw-")+event,clinic:sw.clinic,patient:"",kind,to:last4(from),at,status:stop?"opted out":"review",provider};
  const clinic=await store.get("records","clinics__"+sw.clinic);
  const company=sw.clinic===COMPANY_LINE;
  const active=company || clinic && JSON.parse(clinic.data).access?.status!=="Suspended";
  // Only a separately privacy-approved live inbox retains text. Media is never
  // downloaded; all replies (other than HELP/INFO) put texting on hold.
  const created=await createOnce("smsInboundEvents",event,{
    clinic:sw.clinic,contact:smsContactId(sw.clinic,from),masked:last4(from),kind,at,hold:String(!help),
    body:active&&sw.retainReplies?String(f.Body||"").slice(0,1600):"",
    hasMedia:String(Number(f.NumMedia||0)>0)
  },[{coll:"records",id:"smsLog__"+item.id,fields:{coll:"smsLog",rid:item.id,clinic:sw.clinic,patient:"",data:JSON.stringify(item),updatedAt:at,updatedBy:"sms"}}]);
  // Carrier handles exact STOP/UNSTOP confirmations; don't send another SMS.
  // HELP uses an administrative contact only and never contains patient data.
  if(provider==="SignalWire" && created && help && active && sw.liveReady && ((sw.live&&sw.approved)||from===sw.testTo))
    return "<Response><Message>"+xmlEscape(company?COMPANY_HELP:sw.brand+": For assistance call "+sw.helpPhone+". Texts are not monitored for emergencies. Reply STOP to opt out.")+"</Message></Response>";
  return "<Response></Response>";
}

export async function signalwireDelivery(signature,raw) {
  const sw=signalwireConfig(env("SIGNALWIRE_CLINIC_ID"));
  const f=sw&&verifySignalwireForm({...sw,url:sw.statusUrl},signature,raw);
  const sid=f?.MessageSid||f?.SmsSid,status=f?.MessageStatus||f?.SmsStatus;
  if(!f||f.AccountSid!==sw.project||e164(f.From)!==sw.from||!e164(f.To)||!validSid(sid)||
      !["accepted","queued","sending","sent","delivered","undelivered","failed","canceled","cancelled","receiving","received"].includes(status))
    throw Object.assign(new Error("Invalid messaging callback."),{status:403});
  if(["receiving","received"].includes(status))return "";
  // Never retain the callback body, recipient number or links.
  await createOnce("smsDeliveryEvents",eventId(sw.project,sid)+"-"+status,{
    clinic:sw.clinic,sid,status,at:new Date().toISOString(),error:String(f.ErrorCode||"").replace(/[^0-9]/g,"").slice(0,12)
  });
  return "";
}
export async function signalwireStatusFor(clinic,sid) {
  if(!validSid(sid))return null;
  const events=await store.query("smsDeliveryEvents",[["clinic",clinic],["sid",sid]]);
  // Out-of-order callbacks must not regress final states. Conflicting terminal
  // reports are surfaced for provider verification, not silently interpreted.
  const final=events.filter(x=>["delivered","undelivered","failed","canceled","cancelled"].includes(x.status));
  if(new Set(final.map(x=>x.status)).size>1)return {status:"verify with carrier",error:""};
  const rank=["accepted","queued","sending","sent","unconfirmed"];
  return final[0]||events.sort((a,b)=>rank.indexOf(b.status)-rank.indexOf(a.status))[0]||null;
}

const TEST_TEXT = "EdgeClinical EHR: connection test only. No patient information. Reply STOP to opt out.";
export async function sendSms(to, body, {clinic="", test=false}={}) {
  const num = e164(to);
  if (!num) throw Object.assign(new Error("Not a valid mobile number."), { code: "invalid_number" });
  const text = String(body || "").slice(0, 640);
  if (MOCK) { smsOutbox.push({ to: num, body: text }); return { sid: "SMmock" + smsOutbox.length, status: "queued", to: num }; }
  if (await smsSuppressed(clinic,num)) throw Object.assign(new Error("This number has opted out or has a reply awaiting clinic review."),{code:"opted_out"});
  const tx=telnyxConfig(clinic,test);
  if(tx) {
    if(!smsConfigured(clinic,test)||!/^\+1[2-9]\d{9}$/.test(num)) throw Object.assign(new Error("Telnyx is not ready for this destination."),{code:"not_configured"});
    if(test && num!==tx.testTo) throw Object.assign(new Error("Use the designated staff test phone."),{code:"test_recipient"});
    return postTelnyx(tx,num,test?TEST_TEXT:text);
  }
  const sw = signalwireConfig(clinic);
  if (sw && (test || sw.live)) {
    if (!smsConfigured(clinic,test)) throw Object.assign(new Error("SignalWire is not ready for this clinic."),{code:"not_configured"});
    if (test && num !== sw.testTo) throw Object.assign(new Error("Use the designated staff test phone."),{code:"test_recipient"});
    const form = new URLSearchParams({To:num,From:sw.from,Body:test?TEST_TEXT:text,StatusCallback:sw.statusUrl});
    let res;
    try {res=await fetch("https://"+sw.host+"/api/laml/2010-04-01/Accounts/"+encodeURIComponent(sw.project)+"/Messages",{
      method:"POST",redirect:"error",signal:AbortSignal.timeout(15000),
      headers:{Authorization:"Basic "+Buffer.from(sw.project+":"+sw.token).toString("base64"),"Content-Type":"application/x-www-form-urlencoded"},body:form
    })}catch{throw Object.assign(new Error("SignalWire connection failed. Check provider logs before retrying."),{code:"connection_failed"})}
    const j=await res.json().catch(()=>({}));
    if(String(j.code||j.error_code)==="21610") {
      await createOnce("smsInboundEvents",eventId(sw.project,randomUUID()),{clinic,contact:smsContactId(clinic,num),masked:last4(num),kind:"carrier opt-out",at:new Date().toISOString(),hold:"true",body:"",hasMedia:"false"});
    }
    if(!res.ok || !j.sid || ["failed","undelivered"].includes(j.status)) throw Object.assign(new Error("SignalWire did not accept the message. Check registration and the provider log."),{code:String(j.code||j.error_code||res.status).replace(/[^0-9]/g,"").slice(0,12)||"provider_error"});
    return {sid:String(j.sid),status:String(j.status||"queued"),to:num,provider:"SignalWire"};
  }
  if (!twilioConfigured()) throw Object.assign(new Error("Text messaging isn't connected yet."), { code: "not_configured" });
  const sid = env("TWILIO_ACCOUNT_SID");
  const user = env("TWILIO_API_KEY_SID") || sid, pass = env("TWILIO_API_KEY_SID") ? env("TWILIO_API_KEY_SECRET") : env("TWILIO_AUTH_TOKEN");
  const form = new URLSearchParams({ To: num, Body: text });
  if (env("TWILIO_MESSAGING_SERVICE_SID")) form.set("MessagingServiceSid", env("TWILIO_MESSAGING_SERVICE_SID")); else form.set("From", env("TWILIO_FROM"));
  const res = await fetch("https://api.twilio.com/2010-04-01/Accounts/" + encodeURIComponent(sid) + "/Messages.json", {
    method: "POST",
    headers: { Authorization: "Basic " + Buffer.from(user + ":" + pass).toString("base64"), "Content-Type": "application/x-www-form-urlencoded" },
    body: form
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(j.message || "Twilio error " + res.status), { code: String(j.code || res.status) });
  return { sid: j.sid, status: j.status, to: num };
}
