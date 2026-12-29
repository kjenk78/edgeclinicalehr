"use strict";
// Optional clinic membership management, kept out of chart/checkout when disabled.
window.EdgeMembership=(()=>{
 const api=(action,c,body)=>EdgeAuth.api("/api/memberships/"+action+(body?"":"?"+new URLSearchParams({clinic:c})),body?{method:"POST",body:JSON.stringify({clinic:c,...body})}:{});
 const available=()=>!!window.EDGE_REAL&&!external&&!sessionBlocked()&&!kioskLock();
 const valid=(c,a)=>available()&&clinicId===c&&window.EDGE_REAL?.me?.uid===a&&(canPayments()||canManageTeam());
 const button=(label,action,cls="",id="")=>'<button type="button" class="btn '+cls+'" data-membership="'+esc(action)+'" data-id="'+esc(id)+'">'+esc(label)+'</button>';
 const input=(label,key,value="",type="text",attrs="")=>'<label class="field"><span>'+esc(label)+'</span><input class="input" name="'+key+'" type="'+type+'" value="'+esc(value)+'" '+attrs+'></label>';
 const tick=(label,key,on=false)=>'<label class="check" style="margin:8px 0"><input type="checkbox" name="'+key+'" '+(on?"checked":"")+'> '+esc(label)+'</label>';
 const options=(list,value)=>list.map(([k,v])=>'<option value="'+esc(k)+'"'+(k===value?" selected":"")+'>'+esc(v)+'</option>').join("");
 const sel=(label,key,list,value="")=>'<label class="field"><span>'+esc(label)+'</span><select class="input" name="'+key+'">'+options(list,value)+'</select></label>';
 const sheet=(html)=>'<div class="stack" data-membership-modal>'+html+'<p role="status" aria-live="polite" class="muted"></p></div>';
 let session=null;
 function settingsPanel(){return available()&&canManageTeam()?'<div style="height:18px"></div>'+panel("Membership management","Optional for this clinic; disabled by default.",button("Membership settings","open","small"),'<div class="panel-body"><p class="muted">Create recurring membership plans and manage patient enrollment. Existing patient checkout and visit charges are unchanged.</p></div>'):""}
 function billingPanel(pid=""){return available()&&canPayments()?'<div data-membership-slot="'+esc(pid||"")+'" data-clinic="'+esc(clinicId)+'"></div>':""}
 async function fill(box){
   box.dataset.loaded="1";const c=box.dataset.clinic,a=window.EDGE_REAL?.me?.uid;
   try{const r=await api("status",c);if(box.isConnected&&valid(c,a)&&canPayments()&&r.enabled)box.innerHTML=panel("Memberships",box.dataset.membershipSlot?"Manage this patient's plan and dues.":"Manage enrollments and dues for this clinic.",button("Manage memberships","open","small primary",box.dataset.membershipSlot),'<div class="panel-body"><p class="muted">Review membership status and post recurring dues to the existing billing ledger.</p></div>')+'<div style="height:18px"></div>'}
   catch{/* disabled or unavailable modules do not clutter clinical workflows */}
 }
 async function open(pid="",note=""){
   if(!available()||!(canPayments()||canManageTeam()))return;
   const c=clinicId,a=window.EDGE_REAL?.me?.uid;
   modal("Membership management",'<p data-membership-loading role="status">Loading membership settings…</p>',"","Close",true);
   const wait=document.querySelector("[data-membership-loading]");
   try{const r=await api("list",c);if(!wait?.isConnected||!valid(c,a))return;session={c,a,pid,r};show(note)}
   catch(e){if(wait?.isConnected)wait.textContent=e.message}
 }
 function good(){return session&&valid(session.c,session.a)}
 function show(note=""){
   if(!good())return;
   const {pid,r}=session,plans=r.plans||[],rows=(r.enrollments||[]).filter(e=>!pid||e.patient===pid),active=rows.filter(e=>e.status==="Active").length,
     due=rows.filter(e=>e.status==="Active"&&e.nextDue<=r.today).length;
   const setup=r.manage?'<details class="settings-card" '+(!r.enabled?"open":"")+'><summary><strong>Clinic preferences · '+(r.enabled?"Enabled":"Off")+'</strong></summary><form data-membership-form="settings">'+tick("Enable membership management for this clinic","enabled",r.enabled)+tick("Automatically post scheduled dues to the patient ledger","autoPost",r.autoPost)+'<p class="muted">Automatic posting creates a patient-responsibility charge only. No card is charged and no insurance claim is created. Missed periods require review. Membership dues never block check-in or telehealth.</p>'+tick("I confirm automatic ledger posting if selected","confirmed")+button("Save clinic preferences","save","primary")+'</form></details>':"";
   const planCards=r.manage?'<section class="settings-card"><div class="row"><h3>Membership plans</h3>'+button("New plan","plan","small primary")+'</div>'+(plans.length?plans.map(p=>'<div class="file-row"><div style="flex:1"><strong>'+esc(p.name)+'</strong><div class="muted">'+money(p.amount)+' · '+esc(p.interval)+(p.active?"":" · Archived")+'</div>'+(p.benefits?'<div class="muted">'+esc(p.benefits)+'</div>':"")+'</div>'+button("Edit","plan","small",p.id)+'</div>').join(""):'<p class="muted">No membership plans yet.</p>')+'</section>':"";
   const roster='<section class="settings-card"><div class="row"><div><h3>Patient memberships</h3><p class="muted">'+active+' active · '+due+' due for posting'+(pid?' · '+esc(P(pid)?.name||"Patient"):"")+'</p></div>'+button("Enroll patient","enroll","small primary")+'</div>'+(rows.length?'<div class="table-wrap"><table><thead><tr><th>Patient / plan</th><th>Status</th><th>Dues</th><th>Next due</th><th>Actions</th></tr></thead><tbody>'+rows.map(e=>'<tr><td><strong>'+esc(P(e.patient)?.name||e.patient)+'</strong><br><small>'+esc(e.planName)+'</small></td><td>'+badge(e.status==="Active"&&e.start>r.today?"Scheduled":e.status)+'</td><td>'+money(e.amount)+'<br><small>'+esc(e.interval)+'</small></td><td>'+esc(fmtDate(e.nextDue))+(e.lastPosted?'<br><small>Last: '+esc(fmtDate(e.lastPosted))+'</small>':"")+'</td><td><div class="heading-actions">'+(e.status==="Active"&&e.nextDue<=r.today?button("Post dues","post","small primary",e.id):"")+(e.status==="Active"?button("Pause","pause","small",e.id):e.status==="Paused"?button("Resume","resume","small",e.id):"")+(e.status!=="Cancelled"?button("Cancel","cancel","small",e.id):"")+'</div></td></tr>').join("")+'</tbody></table></div>':'<p class="muted">No patient memberships in this view.</p>')+'</section>';
   modal("Membership management · "+C().name,sheet(setup+(r.enabled?planCards+roster:callout("Memberships are disabled at this clinic. Nothing will be billed."))),"","Close",true);
   say(note);
 }
 const box=()=>document.querySelector("[data-membership-modal]");
 function say(v){const el=box()?.querySelector("[role=status]");if(el)el.textContent=v}
 function form(title,html,action){if(!good())return;modal(title,sheet('<form class="stack" data-membership-form="'+esc(action)+'">'+html+'<div class="heading-actions">'+button("Save","save","primary")+button("Back","back","small")+'</div></form>'),"","Close",true)}
 function plan(id){let p=session.r.plans.find(x=>x.id===id)||{};form(id?"Edit membership plan":"New membership plan",'<p class="muted">Changes apply only to new enrollments; existing members keep their original terms.</p><input type="hidden" name="id" value="'+esc(id||"")+'">'+input("Plan name","name",p.name,"text",'maxlength="100" required')+input("Dues (USD)","amount",p.amount===undefined?"":(p.amount/100).toFixed(2),"number",'min="0" max="100000" step="0.01" required')+sel("Billing interval","interval",[["Monthly","Monthly"],["Quarterly","Quarterly"],["Annual","Annual"]],p.interval||"Monthly")+'<label class="field"><span>Included services and benefits (description)</span><textarea name="benefits" maxlength="800" rows="3">'+esc(p.benefits||"")+'</textarea></label>'+tick("Available for new enrollment","active",p.active!==false),"plan")}
 function enroll(){
   const p= session.r.plans.filter(x=>x.active);
   if(!p.length)return say("Create an active membership plan first.");
   const patients=(session.pid?[P(session.pid)]:scoped("patients")).filter(Boolean);
   if(!patients.length)return say("Add a patient first.");
   form("Enroll patient",sel("Patient","patient",[["","Choose patient"],...patients.map(x=>[x.id,x.name+" · DOB "+fmtDate(x.dob)])],session.pid)+sel("Membership plan","plan",[["","Choose plan"],...p.map(x=>[x.id,x.name+" · "+money(x.amount)+"/"+x.interval.toLowerCase()])])+input("Start date","start",session.r.today,"date",'min="'+esc(session.r.today)+'" required')+tick("Patient agreed to these membership terms and recurring dues","confirmed"),"enroll");
 }
 function transition(id,status){const m=session.r.enrollments.find(x=>x.id===id);if(!m)return;form(status==="Cancelled"?"Cancel membership":status==="Paused"?"Pause membership":"Resume membership",'<p>'+esc(P(m.patient)?.name||m.patient)+" · "+esc(m.planName)+'</p><p class="muted">'+(status==="Active"?"Resume at the next scheduled date. Skipped periods are not back-billed.":"Stops future charges immediately. Existing charges and payments remain in the ledger.")+'</p><input type="hidden" name="id" value="'+esc(id)+'"><input type="hidden" name="status" value="'+esc(status)+'">'+input("Reason","reason","","text",'maxlength="300" required')+tick("Confirm membership status change","confirmed"),"transition")}
 function post(id){const m=session.r.enrollments.find(x=>x.id===id);if(!m)return;
   form("Post membership dues",'<div class="receipt-highlight"><div><small>'+esc(P(m.patient)?.name||m.patient)+'</small><strong>'+money(m.amount)+'</strong></div><div>'+esc(m.planName)+'<br>'+esc(fmtDate(m.nextDue))+'</div></div><p class="muted">Posts a single period to the patient ledger. No card charge or insurance claim.</p><input type="hidden" name="id" value="'+esc(id)+'"><input type="hidden" name="due" value="'+esc(m.nextDue)+'"><input type="hidden" name="amount" value="'+m.amount+'">'+tick("Confirm the amount and billing period","confirmed"),"post")
 }
 async function save(el){
   if(!good())return;const f=el.closest("form"),s=session;if(!f||!f.reportValidity())return;const get=k=>f.elements.namedItem(k)?.value||"",on=k=>!!f.elements.namedItem(k)?.checked;
   const action=f.dataset.membershipForm;
   let payload=action==="settings"?{enabled:on("enabled"),autoPost:on("enabled")&&on("autoPost"),confirmed:on("confirmed")}:action==="plan"?{id:get("id"),name:get("name"),amount:Math.round(Number(get("amount"))*100),interval:get("interval"),benefits:get("benefits"),active:on("active")}:action==="enroll"?{patient:get("patient"),plan:get("plan"),start:get("start"),confirmed:on("confirmed")}:action==="transition"?{id:get("id"),status:get("status"),reason:get("reason"),confirmed:on("confirmed")}:{id:get("id"),amount:Number(get("amount")),due:get("due"),confirmed:on("confirmed")};
   el.disabled=true;say("Saving…");
   try{
     const result=await api(action,s.c,payload);
     if(!valid(s.c,s.a)||!f.isConnected)return;
     if(action==="post"&&result.charge){window.EdgeSync?.accept("patientCharges",result.charge);render()}
     if(action==="settings")render();
     await open(s.pid,action==="post"?"Membership period recorded. Review the patient ledger for posted charges.":"Saved.");
   }catch(e){if(f.isConnected){say(e.message||"Unable to save.");el.disabled=false}}
 }
 document.addEventListener("click",e=>{const el=e.target.closest?.("[data-membership]");if(!el||el.disabled)return;e.preventDefault();const cmd=el.dataset.membership,id=el.dataset.id;if(cmd==="open")return open(id);if(!good())return;({plan:()=>plan(id),enroll,post:()=>post(id),pause:()=>transition(id,"Paused"),resume:()=>transition(id,"Active"),cancel:()=>transition(id,"Cancelled"),back:()=>open(session.pid),save:()=>save(el)})[cmd]?.()});
 new MutationObserver(()=>{for(const slot of document.querySelectorAll("[data-membership-slot]:not([data-loaded])"))fill(slot)}).observe(document.documentElement,{childList:true,subtree:true});
 return {settingsPanel,billingPanel};
})();
