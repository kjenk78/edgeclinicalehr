const test=require("node:test"),assert=require("node:assert/strict");
const PN=require("../dist/psych-note.js");
test("every master supports independent clinic copies without modifying clinical keys",()=>{
 const original=JSON.stringify(PN.TEMPLATES);
 for(const [masterKey,master] of Object.entries(PN.TEMPLATES)){
  const hidden=PN.editablePrompts(masterKey).slice(0,1).map(x=>x.key);
  const copy={id:"clinic-test",name:"Fictional clinic note",masterKey,version:"2026-12-30T08:00:00.000Z",hidden,prompts:[{part:"P",id:"p12345678",label:"Clinic instructions"}]};
  const a={tpl:masterKey,clinicTemplate:copy,v:{clinic_p12345678:"Patient-specific directions"}},b={tpl:masterKey,v:{}};
  assert.equal(PN.templateFor(a).name,copy.name);
  assert.match(PN.render(a,{}, {part:"P"}),/Clinic instructions/);
  assert.match(PN.text(a,"P"),/Clinic instructions: Patient-specific directions/);
  assert.doesNotMatch(PN.render(b,{}, {part:"P"}),/Clinic instructions/);
  for(const k of hidden){const [sec,id]=k.split(":");assert.ok(!PN.templateFor(a).sections.find(x=>x.id===sec).items.some(x=>x[1]===id));assert.ok(master.sections.find(x=>x.id===sec).items.some(x=>x[1]===id))}
  assert.ok(PN.templateFor(a).sections.some(x=>x.id==="mdm"));
  const empty={...a,v:{}};assert.doesNotMatch(PN.text(empty,"P"),/Clinic instructions/);
  assert.equal(JSON.stringify(PN.TEMPLATES),original);
 }
});
test("protected fields and invalid custom prompt identities are not editable",()=>{
 assert.equal(PN.normalizeClinicConfig("wminit",{hidden:["enc:idConf"],prompts:[]}),null);
 assert.equal(PN.normalizeClinicConfig("wminit",{hidden:["rx:rxT"],prompts:[]}),null);
 assert.equal(PN.normalizeClinicConfig("wminit",{hidden:[],prompts:[{part:"P",id:"rxT",label:"bad"}]}),null);
 assert.equal(PN.normalizeClinicConfig("wminit",{hidden:[],prompts:[{part:"P",id:"p12345678",label:" " }]}),null);
 assert.equal(PN.normalizeClinicConfig("unknown",{hidden:[],prompts:[]}),null);
});
test("narrative prompts capture only explicit documentation and preserve old snapshot text",()=>{
 let v={tpl:"wminit",clinicTemplate:{masterKey:"wminit",name:"Original",hidden:["soc:employ"],prompts:[{part:"S",id:"p12345678",label:"Patient barriers"}]},v:{}};
 let form={querySelector(s){return s==='[name="psy_clinic_p12345678"]'?{value:"Transportation"}:null},querySelectorAll(){return []}};
 PN.capture(form,v);assert.equal(v.v.clinic_p12345678,"Transportation");assert.match(PN.text(v,"S"),/Patient barriers: Transportation/);
 let newer=structuredClone(v);newer.clinicTemplate.prompts[0].label="Different label";assert.match(PN.text(newer,"S"),/Different label: Transportation/);assert.match(PN.text(v,"S"),/Patient barriers: Transportation/);
});
