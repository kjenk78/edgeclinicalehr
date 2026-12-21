const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const path=require('node:path');
const PN=require('../dist/psych-note.js');
const workspace=fs.readFileSync(path.join(__dirname,'../dist/workspace.html'),'utf8');
const make=(tpl,v={})=>({tpl,fam:'wm',v});
const render=(tpl,v={})=>PN.render(make(tpl,v),{ros:true},{part:'S',before:{hpi:'<textarea name="history"></textarea>',int:'<textarea name="history"></textarea>'}});
const txt=(tpl,v={})=>PN.text(make(tpl,v),'S',{sectionSpacing:true});
const section=(tpl,id)=>PN.TEMPLATES[tpl].sections.find(s=>s.id===id);
const sandbox={PN,esc:s=>String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'),locked:n=>!!(n.signedBody||n.providerSignature)};
vm.createContext(sandbox);
vm.runInContext(workspace.slice(workspace.indexOf('const NOTE_SUBHEADS='),workspace.indexOf('function noteDocument('))+'\n'+workspace.slice(workspace.indexOf('function upgradeWeightNote('),workspace.indexOf('function psyFill(')),sandbox);
test('simplifies both weight history sections; other templates remain intact',()=>{
 for(const [t,h] of [['wminit','hpi'],['wmfu','int']]){
  assert.equal(section(t,h).items.length,0);
  assert.match(render(t),/name="history"/);
  assert.doesNotMatch(render(t),/name="psy_(course|onset|duration|location|sev|trig|assoc|events|eventsD)"/);
 }
 assert.ok(section('pcinit','hpi').items.find(i=>i[1]==='course'));
 assert.ok(section('pcfu','int').items.find(i=>i[1]==='course'));
 assert.ok(section('init','hpi').items.find(i=>i[1]==='duration'));
 assert.ok(!section('pcinit','ros').items.some(i=>i[1]==='wmRos'));
});
test('initial includes full ROS; follow-up defaults to combined focused 27 symptoms',()=>{
 const initial=render('wminit'), followup=render('wmfu');
 assert.equal((initial.match(/data-wm-ros-system=/g)||[]).length,12);
 assert.equal((followup.match(/data-wm-ros-system=/g)||[]).length,9);
 assert.equal((followup.match(/class="wm-ros-row"/g)||[]).length,27);
 assert.match(initial,/psy_wmros_heent_vision_changes/);
 assert.doesNotMatch(followup,/psy_wmros_heent_vision_changes/);
 assert.match(followup,/Focused ROS &amp; medication tolerance/);
 for(const h of [initial,followup]){
  assert.match(h,/psy_wmros_gi_nausea" value="" checked/);
  assert.doesNotMatch(h,/value="(?:denied|endorsed)" checked/);
  assert.match(h,/name="psy_wmros_other_gi"/);
  assert.match(h,/name="psy_wmros_additional"/);
 }
 assert.equal(txt('wminit'),'');assert.equal(txt('wmfu'),'');
});
test('only explicitly assessed symptoms appear; focused note retains previously entered additional systems',()=>{
 const v={wmRos:{gi_nausea:'endorsed',gi_vomiting:'denied',other_gi:'After meals',heent_vision_changes:'endorsed',additional:'No further review recorded'}};
 assert.match(render('wmfu',v),/psy_wmros_heent_vision_changes" value="endorsed" checked/);
 for(const t of ['wminit','wmfu']){
  const s=txt(t,v);assert.match(s,/Gastrointestinal: Endorses nausea\. Denies vomiting\. Other: After meals/);
  assert.match(s,/HEENT: Endorses vision changes\./);assert.match(s,/Additional ROS findings: No further review recorded/);
  assert.doesNotMatch(s,/constipation|Cardiovascular/i);
 }
 assert.doesNotMatch(render('wminit',{wmRos:{other_gi:'<script>alert(1)</script>'}}),/<script>/);
});
test('native radio capture ignores unreviewed and preserves narrative',()=>{
 const data={gi_nausea:'endorsed',gi_vomiting:'denied',gi_constipation:'',other_gi:'After meals',additional:'Other system'};
 const form={querySelector(sel){if(sel==='[data-wm-ros]')return {};let m=sel.match(/^\[name="psy_wmros_([^"]+)"\]/);return m&&Object.hasOwn(data,m[1])?{value:data[m[1]]}:null},querySelectorAll(){return []}};
 let p=make('wmfu');PN.capture(form,p);
 assert.deepEqual(p.v.wmRos,{gi_nausea:'endorsed',gi_vomiting:'denied',other_gi:'After meals',additional:'Other system'});
});
test('deny remaining preserves endorsements; clear returns symptoms to unreviewed',()=>{
 const fakeRow=initial=>{let val=initial;let radios=['','denied','endorsed'].map(value=>({value,get checked(){return val===value},set checked(yes){if(yes)val=value}}));return {value:()=>val,querySelector(sel){return sel==='input:checked'?radios.find(r=>r.checked):radios.find(r=>sel==='input[value="'+r.value+'"]')}}};
 const rows=['endorsed','denied',''].map(fakeRow),group={querySelectorAll:()=>rows};
 assert.equal(PN.weightRosAction(group,'deny-remaining'),true);
 assert.deepEqual(rows.map(r=>r.value()),['endorsed','denied','denied']);
 assert.equal(PN.weightRosAction(group,'deny-remaining'),false);
 assert.equal(PN.weightRosAction(group,'clear'),true);assert.deepEqual(rows.map(r=>r.value()),['','','']);
});
test('legacy unsigned notes migrate once without inference; signed snapshot unchanged',()=>{
 const draft={history:'Present history',psy:make('wmfu',{course:['Stable'],onset:'3 months',events:['New diagnosis'],eventsD:'Details',rosPos:['Fatigue'],rosNeg:['Chest pain'],wmRos:{gi_nausea:'endorsed'}})};
 sandbox.upgradeWeightNote(draft);
 assert.match(draft.history,/Present history[\s\S]*Course: Stable[\s\S]*3 months/);
 assert.match(draft.psy.v.wmRos.additional,/Previously recorded ROS[\s\S]*Fatigue[\s\S]*Chest pain/);
 assert.equal(draft.psy.v.wmRos.cv_chest_pain,undefined);
 assert.equal(draft.psy.v.course,undefined);
 let after=JSON.stringify(draft);sandbox.upgradeWeightNote(draft);assert.equal(JSON.stringify(draft),after);
 const signed={...draft,psy:make('wmfu',{course:['Stable'],rosPos:['Fatigue']}),signedBody:{body:'Original signed text'}};
 after=JSON.stringify(signed);sandbox.upgradeWeightNote(signed);assert.equal(JSON.stringify(signed),after);
});
test('patient-reported intake ROS stays attributed, never preselects current symptom status',()=>{
 let p=PN.prefill('wminit',{at:'2026-12-01',pc:{began:'3 months ago',symptoms:{gi:['Nausea/vomiting']}}},{});
 assert.match(p.v.wmRos.additional,/patient reported on intake/i);
 assert.match(p.weightHistory,/3 months ago/);
 assert.deepEqual(Object.keys(p.v.wmRos),['additional']);
 assert.equal(p.v.rosD,undefined);
});
test('final / printed note renderer emphasizes endorsed symptoms, preserves negatives and escapes text',()=>{
 for(const t of ['wminit','wmfu']){
  let body=txt(t,{wmRos:{gi_nausea:'endorsed',gi_vomiting:'denied',other_gi:'<details>'}}),html=sandbox.noteBodyHtml(body,'SUBJECTIVE',true);
  assert.match(html,/<strong>Gastrointestinal:<\/strong> <strong class="doc-ros-positive">Endorses nausea\.<\/strong> Denies vomiting\. Other: &lt;details&gt;/);
  assert.doesNotMatch(html,/input|checkbox|Not reviewed/);
  assert.doesNotMatch(sandbox.noteBodyHtml(body,'SUBJECTIVE',false),/doc-ros-positive/);
 }
 assert.ok(workspace.includes('noteBodyHtml(body,title,["Weight management","Psychiatry","Psychotherapy"].includes(f.specialty))'));
});
