// Removing test patients and test clinic sites before going live. Organization administrator only; the server decides.
window.EdgeRemoval=(()=>{
const can=()=>window.EDGE_REAL&&orgAdmin(),plural=(n,w)=>n+" "+w+(n===1?"":"s");
const call=(action,params,body)=>EdgeAuth.api("/api/removal/"+action+(body?"":"?"+new URLSearchParams(params)),body?{method:"POST",body:JSON.stringify(body)}:undefined);
const button=(what,id,label,danger)=>'<button type="button" class="btn small'+(danger?" danger":"")+'" data-removal="'+what+'" data-id="'+esc(id)+'">'+esc(label)+'</button>';
const patients=(c,row)=>can()?row("Test patients","Permanently remove made-up patients before going live",button("patients",c.id,"Remove test patients")):"";
const site=(c,row)=>can()?row("Delete clinic site",c.access?.status==="Suspended"?"Permanently removes this site and everything in it":"Suspend the clinic first",button("clinic",c.id,"Delete site",true)):"";
const wait=title=>{modal(title,'<p data-removal-wait role="status">Loading\u2026</p>',"","Close");return document.querySelector("[data-removal-wait]")};
const status='<p role="status" aria-live="polite" data-removal-status style="margin:12px 0"></p>';
const reload=()=>{try{sessionStorage.removeItem(VIEW_KEY)}catch{}setTimeout(()=>location.replace("/app"),1400)};
let data=null;
async function openClinic(id){
  const el=wait("Delete clinic site");try{const v=await call("clinic",{clinic:id});if(!el.isConnected)return;data=v;const n=v.counts;
    if(v.holds.length)return modal("Delete clinic site \u00b7 "+v.name,'<p style="margin-top:0">Before this site can be deleted:</p><ul style="margin:0 0 0 18px;line-height:1.7">'+v.holds.map(h=>'<li>'+esc(h)+'</li>').join("")+'</ul>',"","Close");
    modal("Delete clinic site \u00b7 "+v.name,'<form data-removal-form="clinic" novalidate>'+callout("This permanently deletes the site and everything in it. It can\u2019t be undone.","warn")+'<p style="margin:14px 0 0"><strong>'+esc([plural(n.patients,"patient"),plural(n.staff,"staff record"),plural(n.appointments,"appointment"),plural(n.notes,"note"),plural(n.dispenses,"dispensing record")].join(", "))+'</strong><br><span class="muted">'+plural(n.records,"record")+' in all, plus scans, faxes, inventory, settings and sign-in access for this site.</span></p>'+(v.reported?callout("Dispensing reports were sent to the state from this site. Deleting it does not withdraw them. Correct those with the state first if they were tests.","warn"):"")+'<p class="muted">If real patients were ever seen here, keep the site suspended instead. Their records usually have to be kept for years.</p><div class="form-grid" style="margin:14px 0">'+field("Type the clinic\u2019s name to confirm","confirmName","text","","autocomplete=off placeholder=\""+esc(v.name)+"\"","span")+field("Reason","reason","text","","autocomplete=off placeholder=\"e.g. Test site, removed before going live\"","span")+'</div><label class="check"><input type="checkbox" name="test"> <span>This site holds only test information. No real patients were seen here.</span></label>'+status+'<button type="submit" class="btn danger">Delete site permanently</button></form>',"","Close",true);
  }catch(e){if(el.isConnected)el.textContent=e.message}
}
const picked=f=>[...f.querySelectorAll('[name="pick"]:checked')].map(x=>data.patients.find(p=>p.id===x.value)).filter(Boolean),phrase=n=>"DELETE "+n;
async function openPatients(id){
  const el=wait("Remove test patients");try{const v=await call("patients",{clinic:id});if(!el.isConnected)return;data=v;
    if(!v.patients.length)return modal("Remove test patients \u00b7 "+v.name,empty("There are no patients at this clinic."),"","Close");
    modal("Remove test patients \u00b7 "+v.name,'<form data-removal-form="patients" novalidate>'+callout("Choose only made-up patients. Their charts, visits, dispensing records and payments are permanently deleted, and dispensed supply goes back in stock. It can\u2019t be undone.","warn")+'<div class="table-wrap" style="max-height:320px;overflow:auto;margin:12px 0"><table><thead><tr><th></th><th>Patient</th><th>Date of birth</th><th>Records</th></tr></thead><tbody>'+v.patients.map((p,i)=>'<tr><td><input type="checkbox" name="pick" id="rm-'+i+'" value="'+esc(p.id)+'"></td><td><label for="rm-'+i+'"><strong>'+esc(p.name)+'</strong>'+(p.status==="Inactive"?' <span class="muted">Inactive</span>':"")+'</label></td><td>'+esc(p.dob?fmtDate(p.dob):"")+'</td><td>'+plural(p.records,"record")+(p.dispenses?", "+p.dispenses+" dispensing":"")+'</td></tr>').join("")+'</tbody></table></div><div class="form-grid" style="margin:14px 0">'+field("Reason","reason","text","","autocomplete=off placeholder=\"e.g. Test patients, removed before going live\"","span")+field("Type DELETE and the number of patients chosen","phrase","text","","autocomplete=off","span")+'</div><label class="check"><input type="checkbox" name="test"> <span>Every patient I chose is made up. None is a real person.</span></label>'+status+'<button type="submit" class="btn danger" data-removal-go>Delete chosen patients</button></form>',"","Close",true);
  }catch(e){if(el.isConnected)el.textContent=e.message}
}
document.addEventListener("click",e=>{const b=e.target.closest?.("[data-removal]");if(!b||!can())return;e.preventDefault();b.dataset.removal==="clinic"?openClinic(b.dataset.id):openPatients(b.dataset.id)});
document.addEventListener("change",e=>{const f=e.target.name==="pick"&&e.target.closest("[data-removal-form]");if(!f)return;const n=picked(f).length;f.querySelector("[data-removal-status]").textContent=n?plural(n,"patient")+" chosen. Type "+phrase(n)+" to confirm.":"";f.querySelector("[data-removal-go]").textContent=n?"Delete "+plural(n,"patient")+" permanently":"Delete chosen patients"});
document.addEventListener("submit",async e=>{
  const f=e.target.closest?.("[data-removal-form]");if(!f)return;e.preventDefault();e.stopImmediatePropagation();const b=f.querySelector('[type="submit"]'),out=f.querySelector("[data-removal-status]"),v=f.elements,say=t=>{out.textContent=t};if(b.disabled||!can())return;
  const reason=v.reason.value.trim(),list=f.dataset.removalForm==="patients"?picked(f):null;
  if(list&&!list.length)return say("Choose at least one patient.");if(reason.length<5)return say("Enter a reason.");
  if(list?v.phrase.value.trim().toUpperCase()!==phrase(list.length):v.confirmName.value.trim().toLowerCase()!==data.name.trim().toLowerCase())return say(list?"Type "+phrase(list.length)+" to confirm.":"Type the clinic\u2019s name exactly: "+data.name);
  if(!v.test.checked)return say(list?"Confirm that every chosen patient is made up.":"Confirm that this site holds only test information.");
  b.disabled=true;let done=0;
  try{await window.EdgeSync?.flush?.();
    if(!list){say("Deleting\u2026");const r=await call("clinic",null,{clinic:data.id,confirmName:v.confirmName.value,reason,testClinic:true});say("Deleted the site and "+plural(r.records,"record")+". Reloading\u2026");return reload()}
    for(const p of list){say("Deleting "+(done+1)+" of "+list.length+"\u2026");await call("patient",null,{patientId:p.id,confirmName:p.name,reason,testPatient:true});done++}
    say("Deleted "+plural(done,"patient")+". Reloading\u2026");reload();
  }catch(x){say((done?"Deleted "+done+" of "+list.length+", then stopped: ":"")+x.message);if(done)out.textContent+=" Reload the page to see what is left.";else b.disabled=false}
},true);
return {patients,site};
})();
