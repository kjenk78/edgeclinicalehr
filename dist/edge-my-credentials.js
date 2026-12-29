// My credentials: a provider sees only their own, view only, and can ask for an update. Reviewers get it in Work inbox.
window.EdgeCreds=(()=>{
const real=()=>!!window.EDGE_REAL,mine=()=>real()&&!!assignedLogin&&!external&&!sessionBlocked()&&(["Clinician","Supervisor"].includes(role)||meProvider());
const may=()=>real()&&!external&&!sessionBlocked()&&!!clinicId&&(orgAdmin()||role==="Subadministrator"&&subadminClinic===clinicId||hasGrant("credentials"));
const call=(action,params,body)=>EdgeAuth.api("/api/credentials/"+action+(body?"":"?"+new URLSearchParams(params||{})),body?{method:"POST",body:JSON.stringify(body)}:undefined);
const b=(what,label,cls="small")=>'<button type="button" class="btn '+cls+'" data-cred-do="'+esc(what)+'">'+esc(label)+'</button>',say='<p role="status" aria-live="polite" data-cred-status style="margin:12px 0 0"></p>';
const NAMES={licenses:"State license",dea:"DEA registration",stateCs:"State controlled substance registration",npi:"NPI"},STATUS={pending:["amber","Waiting for review"],approved:["green","Approved"],declined:["red","Not approved"],withdrawn:["","Withdrawn"]};
let me=null,show=false,wait={clinic:"",at:0,list:[]},picked=null;
const num=v=>!v?"Not recorded":show?String(v):maskCred(v);
// ---- The provider's own page ----
function body(){
  if(!me)return '<p class="muted" role="status">Loading\u2026</p>';if(me.error)return empty(me.error);
  const table=(kind,rows,none)=>rows.length?'<div class="table-wrap"><table><thead><tr><th>Type</th><th>Number</th><th>State</th><th>Expiration</th><th></th></tr></thead><tbody>'+rows.map(x=>{const gone=x.expiration&&x.expiration<today(),soon=!gone&&x.expiration&&x.expiration<=dayOffset(90);return '<tr><td>'+esc(kind==="dea"?"DEA registration":x.type||NAMES[kind])+'</td><td>'+esc(num(x.number))+'</td><td>'+esc(x.state)+'</td><td>'+esc(x.expiration?fmtDate(x.expiration):"Not recorded")+(gone?' <span class="badge red">Expired</span>':soon?' <span class="badge amber">Renewal due</span>':"")+'</td><td>'+b("ask:"+kind+":"+(x.id||""),"Request an update")+'</td></tr>'}).join("")+'</tbody></table></div>':empty(none);
  const gap='<div style="height:18px"></div>';
  return panel("Identification","",b("show",show?"Hide numbers":"Show numbers"),registrationKv([["NPI",num(me.npi)],["Supervising physician",(me.supervisor||"None assigned")+(me.supervisor&&me.requireCosign?" \u00b7 co-sign required":"")]])+'<div class="panel-body">'+b("ask:npi:","Request an NPI correction")+'</div>')+gap+
    panel("State licenses","",b("ask:licenses:","Request to add a license"),table("licenses",me.licenses,"No licenses on file."))+gap+panel("DEA registrations","",b("ask:dea:","Request to add a DEA"),table("dea",me.dea,"No DEA registrations on file."))+gap+
    panel("State controlled substance registration","Only some states require it.",me.stateCs?"":b("ask:stateCs:","Request to add"),me.stateCs?table("stateCs",[me.stateCs],""):empty("Not recorded."))+gap+
    panel("My update requests","Nothing changes until a request is approved.","",me.requests.length?'<div class="panel-body">'+me.requests.map(r=>'<div class="file-row"><div><strong>'+esc((r.entry||r.kind==="npi"?"Update ":"Add ")+r.label+(r.state?" \u00b7 "+r.state:""))+'</strong><small>'+esc([r.number,r.expiration?"expires "+fmtDate(r.expiration):"","sent "+stamp(r.at)].filter(Boolean).join(" \u00b7 "))+'</small>'+(r.decidedBy?'<small>'+esc((r.status==="approved"?"Approved":"Reviewed")+" by "+r.decidedBy+(r.reason?": "+r.reason:""))+'</small>':"")+'</div><div class="heading-actions"><span class="badge '+STATUS[r.status][0]+'">'+STATUS[r.status][1]+'</span>'+(r.status==="pending"?b("withdraw:"+r.id,"Withdraw"):"")+'</div></div>').join("")+'</div>':empty("No requests yet."));
}
const draw=()=>{const el=document.querySelector("[data-my-credentials]");if(el)el.innerHTML=body()};
async function load(){try{me=await call("mine")}catch(e){me={error:e.message}}draw()}
function page(){if(!mine())return empty("This page is for providers.");queueMicrotask(load);return head("My credentials","View only. You see only your own. If something changes, ask for an update and a subadministrator at your clinic will review it.","")+'<div data-my-credentials>'+body()+'</div>'}
function ask(kind,id){
  const x=kind==="stateCs"?me.stateCs:kind==="npi"?null:id?me[kind].find(r=>r.id===id):null;if(id&&!x)return;picked={kind,entry:x?.id||""};const npi=kind==="npi";
  modal((npi?"Request an NPI correction":x?"Request an update":"Request to add")+(npi?"":" \u00b7 "+NAMES[kind]),'<form data-cred-ask novalidate><p class="muted" style="margin-top:0">'+(x&&kind!=="stateCs"?"Change only what is different. Leave the number blank if it stays the same.":"Enter it as it appears on the document.")+' The reviewers at your clinic will see what you enter.</p><div class="form-grid">'+(kind==="licenses"?field("License type","type","text",x?.type||"",'maxlength="40" placeholder="e.g. APRN, MD"'):"")+field(npi?"Correct NPI (10 digits)":x&&kind!=="stateCs"?"New number (if it changed)":"Number","number","text","",'maxlength="40" autocomplete="off"')+(npi?"":select("State","state",[["","Select"],...US_STATES.slice(0,52)],x?.state||"")+field("Expiration date","expiration","date",x?.expiration||""))+area("Note for the reviewer (optional)","note","","e.g. Renewed this week","span")+'</div>'+say+'<div style="margin-top:12px"><button type="submit" class="btn primary">Send for review</button></div></form>',"","Close");
}
// ---- Reviewers ----
async function check(force){if(!may()){wait={clinic:"",at:0,list:[]};return}if(!force&&wait.clinic===clinicId&&Date.now()-wait.at<120000)return;const cid=clinicId,had=wait.clinic===cid?wait.list.length:-1;wait={clinic:cid,at:Date.now(),list:had<0?[]:wait.list};try{const r=await call("waiting",{clinic:cid});if(clinicId!==cid)return;wait.list=r.requests;if(r.requests.length!==Math.max(had,0)&&["dashboard","inbox","credentialing"].includes(page_())&&!document.querySelector("#modal-root .modal"))render()}catch{}}
const page_=()=>window.edgePage?.()||"";
const items=()=>{if(!may())return [];queueMicrotask(()=>check());return wait.clinic===clinicId?wait.list:[]};
const banner=()=>{const n=items().length;return n?'<div class="callout warn" style="display:flex;justify-content:space-between;align-items:center;gap:12px;margin:0 0 18px"><span><strong>'+n+' credential update'+(n===1?"":"s")+' to review.</strong> A provider asked for a change. Nothing changes until it\u2019s approved.</span>'+b("review","Review")+'</div>':""};
function review(msg=""){
  if(!may())return;const list=wait.list,was=r=>r.was?[r.was.type,r.was.state,r.was.number,r.was.expiration?"expires "+fmtDate(r.was.expiration):""].filter(Boolean).join(" \u00b7 "):"Nothing on file";
  modal("Credential updates to review",(msg?'<p role="status" style="margin-top:0"><strong>'+esc(msg)+'</strong></p>':"")+(list.length?'<p class="muted" style="margin-top:0">Check each one against the document or the state\u2019s license lookup before approving. An approved change is marked Not verified until someone records the check.</p>'+list.map(r=>'<form class="settings-card" data-cred-decide="'+esc(r.id)+'" novalidate style="margin:0 0 14px"><h3>'+esc(r.provider)+' \u00b7 '+esc(r.label)+'</h3>'+registrationKv([["On file now",was(r)],["Requested",[r.type,r.state,r.number,r.expiration?"expires "+fmtDate(r.expiration):""].filter(Boolean).join(" \u00b7 ")],["Sent",stamp(r.at)],...(r.note?[["Note",r.note]]:[])])+field("Reason (needed if you don\u2019t approve)","reason","text","",'maxlength="300" autocomplete="off"')+say+'<div class="heading-actions" style="margin-top:12px"><button type="submit" class="btn small primary" value="yes">Approve and update</button><button type="submit" class="btn small danger" value="no">Don\u2019t approve</button></div></form>').join(""):empty("No updates are waiting for review.")),"","Close",true);
}
async function openReview(){await check(true);review()}
document.addEventListener("click",async e=>{const x=e.target.closest?.("[data-cred-do]");if(!x)return;e.preventDefault();const [cmd,a,c]=x.dataset.credDo.split(":");
  if(cmd==="show"){show=!show;draw()}else if(cmd==="ask"&&me&&!me.error)ask(a,c||"");else if(cmd==="review")openReview();
  else if(cmd==="withdraw"){x.disabled=true;try{me=await call("withdraw",null,{id:a});draw();toast("Request withdrawn.")}catch(err){x.disabled=false;toast(err.message)}}});
document.addEventListener("submit",async e=>{const f=e.target;if(!f.matches?.("[data-cred-ask],[data-cred-decide]"))return;e.preventDefault();e.stopImmediatePropagation();if(f.dataset.busy)return;const out=f.querySelector("[data-cred-status]"),v=n=>f.elements[n]?.value.trim()||"";f.dataset.busy="1";out.textContent="Saving\u2026";
  try{
    if(f.matches("[data-cred-ask]")){me=await call("request",null,{...picked,type:v("type"),number:v("number"),state:v("state"),expiration:v("expiration"),note:v("note")});close();draw();toast("Sent for review.");return}
    const yes=e.submitter?.value==="yes",r=await call("decide",null,{id:f.dataset.credDecide,approve:yes,reason:v("reason")});wait.list=r.requests;if(r.record)EdgeSync.accept("providerCredentials",r.record);render();review(yes?"Approved. The record is updated.":"Not approved. The provider can see your reason.");
  }catch(err){out.textContent=err.message;delete f.dataset.busy}
},true);
setInterval(()=>{if(real()&&document.visibilityState==="visible")check()},60000);
return {page,mine,items,banner,openReview};
})();
