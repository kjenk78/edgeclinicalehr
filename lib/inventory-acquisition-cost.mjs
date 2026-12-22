// Financial records must be stored separately from ordinary stock records.
export function inventoryFinancialAccess(me,staff,clinic){
 const admin=me?.kind==="admin";
 const scoped=me?.kind==="staff"&&me.clinic===clinic&&!!staff&&staff.clinic===clinic&&staff.access?.status!=="Suspended";
 const sub=scoped&&me.role==="Subadministrator";
 const grants=scoped&&Array.isArray(staff?.access?.grants)?staff.access.grants:[];
 const manage=admin||sub||grants.includes("inventoryCostManage");
 return {manage,view:manage||grants.includes("inventoryCostView"),reports:admin||sub||grants.includes("inventoryFinancialReports")};
}
export function acquisitionCost(input,quantity){
 if(input==null||input.purchaseCents==null||input.purchaseCents==="")return null;
 if(!Number.isSafeInteger(quantity)||quantity<=0)throw new Error("Invalid received quantity");
 const parts=[input.purchaseCents,input.shippingCents??0,input.otherCents??0];
 if(parts.some(n=>!Number.isSafeInteger(n)||n<0)||!Number.isSafeInteger(parts.reduce((a,b)=>a+b,0)))throw new Error("Invalid acquisition cost");
 return {purchaseCents:parts[0],shippingCents:parts[1],otherCents:parts[2],totalCents:parts.reduce((a,b)=>a+b,0),quantity};
}

import {store} from "./store.mjs";
import {HttpError} from "./api.mjs";
import {randomUUID} from "node:crypto";
export async function inventoryCostApi(me,method,params,body){
 const clinic=String(method==="POST"?body?.clinic||"":params.get("clinic")||"");
 const staff=me.kind==="staff"?await store.get("records","staff__"+me.recordId):null;
 const access=inventoryFinancialAccess(me,staff?JSON.parse(staff.data):null,clinic);
 if(!clinic||!Object.values(access).some(Boolean))throw new HttpError(403,"Inventory financial permission required.");
 const site=await store.get("records","clinics__"+clinic);
 if(!site||JSON.parse(site.data).access?.status==="Suspended")throw new HttpError(404,"Clinic unavailable.");
 if(method==="GET"){
  const report=params.get("report")==="1";
  if(report?!access.reports:!access.view)throw new HttpError(403,"Inventory financial permission required.");
  const moves=(await store.query("records",[["clinic",clinic],["coll","stockMoves"]])).map(r=>JSON.parse(r.data)).filter(m=>m.kind==="Received"&&m.delta>0);
  const lots=new Map((await store.query("records",[["clinic",clinic],["coll","stockLots"]])).map(r=>{const x=JSON.parse(r.data);return [x.id,x]}));
  const items=new Map((await store.query("records",[["clinic",clinic],["coll","stockItems"]])).map(r=>{const x=JSON.parse(r.data);return [x.id,x]}));
  const events=(await store.query("inventoryCostEvents",[["clinic",clinic]])).map(r=>JSON.parse(r.data)).sort((a,b)=>(a.revision||0)-(b.revision||0)||a.at.localeCompare(b.at)||a.id.localeCompare(b.id));
  const latest=new Map(events.map(e=>[e.receipt,e]));
  const from=params.get("from")||"",to=params.get("to")||"9999";
  const rows=moves.filter(m=>String(m.at).slice(0,10)>=from&&String(m.at).slice(0,10)<=to).map(m=>{const l=lots.get(m.lot),i=items.get(l?.item),e=latest.get(m.id);return {receipt:m.id,date:m.at,medication:i?.name||"",lot:l?.number||"",quantity:m.delta,reference:m.reason,cost:e?.cost??null,invoice:e?.invoice||"",revision:e?.id||""}});
  return {access,rows,totalCents:rows.reduce((n,r)=>n+(r.cost?.totalCents||0),0),missing:rows.filter(r=>!r.cost).length};
 }
 if(method!=="POST"||!access.manage)throw new HttpError(403,"Inventory cost management permission required.");
 const receipt=String(body.receipt||"");const row=await store.get("records","stockMoves__"+receipt);
 if(!row||row.clinic!==clinic)throw new HttpError(404,"Receipt not found.");
 const m=JSON.parse(row.data);if(m.kind!=="Received"||m.delta<=0)throw new HttpError(400,"Only received stock may be costed.");
 let cost;try{cost=acquisitionCost(body.cost,m.delta)}catch(e){throw new HttpError(400,e.message)}
 if(!cost)throw new HttpError(400,"Enter a purchase cost or leave the receipt uncosted.");
 const reason=String(body.reason||"").trim(),invoice=String(body.invoice||"").trim();
 if(!reason||reason.length>500||invoice.length>200)throw new HttpError(400,"Document the reason for this entry or correction.");
 const prior=(await store.query("inventoryCostEvents",[["clinic",clinic]])).map(r=>JSON.parse(r.data)).filter(e=>e.receipt===receipt); const revision=1+Math.max(0,...prior.map(e=>e.revision||0)); const id=clinic+"-"+receipt+"-"+revision,event={id,receipt,cost,invoice,reason,revision,at:new Date().toISOString(),actor:me.uid};
 try{await store.commit([{coll:"inventoryCostEvents",id,createOnly:true,fields:{clinic,data:JSON.stringify(event)}}])}catch(e){if(await store.get("inventoryCostEvents",id))throw new HttpError(409,"Cost changed concurrently. Reload and retry.");throw e;}
 return {saved:true};
}
