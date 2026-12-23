import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import crypto from 'node:crypto';
test("HTTP scanner routes authenticate, save, filter and download a fictional document",async t=>{
 const port=18978,base='http://127.0.0.1:'+port;
 const child=spawn(process.execPath,['server.mjs'],{env:{...process.env,EDGE_SCAN_INSTALLER_SHA256:'',EDGE_SCAN_STORE_PRODUCT_ID:'9ABCDE123456',EDGE_SCAN_STORE_APPROVED:'false',EDGE_STORE:'memory',EDGE_AUTH:'mock',OWNER_EMAIL:'test@example.invalid',PORT:String(port)},stdio:['ignore','pipe','pipe']});
 t.after(()=>child.kill());
 for(let i=0;i<60;i++){try{if((await fetch(base+'/health')).ok)break}catch{}await new Promise(r=>setTimeout(r,50))}
 const headers={Authorization:'Bearer mock:test@example.invalid','Content-Type':'application/json'};
 assert.equal((await fetch(base+'/api/scans/status')).status,401);
 const {db}=await (await fetch(base+'/api/session',{headers})).json();
 const clinic=db.clinics[0].id,patient='fake-scan-patient';
 const seed=await fetch(base+'/api/records',{method:'POST',headers,body:JSON.stringify({upserts:[{coll:'patients',item:{id:patient,clinic,name:'Fictional Scan Patient'}}]})});assert.equal(seed.status,200);
 const upload={id:crypto.randomUUID(),clinic,patient,category:'Insurance Card',confirmed:true,type:'image/png',data:'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO9ZxFAAAAAASUVORK5CYII=',source:'File capture'};
 const saved=await fetch(base+'/api/scans/save',{method:'POST',headers,body:JSON.stringify(upload)});assert.equal(saved.status,200,await saved.text());
 const q=new URLSearchParams({clinic,patient,id:upload.id});
 const list=await (await fetch(base+'/api/scans/list?'+q,{headers})).json();assert.equal(list.docs[0].category,'Insurance Card');assert.equal(list.docs[0].data,undefined);
 const file=await (await fetch(base+'/api/scans/file?'+q,{headers})).json();assert.equal(file.data,upload.data);
 const app=await (await fetch(base+'/app')).text();assert.match(app,/src="\/edge-scan.js"/);assert.match(app,/scanDocument\(id,"Identification"\)/);
 assert.equal((await fetch(base+'/downloads/EdgeClinical_Scan_Connector.zip')).status,404);
 assert.equal((await fetch(base+'/downloads/EdgeClinical_Scan_Manager_Setup.exe')).status,404);
 const scanJs=await (await fetch(base+'/edge-scan.js')).text();assert.match(scanJs,/Select document type/);assert.match(scanJs,/window\.EDGE_SCAN_INSTALLER_READY=false/);assert.match(scanJs,/window\.EDGE_SCAN_STORE_URL=null/);
 const privacy=await fetch(base+'/scanner-privacy');assert.equal(privacy.status,200);assert.match(await privacy.text(),/Scan Manager privacy notice/);
});
