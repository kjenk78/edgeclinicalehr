"use strict";
// Optional group sharing: branch-local registration alias plus live, read-only source history.
// Staff grants are enforced by the server; never add remote clinical records to the local workspace.
window.EdgeSharedBranch=(()=>{
 const tab=crypto.randomUUID(),api=(action,c,body={})=>EdgeAuth.api("/api/shared-branches/"+action,{method:"POST",body:JSON.stringify({clinic:c,...body})});
 const real=()=>!!window.EDGE_REAL&&!external&&!sessionBlocked()&&!kioskLock()&&role!=="Patient";
 const valid=(c,a)=>real()&&clinicId===c&&window.EDGE_REAL?.me?.uid===a;
 const btn=(label,cmd,cls="small")=>'<button type="button" class="btn '+cls+'" data-shared="'+esc(cmd)+'">'+esc(label)+'</button>';
 let current=null,timer=null,cache=new Map();
 const context=()=>({c:clinicId,a:window.EDGE_REAL?.me?.uid});
 const slot=(type,attrs="")=>'<div data-shared-slot="'+type+'" data-clinic="'+esc(clinicId)+'" '+attrs+'></div>';
 function settingsPanel(){return real()&&orgAdmin()?slot("settings"):""}
 function bookingSlot(){return real()?slot("booking"):""}
 function chartSlot(){
   if(!real())return "";
   let pid=page==="composer"?noteDraft?.patient:page==="chart"?selectedPatient:page==="encounterrecord"?savedEncounter(currentClinicalView())?.patient:"";
   if(!pid||!P(pid))return "";
   return slot("chart",'data-patient="'+esc(pid)+'" data-note="'+esc(page==="composer"&&!locked(noteDraft)?noteDraft.id||"":"")+'"');
 }
 async function status(c,a){const key=c+"|"+a;let r=cache.get(key);if(!r||Date.now()-r.at>15000){r={at:Date.now(),promise:api("status",c).catch(e=>{cache.delete(key);throw e})};cache.set(key,r)}return r.promise}
 const boxValid=(box,c,a)=>box.isConnected&&valid(c,a);
 async function fill(box){
   box.dataset.filled="1";const c=box.dataset.clinic,a=window.EDGE_REAL?.me?.uid,type=box.dataset.sharedSlot;
   try{
     const s=await status(c,a);if(!boxValid(box,c,a))return;
     if(type==="settings"){if(s.manage)box.innerHTML=panel("Shared branch patient charts",s.enabled?"Enabled at this clinic":"Optional; off by default",btn("Manage group sharing","settings"),'<div class="panel-body"><p class="muted">Choose participating clinics. Grant branch-wide search and clinical record viewing separately in staff access.</p></div>')+'<div style="height:18px"></div>';return}
     if(!s.enabled&&!(type==="chart"&&s.manage))return;
     if(type==="booking"){if(s.search)box.innerHTML='<div style="margin-top:10px">'+btn("Search all participating branches","booking","small soft")+'<div data-shared-results></div></div>';return}
     if(type==="chart"){
       const patient=box.dataset.patient,note=box.dataset.note,r=await api("chart",c,{patient});
       if(!boxValid(box,c,a))return;
       const linked=r.linked;
       if(!r.enabled){if(r.canUnlink)box.innerHTML='<div class="settings-card" style="margin-bottom:12px"><strong>Shared chart access disabled</strong> '+btn("Unlink this chart","unlink","small")+'</div>';return}
       if(!linked){if(r.search)box.innerHTML='<div class="settings-card" style="margin-bottom:12px"><span class="muted">Visits at another branch?</span> '+btn("Find and link existing patient","linkchart")+'</div>';return}
       box.innerHTML='<div class="settings-card" style="margin:0 0 12px"><div class="row"><strong>Linked branch chart</strong><div class="heading-actions">'+(r.clinical?btn("Review linked clinical history","history","small primary"):"")+(r.canUnlink?btn("Unlink this chart","unlink","small"):"")+'</div></div><p class="muted" style="margin:4px 0">Clinical records remain at their source locations. '+(r.clinical?"Review source allergies, medication lists and results before treating; reconcile differences in the current chart.":"Contact an authorized clinician or administrator for branch clinical history.")+'</p><div data-shared-alert role="status" aria-live="polite"></div></div>';
       const key=c+"|"+a+"|"+patient+"|"+note;
       if(current?.key!==key){stop();current={key,c,a,patient,note}}
       heartbeat();
     }
   }catch{/* no new controls on unavailable or disabled groups */}
 }
 function stop(){
   const prev=current;current=null;clearTimeout(timer);timer=null;
   if(prev&&valid(prev.c,prev.a))api("presence",prev.c,{patient:prev.patient,note:prev.note,tab,close:true}).catch(()=>{});
 }
 async function heartbeat(){
   clearTimeout(timer);timer=null;
   const p=current;if(!p||!valid(p.c,p.a))return stop();
   const slot=document.querySelector('[data-shared-slot="chart"]');
   if(!slot||slot.dataset.patient!==p.patient||slot.dataset.note!==p.note||document.visibilityState==="hidden")return stop();
   if(p.inFlight)return;
   p.inFlight=true;
   try{
     const r=await api("presence",p.c,{patient:p.patient,note:p.note,tab});
     if(current!==p||!valid(p.c,p.a))return;
     if(r.enabled===false){stop();slot.innerHTML="";return}
     const box=document.querySelector('[data-shared-slot="chart"] [data-shared-alert]');
     if(box){box.innerHTML=(r.locations?.length?callout("Chart currently open at "+r.locations.join(", ")+". Another branch may be reviewing or documenting care.","warn"):"")+(r.conflict?callout("Another session is editing this encounter. Server saves are blocked until that session closes or expires. Reopen before editing.","warn"):"")}
   }catch{const b=document.querySelector("[data-shared-alert]");if(current===p&&b)b.textContent="Branch chart activity could not be checked. Refresh before editing."}
   finally{p.inFlight=false;if(current===p)timer=setTimeout(heartbeat,30000)}
 }
 function say(box,message){const p=box?.querySelector("[data-shared-status]");if(p)p.textContent=message}
 const loading=title=>{modal(title,'<p data-shared-loading role="status">Loading…</p>',"","Close",true);return document.querySelector("[data-shared-loading]")};
 async function settings(){
   const {c,a}=context(),wait=loading("Shared branch patient charts");
   try{const r=await api("settings",c);if(!boxValid(wait,c,a))return;
     modal("Shared branch patient charts",'<div data-shared-config class="stack"><p><strong>'+esc(r.group)+'</strong></p><label class="check"><input type="checkbox" name="enabled" '+(r.enabled?"checked":"")+'> Enable shared patient charts for this group</label><h3>Participating clinic sites</h3>'+r.members.map(x=>'<label class="check"><input type="checkbox" name="site" value="'+esc(x.id)+'" '+(r.participants.includes(x.id)?"checked":"")+'> '+esc(x.name)+'</label>').join("")+'<p class="muted">Only selected active branches participate. Staff need separate branch search or linked clinical viewing permission. Existing records and billing remain at their original sites.</p><label class="check"><input type="checkbox" name="confirmed"> I confirm the participating clinics are authorized to share these patient records and have reviewed access and sensitive-record restrictions.</label>'+btn("Save group sharing","save-settings","primary")+'<p data-shared-status role="status"></p></div>',"","Close",true);
   }catch(e){if(wait.isConnected)wait.textContent=e.message}
 }
 async function saveSettings(el){
   const box=el.closest("[data-shared-config]"),{c,a}=context();el.disabled=true;
   try{await api("settings",c,{save:true,enabled:box.querySelector('[name="enabled"]').checked,participants:[...box.querySelectorAll('[name="site"]:checked')].map(x=>x.value),confirmed:box.querySelector('[name="confirmed"]').checked});if(boxValid(box,c,a)){cache.clear();close();render();toast("Group sharing settings saved.")}}
   catch(e){if(boxValid(box,c,a)){say(box,e.message);el.disabled=false}}
 }
 function searchBox(target="",prefill=""){
   return '<div class="stack" data-shared-search data-target="'+esc(target)+'"><label class="field"><span>Branch-wide search</span><input name="query" class="input" autocomplete="off" placeholder="Name, DOB, phone or patient ID" value="'+esc(prefill)+'"></label>'+btn("Search branches","search","small primary")+'<div data-shared-matches></div><p data-shared-status role="status" class="muted"></p></div>';
 }
 function booking(el){
   const box=el.closest('[data-shared-slot="booking"]'),holder=box?.querySelector("[data-shared-results]");if(!holder)return;holder.innerHTML=searchBox("",document.getElementById("staffPatientSearch")?.value||"");holder.querySelector("input").focus();
 }
 function linkchart(){const p=document.querySelector('[data-shared-slot="chart"]')?.dataset.patient;if(!p||!P(p))return;modal("Link patient across branches",searchBox(p,P(p).name),"","Close",true)}
 async function find(el){
   const box=el.closest("[data-shared-search]"),{c,a}=context();el.disabled=true;const q=box.querySelector('[name="query"]').value;
   try{
     const r=await api("search",c,{query:q});if(!boxValid(box,c,a))return;
     const matches=box.querySelector("[data-shared-matches]");matches.innerHTML=r.results.length?r.results.map(p=>'<div class="file-row"><div style="flex:1"><strong>'+esc(p.name)+'</strong><small>'+esc(p.clinicName)+' · DOB '+esc(p.dob)+' · '+(p.phoneLast?"Phone ending "+esc(p.phoneLast):"No phone on file")+'</small></div><button type="button" class="btn small" data-shared="select" data-source="'+esc(p.id)+'" data-source-clinic="'+esc(p.clinic)+'" data-local="'+esc(p.localPatient)+'" data-dob="'+esc(p.dob)+'" data-name="'+esc(p.name)+'" data-phone="'+esc(p.phoneLast)+'">'+(p.localPatient?"Select local chart":"Verify and link")+'</button></div>').join(""):'<p class="muted">No matching patients in participating branches.</p>';say(box,"");
   }catch(e){if(boxValid(box,c,a))say(box,e.message)}finally{el.disabled=false}
 }
 async function booked(id){
   if(!P(id))await window.EdgeSync.refresh(["patients"]);
   if(!P(id))return toast("Reload to access the linked local chart.");
   const sel=document.getElementById("staffPatient");if(!sel)return;
   const search=document.getElementById("staffPatientSearch");if(search)search.value="";
   sel.innerHTML=staffPatientOptions("",id);sel.value=id;staffScheduleChange(sel);
   const out=document.querySelector("[data-shared-results]");if(out)out.innerHTML='<p class="muted">Existing patient selected at this location. Complete the appointment below.</p>';
 }
 function selection(el){
   const box=el.closest("[data-shared-search]");if(el.dataset.local){
      if(box.dataset.target){if(el.dataset.local===box.dataset.target)return say(box,"This patient is already available at this clinic.");return say(box,"The source is already linked to a different local chart. Ask the administrator to reconcile it.")}
      return booked(el.dataset.local);
   }
   const p=el.dataset,m=box.querySelector("[data-shared-matches]");
   m.innerHTML='<div class="settings-card" data-shared-verify data-source="'+esc(p.source)+'" data-source-clinic="'+esc(p.sourceClinic)+'"><strong>'+esc(p.name)+'</strong><p class="muted">Confirm this is the same individual using the patient’s identifying information. Only registration details are established locally; no clinical notes are copied.</p><label class="field"><span>Verify date of birth</span><input class="input" type="date" name="dob"></label><label class="field"><span>Verify phone ending (last four digits)</span><input class="input" name="phoneLast" maxlength="4" inputmode="numeric"></label><label class="check"><input type="checkbox" name="confirmed"> I verified this is the correct patient and am authorized to link them.</label>'+btn("Link patient","confirm-link","small primary")+'</div>';
 }
 async function link(el){
   const box=el.closest("[data-shared-search]"),v=el.closest("[data-shared-verify]"),{c,a}=context();el.disabled=true;
   try{
     await window.EdgeSync.flushConfirmed();
     if(!boxValid(box,c,a))return;
     const r=await api("link",c,{source:v.dataset.source,sourceClinic:v.dataset.sourceClinic,local:box.dataset.target||v.querySelector('[name="local"]')?.value||"",dob:v.querySelector('[name="dob"]').value,phoneLast:v.querySelector('[name="phoneLast"]').value,confirmed:v.querySelector('[name="confirmed"]').checked});
     if(!boxValid(box,c,a))return;
     if(r.needsLocal){const options=r.candidates.filter(x=>!x.inactive);if(!options.length)return say(box,"A matching inactive local chart exists. Administrator review is required.");let existing=v.querySelector('[name="local"]');if(existing)existing.parentElement.remove();el.insertAdjacentHTML("beforebegin",'<label class="field"><span>Matching local record (verify before selecting)</span><select class="input" name="local"><option value="">Choose existing patient</option>'+options.map(x=>'<option value="'+esc(x.id)+'">'+esc(x.name+' · '+x.dob+' · '+x.id+' · phone ending '+x.phoneLast)+'</option>').join("")+'</select></label>');say(box,"A local chart already matches. Choose the correct one and confirm again; do not create a duplicate.");return}
     if(r.created)window.EdgeSync.accept("patients",r.patient);
     if(box.dataset.target){close();render();toast("Charts linked. Source clinical records remain read-only.")}
     else await booked(r.patient.id);
   }catch(e){if(boxValid(box,c,a))say(box,e.message)}finally{el.disabled=false}
 }
 async function history(){
   const {c,a}=context(),p=document.querySelector('[data-shared-slot="chart"]')?.dataset.patient;if(!p)return;
   const wait=loading("Linked clinical history");
   try{const r=await api("history",c,{patient:p});if(!boxValid(wait,c,a))return;
     const lines=(xs,fn)=>xs.length?xs.map(fn).join(""):'<p class="muted">None documented at this location.</p>';
     const sites=r.locations.map(s=>'<div class="settings-card"><h3>'+esc(s.clinicName)+'</h3><p class="muted">Source chart · read only</p><h4>Allergies</h4><p>'+esc(s.allergies||"Not documented")+'</p><h4>Medications</h4>'+lines(s.medications,m=>'<p>'+esc([m.name,m.strength,m.dose,m.route,m.frequency,m.status].filter(Boolean).join(" · "))+'</p>')+'<h4>Diagnoses</h4>'+lines(s.diagnoses,d=>'<p>'+esc(d.join(" · "))+'</p>')+'<h4>Recent reported diagnostic results</h4>'+lines(s.results,r=>'<details><summary>'+esc(r.date+" · "+r.test)+'</summary><p>'+esc(r.source+" "+r.report)+'</p>'+r.items.map(i=>'<p>'+esc([i.test,i.value,i.units,i.range,i.flag].filter(Boolean).join(" · "))+'</p>').join("")+'</details>')+'<h4>Recent signed encounters</h4>'+lines(s.notes,n=>'<div class="file-row"><div style="flex:1">'+esc(n.date+' · '+n.type+' · '+n.provider)+'</div><button class="btn small" type="button" data-shared="note" data-source-clinic="'+esc(s.clinic)+'" data-note="'+esc(n.id)+'">View signed note</button></div>')+'</div>').join("");
     modal("Linked clinical history",'<div data-shared-history data-patient="'+esc(p)+'" class="stack">'+callout("Source records are not automatically reconciled. Verify current medications, allergies, diagnoses and results before treatment. Limited to recent authorized results/encounters; drafts, masked and recognized restricted records are excluded.","warn")+(sites||'<p>No other participating clinical records are linked.</p>')+'</div>',"","Close",true)
   }catch(e){if(wait.isConnected)wait.textContent=e.message}
 }
 async function note(el){
   const p=el.closest("[data-shared-history]")?.dataset.patient,{c,a}=context(),wait=loading("Linked signed encounter");
   try{const n=await api("note",c,{patient:p,sourceClinic:el.dataset.sourceClinic,note:el.dataset.note});if(!boxValid(wait,c,a))return;
     modal("Linked signed encounter",'<div class="stack"><p>'+esc(n.clinicName+" · "+n.date+" · "+n.provider)+'</p><pre style="white-space:pre-wrap;overflow-wrap:anywhere;font:inherit">'+esc(n.body)+'</pre>'+n.addenda.map(x=>'<div class="settings-card"><strong>'+esc(x.at+" "+x.by)+'</strong><p>'+esc(x.text)+'</p></div>').join("")+btn("Back to linked history","history")+'</div>',"","Close",true);
   }catch(e){if(wait.isConnected)wait.textContent=e.message}
 }
 function unlink(){modal("Remove branch chart link",'<div data-shared-unlink class="stack"><p>Disconnect this location’s chart from the shared identity. All records stay at their original sites.</p><label class="field"><span>Reason</span><input class="input" name="reason" maxlength="300"></label><label class="check"><input type="checkbox" name="confirmed"> Confirm unlinking.</label>'+btn("Unlink chart","confirm-unlink","danger")+'<p data-shared-status role="status"></p></div>',"","Close")}
 async function unlinkSave(el){const box=el.closest("[data-shared-unlink]"),{c,a}=context(),patient=document.querySelector('[data-shared-slot="chart"]')?.dataset.patient;el.disabled=true;try{await api("unlink",c,{patient,confirmed:box.querySelector('[name="confirmed"]').checked,reason:box.querySelector('[name="reason"]').value});if(boxValid(box,c,a)){stop();close();render();toast("Chart link removed.")}}catch(e){if(boxValid(box,c,a)){say(box,e.message);el.disabled=false}}}
 document.addEventListener("click",e=>{const el=e.target.closest?.("[data-shared]");if(!el||el.disabled)return;e.preventDefault();({settings, "save-settings":()=>saveSettings(el),booking:()=>booking(el),linkchart,search:()=>find(el),select:()=>selection(el),"confirm-link":()=>link(el),history,note:()=>note(el),unlink,"confirm-unlink":()=>unlinkSave(el)})[el.dataset.shared]?.()});
 // A search field inside the booking form must not submit an appointment on Enter.
 document.addEventListener("keydown",e=>{if(e.key==="Enter"&&e.target.name==="query"&&e.target.closest("[data-shared-search]")){e.preventDefault();e.target.closest("[data-shared-search]").querySelector('[data-shared="search"]').click()}},true);
 new MutationObserver(()=>{
   const chart=document.querySelector('[data-shared-slot="chart"]');
   if(current&&(!chart||chart.dataset.patient!==current.patient||chart.dataset.note!==current.note||chart.dataset.clinic!==current.c))stop();
   for(const box of document.querySelectorAll("[data-shared-slot]:not([data-filled])"))fill(box)
 }).observe(document.documentElement,{childList:true,subtree:true});
 document.addEventListener("visibilitychange",()=>{if(document.visibilityState==="hidden")stop();else{const b=document.querySelector('[data-shared-slot="chart"]');if(b){delete b.dataset.filled;fill(b)}}});
 window.addEventListener("pagehide",stop);
 return {tab,settingsPanel,bookingSlot,chartSlot};
})();
