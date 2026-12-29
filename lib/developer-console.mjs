// Owner-only release control plane. Never reads clinical records or proxies arbitrary URLs,
// source files, logs, shell commands, secrets, or GitHub operations supplied by the browser.
import crypto from "node:crypto";
import { store } from "./store.mjs";

const REPO = "kjenk78/edgeclinicalehr", BASE = "main", CONFIG_PATH = "dist/workspace-appearance.json";
const ROOT = "https://api.github.com/repos/" + REPO, WEB = "https://github.com/" + REPO;
const AUDIT = "developerConsoleAudit";
const MAX_AGE = 15 * 60, REQUIRED_WORKFLOW = "Developer console release checks";
export const defaultAppearance = Object.freeze({ navigationDensity:"comfortable", showHelpShortcut:false, maintenanceNotice:"" });
export class DeveloperError extends Error { constructor(status,message){super(message);this.status=status;} }
const fail=(s,m)=>{throw new DeveloperError(s,m)};
const sha=v=>typeof v==="string"&&/^[0-9a-f]{40}$/.test(v);
const prnum=v=>Number.isSafeInteger(v)&&v>0&&v<1e9;
const uuid=v=>typeof v==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(v);
const str=(v,n=160)=>typeof v==="string"?v.slice(0,n):"";
const exact=(obj,keys)=>obj&&typeof obj==="object"&&!Array.isArray(obj)&&Object.keys(obj).length===keys.length&&keys.every(k=>Object.hasOwn(obj,k));
export function validateAppearance(v){
  if(!exact(v,Object.keys(defaultAppearance))||!["comfortable","compact"].includes(v.navigationDensity)||typeof v.showHelpShortcut!=="boolean"||typeof v.maintenanceNotice!=="string"||v.maintenanceNotice.length>160||/[\x00-\x1f\x7f<>]/.test(v.maintenanceNotice))fail(400,"Choose valid appearance settings. Notices must be plain text, at most 160 characters.");
  return { navigationDensity:v.navigationDensity, showHelpShortcut:v.showHelpShortcut, maintenanceNotice:v.maintenanceNotice.trim() };
}
export function configuredAppearance(raw){try{return validateAppearance(JSON.parse(raw))}catch{return {...defaultAppearance}}}
export function developerOwner(me,env=process.env){
  return !!env.EDGE_DEVELOPER_OWNER_UID&&me?.kind==="admin"&&me.role==="Administrator"&&me.uid===env.EDGE_DEVELOPER_OWNER_UID;
}
const writeAllowed=env=>env.EDGE_DEVELOPER_RELEASE_WRITES==="true"&&!!env.EDGE_DEVELOPER_GITHUB_TOKEN;
function fresh(me,now){const age=now()/1000-Number(me.authTime||0);return Number.isFinite(age)&&age>=-60&&age<=MAX_AGE}
const summary=p=>({number:p.number,title:str(p.title,240),head:str(p.head?.sha,40),branch:str(p.head?.ref,150),base:str(p.base?.ref,120),draft:p.draft===true,updatedAt:str(p.updated_at,40),url:WEB+"/pull/"+p.number});
const publicRun=r=>({name:str(r.name,160),status:str(r.status,40),conclusion:str(r.conclusion,40),id:r.id});
function cloudLinks(env){
  const project=env.GOOGLE_CLOUD_PROJECT||env.PROJECT_ID||"";
  if(!/^[a-z][a-z0-9-]{4,62}$/.test(project))return {};
  const suffix="?project="+encodeURIComponent(project);
  const region=env.EDGE_DEVELOPER_RUN_REGION||"",service=env.K_SERVICE||"";
  const logs="https://console.cloud.google.com/logs/query"+suffix;
  const build="https://console.cloud.google.com/cloud-build/builds"+suffix;
  const run=/^[a-z]+-[a-z0-9]+\d$/.test(region)&&/^[a-z][a-z0-9-]{0,62}$/.test(service)?"https://console.cloud.google.com/run/detail/"+region+"/"+service+"/revisions"+suffix:"https://console.cloud.google.com/run"+suffix;
  return {logs,build,run};
}
function github(env,fetchImpl){
  return async (path,method="GET",body)=>{
    if(!env.EDGE_DEVELOPER_GITHUB_TOKEN)fail(503,"GitHub is not connected. Configure the owner-only repository credential in Secret Manager.");
    let res;
    try{res=await fetchImpl(ROOT+path,{method,redirect:"error",signal:AbortSignal.timeout(15000),headers:{Accept:"application/vnd.github+json",Authorization:"Bearer "+env.EDGE_DEVELOPER_GITHUB_TOKEN,"X-GitHub-Api-Version":"2022-11-28","Content-Type":"application/json"},...(body?{body:JSON.stringify(body)}:{})})}
    catch{fail(502,"GitHub is unavailable. Check the repository before retrying a write.")}
    if(!res.ok)fail(res.status===409||res.status===422?409:502,"GitHub rejected the operation. Check repository permissions, required reviews, and the current branch state.");
    try{return await res.json()}catch{fail(502,"GitHub returned an unexpected response.")}
  };
}
const decodeConfig=f=>{
  if(f?.type!=="file"||f.encoding!=="base64"||!sha(f.sha)||typeof f.content!=="string"||f.content.length>4096)fail(502,"The repository appearance file has an unexpected format.");
  try{return {value:validateAppearance(JSON.parse(Buffer.from(f.content,"base64").toString("utf8"))),blob:f.sha}}catch{fail(409,"The repository appearance file is invalid. Review it on GitHub.")}
};
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
async function configAt(gh,ref){return decodeConfig(await gh("/contents/"+CONFIG_PATH+"?ref="+encodeURIComponent(ref)))}
async function mainHead(gh){const r=await gh("/git/ref/heads/"+BASE);if(!sha(r.object?.sha))fail(502,"Unable to verify the main branch.");return r.object.sha}
async function recentConfig(gh){const rows=await gh("/commits?sha=main&path="+encodeURIComponent(CONFIG_PATH)+"&per_page=15");if(!Array.isArray(rows))fail(502,"Unable to read configuration history.");return rows.filter(r=>sha(r.sha)).map(r=>({sha:r.sha,date:str(r.commit?.committer?.date,40),url:WEB+"/commit/"+r.sha}))}
async function inspect(gh,number){
  const p=await gh("/pulls/"+number);
  if(p.number!==number||!sha(p.head?.sha)||p.base?.repo?.full_name!==REPO)fail(409,"Unable to verify the pull request.");
  const head=p.head.sha;
  const [runs,checks,status,files,main]=await Promise.all([gh("/actions/runs?event=pull_request&head_sha="+head+"&per_page=100"),gh("/commits/"+head+"/check-runs?per_page=100&filter=latest"),gh("/commits/"+head+"/status?per_page=100"),gh("/pulls/"+number+"/files?per_page=100"),mainHead(gh)]);
  if(!Array.isArray(runs.workflow_runs)||!Array.isArray(checks.check_runs)||!Array.isArray(files)||!Array.isArray(status.statuses))fail(502,"Unable to verify release checks.");
  // Check the latest run per workflow for this PR. Never consider empty, incomplete,
  // failed, truncated, skipped, or unrelated checks sufficient for release.
  const latest=new Map();
  for(const r of runs.workflow_runs.filter(r=>r.head_sha===head&&r.head_branch===p.head.ref&&r.head_repository?.full_name===REPO&&r.event==="pull_request"&&(!r.pull_requests?.length||r.pull_requests.some(q=>q.number===number))).sort((a,b)=>Number(b.id)-Number(a.id)))if(!latest.has(r.workflow_id))latest.set(r.workflow_id,r);
  const all=[...latest.values()], reasons=[];
  const scoped=p.state==="open"&&!p.draft&&p.base?.ref===BASE&&p.head?.repo?.full_name===REPO&&/^developer-console\/appearance-[0-9a-f-]{36}$/.test(p.head.ref)&&p.changed_files===1&&files.length===1&&files[0].filename===CONFIG_PATH&&files[0].status==="modified";
  if(!scoped)reasons.push("Only appearance-only pull requests prepared by this console can be released here. Review other source changes on GitHub.");
  if(p.mergeable!==true||p.mergeable_state!=="clean")reasons.push("GitHub has not confirmed this change is mergeable with required checks and reviews.");
  if(runs.total_count>100||checks.total_count>100||status.total_count>100)reasons.push("Too many checks to verify safely in this console.");
  if(!all.some(r=>r.name===REQUIRED_WORKFLOW&&r.status==="completed"&&r.conclusion==="success"))reasons.push("The required developer-console workflow has not passed for this exact commit.");
  if(all.some(r=>r.status!=="completed"||r.conclusion!=="success"))reasons.push("One or more workflow runs are pending or did not pass.");
  if(!checks.check_runs.length||checks.check_runs.some(r=>r.status!=="completed"||r.conclusion!=="success"))reasons.push("One or more commit checks are missing, pending, or did not pass.");
  if(status.total_count&&status.state!=="success")reasons.push("Commit status checks have not all passed.");
  let appearance=null;
  if(scoped){const comparison=await gh("/compare/"+main+"..."+head);if(comparison.behind_by!==0||comparison.merge_base_commit?.sha!==main)reasons.push("The branch is behind main. Update and rerun tests on GitHub.");
    appearance=(await configAt(gh,head)).value;
  }
  return {...summary(p),main,appearance,checks:all.map(publicRun),commitChecks:checks.check_runs.map(r=>({name:str(r.name),status:str(r.status,40),conclusion:str(r.conclusion,40)})),eligible:reasons.length===0,reasons};
}
function eventFields(me,action,outcome,detail,now){return {uid:me.uid,action,outcome,detail,at:new Date(now()).toISOString()}}
export function createDeveloperConsole({env=process.env,db=store,fetchImpl=fetch,verifyMfa=async()=>false,now=Date.now,appearance=defaultAppearance}={}){
  const gh=github(env,fetchImpl);
  async function mutation(me,body,action,fn){
    if(!writeAllowed(env))fail(403,"Repository writes are disabled. Configure explicit release-write approval on the server.");
    if(!fresh(me,now))fail(403,"For release changes, sign out and sign in again with two-step verification within 15 minutes.");
    if(!uuid(body?.requestId))fail(400,"Invalid operation identifier.");
    // A durable create-only claim prevents duplicate clicks or retries across Cloud Run instances.
    const id=body.requestId;
    try{await db.commit([{coll:AUDIT,id:id+"-start",createOnly:true,fields:eventFields(me,action,"started","",now)}])}catch{fail(409,"This operation was already claimed or could not be audited. Refresh and inspect GitHub before retrying.")}
    let result;
    try{result=await fn()}
    catch(e){await db.commit([{coll:AUDIT,id:id+"-end",createOnly:true,fields:eventFields(me,action,"failed","Inspect GitHub before retrying.",now)}]);throw e}
    await db.commit([{coll:AUDIT,id:id+"-end",createOnly:true,fields:eventFields(me,action,"succeeded",result.number?"PR #"+result.number:"",now)}]);
    return result;
  }
  return async function developerApi(req,me,method,action,query,body){
    if(!developerOwner(me,env))fail(403,"This console is restricted to the configured system owner.");
    if(!await verifyMfa(req,me))fail(403,"The Developer Console requires an enrolled, verified two-step sign-in for the owner. Enable required organization MFA, then sign out and sign in again.");
    if(method==="GET"&&action==="overview"){
      const records=await db.query(AUDIT,[["uid",me.uid]]);
      return {appearance,connected:!!env.EDGE_DEVELOPER_GITHUB_TOKEN,writes:writeAllowed(env),fresh:fresh(me,now),repository:WEB,cloud:cloudLinks(env),revision:str(env.K_REVISION,100),audit:records.sort((a,b)=>b.at.localeCompare(a.at)).slice(0,30).map(({action,outcome,detail,at})=>({action,outcome,detail,at}))};
    }
    if(method==="GET"&&action==="pulls"){
      const r=await gh("/pulls?state=open&base=main&sort=updated&direction=desc&per_page=30");
      if(!Array.isArray(r))fail(502,"Unable to read pull requests.");return {pulls:r.filter(p=>prnum(p.number)).map(summary)};
    }
    if(method==="GET"&&action==="pull"){const n=Number(query.get("number"));if(!prnum(n))fail(400,"Invalid pull request.");return inspect(gh,n)}
    if(method==="GET"&&action==="history"){
      const main=await mainHead(gh);return {main,current:(await configAt(gh,main)).value,history:await recentConfig(gh)};
    }
    if(method==="GET"&&action==="historical"){
      const ref=query.get("sha");if(!sha(ref)||!(await recentConfig(gh)).some(r=>r.sha===ref))fail(400,"Choose a listed appearance revision.");
      return {appearance:(await configAt(gh,ref)).value};
    }
    if(method==="POST"&&action==="propose"){
      if(!exact(body,["requestId","baseSha","appearance"])||!sha(body.baseSha))fail(400,"Refresh the repository and choose valid appearance settings.");
      const next=validateAppearance(body.appearance);
      return mutation(me,body,"Create appearance PR",async()=>{
        const main=await mainHead(gh);if(main!==body.baseSha)fail(409,"Main changed. Refresh and preview your changes again.");
        const current=await configAt(gh,main);if(same(next,current.value))fail(409,"There are no appearance changes to propose.");
        const branch="developer-console/appearance-"+body.requestId;
        await gh("/git/refs","POST",{ref:"refs/heads/"+branch,sha:main});
        const content=Buffer.from(JSON.stringify(next,null,2)+"\n").toString("base64");
        await gh("/contents/"+CONFIG_PATH,"PUT",{message:"Update workspace appearance",content,sha:current.blob,branch});
        const p=await gh("/pulls","POST",{title:"Workspace appearance update",head:branch,base:BASE,body:"Owner-proposed, schema-validated appearance change. Review the diff and required tests before release."});
        if(!prnum(p.number))fail(502,"GitHub may have created the pull request. Inspect the repository before retrying.");
        return {number:p.number,url:WEB+"/pull/"+p.number};
      });
    }
    if(method==="POST"&&action==="release"){
      if(!exact(body,["requestId","number","head","confirmation"])||!prnum(body.number)||!sha(body.head)||body.confirmation!=="RELEASE "+body.number)fail(400,"Confirm the exact pull request before requesting release.");
      return mutation(me,body,"Release appearance PR",async()=>{
        const p=await inspect(gh,body.number);
        if(!p.eligible||p.head!==body.head)fail(409,"Release checks or the reviewed commit changed. Refresh and review the pull request.");
        // No direct deployment permissions. GitHub enforces branch protection/review;
        // the configured main-branch Cloud Build trigger, if enabled, handles deployment.
        const m=await gh("/pulls/"+body.number+"/merge","PUT",{sha:body.head,merge_method:"squash"});
        if(m.merged!==true||!sha(m.sha))fail(409,"GitHub did not confirm the merge. Review the pull request.");
        return {number:body.number,commit:m.sha,url:WEB+"/pull/"+body.number};
      });
    }
    fail(404,"Developer action not found.");
  }
}
