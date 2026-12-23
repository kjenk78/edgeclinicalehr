// Appointment-scoped reminder dispatch. Called by the authenticated scheduler and post-booking server hooks.
// Durable create-only claims prevent overlapping workers from sending twice.
// A failed/uncertain attempt is retained for staff reconciliation, not retried blindly.
import crypto from "node:crypto";

const HOUR=3600000;
const validStatus=new Set(["Scheduled","Confirmed"]);
function localParts(now,zone) {
  return Object.fromEntries(new Intl.DateTimeFormat("en-CA",{timeZone:zone,year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).formatToParts(new Date(now)).map(p=>[p.type,p.value]));
}
const dateOf=p=>p.year+"-"+p.month+"-"+p.day;
const minutes=p=>Number(p.hour)*60+Number(p.minute);
function utcTime(date,time,zone) {
  if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!/^([01]\d|2[0-3]):[0-5]\d$/.test(time))return NaN;
  const [y,m,d]=date.split("-").map(Number),[h,min]=time.split(":").map(Number);
  const desired=Date.UTC(y,m-1,d,h,min);
  let guess=desired;
  // Offset iteration including DST. Reject nonexistent local times.
  for(let i=0;i<3;i++){
    const p=localParts(guess,zone);
    guess+=desired-Date.UTC(+p.year,+p.month-1,+p.day,+p.hour,+p.minute);
  }
  const p=localParts(guess,zone);
  return dateOf(p)===date&&p.hour+":"+p.minute===time?guess:NaN;
}
export function reminderStage(a,now,clinicZone,sameDayBooking=false) {
  if(!a||a.mode!=="Telehealth"||!validStatus.has(a.status))return null;
  try{
    const start=utcTime(a.date,a.time,clinicZone);
    if(!Number.isFinite(start)||now>=start)return null;
    const local=localParts(now,clinicZone);
    // Immediate same-day booking shares the morning key to prevent duplicate sends.
    if(sameDayBooking)return dateOf(local)===a.date?"morning":null;
    // Morning reminder at 8 AM clinic local time (or 7 AM for early visits).
    const morning=utcTime(a.date,a.time<"09:00"?"07:00":"08:00",clinicZone);
    if(now>=morning)return "morning";
    if(now>=start-24*HOUR&&dateOf(local)!==a.date)return "day-before";
    return null;
  }catch{return null}
}
export function smsQuiet(now,zone){
  try{const m=minutes(localParts(now,zone));return m<8*60||m>=20*60}catch{return true}
}
const key=(a,zone,stage,via)=>crypto.createHash("sha256").update(JSON.stringify([a.clinic,a.id,a.patient,a.date,a.time,zone,stage,via])).digest("hex");
export async function dispatchVisitReminders({store,appointments,lookup,allowed,deliver,now=Date.now(),sameDayBooking=false}) {
  const counts={sent:0,failed:0,skipped:0};
  for(const candidate of appointments){
    // Fresh records at each channel, so a cancellation, reschedule or opt-out between
    // messages is respected. No patient data is returned in scheduler responses.
    for(const via of ["email","text"]){
      const ctx=await lookup(candidate.id);
      if(!ctx||ctx.a.clinic!==candidate.clinic||ctx.a.patient!==candidate.patient)continue;
      const {a,clinicZone,patientZone}=ctx;
      const stage=reminderStage(a,now,clinicZone,sameDayBooking);
      if(!stage||!await allowed(ctx,via)||(via==="text"&&smsQuiet(now,patientZone)))continue;
      const id=key(a,clinicZone,stage,via),fields={appointment:a.id,clinic:a.clinic,patient:a.patient,stage,via,trigger:sameDayBooking?"same-day-booking":"scheduler",date:a.date,time:a.time,claimedAt:new Date(now).toISOString(),status:"claimed"};
      if(await store.get("telehealthReminderAttempts",id)){counts.skipped++;continue}
      try{await store.commit([{coll:"telehealthReminderAttempts",id,fields,createOnly:true}])}
      catch(e){if(await store.get("telehealthReminderAttempts",id)){counts.skipped++;continue}throw e}
      let status="failed";
      try{
        const fresh=await lookup(a.id);
        if(!fresh||key(fresh.a,fresh.clinicZone,stage,via)!==id||reminderStage(fresh.a,now,fresh.clinicZone,sameDayBooking)!==stage||!await allowed(fresh,via)||(via==="text"&&smsQuiet(now,fresh.patientZone))){status="cancelled";continue}
        await deliver(fresh,via,stage);
        status="sent";counts.sent++;
      }catch{counts.failed++}
      finally{await store.commit([{coll:"telehealthReminderAttempts",id,fields:{...fields,status,finishedAt:new Date().toISOString()}}])}
    }
  }
  return counts;
}
