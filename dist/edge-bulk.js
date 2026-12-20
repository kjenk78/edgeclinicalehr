"use strict";
window.EdgeBulk=(()=>{
  const h=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const ref=name=>{
    const n=String(name??"").toLowerCase().replace(/[^a-z0-9]+/g," ").trim();
    const hits=[
      ["II",/\b(?:adderall|amphetamine|dextroamphetamine|lisdexamfetamine|methylphenidate|dexmethylphenidate|oxycodone|hydrocodone|morphine|hydromorphone|fentanyl|methadone)\b/],
      ["III",/\b(?:testosterone|buprenorphine|ketamine)\b/],
      ["IV",/\b(?:phentermine|adipex p|lomaira|alprazolam|clonazepam|lorazepam|diazepam|temazepam|zolpidem|tramadol|modafinil|armodafinil)\b/],
      ["V",/\b(?:pregabalin|lacosamide)\b/]
    ].filter(([,p])=>p.test(n));return hits.length===1?hits[0][0]:null;
  };
  const badge=name=>{const s=ref(name);return s?'<span class="badge amber" title="Reference match; confirm exact product and state schedule">Controlled · Schedule '+s+'</span>':'<small>Schedule not verified</small>'};
  const $=id=>document.getElementById(id);
  let active;
  const clinic=()=>active?.ctx.clinic;
  const api=(s,action,body)=>EdgeAuth.api("/api/bulk-inventory/"+action+(body?"":"?"+new URLSearchParams({clinic:s.ctx.clinic})),body?{method:"POST",body:JSON.stringify({clinic:s.ctx.clinic,...body})}:undefined);
  const valid=s=>active===s&&s.ctx.valid()&&$("bulk-root")?.dataset.session===s.id;
  const msg=(s,t)=>{if(valid(s))$("bulk-message").textContent=t};
  const input=(id,label,type="text",v="",attr="")=>'<label>'+h(label)+'<input class="input" id="'+id+'" type="'+type+'" value="'+h(v)+'" '+attr+'></label>';
  const number=(id,label,v)=>input(id,label,"number",v,'min="0" step="1"');
  const val=id=>$(id).value;
  const num=id=>Number(val(id));
  const btn=(id,label)=>'<button class="btn" type="button" id="'+id+'">'+h(label)+'</button>';
  async function open(ctx){
    const me=window.EDGE_REAL?.me;
    if(!(me?.kind==="admin"||me?.kind==="staff"&&me.role==="Subadministrator"&&me.clinic===ctx.clinic))return ctx.toast("Restricted to clinic administrators.");
    const s=active={ctx,id:crypto.randomUUID()};
    ctx.modal("Bulk inventory & controlled-substance tracking",'<div id="bulk-root" data-session="'+h(s.id)+'"><div class="callout warn"><strong>Fictional workflow pilot — not actual dispensing.</strong><p>Do not enter real inventory, suppliers, prescriptions or patient data. This ledger is isolated from production stock and CSMD.</p></div><p>Identify recognized controlled medications by name; verify exact NDC and schedule. <a href="https://www.fda.gov/drugs/drug-approvals-and-databases/national-drug-code-directory" target="_blank" rel="noopener noreferrer">FDA NDC directory</a> · <a href="https://www.deadiversion.usdoj.gov/schedules/orangebook/orangebook.pdf" target="_blank" rel="noopener noreferrer">DEA schedules</a></p><div class="heading-actions">'+btn("bulk-receive","Receive fictional shipment")+btn("bulk-refresh","Refresh")+btn("bulk-export","Export test audit")+'</div><p id="bulk-message" role="status" class="muted">Loading…</p><div id="bulk-editor"></div><div id="bulk-data"></div></div>',"","Close",true);
    $("bulk-receive").onclick=()=>receive(s);
    $("bulk-refresh").onclick=()=>load(s);
    $("bulk-export").onclick=async()=>{try{const r=await api(s,"export");if(!valid(s))return;const u=URL.createObjectURL(new Blob([JSON.stringify(r,null,2)],{type:"application/json"})),a=document.createElement("a");a.href=u;a.download="FICTIONAL-bulk-audit-"+s.ctx.date+".json";a.click();setTimeout(()=>URL.revokeObjectURL(u),1000)}catch(e){msg(s,e.message)}};
    await load(s);
  }
  function edit(s,title,html,action,body){
    if(!valid(s))return;
    const request=crypto.randomUUID();
    $("bulk-editor").innerHTML='<div class="panel" style="padding:16px;margin:12px 0"><h3>'+h(title)+'</h3>'+html+'<label class="check"><input type="checkbox" id="bulk-confirm"> I confirm this is fictional test data and verified counts.</label><div class="heading-actions">'+btn("bulk-save","Save test entry")+btn("bulk-cancel","Cancel")+'</div></div>';
    $("bulk-cancel").onclick=()=>{$("bulk-editor").innerHTML=""};
    $("bulk-save").onclick=async()=>{const b=$("bulk-save");if(!$("bulk-confirm").checked)return msg(s,"Confirm fictional transaction.");b.disabled=true;try{await api(s,action,{...body(),request,confirmed:true});if(valid(s)){$("bulk-editor").innerHTML="";await load(s)}}catch(e){msg(s,e.message);b.disabled=false}};
  }
  function receive(s){
    edit(s,"Receive a fictional shipment",'<div class="form-grid">'+input("bulk-name","Medication","text","Phentermine")+input("bulk-strength","Strength / form","text","Example tablet")+input("bulk-manufacturer","Manufacturer","text","Fictional manufacturer")+input("bulk-ndc","NDC (test placeholder)","text","00000-0000-00")+input("bulk-supplier","Supplier","text","Fictional supplier")+input("bulk-invoice","Invoice / PO","text","TEST-"+crypto.randomUUID().slice(0,8))+input("bulk-lot","Original lot","text","TEST-LOT-01")+input("bulk-received","Date received","date",s.ctx.date)+input("bulk-expiry","Source expiration","date","")+'<label>Schedule <select id="bulk-schedule" class="input">'+["Unclassified","II","III","IV","V","Noncontrolled"].map(x=>'<option'+(x==="IV"?" selected":"")+'>'+x+'</option>').join("")+'</select></label>'+number("bulk-containers","Bulk containers",1)+number("bulk-per","Units per container",3000)+number("bulk-physical","Exact received tablet count",3000)+'</div><p id="bulk-schedule-hint">Reference match: Schedule IV — verify exact product.</p><button type="button" class="btn" id="bulk-ndc-lookup">Check package NDC with FDA</button><p id="bulk-ndc-result" role="status"></p>',"receive",()=>({name:val("bulk-name"),strength:val("bulk-strength"),manufacturer:val("bulk-manufacturer"),ndc:val("bulk-ndc"),supplier:val("bulk-supplier"),invoice:val("bulk-invoice"),lotNumber:val("bulk-lot"),received:val("bulk-received"),expiry:val("bulk-expiry"),schedule:val("bulk-schedule"),containers:num("bulk-containers"),unitsPerContainer:num("bulk-per"),physicalCount:num("bulk-physical")}));
    $("bulk-ndc-lookup").onclick=async()=>{const b=$("bulk-ndc-lookup"),o=$("bulk-ndc-result"),ndc=val("bulk-ndc");b.disabled=true;o.textContent="Checking public FDA directory…";try{const r=await EdgeAuth.api("/api/bulk-inventory/lookup?"+new URLSearchParams({clinic:s.ctx.clinic,ndc}));if(valid(s)&&$("bulk-ndc-result")===o&&val("bulk-ndc")===ndc)o.textContent=r.status+(r.matches.length?" · "+r.matches.map(x=>x.product+" / "+x.brand+" / "+x.labeler+" / "+x.schedule).join("; "):"");}catch(e){o.textContent=e.message}finally{b.disabled=false}};
    $("bulk-name").oninput=()=>{const x=ref(val("bulk-name"));$("bulk-schedule").value=x||"Unclassified";$("bulk-schedule-hint").textContent=x?"Reference match: Schedule "+x+" — verify exact product.":"No reliable reference match. Verify exact product against authoritative sources."};
  }
  function pack(s,l){
    edit(s,"Prepare fictional vials from lot "+l.lotNumber,'<p>Loose units available: <strong>'+h(l.loose)+'</strong>. All child vials retain the original shipment and lot.</p><div class="form-grid">'+number("bulk-v1","Vials – size A",10)+number("bulk-u1","Tablets per vial – A",45)+number("bulk-v2","Vials – size B (optional)",12)+number("bulk-u2","Tablets per vial – B",30)+input("bulk-bud","Verified package expiration","date",l.expiry)+number("bulk-physical","Exact number of units transferred",810)+'</div><p id="bulk-pack-preview"></p>',"pack",()=>({lot:l.lot,lines:[{vials:num("bulk-v1"),units:num("bulk-u1")},{vials:num("bulk-v2"),units:num("bulk-u2")}].filter(x=>x.vials!==0),physicalCount:num("bulk-physical"),expiry:val("bulk-bud")}));
    const preview=()=>{const a=num("bulk-v1")*num("bulk-u1")+num("bulk-v2")*num("bulk-u2");$("bulk-pack-preview").textContent="Transfer "+a+" units; "+(l.loose-a)+" loose remain. Total tablets on hand unchanged."};
    for(const id of ["bulk-v1","bulk-u1","bulk-v2","bulk-u2"])$(id).oninput=preview;preview();
  }
  function physical(s,l){
    edit(s,"Record exact fictional physical count",'<p>Expected: '+h(l.loose)+' loose and '+h(l.prepared)+' units in prepared packages.</p><div class="form-grid">'+number("bulk-loose","Actual loose tablet count",l.loose)+number("bulk-prepared","Actual total tablets in prepared vials",l.prepared)+'<label>Timing <select class="input" id="bulk-period"><option>Spot check</option><option>Opening</option><option>Closing</option></select></label></div><p>Variances are recorded, never silently adjusted.</p>',"count",()=>({lot:l.lot,loose:num("bulk-loose"),prepared:num("bulk-prepared"),period:val("bulk-period")}));
  }
  function adjust(s,l){
    const ps=l.packages.filter(p=>p.state==="Prepared");
    edit(s,"Adjust fictional stock",'<p>Existing loose count '+h(l.loose)+'. Enter corrected count and optionally mark individual prepared vials removed. An adjustment never erases history.</p>'+number("bulk-after","Verified actual loose count",l.loose)+'<label>Required adjustment comments<textarea class="input" id="bulk-reason" maxlength="500"></textarea></label><div style="max-height:180px;overflow:auto">'+ps.map(p=>'<label class="check"><input type="checkbox" data-remove="'+h(p.id)+'"> Remove '+h(p.id.slice(0,8))+' · '+h(p.units)+' units</label>').join("")+'</div>',"adjust",()=>({lot:l.lot,before:l.loose,after:num("bulk-after"),reason:val("bulk-reason"),removedPackages:[...$("bulk-editor").querySelectorAll("[data-remove]:checked")].map(x=>x.dataset.remove)}));
  }
  function dispense(s,l){
    const ps=l.packages.filter(p=>p.state==="Prepared");
    edit(s,"Simulate supplying prepared vials",'<p>Fictional case only. No patient chart or actual dispensing transaction is created.</p><div class="form-grid"><label>Test prescriber<select class="input" id="bulk-prescriber"><option>TEST-PRESCRIBER-A</option><option>TEST-PRESCRIBER-B</option></select></label><label>Test dispensing staff<select class="input" id="bulk-dispenser"><option>TEST-STAFF-A</option><option>TEST-STAFF-B</option></select></label></div><div style="max-height:250px;overflow:auto">'+ps.map(p=>'<label class="check"><input type="checkbox" data-package="'+h(p.id)+'"> '+h(p.id.slice(0,8))+' · '+h(p.units)+' units · expiration '+h(p.expiry)+'</label>').join("")+'</div>',"test-dispense",()=>({lot:l.lot,prescriber:val("bulk-prescriber"),dispenser:val("bulk-dispenser"),packages:[...$("bulk-editor").querySelectorAll("[data-package]:checked")].map(x=>x.dataset.package)}));
  }
  async function load(s){
    if(!valid(s))return;
    const token=s.token=crypto.randomUUID();msg(s,"Loading fictional ledger…");
    try{const r=await api(s,"status");if(!valid(s)||s.token!==token)return;
      $("bulk-receive").disabled=$("bulk-export").disabled=!r.enabled;
      if(!r.enabled){$("bulk-data").innerHTML="<p>Enable EDGE_BULK_PILOT=1 only in a separate test environment to exercise this workflow.</p>";return msg(s,"Test pilot disabled.");}
      const totals=r.lots.reduce((a,l)=>[a[0]+l.loose,a[1]+l.prepared,a[2]+l.onHand], [0,0,0]);
      $("bulk-data").innerHTML='<div class="stats">'+["Loose units","Prepared units","Total on hand"].map((x,i)=>'<div class="stat"><span>'+x+'</span><strong>'+h(totals[i])+'</strong></div>').join("")+'</div><h3>Shipment & vial traceability</h3>'+r.lots.map(l=>'<section class="panel" style="padding:14px;margin:10px 0"><h3>'+h(l.name)+' '+h(l.strength)+' · '+h(l.schedule)+'</h3><p>'+h(l.manufacturer)+' · '+h(l.ndc)+' · lot '+h(l.lotNumber)+' · source expiration '+h(l.expiry)+'</p><p>Supplier '+h(l.supplier)+' · invoice '+h(l.invoice)+' · received '+h(l.received)+' · '+h(l.containers)+' × '+h(l.unitsPerContainer)+' = '+h(l.initial)+' units</p><p><strong>'+h(l.loose)+' loose · '+h(l.packages.filter(p=>p.state==="Prepared").length)+' prepared vials ('+h(l.prepared)+' units) · '+h(l.onHand)+' on hand</strong> · '+h(l.supplied)+' fictional supplied units</p><div class="heading-actions"><button type="button" class="btn" data-pack="'+h(l.lot)+'">Prepare vials</button><button type="button" class="btn" data-count="'+h(l.lot)+'">Physical count</button><button type="button" class="btn" data-adjust="'+h(l.lot)+'">Adjust inventory</button><button type="button" class="btn" data-dispense="'+h(l.lot)+'">Simulated dispense</button></div><details><summary>Individual vial trace</summary><div class="table-wrap"><table><thead><tr><th>Vial ID</th><th>Quantity</th><th>Expiration</th><th>Status</th></tr></thead><tbody>'+l.packages.map(p=>'<tr><td>'+h(p.id)+'</td><td>'+h(p.units)+'</td><td>'+h(p.expiry)+'</td><td>'+h(p.state)+(p.case?' · '+h(p.case):'')+'</td></tr>').join("")+'</tbody></table></div></details></section>').join("")+'<h3>Append-only test event history</h3><div class="table-wrap"><table><thead><tr><th>Sequence</th><th>Date & time</th><th>Action</th><th>Recorded by</th><th>Quantity / variance</th></tr></thead><tbody>'+r.events.slice(-100).reverse().map(e=>'<tr><td>'+h(e.seq)+'</td><td>'+h(e.at)+'</td><td>'+h(e.type)+'</td><td>'+h(e.actorName)+'</td><td>'+h(e.type==="count"?("Loose "+e.varianceLoose+" / prepared "+e.variancePrepared):e.type==="adjust"?("Loose "+e.delta+" / vials removed "+e.removedUnits+" · "+e.reason):e.type==="test-dispense"?(e.units+" · "+e.prescriber+" / "+e.dispenser):e.units)+'</td></tr>').join("")+'</tbody></table></div>';
      for(const [attr,fn] of [["pack",pack],["count",physical],["dispense",dispense],["adjust",adjust]])$("bulk-data").querySelectorAll("[data-"+attr+"]").forEach(b=>b.onclick=()=>fn(s,r.lots.find(l=>l.lot===b.dataset[attr])));
      msg(s,"Fictional ledger only. "+r.events.length+" entries recorded.");
    }catch(e){msg(s,e.message)}
  }
  return {open,clinic,badge,reference:ref};
})();
