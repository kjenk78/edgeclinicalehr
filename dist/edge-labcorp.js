// Org-admin onboarding dialog; no PHI, secrets, or live connection.
document.addEventListener("click",event=>{
 const b=event.target.closest("[data-labcorp-setup]");
 if(!b||window.EDGE_REAL?.me?.kind!=="admin"||!orgAdmin()||document.querySelector("#labcorp-setup"))return;
 const clinic=clinicId,d=document.createElement("dialog");d.id="labcorp-setup";d.style.cssText="width:min(94vw,760px);max-height:90vh;overflow:auto;border:1px solid #c9d6dd;border-radius:12px;padding:22px;color:var(--ink,#193241)";
 d.innerHTML='<div style="display:flex;justify-content:space-between;align-items:center"><h2>Labcorp integration setup</h2><button type="button" class="btn soft" data-lab-close>Close</button></div><p class="callout">Planning only. No orders, results, credentials or patient data are transmitted.</p><p role="status">Loading…</p><form></form>';
 document.body.append(d);d.addEventListener("close",()=>d.remove(),{once:true});d.querySelector("[data-lab-close]").onclick=()=>d.close();d.showModal();
 const form=d.querySelector("form"),status=d.querySelector("[role=status]");
 let state=null,busy=false;
 const api=body=>EdgeAuth.api("/api/labcorp-setup"+(body?"":"?clinic="+encodeURIComponent(clinic)),body?{method:"POST",body:JSON.stringify(body)}:undefined);
 const input=(label,key,max)=>'<label class="field"><span>'+esc(label)+'</span><input name="'+esc(key)+'" value="'+esc(state[key])+'" maxlength="'+max+'" autocomplete="off"></label>';
 function render(){
  form.innerHTML='<h3>'+esc(state.clinicName)+'</h3><div class="form-grid">'+input("Labcorp account number (8 characters; not a password)","accountNumber",8)+input("Labcorp-assigned vendor client ID (non-secret)","vendorId",80)+input("HL7 sending application","sendingApplication",80)+input("HL7 sending facility","sendingFacility",80)+input("HL7 receiving application","receivingApplication",80)+input("HL7 receiving facility","receivingFacility",80)+'<label class="field"><span>Onboarding stage (self-reported)</span><select name="stage">'+state.stages.map(x=>'<option '+(x===state.stage?"selected":"")+'>'+esc(x)+'</option>').join("")+'</select></label></div><h3>Before activation</h3><ul>'+state.requirements.map(x=>'<li>'+esc(x)+'</li>').join("")+'</ul><p><strong>Server credentials:</strong> separate secrets under '+esc(state.secretRef)+'-sandbox, -certification and -production. Never paste credentials here.</p><p><a href="https://www.labcorp.com/suppliers-and-vendors/emr-vendors/client-interface-request" target="_blank" rel="noopener noreferrer">Request the interface from Labcorp</a> · <a href="https://developer.labcorp.com/authentication" target="_blank" rel="noopener noreferrer">API authentication</a></p><button class="btn primary" type="submit">Save Labcorp setup</button>';
 }
 api().then(r=>{if(!d.open)return;state=r;render();status.textContent="";}).catch(e=>status.textContent=e.message||"Unable to load setup.");
 form.onsubmit=async e=>{e.preventDefault();if(!state||busy)return;busy=true;const submit=form.querySelector("button[type=submit]");submit.disabled=true;try{state=await api({clinic,expected:state.updatedAt,...Object.fromEntries(new FormData(form))});if(d.open){render();status.textContent="Saved. Live Labcorp connection remains disabled.";}}catch(e){status.textContent=e.message||"Unable to save setup.";}finally{busy=false;submit.disabled=false;}};
});
