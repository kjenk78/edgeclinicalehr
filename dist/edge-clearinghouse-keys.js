"use strict";
// Manage site > Clearinghouse: the organization administrator types in each clinic's own clearinghouse key.
// Also shows the answer to a live eligibility check. The server checks permissions; see lib/clearinghouse-live.mjs.
window.EdgeClearinghouse=(()=>{
const api=(action,body,q="")=>EdgeAuth.api("/api/clearinghouse-keys/"+action+q,body?{method:"POST",body:JSON.stringify(body)}:{});
const real=()=>!!window.EDGE_REAL&&!external,may=()=>real()&&orgAdmin();
const b=(label,cmd,cls="",ic="")=>'<button type="button" class="btn '+cls+'" data-chk="'+esc(cmd)+'">'+(ic?icon(ic,"tiny"):"")+esc(label)+'</button>';
const HOW={availity:"In Availity\u2019s developer portal, open <strong>My Apps</strong>, then the clinic\u2019s production app. The key and secret appear after Availity approves access. A demo key won\u2019t work here.",claimmd:"In the clinic\u2019s Claim.MD account, open <strong>Settings</strong>, then <strong>Account Settings</strong>, and create an API AccountKey."};
let state=null,pick="";
function siteRow(id){const on=window.EDGE_REAL?.eligibilityClinics?.includes(id);return {status:on?"Live eligibility checks on":"Availity, Claim.MD or Inovalon \u00b7 live eligibility checks off",button:b("Settings","open:"+id,"small","settings")}}
async function open(id){
  if(!may())return toast("Only the organization administrator can set up a clearinghouse.");
  modal("Clearinghouse",'<p role="status" data-chk-wait>Loading\u2026</p>');const w=document.querySelector("[data-chk-wait]");
  try{const s=await api("settings",null,"?clinic="+encodeURIComponent(id));if(!w.isConnected||!may())return;state=s;pick=s.vendor||"availity";paint()}catch(e){if(w.isConnected)w.textContent=e.message||"This couldn\u2019t be loaded."}
}
function sync(){const l=window.EDGE_REAL?.eligibilityClinics;if(!l||!state)return;const on=Object.values(state.vendors).some(v=>v.on),i=l.indexOf(state.clinic);if(on&&i<0)l.push(state.clinic);if(!on&&i>=0)l.splice(i,1)}
function paint(note="",bad=false){
  const s=state,v=s.vendors[pick],active=s.vendors[s.vendor]?.on?s.vendors[s.vendor]:null,missing=[s.npi?"":"clinic NPI",pick==="claimmd"&&!s.ein?"clinic tax ID (EIN)":""].filter(Boolean);
  const cards='<div class="chk-pick" role="radiogroup" aria-label="Clearinghouse">'+Object.entries(s.vendors).map(([k,x])=>'<label class="chk-card'+(k===pick?" on":"")+'"><input type="radio" name="chkVendor" value="'+k+'"'+(k===pick?" checked":"")+'><span><strong>'+esc(x.name)+'</strong><small>'+(x.on?"On":x.saved?"Key saved \u00b7 off":x.ready?"No key yet":"Waiting on Inovalon")+'</small></span></label>').join("")+'</div>';
  const entry=!v.ready?callout("Inovalon can\u2019t be connected yet. It gives its connection instructions only to approved partners. Once APRN Edge has them, its key boxes will appear here.","warn"):!s.canStore?callout("This server isn\u2019t set up to store keys yet.","warn"):
    '<details'+(v.saved?"":" open")+'><summary>'+(v.saved?"Replace or remove the key":"Enter this clinic\u2019s "+esc(v.name)+" key")+'</summary><p class="muted" style="margin:10px 0">'+HOW[pick]+'</p>'+
    v.fields.map(f=>'<label class="field" style="margin-bottom:10px"><span>'+esc(f.label)+'</span><span class="chk-line"><input class="input" type="password" name="chk-'+f.name+'" maxlength="300" autocomplete="new-password" autocapitalize="off" spellcheck="false" data-1p-ignore data-lpignore="true"><button type="button" class="btn small" data-chk="show" aria-pressed="false">Show</button></span></label>').join("")+
    '<label class="check" style="margin:8px 0"><input type="checkbox" name="chkMine"> <span>This key belongs to '+esc(s.name)+'\u2019s own '+esc(v.name)+' account.</span></label><p class="muted" style="margin:0 0 10px">The key is checked with '+esc(v.name)+', then stored encrypted. No patient information is sent for this check, and no one can view the key again.</p><div class="heading-actions">'+b("Check and save key","save","primary small","check")+(v.saved?b("Remove key","remove","small danger"):"")+'</div></details>';
  const power=!v.saved?"":'<fieldset class="pay-group"><legend>Live eligibility checks</legend>'+(v.on?'<p style="margin:0 0 10px"><strong>On.</strong> Staff who handle insurance can check coverage from the patient\u2019s registration.</p>'+b("Turn off","off","small"):
    (pick!==s.vendor?callout("Save this clinic\u2019s "+esc(v.name)+" key again to switch to it.","warn"):missing.length?callout("Add the "+esc(missing.join(" and "))+" under Clinic identifiers before checking coverage.","warn"):"")+(pick===s.vendor?'<label class="check" style="margin:8px 0"><input type="checkbox" name="chkBaa"> <span>A signed business associate agreement with '+esc(v.name)+' covers this clinic.</span></label>'+b("Turn on","on","primary small"):""))+'</fieldset>';
  modal("Clearinghouse \u00b7 "+s.name,'<div class="stack" data-chk-form><style>.chk-pick{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px}.chk-card{display:flex;gap:10px;align-items:center;padding:12px;border:1px solid var(--line,#d5dee3);border-radius:10px;cursor:pointer}.chk-card.on{border-color:var(--teal,#0f766e);box-shadow:inset 0 0 0 1px var(--teal,#0f766e)}.chk-card small{display:block}.chk-line{display:flex;gap:8px}.chk-line .input{flex:1;min-width:0}</style>'+
    cards+(v.saved?'<p style="margin:0"><strong>'+esc(v.name)+' key saved</strong>, ending '+esc(v.last4)+'.</p>':"")+(active&&active!==v?'<p class="muted" style="margin:0">This clinic is using '+esc(active.name)+' now. Saving a different clearinghouse\u2019s key switches the clinic to it, and checks stay off until you turn them on.</p>':"")+entry+power+
    '<p class="muted" style="margin:0">This covers insurance eligibility only. Claims aren\u2019t sent electronically from the EHR yet.</p><p role="status" aria-live="polite" data-chk-say'+(bad?' style="color:var(--red,#b42318)"':"")+'>'+esc(note)+'</p></div>',"","",true);
}
async function run(btn,action,body,done){const f=btn.closest("[data-chk-form]"),say=f.querySelector("[data-chk-say]"),was=btn.textContent;btn.disabled=true;say.style.color="";say.textContent=action==="save"?"Checking the key\u2026":"Saving\u2026";try{const s=await api(action,{clinic:state.clinic,vendor:pick,...body});state=s;sync();if(f.isConnected)paint(done)}catch(e){if(f.isConnected){say.style.color="var(--red,#b42318)";say.textContent=e.message||"That didn\u2019t work.";btn.disabled=false}}}
document.addEventListener("change",e=>{if(e.target.name==="chkVendor"&&state){pick=e.target.value;paint()}else if(["chkMine","chkBaa"].includes(e.target.name)){const o=e.target.closest("[data-chk-form]")?.querySelector("[data-chk-say]");if(o)o.textContent=""}});
document.addEventListener("click",e=>{
  const btn=e.target.closest("[data-chk]");if(!btn||btn.disabled)return;e.preventDefault();const [cmd,id,kind,ref]=btn.dataset.chk.split(":"),f=btn.closest("[data-chk-form]"),say=t=>{const o=f.querySelector("[data-chk-say]");o.style.color="var(--red,#b42318)";o.textContent=t};
  if(cmd==="open")return open(id);
  if(cmd==="again")return again(btn,id,kind,ref);
  if(cmd==="show"){const i=btn.parentElement.querySelector("input"),on=i.type==="password";i.type=on?"text":"password";btn.textContent=on?"Hide":"Show";btn.setAttribute("aria-pressed",String(on));return}
  if(!f||!may())return;const name=state.vendors[pick].name;
  if(cmd==="save"){const body={confirmed:true};for(const x of state.vendors[pick].fields){const v=f.querySelector('[name="chk-'+x.name+'"]').value.trim();if(!v)return say("Enter the "+x.label+".");body[x.name]=v}if(!f.querySelector('[name="chkMine"]').checked)return say("Confirm that this key belongs to this clinic\u2019s own account.");return run(btn,"save",body,name+" accepted the key, and it\u2019s saved.")}
  if(cmd==="on"){if(!f.querySelector('[name="chkBaa"]').checked)return say("Confirm the agreement with "+name+" first.");return run(btn,"switch",{on:true,agreement:true},"Live eligibility checks are on for this clinic.")}
  if(cmd==="off")return run(btn,"switch",{on:false},"Live eligibility checks are off for this clinic.");
  if(cmd==="remove"&&confirm("Remove this clinic\u2019s "+name+" key? Eligibility checks stop until a new key is saved."))return run(btn,"remove",{confirmed:true},"Key removed.");
});

// ---- The answer to one check ----
const usd=v=>"$"+Number(v).toLocaleString("en-US",{minimumFractionDigits:2,maximumFractionDigits:2}),has=v=>v!==null&&v!==undefined;
const value=l=>has(l.percent)?l.percent+"%":[has(l.amount)?usd(l.amount):has(l.total)?usd(l.total):"",has(l.remaining)?usd(l.remaining)+" left":""].filter(Boolean).join(" \u00b7 ");
function result(pid,kind,r){
  const p=P(pid),x=r.result;if(!p||!x)return;let body;
  if(x.status==="pending")body=callout("The insurance company hasn\u2019t answered yet. Wait a minute, then check for the answer.","warn");
  else if(x.status==="problem"||x.problem)body=callout(esc(x.problem),"warn")+(x.notes?.length?'<ul style="margin:8px 0 0 18px">'+x.notes.map(n=>'<li>'+esc(n)+'</li>').join("")+'</ul>':"");
  else{
    const facts=[["Plan",x.plan],["Type",x.planType],["Group",x.group],["Coverage began",x.begins&&fmtDate(x.begins)],["Coverage ends",x.ends&&fmtDate(x.ends)]].filter(f=>f[1]);
    body='<div class="receipt-highlight"><div><strong>'+esc(p.name)+'</strong><small>'+esc(r.payer||"")+'</small></div><span class="badge '+({active:"green",inactive:"red"}[x.status]||"amber")+'">'+({active:"Active coverage",inactive:"Not active"}[x.status]||"Needs review")+'</span></div>'+
      (x.status==="unclear"?callout("The answer didn\u2019t clearly say whether coverage is active. Confirm with the insurance company.","warn"):"")+(facts.length?'<div class="kv">'+facts.map(([a,v])=>'<div><span>'+esc(a)+'</span><strong>'+esc(v)+'</strong></div>').join("")+'</div>':"")+
      (x.lines?.length?'<div class="table-wrap"><table><thead><tr><th>Benefit</th><th>Service</th><th>Network</th><th>Applies to</th><th>Amount</th></tr></thead><tbody>'+x.lines.map(l=>'<tr><td>'+esc(l.type)+'</td><td>'+esc(l.service||"\u2014")+'</td><td>'+esc(l.network||"Not stated")+'</td><td>'+esc([l.level,l.period].filter(Boolean).join(" \u00b7 ")||"\u2014")+'</td><td><strong>'+esc(value(l))+'</strong></td></tr>').join("")+'</tbody></table></div>'+(x.more?'<p class="muted">'+x.more+' more benefit lines aren\u2019t shown.</p>':""):'<p class="muted">No copay or deductible amounts were returned.</p>')}
  modal("Eligibility check \u00b7 "+(kind==="primary"?"primary":"secondary")+" insurance",'<div class="stack" data-chk-result="'+esc(x.status)+'">'+body+'<p class="muted" style="margin:0">Checked through '+esc(x.vendor)+' '+esc(stamp(x.at))+'. This is what the insurance company reported today, not a promise of payment.</p><div class="heading-actions">'+
    (x.status==="pending"?b("Check for the answer","again:"+pid+":"+kind+":"+x.check,"primary small"):x.problem?(registrationFinanceEdit()?btn("Fix coverage details","regedit:"+pid+":"+kind,"note","small primary"):""):registrationFinanceEdit()?btn("Record verification result","regedit:"+pid+":"+kind,"note","small primary"):"")+'</div></div>',"","",true);
}
async function again(btn,pid,kind,check){btn.disabled=true;btn.textContent="Checking\u2026";const box=btn.closest("[data-chk-result]"),scope=clinicalSessionKey();try{const r=await EdgeAuth.api("/api/insurance-billing/eligibility",{method:"POST",body:JSON.stringify({patient:pid,kind,serviceDate:today(),check})});if(scope===clinicalSessionKey()&&box.isConnected)result(pid,kind,r)}catch(e){if(box.isConnected){btn.disabled=false;btn.textContent="Check for the answer"}toast(e.message||"Eligibility check failed.")}}
return {siteRow,open,result};
})();
