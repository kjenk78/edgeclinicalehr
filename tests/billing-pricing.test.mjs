import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
process.env.EDGE_STORE="memory";process.env.EDGE_AUTH="mock";
const {store}=await import("../lib/store.mjs"),{licenseOf,licenseChanges,billingSettings,saveBillingSettings,usageReport}=await import("../lib/billing.mjs");
const s=(id,role,x={})=>({id,clinic:"c1",name:id,role,access:{status:"Active"},...x}),rec=i=>({coll:"records",id:"staff__"+i.id,fields:{coll:"staff",rid:i.id,clinic:"c1",data:JSON.stringify(i)}});
// The site advertises $39 from this release. The amount clinics are billed is the owner's setting (Usage & billing); its starting value is left at $49 until he changes it.
test("advertised prices are on the pricing page, and the billing default is unchanged until the owner sets it",async()=>{
 const page=readFileSync(new URL("../dist/pricing.html",import.meta.url),"utf8"),shown=[/<h1[^>]*>\$(\d+) per provider, per month/,/EPCS, \$(\d+) per prescriber, per month/].map(r=>Number(page.match(r)[1]));
 const b=await billingSettings();assert.deepEqual(shown,[39,31]);assert.equal(b.erxRate,shown[1]);assert.equal(b.rate,49);
});
test("only clinicians are billed; support, clerical and non-provider subadministrators are free",()=>{
 for(const r of ["Nurse","Front desk","Billing","General supervisor","Subadministrator"])assert.equal(licenseOf(s("x",r)),null,r);
 for(const [r,x] of [["Clinician"],["Supervisor"],["Subadministrator",{isProvider:true}]])assert.ok(licenseOf(s("x",r,x)),r);
 const on=licenseChanges(s("x","Subadministrator"),s("x","Subadministrator",{isProvider:true}),"x","t");assert.equal(on[0].type+"|"+on[0].reason,"added|Became a provider");
 const off=licenseChanges(s("x","Subadministrator",{isProvider:true}),s("x","Subadministrator"),"x","t");assert.equal(off[0].type+"|"+off[0].reason,"removed|No longer a provider");
});
test("monthly usage totals use the advertised prices and stop counting someone who is now free",async()=>{
 await store.commit([{coll:"records",id:"clinics__c1",fields:{coll:"clinics",rid:"c1",clinic:"c1",data:JSON.stringify({id:"c1",name:"One"})}},...[s("ann","Clinician",{erx:true}),s("sup","Supervisor"),s("mgr","Subadministrator"),s("desk","Front desk")].map(rec),
  {coll:"billingEvents",id:"old",fields:{type:"added",clinic:"c1",staffId:"mgr",name:"mgr",role:"Subadministrator",erx:"false",reason:"New account",by:"t",at:"2020-01-02T00:00:00.000Z"}}]);
 await usageReport();const again=await usageReport(),c=again.clinics.find(x=>x.id==="c1");assert.deepEqual(c.licenses.map(x=>x.name),["ann","sup"]);assert.equal(c.endCount,2);
 assert.equal(c.events.filter(e=>e.type==="removed").length,1,"recorded once");assert.equal(c.erxAmount,31);assert.equal(c.licenseAmount,c.peak*49);
 await saveBillingSettings({rate:10,erxRate:5});assert.equal((await billingSettings()).rate,10,"a saved price still wins");
});

test("staff screens quote the same e-prescribing price as the bill",()=>{
 const w=readFileSync(new URL("../dist/workspace.html",import.meta.url),"utf8"),q=[...w.matchAll(/(?:E-prescribing add-on \((?:providers, )?|Billed )\$(\d+)\/month/g)].map(m=>m[1]);assert.deepEqual(q,["31","31","31","31"]);
});
