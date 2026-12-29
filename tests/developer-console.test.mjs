import test from "node:test";
import assert from "node:assert/strict";
import {createDeveloperConsole,developerOwner,validateAppearance,configuredAppearance,defaultAppearance} from "../lib/developer-console.mjs";
const repo="kjenk78/edgeclinicalehr",base="a".repeat(40),head="b".repeat(40),blob="c".repeat(40),merged="d".repeat(40),id="e1234567-1234-4123-8123-123456789abc",now=()=>1700000000000;
const me={uid:"owner-uid",kind:"admin",role:"Administrator",authTime:now()/1000};
const env={EDGE_DEVELOPER_OWNER_UID:me.uid,EDGE_DEVELOPER_GITHUB_TOKEN:"fictional-secret",EDGE_DEVELOPER_RELEASE_WRITES:"true",GOOGLE_CLOUD_PROJECT:"fictional-project",K_SERVICE:"edge",K_REVISION:"edge-000001",EDGE_DEVELOPER_RUN_REGION:"us-central1"};
const appearance={navigationDensity:"compact",showHelpShortcut:true,maintenanceNotice:"Planned maintenance Sunday"};
function fixture(overrides={}){
  const rows=new Map(),calls=[];
  const db={async query(c,f){return [...rows.values()].filter(x=>x.uid===f[0][1])},async commit(w){for(const x of w){if(x.createOnly&&rows.has(x.id))throw Error("duplicate");rows.set(x.id,x.fields)}}};
  const settings={state:"open",draft:false,number:14,title:"Appearance",updated_at:"2026-01-01",changed_files:1,mergeable:true,mergeable_state:"clean",base:{repo:{full_name:repo},ref:"main"},head:{repo:{full_name:repo},sha:head,ref:"developer-console/appearance-"+id},...overrides.pr};
  const run={id:12,workflow_id:13,name:"Developer console release checks",status:"completed",conclusion:"success",head_sha:head,head_branch:settings.head.ref,head_repository:{full_name:repo},event:"pull_request",pull_requests:[],...overrides.run};
  const fetchImpl=async(url,opts)=>{
    const u=new URL(url);assert.equal(u.origin,"https://api.github.com");assert.ok(u.pathname.startsWith("/repos/"+repo+"/"));assert.equal(opts.headers.Authorization,"Bearer fictional-secret");assert.equal(opts.redirect,"error");
    const path=u.pathname.slice(("/repos/"+repo).length),body=opts.body?JSON.parse(opts.body):null;calls.push({path,method:opts.method,body});
    let result;
    if(path==="/git/ref/heads/main")result={object:{sha:overrides.main||base}};
    else if(path==="/contents/dist/workspace-appearance.json"&&opts.method==="GET")result={type:"file",encoding:"base64",sha:blob,content:Buffer.from(JSON.stringify(u.searchParams.get("ref")===head?appearance:defaultAppearance)).toString("base64")};
    else if(path==="/contents/dist/workspace-appearance.json"&&opts.method==="PUT")result={commit:{sha:head}};
    else if(path==="/git/refs")result={ref:body.ref};
    else if(path==="/pulls"&&opts.method==="POST")result=settings;
    else if(path==="/pulls")result=[settings];
    else if(path==="/pulls/14")result=settings;
    else if(path==="/pulls/14/files")result=overrides.files||[{filename:"dist/workspace-appearance.json",status:"modified"}];
    else if(path==="/actions/runs")result={workflow_runs:overrides.runs||[run],total_count:1};
    else if(path==="/commits/"+head+"/check-runs")result={total_count:1,check_runs:[{name:"unit",status:"completed",conclusion:overrides.check||"success"}]};
    else if(path==="/commits/"+head+"/status")result={total_count:0,state:"pending",statuses:[]};
    else if(path==="/compare/"+base+"..."+head)result={behind_by:overrides.behind||0,merge_base_commit:{sha:base}};
    else if(path==="/pulls/14/merge")result={merged:true,sha:merged};
    else if(path==="/commits")result=[{sha:base,commit:{committer:{date:"2026-01-01"}}}];
    else throw Error("Unexpected provider route "+path);
    return {ok:true,json:async()=>result};
  };
  const handler=createDeveloperConsole({env:{...env,...overrides.env},db,fetchImpl,verifyMfa:async()=>overrides.mfa!==false,now,appearance:defaultAppearance});
  const invoke=(method,action,body=null,query="",actor=me)=>handler({},actor,method,action,new URLSearchParams(query),body);
  return {invoke,calls,rows};
}
test("owner UID is immutable server configuration, never a clinic or organization role alone",async()=>{
  assert.equal(developerOwner(me,{}),false);
  assert.equal(developerOwner(me,env),true);
  for(const actor of [{...me,uid:"another-admin"},{...me,kind:"staff"},{...me,role:"Subadministrator"},{...me,kind:"patient"}]){
    const f=fixture();await assert.rejects(f.invoke("GET","overview",null,"",actor),{status:403});assert.deepEqual(f.calls,[]);
  }
  const f=fixture({mfa:false});await assert.rejects(f.invoke("GET","pulls"),{status:403});assert.deepEqual(f.calls,[]);
});
test("schema forbids active code, extra flags, arbitrary fields and oversized values",()=>{
  assert.deepEqual(validateAppearance(appearance),appearance);
  for(const v of [{...appearance,maintenanceNotice:"<script>bad</script>"},{...appearance,showHelpShortcut:"true"},{...appearance,clinicalFlag:false},{...appearance,maintenanceNotice:"a".repeat(161)}])assert.throws(()=>validateAppearance(v),{status:400});
  assert.deepEqual(configuredAppearance("invalid"),defaultAppearance);
});
test("read-only overview returns no credential or patient records; logs stay in Cloud console",async()=>{
  const f=fixture({env:{EDGE_DEVELOPER_RELEASE_WRITES:"false"}});const r=await f.invoke("GET","overview");
  assert.equal(r.writes,false);assert.equal(r.connected,true);assert.ok(r.cloud.logs.startsWith("https://console.cloud.google.com/logs/query"));
  assert.ok(!JSON.stringify(r).includes("fictional-secret"));assert.deepEqual(f.calls,[]);
  await assert.rejects(f.invoke("POST","propose",{requestId:id,baseSha:base,appearance}),{status:403});assert.deepEqual(f.calls,[]);
});
test("proposal creates only the fixed appearance file on a new branch and records audit",async()=>{
  const f=fixture();const p=await f.invoke("POST","propose",{requestId:id,baseSha:base,appearance});assert.equal(p.number,14);
  const writes=f.calls.filter(c=>c.method!=="GET");assert.deepEqual(writes.map(c=>[c.method,c.path]),[["POST","/git/refs"],["PUT","/contents/dist/workspace-appearance.json"],["POST","/pulls"]]);
  assert.equal(writes[0].body.ref,"refs/heads/developer-console/appearance-"+id);
  assert.deepEqual(JSON.parse(Buffer.from(writes[1].body.content,"base64")),appearance);
  assert.equal(writes[2].body.base,"main");assert.equal(f.rows.size,2);
  await assert.rejects(f.invoke("POST","propose",{requestId:id,baseSha:base,appearance}),{status:409});assert.equal(f.calls.filter(c=>c.method==="PUT").length,1);
});
test("stale main, stale sign-in, changed configuration fields and invalid historical refs cannot write",async()=>{
  const f=fixture();await assert.rejects(f.invoke("POST","propose",{requestId:id,baseSha:head,appearance}),{status:409});assert.ok(f.calls.every(c=>c.method==="GET"));
  const g=fixture();await assert.rejects(g.invoke("POST","propose",{requestId:id,baseSha:base,appearance}, "", {...me,authTime:me.authTime-901}),{status:403});assert.deepEqual(g.calls,[]);
  await assert.rejects(g.invoke("POST","propose",{requestId:id,baseSha:base,appearance,path:"server.mjs"}),{status:400});
  await assert.rejects(g.invoke("GET","historical",null,"sha="+head),{status:400});
});
test("verified exact appearance PR can merge by expected SHA; merged status is not deployment",async()=>{
  const f=fixture();let p=await f.invoke("GET","pull",null,"number=14");assert.equal(p.eligible,true);assert.equal(p.head,head);assert.deepEqual(p.appearance,appearance);
  let r=await f.invoke("POST","release",{requestId:id,number:14,head,confirmation:"RELEASE 14"});assert.equal(r.commit,merged);
  assert.deepEqual(f.calls.at(-1).body,{sha:head,merge_method:"squash"});assert.equal(r.deployed,undefined);
});
test("release refuses missing/failing checks, other code PRs, older branches, stale head, forks and invalid confirmation",async()=>{
  for(const overrides of [{runs:[]},{run:{conclusion:"failure"}},{check:"failure"},{files:[{filename:"server.mjs",status:"modified"}]},{behind:1},{pr:{mergeable_state:"blocked"}},{pr:{head:{repo:{full_name:"other/edgeclinicalehr"},sha:head,ref:"developer-console/appearance-"+id}}}]){
    const f=fixture(overrides);await assert.rejects(f.invoke("POST","release",{requestId:id,number:14,head,confirmation:"RELEASE 14"}),{status:409});assert.ok(!f.calls.some(c=>c.path.endsWith("/merge")));
  }
  const f=fixture();await assert.rejects(f.invoke("POST","release",{requestId:id,number:14,head:base,confirmation:"RELEASE 14"}),{status:409});
  const g=fixture();await assert.rejects(g.invoke("POST","release",{requestId:id,number:14,head,confirmation:"yes"}),{status:400});assert.deepEqual(g.calls,[]);
});
