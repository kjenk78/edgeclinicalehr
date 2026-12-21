"use strict";
window.EdgeCSMD = (() => {
  let active = null;
  const api=(action,q,body)=>EdgeAuth.api("/api/csmd/"+action+(q?"?"+new URLSearchParams(q):""),body?{method:"POST",body:JSON.stringify(body)}:undefined);
  const h = s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const el=id=>document.getElementById(id);
  const valid=s=>active===s&&s.ctx.valid()&&el("csmd-root")?.dataset.session===s.id;
  const message=(s,t)=>{if(valid(s))el("csmd-message").textContent=t};
  const clinic=()=>active?.ctx.clinic;
  const schedules=["II","III","IV","V","Noncontrolled"];
  async function open(ctx){
    const me=window.EDGE_REAL?.me;
    if(!me||!(me.kind==="admin"||(me.kind==="staff"&&me.role==="Subadministrator"&&me.clinic===ctx.clinic)))return ctx.toast("CSMD reporting requires a clinic administrator.");
    const s=active={ctx,id:crypto.randomUUID(),date:ctx.date};
    ctx.modal("Tennessee CSMD reporting",'<div id="csmd-root" data-session="'+h(s.id)+'"><div class="callout warn"><strong>Registration and validation pilot — live reporting disabled.</strong><p>No automatic submission or real-patient report export is available. Continue existing required state reporting.</p></div><p><a href="https://www.tnrxreport.com/NewRegistration.aspx" rel="noopener noreferrer" target="_blank">Register as a Tennessee submitter</a> · <a href="https://www.tn.gov/health/licensure/csmd.html" rel="noopener noreferrer" target="_blank">Tennessee CSMD</a></p><div class="heading-actions"><label>Dispensing date <input class="input" type="date" id="csmd-date" value="'+h(s.date)+'"></label><button type="button" class="btn" id="csmd-refresh">Refresh queue</button></div><p class="muted" role="status" id="csmd-message">Loading saved records…</p><div id="csmd-data"></div><h3>Format review (fictional data only)</h3><p>Candidate ASAP 4.2A test files contain deliberately invalid fictional identifiers; use for offline review. Do not upload until Tennessee provides approved test instructions.</p><div class="heading-actions"><button type="button" class="btn" data-fixture="dispense">Download fictional dispense test</button><button type="button" class="btn" data-fixture="zero">Download fictional zero test</button></div></div>',"","Close",true);
    el("csmd-refresh").onclick=()=>{s.date=el("csmd-date").value;load(s)};
    el("csmd-root").querySelectorAll("[data-fixture]").forEach(b=>b.onclick=async()=>{
      try {
        b.disabled=true;
        const r=await api("test",{clinic:ctx.clinic,kind:b.dataset.fixture});
        if(!valid(s)||!r.testOnly) return;
        const a=document.createElement("a"),u=URL.createObjectURL(new Blob([r.content],{type:"text/plain"}));
        a.href=u;a.download=r.filename;a.click();setTimeout(()=>URL.revokeObjectURL(u),1000);
        message(s,r.warning);
      } catch(e){message(s,e.message)} finally {b.disabled=false}
    });
    await load(s);
  }
  async function load(s){
    if(!valid(s))return;
    const loadId=s.loadId=crypto.randomUUID();el("csmd-data").innerHTML="";message(s,"Loading saved dispensing records…");
    try{
      const r=await api("status",{clinic:s.ctx.clinic,date:s.date});
      if(!valid(s)||s.loadId!==loadId)return;
      const data=el("csmd-data");
      data.innerHTML='<div class="callout"><strong>Clinic reporting configuration</strong><p>'+h(r.siteSetup?.status||"Not configured")+' · live transmission disabled. Organization administrators can review clinic setup in Administrator console.</p></div><h3>Stock classification</h3><p>Verify each item’s schedule and NDC against the product label. No medication is classified by name alone.</p><div class="table-wrap"><table><thead><tr><th>Stock item</th><th>Classification</th><th></th></tr></thead><tbody>'+r.items.map(i=>'<tr><td>'+h(i.name)+'<small>'+h(i.strength)+'</small></td><td>'+h(i.schedule)+'<small>'+h(i.ndc)+'</small></td><td><button class="btn small" type="button" data-classify="'+h(i.id)+'">Verify / edit</button></td></tr>').join("")+'</tbody></table></div>'+(r.items.length?"":"<p>No stock items recorded.</p>")+'<h3>Dispensing readiness · '+h(r.date)+'</h3><p>'+h(r.notice)+'</p><div class="table-wrap"><table><thead><tr><th>Medication / record</th><th>Quantity</th><th>Readiness</th><th></th></tr></thead><tbody>'+r.events.map(d=>'<tr><td>'+h(d.name)+'<small>'+h(d.strength)+' · '+h(d.id)+' · '+h(d.date)+'</small></td><td>'+h(d.quantity)+' '+h(d.unit)+'</td><td>'+h(d.status)+'<small>'+h(d.reason)+'</small></td><td>'+(d.canReview?'<button class="btn small" type="button" data-review="'+h(d.id)+'">Review</button>':"")+'</td></tr>').join("")+'</tbody></table></div>'+(r.events.length?"":"<p>No saved dispensing entries for this date. This is not a certified zero report.</p>")+'<div id="csmd-edit"></div>';
      data.querySelectorAll("[data-classify]").forEach(b=>b.onclick=()=>edit(s,r.items.find(i=>i.id===b.dataset.classify),"catalog"));
      data.querySelectorAll("[data-review]").forEach(b=>b.onclick=()=>edit(s,r.events.find(i=>i.id===b.dataset.review),"review"));
      message(s,r.events.length+" recorded event(s) · "+r.reviewCount+" require further reporting assessment. Live submission disabled.");
    }catch(e){message(s,e.message);}
  }
  function edit(s,row,type){
    if(!valid(s)||!row)return;
    const body=el("csmd-edit"),catalog=type==="catalog";
    body.innerHTML='<div class="panel" style="padding:14px;margin:12px 0"><h3>'+h(row.name)+' · '+(catalog?"Verify classification":"Review actual supply")+'</h3>'+
      (catalog?'<label>Schedule <select id="csmd-choice" class="input"><option value="">Select</option>'+schedules.map(x=>'<option '+(row.schedule===x?"selected":"")+'>'+h(x)+'</option>').join("")+'</select></label><label>11-digit NDC (optional for compounded products) <input id="csmd-ndc" class="input" inputmode="numeric" value="'+h(row.ndc)+'" maxlength="11"></label>':
        '<label>Disposition <select id="csmd-choice" class="input"><option value="">Select</option><option value="confirmed">Actually supplied to patient</option><option value="excluded">Potentially exempt / not reportable</option></select></label><label>Potential exclusion reason <select id="csmd-reason" class="input"><option value="">Select if applicable</option><option>Administered in clinic — verify exemption</option><option>Other potential exemption — state review required</option></select></label>')+
      '<label class="check"><input type="checkbox" id="csmd-confirm"> I verified this against the actual product or dispensing record.</label><div class="heading-actions"><button class="btn primary" type="button" id="csmd-save">Save verification</button><button class="btn" type="button" id="csmd-cancel">Cancel</button></div></div>';
    body.scrollIntoView({block:"nearest"});
    el("csmd-cancel").onclick=()=>{body.innerHTML=""};
    el("csmd-save").onclick=async()=>{
      const b=el("csmd-save"),choice=el("csmd-choice").value,confirmed=el("csmd-confirm").checked;
      if(!confirmed)return message(s,"Verify the information before saving.");
      const data=catalog?{item:row.id,schedule:choice,ndc:el("csmd-ndc").value}:{dispense:row.id,disposition:choice,reason:el("csmd-reason").value};
      b.disabled=true;
      try{await api(type,null,{clinic:s.ctx.clinic,...data,confirmed});await load(s)}catch(e){message(s,e.message);b.disabled=false}
    };
  }
  return {open,clinic};
})();
