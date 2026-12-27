"use strict";
// AI scribe in the visit note. The recording stays in this browser tab until the draft is written, then
// it is dropped. Nothing goes into a note until the provider adds it, and the note can't be signed until
// they confirm they reviewed it. Only free-text boxes are filled: never diagnoses, medications or orders.
window.EdgeScribe=(()=>{
const FIELDS=[["chief","Chief concern"],["history","History"],["symptoms","Reported symptoms"],["exam","Exam findings"],["assessment","Assessment"],["plan","Plan"]];
const WALL=90*60e3; // A paused or forgotten recording still ends.
let rec=null,known={},asked="";
const api=(action,body,q="")=>EdgeAuth.api("/api/scribe/"+action+q,body?{method:"POST",body:JSON.stringify(body)}:{});
const on=()=>!!(window.EDGE_REAL?.scribeClinics?.includes(clinicId)&&canEdit()&&!external);
const clock=s=>Math.floor(s/60)+":"+String(Math.floor(s%60)).padStart(2,"0");
const elapsed=()=>rec?(rec.ms+(rec.since?Date.now()-rec.since:0))/1000:0;
const live=()=>!!rec&&["recording","paused"].includes(rec.state);
const busy=()=>!!rec&&["recording","paused","drafting"].includes(rec.state);
const bt=(label,act,cls="small",ic="")=>'<button type="button" class="btn '+cls+'" data-scribe="'+act+'">'+(ic?icon(ic,"tiny"):"")+label+'</button>';

// ---- Panel at the top of the visit note ----
function panel(n){
  if(!on()&&!n.scribe)return "";
  const review=n.scribe?callout("AI scribe text was added to "+n.scribe.sections.join(", ").toLowerCase()+". Check every statement against the visit before signing.","warn")+'<label class="check" style="padding:12px 15px"><input type="checkbox" name="scribeReviewed" '+(n.scribeReviewed?"checked":"")+'> I reviewed and corrected the AI scribe text.</label>':"";
  if(!on())return review;
  if(asked!==n.id){asked=n.id;const clinic=clinicId;api("pending",null,"?clinic="+encodeURIComponent(clinic)+"&note="+encodeURIComponent(n.id)).then(r=>{if(r.pending)known[n.id]={...r.pending,clinic,demo:r.demo};else delete known[n.id];slot(n.id)}).catch(()=>{})}
  return '<div data-scribe-panel style="background:#fff;border:1px solid var(--line);border-radius:var(--radius);padding:12px 16px;margin:0 0 10px"><h3 style="margin:0 0 4px;font-size:15px">AI scribe</h3><div data-scribe-slot="'+esc(n.id)+'">'+controls(n.id)+'</div></div>'+review;
}
function controls(noteId){
  const mine=rec?.note===noteId,ready=known[noteId];
  const main=mine&&live()?'<strong>Recording this visit.</strong> Use the bar at the bottom of the screen to pause or finish.':mine&&rec.state==="drafting"?'<strong>Writing the draft\u2026</strong> You can keep working in the note.':mine&&rec.state==="failed"?esc(rec.error):ready?'<strong>A draft is ready.</strong> It is kept for up to 24 hours.':rec?'Finish the other recording before starting one here.':'Record the visit and get a draft to correct. Nothing is added until you choose it.';
  return '<div class="row" style="gap:10px;flex-wrap:wrap;align-items:center"><p style="margin:0;flex:1;min-width:220px">'+main+'</p>'+(!rec&&!ready?bt("Record visit","consent:"+noteId,"primary small"):"")+(ready&&!mine?bt("Review draft","review:"+noteId,"primary small"):"")+(mine&&rec.state==="failed"?bt("Try again","retry","primary small")+bt("Delete recording","drop"):"")+'<a class="btn small" href="https://www.openevidence.com/" target="_blank" rel="noopener noreferrer" title="Opens OpenEvidence in a new tab. No patient information is sent.">OpenEvidence \u2197</a></div>';
}
function slot(noteId){const e=document.querySelector('[data-scribe-slot="'+CSS.escape(noteId)+'"]');if(e)e.innerHTML=controls(noteId)}

// ---- Recording bar, which stays while the provider moves around the EHR ----
function bar(){
  let b=document.getElementById("edge-scribe-bar");
  if(!busy()){b?.remove();return}
  if(!b){b=document.createElement("div");b.id="edge-scribe-bar";b.setAttribute("role","region");b.setAttribute("aria-label","Visit recording");b.style.cssText="position:fixed;left:50%;bottom:84px;transform:translateX(-50%);z-index:900;background:#0e3a5b;color:#fff;border-radius:14px;padding:10px 14px;display:flex;gap:12px;align-items:center;flex-wrap:wrap;box-shadow:0 12px 34px rgba(0,0,0,.28);max-width:calc(100vw - 24px)";document.body.append(b)}
  const draft=rec.state==="drafting",paused=rec.state==="paused";
  b.innerHTML='<span aria-hidden="true" style="width:11px;height:11px;border-radius:50%;background:'+(draft||paused?"#f2c46d":"#ff5d5d")+'"></span><span><strong>'+(draft?"Writing the draft":paused?"Paused":"Recording")+'</strong> \u00b7 '+esc(rec.name)+(draft?"":' \u00b7 <span data-scribe-time>'+clock(elapsed())+'</span>')+'</span>'+(draft?"":'<button type="button" class="btn small" data-scribe="'+(paused?"resume":"pause")+'">'+(paused?"Resume":"Pause")+'</button><button type="button" class="btn small primary" data-scribe="stop">Finish and write draft</button><button type="button" class="btn small" data-scribe="cancel">Cancel</button>');
}
setInterval(()=>{if(!live())return;const t=document.querySelector("[data-scribe-time]");if(t)t.textContent=clock(elapsed());if(elapsed()>=rec.maxSeconds||rec.bytes>=rec.maxBytes||Date.now()-rec.began>WALL){toast("The recording reached its limit. Writing the draft now.");stop()}},1000);

function consent(noteId){
  if(rec)return toast("Finish the current recording first.");
  const n=noteDraft;if(!on()||!n||n.id!==noteId||locked(n))return;
  if(!navigator.mediaDevices?.getUserMedia||!window.MediaRecorder)return toast("This browser can\u2019t record. Use a current version of Chrome, Edge or Safari.");
  modal("Record this visit",'<div class="stack" data-scribe-consent="'+esc(noteId)+'"><p style="margin:0"><strong>'+esc(name(n.patient))+'</strong> \u00b7 '+esc(fmtDate(n.date))+'</p><p style="margin:0">Tell the patient, and anyone else in the room, that the visit will be recorded to help write the note, that the recording is deleted once the draft is written, and that they can say no or stop at any time.</p><label class="check"><input type="checkbox" name="consent"> <span>The patient, and everyone else in the room, agreed to be recorded.</span></label><div class="heading-actions">'+bt("Start recording","start","primary")+'</div><p role="status" aria-live="polite" style="margin:0"></p></div>');
}
async function start(b){
  const box=b.closest("[data-scribe-consent]"),out=box.querySelector("[role=status]"),n=noteDraft;
  if(!box.querySelector('[name="consent"]').checked){out.textContent="Check the box once everyone has agreed.";return}
  if(rec||!on()||!n||n.id!==box.dataset.scribeConsent)return close();
  b.disabled=true;out.textContent="Starting the microphone\u2026";
  const at={clinic:clinicId,patient:n.patient,note:n.id,name:name(n.patient)};let stream;
  try{stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true,channelCount:1}})}
  catch(e){b.disabled=false;out.textContent=e.name==="NotAllowedError"?"The microphone is blocked. Allow it in the browser\u2019s address bar, then try again.":"No microphone was found. Connect one, then try again.";return}
  try{
    const s=await api("start",{clinic:at.clinic,patient:at.patient,note:at.note,consent:true});
    if(!box.isConnected||rec){stream.getTracks().forEach(t=>t.stop());api("finish",{clinic:at.clinic,session:s.session,used:false}).catch(()=>{});return}
    const mime=["audio/webm;codecs=opus","audio/mp4","audio/ogg;codecs=opus"].find(x=>MediaRecorder.isTypeSupported(x))||"",m=new MediaRecorder(stream,{...(mime?{mimeType:mime}:{}),audioBitsPerSecond:24000});
    const r=rec={...at,...s,session:s.session,state:"recording",ms:0,since:Date.now(),began:Date.now(),bytes:0,parts:[],m,stream,mime:(m.mimeType||mime).split(";")[0]};
    m.ondataavailable=e=>{if(e.data.size){r.parts.push(e.data);r.bytes+=e.data.size}};
    stream.getTracks()[0].onended=()=>{if(rec===r&&live()){toast("The microphone was disconnected. Writing a draft from what was recorded.");stop()}};
    m.start(5000);try{r.lock=await navigator.wakeLock?.request("screen")}catch{}
    close();bar();slot(at.note);toast(r.short?"Recording started. This clinic has "+Math.floor(r.maxSeconds/60)+" minutes left this month.":"Recording started.");
  }catch(e){stream.getTracks().forEach(t=>t.stop());rec=null;if(box.isConnected){b.disabled=false;out.textContent=e.message||"The recording couldn\u2019t start."}}
}
const hold=()=>{if(rec.since){rec.ms+=Date.now()-rec.since;rec.since=0}};
function pause(){if(rec?.state!=="recording")return;rec.m.pause();hold();rec.state="paused";bar()}
function resume(){if(rec?.state!=="paused")return;rec.m.resume();rec.since=Date.now();rec.state="recording";bar()}
const release=r=>{r.stream.getTracks().forEach(t=>{t.onended=null;t.stop()});r.lock?.release?.().catch(()=>{})};
async function stop(){
  if(!live())return;const r=rec;hold();r.state="drafting";bar();slot(r.note);
  await new Promise(done=>{r.m.onstop=done;try{r.m.stop()}catch{done()}setTimeout(done,4000)});release(r);
  r.blob=new Blob(r.parts,{type:r.mime});r.parts=[];write(r);
}
const b64=blob=>new Promise((ok,no)=>{const f=new FileReader();f.onload=()=>ok(String(f.result).split(",")[1]||"");f.onerror=no;f.readAsDataURL(blob)});
async function write(r){
  r.state="drafting";bar();slot(r.note);
  try{
    const d=await api("draft",{clinic:r.clinic,session:r.session,mime:r.mime,seconds:Math.round(r.ms/1000),audio:await b64(r.blob)});
    r.blob=null;rec=null;known[r.note]={...d,clinic:r.clinic,name:r.name,demo:r.demo};bar();slot(r.note);
    if(noteDraft?.id===r.note&&page==="composer"&&!document.querySelector("#modal-root .modal"))review(r.note);else toast("The draft for "+r.name+" is ready in the visit note.");
  }catch(e){r.state="failed";r.error=e.message||"The draft couldn\u2019t be written. Your recording is still here, so you can try again.";bar();slot(r.note);toast(r.error)}
}
function drop(ask){if(!rec||ask&&!confirm("Delete this recording? No draft will be written."))return;const r=rec;rec=null;r.m.ondataavailable=null;try{if(r.m.state!=="inactive")r.m.stop()}catch{}release(r);r.parts=[];r.blob=null;bar();slot(r.note);api("finish",{clinic:r.clinic,session:r.session,used:false}).catch(()=>{});toast("Recording deleted.")}

