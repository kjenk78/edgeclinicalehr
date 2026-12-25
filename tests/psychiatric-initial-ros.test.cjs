const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const path=require('node:path');
const PN=require('../dist/psych-note.js');
const workspace=fs.readFileSync(path.join(__dirname,'../dist/workspace.html'),'utf8');
const psy=(tpl='init',v={})=>({tpl,fam:'psych',v});
const section=(tpl,id)=>PN.TEMPLATES[tpl].sections.find(s=>s.id===id);
const rosHtml=(tpl,v={})=>PN.render(psy(tpl,v),{ros:true},{part:'S',only:['ros']});
const rosText=(v={})=>PN.text(psy('init',v),'S',{only:['ros'],sectionSpacing:true});
const sandbox={PN,window:{PN},psyFam:()=>'psych',locked:n=>!!(n.signedBody||n.providerSignature),esc:s=>String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;')};
vm.createContext(sandbox);
vm.runInContext(workspace.slice(workspace.indexOf('const NOTE_SUBHEADS='),workspace.indexOf('function noteDocument('))+'\n'+workspace.slice(workspace.indexOf('function psyEnsure('),workspace.indexOf('// Preserve already-entered details when a weight-management draft')),sandbox);
test('initial ROS matches the comprehensive weight-management ROS exactly',()=>{
 assert.deepEqual(section('init','ros'),section('wminit','ros'));
 assert.equal(rosHtml('init'),rosHtml('wminit'));
 assert.equal((rosHtml('init').match(/data-wm-ros-system=/g)||[]).length,13);
 assert.equal((rosHtml('init').match(/class="wm-ros-row"/g)||[]).length,66);
 assert.doesNotMatch(rosHtml('init'),/value="(?:denied|endorsed)" checked/);
 assert.match(rosHtml('init'),/psy_wmros_other_neuro/);
 assert.match(rosHtml('init'),/psy_wmros_additional/);
 assert.match(rosHtml('init'),/Deny remaining symptoms/);
 assert.match(rosHtml('init'),/Clear selections/);
 assert.equal(rosText(),'');
});
test('psychiatric symptoms, safety and mental status assessments remain available',()=>{
 const initial=PN.TEMPLATES.init.sections;
 assert.ok(section('init','sx').items.some(i=>i[1]==='dep'));
 assert.ok(section('init','sx').items.some(i=>i[1]==='man'));
 assert.ok(section('init','mse').items.length>0);
 assert.ok(initial.flatMap(s=>s.items).some(i=>i[1]==='siD'));
});
test('follow-up template keeps its current focused medical ROS and free text',()=>{
 const followup=section('fu','ims').items;
 assert.deepEqual(followup.find(i=>i[1]==='ros'),['c','ros','Focused medical ROS',['No symptoms in assessed systems','Cardiovascular','Respiratory','GI','Neurologic','Endocrine','Constitutional','Pain','Other','Not assessed']]);
 assert.deepEqual(followup.find(i=>i[1]==='rosD'),['t','rosD','Specific ROS findings']);
 const h=PN.render(psy('fu',{ros:['GI'],rosD:'Clinical details'}),{ims:true},{part:'S'});
 assert.doesNotMatch(h,/data-wm-ros-system/);assert.match(h,/Focused medical ROS/);
 assert.match(PN.text(psy('fu',{ros:['GI'],rosD:'Clinical details'}),'S'),/Focused medical ROS: GI[\s\S]*Specific ROS findings: Clinical details/);
});
test('explicit statuses are captured and printed in clean narrative; unreviewed findings omitted',()=>{
 const values={cv_palpitations:'endorsed',cv_chest_pain:'denied',gi_nausea:'',other_cv:'Occurs with exertion',additional:'Other reported symptoms'};
 const form={querySelector(sel){if(sel==='[data-wm-ros]')return {};const m=sel.match(/^\[name="psy_wmros_([^"]+)"\]/);return m&&Object.hasOwn(values,m[1])?{value:values[m[1]]}:null},querySelectorAll(){return []}};
 const note=psy();PN.capture(form,note);
 assert.deepEqual(note.v.wmRos,{cv_chest_pain:'denied',cv_palpitations:'endorsed',other_cv:'Occurs with exertion',additional:'Other reported symptoms'});
 const out=rosText(note.v),html=sandbox.noteBodyHtml(out,'SUBJECTIVE',true);
 assert.match(out,/Cardiovascular: Endorses palpitations\. Denies chest pain\. Other: Occurs with exertion/);
 assert.doesNotMatch(out,/nausea|Gastrointestinal/);
 assert.match(html,/<strong>Cardiovascular:<\/strong> <strong class="doc-ros-positive">Endorses palpitations\.<\/strong> Denies chest pain/);
 assert.match(html,/Other reported symptoms/);
 assert.ok(workspace.includes('if(PN.usesStructuredRos(noteDraft.psy.tpl))PN.updateWeightRosSummaries'));
 assert.ok(workspace.includes('!PN.usesStructuredRos(noteDraft.psy.tpl)||!canEdit()'));
});
test('old initial draft findings are retained without inventing specific negatives',()=>{
 const v={ros:{'0_1':'Negative as assessed','3_1':'Positive','4_1':'Not assessed'},rosD:'Reports palpitations',wmRos:{gi_nausea:'endorsed'},dep:['Depressed mood']};
 const note={psy:psy('init',v)};
 assert.match(rosText(v),/Cardiovascular · Finding Positive/);
 sandbox.psyEnsure(note);
 assert.match(note.psy.v.wmRos.additional,/Constitutional · Finding Negative as assessed/);
 assert.match(note.psy.v.wmRos.additional,/Reports palpitations/);
 assert.equal(note.psy.v.wmRos.con_fever,undefined);
 assert.equal(note.psy.v.wmRos.gi_nausea,'endorsed');
 assert.deepEqual(note.psy.v.dep,['Depressed mood']);
 assert.equal(note.psy.v.ros,undefined);
 const saved=JSON.stringify(note);sandbox.psyEnsure(note);assert.equal(JSON.stringify(note),saved);
});
test('signed notes are not migrated and frozen snapshots are unchanged',()=>{
 const note={psy:psy('init',{ros:{'3_1':'Positive'},rosD:'Original assessment'}),signedBody:{body:'Original signed record'},providerSignature:{name:'Clinician'}};
 const saved=JSON.stringify(note);sandbox.psyEnsure(note);assert.equal(JSON.stringify(note),saved);
});
test('switching templates within an unsigned visit preserves recorded ROS as narrative',()=>{
 const values={wmRos:{gi_nausea:'endorsed',gi_vomiting:'denied'},dep:['Depressed mood']};
 const fromInitial=PN.remapPsychRos(values,'init','fu');
 assert.match(fromInitial.rosD,/Endorses nausea\. Denies vomiting\./);
 assert.equal(fromInitial.wmRos,undefined);
 assert.deepEqual(values.wmRos,{gi_nausea:'endorsed',gi_vomiting:'denied'});
 const back=psy('init',{ros:['GI'],rosD:fromInitial.rosD});
 PN.upgradePsychInitialRos(back);
 assert.match(back.v.wmRos.additional,/Focused medical ROS: GI/);
 assert.match(back.v.wmRos.additional,/Endorses nausea\. Denies vomiting\./);
 assert.equal(back.v.wmRos.gi_nausea,undefined);
});
test('psychiatric intake prefill does not infer individual ROS findings',()=>{
 const p=PN.prefill('init',{at:'2026-12-01',pi:{reason:'Anxiety',symptoms:{anx:['Excessive worry']}}},{});
 assert.equal(p.v.wmRos,undefined);
});
