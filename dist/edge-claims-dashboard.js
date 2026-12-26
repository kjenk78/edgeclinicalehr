function edgeClaimsDashboard(rows){
 const count=s=>rows.filter(x=>x.status===s).length;
 const gross=rows.reduce((sum,x)=>sum+(Number.isFinite(Number(x.charge))?Number(x.charge):0),0);
 return '<section class="settings-card" style="margin-bottom:18px"><h2>Claims management</h2><p class="muted">Local worksheet activity only. Insurance transmission and posting are disabled.</p><div class="stats">'+stat("Draft worksheets",count("Draft"),"note","Needs review")+stat("Ready worksheets",count("Ready"),"check","Local export only")+stat("Gross worksheet charges","$"+gross.toFixed(2),"wallet","Not insurance receivables")+'</div><div class="heading-actions">'+btn("Patient accounts","ledgergo","wallet","soft")+btn("Ready batch","claimbatch","billing","soft")+btn("Clearinghouse setup",window.EdgeInsuranceSetup?"insurancesetup":"nav:integrations","settings","soft")+(edgeClearinghouseAllowed()?'<button type="button" class="btn primary" data-clearinghouse-workspace>Clearinghouse workspace</button>':"")+'</div><div class="divider"></div><div class="section-grid">'+["Transmission queue","Insurance remittances","Denials & rejections","Insurance accounts receivable"].map(label=>'<div class="file-row"><strong>'+label+'</strong><small>Not active — integration required</small></div>').join("")+'</div></section>';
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
  content.innerHTML='<section class="settings-card" style="margin-bottom:16px"><h3>'+esc(r.clinicName||clinic)+' · '+esc(vendor==="inovalon"?"Inovalon":vendor==="availity"?"Availity":"No clearinghouse selected")+'</h3><p><strong>Test preparation only</strong> · Live connection unavailable</p>'+
    (!vendor?'<p>Choose a preferred clearinghouse using Insurance setup.</p>':'')+
    (r.canConfigure&&window.EdgeInsuranceSetup?'<button type="button" class="btn soft" data-action-local="preference">Insurance setup</button>':'')+
    (vendor&&r.canConfigure?'<form data-form-local="onboarding" '+grid+'>'+label("Planned transport",select("transport",r.transports.map(x=>[x,x==="api"?"API":x==="sftp"?"SFTP":x==="batch"?"Batch files":"Manual upload"]),r.config.transport||""))+label("Vendor onboarding (self-reported)",select("accountStage",stages.map(x=>[x,x]),r.config.accountStage))+'<button class="btn primary" type="submit">Save onboarding</button></form>':'')+
    '<p class="muted">No credentials or API URLs are entered here. Vendor verification and production approval must occur separately.</p><div '+grid+'>'+
    [["Billing profile",yn(check.billingProfile)],["Billing NPI",yn(check.billingNpi)],["Billing tax ID",yn(check.billingTin)],["Clinic NPI",yn(check.clinicNpiOnFile)],["Clinic EIN",yn(check.clinicEinOnFile)],["EDI submitter ID",yn(check.submitterId)],["EDI receiver ID",yn(check.receiverId)],["Rendering providers with NPI",String(check.renderingProviders)]].map(([k,v])=>'<div class="file-row"><strong>'+esc(k)+'</strong><small>'+esc(v)+'</small></div>').join("")+'</div></section>'+
    '<section class="settings-card" style="margin-bottom:16px"><h3>Payer routes & enrollment</h3><p class="muted">Use the clinic’s existing payer list. Enrollment status is staff-recorded, not verified by the vendor.</p>'+
    (vendor&&r.canConfigure&&r.payers.length?'<form data-form-local="route" '+grid+'>'+label("Clinic payer",select("payer",r.payers.map(p=>[p.id,p.name]),""))+label("Transaction",select("transaction",tx.map(x=>[x,x]),"837P"))+label("Vendor payer ID",'<input class="input" name="externalPayerId" required maxlength="40" pattern="[A-Za-z0-9._\\-]+" style="width:100%">')+label("Enrollment",select("enrollment",enrollment.map(x=>[x,x]),"Not started"))+'<button type="submit" class="btn primary">Save payer route</button></form>':'')+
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
  const routeForm=content.querySelector('[data-form-local="route"]');
  if(routeForm){
   const update=()=>{
    const f=routeForm.elements,p=r.payers.find(p=>p.id===f.payer.value),old=r.routes.find(x=>x.payer===f.payer.value&&x.transaction===f.transaction.value);
    f.externalPayerId.value=old?.externalPayerId||(f.transaction.value==="837P"?p?.professionalId:f.transaction.value==="837I"?p?.institutionalId:"")||"";
    f.enrollment.value=old?.enrollment||"Not started";
   };
   routeForm.elements.payer.onchange=update;routeForm.elements.transaction.onchange=update;update();
  }
 }
 async function reload(){alert("Loading clearinghouse workspace…");const r=await api("overview");if(!d.open)return;render(r);alert("");}
 content.addEventListener("submit",async e=>{
  const f=e.target,action=f.dataset.formLocal;
  if(!action)return;e.preventDefault();if(busy)return;
  const payload=Object.fromEntries(new FormData(f));if(payload.patientStatus==="")delete payload.patientStatus;
  if(action==="preview")content.querySelector("[data-preview]").replaceChildren();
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
   alert(action==="onboarding"||action==="route"?"Saved. Live activation remains disabled.":"");
  }catch(err){alert(err.message||"Request failed.");}finally{setBusy(false);}
 });
 content.addEventListener("change",e=>{if(e.target.closest('[data-form-local="preview"]'))content.querySelector("[data-preview]")?.replaceChildren();});
 content.addEventListener("click",e=>{if(e.target.closest('[data-action-local="preference"]')&&!busy){d.close();window.EdgeInsuranceSetup.open();}});
 d.showModal();reload().catch(e=>alert(e.message||"Unable to load clearinghouse workspace."));
}
