// Background refreshes of the automation list must not flood the privacy log. Fictional data only.
import {test} from "node:test";
import assert from "node:assert/strict";
Object.assign(process.env,{EDGE_STORE:"memory",EDGE_AUTH:"mock",OWNER_EMAIL:"log-owner@example.invalid",PORT:"18983"});
const base="http://127.0.0.1:18983",{store}=await import("../lib/store.mjs"),{loadDb}=await import("../lib/api.mjs");
const c=(await loadDb({kind:"admin",role:"Administrator",uid:"o",email:"log-owner@example.invalid",clinic:"",recordId:""})).clinics[0].id;
await import("../server.mjs");for(let i=0;i<50;i++){try{if((await fetch(base+"/health")).ok)break}catch{}await new Promise(r=>setTimeout(r,100))}
const list=()=>fetch(base+"/api/clinic-automations/list?clinic="+c,{headers:{Authorization:"Bearer mock:log-owner@example.invalid"}}),logged=async()=>(await store.query("privacyAudit",[["clinic",c]])).filter(x=>/clinic-automation-list/.test(JSON.stringify(x))).length;
test("nothing is logged while there are no patient items, then once an hour",async()=>{
  for(let i=0;i<3;i++)assert.equal((await list()).status,200);assert.equal(await logged(),0);
  await store.commit([{coll:"clinicAutomationRuns",id:"r1",fields:{clinic:c,patient:"p1",data:JSON.stringify({id:"r1",clinic:c,kind:"brief",patient:"p1",status:"Completed",at:"2027-01-01T12:00:00Z"})}}]);
  for(let i=0;i<4;i++)assert.equal((await list()).status,200);assert.equal(await logged(),1);
});
test.after(()=>setTimeout(()=>process.exit(process.exitCode||0),50));
