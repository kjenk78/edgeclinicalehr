"use strict";
(() => {
  const $=id=>document.getElementById(id),api=(action,query="")=>EdgeAuth.api("/api/developer/"+action+query);
  const post=(action,body)=>EdgeAuth.api("/api/developer/"+action,{method:"POST",body:JSON.stringify(body)});
  let overview=null,repository=null,selected=null,pullRequest=0,busy=false;
  const text=(id,value)=>$(id).textContent=value??"";
  function message(id,value,kind=""){const el=$(id);el.textContent=value;el.classList.toggle("error",kind==="error");el.classList.toggle("good",kind==="good")}
  const el=(tag,value,cls)=>{const e=document.createElement(tag);if(value!==undefined)e.textContent=value;if(cls)e.className=cls;return e};
  const link=(title,url)=>{const a=el("a",title);a.href=url;a.target="_blank";a.rel="noopener noreferrer";return a};
  const empty=(container,msg)=>container.replaceChildren(el("div",msg,"empty"));
  const row=(title,detail,action)=>{
    const r=el("div",undefined,"item"),main=el("div");main.append(el("strong",title),el("small",detail||""));r.append(main);if(action)r.append(action);return r;
  };
  const button=(title,fn)=>{const b=el("button",title,"secondary");b.type="button";b.addEventListener("click",fn);return b};
  const date=v=>{const d=new Date(v);return Number.isNaN(d.valueOf())?"":d.toLocaleString()};
  const writable=()=>!!(overview?.writes&&overview?.fresh&&!busy);
  const getAppearance=()=>({navigationDensity:$("density").value,showHelpShortcut:$("help").checked,maintenanceNotice:$("notice").value.trim()});
  function applyAppearance(v){$("density").value=v.navigationDensity;$("help").checked=v.showHelpShortcut;$("notice").value=v.maintenanceNotice;preview()}
  function preview(){
    const v=getAppearance();$("previewNav").classList.toggle("compact",v.navigationDensity==="compact");$("previewHelp").hidden=!v.showHelpShortcut;
    text("previewNotice",v.maintenanceNotice);$("previewNotice").hidden=!v.maintenanceNotice;
    $("propose").disabled=!(repository&&writable()&&JSON.stringify(v)!==JSON.stringify(repository.current));
    $("reset").disabled=!repository||busy;
  }
  function syncRelease(){
    $("releaseForm").hidden=!(selected?.eligible&&writable());
    $("releaseButton").disabled=!(selected?.eligible&&writable()&&$("confirmation").value==="RELEASE "+selected.number);
  }
  function setBusy(v){busy=v;preview();syncRelease();$("refresh").disabled=v;$("reloadPulls").disabled=v;}
  async function refreshOverview(){
    overview=await api("overview");$("repo").href=overview.repository;
    text("githubStatus",overview.connected?"Connected by configuration":"Not configured");
    text("writeStatus",overview.writes?"Enabled":"Read-only");text("sessionStatus",overview.fresh?"Recent sign-in confirmed":"Reauthenticate for release actions");
    text("revision",overview.revision||"Not available");
    const audit=$("auditList");audit.replaceChildren();
    for(const r of overview.audit)audit.append(row(r.action,date(r.at)+(r.detail?" · "+r.detail:""),el("span",r.outcome,"state "+(r.outcome==="succeeded"?"pass":r.outcome==="failed"?"fail":""))));
    if(!overview.audit.length)empty(audit,"No developer operations recorded.");
    const cloud=$("cloudLinks");cloud.replaceChildren();
    for(const [key,title,detail] of [["build","Cloud Build history","Check build and deployment results"],["run","Cloud Run revisions","Review active revision and authorized rollback"],["logs","Cloud Logging","Investigate failures in the authorized Cloud console"]])if(overview.cloud[key])cloud.append(row(title,detail,link("Open",overview.cloud[key])));
    if(!cloud.children.length)empty(cloud,"Cloud project links are not configured in this environment.");
    $("console").hidden=false;$("refresh").hidden=false;
    message("status",!overview.connected?"Owner verified. GitHub is not configured; appearance preview and audit history are available.":!overview.writes?"Owner verified. Repository is configured in read-only mode.":!overview.fresh?"Owner verified. Sign out and sign in again before making release changes.":"Owner verified. Changes require a separate pull request and passing release checks.");
  }
  async function loadRepository(){
    const list=$("historyList");list.replaceChildren();repository=null;
    if(!overview.connected){applyAppearance(overview.appearance);empty(list,"Connect GitHub to review history.");return}
    try{repository=await api("history");applyAppearance(repository.current);message("formStatus","Repository main loaded. Running code may differ until deployed.");
      for(const r of repository.history)list.append(row(r.sha.slice(0,9),date(r.date),button("Preview revision",async()=>{
        if(busy)return;try{const v=await api("historical","?sha="+encodeURIComponent(r.sha));applyAppearance(v.appearance);message("formStatus","Historical appearance loaded into preview. Create a reviewed change to restore it.")}catch(e){message("formStatus",e.message,"error")}
      })));
      if(!repository.history.length)empty(list,"No appearance revisions found.");
    }catch(e){applyAppearance(overview.appearance);empty(list,"Repository history unavailable.");message("formStatus",e.message,"error")}
  }
  async function loadPulls(){
    const list=$("pullList");list.replaceChildren();$("pullDetail").hidden=true;selected=null;syncRelease();pullRequest++;
    if(!overview.connected){empty(list,"Connect GitHub to see pull requests.");return}
    empty(list,"Loading pull requests…");
    try {const r=await api("pulls");list.replaceChildren();
      for(const p of r.pulls)list.append(row("#"+p.number+" · "+p.title,p.branch+" · "+(p.draft?"Draft":"Open"),button("Review",()=>selectPull(p.number))));
      if(!r.pulls.length)empty(list,"No open pull requests targeting main.");
    }catch(e){empty(list,e.message)}
  }
  async function selectPull(number){
    const seq=++pullRequest;selected=null;$("pullDetail").hidden=false;text("detailTitle","PR #"+number);text("detailCommit","");$("detailUrl").removeAttribute("href");$("checks").replaceChildren();message("releaseReasons","Checking exact commit…");message("releaseStatus","");$("confirmation").value="";syncRelease();
    try{const p=await api("pull","?number="+number);if(seq!==pullRequest)return;selected=p;text("detailTitle","#"+p.number+" · "+p.title);text("detailCommit",p.head);$("detailUrl").href=p.url;
      const checks=$("checks");checks.replaceChildren();for(const c of p.checks)checks.append(row(c.name,c.status,el("span",c.conclusion||c.status,"state "+(c.conclusion==="success"?"pass":c.conclusion&&c.conclusion!=="success"?"fail":""))));
      for(const c of p.commitChecks)checks.append(row(c.name,"Commit check",el("span",c.conclusion||c.status,"state "+(c.conclusion==="success"?"pass":c.conclusion&&c.conclusion!=="success"?"fail":""))));
      if(!checks.children.length)empty(checks,"No checks reported.");
      message("releaseReasons",p.eligible?"Release checks passed for this commit. Review the diff on GitHub before confirming the merge.":p.reasons.join(" "),p.eligible?"good":"error");
      text("confirmationLabel",'Type RELEASE '+p.number+' to confirm.');syncRelease();
    }catch(e){if(seq===pullRequest)message("releaseReasons",e.message,"error")}
  }
  async function refresh(){
    if(busy)return;setBusy(true);
    try{await refreshOverview();await Promise.all([loadRepository(),loadPulls()]);}
    catch(e){overview=null;repository=null;selected=null;$("console").hidden=true;$("refresh").hidden=true;message("status",e.status===401?"Sign in through your EdgeClinical owner account.":e.message,"error")}
    finally{setBusy(false)}
  }
  $("appearanceForm").addEventListener("submit",async ev=>{
    ev.preventDefault();if(!repository||!writable()||$("propose").disabled)return;
    setBusy(true);message("formStatus","Creating a new branch and pull request…");
    try{const p=await post("propose",{requestId:crypto.randomUUID(),baseSha:repository.main,appearance:getAppearance()});message("formStatus","Created PR #"+p.number+". Review its diff and wait for checks.");await refreshOverview();await loadPulls();await selectPull(p.number)}
    catch(e){message("formStatus",e.message,"error")}
    finally{setBusy(false)}
  });
  $("releaseForm").addEventListener("submit",async ev=>{
    ev.preventDefault();if(!selected?.eligible||!writable()||$("confirmation").value!=="RELEASE "+selected.number)return;
    const p=selected;setBusy(true);message("releaseStatus","Rechecking commit and release eligibility…");
    try{const r=await post("release",{requestId:crypto.randomUUID(),number:p.number,head:p.head,confirmation:$("confirmation").value});await refreshOverview();await loadRepository();await loadPulls();message("status","PR #"+r.number+" merged. Deployment is NOT verified. Check Cloud Build and the active revision.","good")}
    catch(e){message("releaseStatus",e.message,"error")}
    finally{setBusy(false)}
  });
  for(const id of ["density","help","notice"])$(id).addEventListener("input",preview);
  $("reset").addEventListener("click",()=>{if(repository)applyAppearance(repository.current)});
  $("confirmation").addEventListener("input",syncRelease);
  $("refresh").addEventListener("click",refresh);$("reloadPulls").addEventListener("click",()=>{if(!busy)loadPulls()});
  $("signout").addEventListener("click",()=>{EdgeAuth.signOut();location.replace("/#admin-login")});
  if(!EdgeAuth.isSignedIn()){message("status","Sign in to the EdgeClinical owner account to access the Developer Console.","error");return}
  refresh();
  // Match workspace inactivity lock; private release data is removed on sign-out.
  let timestamp=Date.now();for(const name of ["pointerdown","keydown","wheel","touchstart"])document.addEventListener(name,()=>{timestamp=Date.now()},{passive:true});
  setInterval(()=>{if(Date.now()-timestamp>=15*60*1000){$("console").hidden=true;EdgeAuth.signOut();location.replace("/#admin-login")}},1000);
})();
