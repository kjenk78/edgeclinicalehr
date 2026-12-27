function edgeClaimsDashboard(rows){
 const count=s=>rows.filter(x=>x.status===s).length;
 const gross=rows.reduce((sum,x)=>sum+(Number.isFinite(Number(x.charge))?Number(x.charge):0),0);
 return '<section class="settings-card" style="margin-bottom:18px"><h2>Claims management</h2><p class="muted">Local worksheet activity only. Insurance transmission and posting are disabled.</p><div class="stats">'+stat("Draft worksheets",count("Draft"),"note","Needs review")+stat("Ready worksheets",count("Ready"),"check","Local export only")+stat("Gross worksheet charges","$"+gross.toFixed(2),"wallet","Not insurance receivables")+'</div><div class="heading-actions">'+btn("Patient accounts","ledgergo","wallet","soft")+btn("Ready batch","claimbatch","billing","soft")+(edgeClearinghouseAllowed()?'<button type="button" class="btn primary" data-clearinghouse-setup>Billing connection setup</button>':"")+(edgeClearinghouseAllowed()?'<button type="button" class="btn soft" data-clearinghouse-workspace>Clearinghouse workspace</button>':"")+'</div><div class="divider"></div><div class="section-grid">'+["Transmission queue","Insurance remittances","Denials & rejections","Insurance accounts receivable"].map(label=>'<div class="file-row"><strong>'+label+'</strong><small>Not active — integration required</small></div>').join("")+'</div></section>';
}

