"use strict";
// Connects a note to its appointment when the note was started first, and warns before a patient is charged twice
// for the same day. The server checks and saves each link; see lib/visit-link.mjs.
window.EdgeVisit=(()=>{
const ROLES=["Administrator","Subadministrator","Front desk","Billing","Nurse","Clinician","Supervisor"];
const can=()=>!!window.EDGE_REAL&&!sessionBlocked()&&!external&&ROLES.includes(role);
const day=n=>n.signedBody?.date||n.date,open=a=>!!a&&!["Cancelled","No show","Requested"].includes(a.status);
const taken=(a,except)=>scoped("notes").some(n=>n.id!==except&&!n.masked&&n.appointment===a.id);
const byTime=(a,b)=>String(a.time).localeCompare(String(b.time));
// Appointments a note could belong to, and notes an appointment could belong to: same patient, same day, neither linked.
const apptsFor=n=>!n||n.appointment||n.masked?[]:scoped("appointments").filter(a=>a.patient===n.patient&&a.date===day(n)&&open(a)&&!taken(a,n.id)).sort(byTime);
const notesFor=a=>!open(a)||taken(a)?[]:scoped("notes").filter(n=>!n.masked&&!n.appointment&&n.patient===a.patient&&day(n)===a.date);
const b=(label,cmd,cls="",ic="")=>'<button type="button" class="btn '+cls+'" data-visit="'+esc(cmd)+'">'+(ic?icon(ic,"tiny"):"")+esc(label)+'</button>';
const appt=a=>fmtTime(a.time)+" \u00b7 "+(a.type||"Visit")+(a.provider?" \u00b7 "+a.provider:"");
const note=n=>(n.signedBody?.type||n.type||"Note")+(n.provider?" \u00b7 "+n.provider:"")+" \u00b7 "+(locked(n)?"signed":"not signed yet");
const row=(text,sub,btns)=>'<div class="file-row" style="display:flex;gap:12px;align-items:center;justify-content:space-between"><div><strong style="display:block">'+esc(text)+'</strong><small>'+esc(sub)+'</small></div><div class="heading-actions">'+btns+'</div></div>';
const box=(text,btns)=>'<div class="callout" data-visit-box style="margin-bottom:12px;display:flex;flex-wrap:wrap;gap:8px;align-items:center;justify-content:space-between"><span>'+text+'</span><span class="heading-actions">'+btns+'</span></div>';
const say=t=>{const o=document.querySelector("#modal-root [data-visit-status]");if(o)o.textContent=t;else toast(t)};
const status='<p role="status" aria-live="polite" data-visit-status style="margin:10px 0 0"></p>';

// ---- On an open or signed note ----
function banner(n){
  if(!can()||!n)return "";
  if(n.appointment){const a=n.visitLink?.appointment===n.appointment&&scoped("appointments").find(x=>x.id===n.appointment);return a?box("Linked to the "+esc(appt(a))+" appointment.",a.checkout?"":b("Undo link","unlink:"+n.id,"small")):""}
  const l=apptsFor(n);if(!l.length)return "";
  return box(l.length===1?"This note isn\u2019t linked to the patient\u2019s appointment: <strong>"+esc(appt(l[0]))+"</strong>.":"This note isn\u2019t linked to an appointment. The patient has "+l.length+" that day.",l.length===1?b("Link to appointment","link:"+n.id+":"+l[0].id,"small primary"):b("Link to appointment","pick:"+n.id,"small primary"));
}
function pick(n){const l=apptsFor(n);if(!l.length)return toast("There is no open appointment to link for that day.");modal("Link note to appointment",'<p style="margin:0 0 10px">Choose the appointment this note is for.</p>'+l.map(a=>row(appt(a),a.status,b("Link","link:"+n.id+":"+a.id,"small primary"))).join("")+status)}
// ---- On an appointment ----
function slot(a){const l=can()?notesFor(a):[];return l.length?'<div style="margin-top:12px">'+box("A note for this patient on this day isn\u2019t linked to an appointment.",b("Link note","notes:"+a.id,"small primary"))+'</div>':""}
function chooseNote(a,saved){const l=notesFor(a);if(!l.length)return false;modal(saved?"Link the note already started?":"Link note to appointment",'<p style="margin:0 0 10px">'+(saved?"The appointment is saved. ":"")+esc(name(a.patient))+" already has "+(l.length===1?"a note":l.length+" notes")+" for "+esc(fmtDate(a.date))+" that "+(l.length===1?"isn\u2019t":"aren\u2019t")+" linked to an appointment. Linking keeps checkout and billing together.</p>"+l.map(n=>row(note(n),fmtDate(day(n)),b("Link","link:"+n.id+":"+a.id,"small primary"))).join("")+status);return true}
// After the front desk saves an appointment, look for a note the provider has already started.
async function booked(id){
  if(!can())return;const seen=document.querySelector("#modal-root").innerHTML;
  try{await EdgeSync.flushConfirmed();await EdgeSync.refresh(["notes"])}catch{}
  const a=scoped("appointments").find(x=>x.id===id);if(a&&document.querySelector("#modal-root").innerHTML===seen)chooseNote(a,true);
}

// ---- Starting a note ----
let waiting=null;
// From the chart or New encounter, when the patient is on the schedule today. True when it has asked.
function askAppt(pid){
  const l=can()?scoped("appointments").filter(a=>a.patient===pid&&a.date===today()&&open(a)&&!taken(a)).sort(byTime):[];if(!l.length)return false;waiting=null;
  modal("Is this note for today\u2019s appointment?",'<p style="margin:0 0 10px">'+esc(name(pid))+" is on the schedule today. Starting from the appointment keeps the note, checkout and billing together.</p>"+l.map(a=>row(appt(a),a.status,b("Use this appointment","start:"+a.id,"small primary"))).join("")+'<div style="margin-top:14px">'+b("No, start a separate note","separate:"+pid,"small")+'</div>');return true;
}
// From Start encounter, when the visit's note was already begun without the appointment.
function askNote(a){
  const l=can()?notesFor(a):[];if(!l.length)return false;
  modal("A note was already started",'<p style="margin:0 0 10px">'+esc(name(a.patient))+" already has "+(l.length===1?"a note":l.length+" notes")+" for this day. Continue with "+(l.length===1?"it":"one of them")+" instead of starting a second, blank note.</p>"+l.map(n=>row(note(n),fmtDate(day(n)),b("Link and open","open:"+n.id+":"+a.id,"small primary"))).join("")+'<div style="margin-top:14px">'+b("Start a new note instead","fresh:"+a.id,"small")+'</div>'+status);return true;
}

// ---- Saving a link ----
const drafts=id=>[...(noteDraft?.id===id?[noteDraft]:[]),...clinicalTabs.filter(t=>t.draft?.id===id).map(t=>t.draft)];
let busy=false;
async function save(nid,aid){
  if(busy)return false;busy=true;say("Saving\u2026");
  try{
    const mine=noteDraft?.id===nid&&!locked(noteDraft);
    if(mine&&!scoped("notes").some(n=>n.id===nid)&&page==="composer")autosaveNote(true); // not saved yet: the server needs it first
    else if(mine)try{captured()}catch{}
    await EdgeSync.flushConfirmed();
    const r=await EdgeAuth.api("/api/visit-link",{method:"POST",body:JSON.stringify(aid?{note:nid,appointment:aid}:{note:nid,action:"unlink"})});
    EdgeSync.accept("notes",r.note);if(r.appointment)EdgeSync.accept("appointments",r.appointment);if(r.charge)EdgeSync.accept("patientCharges",r.charge);
    if(noteDraft?.id===nid&&!locked(noteDraft))try{captured()}catch{} // keep anything typed while this was saving
    for(const d of drafts(nid)){d.appointment=r.note.appointment||"";d.visitLink=r.note.visitLink}
    close();render();toast(r.warning||(aid?"Note linked to the appointment.":"Link removed."));return true;
  }catch(e){say(e.message||"Couldn\u2019t save the link. Try again.");return false}finally{busy=false}
}
// The saved copy may have been linked by someone else while this draft was open.
function sync(n){const s=n&&db.notes.find(x=>x.id===n.id&&x.clinic===n.clinic);if(s?.visitLink?.at&&s.visitLink.at>String(n.visitLink?.at||"")){n.visitLink=s.visitLink;n.appointment=s.appointment||""}}

// ---- Checkout: a second visit charge on the same day ----
const sameDay=(pid,date,n,a)=>scoped("patientCharges").filter(c=>!c.void&&c.patient===pid&&c.date===date&&(["Visit checkout","Online prepayment"].includes(c.source)||["Cash pay visit","Copay"].includes(c.kind))&&!(n&&c.encounter===n)&&!(a&&c.appointment===a));
function checkout(pid,date,n,a){
  const l=sameDay(pid,date,n?.id,a?.id),fix=n&&!n.appointment?banner(n):a?slot(a):"";if(!l.length)return fix;
  return fix+'<div class="callout warn" data-visit-warn style="margin-bottom:12px"><div>'+("<strong>This patient already has a visit charge for "+esc(fmtDate(date))+".</strong> Check that you aren\u2019t charging twice for the same visit.<br>"+l.map(c=>esc(c.description||c.kind)+" \u00b7 "+esc(money(c.amount))+" \u00b7 paid "+esc(money(paidCents(c)))).join("<br>")+'<label class="check" style="margin-top:8px"><input type="checkbox" name="separateVisit" value="yes" required> This is a separate visit. Post another charge.</label>')+'</div></div>';
}
const blocks=(pid,date,n,a,d)=>sameDay(pid,date,n?.id,a?.id).length>0&&!d.separateVisit;

document.addEventListener("click",async e=>{
  const x=e.target.closest?.("[data-visit]");if(!x||!can())return;e.preventDefault();
  const [cmd,id,aid]=x.dataset.visit.split(":"),N=i=>scoped("notes").find(n=>n.id===i)||(noteDraft?.id===i?noteDraft:null),A=i=>scoped("appointments").find(a=>a.id===i);
  if(cmd==="link")await save(id,aid);
  else if(cmd==="unlink"){if(confirm("Remove the link between this note and the appointment?"))await save(id,"")}
  else if(cmd==="pick")pick(N(id));
  else if(cmd==="notes"){const a=A(id);if(a&&!chooseNote(a))toast("There is no unlinked note for that day.")}
  else if(cmd==="start"){const a=A(id);close();waiting=null;if(a)newNote(a.patient,a)}
  else if(cmd==="separate"){const w=waiting;close();waiting=null;newNote(id,null,true);if(w&&noteDraft?.patient===id){noteDraft.type=w.type;noteDraft.specialty=w.specialty;render()}}
  else if(cmd==="fresh"){const a=A(id);close();if(a)newNote(a.patient,a,true)}
  else if(cmd==="open"){if(await save(id,aid))openNote(id)}
});
return {banner,slot,booked,askAppt,askNote,sync,checkout,blocks,hold:v=>{waiting=v}};
})();
