"use strict";
// Scanner bridge uses a user-selected local folder, never a network listener.
// The custom URL carries only a random job ID, never patient information.
window.EdgeScan = (() => {
  const MAX = 600 * 1024, origin = "/api/scans/";
  let folder = null, folderScope = "", active = null;
  let statusPromise = null;
  const status = () => statusPromise ||= EdgeAuth.api(origin+"status").catch(e=>{statusPromise=null;throw e});
  const q = ctx => new URLSearchParams({clinic:ctx.clinic,patient:ctx.patient});
  const $ = id => document.getElementById(id);
  const h = s => String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const msg = (id,s) => {const el=$(id);if(el)el.textContent=s};
  const to64 = f => new Promise((res,rej)=>{let r=new FileReader();r.onload=()=>res(String(r.result).split(",")[1]);r.onerror=rej;r.readAsDataURL(f)});
  const from64 = (data,type) => new Blob([Uint8Array.from(atob(data),x=>x.charCodeAt(0))],{type});
  const sleep = n => new Promise(r=>setTimeout(r,n));
  const scope = ctx => ctx.clinic+"|"+ctx.actor;
  function usable(s) {return active===s && s.ctx.valid() && $("edge-scan-modal")?.dataset.session===s.id}
  function cleanup(s) {
    if(!s)return;
    for(const u of s.urls||[])URL.revokeObjectURL(u);
    s.urls=[];s.files=[];s.prepared=null;
    if(active===s)active=null;
  }
  // No persistent browser cache or local storage of scanned images.
  function closeScan(){if(active)cleanup(active)}
  async function chooseFolder(ctx) {
    if(!ctx.valid()) throw new Error("Open an authorized patient chart or settings.");
    if(!window.showDirectoryPicker) throw new Error("Folder capture requires Chrome or Edge. Use the file capture option instead.");
    const dir=await showDirectoryPicker({mode:"readwrite",id:"edgeclinical-scan-inbox"});
    if(!ctx.valid())throw new Error("Clinic or account changed.");
    if(dir.name!=="ScanInbox")throw new Error("Select the dedicated EdgeClinical ScanInbox folder, not a general folder.");
    const marker=await (await dir.getFileHandle("edgeclinical-connector.json")).getFile();
    if(marker.size>1024)throw new Error("Invalid connector folder.");
    const config=JSON.parse(await marker.text());
    if(config.connector!=="EdgeClinical Scan Connector"||config.version!==1)throw new Error("Connector version does not match.");
    folder=dir;folderScope=scope(ctx);
    return dir;
  }
  function readyFolder(ctx){return folder && folderScope===scope(ctx)}
  async function settings(ctx) {
    if(!ctx.valid())return;
    ctx.modal("Devices & scanners",'<div id="edge-scan-settings"><p>Use the optional Windows Scan Connector for compatible WIA scanners. Install your scanner manufacturer’s driver first.</p><p class="muted">Pilot package: unsigned, for IT-reviewed testing with fictional documents only. Do not disable Windows security controls.</p><div class="heading-actions"><a class="btn primary" href="/downloads/EdgeClinical_Scan_Connector.zip" download>Download Windows connector</a><button class="btn" type="button" id="edge-scan-folder-select">Connect ScanInbox folder</button></div><p class="muted" id="edge-scan-settings-status" role="status">'+(readyFolder(ctx)?"Inbox connected in this tab.":"No inbox connected in this tab.")+'</p><p>After installing, select <strong>%LOCALAPPDATA%\\EdgeClinical\\ScanInbox</strong>. Browser folder access is limited to the selected directory and must be reconnected after a reload. Other scanners can save PDF/JPEG/PNG to a protected folder for file capture.</p></div>');
    $("edge-scan-folder-select").onclick=async()=>{try{await chooseFolder(ctx);msg("edge-scan-settings-status","Inbox connected in this tab.")}catch(e){msg("edge-scan-settings-status",e.message||"Folder not connected.")}};
    try{const info=await status();if(!info.enabled)msg("edge-scan-settings-status","Pilot disabled by server. Installation/testing only.")}catch(e){msg("edge-scan-settings-status",e.message)}
  }
  function list(ctx,filter) {
    // Fresh metadata only. Never expose file bytes to the patient portal.
    const containerId="edge-scan-list";
    queueMicrotask(async()=>{
      const box=$(containerId);
      if(!box||box.dataset.patient!==ctx.patient||box.dataset.clinic!==ctx.clinic||!ctx.valid())return;
      try{
        const r=await EdgeAuth.api(origin+"list?"+q(ctx));
        if($(containerId)!==box||!ctx.valid())return;
        const docs=r.docs.filter(d=>filter==="All documents"||d.category===filter);
        box.innerHTML=docs.map(d=>'<div class="file-row"><span aria-hidden="true">▤</span><div style="flex:1"><strong>'+h(d.name)+'</strong><div class="muted">'+h(d.category)+" · "+h(d.date)+" · "+Math.ceil(d.size/1024)+' KB · '+h(d.source)+'</div></div><button type="button" class="subtle-link" data-scan-download="'+h(d.id)+'">Download scan</button></div>').join("");
        box.querySelectorAll("[data-scan-download]").forEach(b=>b.onclick=async()=>{
          if(!ctx.valid())return;
          b.disabled=true;
          try{const r=await EdgeAuth.api(origin+"file?"+q(ctx)+"&id="+encodeURIComponent(b.dataset.scanDownload));if(!ctx.valid())return;const u=URL.createObjectURL(from64(r.data,r.doc.type)),a=document.createElement("a");a.href=u;a.download=r.doc.name;a.click();setTimeout(()=>URL.revokeObjectURL(u),1000)}
          catch(e){ctx.toast(e.message||"Unable to download scan.")}
          finally{b.disabled=false}
        });
      }catch(e){if($(containerId)===box)box.textContent="Unable to load scanned documents: "+e.message}
    });
    return '<div id="'+containerId+'" data-patient="'+h(ctx.patient)+'" data-clinic="'+h(ctx.clinic)+'" aria-live="polite"><small class="muted">Loading scanned documents…</small></div>';
  }
  function open(ctx,preset="") {
    if(!ctx.valid())return;
    if(active)cleanup(active);
    const s={id:crypto.randomUUID(),saveId:crypto.randomUUID(),ctx,category:preset,fixedCategory:preset,files:[],urls:[],source:"File capture",busy:false,enabled:false};
    active=s;
    ctx.modal(preset?"Scan "+preset:"Scan document",
      '<div id="edge-scan-modal" data-session="'+s.id+'"><div class="settings-card" style="margin-bottom:12px"><strong>'+h(ctx.name)+'</strong><div class="muted">DOB '+h(ctx.dob||"Not recorded")+' · Patient ID '+h(ctx.patient)+' · '+h(ctx.clinicName)+'</div></div>'+
      '<label class="field"><span>Document type</span><select id="edge-scan-category" '+(preset?'disabled':'required')+'><option value="">Select document type</option>'+ctx.labels.map(v=>'<option '+(v===preset?"selected":"")+'>'+h(v)+'</option>').join("")+'</select></label>'+
      '<div class="heading-actions" style="margin:12px 0"><button type="button" class="btn" id="edge-scan-connect">Connect scanner folder</button><button type="button" class="btn primary" id="edge-scan-start" disabled>Scan page</button><button type="button" class="btn" id="edge-scan-pick" disabled>Add scanned file</button></div>'+
      '<input type="file" id="edge-scan-input" accept=".pdf,.jpg,.jpeg,.png" hidden multiple><p class="muted" id="edge-scan-message" role="status">Checking availability…</p><div id="edge-scan-preview" style="display:grid;gap:8px"></div>'+
      '<label class="check" style="margin:12px 0"><input type="checkbox" id="edge-scan-confirm"> I verified the correct patient, document type and all pages.</label><button type="button" id="edge-scan-save" class="btn primary" disabled>Save to patient documents</button></div>',"","Close",true);
    const category=$("edge-scan-category");
    category.onchange=()=>{s.category=category.value;s.saveId=crypto.randomUUID();$("edge-scan-confirm").checked=false;refresh(s)};
    $("edge-scan-confirm").onchange=()=>refresh(s);
    $("edge-scan-connect").onclick=async()=>{try{await chooseFolder(ctx);if(usable(s))msg("edge-scan-message","Inbox connected. Place the page on the scanner and select Scan page.")}catch(e){if(usable(s))msg("edge-scan-message",e.message)}finally{refresh(s)}};
    $("edge-scan-pick").onclick=()=>$("edge-scan-input").click();
    $("edge-scan-input").onchange=async e=>{try{if(!usable(s)||!s.category||!s.enabled)return;const files=[...e.currentTarget.files];if(s.files.length+files.length>6)throw new Error("Select at most six pages per scan.");for(const f of files)await addFile(s,f,"Scan to folder");}catch(e){if(usable(s))msg("edge-scan-message",e.message)}finally{if(usable(s))$("edge-scan-input").value="";refresh(s)}};
    $("edge-scan-start").onclick=()=>capture(s);
    $("edge-scan-save").onclick=()=>save(s);
    status().then(info=>{if(!usable(s))return;s.enabled=info.enabled;msg("edge-scan-message",info.enabled?(preset?"Scan a page or add a scanned PDF/image.":"Choose the document type before scanning."):"Scanner pilot is disabled on this server. No documents can be saved.");refresh(s)}).catch(e=>{if(usable(s))msg("edge-scan-message",e.message)});
    // Cancel local capture if the dialog or chart is closed by other workspace actions.
    const obs=new MutationObserver(()=>{if(!usable(s)){obs.disconnect();cleanup(s)}});obs.observe(document.getElementById("modal-root"),{childList:true,subtree:true});
  }
  function refresh(s) {
    if(!usable(s))return;
    const type=s.ctx.labels.includes(s.category);
    $("edge-scan-connect").disabled=s.busy||!s.enabled||!type;
    $("edge-scan-category").disabled=s.busy||!!s.ctx.preset||s.ctx.labels.includes(s.fixedCategory);
    // A fixed category is set by the dedicated button; do not allow relabeling.
    if(s.fixedCategory)$("edge-scan-category").disabled=true;
    const hasPDF=s.files.some(f=>f.type==="application/pdf");
    $("edge-scan-start").disabled=s.busy||!s.enabled||!type||!readyFolder(s.ctx)||hasPDF||s.files.length>=6;
    $("edge-scan-start").textContent=s.files.length?"Scan another page":"Scan page";
    $("edge-scan-pick").disabled=s.busy||!s.enabled||!type||hasPDF||s.files.length>=6;
    $("edge-scan-save").disabled=s.busy||!s.enabled||!type||!s.files.length||!$("edge-scan-confirm").checked;
    $("edge-scan-confirm").disabled=s.busy||!s.files.length;
    $("edge-scan-preview").querySelectorAll("button").forEach(b=>b.disabled=s.busy);
  }
  async function addFile(s,f,source){
    if(!usable(s))return;
    if(!["image/jpeg","image/png","application/pdf"].includes(f.type)||f.size<1||f.size>12*1024*1024)throw new Error("Choose a PDF, JPEG or PNG under 12 MB (final saved file must be 600 KB or less).");
    const header=new Uint8Array(await f.slice(0,8).arrayBuffer());
    if((f.type==="application/pdf"&&String.fromCharCode(...header.slice(0,5))!=="%PDF-")||(f.type==="image/jpeg"&&(header[0]!==255||header[1]!==216||header[2]!==255))||(f.type==="image/png"&&header.join(",")!=="137,80,78,71,13,10,26,10"))throw new Error("The file header does not match its type.");
    if(!usable(s))return;
    if(s.files.length>=6||s.files.some(x=>x.type==="application/pdf")||(f.type==="application/pdf"&&s.files.length))throw new Error("Use a single multipage PDF or up to six image pages.");
    if(f.type==="application/pdf"&&f.size>MAX)throw new Error("PDF exceeds 600 KB. Create a smaller scanned PDF before adding.");
    const localCopy=new File([await f.arrayBuffer()], "scan-page", {type:f.type});if(!usable(s))return;
    s.files.push(localCopy);s.source=source;s.saveId=crypto.randomUUID();$("edge-scan-confirm").checked=false;preview(s);msg("edge-scan-message","Review the capture before saving.");
  }
  function preview(s) {
    if(!usable(s))return;
    for(const u of s.urls)URL.revokeObjectURL(u);s.urls=[];
    $("edge-scan-preview").innerHTML=s.files.map((f,i)=>{
      const u=URL.createObjectURL(f);s.urls.push(u);
      return '<div class="settings-card"><div class="row"><strong>Page '+(i+1)+(f.type==="application/pdf"?" · PDF document":"")+'</strong><button type="button" class="btn small" data-page-remove="'+i+'">Remove</button></div>'+(f.type==="application/pdf"?'<iframe title="Review scanned PDF" sandbox src="'+u+'" style="width:100%;height:320px;border:1px solid #ddd"></iframe><p class="muted">If preview is unavailable, <a href="'+u+'" target="_blank" rel="noopener">review PDF in a new tab</a> before confirming.</p>':'<img alt="Scanned page '+(i+1)+'" src="'+u+'" style="max-width:100%;max-height:320px;display:block;margin:6px auto;object-fit:contain">')+'</div>';
    }).join("");
    $("edge-scan-preview").querySelectorAll("[data-page-remove]").forEach(b=>b.onclick=()=>{if(!usable(s)||s.busy)return;s.files.splice(+b.dataset.pageRemove,1);s.saveId=crypto.randomUUID();$("edge-scan-confirm").checked=false;preview(s);refresh(s)});
  }
  async function capture(s) {
    if(!usable(s)||s.busy||!s.enabled||!s.category||!readyFolder(s.ctx))return;
    s.busy=true;refresh(s);
    const dir=folder,id=crypto.randomUUID(),file="scan-"+id+".jpg",cancel="scan-"+id+".cancel";
    // Create a one-time request marker. The native connector refuses arbitrary URLs.
    let request="scan-"+id+".request";
    try {
      const handle=await dir.getFileHandle(request,{create:true}),w=await handle.createWritable();await w.write(String(Date.now()));await w.close();
      if(!usable(s))return;
      const link=document.createElement("a");link.href="edgeclinical-scan:"+id;link.textContent="Open Windows scanner";link.className="btn primary";
      $("edge-scan-message").replaceChildren(document.createTextNode("Ready. "),link,document.createTextNode(" Wait for your scanner dialog, then capture the page. The request expires in two minutes."));
      const until=Date.now()+120000;
      while(usable(s)&&Date.now()<until){
        let f=null,stopped=false;
        try{f=await (await dir.getFileHandle(file)).getFile()}catch(e){if(e.name!=="NotFoundError")throw e}
        try{await dir.getFileHandle(cancel);stopped=true}catch(e){if(e.name!=="NotFoundError")throw e}
        if(f){try{await addFile(s,f,"Workstation scanner")}finally{await dir.removeEntry(file).catch(()=>{if(usable(s))msg("edge-scan-message","Scan captured, but local cleanup failed. Remove the temporary file securely.")})}return}
        if(stopped){msg("edge-scan-message","Scanner canceled or unavailable. Try again or use Add scanned file.");return}
        await sleep(800);
      }
      if(usable(s))msg("edge-scan-message","Scanner timed out. Try again or use Add scanned file.");
    }catch(e){if(usable(s))msg("edge-scan-message",e.message||"Unable to connect to scanner.")}
    finally{for(const n of [request,cancel])await dir.removeEntry(n).catch(()=>{});s.busy=false;refresh(s)}
  }
  // Produce a simple image-only PDF with one JPEG per page. Re-encode images
  // to remove metadata and constrain size; no text/PHI is put in filenames.
  async function jpeg(file,edge,quality){
    const image=await createImageBitmap(file);try{
      const scale=Math.min(1,edge/Math.max(image.width,image.height)),c=document.createElement("canvas");c.width=Math.max(1,Math.round(image.width*scale));c.height=Math.max(1,Math.round(image.height*scale));const x=c.getContext("2d");x.fillStyle="#fff";x.fillRect(0,0,c.width,c.height);x.drawImage(image,0,0,c.width,c.height);
      const blob=await new Promise(r=>c.toBlob(r,"image/jpeg",quality));if(!blob)throw new Error("Image encoding failed.");
      return {bytes:new Uint8Array(await blob.arrayBuffer()),width:c.width,height:c.height,blob};
    }finally{image.close()}
  }
  function pdf(images){
    const enc=new TextEncoder(),chunks=[],offsets=[0];let n=0;
    const add=x=>{const b=typeof x==="string"?enc.encode(x):x;chunks.push(b);n+=b.length};
    const obj=(i,s)=>{offsets[i]=n;add(i+" 0 obj\n");s();add("\nendobj\n")};
    add("%PDF-1.4\n");
    obj(1,()=>add("<< /Type /Catalog /Pages 2 0 R >>"));obj(2,()=>add("<< /Type /Pages /Count "+images.length+" /Kids ["+images.map((_,i)=>(3+i*3)+" 0 R").join(" ")+"] >>"));
    images.forEach((im,i)=>{const p=3+i*3,img=p+1,cs=p+2,w=612,height=792,scale=Math.min((w-36)/im.width,(height-36)/im.height),iw=im.width*scale,ih=im.height*scale;
      obj(p,()=>add("<< /Type /Page /Parent 2 0 R /MediaBox [0 0 "+w+" "+height+"] /Resources << /XObject << /Im0 "+img+" 0 R >> >> /Contents "+cs+" 0 R >>"));
      obj(img,()=>{add("<< /Type /XObject /Subtype /Image /Width "+im.width+" /Height "+im.height+" /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length "+im.bytes.length+" >>\nstream\n");add(im.bytes);add("\nendstream")});
      const c="q "+iw.toFixed(2)+" 0 0 "+ih.toFixed(2)+" "+((w-iw)/2).toFixed(2)+" "+((height-ih)/2).toFixed(2)+" cm /Im0 Do Q\n";
      obj(cs,()=>add("<< /Length "+enc.encode(c).length+" >>\nstream\n"+c+"endstream"));
    });
    const start=n;add("xref\n0 "+offsets.length+"\n0000000000 65535 f \n");for(let i=1;i<offsets.length;i++)add(String(offsets[i]).padStart(10,"0")+" 00000 n \n");add("trailer\n<< /Size "+offsets.length+" /Root 1 0 R >>\nstartxref\n"+start+"\n%%EOF\n");
    return new Blob(chunks,{type:"application/pdf"});
  }
  async function finalFile(s){
    if(s.files[0].type==="application/pdf")return s.files[0];
    for(const [edge,quality] of [[2200,.88],[1800,.82],[1400,.75],[1100,.68]]){
      const images=await Promise.all(s.files.map(f=>jpeg(f,edge,quality)));
      const out=images.length===1?images[0].blob:pdf(images);
      if(out.size<=MAX)return out;
    }
    throw new Error("Scan cannot fit within 600 KB. Reduce resolution or split into smaller documents.");
  }
  async function save(s){
    if(!usable(s)||s.busy||!s.enabled||!s.ctx.labels.includes(s.category)||!s.files.length||!$("edge-scan-confirm").checked)return;
    s.busy=true;refresh(s);msg("edge-scan-message","Preparing and saving scan…");
    try{
      // Cache the exact encoded data to safely retry after a lost response.
      if(s.prepared?.id!==s.saveId){const f=await finalFile(s);s.prepared={id:s.saveId,type:f.type,data:await to64(f)}}
      if(!usable(s))return;
      // Preview the actual compressed/combined file before its first upload.
      if(s.finalReviewed!==s.saveId){
        const u=URL.createObjectURL(from64(s.prepared.data,s.prepared.type));s.urls.push(u);
        $("edge-scan-preview").innerHTML='<div class="settings-card"><strong>Final file to save</strong>'+(s.prepared.type==="application/pdf"?'<iframe title="Review final PDF" sandbox src="'+u+'" style="height:320px;width:100%;border:1px solid #ddd"></iframe><a target="_blank" rel="noopener" href="'+u+'">Open final PDF for review</a>':'<img src="'+u+'" alt="Final scanned image" style="display:block;max-width:100%;max-height:320px;margin:auto">')+'</div>';
        s.finalReviewed=s.saveId;$("edge-scan-confirm").checked=false;msg("edge-scan-message","Review the final compressed file, reconfirm and select Save to patient documents.");return;
      }
      const r=await EdgeAuth.api(origin+"save",{method:"POST",body:JSON.stringify({id:s.saveId,clinic:s.ctx.clinic,patient:s.ctx.patient,category:s.category,source:s.source,type:s.prepared.type,data:s.prepared.data,confirmed:true})});
      if(!usable(s))return;
      const c=s.ctx;cleanup(s);c.saved(r.doc);c.toast(r.doc.category+" saved to patient documents.");
    }catch(e){if(usable(s))msg("edge-scan-message",e.message||"Scan was not saved.")}
    finally{s.busy=false;refresh(s)}
  }
  return {open:(ctx,preset)=>open({...ctx,preset},preset),settings,list,closeScan};
})();
