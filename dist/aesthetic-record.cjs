/* Shared browser/server data contract. Records only; no dose or treatment recommendations. */
(function(root,factory){
  const api=factory();
  if(typeof module==="object"&&module.exports)module.exports=api;
  else root.EdgeAestheticRecord=api;
})(typeof window==="object"?window:globalThis,function(){
  "use strict";
  const TYPE="Medical aesthetics", VIEWS=["Front","Patient left","Patient right"], KINDS=["Neurotoxin","Dermal filler"], VISITS=["Consultation","Treatment","Follow-up"], CONSENTS=["Confirmed documented","Declined","Not obtained / exception documented"], PHOTO_KEYS=["Front","Patient left","Patient right","Before","After"];
  const TEXT_FIELDS=["concerns","history","review","exam","assessment","consentDetails","preparation","technique","response","complications","aftercare","followup"];
  const JPEG=/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/;
  const empty=()=>({version:1,visit:"",consent:"",photoConsent:"",products:[],points:[],photos:{},...Object.fromEntries(TEXT_FIELDS.map(k=>[k,""]))});
  const is=n=>n?.type===TYPE||n?.aesthetics?.version===1;
  const str=(v,max)=>typeof v==="string"&&v.length<=max;
  const quantity=v=>v===""?null:typeof v==="string"&&/^\d{1,6}(?:\.\d{1,3})?$/.test(v)&&Number.isFinite(Number(v))?Number(v):NaN;
  const sum=(a)=>Math.round(a.reduce((s,v)=>s+v,0)*1000)/1000;
  const unit=p=>p.kind==="Neurotoxin"?"units":"mL";
  const validDate=v=>v===""||(/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v);
  const id=v=>typeof v==="string"&&/^[a-zA-Z0-9_-]{1,80}$/.test(v);
  const totals=(record,productId)=>sum(record.points.filter(p=>p.product===productId).map(p=>quantity(p.amount)||0));
  function validate(r,signing=false){
    if(!r||r.version!==1||!Array.isArray(r.products)||r.products.length>16||!Array.isArray(r.points)||r.points.length>100||!r.photos||typeof r.photos!=="object"||Array.isArray(r.photos))return "Invalid aesthetics record.";
    if(!["",...VISITS].includes(r.visit)||!["",...CONSENTS].includes(r.consent)||!["","Confirmed documented","Not obtained / declined"].includes(r.photoConsent))return "Invalid aesthetics visit or consent status.";
    for(const k of TEXT_FIELDS)if(!str(r[k],2500))return "Aesthetics narrative exceeds its limit.";
    const products=new Set(),points=new Set();
    for(const p of r.products){
      if(!p||!id(p.id)||products.has(p.id)||!KINDS.includes(p.kind)||!["name","lot","expiry","reconstitution","administered","waste","inventoryRef"].every(k=>str(p[k],k==="reconstitution"?400:160))||!validDate(p.expiry)||Number.isNaN(quantity(p.administered))||Number.isNaN(quantity(p.waste)))return "Check product fields, date, and amounts (up to three decimal places).";
      products.add(p.id);
    }
    for(const p of r.points){
      if(!p||!id(p.id)||points.has(p.id)||!products.has(p.product)||!VIEWS.includes(p.view)||!Number.isFinite(p.x)||p.x<0||p.x>100||!Number.isFinite(p.y)||p.y<0||p.y>100||!str(p.site,120)||!str(p.amount,16)||Number.isNaN(quantity(p.amount)))return "Check injection site entries and their linked products.";
      points.add(p.id);
    }
    for(const [k,v] of Object.entries(r.photos))if(!PHOTO_KEYS.includes(k)||!v||!str(v.data,42000)||!JPEG.test(v.data)||!str(v.caption,200))return "Invalid or oversized clinical photograph.";
    if(!signing)return "";
    if(!r.visit)return "Select the aesthetics visit type.";
    if(Object.keys(r.photos).length&&r.photoConsent!=="Confirmed documented")return "Document photo consent before signing with photos, or remove the photos.";
    if(r.visit==="Treatment"&&!r.products.length)return "Record at least one administered product, or select the actual visit type.";
    if(r.products.length){
      if(!r.consent)return "Document treatment consent status.";
      if(r.consent!=="Confirmed documented"&&!r.consentDetails.trim())return "Document the consent circumstances.";
    }
    for(const p of r.products){
      if(!p.name.trim()||!p.lot.trim()||!p.expiry||quantity(p.administered)===null||quantity(p.waste)===null)return "Each administered product requires name, lot, expiration, administered amount and waste (enter 0 if none).";
      if(!(quantity(p.administered)>0))return "Administered amount must be greater than zero for a treatment product.";
      const ps=r.points.filter(q=>q.product===p.id);
      if(ps.some(q=>!q.site.trim()||!(quantity(q.amount)>0)))return "Every marked site requires a location and positive amount.";
      if(ps.length&&Math.abs(totals(r,p.id)-quantity(p.administered))>0.0001)return "Mapped site amounts must equal the documented administered amount for "+p.name+".";
    }
    return "";
  }
  const line=(label,v)=>String(v||"").trim()?label+": "+String(v).trim():"";
  function sections(r){
    const rows=r.products.map(p=>{
      const lines=[p.kind+(p.name?" — "+p.name:""),line("Lot",p.lot),line("Expiration",p.expiry),line("Preparation / reconstitution",p.reconstitution),p.administered!==""?"Administered: "+p.administered+" "+unit(p):"",p.waste!==""?"Waste: "+p.waste+" "+unit(p):"",line("Inventory lot reference",p.inventoryRef)];
      r.points.forEach((q,i)=>{if(q.product===p.id)lines.push("Site "+(i+1)+": "+[q.view,q.site,q.amount!==""?q.amount+" "+unit(p):""].filter(Boolean).join(" · "));});
      return lines.filter(Boolean).join("\n");
    });
    return {
      SUBJECTIVE:[line("Visit",r.visit),line("Patient concerns and goals",r.concerns),line("Relevant history / previous procedures",r.history),line("Medication, allergy and contraindication review",r.review)].filter(Boolean).join("\n"),
      OBJECTIVE:[line("Aesthetic examination",r.exam),line("Treatment consent status",r.consent),line("Consent details / document reference",r.consentDetails),line("Photo consent status",r.photoConsent),line("Preparation / anesthesia",r.preparation),line("Technique",r.technique),rows.length?"Products and administration:\n"+rows.join("\n\n"):"",...Object.entries(r.photos).map(([k,v])=>"Clinical photograph: "+k+(v.caption?" — "+v.caption:"")),line("Immediate response",r.response),line("Adverse events / management",r.complications)].filter(Boolean).join("\n"),
      ASSESSMENT:line("Clinical assessment",r.assessment),
      PLAN:[line("Aftercare / instructions",r.aftercare),line("Follow-up plan",r.followup)].filter(Boolean).join("\n")
    };
  }
  return {TYPE,VIEWS,KINDS,VISITS,CONSENTS,PHOTO_KEYS,TEXT_FIELDS,empty,is,quantity,unit,totals,validate,sections};
});
