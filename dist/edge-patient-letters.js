"use strict";
// Independent, clinic-scoped document workflow. No note, prescription, or
// generic patient-record permissions are changed by generating a letter.
window.EdgePatientLetters = (() => {
  const origin="/api/patient-letters/", h=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const q=ctx=>new URLSearchParams({clinic:ctx.clinic,patient:ctx.patient});
  const $=id=>document.getElementById(id);
  const readable=d=>new Intl.DateTimeFormat("en-US",{dateStyle:"medium",timeZone:"UTC"}).format(new Date(d+"T00:00:00Z"));
  const renderFile=(ctx,r)=>{
    if(!ctx.valid())return;
    const blob=new Blob([Uint8Array.from(atob(r.data),x=>x.charCodeAt(0))],{type:"application/pdf"}),url=URL.createObjectURL(blob);
    ctx.modal("Prescription Medication Verification - Phentermine",
      '<div id="edge-letter-viewer"><p class="muted" style="margin-bottom:10px">'+(ctx.portal?"Released by your clinic.":"Saved to the patient’s Documents.")+' Use the PDF viewer’s print control to print the letter, or download a copy.</p><iframe title="Medication verification letter PDF" src="'+url+'" style="width:100%;height:65vh;border:1px solid var(--line);border-radius:8px"></iframe><p style="margin-top:12px"><a class="btn primary" href="'+url+'" download="'+h(r.doc.name)+'">Download PDF</a></p></div>',"","Close",true);
    const root=$("modal-root"), viewer=$("edge-letter-viewer");
    const obs=new MutationObserver(()=>{if($("edge-letter-viewer")!==viewer||!ctx.valid()){obs.disconnect();URL.revokeObjectURL(url);if($("edge-letter-viewer")===viewer)root.innerHTML=""}});
    obs.observe(root,{childList:true,subtree:true});
  };
  function list(ctx){
    const id=ctx.portal?"edge-portal-letters":"edge-patient-letter-list";
    queueMicrotask(async()=>{
      const el=$(id);
      if(!el||el.dataset.patient!==ctx.patient||el.dataset.clinic!==ctx.clinic||!ctx.valid())return;
      try{
        const {docs}=await EdgeAuth.api(origin+"list?"+q(ctx));
        if($(id)!==el||!ctx.valid())return;
        if(ctx.portal&&!docs.length)return;
        el.hidden=false;
        el.innerHTML=(ctx.portal?'<div class="panel"><div class="panel-head"><h2>Released medication letters</h2></div><div class="panel-body">':"")+
          (docs.length?docs.map(d=>'<div class="file-row"><div style="flex:1"><strong>'+h(d.name.replace(/\.pdf$/i,""))+'</strong><div class="muted">'+h(readable(d.date))+(ctx.portal?"":" · Issued by "+h(d.by)+(d.released?" · Portal released":""))+'</div></div><button type="button" class="btn small" data-letter-open="'+h(d.id)+'">View / print PDF</button>'+(!ctx.portal&&ctx.canDelete?'<button type="button" class="btn small danger" data-letter-delete="'+h(d.id)+'">Delete</button>':"")+'</div>').join(""):'<p class="muted">No verification letters issued yet.</p>')+(ctx.portal?"</div></div>":"");
        el.querySelectorAll("[data-letter-open]").forEach(b=>b.onclick=async()=>{
          if(!ctx.valid())return;b.disabled=true;
          try {const r=await EdgeAuth.api(origin+"file?"+q(ctx)+"&id="+encodeURIComponent(b.dataset.letterOpen));if(ctx.valid())renderFile(ctx,r)}
          catch(e){if(ctx.valid())ctx.toast(e.message||"Unable to open letter.")}
          finally{b.disabled=false}
        });
        el.querySelectorAll("[data-letter-delete]").forEach(b=>b.onclick=async()=>{
          if(!ctx.valid()||!ctx.canDelete)return;
          const reason=prompt("Delete this verification letter? Enter the reason. The PDF will be removed, and deletion will be recorded in the document audit.");
          if(reason===null)return;
          if(reason.trim().length<3)return ctx.toast("Enter a reason to delete the letter.");
          b.disabled=true;
          try{await EdgeAuth.api("/api/scans/delete",{method:"POST",body:JSON.stringify({clinic:ctx.clinic,patient:ctx.patient,id:b.dataset.letterDelete,reason:reason.trim()})});if(ctx.valid()){ctx.refresh();ctx.toast("Letter deleted.")}}
          catch(e){if(ctx.valid())ctx.toast(e.message||"Unable to delete letter.")}
          finally{b.disabled=false}
        });
      }catch(e){if($(id)===el&&ctx.valid()&&!ctx.portal)el.textContent="Unable to load verification letters: "+e.message}
    });
    return '<div id="'+id+'" data-clinic="'+h(ctx.clinic)+'" data-patient="'+h(ctx.patient)+'" aria-live="polite" '+(ctx.portal?'hidden':'')+'>'+(ctx.portal?"":'<p class="muted">Loading verification letters…</p>')+'</div>';
  }
  async function open(ctx){
    if(!ctx.valid()||ctx.portal)return;
    const requestId=crypto.randomUUID();
    ctx.modal("Generate letter — Phentermine",'<div id="edge-letter-form" data-request="'+requestId+'"><p class="muted">Loading patient and verification dates…</p></div>');
    const form=$("edge-letter-form"), active=()=>ctx.valid()&&$("edge-letter-form")===form;
    try{
      const s=await EdgeAuth.api(origin+"status?"+q(ctx));
      if(!active())return;
      form.innerHTML='<div class="settings-card" style="margin-bottom:14px"><strong>'+h(s.patient)+'</strong><div class="muted">Patient from the selected chart · '+h(ctx.clinicName)+'</div></div>'+
        '<h3>Prescription Medication Verification – Phentermine</h3><p class="muted" style="margin:7px 0 15px">The letter is filed in this patient’s Documents and records your identity as the issuer.</p>'+
        '<fieldset style="border:1px solid var(--line);border-radius:8px;padding:12px"><legend style="font-weight:700">Required prescription verification</legend><p style="margin:0 0 10px">Have you verified that this patient has been prescribed phentermine within the past three months ('+h(readable(s.start))+' through '+h(readable(s.today))+')?</p><label class="check"><input type="radio" name="edge-letter-verification" value="yes"> Yes — I verified the prescription.</label><label class="check"><input type="radio" name="edge-letter-verification" value="no"> No / unable to verify.</label><label class="field" style="margin-top:12px"><span>Verified prescription date (optional)</span><input id="edge-letter-date" type="date" min="'+h(s.start)+'" max="'+h(s.today)+'"></label></fieldset>'+
        '<label class="field" style="margin-top:14px"><span>Provider signature on the letter</span><select class="input" id="edge-letter-signer">'+(s.providers.length===1?"":'<option value="">Choose a provider</option>')+s.providers.map(n=>'<option value="'+h(n)+'">'+h(n)+'</option>').join("")+'</select></label><p class="muted" style="margin:6px 0 0">'+(s.providers.length?"Choose the provider who prescribed the phentermine and allows staff to issue this letter for them.":"This clinic has no active providers. An administrator can add one in Clinic & team settings.")+'</p>'+
        (s.portalEnabled?'<label class="check" style="margin-top:14px"><input type="checkbox" id="edge-letter-release"> Also release this letter to the patient’s portal at their request.</label>':"")+
        '<p id="edge-letter-message" role="status" class="muted" style="margin-top:12px">Select Yes only after checking the prescription record. If you cannot verify it, do not issue the letter.</p><button type="button" class="btn primary" id="edge-letter-generate" disabled style="margin-top:13px">Generate letter (PDF)</button>';
      const b=$("edge-letter-generate"),date=$("edge-letter-date"),release=$("edge-letter-release"),signer=$("edge-letter-signer"),message=$("edge-letter-message");
      const confirmed=()=>form.querySelector('input[name="edge-letter-verification"]:checked')?.value==="yes";
      let busy=false;
      const check=()=>{b.disabled=busy||!confirmed()||!signer.value||!date.validity.valid;message.textContent=!confirmed()?"The letter cannot be generated until the prescription is verified.":!signer.value?"Choose the provider signature.":"Confirm the patient and provider, then generate the PDF."};
      form.querySelectorAll('input[name="edge-letter-verification"]').forEach(r=>r.onchange=check);date.oninput=check;signer.onchange=check;
      b.onclick=async()=>{
        if(!active()||busy||!confirmed()||!signer.value||!date.validity.valid)return;
        busy=true;b.disabled=true; message.textContent="Generating and saving the letter…";
        try{
          const r=await EdgeAuth.api(origin+"generate",{method:"POST",body:JSON.stringify({id:requestId,clinic:ctx.clinic,patient:ctx.patient,verified:true,signer:signer.value,rangeStart:s.start,rangeEnd:s.today,prescriptionDate:date.value,release:!!release?.checked})});
          if(!active())return;
          ctx.refresh();renderFile(ctx,r);ctx.toast("Verification letter saved.");
        }catch(e){if(active()){busy=false;b.disabled=!confirmed()||!signer.value||!date.validity.valid;message.textContent=e.message||"Unable to save the letter. Retry before printing."}}
      };
    }catch(e){if(active())form.textContent=e.message||"Unable to load the verification form."}
  }
  return {open,list};
})();
