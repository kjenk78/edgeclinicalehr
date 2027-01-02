import { createPublicKey, verify } from "node:crypto";

const env = k => (process.env["TELNYX_"+k] || "").trim();
const uuid = v => typeof v==="string" && /^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/i.test(v);
const phone = v => typeof v==="string" && /^\+1[2-9]\d{9}$/.test(v);
const deny = () => { throw Object.assign(new Error("Invalid Telnyx callback"),{status:403}); };

// With TELNYX_BRAND set to this, the number belongs to EdgeClinical EHR itself. Patient texts then start
// "EdgeClinical EHR for <clinic>:" and go only to patients who agreed to texts from EdgeClinical EHR.
export const COMPANY_BRAND = "EdgeClinical EHR";
export const companyTexts = clinic => { const c=telnyxConfig(clinic); return !!c?.live && c.brand===COMPANY_BRAND; };
// TELNYX_STAFF_CODES=true sends every clinic's sign-in and password reset codes from that number.
export const staffCodeClinic = () => env("STAFF_CODES")==="true" && companyTexts(env("CLINIC_ID")) ? env("CLINIC_ID") : "";

export function telnyxConfig(clinic, staffTest=false) {
  const staffOnly=staffTest && !env("CLINIC_ID") && clinic===env("STAFF_CLINIC_ID");
  if (!clinic || clinic==="org-admins" || (!staffOnly && clinic!==env("CLINIC_ID")) || process.env.EDGE_SMS==="mock") return null;
  const from=env("FROM"), project=env("MESSAGING_PROFILE_ID"), mode=staffOnly?"pilot":env("MODE");
  const testTo=env("TEST_TO"), brand=env("BRAND"), helpPhone=env("HELP_PHONE");
  const live=mode==="live", approved=env("LIVE_APPROVED")==="true";
  const liveReady=phone(helpPhone) && /^[a-zA-Z0-9][a-zA-Z0-9 .&'-]{1,39}$/.test(brand);
  const key=Buffer.from(env("PUBLIC_KEY"),"base64");
  const ready=["pilot","live"].includes(mode) && phone(from) && uuid(project) &&
    key.length===32 && !!env("API_KEY");
  return {staffOnly,clinic,from,project,live,approved,ready,liveReady,brand,helpPhone,
    testTo:phone(testTo)&&testTo!==from?testTo:"",
    retainReplies:ready&&live&&approved&&liveReady&&env("REPLY_BODY_APPROVED")==="true"};
}

export function readTelnyx(headers,raw) {
  const c=telnyxConfig(env("CLINIC_ID")||env("STAFF_CLINIC_ID"),true), ts=headers["telnyx-timestamp"], sig=headers["telnyx-signature-ed25519"];
  if(!c?.ready || !/^\d{10}$/.test(ts) || Math.abs(Date.now()/1000-Number(ts))>300 ||
    !/^[a-zA-Z0-9+/]{86}==$/.test(sig)) deny();
  const key=createPublicKey({format:"jwk",key:{kty:"OKP",crv:"Ed25519",x:Buffer.from(env("PUBLIC_KEY"),"base64").toString("base64url")}});
  if(!verify(null,Buffer.concat([Buffer.from(ts+"|"),raw]),key,Buffer.from(sig,"base64"))) deny();
  let d;
  try {d=JSON.parse(raw.toString("utf8")).data;} catch {deny();}
  const p=d?.payload, inbound=d?.event_type==="message.received";
  if(!uuid(p?.id)||p.messaging_profile_id!==c.project||!Array.isArray(p.to)||p.to.length!==1) deny();
  const src=p.from?.phone_number, dst=p.to[0]?.phone_number;
  if((inbound?dst:src)!==c.from || !phone(inbound?src:dst)) deny();
  if(c.staffOnly && (inbound?src:dst)!==c.testTo)deny();
  if(inbound) {
    if(p.direction!=="inbound")deny();
    return {c,reply:{From:src,Body:typeof p.text==="string"?p.text:"",MessageSid:p.id,NumMedia:p.media?.length||0}};
  }
  if(!["message.sent","message.finalized"].includes(d.event_type)||p.direction!=="outbound")deny();
  const states=new Map([["sent","sent"],["delivered","delivered"],["delivery_failed","undelivered"],
    ["sending_failed","failed"],["failed","failed"],["delivery_unconfirmed","unconfirmed"],["expired","undelivered"]]);
  const status=states.get(p.to[0].status);
  if(!status)deny();
  return {c,sid:p.id,status,error:String(p.errors?.[0]?.code||"").replace(/\D/g,"").slice(0,12)};
}

export async function postTelnyx(c,to,text) {
  let res,data;
  try {
    res=await fetch("https://api.telnyx.com/v2/messages",{
      method:"POST",redirect:"error",signal:AbortSignal.timeout(15000),
      headers:{Authorization:"Bearer "+env("API_KEY"),"Content-Type":"application/json"},
      body:JSON.stringify({messaging_profile_id:c.project,from:c.from,to,text})
    });
    data=(await res.json()).data;
  } catch {
    throw Object.assign(new Error("Telnyx response unavailable. Check provider logs before retrying."),{code:"connection_failed"});
  }
  const status=data?.to?.[0]?.status;
  if(!res.ok||!uuid(data?.id)||!["queued","sending","sent","delivered","accepted"].includes(status))
    throw Object.assign(new Error("Confirm message status in Telnyx before retrying."),{code:"provider_error"});
  return {sid:data.id,status,to,provider:"Telnyx"};
}
