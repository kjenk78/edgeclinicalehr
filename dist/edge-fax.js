// Outbound fax: choose records, preview the exact document, then send. The workspace's own print
// layouts are converted to plain text blocks, so a fax carries the same content as a printed copy.
window.EdgeFax=(()=>{
"use strict";
const BLOCK=new Set(["P","DIV","SECTION","ARTICLE","HEADER","FOOTER","UL","OL","LI","TABLE","DL","H1","H2","H3","H4","SVG"]);
const tag=n=>n.tagName.toUpperCase(),clean=t=>String(t||"").replace(/[ \t\u00a0]+/g," ").replace(/ *\n */g,"\n").trim();
// Text of an element, keeping line breaks and leaving out nested lists and drawings.
function text(el){let out="";for(const n of el.childNodes){if(n.nodeType===3)out+=n.nodeValue;else if(n.nodeType===1){const t=tag(n);if(t==="BR")out+="\n";else if(!["UL","OL","SVG","SCRIPT","STYLE","BUTTON"].includes(t)){const s=text(n);out+=BLOCK.has(t)&&out&&!/\s$/.test(out)?" "+s:s}}}return out}
const PROPS=["fill","stroke","stroke-width","opacity","display","font-size","font-weight","font-family","text-anchor","fill-opacity","stroke-opacity","stroke-linecap","stroke-linejoin"];
async function drawing(svg){
  const box=svg.viewBox?.baseVal,rect=svg.getBoundingClientRect(),w=box?.width||rect.width,h=box?.height||rect.height;if(!w||!h)return null;
  const copy=svg.cloneNode(true),from=[svg,...svg.querySelectorAll("*")],to=[copy,...copy.querySelectorAll("*")];
  from.forEach((n,i)=>{const s=getComputedStyle(n);for(const p of PROPS)to[i].style.setProperty(p,s.getPropertyValue(p))});
  copy.setAttribute("xmlns","http://www.w3.org/2000/svg");copy.setAttribute("width",w*2);copy.setAttribute("height",h*2);copy.style.filter="none";
  const url=URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(copy)],{type:"image/svg+xml"}));
  try{const img=new Image();img.src=url;await img.decode();const c=document.createElement("canvas");c.width=Math.ceil(w*2);c.height=Math.ceil(h*2);const x=c.getContext("2d");x.fillStyle="#fff";x.fillRect(0,0,c.width,c.height);x.drawImage(img,0,0,c.width,c.height);return c.toDataURL("image/png").split(",")[1]}finally{URL.revokeObjectURL(url)}
}
async function toBlocks(html){
  const host=document.createElement("div");host.style.cssText="position:fixed;left:-10000px;top:0;width:800px";host.setAttribute("aria-hidden","true");host.innerHTML=html;document.body.append(host);
  const out=[],put=(t,v)=>{v=clean(v);if(v)out.push({t,text:v})};
  async function walk(el){
    if(el.matches(".doc-letterhead,.doc-footer,.doc-rule,.doc-demo,.doc-logo,button,script,style"))return;const t=tag(el);
    if(t==="SVG"){if(el.closest(".sig-check,.tiny"))return;const data=await drawing(el);if(!data)throw Error("A drawing in this note couldn't be prepared. Print it instead.");out.push({t:"img",data});return}
    if(el.matches(".signature-card")){const g=q=>clean(el.querySelector(q)?.textContent);return put("p",[g("span"),[g("strong"),g("small")].filter(Boolean).join(" \u00b7 ")].filter(Boolean).join(": "))}
    if(t==="H1")return put("h1",text(el));if(t==="H2")return put("h2",text(el));if(t==="H3"||t==="H4")return put("h3",text(el));
    if(el.matches(".doc-section-title")){const h=el.querySelector("h1,h2,h3");return put("h2",text(h||el))}
    if(t==="TABLE"){const cells=r=>[...r.cells].map(c=>clean(text(c))),head=el.tHead?.rows[0],rows=[...el.rows].filter(r=>r!==head);out.push({t:"table",head:head?cells(head):[],rows:rows.map(cells)});return}
    if(t==="DL"){const rows=[];for(const dt of el.querySelectorAll("dt")){let v="",n=dt.nextElementSibling;while(n&&tag(n)==="DD"){v+=(v?"\n":"")+text(n);n=n.nextElementSibling}rows.push([clean(text(dt)),clean(v)])}if(rows.length)out.push({t:"kv",rows});return}
    if(t==="UL"||t==="OL"){for(const li of el.children){const v=clean(text(li));if(v)out.push({t:"li",text:v,depth:el.parentElement?.closest("li")?1:0});for(const c of li.querySelectorAll(":scope > ul,:scope > ol,:scope svg"))await walk(c)}return}
    const kids=[...el.children].filter(c=>BLOCK.has(tag(c))||c.querySelector("p,div,section,ul,ol,table,dl,h1,h2,h3,h4,svg"));
    if(!kids.length)return put("p",text(el));
    // Mixed content: loose text between blocks is kept as its own line.
    let loose="";for(const n of el.childNodes){if(n.nodeType===3)loose+=n.nodeValue;else if(n.nodeType===1){if(kids.includes(n)){put("p",loose);loose="";await walk(n)}else loose+=(tag(n)==="BR"?"\n":text(n))+(["SMALL","STRONG","SPAN"].includes(tag(n))?" ":"")}}put("p",loose);
  }
  try{for(const c of host.children)await walk(c)}finally{host.remove()}
  return out;
}
const RECORDS=[["face","Face sheet",p=>cpFace(p)],["history","Allergies, problems and history",p=>cpSection("Allergies",'<p>'+esc(p.allergies||"Not documented")+(p.allergiesSource==="Patient reported"?" (patient reported)":"")+'</p>')+cpSection("Problem list",(p.dx||[]).length?cpTable(["Code","Diagnosis"],p.dx.map(d=>[d[0],d[1]])):"<p>No active diagnoses recorded.</p>")+cpPastDx(p)+cpHistory(p)],["meds","Medication list",p=>cpSection("Allergies",'<p>'+esc(p.allergies||"Not documented")+'</p>')+cpMeds(p)],["vaccines","Vaccine record",p=>cpVaccines(p)],["vitals","Recent measurements",p=>cpVitals(p)||cpSection("Recent measurements","<p>No measurements recorded.</p>")]];
const LABEL={prepared:"Not sent",queued:"Queued",processing:"Sending",sending:"Sending",delivered:"Delivered",failed:"Failed","no-answer":"No answer",busy:"Line busy",canceled:"Canceled",unconfirmed:"Check SignalWire"};
const CSS='.fx [hidden]{display:none!important}.fx{width:min(95vw,900px);max-height:92vh;padding:0;border:1px solid #c9d6dd;border-radius:12px;color:var(--ink);overflow:auto}.fx::backdrop{background:#0e3a5b88}.fx-top,.fx-foot{position:sticky;background:#fff;z-index:2;padding:14px 22px;display:flex;gap:10px;align-items:center;flex-wrap:wrap}.fx-top{top:0;border-bottom:1px solid var(--line);justify-content:space-between}.fx-top h2{margin:0;font-size:20px}.fx-foot{bottom:0;border-top:1px solid var(--line)}.fx-foot [role=status]{flex:1;min-width:200px;font-size:13px}.fx-body{padding:16px 22px}.fx fieldset{border:1px solid var(--line);border-radius:10px;padding:12px 16px;margin:0 0 14px;min-width:0}.fx legend{font-weight:700;padding:0 6px}.fx-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(230px,1fr));gap:12px}.fx-grid label,.fx .fx-msg{display:block;font-size:13px;font-weight:600}.fx .wide{grid-column:1/-1}.fx input:not([type=checkbox]),.fx select,.fx textarea{width:100%;margin-top:4px;padding:9px 10px;border:1px solid #b9c7d0;border-radius:7px;font:inherit;font-weight:400;background:#fff}.fx-check{display:flex;gap:9px;align-items:flex-start;padding:5px 0;font-size:14px}.fx-check input{margin-top:3px;flex:none;width:17px;height:17px}.fx small{color:var(--muted)}.fx-scroll{max-height:230px;overflow:auto}.fx iframe{width:100%;height:60vh;border:1px solid var(--line);border-radius:8px}.fx table{width:100%;font-size:13px}.fx [aria-invalid=true]{border-color:#b42318!important}';
// The buttons show only where the administrator has turned faxing on.
const siteOn=()=>!!window.EDGE_REAL?.faxClinics?.includes(clinicId);
// Clinicians and the administrator, or staff given "Fax documents". Nobody can fax a record they can't already open.
const allowed=()=>typeof canReleaseRecords==="function"&&!external&&siteOn()&&(canReleaseRecords()||hasGrant("fax"));
const chartOk=()=>isClinical()||role==="Nurse"||hasGrant("clinicalchart")||hasViewGrant("clinicalchart"),notesOk=()=>isClinical()||hasViewGrant("encounters")||hasGrant("encounters");
const recordsFor=()=>RECORDS.filter(([k])=>k==="face"||chartOk());
const api=(action,body,q="")=>EdgeAuth.api("/api/fax/"+action+q,body?{method:"POST",body:JSON.stringify(body)}:undefined);
const digits=v=>String(v||"").replace(/\D/g,"").replace(/^1(?=\d{10}$)/,"");
function button(pid,note="",label="Fax records",cls="small",mark=true){return allowed()?'<button type="button" class="btn '+cls+'" data-fax-patient="'+esc(pid)+'"'+(note?' data-fax-note="'+esc(note)+'"':"")+'>'+(mark?icon("file","tiny"):"")+esc(label)+'</button>':""}
function orderButton(pid,order,label){return allowed()?'<button type="button" class="btn small" data-fax-patient="'+esc(pid)+'" data-fax-orders="'+esc(order||"@")+'">'+icon("file","tiny")+esc(label)+'</button>':""}
function open(pid,noteId="",orderId=""){
  const p=P(pid);if(!p||!allowed()||document.querySelector("#edge-fax"))return;
  const clinic=clinicId,picked=new Set(String(noteId).split(",")),notes=notesOk()?chartSignedNotes(p):[],orders=chartOk()?faxableOrders(pid):[],first=orders.find(o=>o.id===orderId),d=document.createElement("dialog");d.id="edge-fax";d.className="fx";d.setAttribute("aria-labelledby","fx-title");
  d.innerHTML='<style>'+CSS+'</style><div class="fx-top"><h2 id="fx-title">Fax records \u00b7 '+esc(p.name)+'</h2><button type="button" class="btn soft" data-fx-close>Close</button></div><div class="fx-body"><p>Loading\u2026</p></div><div class="fx-foot"><span role="status" aria-live="polite"></span><button type="button" class="btn" data-fx-back hidden>Back</button><button type="button" class="btn primary" data-fx-go hidden>Preview fax</button></div>';
  document.body.append(d);const $=s=>d.querySelector(s),body=$(".fx-body"),status=$("[role=status]"),go=$("[data-fx-go]"),back=$("[data-fx-back]"),say=t=>{status.textContent=t};
  let cfg=null,form=null,job=null,url="",busy=false,step="form";
  const current=()=>d.open&&clinicId===clinic,drop=()=>{if(url)URL.revokeObjectURL(url);url="";if(job)api("discard",{clinic,id:job.id}).catch(()=>{});job=null};
  const lock=v=>{busy=v;go.disabled=back.disabled=v};
  async function history(){const el=$("[data-fx-log]");if(!el)return;try{const r=await api("log",null,"?"+new URLSearchParams({clinic,patient:pid}));if(!d.open||!el.isConnected)return;el.innerHTML=r.faxes.length?'<div class="table-wrap"><table><thead><tr><th>Sent</th><th>To</th><th>Records</th><th>Pages</th><th>Status</th></tr></thead><tbody>'+r.faxes.map(f=>'<tr><td>'+esc(stamp(f.at))+'<br><small>'+esc(f.by)+'</small></td><td>'+esc([f.recipient,f.organization].filter(Boolean).join(", "))+'<br><small>'+esc(f.to)+'</small></td><td>'+esc(f.records.join(", "))+'<br><small>'+esc(f.purpose)+'</small></td><td>'+esc(String(f.pages))+'</td><td><strong>'+esc(LABEL[f.status]||f.status)+'</strong>'+(f.error?'<br><small>'+esc(f.error)+'</small>':"")+'</td></tr>').join("")+'</tbody></table></div>':"<p>No faxes sent for this patient yet.</p>"}catch(e){el.textContent=e.message||"Couldn\u2019t load fax history."}}
  async function start(){
    try{cfg=await api("status",null,"?clinic="+encodeURIComponent(clinic));let scans=[];try{scans=(await EdgeAuth.api("/api/scans/list?"+new URLSearchParams({clinic,patient:pid}))).docs}catch{}
      if(!d.open)return;const pcp=p.pcp||{},docs=scans.filter(x=>x.category!=="Social Security Card");
      const off=cfg.live?"":callout(cfg.mode==="pilot"?"Faxing is in test mode, so patient records can\u2019t be sent yet.":!cfg.on?"Faxing is turned off for this clinic. Ask your administrator.":"Faxing isn\u2019t turned on for this clinic yet."+(cfg.missing.length?" Still needed on the server: "+cfg.missing.join("; ")+".":" Ask your administrator."),"warn")+(cfg.test?'<p><button type="button" class="btn small" data-fx-test>Send test page to the clinic\u2019s fax ('+esc(cfg.testTo)+')</button></p>':"");
      body.innerHTML=off+'<form novalidate><fieldset><legend>Recipient</legend><div class="fx-grid"><label>Recipient name<input name="recipient" maxlength="100" autocomplete="off"></label><label>Organization (optional)<input name="organization" maxlength="120" autocomplete="off" value="'+esc(first?.destination||"")+'"></label><label>Fax number<input name="to" type="tel" maxlength="20" autocomplete="off"></label><label>Enter the fax number again<input name="confirmTo" type="tel" maxlength="20" autocomplete="off"></label><label>Reason<select name="purpose">'+cfg.purposes.map(x=>'<option>'+esc(x)+'</option>').join("")+'</select></label></div>'+(digits(pcp.fax).length===10?'<p style="margin:10px 0 0"><button type="button" class="btn small" data-fx-pcp>Use primary care: '+esc([pcp.name,pcp.practice].filter(Boolean).join(", ")||"on file")+'</button></p>':"")+'</fieldset>'+
        '<fieldset><legend>Records to send</legend>'+recordsFor().map(([k,l])=>'<label class="fx-check"><input type="checkbox" name="rec" value="'+k+'"'+(k==="face"&&orderId?" checked":"")+'><span>'+esc(l)+'</span></label>').join("")+'<h3 style="margin:10px 0 4px;font-size:14px">Signed orders and referrals</h3>'+(orders.length?'<div class="fx-scroll">'+orders.map(o=>'<label class="fx-check"><input type="checkbox" name="order" value="'+esc(o.id)+'"'+(o.id===orderId?" checked":"")+'><span>'+esc([fmtDate(o.requested),o.test,o.provider].filter(Boolean).join(" \u00b7 "))+'</span></label>').join("")+'</div>':"<small>No signed orders. An order has to be signed before it can be faxed.</small>")+'<h3 style="margin:10px 0 4px;font-size:14px">Signed notes</h3>'+(notes.length?'<div class="fx-scroll">'+notes.map(n=>'<label class="fx-check"><input type="checkbox" name="note" value="'+esc(n.id)+'"'+(picked.has(n.id)?" checked":"")+'><span>'+esc([fmtDate(n.date),n.signedBody?.type||n.type,n.provider].filter(Boolean).join(" \u00b7 "))+'</span></label>').join("")+'</div>':"<small>No signed notes.</small>")+(docs.length?'<h3 style="margin:10px 0 4px;font-size:14px">Scanned documents</h3><div class="fx-scroll">'+docs.map(x=>'<label class="fx-check"><input type="checkbox" name="scan" value="'+esc(x.id)+'"><span>'+esc(x.category+" \u00b7 "+x.name+" \u00b7 "+x.date)+'</span></label>').join("")+'</div>':"")+'</fieldset>'+
        '<fieldset><legend>Cover page</legend><label class="fx-check"><input type="checkbox" name="cover" checked><span><strong>Include a cover page</strong><br><small>Fills in the clinic name, recipient, page count, records included and a HIPAA confidentiality notice. It never shows the patient\u2019s name.</small></span></label><label class="fx-msg" data-fx-message>Message on the cover page (optional)<textarea name="message" rows="2" maxlength="600"></textarea><small>Don\u2019t put patient details here. Anyone near the fax machine can read it.</small></label></fieldset>'+
        '<fieldset><legend>Before sending</legend><label class="fx-check"><input type="checkbox" name="part2"><span>Add the substance use disorder notice (42 CFR Part 2) to every page</span></label><label class="fx-check"><input type="checkbox" name="verified"><span>I checked the patient, recipient, fax number and records, and this disclosure is allowed or authorized. I\u2019m sending only what\u2019s needed.</span></label></fieldset></form><fieldset><legend>Fax history</legend><div data-fx-log>Loading\u2026</div></fieldset>';
      form=$("form");form.onsubmit=e=>{e.preventDefault();preview()};go.hidden=!cfg.live;history();
      form.elements.cover.onchange=()=>{$("[data-fx-message]").hidden=!form.elements.cover.checked};
      $("[data-fx-pcp]")?.addEventListener("click",()=>{form.elements.recipient.value=pcp.name||pcp.practice||"";form.elements.organization.value=pcp.name?pcp.practice||"":"";form.elements.to.value=pcp.fax;form.elements.confirmTo.value="";form.elements.confirmTo.focus()});
      $("[data-fx-test]")?.addEventListener("click",async e=>{if(busy)return;const b=e.currentTarget;b.disabled=true;say("Sending test page\u2026");try{const r=await api("test",{clinic});say("Test page: "+(LABEL[r.status]||r.status)+". "+(r.error||"Check the clinic\u2019s fax machine in a few minutes."))}catch(x){say(x.message||"Couldn\u2019t send the test page.")}b.disabled=false});
    }catch(e){body.innerHTML="<p>"+esc(e.message||"Couldn\u2019t open faxing.")+"</p>"}
  }
  const bad=(name,msg)=>{const el=form.elements[name],f=el?.length&&!el.tagName?el[0]:el;f?.setAttribute?.("aria-invalid","true");f?.focus?.();say(msg)};
  async function preview(){
    if(busy||!cfg?.live)return;const f=new FormData(form),v=k=>String(f.get(k)||"").trim();form.querySelectorAll("[aria-invalid]").forEach(x=>x.removeAttribute("aria-invalid"));
    if(!v("recipient"))return bad("recipient","Enter who the fax is for.");if(digits(v("to")).length!==10)return bad("to","Enter a 10-digit fax number.");if(digits(v("to"))!==digits(v("confirmTo")))return bad("confirmTo","The two fax numbers don\u2019t match.");
    if(!f.getAll("rec").length&&!f.getAll("order").length&&!f.getAll("note").length&&!f.getAll("scan").length)return say("Choose at least one record to send.");if(!f.get("verified"))return bad("verified","Check the confirmation box before continuing.");
    lock(true);say("Preparing the fax\u2026");
    try{
      await window.EdgeSync?.flushConfirmed?.();const now=P(pid),sections=[];
      for(const [k,,make] of recordsFor())if(f.getAll("rec").includes(k))sections.push({kind:k,blocks:[{t:"h1",text:RECORDS.find(r=>r[0]===k)[1]},...await toBlocks(make(now))]});
      const c=C(),from=[c.name,c.address,c.phone&&"Phone "+c.phone,c.fax&&"Fax "+c.fax].filter(Boolean).join("\n");
      for(const o of faxableOrders(pid))if(f.getAll("order").includes(o.id)){const b=await toBlocks(orderDocument(o));sections.push({kind:"order",id:o.id,blocks:[b[0],{t:"p",text:from},...b.slice(1)]})}
      for(const n of chartSignedNotes(now).slice().reverse())if(f.getAll("note").includes(n.id))sections.push({kind:"note",id:n.id,blocks:await toBlocks(noteDocument(n,true))});
      for(const x of f.getAll("scan"))sections.push({kind:"scan",id:x});
      const r=await api("preview",{clinic,patient:pid,recipient:v("recipient"),organization:v("organization"),to:v("to"),confirmTo:v("confirmTo"),purpose:v("purpose"),message:f.get("cover")?v("message"):"",cover:!!f.get("cover"),part2:!!f.get("part2"),verified:true,sections});
      if(!current()){job=r;drop();return}job=r;job.orders=sections.filter(x=>x.kind==="order").map(x=>x.id);job.who=[v("recipient"),r.to].filter(Boolean).join(", ");const bytes=Uint8Array.from(atob(r.pdf),c=>c.charCodeAt(0));delete r.pdf;url=URL.createObjectURL(new Blob([bytes],{type:"application/pdf"}));
      step="preview";form.hidden=true;[...body.children].forEach(x=>x.hidden=true);const box=document.createElement("div");box.dataset.fxPreview="";box.innerHTML='<div class="kv">'+[["To",[v("recipient"),v("organization")].filter(Boolean).join(", ")],["Fax number",r.to],["Pages",r.pages+(r.cover?" (with cover page)":" (no cover page)")],["Records",r.records.join(", ")]].map(([a,b])=>'<div><span>'+esc(a)+'</span><strong>'+esc(String(b))+'</strong></div>').join("")+'</div><p>This is exactly what will be sent. Check every page.</p><iframe title="Fax preview" src="'+url+'"></iframe>';body.append(box);d.scrollTop=0;
      back.hidden=false;go.textContent="Send fax to "+r.to;say("");
    }catch(e){say(e.message||"Couldn\u2019t prepare the fax.")}finally{lock(false)}
  }
  function edit(){drop();step="form";$("[data-fx-preview]")?.remove();[...body.children].forEach(x=>x.hidden=false);form.hidden=false;back.hidden=true;go.hidden=false;go.textContent="Preview fax";say("")}
  async function send(){
    if(busy||!job)return;if(!current())return say("The clinic changed. Close this window and start again.");lock(true);say("Sending\u2026");
    try{const sent=job,r=await api("send",{clinic,id:job.id});job=null;if(r.status!=="failed"&&r.status!=="unconfirmed")orderFaxed(sent.orders,sent.who);edit();form.reset();$("[data-fx-message]").hidden=false;say(r.status==="failed"||r.status==="unconfirmed"?r.error:"Fax queued. It usually takes a few minutes; the result will show in Fax history.");history();toast(r.status==="failed"?"Fax not sent.":r.status==="unconfirmed"?"Fax status unknown. Check SignalWire.":"Fax queued.")}
    catch(e){say(e.message||"Couldn\u2019t confirm the fax was sent. Check Fax history before trying again.")}finally{lock(false)}
  }
  go.onclick=()=>step==="form"?preview():send();back.onclick=()=>{if(!busy)edit()};$("[data-fx-close]").onclick=()=>{if(!busy)d.close()};
  d.addEventListener("cancel",e=>{if(e.target===d&&busy)e.preventDefault()});d.addEventListener("close",()=>{drop();d.remove()},{once:true});
  d.showModal();start();
}
document.addEventListener("click",e=>{const b=e.target.closest?.("[data-fax-patient]");if(!b)return;e.preventDefault();let notes=b.dataset.faxNote||"";const root=b.closest("#modal-root");
  if(notes==="@picked"){notes=[...(root||document).querySelectorAll('[name="note"]:checked')].map(x=>x.value).join(",");if(!notes)return toast("Select at least one encounter.")}
  // Print and share windows close first, so faxing doesn't stack on top of a half-filled form.
  if(root&&!b.closest(".record-toolbar"))close();
  open(b.dataset.faxPatient,notes,b.dataset.faxOrders||"")});