// ---- Review ----
// Structured templates replace two of the free-text boxes, so use whichever box this note shows. Text
// must never land in a field the provider can't see.
const target=(n,k)=>({chief:["chief"],history:["history","s"],symptoms:["symptoms","s"],exam:["exam","o"],assessment:["a"],plan:["p"]})[k].find(x=>document.querySelector('#noteForm [name="'+x+'"]'));
function review(noteId){
  const d=known[noteId],n=noteDraft;if(!d?.draft||!n||n.id!==noteId||locked(n))return;const x=d.draft,any=FIELDS.some(([k])=>x[k]);
  const list=(t,rows)=>rows.length?'<div><strong>'+t+'</strong><ul style="margin:6px 0 0;padding-left:20px">'+rows.map(r=>'<li>'+esc(r)+'</li>').join("")+'</ul></div>':"";
  modal("Review AI draft \u00b7 "+name(n.patient),'<div class="stack" data-scribe-review="'+esc(noteId)+'">'+(d.demo?callout("Preview only. This is a made-up draft, not a transcript of what you recorded.","warn"):"")+callout("AI can mishear or leave things out. Correct the text here, then choose what to add. It goes below anything already in the note.")+
    (any?"":'<p>No clinic conversation was found in this recording.</p>')+
    FIELDS.filter(([k])=>x[k]).map(([k,l])=>'<div style="border:1px solid var(--line);border-radius:10px;padding:12px 14px"><label class="check" style="margin:0 0 8px"><input type="checkbox" data-scribe-pick="'+k+'" checked> <strong>'+l+'</strong></label><textarea class="input" aria-label="'+l+'" data-scribe-text="'+k+'" rows="'+(k==="chief"?1:Math.min(8,Math.max(2,Math.ceil(x[k].length/95))))+'" style="width:100%;resize:vertical;field-sizing:content;max-height:320px">'+esc(x[k])+'</textarea></div>').join("")+
    list("Check these",x.check)+list("Talked about in the visit. Compare with the chart; nothing here was changed.",x.mentioned.map(m=>m.kind+": "+m.text))+
    (x.transcript?'<details><summary><strong>What the AI heard</strong></summary><p style="white-space:pre-wrap;max-height:260px;overflow:auto;margin:8px 0 0">'+esc(x.transcript)+'</p></details>':"")+
    '<div class="heading-actions">'+(any?bt("Add selected to note","add","primary"):"")+bt("Discard draft","discard","danger")+'</div><p role="status" aria-live="polite" style="margin:0"></p></div>',"","",true);
}
async function add(b){
  const box=b.closest("[data-scribe-review]"),noteId=box.dataset.scribeReview,d=known[noteId],n=noteDraft,out=box.querySelector("[role=status]");
  if(!d||!n||n.id!==noteId||n.clinic!==d.clinic||n.patient!==d.patient||locked(n)){out.textContent="Open this visit note again, then review the draft.";return}
  const picks=[...box.querySelectorAll("[data-scribe-pick]:checked")].map(e=>[e.dataset.scribePick,box.querySelector('[data-scribe-text="'+e.dataset.scribePick+'"]').value.trim()]).filter(([,t])=>t);
  if(!picks.length){out.textContent="Choose at least one section.";return}
  if(picks.some(([k])=>!target(n,k))){out.textContent="Open the note\u2019s editing page, then review the draft.";return}
  captured();
  for(const [k,t] of picks){const f=target(n,k),old=String(n[f]||"").trim();n[f]=old?old+(k==="chief"?"; ":"\n")+t:t}
  n.scribe={at:new Date().toISOString(),by:topName(),session:d.session,sections:[...new Set([...(n.scribe?.sections||[]),...picks.map(([k])=>FIELDS.find(f=>f[0]===k)[1])])]};n.scribeReviewed=false;
  // Saving reads the boxes on screen, so redraw them with the added text first.
  close();render();saveNote("Draft");
  // The stored draft is erased only after the note itself is safely saved.
  try{await EdgeSync.flushConfirmed();await api("finish",{clinic:d.clinic,session:d.session,used:true});delete known[noteId];slot(noteId)}catch{toast("The text is in the note, but it hasn\u2019t finished saving yet.")}
}
async function discard(b){
  const box=b.closest("[data-scribe-review]"),noteId=box.dataset.scribeReview,d=known[noteId];if(!confirm("Discard this draft? It can\u2019t be recovered."))return;
  try{await api("finish",{clinic:d.clinic,session:d.session,used:false});delete known[noteId];close();slot(noteId);toast("Draft discarded.")}catch(e){box.querySelector("[role=status]").textContent=e.message||"The draft couldn\u2019t be discarded."}
}

