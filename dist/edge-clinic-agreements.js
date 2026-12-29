"use strict";
// Isolated Settings/Manage site workflow. No changes to patient e-signatures,
// clinic enrollment, subscription calculations, invoices, or patient charts.
window.EdgeClinicAgreements=(()=>{
  const h=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const root=()=>document.getElementById("edge-agreement-content");
  const base="/api/clinic-agreements/";
  const query=(clinic,type,attempt)=>new URLSearchParams({clinic,...(type?{type}:{}),...(attempt?{attempt}:{} )});
  let url="",observer=null;
  function clearPdf(){if(url){URL.revokeObjectURL(url);url=""}observer?.disconnect();observer=null;}
  function pdf(data,container){
    clearPdf();
    url=URL.createObjectURL(new Blob([Uint8Array.from(atob(data),v=>v.charCodeAt(0))],{type:"application/pdf"}));
    observer=new MutationObserver(()=>{if(root()!==container)clearPdf()});
    observer.observe(document.getElementById("modal-root"),{childList:true,subtree:true});
    return '<iframe title="Agreement PDF" src="'+url+'" style="width:100%;height:52vh;border:1px solid var(--line);border-radius:7px"></iframe>';
  }
  function downloadLink(type,tag){return '<a class="btn small" download="EdgeClinical-'+h(type.toUpperCase())+'-'+h(tag)+'.pdf" href="'+url+'">Download / print PDF</a>'}
  function button(clinic){return '<button type="button" class="btn small" data-action="clinicagreements:'+h(clinic)+'">Clinic agreements</button>'}
  // Clinic settings: only agreements both sides have signed.
  async function open(ctx){
    clearPdf();if(!ctx.valid())return;
    ctx.modal("Clinic agreements",'<div id="edge-agreement-content"><p class="muted">Loading agreements…</p></div>',"","Close",true);
    const node=root(),active=()=>root()===node&&ctx.valid();
    try{
      const info=await EdgeAuth.api(base+"signed?"+query(ctx.clinic));if(!active())return;
      node.innerHTML='<p class="muted" style="margin-top:0">Fully signed agreements for <strong>'+h(info.clinic)+'</strong>. Each clinic site, including each branch, has its own.</p>'+(info.signed.length?info.signed.map((a,i)=>'<div class="settings-card" style="margin-top:12px"><div class="row"><div><strong>'+h(a.title)+'</strong><p class="muted">Signed '+h(new Date(a.signedAt).toLocaleDateString())+' · Clinic: '+h(a.clinicSigner||"on file")+' · EdgeClinical EHR: '+h(a.edgeSigner)+'</p></div><button type="button" class="btn primary small" data-signed="'+i+'">View</button></div></div>').join(""):'<div class="settings-card"><strong>No fully signed agreements yet</strong><p class="muted">They appear here by themselves once both sides have signed.</p></div>')+(info.administrator&&window.EdgeAgreementSend?'<div class="heading-actions" style="margin-top:14px">'+EdgeAgreementSend.button("Send or manage agreements")+'</div>':"");
      node.querySelectorAll("[data-signed]").forEach(b=>b.onclick=()=>active()&&signedCopy(ctx,info.signed[Number(b.dataset.signed)]));
    }catch(e){if(active())node.textContent=e.message||"Unable to load agreements."}
  }
  async function signedCopy(ctx,a){
    clearPdf();ctx.modal(a.title,'<div id="edge-agreement-content"><p class="muted">Opening the signed copy…</p></div>',"","Close",true);const node=root(),active=()=>root()===node&&ctx.valid();
    try{const d=await EdgeAuth.api(base+"signed-copy?"+new URLSearchParams({clinic:ctx.clinic,type:a.type,version:a.version,attempt:a.attempt}));if(!active())return;const frame=pdf(d.data,node);
      node.innerHTML='<div class="row" style="margin-bottom:10px"><button type="button" class="btn small" id="edge-agreement-back">Back to agreements</button><strong>Fully signed</strong>'+downloadLink(a.type,"executed")+'</div>'+frame;document.getElementById("edge-agreement-back").onclick=()=>active()&&open(ctx);
    }catch(e){if(active())node.textContent=e.message||"Unable to open the signed copy."}
  }
  async function manage(ctx){
    clearPdf();
    if(!ctx.valid())return;
    ctx.modal("Clinic agreements",'<div id="edge-agreement-content"><p class="muted">Loading agreements…</p></div>',"","Close",true);
    const node=root(),active=()=>root()===node&&ctx.valid();
    try{
      const info=await EdgeAuth.api(base+"list?"+query(ctx.clinic));
      if(!active())return;
      node.innerHTML='<div class="settings-card"><h3>'+h(info.clinic)+'</h3><p class="muted">Review and execute the clinic’s business associate and subscription agreements. The clinic representative signs first; an authorized EdgeClinical administrator countersigns.</p></div>'+
        info.agreements.map(a=>'<div class="settings-card" style="margin-top:12px"><div class="row"><div><strong>'+h(a.title)+'</strong><p class="muted">'+h(a.status)+' · Version '+h(a.version)+'</p></div><button type="button" class="btn primary small" data-contract="'+h(a.type)+'">Review agreement</button></div>'+
        (a.clientSignedAt?'<p class="muted">Clinic signed: '+h(new Date(a.clientSignedAt).toLocaleString())+'</p>':'')+(a.repSignedAt?'<p class="muted">Executed: '+h(new Date(a.repSignedAt).toLocaleString())+'</p>':'')+
        (a.history?.length?'<div><strong>Voided, unexecuted copies</strong>'+a.history.map(x=>'<div class="row" style="margin-top:6px"><span class="muted">'+h(x.reason)+' · '+h(new Date(x.voidedAt).toLocaleString())+'</span><button type="button" class="btn small" data-archived="'+a.type+'" data-attempt="'+x.attempt+'">View copy</button></div>').join("")+'</div>':'')+'</div>').join("");
      if(ctx.home){node.insertAdjacentHTML("beforeend",'<div class="heading-actions" style="margin-top:14px"><button type="button" class="btn small" id="edge-agreement-home">Back to all sites</button></div>');document.getElementById("edge-agreement-home").onclick=()=>active()&&ctx.home()}
      node.querySelectorAll("[data-contract]").forEach(b=>b.onclick=()=>active()&&review(ctx,b.dataset.contract));
      node.querySelectorAll("[data-archived]").forEach(b=>b.onclick=()=>active()&&review(ctx,b.dataset.archived,b.dataset.attempt));
    }catch(e){if(active())node.textContent=e.message||"Unable to load agreements."}
  }
  async function review(ctx,type,archived){
    clearPdf();
    if(!ctx.valid())return;
    ctx.modal(type==="baa"?"Business Associate Agreement":"Master Subscription Agreement",'<div id="edge-agreement-content"><p class="muted">Preparing current agreement…</p></div>',"","Close",true);
    const node=root(),active=()=>root()===node&&ctx.valid();
    try{
      const a=await EdgeAuth.api(base+(archived?"archived":"preview")+"?"+query(ctx.clinic,type,archived));
      if(!active())return;
      const frame=pdf(a.data,node);
      node.innerHTML='<div class="row" style="margin-bottom:10px"><button type="button" class="btn small" id="edge-agreement-back">Back to agreements</button><strong>'+h(a.status)+'</strong>'+downloadLink(type,archived?"voided":a.status==="Executed"?"executed":"review")+'</div>'+
        (archived?'<p class="warn-text">This is an archival copy of a voided, unexecuted agreement. It cannot be signed.</p>':'')+frame+
        (a.configurationChanged?'<p class="warn-text">Clinic name or pricing changed after the clinic signed. Void this pending agreement and ask the clinic to sign the newly populated copy.</p>':'')+
        (a.canApprove?'<div class="settings-card" style="margin-top:13px"><strong>Approve this template for clinic use</strong><p class="muted">Review the legal terms before approving. Approval applies to this exact template version for all clinics, not to a clinic’s signature.</p><label class="check"><input id="edge-agreement-approval" type="checkbox"> I have authority and confirm the template has been reviewed and approved for use.</label><button type="button" class="btn primary" id="edge-agreement-approve" disabled>Approve template</button></div>':'')+
        (a.canSign?'<div class="settings-card" style="margin-top:13px"><h3>'+(a.party==="rep"?"Countersign for EdgeClinical EHR":"Sign on behalf of the clinic")+'</h3><label class="field"><span>Full legal name (typed electronic signature)</span><input maxlength="100" id="edge-agreement-name" autocomplete="name"></label><label class="field"><span>Title / authority</span><input maxlength="100" id="edge-agreement-title" autocomplete="organization-title"></label><label class="check"><input type="checkbox" id="edge-agreement-entity"> '+h(a.entityConfirmation)+'</label><label class="check"><input type="checkbox" id="edge-agreement-attest"> '+h(a.attestation)+'</label><button type="button" class="btn primary" id="edge-agreement-sign" disabled>'+(a.party==="rep"?"Countersign agreement":"Electronically sign agreement")+'</button></div>':'')+
        (a.canVoid?'<div class="settings-card" style="margin-top:12px"><strong>Void pending agreement</strong><p class="muted">Preserves the unexecuted signed copy and permits preparation of a new agreement.</p><label class="field"><span>Reason</span><input id="edge-agreement-void-reason" maxlength="240"></label><button class="btn danger small" type="button" id="edge-agreement-void" disabled>Void and reissue</button></div>':'')+
        '<p class="muted" role="status" id="edge-agreement-status" style="margin-top:10px"></p>';
      const $=id=>document.getElementById("edge-agreement-"+id);
      $("back").onclick=()=>active()&&(ctx.home?ctx.home():manage(ctx));
      const call=async(action,extra,btn)=>{
        if(!active()||btn.disabled)return;
        btn.disabled=true;$("status").textContent="Saving…";
        try{await EdgeAuth.api(base+action,{method:"POST",body:JSON.stringify({clinic:ctx.clinic,type,hash:a.hash,...extra})});if(active()){ctx.toast(action==="approve"?"Template approved.":action==="void"?"Pending agreement voided.":"Signature saved.");await review(ctx,type)}}
        catch(e){if(active()){$("status").textContent=e.message||"Unable to save.";btn.disabled=false}}
      };
      if($("approve")){
        $("approval").onchange=()=>{$("approve").disabled=!$("approval").checked};
        $("approve").onclick=()=>{if($("approval").checked)call("approve",{approved:true},$("approve"))};
      }
      if($("sign")){
        const ready=()=>!!$("name").value.trim()&&!!$("title").value.trim()&&$("entity").checked&&$("attest").checked;
        const check=()=>{$("sign").disabled=!ready()};
        for(const k of ["name","title"])$(k).oninput=check;
        for(const k of ["entity","attest"])$(k).onchange=check;
        $("sign").onclick=()=>{if(ready())call("sign",{signerName:$("name").value,signerTitle:$("title").value,nameConfirmed:true,attested:true},$("sign"))};
      }
      if($("void")){
        $("void-reason").oninput=()=>{$("void").disabled=$("void-reason").value.trim().length<3};
        $("void").onclick=()=>{if(confirm("Void this unexecuted agreement and preserve its archived copy?"))call("void",{reason:$("void-reason").value,confirm:true},$("void"))};
      }
    }catch(e){if(active())node.textContent=e.message||"Unable to prepare agreement."}
  }
  return {button,open,manage,review};
})();
