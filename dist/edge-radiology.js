// Organization-admin radiology onboarding. Only non-secret site identifiers;
// the test uses fixed fictional data, never a real order, report or endpoint.
document.addEventListener("click",event=>{
 const button=event.target.closest("[data-radiology-setup]");
 if(!button||window.EDGE_REAL?.me?.kind!=="admin"||!orgAdmin()||document.querySelector("#radiology-setup"))return;
 const clinic=clinicId,dialog=document.createElement("dialog");
 dialog.id="radiology-setup";
 dialog.setAttribute("aria-labelledby","radiology-title");
 dialog.style.cssText="width:min(94vw,780px);max-height:90vh;overflow:auto;border:1px solid #c9d6dd;border-radius:12px;padding:22px;color:var(--ink,#193241);background:var(--paper,#fff)";
 dialog.innerHTML='<div style="display:flex;justify-content:space-between;align-items:center;gap:12px"><h2 id="radiology-title">Radiology network setup</h2><button type="button" class="btn soft" data-rad-close>Close</button></div><p class="callout"><strong>Production connection disabled.</strong> This screen prepares a clinic-specific interface. It never sends orders, receives live reports, or opens patient-specific imaging links.</p><p role="status" aria-live="polite">Loading…</p><form></form><div data-rad-test-results aria-live="polite"></div>';
 document.body.append(dialog);
 dialog.addEventListener("close",()=>dialog.remove(),{once:true});
 dialog.querySelector("[data-rad-close]").onclick=()=>dialog.close();
 dialog.showModal();
 const form=dialog.querySelector("form"),status=dialog.querySelector("[role=status]"),results=dialog.querySelector("[data-rad-test-results]");
 const keys=["accountId","vendorId","sendingApplication","sendingFacility","receivingApplication","receivingFacility"];
 let state=null,busy=false,dirty=false;
 const active=()=>dialog.open&&clinicId===clinic&&orgAdmin()&&window.EDGE_REAL?.me?.kind==="admin";
 const api=(body,test=false)=>EdgeAuth.api("/api/radiology-setup"+(test?"/test":body?"":"?clinic="+encodeURIComponent(clinic)),body?{method:"POST",body:JSON.stringify(body)}:undefined);
 const input=(label,key,hidden=false)=>'<label class="field" '+(hidden?'data-other-field hidden':'')+'><span>'+esc(label)+'</span><input name="'+esc(key)+'" value="'+esc(state[key]||"")+'" maxlength="80" autocomplete="off"></label>';
 const option=(value,label,selected)=>'<option value="'+esc(value)+'" '+(value===selected?"selected":"")+'>'+esc(label)+'</option>';
 function render(){
  dirty=false;results.innerHTML="";
  form.innerHTML='<h3>'+esc(state.clinicName)+'</h3><div class="form-grid"><label class="field"><span>Preferred radiology network</span><select name="vendor">'+option("","Select provider",state.vendor)+state.vendors.map(v=>option(v.id,v.label,state.vendor)).join("")+'</select></label>'+input("Other provider name","otherName",true)+'<label class="field"><span>Onboarding stage (self-reported)</span><select name="stage">'+state.stages.map(s=>option(s,s,state.stage)).join("")+'</select></label><label class="field"><span>Clinic setup</span><span><input type="checkbox" name="enabled" '+(state.enabled?"checked":"")+'> Enable preparation for this clinic</span></label></div><p class="muted" data-rad-provider-message></p><div class="form-grid" data-rad-identifiers>'+input("Clinic vendor account ID (not a password)","accountId")+input("Assigned vendor client ID (non-secret)","vendorId")+input("HL7 sending application","sendingApplication")+input("HL7 sending facility","sendingFacility")+input("HL7 receiving application","receivingApplication")+input("HL7 receiving facility","receivingFacility")+'</div><h3>Interface readiness</h3><ul>'+state.requirements.map(x=>'<li>'+esc(x)+'</li>').join("")+'</ul><p class="muted" data-rad-secret></p><p data-rad-info></p><div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn primary" type="submit">Save radiology setup</button><button class="btn soft" type="button" data-rad-test>Run synthetic interface test</button></div><p class="muted" style="margin-top:8px">The synthetic test verifies generic order, acknowledgment, report and exception handling only; it does not contact a vendor or certify connectivity.</p>';
  refreshFields(false);
 }
 function refreshFields(reset){
  const v=form.elements.vendor.value,other=form.elements.otherName,selected=state.vendors.find(x=>x.id===v);
  form.querySelector("[data-other-field]").hidden=v!=="other-hl7";
  form.querySelector("[data-other-field]").style.display=v==="other-hl7"?"":"none";
  other.disabled=v!=="other-hl7";
  if(v!=="other-hl7")other.value="";
  const switched=!!state.vendor&&(v!==state.vendor||(v==="other-hl7"&&other.value.trim()!==state.otherName));
  if(reset&&(switched||!v)){
   for(const key of keys)form.elements[key].value="";
   form.elements.stage.value=state.stages[0];
   form.elements.enabled.checked=false;
  }
  for(const key of keys)form.elements[key].disabled=!v||switched;
  form.elements.stage.disabled=!v||switched;
  form.elements.enabled.disabled=!v||switched;
  form.querySelector("[data-rad-provider-message]").textContent=switched?"Provider changed. Save the new selection disabled, then enter its own interface identifiers.":v?"Enabled means onboarding preparation only. Electronic transmission is unavailable.":"Select a provider to prepare its clinic-specific interface.";
  form.querySelector("[data-rad-secret]").textContent=state.secretRef&&v===state.vendor&&!switched?"Server-side secret reference: "+state.secretRef+" (separate sandbox, certification and production secrets). Never enter keys or passwords here.":"Server-side secret reference is assigned after saving the provider. Never enter keys or passwords here.";
  form.querySelector("[data-rad-info]").innerHTML=selected?.info?'<a target="_blank" rel="noopener noreferrer" href="'+esc(selected.info)+'">Vendor referring-provider information</a>':"";
  form.querySelector("[data-rad-test]").disabled=dirty||busy||!state.enabled||!state.vendor;
 }
 form.addEventListener("input",e=>{
  if(!state)return;dirty=true;results.innerHTML="";status.textContent="Unsaved changes.";
  if(e.target.name==="vendor"||e.target.name==="otherName")refreshFields(true);
  else form.querySelector("[data-rad-test]").disabled=true;
 });
 form.addEventListener("change",e=>{
  if(state&&(e.target.name==="vendor"||e.target.name==="otherName")){dirty=true;refreshFields(true);}
 });
 api().then(data=>{if(!active())return;state=data;render();status.textContent="";}).catch(e=>status.textContent=e.message||"Unable to load setup.");
 form.onsubmit=async e=>{
  e.preventDefault();
  if(!state||busy||!active())return;
  busy=true;status.textContent="Saving…";const submit=form.querySelector("button[type=submit]");submit.disabled=true;
  form.querySelector("[data-rad-test]").disabled=true;
  const body={clinic,expected:state.version,vendor:form.elements.vendor.value,stage:form.elements.stage.value,otherName:form.elements.otherName.value,enabled:form.elements.enabled.checked};
  for(const key of keys)body[key]=form.elements[key].value;
  try{const saved=await api(body);if(active()){state=saved;busy=false;render();status.textContent="Saved. Live radiology connection remains disabled.";}}
  catch(err){if(active())status.textContent=err.message||"Unable to save setup.";}
  finally{busy=false;submit.disabled=false;if(active())refreshFields(false);}
 };
 form.addEventListener("click",async e=>{
  if(!e.target.closest("[data-rad-test]")||!state?.enabled||dirty||busy||!active())return;
  busy=true;const test=form.querySelector("[data-rad-test]"),submit=form.querySelector("button[type=submit]");test.disabled=true;submit.disabled=true;results.textContent="Running local fictional exchange…";
  try{
   const r=await api({clinic},true);
   if(active()&&!dirty)results.innerHTML='<h3>'+esc(r.passed?"Synthetic exchange passed":"Synthetic exchange needs attention")+'</h3><ul>'+r.checks.map(c=>'<li>'+esc((c.passed?"Passed: ":"Failed: ")+c.label)+'</li>').join("")+'</ul><p class="muted">No vendor connection, real patient information or chart changes.</p>';
  }catch(err){if(active()&&!dirty)results.textContent=err.message||"Synthetic test could not run.";}
  finally{busy=false;submit.disabled=false;if(active())refreshFields(false);}
 });
});