// Administrator console > Manage site > Outbound fax. Organization administrator only; the server checks too.
function siteRow(id){return {status:window.EDGE_REAL?.faxClinics?.includes(id)?"On":"Off",button:'<button type="button" class="btn small" data-fax-site="'+esc(id)+'">'+icon("file","tiny")+'Settings</button>'}}
async function openSite(id,note=""){
  const c=db.clinics.find(x=>x.id===id);if(!c||!orgAdmin())return toast("Only the organization administrator can turn faxing on or off.");
  modal("Outbound fax",'<p data-fax-loading role="status">Loading\u2026</p>');const wait=document.querySelector("[data-fax-loading]");
  try{
    const s=await api("site",null,"?clinic="+encodeURIComponent(id));if(!wait.isConnected||!orgAdmin())return;
    const last=s.updatedAt?" Last changed "+stamp(s.updatedAt)+".":"";
    modal("Outbound fax",'<div class="stack" data-fax-site-form="'+esc(id)+'"><div><strong>'+esc(c.name)+'</strong><p style="margin:4px 0">Faxing is <strong>'+(s.enabled?"on":"off")+'</strong> for this clinic.'+esc(last)+(s.from?" Faxes are sent from "+esc(s.from)+".":"")+'</p></div>'+
      (s.missing.length?callout((s.enabled?"This clinic is turned on, but":"Before any clinic can fax,")+" the server setup still needs: "+esc(s.missing.join("; "))+".","warn"):"")+
      (s.enabled?'<p class="muted">Turning it off hides the fax buttons and stops new faxes right away. A fax already handed to the fax service may still finish. Fax records are kept.</p>':'<label class="check"><input type="checkbox" name="confirmed"> <span>I confirm this clinic may fax patient records, and that our agreement with the fax service covers it.</span></label>')+
      '<div class="heading-actions"><button type="button" class="btn '+(s.enabled?"danger":"primary")+'" data-fax-switch="'+(s.enabled?"off":"on")+'">'+(s.enabled?"Turn faxing off":"Turn faxing on")+'</button>'+(s.test?'<button type="button" class="btn" data-fax-site-test>Send test page to number ending '+esc(s.testTo)+'</button>':"")+'</div><p role="status" aria-live="polite">'+esc(note)+'</p></div>');
  }catch(e){if(wait.isConnected)wait.textContent=e.message||"Couldn\u2019t load the fax settings."}
}
document.addEventListener("click",async e=>{
  const o=e.target.closest?.("[data-fax-site]");if(o){e.preventDefault();return openSite(o.dataset.faxSite)}
  const box=e.target.closest?.("[data-fax-site-form]"),b=e.target.closest?.("[data-fax-switch],[data-fax-site-test]");if(!box||!b||b.disabled)return;
  const id=box.dataset.faxSiteForm,out=box.querySelector("[role=status]"),on=b.dataset.faxSwitch==="on";
  if(on&&!box.querySelector('[name="confirmed"]').checked){out.textContent="Check the confirmation box first.";return}
  b.disabled=true;out.textContent=b.dataset.faxSwitch?"Saving\u2026":"Sending test page\u2026";
  try{
    if(!b.dataset.faxSwitch){const r=await api("test",{clinic:id});out.textContent="Test page: "+(LABEL[r.status]||r.status)+". "+(r.error||"Check the fax machine in a few minutes.");b.disabled=false;return}
    const s=await api("site",{clinic:id,enabled:on,confirmed:on}),list=(window.EDGE_REAL.faxClinics||[]).filter(x=>x!==id);window.EDGE_REAL.faxClinics=s.live?[...list,id]:list;render();
    await openSite(id,"Faxing is now "+(s.enabled?"on":"off")+" for this clinic. Staff see the change after they reload the EHR.");
  }catch(x){out.textContent=x.message||"The change wasn\u2019t saved.";b.disabled=false}
});
return {open,button,orderButton,toBlocks,siteRow};
})();
