// Manage site > Login locations: limit staff access to the clinic's own networks. The server checks every request.
window.EdgeClinicNetwork=(()=>{
"use strict";
const can=id=>!external&&!sessionBlocked()&&(orgAdmin()||role==="Subadministrator"&&id===clinicId);
const button=(id,label="Settings")=>window.EDGE_REAL&&can(id)?'<button type="button" class="btn small" data-net-open="'+esc(id)+'">'+icon("shield","tiny")+esc(label)+'</button>':"";
const line=(r={address:"",label:""})=>'<div class="net-row" style="display:grid;grid-template-columns:minmax(0,1.2fr) minmax(0,1fr) auto;gap:8px;margin:6px 0"><input class="input" name="address" maxlength="60" autocomplete="off" aria-label="Network address" placeholder="203.0.113.25" value="'+esc(r.address)+'"><input class="input" name="label" maxlength="60" autocomplete="off" aria-label="Location name" placeholder="Front office" value="'+esc(r.label)+'"><button type="button" class="btn small" data-net-remove>Remove</button></div>';
let state=null;
const person=id=>db.staff.find(u=>u.id===id);
const mayLimit=u=>u.access?.status!=="Suspended"&&(orgAdmin()||u.role!=="Subadministrator");
// The clinic window also lists people who have their own list.
function peopleSection(s){
  const own=(s.people||[]).filter(x=>person(x.staff)),rest=db.staff.filter(u=>u.clinic===s.clinic&&mayLimit(u)&&!own.some(x=>x.staff===u.id)).sort((a,b)=>String(a.name).localeCompare(String(b.name)));
  return '<h3 style="font-size:14px;margin:18px 0 4px">Limits for specific staff</h3><p class="muted" style="margin:0 0 8px">Give a person their own list. It is used instead of the clinic\u2019s list, even when clinic limits are off.</p>'+
    own.map(x=>{const u=person(x.staff);return '<div class="site-row"><div><strong>'+esc(u.name)+'</strong><small>'+esc(u.role)+' \u00b7 '+x.count+' location'+(x.count===1?"":"s")+'</small></div>'+(mayLimit(u)?'<button type="button" class="btn small" data-net-person="'+esc(u.id)+'">Edit</button>':"")+'</div>'}).join("")+
    (rest.length?'<div style="display:flex;gap:8px;margin-top:8px"><select class="input" data-net-pick aria-label="Staff member"><option value="">Choose a staff member</option>'+rest.map(u=>'<option value="'+esc(u.id)+'">'+esc(u.name+" \u00b7 "+u.role)+'</option>').join("")+'</select><button type="button" class="btn small" data-net-person="">Set limits</button></div>':"");
}
async function open(id,note="",staff=""){
  const c=db.clinics.find(x=>x.id===id);if(!c||!can(id))return toast("Only administrators and subadministrators can manage login locations.");
  modal("Login locations",'<p data-net-wait role="status">Loading\u2026</p>',"","",true);const wait=document.querySelector("[data-net-wait]");
  try{
    const s=await EdgeAuth.api("/api/clinic-network?"+new URLSearchParams({clinic:id,...(staff?{staff}:{})}));if(!wait.isConnected||!can(id))return;state=s;const u=staff?person(staff):null,who=u?esc(u.name):"";
    modal(u?"Login locations \u2014 "+u.name:"Login locations",'<form data-net-form novalidate><p style="margin-top:0"><strong>'+esc(c.name)+'</strong><br>'+(u?who+(s.enabled?" can use this clinic only from <strong>the locations below</strong>.":" follows <strong>the clinic\u2019s settings</strong>."):"Staff access is <strong>"+(s.enabled?"limited to the locations below":"open from any location")+"</strong>.")+'</p>'+
      '<label class="check"><input type="checkbox" name="enabled"'+(s.enabled?" checked":"")+'> <span>'+(u?"Allow "+who+" to use this clinic only from these locations":"Allow staff to use this clinic only from these locations")+'</span></label>'+
      '<h3 style="font-size:14px;margin:16px 0 4px">Approved locations</h3><div data-net-list>'+(s.rules.length?s.rules:[undefined]).map(r=>line(r)).join("")+'</div>'+
      '<div class="heading-actions" style="margin:8px 0 14px"><button type="button" class="btn small" data-net-add>Add location</button>'+(s.suggested?'<button type="button" class="btn small" data-net-here>Add the network I\u2019m on ('+esc(s.suggested)+')</button>':"")+'</div>'+
      (u?'<p class="muted">This list replaces the clinic\u2019s list for '+who+'. To let them work at the clinic too, add the clinic\u2019s address here. If an address changes, they\u2019re locked out until it\u2019s updated.</p>':callout("Before you turn this on: use the clinic\u2019s public internet address, and ask your internet provider whether it stays the same. If it changes, staff are locked out until you update it. Some offices have two kinds of address, such as 203.0.113.25 and 2001:db8:1:2::/64. Add both.","warn")+
      '<ul class="muted" style="padding-left:20px"><li>This covers everyone on the clinic\u2019s staff, including subadministrators. People already signed in at other locations lose access right away.</li><li>Staff who work from home or by phone data need their location added.</li><li>The organization administrator can always sign in. Patients aren\u2019t affected.</li></ul>'+peopleSection(s))+
      '<p role="status" aria-live="polite">'+esc(note)+'</p><button type="submit" class="btn primary">Save locations</button>'+(u?' <button type="button" class="btn" data-net-open="'+esc(id)+'">Back to clinic locations</button>':"")+'</form>',"","Close",true);
  }catch(e){if(wait.isConnected)wait.textContent=e.message||"Couldn\u2019t load the login locations."}
}
document.addEventListener("click",e=>{
  const o=e.target.closest?.("[data-net-open]");if(o){e.preventDefault();return open(o.dataset.netOpen)}
  const f=e.target.closest?.("[data-net-form]");if(!f)return;const list=f.querySelector("[data-net-list]");
  const pick=e.target.closest("[data-net-person]");if(pick){const sid=pick.dataset.netPerson||f.querySelector("[data-net-pick]").value;if(!sid){f.querySelector("[role=status]").textContent="Choose a staff member first.";return}return open(state.clinic,"",sid)}
  if(e.target.closest("[data-net-remove]"))e.target.closest(".net-row").remove();
  else if(e.target.closest("[data-net-add]")){list.insertAdjacentHTML("beforeend",line());list.lastElementChild.querySelector("input").focus()}
  else if(e.target.closest("[data-net-here]")){
    if([...list.querySelectorAll('[name="address"]')].some(x=>x.value.trim()===state.suggested)){f.querySelector("[role=status]").textContent="Your network is already listed.";return}
    const blank=[...list.querySelectorAll(".net-row")].find(r=>!r.querySelector('[name="address"]').value.trim());blank?.remove();list.insertAdjacentHTML("beforeend",line({address:state.suggested,label:""}));list.lastElementChild.querySelector('[name="label"]').focus()}
});
document.addEventListener("submit",async e=>{
  const f=e.target.closest?.("[data-net-form]");if(!f)return;e.preventDefault();e.stopImmediatePropagation();
  const b=f.querySelector('[type="submit"]'),out=f.querySelector("[role=status]");if(b.disabled)return;
  const rules=[...f.querySelectorAll(".net-row")].map(r=>({address:r.querySelector('[name="address"]').value.trim(),label:r.querySelector('[name="label"]').value.trim()})).filter(r=>r.address||r.label);
  b.disabled=true;out.textContent="Saving\u2026";
  try{const s=await EdgeAuth.api("/api/clinic-network",{method:"POST",body:JSON.stringify({clinic:state.clinic,...(state.staff?{staff:state.staff}:{}),enabled:f.elements.enabled.checked,rules,expected:state.updatedAt})});if(f.isConnected)await open(s.clinic,s.staff?(s.enabled?"Saved. This person can sign in only from these locations.":"Saved. This person follows the clinic\u2019s settings."):"Saved. Staff access is "+(s.enabled?"limited to these locations"+(s.currentAllowed?".":". The network you\u2019re on now isn\u2019t one of them."):"open from any location."),s.staff)}
  catch(x){out.textContent=x.message||"The locations weren\u2019t saved.";b.disabled=false}
},true);
return {open,button};
})();