// The real workspace injects this script into its main app. Keep the existing
// payer, billing worksheet, checkout and patient ledger screens unchanged.
function edgeClearinghouseAllowed(){
 const me=window.EDGE_REAL?.me;
 return !!(me?.uid&&(me.kind==="admin"&&me.role==="Administrator"||me.kind==="staff"&&["Subadministrator","Billing"].includes(me.role)));
}
document.addEventListener("click",e=>{
 if(e.target.closest("[data-clearinghouse-workspace]")&&edgeClearinghouseAllowed())edgeOpenClearinghouse(clinicId);
});
function edgeOpenClearinghouse(clinic){
 if(!edgeClearinghouseAllowed()||document.querySelector("#clearinghouse-workspace"))return;
 const d=document.createElement("dialog");
 d.id="clearinghouse-workspace";
 d.style.cssText="width:min(94vw,1000px);max-height:90vh;border:1px solid #c9d6dd;border-radius:12px;padding:24px;color:var(--text,#193241);overflow:auto";
 d.innerHTML='<div style="display:flex;justify-content:space-between;align-items:center;gap:12px"><h2>Clearinghouse workspace</h2><button type="button" class="btn soft" data-close>Close</button></div><p class="muted">Local preparation only. No claims are sent and no payments are posted.</p><p role="status" data-status></p><div data-content></div>';
 document.body.append(d);
 d.addEventListener("close",()=>d.remove(),{once:true});
 d.querySelector("[data-close]").onclick=()=>d.close();
 const status=d.querySelector("[data-status]"),content=d.querySelector("[data-content]");
 const api=(action,body)=>EdgeAuth.api("/api/clearinghouse/"+action+(body?"":"?clinic="+encodeURIComponent(clinic)),body?{method:"POST",body:JSON.stringify({clinic,...body})}:undefined);
 const label=(text,inner)=>'<label style="display:block"><span>'+esc(text)+'</span>'+inner+'</label>';
 const select=(name,values,value)=>'<select class="input" name="'+name+'" style="width:100%">'+values.map(([key,text])=>'<option value="'+esc(key)+'"'+(key===value?' selected':'')+'>'+esc(text)+'</option>').join("")+'</select>';
 const money=c=>Number.isSafeInteger(c)?(c/100).toLocaleString("en-US",{style:"currency",currency:"USD"}):"—";
 const yn=(v)=>v?"On file":"Missing";
 const stages=["Not started","Contacted vendor","Account requested","Sandbox access received"];
 const enrollment=["Not started","Pending","Approved","Not required"];
 const tx=["837P","837I","270/271","276/277","835"];
 const grid='style="display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:12px;align-items:end"';
 let busy=false;
 function setBusy(v){busy=v;for(const el of content.querySelectorAll("button,select,input"))el.disabled=v;}
 function alert(s){status.textContent=s;}
 function render(r){
  const vendor=r.config.vendor;
  const check=r.checklist, payerName=id=>r.payers.find(p=>p.id===id)?.name||"Inactive payer";
  const worksheets=(window.db_ref?.().claims||[]).filter(x=>x.clinic===clinic&&x.status==="Ready"&&x.ins!=="Self pay");
  content.innerHTML='<section class="settings-card" style="margin-bottom:16px"><h3>'+esc(r.clinicName||clinic)+' · '+esc(({availity:"Availity",inovalon:"Inovalon",claimmd:"Claim.MD"})[vendor]||"No clearinghouse selected")+'</h3><p><strong>Test preparation only</strong> · Live connection unavailable</p>'+
    (!vendor?'<p>Choose a clearinghouse in Billing connection setup.</p>':'')+
    '<button type="button" class="btn soft" data-action-local="preference">Billing connection setup</button>'+
    (vendor&&r.canConfigure?'<form data-form-local="onboarding" '+grid+'>'+label("Planned transport",select("transport",r.transports.map(x=>[x,x==="api"?"API":x==="sftp"?"SFTP":x==="batch"?"Batch files":"Manual upload"]),r.config.transport||""))+label("Vendor onboarding (self-reported)",select("accountStage",stages.map(x=>[x,x]),r.config.accountStage))+'<button class="btn primary" type="submit">Save onboarding</button></form>':'')+
    '<p class="muted">No credentials or API URLs are entered here. Vendor verification and production approval must occur separately.</p><div '+grid+'>'+
    [["Billing profile",yn(check.billingProfile)],["Billing NPI",yn(check.billingNpi)],["Billing tax ID",yn(check.billingTin)],["Clinic NPI",yn(check.clinicNpiOnFile)],["Clinic EIN",yn(check.clinicEinOnFile)],["EDI submitter ID",yn(check.submitterId)],["EDI receiver ID",yn(check.receiverId)],["Rendering providers with NPI",String(check.renderingProviders)]].map(([k,v])=>'<div class="file-row"><strong>'+esc(k)+'</strong><small>'+esc(v)+'</small></div>').join("")+'</div></section>'+
    '<section class="settings-card" style="margin-bottom:16px"><h3>Payer routes & enrollment</h3><p class="muted">Use the clinic’s existing payer list. Enrollment status is staff-recorded, not verified by the vendor.</p>'+
    (vendor&&r.canConfigure&&r.payers.length?'<form data-form-local="route" '+grid+'>'+label("Clinic payer",select("payer",r.payers.map(p=>[p.id,p.name]),""))+label("Transaction",select("transaction",tx.map(x=>[x,vendor==="claimmd"&&x==="276/277"?"Claim status (response polling)":x]),"837P"))+label("Vendor payer ID",'<input class="input" name="externalPayerId" required maxlength="40" pattern="[A-Za-z0-9._\\-]+" style="width:100%">')+label("Enrollment",select("enrollment",enrollment.map(x=>[x,x]),"Not started"))+'<button type="submit" class="btn primary">Save payer route</button></form>':'')+
    (r.routes.length?'<div class="table-wrap"><table><thead><tr><th>Payer</th><th>Transaction</th><th>Vendor payer ID</th><th>Enrollment</th></tr></thead><tbody>'+r.routes.map(x=>'<tr><td>'+esc(payerName(x.payer))+'</td><td>'+esc(x.transaction)+'</td><td>'+esc(x.externalPayerId)+'</td><td>'+esc(x.enrollment)+'</td></tr>').join("")+'</tbody></table></div>':'<p>No routes configured for this vendor. Add payers on the Billing page first.</p>')+'</section>'+
    '<section class="settings-card" style="margin-bottom:16px"><h3>Local claim preparation</h3><p class="muted">Review an existing Ready insurance worksheet linked to a completed signed encounter. Nothing is submitted.</p>'+
    (worksheets.length?'<form data-form-local="preview" '+grid+'>'+label("Ready worksheet",select("worksheet",worksheets.map(x=>[x.id,(x.date||"Date missing")+" · "+(x.cpt||"Code missing")+" · "+(x.ins||"Payer missing")+" · "+x.id]),""))+label("Claim type",select("kind",[["professional","Professional (837P)"],["institutional","Institutional (837I)"]],"professional"))+label("Institutional patient status",'<input class="input" name="patientStatus" maxlength="2" pattern="[0-9]{2}" placeholder="Required for 837I" style="width:100%">')+'<button type="submit" class="btn primary">Check worksheet</button></form>':'<p>No Ready insurance worksheets. Prepare and review one using the existing Billing worklist.</p>')+
    '<div data-preview aria-live="polite"></div><h4>Local queue</h4><p>'+esc(String(r.holdCount))+' held · '+esc(money(r.heldChargeCents))+' worksheet charges (not accounts receivable)</p>'+
    (r.holds.length?'<div class="table-wrap"><table><thead><tr><th>Worksheet</th><th>Format</th><th>Vendor</th><th>Charge snapshot</th><th>Status</th></tr></thead><tbody>'+r.holds.map(x=>'<tr><td>'+esc(x.worksheet)+'</td><td>'+esc(x.format)+'</td><td>'+esc(x.vendor)+'</td><td>'+esc(money(x.chargeCents))+'</td><td>'+esc(x.status)+'</td></tr>').join("")+'</tbody></table></div>':'<p>No claims held locally.</p>')+(r.holdCount>100?'<small>Showing 100 most recent holds.</small>':'')+'</section>'+
    '<section class="settings-card"><h3>Fictional integration lab</h3><p class="muted">Simulates acknowledgments, denials, duplicate remittances, payment review and timeouts. Does not use patient data, call a vendor or change the ledger.</p>'+
    (vendor?'<form data-form-local="simulate" '+grid+'>'+label("Scenario",select("scenario",[["paid","Accepted & paid"],["rejected","Claim rejection"],["denied","Payer denial"],["duplicate","Duplicate remittance"],["timeout","Unknown submission status"],["adjustment","Adjustment review"]],"paid"))+'<button class="btn primary" type="submit">Run fictional test</button></form>':'<p>Choose a preferred clearinghouse to run fictional tests.</p>')+'<div data-simulation aria-live="polite"></div></section>';
  if(r.availityDemo){
   const a=r.availityDemo,section=document.createElement("section");
   section.className="settings-card";section.style.marginTop="16px";
   section.innerHTML='<h3>Availity external demo</h3><p class="muted">Uses only fixed synthetic requests against the approved Demo product. A response is accepted only if Availity confirms it is a mock. No patient data, claim submission, or ledger changes.</p>'+
     '<p><strong>'+esc(a.available?"Server demo configuration present — connection not yet verified":a.enabled?"Server demo credentials missing":"Server demo disabled")+'</strong></p>'+
     (a.canRun&&a.available?'<form data-form-local="availity-demo" '+grid+'>'+label("External demo scenario",select("scenario",a.scenarios.map(x=>[x.id,x.label]),"coverage-complete"))+'<button class="btn primary" type="submit">Run Availity demo test</button></form>':'<p class="muted">'+esc(a.canRun?"Configure the approved demo credentials on the staging server to enable testing.":"An organization administrator can run external demo tests.")+'</p>')+
     '<div data-availity-result aria-live="polite"></div>';
   content.append(section);
  }
  if(r.claimmdSetup){
   const a=r.claimmdSetup,section=document.createElement("section");section.className="settings-card";section.style.marginTop="16px";
   section.innerHTML='<h3>Claim.MD onboarding checklist</h3><p>Individual practice accounts. Never paste an AccountKey into the EHR. Completing the checklist records your confirmation only; it cannot activate live billing.</p>'+
    '<p><a href="https://docs.claim.md/docs/test-account-quickstart-guide" target="_blank" rel="noopener noreferrer">Claim.MD API quickstart</a> · <a href="https://api.claim.md/" target="_blank" rel="noopener noreferrer">API specification</a> · <a href="https://docs.claim.md/docs/test-account-disclaimer-read-this-before-using-a-test-account" target="_blank" rel="noopener noreferrer">Test account requirements</a></p>'+
    '<p>Store test and production keys separately in Secret Manager. Account-specific response and ERA cursors must remain separate. Reference: <code>'+esc(a.secretRef)+'</code> (non-secret).</p>'+
    '<form data-form-local="claimmd-setup">'+a.items.map(x=>'<label class="check" style="display:flex;align-items:start;gap:8px;margin:8px 0"><input type="checkbox" name="confirmed" value="'+esc(x.id)+'" '+(x.confirmed?'checked ':'')+(r.canConfigure?'':'disabled')+'><span>'+esc(x.label)+'</span></label>').join("")+
    (r.canConfigure?'<button type="submit" class="btn primary">Save Claim.MD checklist</button>':'')+'</form><p><strong>'+esc(String(a.confirmedCount))+' of '+esc(String(a.items.length))+' confirmations recorded.</strong> Local routing: '+esc(a.routingMessage)+'</p><p class="muted">Production transport, automated posting and live eligibility remain disabled pending vendor verification and release approval.</p>';
   const demo=r.claimmdDemo;
   if(demo){section.insertAdjacentHTML("beforeend",'<h4>Claim.MD external test account</h4><p>'+esc(demo.available?"Test credentials configured; connection not verified":demo.enabled?"Test credentials or payer missing":"Server test connection disabled")+'</p>'+
     (demo.canRun&&demo.available?'<form data-form-local="claimmd-demo" '+grid+'>'+label("Test operation",select("scenario",demo.scenarios.map(x=>[x,({"payer-list":"Payer lookup","eligibility":"Fictional eligibility","claim-status":"Claim status responses","era-list":"ERA list"})[x]]),"payer-list"))+'<button type="submit" class="btn primary">Run Claim.MD test</button></form>':'<p class="muted">An organization administrator must configure a vendor-issued test account in the staging server before running these checks.</p>')+'<div data-claimmd-result aria-live="polite"></div>');}
   content.append(section);
  }
  const routeForm=content.querySelector('[data-form-local="route"]');
  if(routeForm){
   const update=()=>{
    const f=routeForm.elements,p=r.payers.find(p=>p.id===f.payer.value),old=r.routes.find(x=>x.payer===f.payer.value&&x.transaction===f.transaction.value);
    f.externalPayerId.value=old?.externalPayerId||(vendor==="claimmd"?"":f.transaction.value==="837P"?p?.professionalId:f.transaction.value==="837I"?p?.institutionalId:"")||"";
    f.enrollment.value=old?.enrollment||"Not started";
   };
   routeForm.elements.payer.onchange=update;routeForm.elements.transaction.onchange=update;update();
  }
 }
 async function reload(){alert("Loading clearinghouse workspace…");const r=await api("overview");if(!d.open)return;render(r);alert("");}
 content.addEventListener("submit",async e=>{
  const f=e.target,action=f.dataset.formLocal;
  if(!action)return;e.preventDefault();if(busy)return;
  const payload=action==="claimmd-setup"?{confirmed:new FormData(f).getAll("confirmed")}:Object.fromEntries(new FormData(f));if(payload.patientStatus==="")delete payload.patientStatus;
  if(action==="preview")content.querySelector("[data-preview]").replaceChildren();
  if(action==="claimmd-demo")content.querySelector("[data-claimmd-result]").replaceChildren();
  if(action==="availity-demo")content.querySelector("[data-availity-result]").replaceChildren();
  setBusy(true);alert("Working…");
  try{
   const r=await api(action,payload);
   if(!d.open)return;
   if(action==="preview"){
    const box=content.querySelector("[data-preview]");
    box.innerHTML='<h4>'+esc(r.format)+' preparation result</h4><p>'+esc(r.preparationReady?"Local data checks passed. Not certified or ready for live submission.":"Resolve the following issues before holding the claim.")+'</p>'+
     (r.missing.length?'<ul>'+r.missing.map(x=>'<li>'+esc(x)+'</li>').join("")+'</ul>':'')+(r.warnings?.length?'<p class="muted">'+esc(r.warnings.join(" ")) +'</p>':'')+
     (r.alreadyHeld?'<p>'+esc(r.changedSinceHold?"Already held; source has changed. Do not create a second hold.":"This encounter is already held locally.")+'</p>':'');
    if(r.preparationReady&&!r.alreadyHeld){
     const button=document.createElement("button");button.type="button";button.className="btn primary";button.textContent="Hold locally (no transmission)";
     button.onclick=async()=>{if(busy)return;setBusy(true);alert("Holding locally…");try{await api("hold",payload);await reload();alert("Claim held locally. No transmission or payment posting occurred.");}catch(err){alert(err.message||"Unable to hold claim.");}finally{setBusy(false);}};
     box.append(button);
    }
   }else if(action==="claimmd-demo"){
    content.querySelector("[data-claimmd-result]").innerHTML='<h4>'+esc(r.passed?"Claim.MD test response recognized":"Claim.MD test not passed")+'</h4><p>'+esc(r.message)+'</p><p>Response entries: '+esc(String(r.count))+'</p><strong>Test only; no live claims or payments.</strong>';
   }else if(action==="availity-demo"){
    const summary=r.summary||{},box=content.querySelector("[data-availity-result]");
    const metric=(name,v)=>v===undefined||v===null?"":'<li>'+esc(name)+': '+esc(String(v))+'</li>';
    box.innerHTML='<h4>'+esc(r.passed?"Verified Availity mock response":"Demo test not passed")+'</h4><p>'+esc(r.message)+'</p><p>HTTP '+esc(String(r.httpStatus))+' · Mock confirmation: '+(r.mockConfirmed?"Yes":"No")+(r.documentedScenario?" · Documented scenario":" · Availability probe")+'</p>'+
      '<ul>'+metric("Response status code",summary.statusCode)+metric("Synthetic plans",summary.planCount)+metric("Synthetic claim results",summary.claimCount)+metric("Synthetic payer results",summary.payerCount)+metric("Service lines",summary.serviceLineCount)+metric("Validation messages",summary.validationCount)+'</ul>'+
      (summary.benefits?.length?'<div class="table-wrap"><table><thead><tr><th>Demo benefit</th><th>Network</th><th>Amount</th><th>Total</th><th>Remaining</th><th>Units</th></tr></thead><tbody>'+summary.benefits.map(b=>'<tr>'+[b.type,b.network,b.amount,b.total,b.remaining,b.units].map(v=>'<td>'+esc(v===null||v===undefined?"—":String(v))+'</td>').join("")+'</tr>').join("")+'</tbody></table></div>':'')+
      '<strong>Test data only. Live eligibility and billing remain disabled.</strong>';
   }else if(action==="simulate"){
    content.querySelector("[data-simulation]").innerHTML='<h4>Fictional result</h4><ol>'+r.events.map(x=>'<li>'+esc(x)+'</li>').join("")+'</ol>'+(r.amounts?'<p>Test charge '+esc(money(r.amounts.chargeCents))+' · Test payment '+esc(money(r.amounts.paidCents))+' · Test patient amount '+esc(money(r.amounts.patientCents))+' · Test adjustment '+esc(money(r.amounts.adjustmentCents))+'</p>':'')+'<strong>No real claim transmitted or payment posted.</strong>';
   }else{await reload();}
   alert(action==="onboarding"||action==="route"||action==="claimmd-setup"?"Saved. Live activation remains disabled.":"");
  }catch(err){alert(err.message||"Request failed.");}finally{setBusy(false);}
 });
 content.addEventListener("change",e=>{if(e.target.closest('[data-form-local="preview"]'))content.querySelector("[data-preview]")?.replaceChildren();});
 content.addEventListener("click",e=>{if(e.target.closest('[data-action-local="preference"]')&&!busy){d.close();edgeOpenBillingSetup(clinic);}});
 d.showModal();reload().catch(e=>alert(e.message||"Unable to load clearinghouse workspace."));
}