// ---- Administrator console > Manage site > AI scribe ----
function siteRow(id){return {status:window.EDGE_REAL?.scribeClinics?.includes(id)?"On":"Off",button:'<button type="button" class="btn small" data-scribe="site:'+esc(id)+'">'+icon("note","tiny")+'Settings</button>'}}
async function openSite(id,note=""){
  const c=db.clinics.find(x=>x.id===id);if(!c||!orgAdmin())return toast("Only the organization administrator can change the AI scribe.");
  modal("AI scribe",'<p data-scribe-loading role="status">Loading\u2026</p>');const wait=document.querySelector("[data-scribe-loading]");
  try{
    const s=await api("site",null,"?clinic="+encodeURIComponent(id));if(!wait.isConnected)return;
    modal("AI scribe",'<div class="stack" data-scribe-site="'+esc(id)+'" data-on="'+(s.enabled?1:"")+'"><div><strong>'+esc(c.name)+'</strong><p style="margin:4px 0">The AI scribe is <strong>'+(s.enabled?"on":"off")+'</strong>. Used this month: '+(s.used/3600).toFixed(1)+' of '+(s.unlimited?"unlimited":s.hours+s.extra)+' hours'+(!s.unlimited&&s.extra?' ('+s.extra+' extra at no charge)':"")+'.</p></div>'+
      (s.demo?callout("Preview mode. Recordings are not sent anywhere and drafts are made up.","warn"):s.missing.length?callout("Before anyone can record, the server setup still needs: "+s.missing.join("; ")+".","warn"):"")+
      '<fieldset style="border:0;padding:0;margin:0"><legend><strong>Providers who can use it</strong></legend>'+(s.people.length?s.people.map(p=>'<label class="check" style="margin:8px 0 0"><input type="checkbox" name="staff" value="'+esc(p.id)+'"'+(s.staff.includes(p.id)?" checked":"")+'> <span>'+esc(p.name)+'</span></label>').join(""):'<p class="muted">No active providers at this clinic.</p>')+'<p class="muted" style="margin:8px 0 0">You can use it too, once the clinic is on.</p></fieldset>'+
      '<label class="field"><span>Monthly recording limit for this clinic (hours, up to '+s.maxHours+')</span><input class="input" type="number" name="hours" min="1" max="'+s.maxHours+'" value="'+s.hours+'"></label><p class="muted" style="margin:-6px 0 0">Recording stops at the limit until next month.</p><fieldset style="border:1px solid var(--line);border-radius:10px;padding:12px 14px;margin:0"><legend style="padding:0 6px"><strong>Administrator override: extra hours at no charge</strong></legend><div style="display:flex;gap:10px;flex-wrap:wrap"><label class="field" style="flex:1;min-width:130px;margin:0"><span>Extra hours</span><input class="input" type="number" name="extra" min="0" max="'+s.maxExtra+'" value="'+s.extra+'"></label><label class="field" style="flex:2;min-width:190px;margin:0"><span>Applies</span><select class="input" name="extraOnce"><option value="1"'+(s.extra&&!s.extraOnce?"":" selected")+'>This month only</option><option value=""'+(s.extra&&!s.extraOnce?" selected":"")+'>Every month until I change it</option></select></label></div></fieldset><div style="border:1px solid var(--line);border-radius:10px;padding:12px 14px"><label class="check" style="margin:0"><input type="checkbox" name="unlimited" data-price="'+s.price+'"'+(s.unlimited?" checked data-was":"")+'> <span><strong>Unlimited AI scribe add-on: $'+s.price+' a month</strong><br>Removes the monthly limit for this whole clinic. Added to the clinic\u2019s total in Usage &amp; billing for every month it is on, even part of a month. Turning the AI scribe off also ends the add-on.</span></label></div>'+
      (s.enabled?"":'<label class="check"><input type="checkbox" name="confirmed"> <span>Our privacy agreement with Google covers this, and providers will get each patient\u2019s permission before recording.</span></label>')+
      '<div class="heading-actions">'+(s.enabled?bt("Save changes","save-on","primary")+bt("Turn off","save-off","danger"):bt("Turn on","save-on","primary"))+'</div><p role="status" aria-live="polite">'+esc(note)+'</p></div>');
  }catch(e){if(wait.isConnected)wait.textContent=e.message||"The settings couldn\u2019t be loaded."}
}
async function saveSite(b,enabled){
  const box=b.closest("[data-scribe-site]"),id=box.dataset.scribeSite,out=box.querySelector("[role=status]"),staff=[...box.querySelectorAll('[name="staff"]:checked')].map(e=>e.value),ok=box.querySelector('[name="confirmed"]');
  if(enabled&&ok&&!ok.checked){out.textContent="Check the confirmation box first.";return}
  const plan=box.querySelector('[name="unlimited"]'),price=Number(plan.dataset.price),adding=enabled&&plan.checked&&!("was" in plan.dataset);
  if(adding&&!confirm("Add unlimited AI scribe to this clinic for $"+price+" a month?"))return;
  b.disabled=true;out.textContent="Saving\u2026";
  try{const s=await api("site",{clinic:id,enabled,unlimited:plan.checked,addOnConfirmed:adding,price,staff,hours:Number(box.querySelector('[name="hours"]').value),extra:Number(box.querySelector('[name="extra"]').value),extraOnce:box.querySelector('[name="extraOnce"]').value==="1",confirmed:!!ok?.checked}),l=(window.EDGE_REAL.scribeClinics||[]).filter(x=>x!==id);window.EDGE_REAL.scribeClinics=s.enabled&&s.ready?[...l,id]:l;render();await openSite(id,s.enabled?"Saved. Providers see the change after they reload the EHR.":"The AI scribe is off for this clinic.")}
  catch(e){b.disabled=false;out.textContent=e.message||"The change wasn\u2019t saved."}
}
document.addEventListener("click",e=>{
  const b=e.target.closest?.("[data-scribe]");if(!b||b.disabled)return;e.preventDefault();const [cmd,...r]=b.dataset.scribe.split(":"),id=r.join(":");
  ({consent:()=>consent(id),start:()=>start(b),pause,resume,stop,cancel:()=>drop(true),drop:()=>drop(true),retry:()=>{if(rec?.state==="failed")write(rec)},review:()=>review(id),add:()=>add(b),discard:()=>discard(b),site:()=>openSite(id),"save-on":()=>saveSite(b,true),"save-off":()=>saveSite(b,false)})[cmd]?.();
});
document.addEventListener("change",e=>{const o=e.target.closest?.("[data-scribe-consent],[data-scribe-site]")?.querySelector("[role=status]");if(o)o.textContent=""});
addEventListener("beforeunload",e=>{if(rec&&EdgeAuth.isSignedIn()){e.preventDefault();e.returnValue=""}});
return {panel,siteRow,busy};
})();
