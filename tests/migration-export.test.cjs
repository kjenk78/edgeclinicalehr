const {test}=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path"),cp=require("node:child_process");
const E=require("../dist/edge-migration-export.js");
const clinic="c1",other="c2";
const p={id:"p-a",clinic,name:"=Fictional <script>alert(1)</script>",dob:"1980-01-01",dx:[["E11.9","Type 2 diabetes"]],allergies:"Penicillin",medications:[{id:"med",name:"Metformin",strength:"500 mg",status:"Active"}],vitalsLog:[{date:"2026-01-01",values:{weight:180,bmi:27}}],vaccines:[{name:"Influenza",status:"Administered",date:"2026-01-01"}],docs:[{id:"legacy-doc",name:"Legacy",category:"Medical Records",data:"data:text/plain;base64,"+Buffer.from("Fictional legacy attachment").toString("base64")}]};
const n={id:"n1",clinic,patient:p.id,status:"Signed",providerSignature:{name:"Fictional clinician",at:"2026-01-01T10:00:00Z"},signedBody:{body:"Frozen narrative",date:"2026-01-01",provider:"Fictional clinician",type:"Follow-up"},addenda:[{id:"a1",reason:"Correction",text:"Fictional correction",signature:{name:"Fictional clinician",at:"2026-01-02T10:00:00Z"}}]};
const scan={id:"scan1",clinic,patient:p.id,name:"Fictional attachment",type:"application/pdf",category:"Medical Records",data:Buffer.from("%PDF-1.4\nFictional\n%%EOF").toString("base64")};
const db={clinics:[{id:clinic,name:"First fictional clinic"},{id:other,name:"Other fictional clinic"}],patients:[p,{...p,clinic:other,name:"OTHER-CLINIC"}],notes:[n,{...n,id:"draft1",status:"Draft",signedBody:null,providerSignature:null,history:"DRAFT-CONTENT"},{...n,id:"masked1",masked:{reason:"HIDDEN-CONTENT"}}],claims:[{id:"claim1",clinic,patient:p.id,cpt:"99213",charge:100}],patientCharges:[{id:"charge1",clinic,patient:p.id,amount:10000}],patientPayments:[{id:"pay1",clinic,patient:p.id,amount:2000}],orders:[{id:"order1",clinic,patient:p.id,test:"Lab test",results:[{reported:"2026-01-01",items:[{test:"Fictional result",value:"10",units:"mg/dL"}]}]}],rxOrders:[{id:"rx1",clinic,patient:p.id,name:"Metformin",status:"Draft"}],nurseNotes:[{id:"nn1",clinic,patient:p.id,medication:"B12",dose:"1000 mcg",at:"2026-01-01T10:00:00Z"}],staff:[{id:"staff",clinic,password:"SECRET-NOT-FOR-MIGRATION"}],migrationArchives:[{id:"archive",clinic,raw:"ARCHIVE-NOT-INCLUDED"}]};
const text=(pack,file)=>Buffer.from(pack.files.get(file)).toString();
test("universal package is scoped, counted, linked and keeps source data plus interoperable subsets",async()=>{
 const x=E.build({db,clinics:[clinic],scans:[scan]});
 assert.equal(x.manifest.sourceCounts.patients,1);assert.equal(x.manifest.sourceCounts.notes,3);assert.equal(x.manifest.sourceCounts.claims,1);assert.equal(x.manifest.scanInputCount,1);
 const source=JSON.parse(text(x,"source/records.json"));assert.deepEqual(source.patients,[p]);assert.equal(source.notes.length,3);assert.equal(source.patientPayments[0].amount,2000);assert.equal(source.staff,undefined);assert.equal(source.migrationArchives,undefined);
 const fhir=Object.fromEntries([...x.files.keys()].filter(k=>k.startsWith("fhir/")).map(k=>[k,text(x,k).trim().split("\n").map(JSON.parse)]));
 const resources=Object.values(fhir).flat(),refs=new Set(resources.map(r=>r.resourceType+"/"+r.id));
 for(const [file,rows] of Object.entries(fhir))for(const row of rows){assert.equal(file,"fhir/"+row.resourceType+".ndjson");assert.match(row.id,/^[A-Za-z0-9.-]{1,64}$/);for(const m of JSON.stringify(row).matchAll(/"reference":"([^"]+)"/g))assert.ok(refs.has(m[1]),"Missing "+m[1]);if(row.resourceType==="DocumentReference")for(const c of row.content)assert.ok(x.files.has(c.attachment.url))}
 assert.ok(resources.some(r=>r.resourceType==="MedicationStatement"));assert.ok(resources.some(r=>r.resourceType==="DiagnosticReport"));assert.equal(fhir["fhir/Encounter.ndjson"].length,1);
 const files=[...x.files.entries()].map(([k,v])=>[k,Buffer.from(v).toString()]);
 assert.ok(!files.some(([k,v])=>v.includes("OTHER-CLINIC")||v.includes("SECRET-NOT-FOR-MIGRATION")||v.includes("ARCHIVE-NOT-INCLUDED")));
 const doc=files.find(([k])=>k.startsWith("clinical/")&&k.includes("note-"))[1];assert.match(doc,/Frozen narrative/);assert.match(doc,/Fictional correction/);assert.match(doc,/2026-01-02T10:00:00Z/);assert.doesNotMatch(doc,/DRAFT-CONTENT|HIDDEN-CONTENT/);
 assert.match(text(x,"charts/p-1.html"),/&lt;script&gt;/);assert.doesNotMatch(text(x,"charts/p-1.html"),/<script>/);assert.match(text(x,"csv/patient-index.csv"),/"'=Fictional/);
 const file=[...x.files.entries()].find(([k])=>k.endsWith(".pdf"));assert.equal(Buffer.from(file[1]).toString("base64"),scan.data);
 const temp=fs.mkdtempSync(path.join(os.tmpdir(),"migration-test-"));try{const zip=path.join(temp,"migration.zip");fs.writeFileSync(zip,Buffer.from(await E.zip(x.files).arrayBuffer()));const z=cp.spawnSync("python3",["-c","import zipfile,sys; z=zipfile.ZipFile(sys.argv[1]); assert z.testzip() is None; assert 'manifest.json' in z.namelist(); assert 'fhir/Patient.ndjson' in z.namelist()",zip]);assert.equal(z.status,0,z.stderr?.toString())}finally{fs.rmSync(temp,{recursive:true,force:true})}
});
test("FHIR-only and CSV-only packages have distinct content; all-clinic identities remain unique",()=>{
 const f=E.build({db,clinics:[clinic],scans:[scan],mode:"fhir"});assert.ok(f.files.has("fhir/Patient.ndjson"));assert.ok(!f.files.has("source/records.json"));assert.ok(!f.files.has("csv/patients.csv"));
 const c=E.build({db,clinics:[clinic],scans:[scan],mode:"csv"});assert.ok(c.files.has("csv/patients.csv"));assert.ok(c.files.has("source/records.json"));assert.ok(!c.files.has("fhir/Patient.ndjson"));
 const all=E.build({db,clinics:[clinic,other]});const rows=text(all,"fhir/Patient.ndjson").trim().split("\n").map(JSON.parse);assert.equal(rows.length,2);assert.notEqual(rows[0].id,rows[1].id);assert.notEqual(rows[0].managingOrganization.reference,rows[1].managingOrganization.reference);
});
test("incomplete or out-of-scope attachments and duplicate patients fail closed",()=>{
 assert.throws(()=>E.build({db,clinics:[clinic],scans:[{...scan,clinic:other}]}),/scope/);
 assert.throws(()=>E.build({db,clinics:[clinic],scans:[{...scan,data:"bad?"}]}),/attachment/);
 assert.throws(()=>E.build({db:{...db,patients:[p,p]},clinics:[clinic]}),/Duplicate/);
});

test("the export picker labels the universal format and scan pagination refuses an incomplete archive",async()=>{
 const vm=require("node:vm"),src=fs.readFileSync(path.join(__dirname,"../dist/workspace.html"),"utf8");
 const i=src.indexOf("async function fetchScansForBackup("),j=src.indexOf("async function restoreScans(",i);
 let calls=0;
 const ctx=vm.createContext({window:{EDGE_REAL:true,EdgeAuth:{api:async()=>++calls===1?{total:2,docs:[scan],next:"cursor-a"}:{total:2,docs:[],next:""}}},clinicId:clinic,toast:()=>{},encodeURIComponent,Set,Number,Math,Infinity});
 vm.runInContext(src.slice(i,j),ctx);
 await assert.rejects(ctx.fetchScansForBackup("clinic"),/could not be included/);
 calls=0;ctx.window.EdgeAuth.api=async()=>++calls===1?{total:2,docs:[scan],next:"cursor-a"}:{total:2,docs:[{...scan,id:"scan2"}],next:""};
 assert.equal((await ctx.fetchScansForBackup("clinic")).length,2);
 assert.match(src,/Universal migration format — current clinic \(ZIP · recommended\)/);
 assert.match(src,/Universal migration format — all clinics \(ZIP\)/);
 assert.match(src,/await window.EdgeSync.flushConfirmed\(\)/);
 assert.match(src,/if\(session.me\?\.kind!=="admin"/);
});
