"use strict";
// Scanner bridge uses a user-selected local folder or opt-in Ambir HTTPS loopback API.
// The custom URL carries only a random job ID, never patient information.
window.EdgeScan = (() => {
  const CAMERA_KEY = "edgeclinical.staffDocumentCamera"; // Browser-local device ID only; no clinical data.
  const MAX = 600 * 1024, isCard = category => ["Insurance Card","Identification"].includes(category), origin = "/api/scans/";
  let folder = null, folderVersion = 0, folderScope = "", active = null;
  let statusPromise = null;
  const status = () => statusPromise ||= EdgeAuth.api(origin+"status").catch(e=>{statusPromise=null;throw e});
  const methods = ctx => EdgeAuth.api(origin+"settings?"+new URLSearchParams({clinic:ctx.clinic}));
  const methodLabels = {camera:"Camera (document camera, webcam or tablet)",windows:"Windows Scan Manager",ambir:"Ambir Web Connect"};
  const AMBIR = "https://localhost:53052/api/twain/";
  // Vendor API: no patient demographics, EHR credentials, remote host, OCR or barcode requests.
  // Use the workstation's trusted HTTPS certificate; never bypass browser security.
  async function ambirCall(action, body, controller, limit=65536) {
    if(!["scanners","scan"].includes(action))throw new Error("Invalid Ambir request.");
    const timeout=setTimeout(()=>controller.abort(),action==="scan"?120000:15000);
    try{
      const r=await fetch(AMBIR+action,{method:body?"POST":"GET",mode:"cors",credentials:"omit",redirect:"error",cache:"no-store",referrerPolicy:"no-referrer",signal:controller.signal,...(body?{headers:{"Content-Type":"application/json"},body:JSON.stringify(body)}:{})});
      if(!r.ok)throw new Error("Ambir service or scanner unavailable.");
      const reader=r.body?.getReader();if(!reader)throw new Error("Empty Ambir response.");
      const decoder=new TextDecoder();let size=0,str="";
      for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>limit){await reader.cancel();throw new Error("Ambir response exceeded the scan size limit.")}str+=decoder.decode(value,{stream:true})}
      const result=JSON.parse(str+decoder.decode());
      if(result?.success!==true)throw new Error("Ambir could not complete the request.");
      return result;
    }finally{clearTimeout(timeout)}
  }
  const ambirProblem=()=> "Ambir could not connect or capture. Check the scanner, signed Web Connect installation, trusted certificate and browser local-network permission. If needed, add a scanned file instead.";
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
    s.ambirController?.abort();
    if(s.visibilityHandler)document.removeEventListener("visibilitychange",s.visibilityHandler);
    stopCamera(s);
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
    if(config.connector!=="EdgeClinical Scan Connector"||![1,2].includes(config.version))throw new Error("Connector version does not match.");
    folder=dir;folderVersion=config.version;folderScope=scope(ctx);
    return dir;
  }
  function readyFolder(ctx){return folder && folderScope===scope(ctx)}
  // Native manager only publishes a numeric count, never paths or patient data.
  function batchPages(id, remaining, manifest) {
    if(!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(id)||!Number.isInteger(remaining)||remaining<1||remaining>6||!manifest||manifest.v!==2||!Number.isInteger(manifest.count)||manifest.count<1||manifest.count>remaining)throw new Error("Invalid scanner result.");
    return Array.from({length:manifest.count},(_,i)=>"scan-"+id+"-"+(i+1)+".jpg");
  }
  const folderProblem=e=>{
    if(e?.name==="AbortError")return "Folder selection canceled. Nothing changed. Use Connect ScanInbox folder again, or add a scanned file instead.";
    if(e?.name==="NotAllowedError"||e?.name==="SecurityError")return "The browser did not grant folder access. Open the dedicated local ScanInbox in Chrome or Edge, or add a scanned file instead.";
    if(e?.name==="NotFoundError")return "The selected folder is missing the Scan Manager marker. Open the installed Scan Manager once, then select its ScanInbox. You can add scanned files without it.";
    return e?.message||"Folder not connected. Use Add scanned file if necessary.";
  };
  const installerMessage=()=>({ready:"Approved Windows installer available.", "approval-required":"Windows installer is awaiting a signed release and approval.", "package-missing":"The approved installer package is missing from this deployed revision.", "verification-failed":"The deployed installer did not match its approved verification. Download blocked."}[window.EDGE_SCAN_INSTALLER_STATUS]||"Signed Windows installer pending release approval.");
  const connectionText=ctx=>readyFolder(ctx)?("Inbox connected · "+(folderVersion===2?"Scan Manager (protocol v2)":"legacy connector")):"No inbox connected in this tab.";
  function managerLink(){return '<a class="btn" href="edgeclinical-scan:settings" id="edge-scan-manager-open">Open installed Windows Scan Manager</a>'}

  async function settings(ctx) {
    if(!ctx.valid())return;
    ctx.modal("Devices & scanners",'<div id="edge-scan-settings"><div class="settings-card" style="margin-bottom:14px"><h3>Clinic scanning methods</h3><p>Choose the direct capture methods staff see at <strong>'+h(ctx.clinicName)+'</strong>. Add scanned file remains available as a fallback.</p><div id="edge-scan-method-options">Loading clinic settings…</div><p role="status" id="edge-scan-method-status" class="muted"></p></div><div class="settings-card" style="margin-bottom:14px"><h3>Ambir Web Connect</h3><p>Install the manufacturer’s signed driver and Web Connect local service on each supported workstation. <a href="https://ambir.com/ambirscan-web-connect-sdk/" target="_blank" rel="noopener noreferrer">Official Ambir setup and downloads</a>.</p><p class="muted">Pilot with fictional cards only until IT has verified device security, browser permissions, local data handling and scan quality. Ambir documents an unauthenticated localhost service accepting requests from any origin; restrict workstation browsing and local-network access to approved origins. Do not bypass certificate warnings.</p><button class="btn" type="button" id="edge-scan-ambir-test">Test Ambir connection</button><p id="edge-scan-ambir-status" role="status" class="muted"></p></div><div class="settings-card" style="margin-bottom:14px"><h3>Scan without an installer</h3><p>Use your existing Brother or other manufacturer’s scanning app (or Windows Scan), save a PDF, JPEG or PNG to a private folder, then open the patient’s Documents and choose <strong>Add scanned file</strong>. Select the document type and verify the preview before saving. No ScanInbox connection is required.</p><button class="btn primary" type="button" data-action="nav:patients">Open patient directory</button></div><h3>Optional direct scanner connection</h3><p>Native Scan Manager 2.0 · Windows 10/11 · WIA driver and .NET Framework 4.8+</p><p role="status" class="muted">'+h(installerMessage())+'</p><div class="heading-actions">'+(window.EDGE_SCAN_INSTALLER_READY?'<a class="btn" href="/downloads/EdgeClinical_Scan_Manager_Setup.exe" download>Download Windows installer</a>':'')+managerLink()+'<button class="btn" type="button" id="edge-scan-folder-select">Connect ScanInbox folder</button></div><p class="muted" id="edge-scan-settings-status" role="status">'+connectionText(ctx)+'</p><ol><li>Install the approved signed manager when available, or use the no-install workflow above.</li><li>Open the installed manager, choose your scanner, test the connection and save.</li><li>In the folder chooser, paste <code>%LOCALAPPDATA%\\EdgeClinical\\ScanInbox</code> into the address bar, press Enter, then select the folder. Only the local dedicated ScanInbox is supported.</li></ol><p>Reconnect after refreshing the browser. Verify automatic duplex and multipage support with fictional documents first. Do not use a shared or synced folder.</p></div>');
    const settingsBox=$("edge-scan-settings"),stillHere=()=>ctx.valid()&&$("edge-scan-settings")===settingsBox;
    const renderMethods=info=>{
      if(!stillHere())return;
      const box=$("edge-scan-method-options");
      if(!info.canManage){box.textContent="Only clinic administrators can change these settings.";return}
      box.innerHTML=Object.entries(methodLabels).map(([key,label])=>'<label class="check" style="display:flex;margin:8px 0"><input type="checkbox" data-scan-method="'+key+'" '+(info.methods.includes(key)?"checked":"")+'> '+h(label)+'</label>').join("")+'<label class="check" id="edge-scan-ambir-approval" style="margin:12px 0;display:none"><input type="checkbox" id="edge-scan-ambir-ack"> I will use Ambir on approved workstations and validate with fictional cards before clinical use.</label><button type="button" class="btn primary" id="edge-scan-method-save">Save scanning methods</button>';
      const picks=()=>[...box.querySelectorAll("[data-scan-method]:checked")].map(b=>b.dataset.scanMethod);
      const update=()=>{$("edge-scan-ambir-approval").style.display=picks().includes("ambir")?"flex":"none"};
      box.querySelectorAll("[data-scan-method]").forEach(el=>el.onchange=update);update();
      $("edge-scan-method-save").onclick=async()=>{if(!stillHere())return;
        const b=$("edge-scan-method-save"),chosen=picks(),ambirPilotConfirmed=$("edge-scan-ambir-ack").checked;
        if(chosen.includes("ambir")&&!ambirPilotConfirmed){msg("edge-scan-method-status","Confirm the Ambir pilot requirements before saving.");return}
        b.disabled=true;
        try{const result=await EdgeAuth.api(origin+"settings",{method:"POST",body:JSON.stringify({clinic:ctx.clinic,methods:chosen,ambirPilotConfirmed})});if(stillHere()){renderMethods(result);msg("edge-scan-method-status","Saved for this clinic. Staff will see the new options the next time they open a scan.")}}
        catch(e){if(stillHere())msg("edge-scan-method-status",e.message||"Unable to save settings.")}
        finally{b.disabled=false}
      };
    };
    methods(ctx).then(renderMethods).catch(()=>{if(stillHere())msg("edge-scan-method-options","Unable to load clinic settings. Close and try again.")});
    $("edge-scan-ambir-test").onclick=async()=>{if(!stillHere())return;const b=$("edge-scan-ambir-test");b.disabled=true;const controller=new AbortController();
      try{const result=await ambirCall("scanners",null,controller);if(stillHere())msg("edge-scan-ambir-status",Array.isArray(result.scanners)&&result.scanners.length?result.scanners.length+" scanner(s) detected. Test a fictional scan in a chart.":"Web Connect is responding, but no scanners were detected.")}
      catch{if(stillHere())msg("edge-scan-ambir-status",ambirProblem())}finally{b.disabled=false}
    };
    $("edge-scan-folder-select").onclick=async()=>{const b=$("edge-scan-folder-select");b.disabled=true;try{await chooseFolder(ctx);msg("edge-scan-settings-status",connectionText(ctx))}catch(e){msg("edge-scan-settings-status",folderProblem(e))}finally{b.disabled=false}};
    try{const info=await status();if(!info.enabled)msg("edge-scan-settings-status","Scanning is turned off on the server. Documents can\u2019t be saved yet.")}catch(e){msg("edge-scan-settings-status",e.message)}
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
        const docs=r.docs.filter(d=>(d.source!=="Generated phentermine letter"||!ctx.hideGeneratedLetters)&&(filter==="All documents"||d.category===filter));
        box.innerHTML=docs.map(d=>'<div class="file-row"><span aria-hidden="true">▤</span><div style="flex:1"><strong>'+h(d.name)+'</strong><div class="muted">'+h(d.category)+(d.ref?" · Ref "+h(d.ref):"")+" · "+h(d.date)+" · "+Math.ceil(d.size/1024)+' KB · '+h(d.source)+(ctx.inventory?" · "+h(d.by||""):"")+'</div>'+(ctx.rowExtra?ctx.rowExtra(d):"")+'</div>'+(ctx.canDelete?'<button type="button" class="btn small danger" data-scan-delete="'+h(d.id)+'" data-scan-name="'+h(d.name)+'">Delete</button>':'')+'<button type="button" class="btn small" data-scan-view="'+h(d.id)+'">View</button><button type="button" class="subtle-link" data-scan-download="'+h(d.id)+'">Download</button></div>').join("");
        box.querySelectorAll("[data-scan-view]").forEach(b=>b.onclick=async()=>{
          if(!ctx.valid())return;
          b.disabled=true;
          try{const r=await EdgeAuth.api(origin+"file?"+q(ctx)+"&id="+encodeURIComponent(b.dataset.scanView));if(!ctx.valid())return;view(ctx,r)}
          catch(e){ctx.toast(e.message||"Unable to open scan.")}
          finally{b.disabled=false}
        });
        box.querySelectorAll("[data-scan-delete]").forEach(b=>b.onclick=async()=>{
          if(!ctx.valid()||!ctx.canDelete)return;
          const reason=prompt("Delete \u201c"+b.dataset.scanName+"\u201d?\n\nThe file is permanently removed from this chart. Enter the reason (for example: filed to the wrong patient, duplicate, unreadable):");
          if(reason===null)return;
          if(reason.trim().length<3){ctx.toast("Enter a reason to delete the document.");return}
          b.disabled=true;
          try{await EdgeAuth.api(origin+"delete",{method:"POST",body:JSON.stringify({clinic:ctx.clinic,patient:ctx.patient,id:b.dataset.scanDelete,reason:reason.trim()})});if(!ctx.valid())return;ctx.deleted&&ctx.deleted(b.dataset.scanDelete);ctx.toast("Document deleted.");const row=b.closest(".file-row");if(row)row.remove()}
          catch(e){ctx.toast(e.message||"Unable to delete document.");b.disabled=false}
        });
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
  // View a saved scan inside the EHR (no download). The object URL is released when the viewer closes.
  function view(ctx,r){
    const u=URL.createObjectURL(from64(r.data,r.doc.type)),pdf=r.doc.type==="application/pdf";
    ctx.modal(r.doc.name,'<div id="edge-scan-viewer"><p class="muted" style="margin:0 0 10px">'+h(r.doc.category)+' · '+h(r.doc.date)+' · '+h(r.doc.source||"")+(ctx.rowExtra?' · '+ctx.rowExtra(r.doc,true):"")+'</p>'+(pdf?'<iframe title="'+h(r.doc.name)+'" src="'+u+'" style="width:100%;height:70vh;border:1px solid #d9e3e8;border-radius:8px"></iframe>':'<img src="'+u+'" alt="'+h(r.doc.name)+'" style="display:block;max-width:100%;max-height:70vh;margin:auto;border-radius:8px">')+'<p style="margin:10px 0 0"><a href="'+u+'" download="'+h(r.doc.name)+'" class="subtle-link">Download a copy</a></p></div>',"","Close",true);
    const obs=new MutationObserver(()=>{if(!document.getElementById("edge-scan-viewer")){obs.disconnect();URL.revokeObjectURL(u)}});obs.observe(document.getElementById("modal-root"),{childList:true,subtree:true});
  }
  function open(ctx,preset="",mode="scanner") {
    if(!ctx.valid())return;
    if(active)cleanup(active);
    const s={id:crypto.randomUUID(),saveId:crypto.randomUUID(),ctx,category:preset,fixedCategory:preset,files:[],urls:[],source:"File capture",busy:false,enabled:false,manual:mode==="file",methods:[],card:isCard(preset)};
    active=s;
    ctx.modal(s.manual?"Add scanned file":preset?"Scan "+preset:"Scan document",
      '<div id="edge-scan-modal" data-session="'+s.id+'"><div class="settings-card" style="margin-bottom:12px"><strong>'+h(ctx.name)+'</strong><div class="muted">'+(ctx.inventory?h(ctx.clinicName)+' · clinic inventory file, not a patient chart':'DOB '+h(ctx.dob||"Not recorded")+' · Patient ID '+h(ctx.patient)+' · '+h(ctx.clinicName))+'</div></div>'+
      '<label class="field"><span>Document type</span><select id="edge-scan-category" '+(preset?'disabled':'required')+'><option value="">Select document type</option>'+ctx.labels.map(v=>'<option '+(v===preset?"selected":"")+'>'+h(v)+'</option>').join("")+'</select></label>'+(ctx.inventory?'<label class="field" style="margin-top:10px"><span>Reference (PO, invoice, order form or tracking number)</span><input id="edge-scan-ref" maxlength="80" placeholder="e.g. PO 10482 or invoice INV-5531"></label>':'')+
      '<div class="heading-actions" style="margin:12px 0"><button type="button" class="btn '+(s.manual?'primary':'')+'" id="edge-scan-pick" disabled>Add scanned file</button><button type="button" class="btn" id="edge-scan-camera" style="display:none" disabled>Use camera</button><button type="button" class="btn" id="edge-scan-ambir" style="display:none" disabled>Scan with Ambir</button><select id="edge-scan-ambir-device" aria-label="Ambir scanner" style="display:none"></select><span id="edge-scan-windows" class="heading-actions" style="display:none"><button type="button" class="btn" id="edge-scan-connect">Connect scanner folder</button>'+managerLink()+'<button type="button" class="btn primary" id="edge-scan-start" disabled>Scan page</button></span></div>'+(s.manual?'<p class="muted">Use a PDF or image from your existing scanner app. Select the document type, then add the file. No Scan Manager installation is needed.</p>':"")+
      '<div id="edge-scan-cue" class="scan-cue" role="status" aria-live="polite" hidden></div>'+'<label class="field" id="edge-scan-exp-wrap" style="margin:0 0 12px;'+(preset==="Identification"?"":"display:none")+'"><span>ID expiration date (optional)</span><input type="date" id="edge-scan-expires"></label><input type="file" id="edge-scan-input" accept=".pdf,.jpg,.jpeg,.png" hidden multiple><input type="file" id="edge-scan-photo" accept="image/jpeg,image/png" capture="environment" hidden><div id="edge-scan-camera-picker" class="settings-card" hidden style="margin:0 0 12px"><label class="field"><span>Document camera</span><select id="edge-scan-camera-device" aria-label="Document camera"></select></label><label class="check" style="margin:8px 0"><input type="checkbox" id="edge-scan-camera-remember"> Remember as default camera on this workstation</label><div class="heading-actions"><button type="button" class="btn primary" id="edge-scan-camera-open">Open selected camera</button><button type="button" class="btn" id="edge-scan-camera-retry">Refresh cameras</button><button type="button" class="btn" id="edge-scan-camera-cancel">Close camera selection</button></div><p class="muted" id="edge-scan-camera-note" role="status">Choose the camera pointed at the document.</p></div><div id="edge-scan-cam" hidden style="margin:0 0 12px"><video id="edge-scan-video" playsinline muted autoplay style="width:100%;max-height:52vh;background:#0b1f26;border-radius:10px;object-fit:contain"></video><div class="heading-actions" style="margin-top:8px"><button type="button" class="btn primary" id="edge-scan-snap">Capture</button><button type="button" class="btn" id="edge-scan-camstop">Cancel camera</button><span class="muted">Fill the frame with the card on a dark, flat surface; avoid glare.</span></div></div><p class="muted" id="edge-scan-message" role="status">Checking availability…</p><div id="edge-scan-preview" style="display:grid;gap:8px"></div>'+
      '<label class="check" style="margin:12px 0"><input type="checkbox" id="edge-scan-confirm"> '+(ctx.inventory?'I verified the document type, reference and all pages.':'I verified the correct patient, document type and all pages.')+'</label><button type="button" id="edge-scan-save" class="btn primary" disabled>'+(ctx.inventory?'Save to inventory documents':'Save to patient documents')+'</button></div>',"","Close",true);
    const category=$("edge-scan-category");
    category.onchange=()=>{stopCamera(s);s.category=category.value;s.card=isCard(s.category);s.frontOnly=false;$("edge-scan-exp-wrap").style.display=s.category==="Identification"?"":"none";s.saveId=crypto.randomUUID();$("edge-scan-confirm").checked=false;refresh(s)};
    $("edge-scan-confirm").onchange=()=>refresh(s);
    $("edge-scan-connect").onclick=async()=>{if(!usable(s)||!s.methods.includes("windows")||s.busy||!s.enabled)return;try{await chooseFolder(ctx);if(usable(s))msg("edge-scan-message","Inbox connected. Place the document on the scanner and select Scan.")}catch(e){if(usable(s))msg("edge-scan-message",folderProblem(e))}finally{refresh(s)}};
    $("edge-scan-pick").onclick=()=>$("edge-scan-input").click();
    // Camera capture: webcam, tablet or phone camera. Frames stay in memory only.
    $("edge-scan-camera").onclick=()=>startCamera(s);
    $("edge-scan-camera-device").onchange=()=>{
      if(!usable(s)||!s.card)return;const chosen=$("edge-scan-camera-device").value;
      stopCamera(s,true);$("edge-scan-camera-remember").checked=!!chosen&&chosen===preferredCamera();refresh(s);
    };
    $("edge-scan-camera-open").onclick=()=>startCamera(s,$("edge-scan-camera-device").value);
    $("edge-scan-camera-retry").onclick=()=>refreshCameras(s);
    $("edge-scan-camera-cancel").onclick=()=>{stopCamera(s);refresh(s)};
    $("edge-scan-camera-remember").onchange=()=>{
      if(!usable(s)||!s.card||s.cameraPending)return;
      const id=$("edge-scan-camera-device").value,remember=$("edge-scan-camera-remember").checked;
      if(remember&&id&&s.cameraDevice===id&&s.stream){const saved=saveCameraPreference(id);$("edge-scan-camera-remember").checked=saved;msg("edge-scan-camera-note",saved?"This camera will be used next time on this workstation.":"The browser could not remember this camera. It is selected for this scan.")}
      else if(!remember&&id&&preferredCamera()===id){const cleared=saveCameraPreference("");$("edge-scan-camera-remember").checked=!cleared;msg("edge-scan-camera-note",cleared?"Default camera cleared. Choose a camera next time.":"The browser could not clear the saved camera.")}
    };
    $("edge-scan-ambir").onclick=()=>captureAmbir(s);
    $("edge-scan-camstop").onclick=()=>{stopCamera(s);refresh(s)};
    $("edge-scan-snap").onclick=()=>snapCamera(s);
    $("edge-scan-photo").onchange=async e=>{try{const f=e.currentTarget.files[0];if(f&&usable(s)&&s.category&&s.enabled&&s.methods.includes("camera")&&!s.busy&&!s.frontOnly&&s.files.length<(s.card?2:6)){s.busy=true;refresh(s);try{await addFile(s,await shrinkImage(f),"Camera capture")}finally{s.busy=false}}}catch(err){if(usable(s))msg("edge-scan-message",err.message)}finally{if(usable(s)){$("edge-scan-photo").value="";refresh(s)}}};
    $("edge-scan-input").onchange=async e=>{try{if(!usable(s)||!s.category||!s.enabled)return;const files=[...e.currentTarget.files];if(s.busy||s.frontOnly)return;const max=s.card?2:6;if(s.files.length+files.length>max)throw new Error(s.card?"Choose up to two images, front first and back second.":"Select at most six pages per scan.");const old=s.files.slice(),oldSource=s.source;s.busy=true;refresh(s);try{for(const f of files)await addFile(s,f,"Scan to folder")}catch(err){if(usable(s)){s.files=old;s.source=oldSource;s.saveId=crypto.randomUUID();$("edge-scan-confirm").checked=false;preview(s)}throw err}finally{s.busy=false}}catch(e){if(usable(s))msg("edge-scan-message",e.message)}finally{if(usable(s))$("edge-scan-input").value="";refresh(s)}};
    $("edge-scan-start").onclick=()=>capture(s);
    $("edge-scan-save").onclick=()=>save(s);
    Promise.all([status(),methods(ctx)]).then(([info,config])=>{if(!usable(s))return;s.methods=s.manual?[]:config.methods;s.enabled=info.enabled;
      $("edge-scan-camera").style.display=s.methods.includes("camera")?"":"none";
      $("edge-scan-ambir").style.display=s.methods.includes("ambir")?"":"none";
      $("edge-scan-windows").style.display=s.methods.includes("windows")?"":"none";msg("edge-scan-message",info.enabled?(preset?"Scan a page or add a scanned PDF/image.":"Choose the document type before scanning."):"Scanning is turned off on the server. Documents can\u2019t be saved yet.");refresh(s)}).catch(e=>{if(usable(s))msg("edge-scan-message",e.message)});
    // A hidden tab must not retain a live camera or resolve a late permission request.
    s.visibilityHandler=()=>{if(document.hidden&&usable(s)){stopCamera(s);refresh(s)}};
    document.addEventListener("visibilitychange",s.visibilityHandler);
    // Cancel local capture if the dialog or chart is closed by other workspace actions.
    const obs=new MutationObserver(()=>{if(!usable(s)){obs.disconnect();cleanup(s)}});obs.observe(document.getElementById("modal-root"),{childList:true,subtree:true});
  }
  // Resize a photo so the saved page stays under the size limit (longest side 1600 px, JPEG).
  async function shrinkImage(f){
    const img=await createImageBitmap(f);const k=Math.min(1,1600/Math.max(img.width,img.height));
    const c=document.createElement("canvas");c.width=Math.round(img.width*k);c.height=Math.round(img.height*k);
    c.getContext("2d").drawImage(img,0,0,c.width,c.height);img.close&&img.close();
    return canvasFile(c);
  }
  async function canvasFile(c){
    for(const q of [0.85,0.72,0.6,0.5]){const b=await new Promise(r=>c.toBlob(r,"image/jpeg",q));if(b&&b.size<=MAX*0.9)return new File([b],"camera-capture.jpg",{type:"image/jpeg"});}
    throw new Error("The photo is too large to save. Move closer to the card and try again.");
  }
  // Camera preference applies only to staff ID and insurance card scanning.
  // Device labels are shown from the browser, never persisted or sent to the server.
  function preferredCamera(){try{return localStorage.getItem(CAMERA_KEY)||""}catch{return ""}}
  function saveCameraPreference(id){try{if(id)localStorage.setItem(CAMERA_KEY,id);else localStorage.removeItem(CAMERA_KEY);return preferredCamera()===id}catch{return false}}
  async function cameraDevices(){
    try{return [...new Map((await navigator.mediaDevices.enumerateDevices()).filter(d=>d.kind==="videoinput"&&d.deviceId).map(d=>[d.deviceId,{id:d.deviceId,label:d.label}])).values()]}
    catch{return []}
  }
  function presentCameras(s,devices,chosen="",note="Choose the camera pointed at the document."){
    if(!usable(s)||!s.card)return;
    const select=$("edge-scan-camera-device");
    select.replaceChildren(new Option("Select a camera",""),...devices.map((d,i)=>new Option(d.label||"Camera "+(i+1),d.id)));
    select.value=devices.some(d=>d.id===chosen)?chosen:"";
    $("edge-scan-camera-remember").checked=!!select.value&&select.value===preferredCamera();
    $("edge-scan-camera-picker").hidden=false;
    msg("edge-scan-camera-note",note);
    refresh(s);
  }
  const stopStream=stream=>{for(const track of stream?.getTracks()||[])track.stop()};
  const canCamera=s=>usable(s)&&s.category&&s.enabled&&!s.busy&&!s.cameraPending&&s.methods.includes("camera")&&!s.frontOnly&&s.files.length<(s.card?2:6)&&!s.files.some(f=>f.type==="application/pdf");
  async function refreshCameras(s){
    if(!canCamera(s)||!s.card)return;
    const wanted=$("edge-scan-camera-device").value;
    stopCamera(s,true);const request=++s.cameraRequest;s.cameraPending=true;refresh(s);
    const devices=await cameraDevices();
    if(!usable(s)||request!==s.cameraRequest)return;
    s.cameraPending=false;
    if(devices.length&&devices.every(d=>d.label))presentCameras(s,devices,wanted,"Choose a camera, then select Open selected camera.");
    else{
      // Some browsers expose camera names only after permission. Never silently open
      // a replacement for a missing remembered device: the user must choose it.
      presentCameras(s,devices,wanted,"Camera names may require permission. Select a listed camera, or use Add scanned file.");
    }
  }
  async function startCamera(s,chosen){
    if(!canCamera(s))return;
    if(!navigator.mediaDevices?.getUserMedia){$("edge-scan-photo").click();return}
    if(chosen!==undefined&&(!s.card||!chosen))return;
    const remembered=s.card&&chosen===undefined?preferredCamera():"";
    const requested=s.card?(chosen||remembered):"";
    const remember=s.card&&chosen!==undefined&&$("edge-scan-camera-remember").checked;
    stopCamera(s,true);const request=++s.cameraRequest;s.cameraPending=true;refresh(s);
    const current=()=>usable(s)&&request===s.cameraRequest&&!document.hidden;
    let stream=null;
    try{
      // If all device names are already available, ask before activating any camera.
      if(s.card&&!requested){
        const devices=await cameraDevices();if(!current())return;
        if(devices.length>1&&devices.every(d=>d.label)){presentCameras(s,devices);return}
      }
      // Browsers may need an initial permission request before exposing every camera.
      // On the first run, stop that permission-only stream before showing the picker.
      const video={width:{ideal:1920},height:{ideal:1080},...(requested?{deviceId:{exact:requested}}:{facingMode:{ideal:"environment"}})};
      stream=await navigator.mediaDevices.getUserMedia({video,audio:false});
      if(!current())return;
      const track=stream.getVideoTracks()[0],actual=track?.getSettings?.().deviceId||"";
      if(requested&&actual&&actual!==requested)throw new Error("Selected camera could not be opened.");
      if(s.card){
        const devices=await cameraDevices();if(!current())return;
        if(!requested&&devices.length>1){presentCameras(s,devices);return}
        if(devices.length)presentCameras(s,devices,actual||requested,"Check the preview before capturing. You can change the camera here.");
        if(remember&&requested){const saved=saveCameraPreference(requested);$("edge-scan-camera-remember").checked=saved;msg("edge-scan-camera-note",saved?"This camera will be used next time on this workstation.":"The browser could not remember this camera. It is selected for this scan.")}
      }
      s.stream=stream;stream=null;s.cameraDevice=actual||requested;
      $("edge-scan-video").srcObject=s.stream;$("edge-scan-cam").hidden=false;
      track?.addEventListener?.("ended",()=>{if(usable(s)&&s.stream&&s.stream.getVideoTracks()[0]===track){stopCamera(s,true);msg("edge-scan-message","Camera disconnected. Select another camera or add a scanned file.");refresh(s)}},{once:true});
      msg("edge-scan-message","Hold the document steady in the frame, then select Capture. Capture the back as a second page if needed.");
    }catch(e){
      if(!current())return;
      if(s.card){
        const devices=await cameraDevices();if(!current())return;
        presentCameras(s,devices,"",requested?"The selected camera is unavailable. Choose another camera or add a scanned file.":"Choose a camera or add a scanned file.");
      }
      msg("edge-scan-message",e?.name==="NotAllowedError"?"Camera access was blocked. Allow the camera for this site in the browser’s address bar, or use Add scanned file.":requested?"The selected camera could not be opened. Reconnect it, select another camera, or add a scanned file.":"No camera was found. Connect a camera, or use Add scanned file.");
    }finally{
      stopStream(stream);
      if(request===s.cameraRequest){s.cameraPending=false;refresh(s)}
    }
  }
  async function snapCamera(s){
    const v=$("edge-scan-video");if(!usable(s)||!s.stream||!v||!v.videoWidth||s.busy||s.frontOnly||s.files.length>=(s.card?2:6))return;
    s.busy=true;refresh(s);
    try{
      const k=Math.min(1,1600/Math.max(v.videoWidth,v.videoHeight)),c=document.createElement("canvas");
      c.width=Math.round(v.videoWidth*k);c.height=Math.round(v.videoHeight*k);c.getContext("2d").drawImage(v,0,0,c.width,c.height);
      await addFile(s,await canvasFile(c),"Camera capture");
      if(usable(s)){if(s.files.length>=(s.card?2:6))stopCamera(s);msg("edge-scan-message","Page captured. Capture another page, or review and save.")}
    }catch(e){if(usable(s))msg("edge-scan-message",e.message)}finally{s.busy=false;refresh(s)}
  }
  function stopCamera(s,keepPicker=false){
    if(!s)return;
    s.cameraRequest=(s.cameraRequest||0)+1;s.cameraPending=false;
    stopStream(s.stream);s.stream=null;s.cameraDevice="";
    // An old permission request must not hide or detach a newer patient's preview.
    if($("edge-scan-modal")?.dataset.session!==s.id)return;
    const v=$("edge-scan-video");if(v)v.srcObject=null;
    const box=$("edge-scan-cam");if(box)box.hidden=true;
    const picker=$("edge-scan-camera-picker");if(picker&&!keepPicker)picker.hidden=true;
  }
  function refresh(s) {
    if(!usable(s))return;
    const type=s.ctx.labels.includes(s.category);
    const cameraBusy=s.busy||s.cameraPending;
    $("edge-scan-connect").disabled=cameraBusy||!s.enabled||!type||!s.methods.includes("windows");
    $("edge-scan-category").disabled=cameraBusy||!!s.ctx.preset||s.ctx.labels.includes(s.fixedCategory)||!!s.files.length;
    // A fixed category is set by the dedicated button; do not allow relabeling.
    if(s.fixedCategory)$("edge-scan-category").disabled=true;
    const hasPDF=s.files.some(f=>f.type==="application/pdf");
    const max=s.card?2:6,full=s.files.length>=max;
    const cue=$("edge-scan-cue");
    cue.hidden=!s.card;cue.style.display=s.card?"":"none";
    if(s.card){
      const n=s.files.length,id=s.category==="Identification",kind=id?"photo ID":"insurance card";
      cue.className="scan-cue"+(n>=2||s.frontOnly||hasPDF?" done":"");
      cue.innerHTML=hasPDF?'<strong>✓ ID document captured</strong><span>Review the existing PDF and save it as one document.</span>':n===0?'<strong>Step 1 of 2: FRONT of the '+(id?"ID":"card")+'</strong><span>Scan, photograph or upload the front of the '+kind+'.</span>':n===1&&!s.frontOnly?'<strong>Step 2 of 2: BACK of the '+(id?"ID (optional)":"card")+'</strong><span>Turn the '+kind+' over and scan, photograph or upload the back.'+(id?' You may also save the front alone.':'')+'</span> <button type="button" class="btn small" id="edge-scan-noback">'+(id?"Skip optional back":"Back is blank — save front only")+'</button>':'<strong>✓ Front'+(s.frontOnly?' only':' and back')+' captured</strong><span>'+(s.frontOnly?'The front':'Both sides')+' will be saved as one image.</span>'+(s.frontOnly?'<button type="button" class="btn small" id="edge-scan-addback">Add back instead</button>':'');
      const nb=$("edge-scan-noback");if(nb){nb.disabled=s.busy;nb.onclick=()=>{if(!usable(s)||s.busy)return;s.frontOnly=true;s.saveId=crypto.randomUUID();$("edge-scan-confirm").checked=false;stopCamera(s);preview(s);refresh(s)}}
      const ab=$("edge-scan-addback");if(ab){ab.disabled=s.busy;ab.onclick=()=>{if(!usable(s)||s.busy)return;s.frontOnly=false;s.saveId=crypto.randomUUID();$("edge-scan-confirm").checked=false;preview(s);refresh(s)}}
    }
    $("edge-scan-start").disabled=cameraBusy||!s.enabled||!type||!s.methods.includes("windows")||!readyFolder(s.ctx)||hasPDF||full||(s.card&&s.frontOnly);
    $("edge-scan-start").textContent=folderVersion===2?(s.files.length?"Scan more pages":"Scan document"):(s.files.length?"Scan another page":"Scan page");
    const nativeLink=$("edge-scan-manager-open");if(nativeLink)nativeLink.style.display="none";
    $("edge-scan-connect").style.display=readyFolder(s.ctx)?"none":"";
    $("edge-scan-start").style.display=readyFolder(s.ctx)?"":"none";

    $("edge-scan-pick").disabled=cameraBusy||!s.enabled||!type||hasPDF||full||(s.card&&s.frontOnly);
    $("edge-scan-camera").disabled=cameraBusy||!s.enabled||!type||hasPDF||full||!!s.stream||!s.methods.includes("camera")||(s.card&&s.frontOnly);
    $("edge-scan-ambir").disabled=cameraBusy||!s.enabled||!type||hasPDF||full||!!s.stream||!s.methods.includes("ambir")||(s.card&&s.frontOnly);
    $("edge-scan-ambir-device").disabled=cameraBusy;
    const pick=$("edge-scan-camera-picker"),select=$("edge-scan-camera-device"),cardCamera=s.card&&s.methods.includes("camera");
    if(!cardCamera||hasPDF||full||s.frontOnly)pick.hidden=true;
    // Keep the live capture compact: the device select remains available, but
    // avoid duplicating start/cancel buttons while the selected feed is active.
    const cameraActive=!!s.stream;
    $("edge-scan-camera-open").style.display=cameraActive&&select.value===s.cameraDevice?"none":"";
    $("edge-scan-camera-retry").style.display=cameraActive?"none":"";
    $("edge-scan-camera-cancel").style.display=cameraActive?"none":"";
    $("edge-scan-video").style.maxHeight=s.card?"32vh":"52vh";
    select.disabled=cameraBusy;
    $("edge-scan-camera-open").disabled=cameraBusy||!select.value||!cardCamera||hasPDF||full||s.frontOnly;
    $("edge-scan-camera-remember").disabled=cameraBusy||!select.value;
    $("edge-scan-camera-retry").disabled=cameraBusy||!cardCamera;

    const snap=$("edge-scan-snap");if(snap)snap.disabled=s.busy||hasPDF||full||!!s.frontOnly;
    const cardReady=!s.card||s.category==="Identification"||s.files.length>=2||(s.frontOnly&&s.files.length===1);
    $("edge-scan-save").disabled=cameraBusy||!s.enabled||!type||!s.files.length||!cardReady||!$("edge-scan-confirm").checked;
    $("edge-scan-confirm").disabled=s.busy||!s.files.length;
    $("edge-scan-preview").querySelectorAll("button").forEach(b=>b.disabled=s.busy);
  }
  async function addFile(s,f,source){
    if(!usable(s))return;
    if(!["image/jpeg","image/png","application/pdf"].includes(f.type)||f.size<1||f.size>12*1024*1024)throw new Error("Choose a PDF, JPEG or PNG under 12 MB (final saved file must be 600 KB or less).");
    const header=new Uint8Array(await f.slice(0,8).arrayBuffer());
    if((f.type==="application/pdf"&&String.fromCharCode(...header.slice(0,5))!=="%PDF-")||(f.type==="image/jpeg"&&(header[0]!==255||header[1]!==216||header[2]!==255))||(f.type==="image/png"&&header.join(",")!=="137,80,78,71,13,10,26,10"))throw new Error("The file header does not match its type.");
    if(!usable(s))return;
    if(s.category==="Insurance Card"&&f.type==="application/pdf")throw new Error("For insurance cards, use the scanner, camera or a JPEG/PNG photo of each side.");
    if(s.card&&(s.files.length>=2||s.frontOnly))throw new Error("Remove or reopen a side before capturing another image.");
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
      return '<div class="settings-card"><div class="row"><strong>'+(s.card&&f.type!=="application/pdf"?(i===0?"Front of ":"Back of ")+(s.category==="Identification"?"ID":"card"):'Page '+(i+1))+(f.type==="application/pdf"?" · PDF document":"")+'</strong><button type="button" class="btn small" data-page-remove="'+i+'">Remove</button></div>'+(f.type==="application/pdf"?'<iframe title="Review scanned PDF" sandbox src="'+u+'" style="width:100%;height:320px;border:1px solid #ddd"></iframe><p class="muted">If preview is unavailable, <a href="'+u+'" target="_blank" rel="noopener">review PDF in a new tab</a> before confirming.</p>':'<img alt="Scanned page '+(i+1)+'" src="'+u+'" style="max-width:100%;max-height:320px;display:block;margin:6px auto;object-fit:contain">')+'</div>';
    }).join("");
    $("edge-scan-preview").querySelectorAll("[data-page-remove]").forEach(b=>b.onclick=()=>{if(!usable(s)||s.busy)return;const i=+b.dataset.pageRemove;if(s.card&&i===0&&s.files.length>1){if(!confirm("Remove the front and back images? Both sides will need to be captured again."))return;s.files=[]}else s.files.splice(i,1);s.frontOnly=false;s.saveId=crypto.randomUUID();$("edge-scan-confirm").checked=false;preview(s);refresh(s)});
  }
  async function captureAmbir(s) {
    if(!usable(s)||s.busy||!s.enabled||!s.ctx.labels.includes(s.category)||!s.methods.includes("ambir")||s.stream||s.files.some(f=>f.type==="application/pdf")||s.files.length>=(s.card?2:6)||s.frontOnly)return;
    s.busy=true;refresh(s);
    const controller=new AbortController();s.ambirController=controller;
    const old=s.files.slice(),oldSource=s.source;
    try {
      const selector=$("edge-scan-ambir-device");
      let scannerName=selector.value;
      if(!scannerName){
        msg("edge-scan-message","Finding locally connected Ambir-compatible scanners…");
        const result=await ambirCall("scanners",null,controller);
        if(!usable(s))return;
        const names=[...new Set((Array.isArray(result.scanners)?result.scanners:[]).filter(d=>d&&typeof d.name==="string"&&d.name.length>0&&d.name.length<=256&&d.isOnline!==false).map(d=>d.name))].slice(0,50);
        if(!names.length)throw new Error("No available scanner.");
        selector.replaceChildren(...names.map(name=>new Option(name,name)));
        scannerName=names[0];
        if(names.length>1){selector.style.display="";msg("edge-scan-message","Choose your scanner, then click Scan with Ambir.");return}
      }
      msg("edge-scan-message","Scanning locally. Insert one side/page, then wait for the preview.");
      const result=await ambirCall("scan",{scannerName,parameters:{resolution:300,colorMode:"Color",duplexMode:"Simplex",pageSize:"Auto",autoRotate:false,autoDeskew:true,autoCrop:true,imageFormat:"Jpeg",jpegQuality:90,barcodeReadingEnabled:false,ocrEnabled:false,requestTimeoutSeconds:90}},controller,24*1024*1024);
      if(!usable(s))return;
      const pages=result.images,remaining=(s.card?2:6)-s.files.length;
      if(!Array.isArray(pages)||!pages.length||pages.length>remaining||(result.imageCount!==undefined&&result.imageCount!==pages.length))throw new Error("Incomplete or oversized Ambir scan. Review the scanner and try one page at a time.");
      // Validate every returned page before adding it; reject URI/paths, non-images and unbounded payloads.
      const files=[];
      for(const page of pages){
        if(!page||!["image/jpeg","image/png"].includes(page.mimeType)||typeof page.base64Data!=="string"||page.base64Data.length>16*1024*1024||!/^[A-Za-z0-9+/]+={0,2}$/.test(page.base64Data))throw new Error("Invalid Ambir image.");
        const blob=from64(page.base64Data,page.mimeType);
        const normalized=await jpeg(blob,2200,.88);
        if(!usable(s))return;
        files.push(new File([normalized.blob],"ambir-page.jpg",{type:"image/jpeg"}));
      }
      for(const f of files){if(!usable(s))return;await addFile(s,f,"Ambir scanner")}
      if(usable(s))msg("edge-scan-message","Ambir capture ready. Review every page; turn the card over and scan again if needed.");
    }catch(e){
      if(usable(s)){s.files=old;s.source=oldSource;s.saveId=crypto.randomUUID();$("edge-scan-confirm").checked=false;preview(s);$("edge-scan-ambir-device").replaceChildren();$("edge-scan-ambir-device").style.display="none";msg("edge-scan-message",ambirProblem())}
    }finally{s.ambirController=null;s.busy=false;refresh(s)}
  }
  async function capture(s) {
    if(!usable(s)||s.busy||!s.enabled||!s.category||!s.methods.includes("windows")||!readyFolder(s.ctx)||s.frontOnly||s.files.some(f=>f.type==="application/pdf")||s.files.length>=(s.card?2:6))return;
    s.busy=true;refresh(s);
    const dir=folder,version=folderVersion,id=crypto.randomUUID(),remaining=(s.card?2:6)-s.files.length;
    const prefix="scan-"+id,request=prefix+".request",legacy=prefix+".jpg",manifest=prefix+".json",cancel=prefix+".cancel";
    const candidates=version===2?Array.from({length:remaining},(_,i)=>prefix+"-"+(i+1)+".jpg"):[legacy];
    const requestMs=version===2?300000:120000;
    let cleanupFailed=false;
    const remove=async n=>{try{await dir.removeEntry(n)}catch(e){if(e.name!=="NotFoundError")cleanupFailed=true}};
    const read=async n=>{try{return await (await dir.getFileHandle(n)).getFile()}catch(e){if(e.name!=="NotFoundError")throw e;return null}};
    try {
      const handle=await dir.getFileHandle(request,{create:true}),w=await handle.createWritable();
      await w.write(version===2?JSON.stringify({v:2,remaining}):String(Date.now()));await w.close();
      if(!usable(s))return;
      const link=document.createElement("a");link.href="edgeclinical-scan:"+id;link.textContent=version===2?"Open scanner":"Open Windows scanner";link.className="btn primary";
      $("edge-scan-message").replaceChildren(document.createTextNode("Ready. "),link,document.createTextNode(version===2?" Confirm the native scan request and review all returned pages. Request expires in five minutes.":" Wait for the scanner dialog. Request expires in two minutes."));
      const until=Date.now()+requestMs;
      while(usable(s)&&Date.now()<until){
        if(await read(cancel)){msg("edge-scan-message","Scanner canceled or unavailable. Try again or use Add scanned file.");return}
        if(version===2){
          const result=await read(manifest);
          if(result){
            if(result.size>1024)throw new Error("Invalid scanner result.");
            const names=batchPages(id,remaining,JSON.parse(await result.text()));
            // Load entire batch before altering the encounter; rollback on a bad page.
            const original=s.files.slice(),oldSource=s.source;
            try {
              for(const name of names){
                if(!usable(s))return;
                const f=await read(name);if(!f)throw new Error("A scanner page is missing. Retry the capture.");
                await addFile(s,f,"Workstation scanner");
              }
            }catch(e){if(usable(s)){s.files=original;s.source=oldSource;s.saveId=crypto.randomUUID();$("edge-scan-confirm").checked=false;preview(s)}throw e}
            if(usable(s))msg("edge-scan-message",names.length+" page(s) captured. Review all pages, including front/back, before saving.");
            return;
          }
        }else{
          const f=await read(legacy);if(f){await addFile(s,f,"Workstation scanner");return}
        }
        await sleep(650);
      }
      if(usable(s))msg("edge-scan-message","Scanner timed out. Try again or use Add scanned file.");
    }catch(e){if(usable(s))msg("edge-scan-message",e.message||"Unable to connect to scanner.")}
    finally{
      // Revoke the native request before deleting only its exact output names.
      await remove(request);await remove(manifest);await remove(cancel);
      for(const n of candidates)await remove(n);
      if(cleanupFailed&&usable(s))msg("edge-scan-message","Local scan cleanup failed. Ask IT to inspect the dedicated ScanInbox before proceeding.");
      s.busy=false;refresh(s);
    }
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
  // ID/insurance card: front stacked above back in one labeled JPEG; keep one chart document.
  async function cardImage(s){
    for(const [edge,quality] of [[1600,.85],[1300,.78],[1000,.7],[800,.62]]){
      const imgs=await Promise.all(s.files.slice(0,2).map(async f=>{const b=await createImageBitmap(f);const k=Math.min(1,edge/Math.max(b.width,b.height));return {b,w:Math.round(b.width*k),h:Math.round(b.height*k)}}));
      const pad=16,label=28,W=Math.max(...imgs.map(i=>i.w))+pad*2,H=imgs.reduce((t,i)=>t+i.h+label+pad,pad);
      const c=document.createElement("canvas");c.width=W;c.height=H;const x=c.getContext("2d");x.fillStyle="#fff";x.fillRect(0,0,W,H);x.fillStyle="#33454f";x.font="bold 18px system-ui, sans-serif";
      let y=pad;imgs.forEach((i,n)=>{x.fillText(n===0?"FRONT":"BACK",pad,y+19);y+=label;x.drawImage(i.b,pad,y,i.w,i.h);y+=i.h+pad;i.b.close&&i.b.close()});
      const blob=await new Promise(r=>c.toBlob(r,"image/jpeg",quality));if(blob&&blob.size<=MAX)return blob;
    }
    throw new Error("The card images are too large to save. Retake them a little farther away.");
  }
  async function finalFile(s){
    if(s.card&&s.files.length>=2)return cardImage(s);
    if(s.files[0].type==="application/pdf")return s.files[0];
    for(const [edge,quality] of [[2200,.88],[1800,.82],[1400,.75],[1100,.68]]){
      const images=await Promise.all(s.files.map(f=>jpeg(f,edge,quality)));
      const out=images.length===1?images[0].blob:pdf(images);
      if(out.size<=MAX)return out;
    }
    throw new Error("Scan cannot fit within 600 KB. Reduce resolution or split into smaller documents.");
  }
  async function save(s){
    if(!usable(s)||s.busy||!s.enabled||!s.ctx.labels.includes(s.category)||!s.files.length||!$("edge-scan-confirm").checked||(s.category==="Insurance Card"&&s.files.length!==2&&!s.frontOnly))return;
    stopCamera(s);s.busy=true;refresh(s);msg("edge-scan-message","Preparing and saving scan…");
    try{
      // Cache the exact encoded data to safely retry after a lost response.
      if(s.prepared?.id!==s.saveId){const f=await finalFile(s);s.prepared={id:s.saveId,type:f.type,data:await to64(f)}}
      if(!usable(s))return;
      // Preview the actual compressed/combined file before its first upload.
      if(s.finalReviewed!==s.saveId){
        const u=URL.createObjectURL(from64(s.prepared.data,s.prepared.type));s.urls.push(u);
        $("edge-scan-preview").innerHTML='<div class="settings-card"><strong>Final file to save</strong>'+(s.prepared.type==="application/pdf"?'<iframe title="Review final PDF" sandbox src="'+u+'" style="height:320px;width:100%;border:1px solid #ddd"></iframe><a target="_blank" rel="noopener" href="'+u+'">Open final PDF for review</a>':'<img src="'+u+'" alt="Final scanned image" style="display:block;max-width:100%;max-height:320px;margin:auto">')+'<button type="button" class="btn small" id="edge-scan-revise">Change captured pages</button></div>';
        $("edge-scan-revise").onclick=()=>{if(!usable(s)||s.busy)return;s.finalReviewed=null;$("edge-scan-confirm").checked=false;preview(s);refresh(s)};
        s.finalReviewed=s.saveId;$("edge-scan-confirm").checked=false;msg("edge-scan-message","Review the final compressed file, reconfirm and select "+(s.ctx.inventory?"Save to inventory documents.":"Save to patient documents."));return;
      }
      const r=await EdgeAuth.api(origin+"save",{method:"POST",body:JSON.stringify({id:s.saveId,clinic:s.ctx.clinic,patient:s.ctx.patient,category:s.category,source:s.source,type:s.prepared.type,data:s.prepared.data,confirmed:true,...(s.ctx.inventory?{ref:($("edge-scan-ref")?.value||"").trim()}:{})})});
      if(!usable(s))return;
      const exp=s.category==="Identification"?($("edge-scan-expires")?.value||""):"";
      const c=s.ctx;cleanup(s);c.saved({...r.doc,expires:/^\d{4}-\d{2}-\d{2}$/.test(exp)?exp:""});c.toast(r.doc.category+(c.inventory?" saved to inventory documents.":" saved to patient documents."));
    }catch(e){if(usable(s))msg("edge-scan-message",e.message||"Scan was not saved.")}
    finally{s.busy=false;refresh(s)}
  }
  return {open:(ctx,preset,mode)=>open({...ctx,preset},preset,mode),settings,list,closeScan,batchPages,installerMessage,folderProblem};
})();
