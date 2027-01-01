// Local, deterministic medication terminology and pilot decision-support engine.
// Searching and screening stay on this server. Two lookups use public federal drug data and send a drug
// code only (rx-ndc.mjs and medication-history-checks.mjs): never a patient, chart or clinic detail.
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { representativeNdc } from "./rx-ndc.mjs";
import { readPatient, chartChecks, federalChecks } from "./medication-history-checks.mjs";

const DATA = new URL("./medication-data/", import.meta.url);
const norm = v => String(v ?? "").normalize("NFKC").toLowerCase().replace(/[^a-z0-9%]+/g," ").trim();
const uniq = a => [...new Set(a)];
const rankType = {IN:0,BN:1,PIN:2,MIN:3,SCD:4,SBD:5,GPCK:6,BPCK:7};
const productTypes = new Set(["SCD","SBD","GPCK","BPCK"]);
const currentStatuses = new Set(["Active","On hold","Proposed"]);
let cached;

export class MedicationRequestError extends Error {
  constructor(status,message){super(message);this.status=status}
}
const fail=(status,message)=>{throw new MedicationRequestError(status,message)};
export function loadMedicationEngine(){
  if(cached)return cached;
  const catalog=JSON.parse(gunzipSync(readFileSync(new URL("rxnorm.json.gz",DATA))));
  const ruleSet=JSON.parse(readFileSync(new URL("rules.json",DATA),"utf8"));
  return cached=createMedicationEngine(catalog,ruleSet);
}
function oneEdit(a,b){
  if(Math.abs(a.length-b.length)>1)return false;
  if(a.length>b.length)[a,b]=[b,a];
  let i=0,j=0,edits=0;
  while(i<a.length&&j<b.length){
    if(a[i]===b[j]){i++;j++;continue}
    if(++edits>1)return false;
    j++;if(a.length===b.length)i++;
  }
  return edits+(b.length-j)<=1;
}
export function createMedicationEngine(catalog,ruleSet){
  const records=catalog.records.map(([rxcui,tty,name,ingredients,form,aliases,precise=[]])=>({rxcui,tty,name,ingredients,precise,form,aliases,
    terms:uniq([name,...aliases].map(norm)).filter(Boolean)}));
  const indices=new Map(records.map(r=>[r.rxcui,r]));
  const exact=new Map();
  for(const r of records)for(const term of r.terms){if(!exact.has(term))exact.set(term,[]);exact.get(term).push(r)}
  const labels=ids=>ids.map(id=>indices.get(id)?.name||id);
  const publicRecord=r=>({rxcui:r.rxcui,tty:r.tty,name:r.name,ingredients:labels(r.ingredients),form:r.form});
  function search(q,limit=15){
    const query=norm(q);if(query.length<2)return [];
    const parts=query.split(" ");
    let scored=[];
    for(const r of records){
      let score=Infinity;
      for(const t of r.terms){
        const aliasPenalty=t===norm(r.name)?0:2;
        if(t===query)score=Math.min(score,aliasPenalty);
        else if(t.startsWith(query))score=Math.min(score,10+aliasPenalty);
        else if(parts.every(p=>t.split(" ").some(w=>w.startsWith(p))))score=Math.min(score,20+aliasPenalty);
        else if(t.includes(query))score=Math.min(score,30+aliasPenalty);
      }
      if(Number.isFinite(score))scored.push([score,r])
    }
    if(!scored.length&&query.length>=4&&parts.length===1){
      for(const r of records)if(!productTypes.has(r.tty)&&r.terms.some(t=>!t.includes(" ")&&oneEdit(t,query)))scored.push([40,r])
    }
    scored.sort((a,b)=>a[0]-b[0]||rankType[a[1].tty]-rankType[b[1].tty]||a[1].name.length-b[1].name.length||a[1].name.localeCompare(b[1].name));
    const first=scored.slice(0,limit);
    if(limit>=10&&first.filter(x=>productTypes.has(x[1].tty)).length<5){
      const products=scored.filter(x=>productTypes.has(x[1].tty)).slice(0,5);
      const keep=first.filter(x=>!productTypes.has(x[1].tty)).slice(0,limit-products.length);
      first.splice(0,first.length,...keep,...products);
    }
    return first.map(([score,r])=>({...publicRecord(r),approximate:score===40}));
  }
  function resolve(m){
    // Exact normalized names or aliases only. Never infer from a prefix or fuzzy suggestion.
    const name=norm(m?.name),strength=norm(m?.strength);
    if(!name)return null;
    const combined=strength?(exact.get(name+" "+strength)||[]):[];
    let candidates=combined.length?combined:(exact.get(name)||[]);
    const canonical=candidates.filter(r=>norm(r.name)===(combined.length?name+" "+strength:name));
    if(canonical.length)candidates=canonical;
    if(!candidates.length)return null;
    const usable=candidates.filter(r=>r.ingredients.length);
    if(!usable.length||usable.length!==candidates.length)return null;
    const sets=new Set(usable.map(r=>r.ingredients.join(",")+"|"+r.precise.join(",")));
    if(sets.size!==1)return null;
    return usable[0];
  }
  // Bind rule ingredients to RXNORM IN names, never to substring matches.
  const ingredientId=name=>{
    const found=(exact.get(norm(name))||[]).filter(r=>["IN","PIN"].includes(r.tty)&&norm(r.name)===norm(name));
    if(found.length!==1)throw Error("Unmapped rule ingredient: "+name);
    return found[0].rxcui
  };
  const rules=ruleSet.rules.map(r=>({...r,leftIds:r.left.map(ingredientId),rightIds:r.right.map(ingredientId)}));
  const classes=(ruleSet.classes||[]).map(c=>({...c,ids:c.members.map(ingredientId)}));
  const metadata={source:catalog.source,release:catalog.release,recordCount:records.length,ruleVersion:ruleSet.version,ruleStatus:ruleSet.status,ruleCount:rules.length,classCount:classes.length};
  function screen(meds,candidate=null){
    const pool=meds.filter(m=>!m.status||currentStatuses.has(m.status));
    const entries=(candidate?[candidate,...pool]:pool).map((m,i)=>({i,name:m.name,record:resolve(m)}));
    const alerts=[],unresolved=entries.filter(e=>!e.record).map(e=>({index:e.i,name:e.name}));
    const present=(ids,r)=>ids.some(id=>r.ingredients.includes(id)||r.precise.includes(id));
    for(let i=0;i<entries.length;i++)for(let j=i+1;j<entries.length;j++){
      if(candidate&&i!==0)continue;
      const a=entries[i],b=entries[j];
      if(!a.record||!b.record)continue;
      const overlap=a.record.ingredients.filter(id=>b.record.ingredients.includes(id));
      if(overlap.length)alerts.push({id:"ingredient-overlap",severity:"review",medications:[a.name,b.name],risk:"Potential overlapping active ingredient(s): "+labels(overlap).join(", ")+".",review:"Confirm whether both records represent distinct intended therapy or the same medication.",source:null});
      else for(const c of classes)if(present(c.ids,a.record)&&present(c.ids,b.record))
        alerts.push({id:"class-"+c.id,kind:"class-overlap",severity:"review",medications:[a.name,b.name],risk:"Two medications from the same class: "+c.label+".",review:"Confirm that both are intended, for example during a planned cross-taper.",source:null});
      for(const r of rules){
        if((present(r.leftIds,a.record)&&present(r.rightIds,b.record))||(present(r.rightIds,a.record)&&present(r.leftIds,b.record)))
          alerts.push({id:r.id,severity:r.severity,medications:[a.name,b.name],risk:r.risk,review:r.review,source:r.source,section:r.section});
      }
    }
    const severity={contraindicated:0,major:1,monitor:2,review:3};
    alerts.sort((a,b)=>severity[a.severity]-severity[b.severity]);
    return {...metadata,coverage:"limited-draft",alerts,unresolved,recognized:entries.length-unresolved.length,screened:entries.length};
  }
  // A specific product, by its exact standardized name only (never a brand, ingredient or alias).
  function product(m){
    const name=norm(m?.name),strength=norm(m?.strength);if(!name)return null;
    for(const key of strength?[name,name+" "+strength]:[name]){const hits=(exact.get(key)||[]).filter(r=>productTypes.has(r.tty)&&norm(r.name)===key);if(hits.length===1)return hits[0]}
    return null;
  }
  return {search,screen,resolve,product,ingredientId,get:cui=>indices.get(String(cui))||null,metadata};
}
export function medicationIntelligenceApi(me,method,action,body,{engine=null,pilot=false,fetchImpl=fetch,classFetch=fetch}={}){
  if(!(me?.kind==="admin"||me?.kind==="staff"&&["Clinician","Supervisor","General supervisor","Subadministrator","Nurse"].includes(me.role)))fail(403,"Clinical staff access required.");
  if(method!=="POST")fail(405,"Use POST.");
  if(!["search","screen","ndc","contraindications"].includes(action))fail(404,"Medication intelligence action not found.");
  if(["screen","contraindications"].includes(action)&&!pilot)return {enabled:false,message:"Interaction screening is not enabled; independent medication review is required."};
  const svc=engine||loadMedicationEngine();
  if(action==="ndc"){
    for(const k of ["name","strength"])if(typeof body?.[k]!=="string"||body[k].length>300)fail(400,"Enter a medication name and strength.");
    return representativeNdc(svc,{name:body.name,strength:body.strength},fetchImpl);
  }
  if(action==="search"){
    if(typeof body?.query!=="string"||body.query.length>180)fail(400,"Enter a medication name (up to 180 characters).");
    return {...svc.metadata,matches:svc.search(body.query),screeningPilot:pilot};
  }
  const validate=m=>{
    if(!m||typeof m.name!=="string"||!m.name.trim()||m.name.length>300||m.strength!=null&&(typeof m.strength!=="string"||m.strength.length>300))fail(400,"Invalid medication entry.");
    return {name:m.name.trim(),strength:m.strength||"",status:typeof m.status==="string"?m.status:"Active"};
  };
  if(!Array.isArray(body?.medications)||body.medications.length>100)fail(400,"Review a maximum of 100 medication records at a time.");
  const meds=body.medications.map(validate),candidate=body.candidate==null?null:validate(body.candidate),patient=readPatient(body.patient);
  // Diseases the NLM lists as contraindications. Only ingredient codes leave the server.
  if(action==="contraindications"){if(!patient)fail(400,"Chart details are needed for this check.");return federalChecks(svc,meds,candidate,patient,classFetch).then(r=>({enabled:true,...r}))}
  const r=svc.screen(meds,candidate),rank={contraindicated:0,major:1,monitor:2,review:3};
  if(!patient)return {enabled:true,...r,chart:null};
  const {alerts,covered,...chart}=chartChecks(svc,meds,candidate,patient);
  return {enabled:true,...r,...chart,alerts:[...alerts,...r.alerts].sort((a,b)=>rank[a.severity]-rank[b.severity]||(a.kind==="allergy"?0:1)-(b.kind==="allergy"?0:1))};
}
