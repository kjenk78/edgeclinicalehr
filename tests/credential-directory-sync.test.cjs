const {test}=require("node:test"),assert=require("node:assert/strict"),vm=require("node:vm"),fs=require("node:fs");
const src=fs.readFileSync(require("node:path").join(__dirname,"../dist/workspace.html"),"utf8");
test("credential directory follows staff lifecycle without erasing credentials",()=>{
 const staff={id:"s",clinic:"c",name:"Test provider",role:"Clinician",access:{status:"Active"}};
 const profile={id:"p",clinic:"c",rosterKey:"test provider",npi:"fictional",licenses:[{id:"l"}]};
 const db={clinics:[{id:"c",scheduling:{providers:[{name:staff.name,active:true}]}}],staff:[staff],providerCredentials:[profile]};
 const h={db,uid:()=>"fictional-id"};vm.createContext(h);
 const start=src.indexOf("function normalizeProviderCredentials(");vm.runInContext(src.slice(start,src.indexOf("\nfunction ",start+1)),h);
 const sync=()=>h.normalizeProviderCredentials();
 sync();assert.equal(profile.directoryInactive,false);
 staff.access.status="Suspended";sync();assert.equal(profile.directoryInactive,true);
 staff.access.status="Active";sync();assert.equal(profile.directoryInactive,false);
 staff.role="Nurse";sync();assert.equal(profile.directoryInactive,true);
 staff.role="Clinician";sync();assert.equal(profile.directoryInactive,false);
 db.staff=[];db.clinics[0].scheduling.providers=[];sync();assert.equal(profile.directoryInactive,true);
 assert.equal(profile.npi,"fictional");assert.equal(profile.licenses.length,1);
});
