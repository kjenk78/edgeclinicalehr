/* Local, admin-triggered migration archives. No network, no external libraries,
   no clinical inference. FHIR R4 resources are a mapped subset; native source
   and CSV tables preserve fields that do not have a verified FHIR mapping. */
(function(root,factory){const api=factory();if(typeof module==="object"&&module.exports)module.exports=api;else root.EdgeMigrationExport=api})(typeof globalThis!=="undefined"?globalThis:this,function(){
  "use strict";
  // Readings from masked or deleted notes stay out of readable copies; the complete source file still has every record.
  const shownVitals=p=>typeof chartVitals==="function"?chartVitals(p):array(p.vitalsLog);
  const array=v=>Array.isArray(v)?v:[], str=v=>v==null?"":String(v), enc=new TextEncoder();
  const date=v=>{
    const s=str(v).slice(0,10);if(!/^\d{4}-\d{2}-\d{2}$/.test(s))return "";
    const t=new Date(s+"T00:00:00Z");return Number.isFinite(+t)&&t.toISOString().slice(0,10)===s?s:"";
  };
  const instant=v=>/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(str(v))&&Number.isFinite(Date.parse(v))?new Date(v).toISOString():"";
  const dateTime=v=>instant(v)||date(v);
  const html=s=>str(s).replace(/[&<>"']/g,x=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[x]));
  const key=(c,p)=>str(c)+"\u0000"+str(p);
  const identifier=(type,value)=>[{system:"urn:edgeclinical:"+type+"-id",value:str(value)}];
  const locked=n=>!!(n?.providerSignature||n?.signedBody||["Pending review","Signed","Returned"].includes(n?.status));
  const dataUri=v=>{const m=str(v).match(/^data:([a-z0-9.+-]+\/[a-z0-9.+-]+);base64,([A-Za-z0-9+/]+={0,2})$/i);return m?{type:m[1].toLowerCase(),data:m[2]}:null};
  const ext={"application/pdf":"pdf","image/png":"png","image/jpeg":"jpg","text/plain":"txt","text/html":"bin"};
  function decode64(v){
    if(typeof v!=="string"||!v.length||!/^([A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(v))throw Error("Invalid or missing attachment data.");
    const s=atob(v);return Uint8Array.from(s,x=>x.charCodeAt(0));
  }
  // CSV is safely quoted; formula-leading values are escaped for spreadsheet
  // safety. Exact values remain in source JSON. Avoid embedding large binaries.
  const csvCell=v=>{
    let s=typeof v==="object"&&v!=null?JSON.stringify(v):str(v);
    if(/^[\s\u0000-\u001f]*[=+@-]/.test(s)||/^[\t\r\n]/.test(s))s="'"+s;
    return '"'+s.replace(/"/g,'""')+'"';
  };
  const csv=(rows,cols)=>[cols,...rows.map(r=>cols.map(k=>r[k]))].map(r=>r.map(csvCell).join(",")).join("\r\n")+"\r\n";
  // Remove embedded binary bodies from CSV only, not the native source archive.
  function csvVal(v){if(typeof v==="string"&&/^data:[^;]+;base64,/.test(v))return "[see source JSON and attachments]";if(Array.isArray(v))return v.map(csvVal);if(v&&typeof v==="object")return Object.fromEntries(Object.entries(v).map(([k,x])=>[k,csvVal(x)]));return v}
  function table(rows){const cols=[...new Set(rows.flatMap(Object.keys))];return csv(rows.map(csvVal),cols.length?cols:["id","clinic","patient"])}
  const collections=["appointments","notes","claims","orders","rxOrders","nurseNotes","commNotes","chartFlags","patientCharges","patientPayments","patientCredits","financeDocs","threads","officeRequests","tasks","reminders","signRequests","signedForms","portalSummaries","portalFinanceReleases","recordReleases","dispenses","noteArchive","smsLog","stockItems","stockLots","stockMoves","stockCounts","payers","billingProfiles"];
  const inventory=new Set(["stockItems","stockLots","stockMoves","stockCounts","payers","billingProfiles"]);
  const formatInfo={
    universal:{fhir:true,csv:true,charts:true,source:true},
    fhir:{fhir:true,csv:false,charts:false,source:false},
    csv:{fhir:false,csv:true,charts:false,source:true}
  };
  function build({db,clinics,scans=[],mode="universal",exportedAt=new Date().toISOString()}){
    if(!Object.hasOwn(formatInfo,mode)||!Array.isArray(clinics)||!clinics.length)throw Error("Select a migration format and clinic.");
    const opts=formatInfo[mode], selected=new Set(clinics), clinicRows=array(db.clinics).filter(c=>selected.has(c.id));
    if(clinicRows.length!==selected.size)throw Error("Selected clinic was not found in the current workspace.");
    // IDs are local references, not names. Prefix and counter are deterministic
    // within this package, with source identifiers available for reconciliation.
    const pats=array(db.patients).filter(p=>selected.has(p.clinic)), pmap=new Map(), omap=new Map(clinicRows.map((c,i)=>[c.id,"org-"+(i+1)]));
    pats.forEach((p,i)=>{const k=key(p.clinic,p.id);if(!p.id||pmap.has(k))throw Error("Duplicate or missing patient identity. Reconcile it before exporting.");pmap.set(k,"p-"+(i+1))});
    const pid=r=>pmap.get(key(r.clinic,r.patient)), resources={}, counts={}, files=new Map(), attachments=[], excluded=[], dropped=[];
    let bytes=0;const LIMIT=700*1024*1024;
    const add=(path,content)=>{
      if(files.has(path)||!/^[-A-Za-z0-9_./]+$/.test(path)||path.includes(".."))throw Error("Invalid or duplicate export file path.");
      const b=typeof content==="string"?enc.encode(content):content;if(!(b instanceof Uint8Array))throw Error("Invalid export file.");
      bytes+=b.length;if(bytes>LIMIT)throw Error("Migration package exceeds this browser's 700 MB safety limit. Export one clinic at a time or arrange a managed export. No partial package was created.");
      files.set(path,b);
    };
    const json=(path,obj)=>add(path,JSON.stringify(obj,null,2)+"\n");
    const fhir=(type,body)=>{
      const rows=resources[type]??=[];const r={resourceType:type,id:body.id||type.toLowerCase()+"-"+(rows.length+1),...body};rows.push(r);return type+"/"+r.id;
    };
    const patientRef=p=>({reference:"Patient/"+pmap.get(key(p.clinic,p.id))});
    const refId=id=>({reference:"Patient/"+id});
    const codeText=s=>({text:str(s)});
    const orgRef=id=>({reference:"Organization/"+omap.get(id)});
    const data={clinics:clinicRows.map(c=>({id:c.id,name:c.name,address:c.address,addr:c.addr,phone:c.phone,fax:c.fax,specialty:c.specialty})),patients:pats};
    for(const c of collections)data[c]=array(db[c]).filter(r=>selected.has(r.clinic));
    // Unmapped patient links are retained in the exact-source/CSV modes, but
    // never generate a reference to a different patient's FHIR resource.
    for(const c of collections)if(!inventory.has(c))for(const r of data[c])if(!pid(r))dropped.push({collection:c,id:r.id,reason:"No matching patient reference in this clinic; retained in source/CSV when selected"});
    const linked=(coll,p)=>data[coll].filter(r=>r.clinic===p.clinic&&r.patient===p.id);
    const chartLinks=new Map(), noteRefs=new Map(), providers=new Map();
    const provider=(clinic,name)=>{
      if(!str(name).trim())return null;let k=key(clinic,name);if(!providers.has(k))providers.set(k,fhir("Practitioner",{name:[{text:str(name)}]}));return {reference:providers.get(k)};
    };
    const docRef=(p,type,title,path,mime,dateValue,encounter,extra={})=>{
      const row={status:"current",type:codeText(type),subject:patientRef(p),description:title,content:[{attachment:{contentType:mime,url:path,title}}],...extra};
      if(instant(dateValue))row.date=instant(dateValue);
      if(encounter)row.context={encounter:[{reference:encounter}]};
      return fhir("DocumentReference",row);
    };
    function fileFor(p,recordId,title,category,mime,b64,kind,created,encounter){
      const valid=ext[mime]||"bin";let bytes;
      try{bytes=decode64(b64)}catch(e){throw Error("An attachment is missing or invalid. Reconcile the export source before downloading a migration package.");}
      if(Number.isFinite(kind.size)&&kind.size!==bytes.length)throw Error("An attachment size does not match its saved metadata. No incomplete archive was created.");
      const id=p?pmap.get(key(p.clinic,p.id)):"practice", path="attachments/"+id+"/file-"+(attachments.length+1)+"."+valid;
      add(path,bytes);attachments.push({clinic:p?.clinic||kind.clinic,patient:p?.id||kind.patient,source_id:recordId,title,category,mime,path,size:bytes.length,date:created,hash:kind.hash||"",by:kind.by||"",source:kind.source||"",ref:kind.ref||""});
      if(p&&opts.fhir)docRef(p,category||"Clinical document",title||category,path,mime,created,encounter);
      if(p){const k=key(p.clinic,p.id);if(!chartLinks.has(k))chartLinks.set(k,[]);chartLinks.get(k).push({path,title:title||category})}
      return path;
    }
    if(opts.fhir)for(const c of clinicRows)fhir("Organization",{id:omap.get(c.id),identifier:identifier("clinic",c.id),name:c.name||"Unnamed clinic"});
    for(const p of pats){
      const id=pmap.get(key(p.clinic,p.id)), subject=patientRef(p);
      if(opts.fhir){
        const patient={id,identifier:identifier("patient",p.id),...(p.name?{name:[{text:str(p.name)}]}:{}),managingOrganization:orgRef(p.clinic)};
        if(date(p.dob))patient.birthDate=date(p.dob);
        if(p.status==="Inactive")patient.active=false;
        if(p.phone||p.email)patient.telecom=[...(p.phone?[{system:"phone",value:str(p.phone)}]:[]),...(p.email?[{system:"email",value:str(p.email)}]:[])];
        if(p.addr||p.address)patient.address=[{...(p.address?{text:str(p.address)}:{}),...(p.addr?{line:[p.addr.line1,p.addr.line2].filter(Boolean),...(p.addr.city?{city:p.addr.city}:{}),...(p.addr.state?{state:p.addr.state}:{}),...(p.addr.zip?{postalCode:p.addr.zip}:{})}:{})}];
        fhir("Patient",patient);
        for(const d of array(p.dx)){if(!Array.isArray(d)||!d[0])continue;const coding=/^[A-Z][0-9A-Z]{2}(?:\.[0-9A-Z]{1,4})?$/i.test(d[0])?[{system:"http://hl7.org/fhir/sid/icd-10-cm",code:d[0],...(d[1]?{display:d[1]}:{})}]:undefined;fhir("Condition",{subject,code:{...(coding?{coding}:{}),text:[d[0],d[1]].filter(Boolean).join(" ")}})}
        for(const d of array(p.dxPast)){if(!d||!d.code||array(p.dx).some(x=>x?.[0]===d.code))continue;fhir("Condition",{subject,clinicalStatus:{coding:[{system:"http://terminology.hl7.org/CodeSystem/condition-clinical",code:d.status==="Resolved"?"resolved":"inactive"}]},code:{coding:[{system:"http://hl7.org/fhir/sid/icd-10-cm",code:d.code,...(d.label?{display:d.label}:{})}],text:[d.code,d.label].filter(Boolean).join(" ")}})}
        if(p.allergies&&!/^(not documented|unknown|not recorded|unsure)$/i.test(str(p.allergies).trim()))fhir("AllergyIntolerance",{patient:subject,code:codeText(p.allergies)});
        for(const m of array(p.medications)){if(!m.name)continue;const status=({"Active":"active","On hold":"on-hold","Discontinued":"stopped","Stopped":"stopped","Completed":"completed","Entered in error":"entered-in-error","Historical":"unknown"})[m.status]||"unknown";const row={status,subject,medicationCodeableConcept:codeText([m.name,m.strength].filter(Boolean).join(" "))};if(m.id)row.identifier=identifier("medication",m.id);const dosage=[m.dose,m.route,m.frequency].filter(Boolean).join(" ");if(dosage)row.dosage=[{text:dosage}];if(date(m.start))row.effectivePeriod={start:date(m.start),...(date(m.stop)?{end:date(m.stop)}:{})};fhir("MedicationStatement",row)}
        for(const v of shownVitals(p)){const defs={sbp:["8480-6","Systolic blood pressure","mm[Hg]"],dbp:["8462-4","Diastolic blood pressure","mm[Hg]"],pulse:["8867-4","Heart rate","/min"],resp:["9279-1","Respiratory rate","/min"],temp:["8310-5","Body temperature","[degF]"],spo2:["2708-6","Oxygen saturation","%"],weight:["29463-7","Body weight","[lb_av]"],height:["8302-2","Body height","[in_i]"],bmi:["39156-5","Body mass index","kg/m2"]};for(const [k,[code,label,unit]] of Object.entries(defs)){const value=v.values?.[k];if(value==null||value===""||!Number.isFinite(Number(value)))continue;fhir("Observation",{status:"unknown",category:[{coding:[{system:"http://terminology.hl7.org/CodeSystem/observation-category",code:"vital-signs"}]}],code:{coding:[{system:"http://loinc.org",code,display:label}]},subject,...(date(v.date)?{effectiveDateTime:date(v.date)}:{}),valueQuantity:{value:Number(value),unit,system:"http://unitsofmeasure.org",code:unit}})}}
        for(const v of array(p.vaccines)){const name=v.name||v.product, status=({"Administered":"completed","Administered onsite":"completed","Not administered":"not-done","Entered in error":"entered-in-error"})[v.status];if(!name||!status)continue;fhir("Immunization",{status,vaccineCode:codeText(name),patient:subject,...(date(v.date)?{occurrenceDateTime:date(v.date)}:{occurrenceString:"Date not documented"}),...(v.lot?{lotNumber:str(v.lot)}:{})})}
      }
      for(const n of linked("notes",p)){
        if(!locked(n)||n.masked||!n.signedBody||!(n.signedBody.body||n.signedBody.documentBody)){if(locked(n)&&!n.masked)excluded.push({collection:"notes",id:n.id,reason:"No saved immutable note body; source records only"});continue}
        const b=n.signedBody,a=linked("appointments",p).find(x=>x.id===n.appointment),bdate=date(b.date||n.date);
        const actor=opts.fhir?provider(p.clinic,b.provider||n.provider):null;
        let encounter=null;
        if(opts.fhir){encounter=fhir("Encounter",{identifier:identifier("encounter",n.id),status:a?.status==="Completed"?"finished":"unknown",class:a?.mode==="Telehealth"?{system:"http://terminology.hl7.org/CodeSystem/v3-ActCode",code:"VR"}:a?.mode==="In person"?{system:"http://terminology.hl7.org/CodeSystem/v3-ActCode",code:"AMB"}:{system:"http://terminology.hl7.org/CodeSystem/v3-NullFlavor",code:"UNK"},subject,serviceProvider:orgRef(p.clinic),...(bdate?{period:{start:bdate}}:{}),...(actor?{participant:[{individual:actor}]}:{})});noteRefs.set(key(p.clinic,n.id),encounter)}
        const signedLines=[["Provider signature",n.providerSignature],...array(n.supervisorSignatures).map(s=>["Co-signature",s])].map(([label,s])=>s?label+": "+[s.name,s.at].filter(Boolean).join(" · "):"").filter(Boolean);
        const addenda=array(n.addenda).map(x=>"Addendum "+[x.reason,x.type,x.kind,x.signature?.name,x.signature?.at].filter(Boolean).join(" · ")+"\n"+str(x.text||x.body||x.note||"")+(x.supervisorSignature?"\nCo-signed: "+[x.supervisorSignature.name,x.supervisorSignature.at].filter(Boolean).join(" · "):""));
        const body=[b.identity?.patient||p.name,"DOB: "+str(b.identity?.dob||p.dob),"Source patient ID: "+p.id,"Encounter ID: "+n.id,"Date: "+str(b.date||n.date),"Provider: "+str(b.provider||n.provider),"Status: "+str(n.status),str(b.body||b.documentBody),...(array(b.medSnapshot).length?["Recorded medication snapshot:",...b.medSnapshot.map(m=>[m.name,m.strength,m.dose,m.route,m.frequency,m.status].filter(Boolean).join(" "))]:[]),...(array(b.medManagementRows).length?["Recorded medication management:",JSON.stringify(b.medManagementRows,null,2)]:[]),...signedLines,...addenda].join("\n\n");
        const path="clinical/"+id+"/note-"+(attachments.length+1)+".txt";add(path,body);attachments.push({clinic:p.clinic,patient:p.id,source_id:n.id,title:b.type||n.type||"Signed clinical note",category:"Signed encounter note",mime:"text/plain",path,size:enc.encode(body).length,date:b.date||n.date});
        if(!chartLinks.has(key(p.clinic,p.id)))chartLinks.set(key(p.clinic,p.id),[]);chartLinks.get(key(p.clinic,p.id)).push({path,title:(b.type||"Signed encounter")+" · "+str(b.date||n.date)});
        if(opts.fhir)docRef(p,"Signed clinical note",b.type||"Signed encounter",path,"text/plain",n.providerSignature?.at||b.date,encounter,{docStatus:n.status==="Pending review"||n.status==="Returned"?"preliminary":"final",identifier:identifier("note",n.id),...(actor?{author:[actor]}:{})});
      }
      if(opts.fhir){
        for(const r of linked("rxOrders",p)){if(!r.name)continue;const st=({"Draft":"draft","Cancelled":"cancelled","Discontinued":"stopped","Signed":"active","Signed • not sent":"active","Dispensed":"completed","Sent":"active"})[r.status]||"unknown";const dosage=[r.dose,r.route,r.frequency].filter(Boolean).join(" ");fhir("MedicationRequest",{identifier:identifier("rx-order",r.id),status:st,intent:"order",subject,note:[{text:"EdgeClinical local prescription status: "+str(r.status||"Not recorded")}],medicationCodeableConcept:codeText([r.name,r.strength].filter(Boolean).join(" ")),...(dateTime(r.date||r.createdAt)?{authoredOn:dateTime(r.date||r.createdAt)}:{}),...(dosage?{dosageInstruction:[{text:dosage}]}:{})})}
        for(const o of linked("orders",p)){if(!o.test)continue;const refs=[];for(const r of array(o.results)){const observations=[];for(const item of array(r.items)){if(!item.test||item.value==null||item.value==="")continue;observations.push({reference:fhir("Observation",{status:"unknown",subject,code:codeText(item.test),valueString:[str(item.value),str(item.units)].filter(Boolean).join(" "),...(date(r.reported)?{effectiveDateTime:date(r.reported)}:{})})})}if(observations.length||r.report)refs.push(fhir("DiagnosticReport",{status:"unknown",code:codeText(o.test),subject,...(date(r.reported)?{effectiveDateTime:date(r.reported)}:{}),...(observations.length?{result:observations}:{}),...(r.report?{conclusion:str(r.report)}:{})}))}}
        for(const r of linked("nurseNotes",p)){if(!r.medication||!dateTime(r.at||r.date))continue;fhir("MedicationAdministration",{identifier:identifier("nurse-note",r.id),status:"completed",subject,medicationCodeableConcept:codeText(r.medication),effectiveDateTime:dateTime(r.at||r.date),dosage:{text:[r.dose,r.route,r.site].filter(Boolean).join(" ")}})}
      }
      for(const d of array(p.docs)){
        const raw=dataUri(d.data);
        if(raw)fileFor(p,d.id,d.name,d.category||"Clinical document",raw.type,raw.data,{},d.date);
        else excluded.push({collection:"patients.docs",id:d.id,reason:"No embedded file bytes; reference retained in source/CSV when selected"});
      }
      // Signed forms: preserve body, responses, hash and signature in source;
      // also extract the exact filed bytes if present, with a readable receipt.
      for(const f of linked("signedForms",p)){
        if(f.file?.data){const a=dataUri(f.file.data);if(a)fileFor(p,f.id,f.title,f.category||"Signed form",a.type,a.data,{},f.signedAt);else excluded.push({collection:"signedForms",id:f.id,reason:"Unmapped file encoding; retained in source when selected"})}
        const receipt=[f.title,"Signed by: "+str(f.signerName),"Signed at: "+str(f.signedAt),"Hash: "+str(f.hash),str(f.body),f.responses?JSON.stringify(f.responses,null,2):""].join("\n\n");
        const path="clinical/"+id+"/form-"+(attachments.length+1)+".txt";add(path,receipt);attachments.push({clinic:p.clinic,patient:p.id,source_id:f.id,title:f.title,category:"Signed form receipt",mime:"text/plain",path,size:enc.encode(receipt).length,date:f.signedAt});
        if(!chartLinks.has(key(p.clinic,p.id)))chartLinks.set(key(p.clinic,p.id),[]);chartLinks.get(key(p.clinic,p.id)).push({path,title:f.title||"Signed form"});
        if(opts.fhir)docRef(p,"Signed form",f.title||"Signed form",path,"text/plain",f.signedAt,null,{docStatus:"final"});
      }
    }
    for(const s of scans){
      if(!selected.has(s.clinic))throw Error("Attachment clinic does not match the authorized export scope.");
      const i=pmap.get(key(s.clinic,s.patient)),p=i?pats[Number(i.slice(2))-1]:null;
      fileFor(p,s.id,s.name,s.category,s.type,s.data,s,s.at||s.date);
      if(!p&&s.patient!=="__inventory")excluded.push({collection:"scans",id:s.id,reason:"No matching patient; file included under practice attachments"});
    }
    if(opts.charts){
      const rows=[];
      for(const p of pats){const id=pmap.get(key(p.clinic,p.id)), links=chartLinks.get(key(p.clinic,p.id))||[],path="charts/"+id+".html";
        const blocks=[["Patient demographics",{name:p.name,dob:p.dob,sourceId:p.id,clinic:p.clinic,phone:p.phone,email:p.email}],["Registration",p.registration],["Diagnoses",p.dx],["Resolved or inactive diagnoses",array(p.dxPast)],["Allergies",p.allergies],["History",p.clinicalHistory],["Intake questionnaires",p.intakes],["Medications",array(p.medications).filter(x=>!x.removedWithNote)],["Prescription orders",linked("rxOrders",p)],["Vitals",shownVitals(p)],["Vaccinations",array(p.vaccines).filter(x=>!x.removedWithNote)],["Screening results",array(p.screenings).filter(x=>!x.removedWithNote)],["Nurse injection records",linked("nurseNotes",p)],["Communication notes",linked("commNotes",p)],["Chart flags",linked("chartFlags",p)],["Diagnostic orders and results",linked("orders",p)],["Appointments",linked("appointments",p)],["Billing records",{charges:linked("patientCharges",p),payments:linked("patientPayments",p),credits:linked("patientCredits",p),claims:linked("claims",p)}]];
        add(path,'<!doctype html><html lang="en"><meta charset="utf-8"><meta name="referrer" content="no-referrer"><title>Patient record</title><style>body{font:15px system-ui;max-width:970px;margin:35px auto;padding:0 20px;color:#172e40}pre{white-space:pre-wrap;overflow-wrap:anywhere;border:1px solid #ccd4db;padding:10px}h2{border-bottom:1px solid #ccd4db}a{color:#1e557a}</style><h1>'+html(p.name)+'</h1><p>Migration copy · '+html(p.id)+' · DOB '+html(p.dob)+'</p><h2>Signed notes and attachments</h2><ul>'+links.map(l=>'<li><a href="../'+html(l.path)+'">'+html(l.title)+'</a></li>').join("")+'</ul>'+blocks.map(([title,body])=>'<h2>'+html(title)+'</h2><pre>'+html(typeof body==="object"?JSON.stringify(body,null,2):body)+'</pre>').join("")+'</html>');
        rows.push({id,source_id:p.id,name:p.name,dob:p.dob,clinic:p.clinic,path});
      }
      add("charts/index.html",'<!doctype html><html lang="en"><meta charset="utf-8"><title>Patient records index</title><h1>Patient records index</h1><p>Local migration archive. Store securely.</p><ul>'+rows.map(r=>'<li><a href="'+r.id+'.html">'+html(r.name)+' · '+html(r.dob)+' · '+html(r.source_id)+'</a></li>').join("")+'</ul></html>');
    }
    for(const [k,rows] of Object.entries(data))counts[k]=rows.length;
    if(opts.source)json("source/records.json",data);
    if(opts.csv){
      const patientMap=pats.map(p=>({fhir_id:pmap.get(key(p.clinic,p.id)),external_id:p.id,clinic:p.clinic,name:p.name,dob:p.dob,sex:p.sex,phone:p.phone,email:p.email,address:p.address||JSON.stringify(p.addr||{})}));
      add("csv/patient-index.csv",csv(patientMap,["fhir_id","external_id","clinic","name","dob","sex","phone","email","address"]));
      for(const [name,rows] of Object.entries(data))add("csv/"+name+".csv",table(rows));
      for(const field of ["medications","vitalsLog","vaccines","screenings","intakes"]){const rows=pats.flatMap(p=>(field==="vitalsLog"?shownVitals(p):array(p[field])).map(x=>({...x,clinic:p.clinic,patient:p.id})));add("csv/patient-"+field+".csv",table(rows))}
    }
    if(opts.fhir)for(const [name,rows] of Object.entries(resources))add("fhir/"+name+".ndjson",rows.map(r=>JSON.stringify(r)).join("\n")+"\n");
    add("attachments/index.csv",csv(attachments,["clinic","patient","source_id","title","category","mime","path","size","date","hash","by","source","ref"]));
    if(opts.source)json("source/attachment-index.json",attachments);
    const manifest={format:"edgeclinical-migration-package",version:1,mode,exportedAt,scope:clinicRows.map(c=>({id:c.id,name:c.name})),sourceCounts:counts,fhirVersion:opts.fhir?"4.0.1":null,fhirCounts:Object.fromEntries(Object.entries(resources).map(([k,v])=>[k,v.length])),scanInputCount:scans.length,attachmentCount:attachments.length,signedNoteFiles:attachments.filter(a=>a.category==="Signed encounter note").length,draftOrMaskedNotes:data.notes.filter(n=>!locked(n)||n.masked).length,unmappedPatientReferences:dropped,unmappedDocuments:excluded,notIncluded:["Authentication accounts and passwords","Organization-wide access/configuration and provider credentials","Independent vendor-held records and system-level backup collections","Original import archives (use native backup separately)","Audit logs and other security/operational data outside selected collections"],files:[...files].map(([path,b])=>({path,bytes:b.length}))};
    json("manifest.json",manifest);
    add("README.txt",["EdgeClinical migration package — "+mode,"Exported: "+exportedAt,"Contains protected health information. This ZIP is NOT encrypted. Transfer only through an approved secure channel.","No single format is accepted by every EHR. FHIR R4 NDJSON is a standards-based clinical subset, not a live $export API or a certification. Each file contains one FHIR resource type, one resource per line. DocumentReference attachment URLs are relative to the archive root. Review the manifest for missing mappings; confirm accepted formats with the receiving vendor.","CSV tables contain stable clinic/patient/source IDs, nested values as JSON and formula-safe prefixes where needed. Exact values and additional records are in source/records.json when included. Do not treat a spreadsheet as the authoritative clinical record.","Signed notes use stored frozen text and recorded signature attribution. Source JSON retains exact records, including drafts and masked notes, in their original states; they must not be mistaken for finalized clinical documents. HTML chart copies are readable summaries, not a print-faithful rendering or legal authentication of signatures. Original scanned files retain their bytes.","FHIR-only mode intentionally excludes native records and billing tables; universal mode includes all generated representations. Verify patient, note, document, billing and other counts at the destination. Complete native backup and separately held vendor information may be needed.","No data is sent to a destination by this export."].join("\n\n"));
    return {files,manifest};
  }
  // ZIP32, stored (no compression), CRC32; browser-generated local Blob.
  // This avoids external code, background uploads or arbitrary filenames.
  const CRC=Uint32Array.from({length:256},(_,i)=>{let c=i;for(let j=0;j<8;j++)c=(c&1)?0xedb88320^(c>>>1):c>>>1;return c>>>0});
  const crc=b=>{let c=0xffffffff;for(const x of b)c=CRC[(c^x)&255]^(c>>>8);return (c^0xffffffff)>>>0};
  function zip(files){
    if(files.size>65535)throw Error("Too many archive files for a single ZIP. Export a smaller authorized scope.");
    let offset=0,centralSize=0;const parts=[],central=[];
    const header=(size)=>{const b=new Uint8Array(size);return [b,new DataView(b.buffer)]};
    for(const [path,b] of files){
      const name=enc.encode(path),sum=crc(b),[local,l]=header(30),[entry,e]=header(46);
      if(offset+b.length+30+name.length>=0xffffffff)throw Error("Package exceeds ZIP limit.");
      l.setUint32(0,0x04034b50,true);l.setUint16(4,20,true);l.setUint16(6,0x800,true);l.setUint16(12,0x21,true);l.setUint32(14,sum,true);l.setUint32(18,b.length,true);l.setUint32(22,b.length,true);l.setUint16(26,name.length,true);
      e.setUint32(0,0x02014b50,true);e.setUint16(4,20,true);e.setUint16(6,20,true);e.setUint16(8,0x800,true);e.setUint16(14,0x21,true);e.setUint32(16,sum,true);e.setUint32(20,b.length,true);e.setUint32(24,b.length,true);e.setUint16(28,name.length,true);e.setUint32(42,offset,true);
      parts.push(local,name,b);central.push(entry,name);offset+=local.length+name.length+b.length;centralSize+=entry.length+name.length;
    }
    const [end,z]=header(22);z.setUint32(0,0x06054b50,true);z.setUint16(8,files.size,true);z.setUint16(10,files.size,true);z.setUint32(12,centralSize,true);z.setUint32(16,offset,true);
    return new Blob([...parts,...central,end],{type:"application/zip"});
  }
  return {build,zip,csv};
});
