// Public product metadata only. Never include a patient, shipment or clinic identifier in FDA requests.
import {HttpError} from "./api.mjs";
const fail=(status,message)=>{throw new HttpError(status,message)};
const clean=(v,max=180)=>typeof v==="string"?v.trim().slice(0,max):"";
export function validPackageNdc(v){return typeof v==="string"&&/^(?:\d{4}-\d{4}-\d{2}|\d{5}-\d{3}-\d{2}|\d{5}-\d{4}-\d)$/.test(v)}
export async function shipmentNdc(ndc,fetchImpl=fetch){
  if(!validPackageNdc(ndc))fail(400,"Use the original hyphenated package NDC (including leading zeros), exactly as printed.");
  const u=new URL("https://api.fda.gov/drug/ndc.json");
  u.searchParams.set("search",'packaging.package_ndc:"'+ndc+'"');u.searchParams.set("limit","20");
  let r;try{r=await fetchImpl(u,{signal:AbortSignal.timeout(8000),headers:{Accept:"application/json"}})}catch{fail(503,"FDA lookup unavailable. Enter the label details manually.")}
  if(r.status===404)return {matches:[],message:"No exact package match. Verify label and enter manually."};
  if(!r.ok)fail(503,"FDA lookup unavailable. Enter the label details manually.");
  let j;try{j=await r.json()}catch{fail(503,"FDA response unavailable. Enter the label details manually.")}
  const matches=(Array.isArray(j.results)?j.results:[]).flatMap(x=>{
    const p=x.packaging?.find(p=>p.package_ndc===ndc);if(!p||/compounded/i.test([x.product_type,x.marketing_category].join(" ")))return [];
    return [{ndc,name:clean(x.generic_name||x.brand_name),brand:clean(x.brand_name),strength:clean((x.active_ingredients||[]).map(a=>[a.name,a.strength].filter(Boolean).join(" ")).join("; "),300),form:clean(x.dosage_form),labeler:clean(x.labeler_name),packaging:clean(p.description,300),schedule:["CI","CII","CIII","CIV","CV"].includes(x.dea_schedule)?x.dea_schedule:"Unverified",source:"FDA NDC Directory",updated:clean(j.meta?.last_updated,30)}];
  });
  return {matches,message:matches.length===1?"Verify all fields against the shipment label; NDC listing does not establish approval or legal schedule.":"No unique non-compounded package match. Verify label and enter manually."};
}
