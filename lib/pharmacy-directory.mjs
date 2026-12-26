// Public pharmacy directory. Only explicit pharmacy search terms/location filters
// are sent to CMS. No patient, prescription, clinic, or user identifiers leave EdgeClinical.
export class PharmacyDirectoryError extends Error {
  constructor(status,message){super(message);this.status=status}
}
const fail=(status,message)=>{throw new PharmacyDirectoryError(status,message)};
const text=(v,max=160)=>typeof v==="string"?v.trim().replace(/[\r\n\t]+/g," ").slice(0,max):"";
const statePattern=/^[A-Z]{2}$/;
const phone=v=>text(v,40);
const normalized=v=>text(v,500).toLowerCase().replace(/\s+/g," ");
const taxonomy=t=>/^3336[A-Z0-9]{6}$/.test(String(t?.code||"")) && /pharmacy/i.test(t?.desc||"");
const zipFormat=z=>/^\d{9}$/.test(z)?z.slice(0,5)+"-"+z.slice(5):text(z,10);
export const pharmacyLabel=p=>p?[p.name,[p.address1,p.address2].filter(Boolean).join(" "),[p.city,[p.state,p.zip].filter(Boolean).join(" ")].filter(Boolean).join(", ")].filter(Boolean).join(" · "):"";
export function normalizeSavedPharmacy(value){
  if(value===null||value==="")return null;
  if(typeof value==="string")value={name:value,source:"manual"};
  if(!value||typeof value!=="object"||Array.isArray(value))fail(400,"Invalid preferred pharmacy.");
  const name=text(value.name,200);if(!name)fail(400,"Enter a pharmacy name.");
  const source=value.source==="NPPES"?"NPPES":"manual";
  const npi=source==="NPPES"?String(value.npi||""):"";
  if(source==="NPPES"&&!/^\d{10}$/.test(npi))fail(400,"Invalid pharmacy NPI.");
  const state=text(value.state,2).toUpperCase();
  return {name,address1:text(value.address1),address2:text(value.address2,80),city:text(value.city,80),state:statePattern.test(state)?state:"",zip:zipFormat(text(value.zip,10)),phone:phone(value.phone),fax:phone(value.fax),classification:text(value.classification,120),npi,source};
}
export function normalizeFavorites(value){
  if(!Array.isArray(value)||value.length>30)fail(400,"A clinic may store up to 30 pharmacy favorites.");
  const records=value.map(normalizeSavedPharmacy);
  if(records.some(p=>!p||p.source!=="NPPES"))fail(400,"Select a pharmacy from the directory before adding it to favorites.");
  const keys=records.map(pharmacyKey);if(new Set(keys).size!==keys.length)fail(400,"Duplicate pharmacy favorites.");
  return records;
}
export const pharmacyKey=p=>p?.source==="NPPES"?[p.npi,p.address1,p.address2,p.city,p.state,p.zip].map(normalized).join("|"):normalized(pharmacyLabel(p));

