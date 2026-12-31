import test from "node:test";
import assert from "node:assert/strict";
import A from "../dist/aesthetic-record.cjs";
import IV from "../dist/iv-record.cjs";
import {guardAesthetic,guardIV} from "../lib/procedure-records.mjs";
import {procedureWorkspace} from "../lib/procedure-workspace.mjs";
import fs from "node:fs";
const record=(kind="Neurotoxin")=>({id:"p",kind,name:"Synthetic product",lot:"L1",expiry:"2030-06-01",reconstitution:"",administered:"3.5",waste:"0",inventoryRef:""});
const map=(product="p")=>({id:"mark1",product,view:"Front",x:40,y:45,site:"Recorded location",amount:"3.5"});
const aes=()=>({...A.empty(),visit:"Treatment",consent:"Confirmed documented",products:[record()],points:[map()]});
const note=r=>({type:A.TYPE,brief:true,clinic:"c",patient:"patient",aesthetics:r,status:"Draft"});
test("stock diagram suggests anatomical region and patient side, not treatment guidance",()=>{
 const loc=(view,x,y)=>A.siteAt(view,x/2.8,y/3.4);
 assert.equal(loc("Front",100,60),"Right forehead");
 assert.equal(loc("Front",180,60),"Left forehead");
 assert.equal(loc("Front",140,102),"Glabella");
 assert.equal(loc("Front",140,160),"Nose");
 assert.equal(loc("Front",96,167),"Right cheek");
 assert.equal(loc("Front",185,167),"Left cheek");
 assert.equal(loc("Front",140,242),"Chin");
 assert.equal(loc("Front",52,142),"Right ear");
 assert.equal(loc("Front",228,142),"Left ear");
 assert.equal(loc("Front",15,15),"");
 assert.equal(loc("Patient right",172,158),"Right cheek");
 assert.equal(loc("Patient left",108,158),"Left cheek");
 assert.equal(loc("Patient left",8,8),"");
 assert.equal(A.siteAt("Front",101,50),"");assert.equal(A.siteAt("Front",NaN,50),"");
 assert.equal(A.siteAt("Unknown",40,40),"");
 const r=aes();r.points[0].siteSource="diagram";assert.equal(A.validate(r,true),"");
 r.points[0].siteSource="unknown";assert.match(A.validate(r,false),/injection site/);
});
test("documentation templates are draft location placeholders without doses or completed care",()=>{
 const toxin=A.templates("Neurotoxin"),filler=A.templates("Dermal filler");
 assert.deepEqual(toxin.slice(0,3).map(x=>x.marks.length),[5,10,6]);
 assert.equal(new Set([...toxin[0].marks,...toxin[1].marks].map(m=>m.key)).size,10,"combined pattern does not duplicate glabellar markers");
 for(const t of [...toxin,...filler])for(const m of t.marks){assert.ok(m.site);assert.ok(m.x>=0&&m.x<=100&&m.y>=0&&m.y<=100);assert.equal(m.amount,undefined)}
 const r=aes();r.points.push({...map(),id:"draft",site:"Unconfirmed documentation placeholder",amount:"1",templatePending:true,templateKey:"test",siteSource:"template"});
 assert.equal(A.validate(r,false),"");assert.match(A.validate(r,true),/confirm or remove/i);
 assert.equal(A.totals(r,"p"),3.5);assert.doesNotMatch(A.sections(r).OBJECTIVE,/Unconfirmed documentation placeholder/);
 r.points[1].templatePending=false;assert.equal(A.totals(r,"p"),4.5);assert.match(A.validate(r,true),/mapped site amounts/i);assert.match(A.sections(r).OBJECTIVE,/Unconfirmed documentation placeholder/);
});
test("Aesthetics supports mixed treatments and validates quantities separately",()=>{
 const r=aes();r.products.push({...record("Dermal filler"),id:"f",administered:"0.4"});r.points.push({...map("f"),id:"mark2",amount:"0.4"});
 assert.equal(A.validate(r,true),"");assert.equal(A.totals(r,"p"),3.5);assert.equal(A.totals(r,"f"),.4);assert.match(A.sections(r).OBJECTIVE,/3.5 units/);assert.match(A.sections(r).OBJECTIVE,/0.4 mL/);
 r.points[1].amount="0.5";assert.match(A.validate(r,true),/Mapped site amounts/);
 r.points[1].amount="-1";assert.match(A.validate(r,false),/Check injection/);
});
test("Aesthetics consultation omits absent fields, procedure requires actual details, photo consent enforced",()=>{
 const r=A.empty();r.visit="Consultation";assert.equal(A.validate(r,true),"");assert.equal(A.sections(r).OBJECTIVE,"");assert.equal(A.sections(r).PLAN,"");
 r.visit="Treatment";assert.match(A.validate(r,true),/at least one/);
 const p=aes();p.photos.Front={data:"data:image/jpeg;base64,AAAA",caption:"actual"};assert.match(A.validate(p,true),/photo consent/i);p.photoConsent="Confirmed documented";assert.equal(A.validate(p,true),"");
 p.photos.Front.data="data:image/svg+xml,<svg/>";assert.match(A.validate(p,false),/photograph/);
});
test("Aesthetics signed snapshot cannot be altered; cross-clinic inventory rejected",async()=>{
 const n=note(aes());await guardAesthetic(n,null,async()=>null);
 n.status="Signed";n.signedBody={body:"record",aesthetics:structuredClone(n.aesthetics)};await guardAesthetic(n,null,async()=>null);
 const modified=structuredClone(n);modified.aesthetics.products[0].administered="12";await assert.rejects(guardAesthetic(modified,n,async()=>null),/read-only/);
 const missing=structuredClone(n);delete missing.signedBody.aesthetics;await assert.rejects(guardAesthetic(missing,null,async()=>null),/snapshot/);
 const x=note(aes());x.aesthetics.products[0].inventoryRef="lot2";await assert.rejects(guardAesthetic(x,null,async()=>({clinic:"another",item:{item:"i"}})),/does not match/);
});
const infusion=()=>({...IV.blank(),type:"IV therapy",indication:"Synthetic chart-only example",orderRef:"Existing provider order ID",consent:"Confirmed documented",outcome:"Completed",fluid:"Recorded solution",orderedVolume:"Recorded volume",orderedRate:"Recorded rate",actualVolume:"Recorded amount",actualRate:"Recorded rate",access:"Peripheral",site:"Documented site",preAssessment:"Recorded findings",postAssessment:"Recorded findings",startDate:"2026-12-30",endDate:"2026-12-30",start:"10:00",end:"11:00",additives:[{name:"NAD+",orderedDose:"Documented dose",administeredDose:"Documented actual amount",route:"As ordered",lot:"Lot",expiry:"2030-01-01",notes:""}],monitoring:[{date:"2026-12-30",time:"10:30",vitals:"Documented vital signs",observations:"Observed response"}]});
const nurse={id:"rn",role:"Nurse",name:"Fictional RN"},doc={id:"doc",role:"Clinician",name:"Fictional Provider"},ma={id:"ma",role:"Front desk",name:"Fictional Assistant"};
const read=async(coll,id)=>coll==="patients"&&id==="patient"?{clinic:"c",item:{id}}:coll==="staff"&&[nurse,doc,ma].find(x=>x.id===id)?{clinic:"c",item:[nurse,doc,ma].find(x=>x.id===id)}:null;
const user=u=>({kind:"staff",recordId:u.id,role:u.role,clinic:"c"});
const ivnote=()=>({id:"iv-1",clinic:"c",patient:"patient",date:"2026-12-30",ivTherapy:{...infusion(),attested:true,orderingProviderId:"doc"},cosign:{status:"fake"},nurseName:"Forged identity"});
test("IV additive documentation includes NAD+ without defaults or treatment instructions",()=>{
 assert.equal(IV.validate(infusion()),"");assert.match(IV.lines(infusion()).flat(2).join(" "),/NAD\+/);
 const r=infusion();r.end="09:00";assert.match(IV.validate(r),/chronological/);r.end="11:00";r.additives[0].administeredDose="";assert.match(IV.validate(r),/actual additive dose/);
 const stopped=infusion();stopped.outcome="Not started";assert.match(IV.validate(stopped),/No infusion times/);
});
test("IV stamps actual staff, routes nursing signature, rejects MA/admin and edits, allows assigned provider co-sign",async()=>{
 const n=ivnote();await assert.rejects(guardIV(structuredClone(n),null,user(ma),read,"now"),/authorized nursing/);await assert.rejects(guardIV(structuredClone(n),null,{kind:"admin"},read,"now"),/authorized nursing/);
 await guardIV(n,null,user(nurse),read,"2026-12-30T18:00:00Z");assert.equal(n.nurseName,nurse.name);assert.equal(n.cosign.providerId,doc.id);assert.equal(n.cosign.status,"Pending");
 const tamper=structuredClone(n);tamper.ivTherapy.fluid="tampered";await assert.rejects(guardIV(tamper,n,user(nurse),read,"now"),/read-only/);
 const reviewed=structuredClone(n);reviewed.cosign.status="Co-signed";await assert.rejects(guardIV(structuredClone(reviewed),n,user(nurse),read,"now"),/only the assigned provider/);
 await guardIV(reviewed,n,user(doc),read,"now");assert.equal(reviewed.cosign.status,"Co-signed");assert.equal(reviewed.cosign.byName,doc.name);
});
test("an administrator signs and co-signs IV notes only as their own linked clinician record",async()=>{
 const admin={kind:"admin",uid:"a"},linked={...doc,clinic:"c"};
 const own=ivnote();await guardIV(own,null,admin,read,"now",linked);assert.deepEqual([own.nurseId,own.nurseName,own.ivTherapy.authorRole,own.cosign.status],["doc",doc.name,"Clinician","Not requested"]);
 for(const bad of [{...linked,clinic:"other"},{...linked,access:{status:"Suspended"}},{...ma,clinic:"c"},{...nurse,clinic:"c"}])await assert.rejects(guardIV(ivnote(),null,admin,read,"now",bad),/authorized nursing/);
 const n=ivnote();await guardIV(n,null,user(nurse),read,"now");const r=structuredClone(n);r.cosign.status="Co-signed";
 await assert.rejects(guardIV(structuredClone(r),n,admin,read,"now",{...linked,id:"doc2"}),/only the assigned provider/);await guardIV(r,n,admin,read,"now",linked);assert.equal(r.cosign.by,"doc");
 // A staff login can't borrow someone else's record.
 await assert.rejects(guardIV(ivnote(),null,user(ma),read,"now",linked),/authorized nursing/);
});
test("Real workspace integration anchors are exact and include capture, signing, freeze, map, nursing list",()=>{
 const s=fs.readFileSync(new URL("../dist/workspace.html",import.meta.url),"utf8"),raw=s.slice(s.lastIndexOf("<script>")+8),t=procedureWorkspace(raw);
 for(const p of ["EdgeAesthetics.capture","EdgeAesthetics.composer","EdgeAesthetics.validate","EdgeAesthetics.print","aesthetics:clone(n.aesthetics)","EdgeIV.view(n)","EdgeIV?.chartButton"])assert.ok(t.includes(p),p);
 assert.throws(()=>procedureWorkspace("invalid"),/anchor changed/);
});