// ---- Guided billing connection setup: one screen, filled from clinic settings where possible ----
document.addEventListener("click",e=>{const b=e.target.closest("[data-clearinghouse-setup]");if(b){e.preventDefault();edgeOpenBillingSetup(b.dataset.clinic||clinicId);}});
function edgeOpenBillingSetup(clinic){
 if(!edgeClearinghouseAllowed()||document.querySelector("#billing-setup"))return;
 const d=document.createElement("dialog");d.id="billing-setup";d.className="bs-dialog";
 d.setAttribute("aria-labelledby","bs-title");
 const admin=window.EDGE_REAL.me.kind==="admin",sites=(db.clinics||[]).filter(c=>c.access?.status!=="Suspended");
 d.innerHTML='<style>.bs-dialog [hidden]{display:none!important}.bs-dialog{width:min(94vw,980px);max-height:92vh;padding:0;border:1px solid #c9d6dd;border-radius:12px;color:var(--ink);overflow:auto}.bs-dialog::backdrop{background:#0e3a5b88}.bs-top{position:sticky;top:0;z-index:2;background:#fff;border-bottom:1px solid var(--line);padding:16px 22px;display:flex;gap:12px;align-items:center;justify-content:space-between}.bs-top h2{margin:0;font-size:20px}.bs-body{padding:16px 22px}.bs-steps{list-style:none;margin:0 0 16px;padding:0;display:grid;grid-template-columns:repeat(auto-fit,minmax(270px,1fr));gap:8px}.bs-steps li{border:1px solid var(--line);border-left:4px solid #b7791f;border-radius:8px;padding:9px 12px;font-size:13px}.bs-steps li.ok{border-left-color:#2d6b3f}.bs-steps strong{display:block}.bs-steps small{color:var(--muted)}.bs-sec{border:1px solid var(--line);border-radius:10px;padding:14px 16px;margin:0 0 14px;min-width:0}.bs-dialog form>.callout{margin:0 0 14px}.bs-sec legend{font-weight:700;padding:0 6px}.bs-sec>p{margin:0 0 10px;color:var(--muted);font-size:13px}.bs-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:12px;align-items:start}.bs-grid label,.bs-pick{display:block;font-size:13px;font-weight:600}.bs-grid .wide{grid-column:1/-1}.bs-grid input,.bs-grid select,.bs-dialog td input,.bs-pick select{width:100%;margin-top:4px;padding:9px 10px;border:1px solid #b9c7d0;border-radius:7px;background:#fff;font:inherit;font-weight:400}.bs-hint{display:block;font-weight:400;font-size:12px;color:var(--muted);margin-top:3px}.bs-hint.from{color:#1f5c34}.bs-err{display:block;font-weight:600;font-size:12px;color:#b42318;margin-top:3px}.bs-dialog [aria-invalid=true]{border-color:#b42318!important}.bs-foot{position:sticky;bottom:0;background:#fff;border-top:1px solid var(--line);padding:12px 22px;display:flex;gap:10px;align-items:center;flex-wrap:wrap}.bs-foot [role=status]{flex:1;font-size:13px;min-width:180px}.bs-dialog table{width:100%;font-size:13px}.bs-dialog .bs-acts{display:flex;gap:8px;flex-wrap:wrap;margin-top:10px}</style>'+
  '<div class="bs-top"><h2 id="bs-title">Billing connection setup</h2><button type="button" class="btn soft" data-bs-close>Close</button></div><div class="bs-body">'+
  (admin&&sites.length>1?'<label class="bs-pick" style="margin-bottom:14px">Clinic<select data-bs-clinic>'+sites.map(c=>'<option value="'+esc(c.id)+'"'+(c.id===clinic?" selected":"")+'>'+esc(c.name)+'</option>').join("")+'</select></label>':"")+
  '<form novalidate></form></div><div class="bs-foot"><span role="status" aria-live="polite"></span><button type="button" class="btn" data-bs-copy>Copy enrollment details</button><button type="button" class="btn primary" data-bs-save>Save</button></div>';
 document.body.append(d);
 const form=d.querySelector("form"),status=d.querySelector("[role=status]"),save=d.querySelector("[data-bs-save]"),copy=d.querySelector("[data-bs-copy]"),pick=d.querySelector("[data-bs-clinic]");
 let state=null,busy=false,clean="",turn=0;
 const say=t=>{status.textContent=t;};
 const api=body=>EdgeAuth.api("/api/clearinghouse/setup"+(body?"":"?clinic="+encodeURIComponent(clinic)),body?{method:"POST",body:JSON.stringify(body)}:undefined);
 const read=()=>{const f=new FormData(form),values={},providers={};let vendor=state.vendor;for(const [k,v] of f){if(k==="vendor")vendor=v||null;else if(k.startsWith("provider_"))providers[k.slice(9)]=String(v);else values[k]=String(v)}return {vendor,values,providers}};
 const dirty=()=>!!state&&JSON.stringify(read())!==clean;
 const hint=k=>state.sources[k]?'<span class="bs-hint from">From '+esc(state.sources[k])+'. Save to keep it.</span>':"";
 const input=(label,k,attrs="",note="",wide="")=>'<label class="'+wide+'">'+esc(label)+'<input name="'+k+'" value="'+esc(state.values[k])+'" '+attrs+'>'+(hint(k)||(note?'<span class="bs-hint">'+esc(note)+'</span>':""))+'</label>';
 const choose=(label,k,rows,v=state.values[k],dis="")=>'<label>'+esc(label)+'<select name="'+k+'"'+dis+'>'+rows.map(([a,b])=>'<option value="'+esc(a)+'"'+(a===v?" selected":"")+'>'+esc(b)+'</option>').join("")+'</select>'+hint(k)+'</label>';
 function render(){
  const r=state.readiness,here=clinic===clinicId,names={availity:"Availity",inovalon:"Inovalon",claimmd:"Claim.MD"},vendorName=names[state.vendor]||"the clearinghouse";
  form.innerHTML='<ol class="bs-steps">'+r.steps.map((s,i)=>'<li class="'+(s.complete?"ok":"")+'"><strong>'+(i+1)+". "+esc(s.label)+" \u00b7 "+(s.complete?"Complete":"To do")+'</strong><small>'+esc(s.complete?"":"Needed: "+s.missing.join(", "))+'</small></li>').join("")+'<li><strong>7. Live connection \u00b7 Not available yet</strong><small>Turns on after the clearinghouse approves EdgeClinical for production. Nothing is sent until then.</small></li></ol>'+
   (r.clinicReady?callout("This clinic\u2019s details are complete. Live transmission still waits for clearinghouse approval."):r.detailsReady?callout("Practice details are complete. Use Copy enrollment details to register this clinic and enroll with each payer, then add the account IDs in step 5."):"")+
   (state.identifiersOnFile?callout("An NPI or EIN is on file in the private clinic identifiers. Ask the organization administrator to open this screen to fill it in."):"")+
   '<fieldset class="bs-sec"><legend>1. Practice details</legend><p>Enter these exactly as they appear on IRS and NPI (NPPES) records.'+(state.practiceAddress?" Practice location on file: "+esc(state.practiceAddress)+".":"")+'</p><div class="bs-grid">'+
    input("Legal business name","legalName","maxlength=120 autocomplete=off","","wide")+input("Doing business as (if used)","dba","maxlength=120")+choose("Billing as","entity",[["Organization","Group / organization (Type 2 NPI)"],["Individual","Individual provider (Type 1 NPI)"]])+
    input("Billing NPI","npi","inputmode=numeric maxlength=10")+choose("Tax ID type","taxIdType",[["EIN","EIN"],["SSN","SSN"]])+input("Tax ID","taxId","maxlength=11 autocomplete=off")+input("Taxonomy code","taxonomy","maxlength=10","10 characters, ends in X, such as 363LF0000X")+input("Billing phone","phone","type=tel maxlength=30")+
    input("Billing street address","line1","maxlength=160","Street address, not a PO box","wide")+input("Suite / unit","line2","maxlength=80")+input("City","city","maxlength=80")+choose("State","state",[["","Select"],...US_STATES])+input("ZIP+4","zip","maxlength=10 inputmode=numeric","9 digits, such as 37201-1234")+'</div></fieldset>'+
   '<fieldset class="bs-sec"><legend>2. Contacts</legend><p>The billing contact handles enrollment questions. The authorized person can sign for the practice.</p><div class="bs-grid">'+
    input("Billing contact name","contactName","maxlength=80")+input("Billing contact phone","contactPhone","type=tel maxlength=30")+input("Billing contact email","contactEmail","type=email maxlength=120")+
    input("Authorized person","signerName","maxlength=80")+input("Title","signerTitle","maxlength=80","Such as Owner or Practice administrator")+input("Authorized person\u2019s email (optional)","signerEmail","type=email maxlength=120")+'</div></fieldset>'+
   '<fieldset class="bs-sec"><legend>3. Providers</legend><p>Names and NPIs come from Provider credentialing.</p>'+(state.providers.length?'<div class="table-wrap"><table><thead><tr><th>Provider</th><th>NPI</th><th>Taxonomy code</th></tr></thead><tbody>'+state.providers.map(p=>'<tr><td>'+esc(p.name)+'</td><td>'+(p.npiValid?esc(p.npi):'<strong style="color:#b42318">'+(p.npi?"Check NPI: "+esc(p.npi):"Missing")+'</strong>')+'</td><td><input name="provider_'+esc(p.id)+'" value="'+esc(p.taxonomy)+'" maxlength="10" aria-label="Taxonomy code for '+esc(p.name)+'"></td></tr>').join("")+'</tbody></table></div>':"<p>No active providers yet.</p>")+
    (here&&orgAdmin()?'<div class="bs-acts"><button type="button" class="btn small" data-bs-go="providers">Open Provider credentialing</button></div>':"")+'</fieldset>'+
   '<fieldset class="bs-sec"><legend>4. Insurance payers</legend><p>Add each insurance company this clinic bills. Payer IDs come from the clearinghouse payer list.</p>'+(state.payers.length?'<div class="table-wrap"><table><thead><tr><th>Payer</th><th>Payer ID</th><th>Claims enrollment</th><th>Remittance enrollment</th><th></th></tr></thead><tbody>'+state.payers.map(p=>'<tr><td>'+esc(p.name)+'</td><td>'+(p.payerId?esc(p.payerId):p.submit==="Paper"?"Paper claims":'<strong style="color:#b42318">Missing</strong>')+'</td><td>'+esc(p.claims)+'</td><td>'+esc(p.remittance)+'</td><td>'+(here?'<button type="button" class="btn small" data-bs-go="payer" data-id="'+esc(p.id)+'" aria-label="Edit '+esc(p.name)+'">Edit</button>':"")+'</td></tr>').join("")+'</tbody></table></div>':"<p>No payers yet.</p>")+
    (here?'<div class="bs-acts"><button type="button" class="btn small" data-bs-go="payer" data-id="">Add payer</button></div>':"<p>Switch to this clinic in the top bar to add or edit payers.</p>")+'</fieldset>'+
   '<fieldset class="bs-sec"><legend>5. Clearinghouse account</legend><p>'+esc(state.vendor?vendorName.replace(/^./,c=>c.toUpperCase()):"The clearinghouse")+' assigns these IDs after the clinic registers. Leave them blank until then. Never enter a password, API key or secret here.</p><div class="bs-grid">'+
    choose("Clearinghouse","vendor",[["","Choose"],...state.vendors.map(v=>[v,names[v]||v])],state.vendor||"",state.canChooseVendor?"":" disabled")+input(state.vendor==="claimmd"?"Claim.MD account number (optional; NOT AccountKey)":"Customer ID","customerId","maxlength=30 autocomplete=off")+input("Submitter ID","submitterId","maxlength=30 autocomplete=off")+input("Receiver ID","receiverId","maxlength=30 autocomplete=off")+'</div></fieldset>'+
   '<fieldset class="bs-sec"><legend>6. Payer enrollment</legend><p style="margin:0">For Claim.MD, configure each transaction-specific payer ID and enrollment in the Clearinghouse workspace; IDs from other clearinghouses are not copied. For Availity or Inovalon, the EHR creates routes from the payer list.</p></fieldset>';
  clean=JSON.stringify(read());
 }
 async function load(){const g=++turn;say("Loading\u2026");save.disabled=copy.disabled=true;try{const r=await api();if(g!==turn||!d.open)return;state=r;render();say("");save.disabled=copy.disabled=false;}catch(e){if(g===turn){state=null;form.innerHTML="";say(e.message||"Couldn\u2019t load billing setup.");}}}
 async function store(){
  if(busy||!state)return false;busy=true;save.disabled=copy.disabled=true;if(pick)pick.disabled=true;say("Saving\u2026");
  form.querySelectorAll(".bs-err").forEach(x=>x.remove());form.querySelectorAll("[aria-invalid]").forEach(x=>x.removeAttribute("aria-invalid"));
  try{
   const r=await api({clinic,rev:state.rev,...read()});
   if(!r.saved){let first=null;for(const [k,m] of Object.entries(r.errors)){const el=form.elements[k];if(!el)continue;el.setAttribute("aria-invalid","true");const s=document.createElement("span");s.className="bs-err";s.textContent=m;el.after(s);first??=el;}first?.focus();say("Not saved. Fix the highlighted entries.");return false;}
   window.EdgeSync?.accept?.("billingProfiles",r.billingProfile);state=r.setup;render();window.render?.();say("Saved."+(state.readiness.detailsReady?"":" You can finish the rest later."));return true;
  }catch(e){say(e.message||"Couldn\u2019t save. Try again.");return false;}finally{busy=false;save.disabled=copy.disabled=!state;if(pick)pick.disabled=false;}
 }
 const leave=()=>!dirty()||confirm("Close without saving your changes?");
 function summary(){
  const v=read().values,line=(a,b)=>a+": "+(b||"(missing)");
  return ["Clinic enrollment details",line("Legal business name",v.legalName),v.dba?line("Doing business as",v.dba):"",line("Type",v.entity),line("Billing NPI",v.npi),v.taxIdType==="SSN"?"Tax ID: SSN on file, enter it directly on the form":line("Tax ID (EIN)",v.taxId),line("Taxonomy",v.taxonomy),line("Billing address",[v.line1,v.line2,v.city,[v.state,v.zip].filter(Boolean).join(" ")].filter(Boolean).join(", ")),state.practiceAddress?line("Practice location",state.practiceAddress):"",line("Billing phone",v.phone),"",line("Billing contact",v.contactName),line("Contact phone",v.contactPhone),line("Contact email",v.contactEmail),line("Authorized person",[v.signerName,v.signerTitle].filter(Boolean).join(", ")),v.signerEmail?line("Authorized person email",v.signerEmail):"",v.customerId?line("Clearinghouse customer ID",v.customerId):"","","Providers",...state.providers.map(p=>"- "+p.name+", NPI "+(p.npi||"(missing)")+", taxonomy "+(form.elements["provider_"+p.id]?.value||"(missing)")),"","Payers",...state.payers.map(p=>"- "+p.name+", payer ID "+(p.payerId||"(missing)"))].filter((x,i,a)=>x!==""||a[i-1]!=="").join("\n");
 }
 save.onclick=store;form.onsubmit=e=>{e.preventDefault();store();};
 copy.onclick=async()=>{try{await navigator.clipboard.writeText(summary());say("Copied. It includes the tax ID, so paste it only into enrollment forms.");}catch{say("Couldn\u2019t copy. Check your browser\u2019s clipboard permission.");}};
 if(pick)pick.onchange=()=>{if(dirty()&&!confirm("Switch clinics without saving your changes?")){pick.value=clinic;return;}clinic=pick.value;load();};
 d.querySelector("[data-bs-close]").onclick=()=>{if(!busy&&leave())d.close();};
 d.addEventListener("cancel",e=>{if(e.target===d&&(busy||!leave()))e.preventDefault();});
 d.addEventListener("close",()=>{turn++;d.remove();},{once:true});
 form.addEventListener("click",async e=>{
  const b=e.target.closest("[data-bs-go]");if(!b||busy)return;
  if(dirty()&&!await store())return;
  d.close();
  if(b.dataset.bsGo==="providers"){nav("credentialing");return;}
  payerForm(b.dataset.id||undefined);
  // Come straight back here when the payer window closes.
  const root=document.querySelector("#modal-root");if(!root?.firstElementChild)return;
  const back=clinic,seen=new MutationObserver(()=>{if(root.firstElementChild)return;seen.disconnect();Promise.resolve(window.EdgeSync?.flush?.()).catch(()=>{}).then(()=>{if(clinicId===back&&!root.firstElementChild)edgeOpenBillingSetup(back);});});seen.observe(root,{childList:true});
 });
 d.showModal();load();
}
