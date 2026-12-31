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
  const totals=(record,productId)=>sum(record.points.filter(p=>p.product===productId&&!p.templatePending).map(p=>quantity(p.amount)||0));
  // Coarse anatomical labels for the exact stock 280 × 340 face diagrams only.
  // Coordinates describe a clinician's documented mark, not treatment sites, doses or safety advice.
  const inside=(x,y,poly)=>{let yes=false;for(let i=0,j=poly.length-1;i<poly.length;j=i++){const [a,b]=poly[i],[c,d]=poly[j];if((b>y)!==(d>y)&&x<(c-a)*(y-b)/(d-b)+a)yes=!yes}return yes};
  const FRONT_OUTLINE=[[140,24],[106,30],[81,49],[65,80],[62,110],[67,186],[79,226],[102,258],[140,276],[178,258],[201,226],[213,186],[218,110],[215,80],[199,49],[174,30]];
  const PROFILE_OUTLINE=[[132,27],[95,34],[70,49],[55,89],[54,181],[66,225],[91,256],[124,269],[153,255],[185,226],[203,205],[214,195],[205,184],[208,165],[230,154],[208,125],[211,95],[193,54],[169,34]];
  function siteAt(view,x,y){
    if(!VIEWS.includes(view)||![x,y].every(v=>Number.isFinite(v)&&v>=0&&v<=100))return "";
    let X=x*2.8,Y=y*3.4;
    if(view==="Front"){
      const side=X<129?"Right":X>151?"Left":"",label=region=>side?side+" "+region.toLowerCase():region;
      if(Y>=111&&Y<=164&&(X>=46&&X<65||X>215&&X<=234))return label("Ear");
      if(inside(X,Y,[[97,268],[140,278],[183,268],[190,295],[209,315],[71,315],[90,295]]))return label("Anterior neck");
      if(!inside(X,Y,FRONT_OUTLINE))return "";
      if(Y<91)return Y>69&&(X<83||X>197)?label("Temple"):label("Forehead");
      if(Y<115){if(X>=126&&X<=154)return "Glabella";return X<77||X>203?label("Temple"):label("Brow");}
      if(Y<139){if(X>=124&&X<=156)return "Nasal bridge";return X<77||X>203?label("Temple"):label("Periocular region")}
      if(Y<183){if(X>=124&&X<=156)return "Nose";return label("Cheek")}
      if(Y<194)return Math.abs(X-140)<22?"Upper perioral region":label("Cheek");
      if(Y<=223){if(X>=111&&X<=169)return label("Perioral region");return label("Lower cheek")}
      if(Y<254)return Math.abs(X-140)<30?"Chin":label("Jawline");
      return Math.abs(X-140)<20?"Chin":label("Jawline");
    }
    // The left profile is the mirror of the right profile in face().
    const side=view==="Patient left"?"Left":"Right",label=region=>side+" "+region.toLowerCase();
    if(view==="Patient left")X=280-X;
    if(inside(X,Y,[[104,253],[153,251],[173,283],[214,314],[73,314],[98,287]]))return label("Neck");
    if(!inside(X,Y,PROFILE_OUTLINE))return "";
    if(Y<102)return X<145&&Y>64?label("Temple"):label("Forehead");
    if(X>=202&&Y>=125&&Y<=176)return label("Nose");
    if(X>=160&&Y<139)return label(Y<116?"Brow":"Periocular region");
    if(X>=76&&X<=112&&Y>=129&&Y<=189)return label("Ear");
    if(Y<129)return label("Temple");
    if(Y<=186)return label("Cheek");
    if(X>=190&&Y<=213)return label("Perioral region");
    if(Y<223)return label("Lower cheek");
    return X>=167?label("Chin"):label("Jawline");
  }
  // Approximate illustration-only placeholders for documenting common regions.
  // Never a patient-specific injection guide. Filler/neck locations are regional placeholders, not injection counts.
  const mark=(key,x,y,site)=>({key,view:"Front",x:Math.round(x/2.8*10)/10,y:Math.round(y/3.4*10)/10,site});
  const glabella=[mark("g-right-1",117,99,"Right glabellar region"),mark("g-right-2",127,89,"Right glabellar region"),mark("g-mid",140,115,"Midline glabellar region"),mark("g-left-1",163,99,"Left glabellar region"),mark("g-left-2",153,89,"Left glabellar region")];
  const forehead=[mark("f-right-1",105,58,"Right forehead"),mark("f-right-2",92,77,"Right forehead"),mark("f-mid",140,73,"Midline forehead"),mark("f-left-1",175,58,"Left forehead"),mark("f-left-2",188,77,"Left forehead")];
  const lateral=[mark("lc-right-1",73,111,"Right lateral canthal region"),mark("lc-right-2",70,125,"Right lateral canthal region"),mark("lc-right-3",76,140,"Right lateral canthal region"),mark("lc-left-1",207,111,"Left lateral canthal region"),mark("lc-left-2",210,125,"Left lateral canthal region"),mark("lc-left-3",204,140,"Left lateral canthal region")];
  const templates=kind=>kind==="Neurotoxin"?[
    {id:"glabella",label:"Glabellar lines · 5 draft markers",marks:glabella},
    {id:"forehead-glabella",label:"Forehead and glabella · 10 draft markers",marks:[...forehead,...glabella]},
    {id:"crowfeet",label:"Lateral canthal lines · 6 draft markers",marks:lateral},
    {id:"neck",label:"Platysma bands · regional placeholders",marks:[mark("neck-right",110,296,"Right platysma region"),mark("neck-left",170,296,"Left platysma region")]}
  ]:kind==="Dermal filler"?[
    {id:"cheeks",label:"Cheeks · bilateral regions",marks:[mark("cheek-right",97,158,"Right cheek"),mark("cheek-left",183,158,"Left cheek")]},
    {id:"folds",label:"Nasolabial folds · bilateral regions",marks:[mark("fold-right",119,188,"Right nasolabial region"),mark("fold-left",161,188,"Left nasolabial region")]},
    {id:"lips",label:"Lips / perioral region",marks:[mark("lip-upper",140,200,"Upper lip / perioral region"),mark("lip-lower",140,219,"Lower lip / perioral region")]},
    {id:"chin",label:"Chin region",marks:[mark("chin",140,242,"Chin")]},
    {id:"jawline",label:"Jawline · bilateral regions",marks:[mark("jaw-right",100,238,"Right jawline"),mark("jaw-left",180,238,"Left jawline")]}
  ]:[];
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
      if(!p||!id(p.id)||points.has(p.id)||!products.has(p.product)||!VIEWS.includes(p.view)||!Number.isFinite(p.x)||p.x<0||p.x>100||!Number.isFinite(p.y)||p.y<0||p.y>100||!str(p.site,120)||(p.siteSource!==undefined&&!["diagram","manual","template"].includes(p.siteSource))||(p.templatePending!==undefined&&typeof p.templatePending!=="boolean")||(p.templateKey!==undefined&&!id(p.templateKey))||!str(p.amount,16)||Number.isNaN(quantity(p.amount)))return "Check injection site entries and their linked products.";
      points.add(p.id);
    }
    for(const [k,v] of Object.entries(r.photos))if(!PHOTO_KEYS.includes(k)||!v||!str(v.data,42000)||!JPEG.test(v.data)||!str(v.caption,200))return "Invalid or oversized clinical photograph.";
    if(!signing)return "";
    if(r.points.some(p=>p.templatePending))return "Confirm or remove every draft template marker before signing.";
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
      r.points.forEach((q,i)=>{if(q.product===p.id&&!q.templatePending)lines.push("Site "+(i+1)+": "+[q.view,q.site,q.amount!==""?q.amount+" "+unit(p):""].filter(Boolean).join(" · "));});
      return lines.filter(Boolean).join("\n");
    });
    return {
      SUBJECTIVE:[line("Visit",r.visit),line("Patient concerns and goals",r.concerns),line("Relevant history / previous procedures",r.history),line("Medication, allergy and contraindication review",r.review)].filter(Boolean).join("\n"),
      OBJECTIVE:[line("Aesthetic examination",r.exam),line("Treatment consent status",r.consent),line("Consent details / document reference",r.consentDetails),line("Photo consent status",r.photoConsent),line("Preparation / anesthesia",r.preparation),line("Technique",r.technique),rows.length?"Products and administration:\n"+rows.join("\n\n"):"",...Object.entries(r.photos).map(([k,v])=>"Clinical photograph: "+k+(v.caption?" — "+v.caption:"")),line("Immediate response",r.response),line("Adverse events / management",r.complications)].filter(Boolean).join("\n"),
      ASSESSMENT:line("Clinical assessment",r.assessment),
      PLAN:[line("Aftercare / instructions",r.aftercare),line("Follow-up plan",r.followup)].filter(Boolean).join("\n")
    };
  }
  return {TYPE,VIEWS,KINDS,VISITS,CONSENTS,PHOTO_KEYS,TEXT_FIELDS,empty,is,quantity,unit,totals,siteAt,templates,validate,sections};
});
