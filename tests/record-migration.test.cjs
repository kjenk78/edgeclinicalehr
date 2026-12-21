const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const crypto=require('node:crypto');
const path=require('node:path');
const read=p=>fs.readFileSync(path.join(__dirname,'..',p),'utf8');
const workspace=read('dist/workspace.html'),server=read('server.mjs'),api=read('lib/api.mjs');
const clone=x=>JSON.parse(JSON.stringify(x));
function client(){
 const ctx=vm.createContext({TextEncoder,TextDecoder,Blob,Buffer,btoa,atob,Date,console,crypto,window:{EDGE_REAL:true},canMigrateRecords:()=>true,scoped:()=>ctx.db.patients,clinicId:'c1',db:{patients:[]},uid:()=>crypto.randomUUID(),today:()=>'2026-12-21',validDate:x=>/^\d{4}-\d{2}-\d{2}$/.test(x),role:'Administrator',toast:m=>ctx.messages.push(m),messages:[],close:()=>{},render:()=>{},$:()=>null,modal:()=>{}});
 let helpers=workspace.slice(workspace.indexOf('let migrationStage=null'),workspace.indexOf('function normalizeRecords()'));
 let parser=workspace.slice(workspace.indexOf('function parseRoster('),workspace.indexOf('async function previewRecordImport('));
 vm.runInContext(helpers+'\n'+parser,ctx);
 return ctx;
}
test('larger CSV and FHIR limits are aligned with picker; 5 MB CSV imports and duplicates are skipped',()=>{
 const c=client();
 assert.equal(vm.runInContext('migrationMaxBytes("roster.CSV")',c),100*1024*1024);
 assert.equal(vm.runInContext('migrationMaxBytes("backup.json")',c),200*1024*1024);
 const csv='name,dob,address\n'+Array.from({length:2100},(_,i)=>'Fictional '+i+',2001-01-01,'+'x'.repeat(2400)).join('\n');
 assert.ok(Buffer.byteLength(csv)>4*1024*1024);
 c.db.patients=[{id:'existing',name:'Fictional 0',dob:'2001-01-01'}];
 let staged=c.importStage(csv,'roster.csv','Old EHR');
 assert.equal(staged.count,2099);assert.equal(staged.issues.length,1);assert.ok(staged.raw===csv);
 assert.equal(staged.patients[0].portalAccess.status,'No access');
 assert.throws(()=>c.parseRoster('name,dob\n'+Array.from({length:10001},(_,i)=>'Patient '+i+',2001-01-01').join('\n')),/10,000/);
});
test('FHIR file over 4 MB retains oversized embedded document in original archive, not oversized patient record',()=>{
 const c=client();
 const file=JSON.stringify({resourceType:'Bundle',entry:[
 {resource:{resourceType:'Patient',id:'p1',name:[{text:'Synthetic Patient'}],birthDate:'2001-01-01'}},
 ...Array.from({length:5},()=>({resource:{resourceType:'DocumentReference',subject:{reference:'Patient/p1'},content:[{attachment:{contentType:'application/pdf',data:'A'.repeat(1200000)}}]}}))
 ]});
 assert.ok(file.length>4*1024*1024);
 let staged=c.importStage(file,'source.json','Old EHR');
 assert.equal(staged.count,1);assert.equal(staged.patients[0].docs.length,0);assert.equal(staged.issues.length,5);
 assert.equal(staged.raw,file);
});
test('patient batches stay below count and encoded byte budget',()=>{
 const c=client(),rows=Array.from({length:800},(_,i)=>({id:String(i),text:'é'.repeat(25000)}));
 let batches=c.migrationPatientBatches(rows);
 assert.equal(batches.flat().length,rows.length);assert.ok(batches.length>1);
 for(let b of batches){assert.ok(b.length<=200);assert.ok(Buffer.byteLength(JSON.stringify({upserts:b.map(item=>({coll:'patients',item}))}))<4*1024*1024)}
});
function backend(){
 const data=new Map(),commits=[];
 const store={get:async(c,id)=>clone(data.get(c+'/'+id)??null),commit:async writes=>{for(let w of writes)if(w.createOnly&&data.has(w.coll+'/'+w.id))throw Error('already exists');commits.push(clone(writes));for(let w of writes)data.set(w.coll+'/'+w.id,Object.fromEntries(Object.entries(w.fields).map(([k,v])=>[k,String(v)])));}};
 const ctx=vm.createContext({Buffer,store,HttpError:class extends Error{constructor(status,msg){super(msg);this.status=status}},Date});
 vm.runInContext(read('lib/migration-source.mjs').replace(/^import .*;$/gm,'').replace('export async function','async function'),ctx);
 return {data,commits,call:ctx.migrationSourceApi};
}
test('large source round trip in bounded private batches; denies staff, wrong clinic, malformed and incomplete access',async()=>{
 const b=backend(),admin={kind:'admin',uid:'test-admin'},staff={kind:'staff',uid:'staff'},id='a1',clinic='c1',raw=('fictional café 😀\n').repeat(280000),bytes=Buffer.from(raw),part=512*1024,total=Math.ceil(bytes.length/part);
 assert.ok(bytes.length>4*1024*1024);
 const a={id,clinic,sourceBytes:bytes.length,sourceParts:total,uploadedParts:0,state:'Uploading source'};
 b.data.set('records/migrationArchives__'+id,{coll:'migrationArchives',clinic,data:JSON.stringify(a)});
 const params=new URLSearchParams({id,clinic,start:'0'});
 await assert.rejects(b.call(staff,'GET',params),e=>e.status===403);
 await assert.rejects(b.call(admin,'GET',params),e=>e.status===409);
 await assert.rejects(b.call(admin,'GET',new URLSearchParams({id,clinic:'c2',start:'0'})),e=>e.status===404);
 await assert.rejects(b.call(admin,'POST',params,{id,clinic,start:0,parts:['AAAA']}),e=>e.status===409);
 for(let i=0;i<total;i+=8){let parts=[];for(let j=i;j<Math.min(i+8,total);j++)parts.push(bytes.subarray(j*part,(j+1)*part).toString('base64'));const r=await b.call(admin,'POST',params,{id,clinic,start:i,parts});assert.equal(r.archive.uploadedParts,Math.min(total,i+8))}
 const whole=[];
 for(let i=0;i<total;i+=8){params.set('start',String(i));let {parts}=await b.call(admin,'GET',params);for(let v of parts)whole.push(Buffer.from(v,'base64'))}
 assert.equal(Buffer.concat(whole).toString(),raw);
 assert.ok(b.commits.every(w=>w.length<=9));
 assert.ok([...b.data.keys()].filter(x=>x.startsWith('migrationSourceParts/')).length===total);
 assert.match(api,/d.coll === "migrationArchives" && me.kind !== "admin"/);
 assert.match(server,/path === "\/api\/migration\/source"/);
});
test('live import confirms all batches and preserves a truthful partial archive on failure',async()=>{
 for(let fail of [false,true]){
  const c=client(),db=new Map(),events=[];
  c.window.EdgeSync={flushConfirmed:async()=>events.push('flushed'),accept:(coll,item)=>db.set(coll+'/'+item.id,clone(item))};
  c.EdgeAuth={api:async(url,opts)=>{let body=JSON.parse(opts.body);if(url==='/api/migration/source'){let a=clone(db.get('migrationArchives/'+body.id));a.uploadedParts+=body.parts.length;return {archive:a}}
   let patients=body.upserts.filter(x=>x.coll==='patients');if(fail&&patients.some(p=>p.item.id==='300'))throw Error('synthetic failure');
   events.push(clone(body.upserts));return {saved:body.upserts.length};}};
  const patients=Array.from({length:400},(_,i)=>({id:String(i),clinic:'c1'})),m={clinic:'c1',source:'Previous EHR',filename:'roster.csv',kind:'csv',raw:'Fictional data\n'.repeat(400000)};
  await c.commitLiveMigration(m,{patients,issues:[]});
  const archive=[...db.values()].find(x=>x.sourceParts);
  assert.equal(archive.state,fail?'Importing patients':'Completed');
  assert.equal(archive.added,fail?200:400);
  assert.equal([...db.keys()].filter(k=>k.startsWith('patients/')).length,fail?200:400);
  assert.match(c.messages.at(-1),fail?/Some batches may already be saved/:/Migration saved: 400/);
 }
});
test('archive download reconstructs UTF-8 across chunk boundaries and refuses an incomplete upload',async()=>{
 const c=client(),source='a'.repeat(512*1024-1)+'😀 café',bytes=Buffer.from(source),chunks=[bytes.subarray(0,512*1024),bytes.subarray(512*1024)];
 c.EdgeAuth={api:async()=>({parts:chunks.map(b=>b.toString('base64'))})};
 const a={clinic:'c1',id:'archive',sourceParts:2,uploadedParts:2,sourceBytes:bytes.length};
 assert.equal(await c.migrationArchiveData(a),source);
 await assert.rejects(c.migrationArchiveData({...a,uploadedParts:1}),/incomplete/);
});
test('full backup can still export unrelated charts when an earlier archive source upload is incomplete',async()=>{
 const c=client(),a={id:'a',sourceParts:10,uploadedParts:8,sourceBytes:99999,added:0,state:'Uploading source'};
 const backup={data:{migrationArchives:[a],patients:[{id:'untouched'}]}};
 await c.hydrateMigrationBackup(backup);
 assert.equal(a.sourceIncomplete,true);assert.equal(a.sourceParts,undefined);assert.equal(backup.data.patients[0].id,'untouched');
});