export function parsePharmacySearch(body){
  const raw=body?.query,location=body?.location??"";
  if(typeof raw!=="string"||raw.length>80||typeof location!=="string"||location.length>80)fail(400,"Enter a pharmacy name and optional city, state or ZIP.");
  const query=raw.trim(),loc=location.trim();
  if(query.length<3||!/^([\p{L}\p{N} .&'’#,()/\-]+)$/u.test(query))fail(400,"Type at least three characters of the pharmacy name.");
  let city="",state="",zip="";
  if(/^\d{5}(?:-\d{4})?$/.test(loc))zip=loc.slice(0,5);
  else if(/^[A-Za-z]{2}$/.test(loc))state=loc.toUpperCase();
  else if(loc){
    const match=loc.match(/^([\p{L} .'-]+?)(?:,?\s+([A-Za-z]{2}))?$/u);
    if(!match||match[1].trim().length<2)fail(400,"Use a city, city and state (e.g. Nashville, TN), state or 5-digit ZIP.");
    city=match[1].trim();state=(match[2]||"").toUpperCase();
  }
  return {query,city,state,zip};
}
function locationMatch(a,filters){
  return (!filters.zip||String(a.postal_code||"").startsWith(filters.zip))&&(!filters.state||a.state===filters.state)&&(!filters.city||normalized(a.city)===normalized(filters.city));
}
export function parseNppesPharmacies(response,filters={}){
  if(!response||Array.isArray(response.Errors)&&response.Errors.length||!Array.isArray(response.results))fail(503,"CMS pharmacy directory is temporarily unavailable. Enter the pharmacy manually or try again.");
  const out=[],seen=new Set();
  for(const r of response.results){
    if(r.enumeration_type!=="NPI-2"||r.basic?.status!=="A"||!/^\d{10}$/.test(String(r.number)))continue;
    const tax=(r.taxonomies||[]).filter(taxonomy);if(!tax.length)continue;
    const t=tax.find(t=>t.primary)||tax.find(t=>t.code!=="333600000X")||tax[0];
    const name=(r.other_names||[]).find(n=>String(n.code)==="3"&&n.organization_name)?.organization_name||r.basic.organization_name;
    if(!name)continue;
    // Never use mailing addresses as dispensing locations. Return each qualifying practice location separately.
    const locations=[...(r.addresses||[]).filter(a=>a.address_purpose==="LOCATION"),...(r.practiceLocations||[])];
    for(const a of locations){
      if(a.country_code!=="US"||!a.address_1||!a.city||!a.state||!locationMatch(a,filters))continue;
      const p=normalizeSavedPharmacy({name,address1:a.address_1,address2:a.address_2,city:a.city,state:a.state,zip:a.postal_code,phone:a.telephone_number,fax:a.fax_number,classification:t.desc,npi:r.number,source:"NPPES"});
      const key=pharmacyKey(p);if(seen.has(key))continue;seen.add(key);out.push(p);
    }
  }
  return out.slice(0,35);
}
const fixedUrl="https://npiregistry.cms.hhs.gov/api/";
const mockRows=[
  {number:"9999000001",enumeration_type:"NPI-2",basic:{status:"A",organization_name:"Fictional Pharmacy Holdings"},other_names:[{code:"3",organization_name:"Fictional Community Pharmacy #101"}],taxonomies:[{code:"3336C0003X",desc:"Pharmacy, Community/Retail Pharmacy",primary:true}],addresses:[{address_purpose:"LOCATION",country_code:"US",address_1:"100 Example Street",city:"NASHVILLE",state:"TN",postal_code:"372010000",telephone_number:"555-0100",fax_number:"555-0101"}]},
  {number:"9999000002",enumeration_type:"NPI-2",basic:{status:"A",organization_name:"Fictional Pharmacy Holdings"},other_names:[{code:"3",organization_name:"Fictional Community Pharmacy #102"}],taxonomies:[{code:"3336C0003X",desc:"Pharmacy, Community/Retail Pharmacy",primary:true}],addresses:[{address_purpose:"LOCATION",country_code:"US",address_1:"200 Example Street",city:"NASHVILLE",state:"TN",postal_code:"372020000",telephone_number:"555-0200"}]}
];
export function createPharmacyDirectory({fetchImpl=fetch,now=Date.now,mock=false}={}){
  const cache=new Map(),inflight=new Map(),hits=new Map();
  let global=[];
  function limit(uid){
    const t=now();
    global=global.filter(x=>t-x<60000);
    for(const [key,values] of hits){const keep=values.filter(x=>t-x<60000);if(keep.length)hits.set(key,keep);else hits.delete(key)}
    const mine=hits.get(uid)||[];
    if(global.length>=100||mine.length>=25)fail(429,"Pharmacy search limit reached. Wait a minute or enter the pharmacy manually.");
    if(hits.size>=5000&&!hits.has(uid))fail(429,"Pharmacy search is busy. Try again shortly.");
    global.push(t);hits.set(uid,[...mine,t]);
  }
  async function search(me,body){
    if(!me?.uid||!["admin","staff","patient"].includes(me.kind))fail(403,"Sign in to search the pharmacy directory.");
    const f=parsePharmacySearch(body),key=JSON.stringify([normalized(f.query),normalized(f.city),f.state,f.zip]);
    const prior=cache.get(key);if(prior&&now()-prior.at<15*60_000)return {...prior.data,cached:true};
    if(inflight.has(key))return inflight.get(key);
    limit(me.uid);
    const job=(async()=>{
      let response;
      if(mock)response={results:mockRows.filter(r=>normalized(r.other_names[0].organization_name).includes(normalized(f.query)))};
      else{
        const u=new URL(fixedUrl);
        const opts={version:"2.1",enumeration_type:"NPI-2",organization_name:f.query+"*",taxonomy_description:"Pharmacy",address_purpose:"LOCATION",country_code:"US",limit:"50"};
        if(f.city)opts.city=f.city;if(f.state)opts.state=f.state;if(f.zip)opts.postal_code=f.zip;
        for(const [k,v] of Object.entries(opts))u.searchParams.set(k,v);
        try{
          const r=await fetchImpl(u,{signal:AbortSignal.timeout(7000),headers:{Accept:"application/json"},redirect:"error"});
          if(!r.ok)fail(503,"CMS pharmacy directory is temporarily unavailable. Enter the pharmacy manually or try again.");
          response=await r.json();
        }catch{fail(503,"CMS pharmacy directory is temporarily unavailable. Enter the pharmacy manually or try again.")}
      }
      const data={source:"CMS NPPES",matches:parseNppesPharmacies(response,f),limited:(response.result_count||response.results.length)>=50,networkVerified:false,mock};
      if(cache.size>=250)cache.delete(cache.keys().next().value);
      cache.set(key,{at:now(),data});return data;
    })();
    inflight.set(key,job);try{return await job}finally{inflight.delete(key)}
  }
  return {search};
}
