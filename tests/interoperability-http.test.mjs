// Exercise the actual local HTTP route with mock identity and fictional data.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:net";

async function localServer(t, flag) {
  const listener = createServer();
  listener.listen(0, "127.0.0.1");
  await once(listener, "listening");
  const port = listener.address().port;
  await new Promise(resolve => listener.close(resolve));
  const child = spawn(process.execPath, ["server.mjs"], {
    env: { ...process.env, PORT: String(port), OWNER_EMAIL: "preview-owner@example.invalid", EDGE_STORE:"memory", EDGE_AUTH:"mock", EDGE_INTEROP_PREVIEW: flag },
    stdio: ["ignore", "pipe", "pipe"]
  });
  let logs="";
  child.stderr.on("data", d => { logs += d; });
  child.stdout.on("data", () => {});
  t.after(() => child.kill());
  const base = "http://127.0.0.1:" + port;
  for (let i = 0; i < 100; i++) {
    try { if ((await fetch(base + "/health")).ok) return base; } catch {}
    if (child.exitCode !== null) break;
    await new Promise(r => setTimeout(r, 40));
  }
  throw Error("Synthetic server did not start: " + logs);
}
const headers = email => ({ Authorization: "Bearer mock:" + email, "Content-Type":"application/json" });
const owner = headers("preview-owner@example.invalid");
const staff = headers("preview-clinician@example.invalid");
const other = headers("preview-billing@example.invalid");
const post = (base,path,h,body) => fetch(base+path,{method:"POST",headers:h,body:JSON.stringify(body)});

test("disabled HTTP route is absent before authentication", async t => {
  const base=await localServer(t,"false");
  const r=await post(base,"/api/interoperability/preview",{}, {patientId:"fictional"});
  assert.equal(r.status,404);
});

test("actual preview HTTP route uses signed-in clinic context and no-store responses", async t => {
  const base=await localServer(t,"true");
  const route="/api/interoperability/preview";
  assert.equal((await post(base,route,{}, {patientId:"fictional"})).status,401);
  const session=await fetch(base+"/api/session",{headers:owner});
  assert.equal(session.status,200);
  const { db }=await session.json();
  const clinic=db.clinics[0].id;
  const foreign="fictional-other-clinic";
  const records=[
    {coll:"clinics",item:{id:foreign,name:"Other Fictional Clinic"}},
    {coll:"patients",item:{id:"preview-patient",clinic,name:"Fictional Preview",dob:"1980-01-01"}},
    {coll:"patients",item:{id:"foreign-patient",clinic:foreign,name:"NOT_THIS_PATIENT"}},
    {coll:"staff",item:{id:"preview-staff",clinic,name:"Fictional Clinician",role:"Clinician",access:{status:"Active",grants:[]}}},
    {coll:"staff",item:{id:"preview-billing",clinic,name:"Fictional Billing",role:"Billing",access:{status:"Active",grants:[]}}}
  ];
  const saved=await post(base,"/api/records",owner,{upserts:records});
  assert.equal(saved.status,200,await saved.text());
  for (const [id,email] of [["preview-staff","preview-clinician@example.invalid"],["preview-billing","preview-billing@example.invalid"]]) {
    const i=await post(base,"/api/invite",owner,{kind:"staff",email,recordId:id});
    assert.equal(i.status,200,await i.text());
  }
  assert.equal((await post(base,route,owner, {patientId:"preview-patient"})).status,403);
  assert.equal((await post(base,route,other, {patientId:"preview-patient"})).status,403);
  assert.equal((await post(base,route,staff, {patientId:"foreign-patient"})).status,404);
  assert.equal((await post(base,route,{...staff,"x-edge-clinic":foreign},{patientId:"foreign-patient"})).status,403);
  const result=await post(base,route,staff,{patientId:"preview-patient"});
  assert.equal(result.status,200);
  assert.equal(result.headers.get("cache-control"),"no-store");
  const json=await result.json();
  assert.equal(json.preview,true);
  assert.equal(json.complete,false);
  assert.equal(json.bundle.entry[0].resource.name[0].text,"Fictional Preview");
  assert.doesNotMatch(JSON.stringify(json),/NOT_THIS_PATIENT/);
  const disabledMember=await post(base,"/api/records",owner,{upserts:[{coll:"staff",item:{...records[3].item,access:{status:"Suspended",grants:[]}}}]});
  assert.equal(disabledMember.status,200,await disabledMember.text());
  assert.equal((await post(base,route,staff,{patientId:"preview-patient"})).status,403);
});
