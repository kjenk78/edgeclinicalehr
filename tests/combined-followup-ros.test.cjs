const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const PN=require('../dist/psych-note');
const s=fs.readFileSync(path.join(__dirname,'../dist/workspace.html'),'utf8');
const psy=(v={})=>({tpl:'wmfu',fam:'wm',v});
const render=p=>PN.render(p,{ros:true},{part:'S',only:['ros']});
const text=p=>PN.text(p,'S',{only:['ros']});
const esc=x=>String(x).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
test('27 unique focused symptoms include all unambiguous side effects, one set of radios each',()=>{
  const html=render(psy());
  for(const key of ['gi_nausea','gi_vomiting','gi_constipation','gi_diarrhea','gi_abdominal_pain','gi_heartburn','cv_palpitations','con_fatigue','neuro_dizziness','neuro_headache','psych_insomnia','psych_anxiety','psych_irritability','skin_injection_site_reaction','heent_dry_mouth','endo_low_blood_sugar_episodes']){
    assert.equal((html.match(new RegExp('name="psy_wmros_'+key+'"','g'))||[]).length,3,key);
    for(const kind of ['severity','timing','association'])assert.equal((html.match(new RegExp('name="psy_wmros_'+kind+'_'+key+'"','g'))||[]).length,1,key);
  }
  assert.equal((html.match(/class="wm-ros-row"/g)||[]).length,27);
  assert.doesNotMatch(html,/value="(?:denied|endorsed)" checked/);
  assert.equal(text(psy()),'');
});
test('initial and psychiatric evaluation retain comprehensive ROS without follow-up fields',()=>{
  for(const tpl of ['wminit','init']){const html=render({tpl,v:{}});assert.equal((html.match(/class="wm-ros-row"/g)||[]).length,65);assert.doesNotMatch(html,/name="psy_wmros_severity_/);}
  assert.doesNotMatch(PN.render({tpl:'fu',v:{}},{ims:true},{part:'S'}),/data-wm-ros-focused/);
});
test('capture uses severity, timing, association only for explicit endorsements',()=>{
  const answers={gi_nausea:'endorsed',severity_gi_nausea:'Mild',timing_gi_nausea:'Since last visit, resolved',association_gi_nausea:'Yes',gi_vomiting:'denied',severity_gi_vomiting:'Severe',gi_diarrhea:'',severity_gi_diarrhea:'Moderate',heent_dry_mouth:'endorsed',association_heent_dry_mouth:'Uncertain'};
  const form={querySelector(sel){if(sel==='[data-wm-ros]')return {};const m=sel.match(/^\[name="psy_wmros_([^"]+)"\]/);return m&&Object.hasOwn(answers,m[1])?{value:answers[m[1]]}:null},querySelectorAll(){return []}};
  const p=psy();PN.capture(form,p);
  assert.deepEqual(p.v.wmRos,{gi_nausea:'endorsed',severity_gi_nausea:'Mild',timing_gi_nausea:'Since last visit, resolved',association_gi_nausea:'Yes',gi_vomiting:'denied',heent_dry_mouth:'endorsed',association_heent_dry_mouth:'Uncertain'});
  const out=text(p);assert.match(out,/Endorses mild nausea \(since last visit, resolved; patient associates with medication\)\. Denies vomiting\./);
  assert.match(out,/HEENT: Endorses dry mouth \(patient uncertain about medication association\)\./);assert.doesNotMatch(out,/diarrhea|severe vomiting/);
});
test('legacy grid maps recorded positive severity only when unambiguous; grouped symptoms and partial None stay attributed',()=>{
  let p=psy({wmRos:{gi_vomiting:'denied',gi_nausea:'endorsed',severity_gi_nausea:'Moderate'}});
  PN.mergeLegacySideEffects(p,{abdpain:'Severe',vomiting:'Mild',nausea:'Mild',fatigue:'Moderate',reflux:'None'},{abdpain:'Abdominal pain',vomiting:'Vomiting',nausea:'Nausea',fatigue:'Fatigue / dizziness',reflux:'Reflux / heartburn'});
  const g=p.v.wmRos;assert.equal(g.gi_abdominal_pain,'endorsed');assert.equal(g.severity_gi_abdominal_pain,'Severe');
  assert.equal(g.gi_vomiting,'denied');assert.equal(g.severity_gi_nausea,'Moderate');assert.equal(g.gi_heartburn,undefined);assert.equal(g.neuro_dizziness,undefined);
  assert.match(g.additional,/Previously recorded side effects[\s\S]*Vomiting \(mild\)[\s\S]*Nausea \(mild\)[\s\S]*Fatigue \/ dizziness \(moderate\)/);
  assert.match(g.additional,/Previous side-effect entries marked None[\s\S]*Reflux \/ heartburn/);
  assert.deepEqual(PN.combinedRosSeverities(p),{nausea:'Moderate',abdpain:'Severe'});
});
test('patient questionnaire does not invent severity or automatically deny other symptoms',()=>{
 const p=psy({wmRos:{gi_vomiting:'denied'}});PN.mergeQuestionnaireRos(p,['Nausea','Vomiting','Dizziness'],'Dec 20, 2026');
 const g=p.v.wmRos;assert.equal(g.gi_nausea,'endorsed');assert.equal(g.neuro_dizziness,'endorsed');assert.equal(g.gi_vomiting,'denied');assert.equal(g.severity_gi_nausea,undefined);assert.equal(g.gi_constipation,undefined);assert.match(g.additional,/questionnaire differs/);
 const none=psy();PN.mergeQuestionnaireRos(none,['None'],'Dec 20, 2026');assert.deepEqual(Object.keys(none.v.wmRos),['additional']);assert.match(none.v.wmRos.additional,/No side effects reported/);
});
test('combined findings print in subjective with bold endorsed symptoms; old plan grid suppressed',()=>{
 const context={PN,esc};vm.createContext(context);vm.runInContext(s.slice(s.indexOf('const NOTE_SUBHEADS='),s.indexOf('function noteDocument(')),context);
 let body=text(psy({wmRos:{gi_nausea:'endorsed',severity_gi_nausea:'Mild',gi_vomiting:'denied'}}));
 let html=context.noteBodyHtml(body,'SUBJECTIVE',true);assert.match(html,/<strong>Gastrointestinal:<\/strong> <strong class="doc-ros-positive">Endorses mild nausea\.<\/strong> Denies vomiting\./);
 assert.ok(s.includes('wlShow("se")&&!initial&&!combinedWeightRos(n)?wlSeGrid(n)'));
 assert.ok(s.includes('if(!combinedWeightRos(n)){let se=Object.entries(w.se)'));
 assert.ok(s.includes('combinedWeightRos(n)?PN.combinedRosSeverities(n.psy):n.wl.se'));
});
