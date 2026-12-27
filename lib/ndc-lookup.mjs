// Public product metadata only. Never include a patient, shipment or clinic identifier in FDA requests.
import {HttpError} from "./api.mjs";
const fail=(status,message)=>{throw new HttpError(status,message)};
const clean=(v,max=180)=>typeof v==="string"?v.trim().slice(0,max):"";
export function validPackageNdc(v){return typeof v==="string"&&/^(?:\d{4}-\d{4}-\d{2}|\d{5}-\d{3}-\d{2}|\d{5}-\d{4}-\d)$/.test(v)}
// The same package can be written hyphenated (as printed), or as 10 or 11 digits. FDA lists only the printed form,
// so other forms are turned into every printed form they could be. Two different matches are never guessed between.
export function packageNdcForms(v){
  const t=typeof v==="string"?v.trim():"";
  if(validPackageNdc(t))return [t];
  const cut=(d,a,b)=>[d.slice(0,a),d.slice(a,a+b),d.slice(a+b)].join("-");
  if(/^\d{10}$/.test(t))return [cut(t,4,4),cut(t,5,3),cut(t,5,4)];
  if(!/^(?:\d{11}|\d{5}-\d{4}-\d{2})$/.test(t))return [];
  const d=t.replaceAll("-",""),out=[];
  if(d[0]==="0")out.push(cut(d.slice(1),4,4));
  if(d[5]==="0")out.push(cut(d.slice(0,5)+d.slice(6),5,3));
  if(d[9]==="0")out.push(cut(d.slice(0,9)+d[10],5,4));
  return out;
}
// "37.5 mg/1" is FDA's way of writing 37.5 mg per tablet or capsule.
function strengthText(x){
  const form=clean(x.dosage_form).toLowerCase(),list=(x.active_ingredients||[]).filter(a=>a?.name||a?.strength),each=a=>clean(a.strength).replace(/^([\d.]+\s*\S+)\/1$/,"$1");
  if(!list.length)return "";
  const text=list.length===1&&/\d/.test(list[0].strength||"")?each(list[0]):list.map(a=>[a.name,each(a)].filter(Boolean).join(" ")).join("; ");
  return clean([text,/\d/.test(text)?form:""].filter(Boolean).join(" "),300);
}
const compounded=x=>/compounded/i.test([x.product_type,x.marketing_category].join(" "));
const listing=(x,p,updated="")=>({ndc:p.package_ndc,name:clean(x.generic_name||x.brand_name),brand:clean(x.brand_name),strength:strengthText(x),form:clean(x.dosage_form),labeler:clean(x.labeler_name),packaging:clean(p.description,300),schedule:["CI","CII","CIII","CIV","CV"].includes(x.dea_schedule)?x.dea_schedule:"Unverified",source:"FDA NDC Directory",updated});
// Medication name search. Only the first word goes to FDA; the rest (strength, form, manufacturer) narrows the
// answer here. The full answer for a word is kept for ten minutes so typing more doesn't ask again.
const found=new Map();
export async function searchProducts(q,fetchImpl=fetch,now=Date.now()){
  const words=clean(q,120).toLowerCase().split(/[^a-z0-9.]+/).filter(Boolean),first=words.find(w=>/^[a-z]{3,}/.test(w))?.replace(/[^a-z0-9]/g,"");
  if(!first)fail(400,"Enter at least 3 letters of the medication name.");
  let hit=found.get(first);
  if(!hit||now-hit.at>600_000){
    const u=new URL("https://api.fda.gov/drug/ndc.json");
    u.searchParams.set("search","(generic_name:"+first+"* brand_name:"+first+"*)");u.searchParams.set("limit","1000");
    let r,j;try{r=await fetchImpl(u,{signal:AbortSignal.timeout(12000),headers:{Accept:"application/json"}});j=r.status===404?{results:[]}:r.ok?await r.json():null}catch{j=null}
    if(!j)fail(503,"FDA search unavailable. Enter the label details manually.");
    const rows=(Array.isArray(j.results)?j.results:[]).filter(x=>!compounded(x)&&x.finished!==false).flatMap(x=>(x.packaging||[]).filter(p=>validPackageNdc(p?.package_ndc)&&p.sample!==true).map(p=>listing(x,p,clean(j.meta?.last_updated,30))));
    hit={at:now,rows};found.delete(first);found.set(first,hit);if(found.size>60)found.delete(found.keys().next().value);
  }
  const rest=words.filter(w=>w.replace(/[^a-z0-9]/g,"")!==first),number=w=>/^\d+(\.\d+)?$/.test(w);
  const matches=hit.rows.filter(r=>{const t=[r.name,r.brand,r.strength,r.form,r.labeler,r.packaging].join(" ").toLowerCase(),nums=r.strength.match(/\d+(\.\d+)?/g)||[],parts=t.split(/[^a-z0-9.]+/);return rest.every(w=>number(w)?nums.some(n=>+n===+w):parts.some(p=>p.startsWith(w)))});
  const rank=r=>r.name.toLowerCase().startsWith(first)&&!/ and |;|,/.test(r.name)?0:r.name.toLowerCase().startsWith(first)||r.brand.toLowerCase().startsWith(first)?1:2,num=r=>parseFloat(r.strength.match(/\d+(\.\d+)?/)?.[0]||"0");
  matches.sort((a,b)=>rank(a)-rank(b)||a.name.localeCompare(b.name)||num(a)-num(b)||a.labeler.localeCompare(b.labeler)||a.ndc.localeCompare(b.ndc));
  return {matches:matches.slice(0,40),total:matches.length};
}
async function fdaPackage(ndc,fetchImpl){
  const u=new URL("https://api.fda.gov/drug/ndc.json");
  u.searchParams.set("search",'packaging.package_ndc:"'+ndc+'"');u.searchParams.set("limit","20");
  let r;try{r=await fetchImpl(u,{signal:AbortSignal.timeout(8000),headers:{Accept:"application/json"}})}catch{fail(503,"FDA lookup unavailable. Enter the label details manually.")}
  if(r.status===404)return [];
  if(!r.ok)fail(503,"FDA lookup unavailable. Enter the label details manually.");
  let j;try{j=await r.json()}catch{fail(503,"FDA response unavailable. Enter the label details manually.")}
  return (Array.isArray(j.results)?j.results:[]).flatMap(x=>{
    const p=x.packaging?.find(p=>p.package_ndc===ndc);if(!p||compounded(x))return [];
    return [listing(x,p,clean(j.meta?.last_updated,30))];
  });
}
export async function shipmentNdc(ndc,fetchImpl=fetch){
  const forms=packageNdcForms(ndc);
  if(!forms.length)fail(400,"Enter the package NDC from the label: 10 or 11 digits, with or without hyphens.");
  const matches=(await Promise.all(forms.map(f=>fdaPackage(f,fetchImpl)))).flat();
  return {matches,message:matches.length===1?"Verify all fields against the shipment label; NDC listing does not establish approval or legal schedule.":matches.length?"More than one product could match. Enter the NDC with its hyphens, exactly as printed.":"No exact package match. Verify label and enter manually."};
}
