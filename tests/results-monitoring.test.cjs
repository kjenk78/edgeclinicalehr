// Dependency-free regression tests for the shared objective documentation workflow.
// Run: node --test tests/results-monitoring.test.cjs
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const PN=require('../dist/psych-note.js');
const html=fs.readFileSync(path.join(__dirname,'../dist/workspace.html'),'utf8');
const script=html.split('<script>')[1].split('</script>')[0];
function fn(name){const start=script.indexOf('function '+name+'(');assert.ok(start>=0,name);return script.slice(start,script.indexOf('\n',start))}
const rmb=script.slice(script.indexOf('const RM_TESTS='),script.indexOf('function captureGuided(f,n)')).replace(/document\.addEventListener\("change",[^\n]+\n/,'');
const fixture=()=>{
 const patient={id:'p1',screenings:[]};
 const orders=[{id:'cbc',test:'CBC',kind:'Laboratory',requested:'2026-12-15',results:[{reported:'2026-12-15',items:[{test:'Hgb',value:'13',units:'g/dL'}]}]}];

 const ctx=vm.createContext({document:{addEventListener(){}},PN,window:{PN},clinicId:'c1',P:id=>id==='p1'?patient:null,clinicNow:()=>({date:"2026-12-21"}),validDate:x=>/^\d{4}-\d{2}-\d{2}$/.test(x),select:(l,k,opts,v)=>'<select name="'+k+'">'+opts.map(o=>'<option>'+(Array.isArray(o)?o[1]:o)+'</option>').join("")+'</select>',clone:x=>JSON.parse(JSON.stringify(x)),locked:n=>!!n?.signedBody,esc:x=>String(x??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;'),icon:()=>'',fmtDate:x=>x,canEdit:()=>true,clinicOrders:()=>orders,resultLatest:o=>o.results.at(-1),screeningAppointment:id=>({id}),pendingScreeners:()=>[],btn:(label,act)=>'<button data-action="'+act+'">'+label+'</button>',field:(l,k,t,v)=>'<input name="'+k+'" value="'+(v||'')+'">',area:(l,k,v)=>'<textarea name="'+k+'">'+(v||'')+'</textarea>',psyActive:n=>!!n.psy?.tpl,psyFam:n=>n.specialty==='Weight management'?'wm':n.specialty==='Psychiatry'||n.specialty==='Psychotherapy'?'psych':'pc',console});
 for(const k of ['noteVitalsText','historicalVitalsText','rosNarrative','medReviewText','historyText','physicalText','mseText','wlText','problemPlanText','notePlanOrdersText','followUpText','dispenseText','vaccineText'])ctx[k]=()=>'';ctx.noteTpl=()=>null;
 const definitions=script.slice(script.indexOf('const screenDefs='),script.indexOf('const phqGadSource='));
 const orderHelpers=script.slice(script.indexOf('const orderTests='),script.indexOf('const orderNote='));
 const code=definitions+'\n'+orderHelpers+'\n'+['checkedScreeners','screenConfigFields','screenKeysFromForm','screeningResults','screeningResultText','screeningText','syncEncounterScreenings','screeningSignGuard','screenResultRow','screenToolPicker','encounterScreenings','psyScreenRow','dataReviewed','dataReviewedText','reviewableResults','resultSummary','buildText','captureGuided'].map(fn).join('\n')+'\n'+rmb;
 vm.runInContext(code,ctx);return {ctx,patient,orders};
};
function rec(id,params={}){return {id,kind:'phq',score:8,severity:'Mild',source:'Patient portal',date:'2026-12-21',at:'2026-12-21T12:00:00Z',answers:Array(9).fill(0),flag:false,...params}}
function note(tpl,specialty='Primary care'){return {id:'n1',clinic:'c1',patient:'p1',appointment:'a1',specialty,psy:tpl?{tpl,fam:PN.TEMPLATES[tpl].family,v:{}}:null,resultsMonitoringVersion:1,date:'2026-12-21',dataReviewed:[]}}
test('all six templates render the five consolidated sections and only one copy of each monitoring field',()=>{
 for(const [tpl,t] of Object.entries(PN.TEMPLATES)){
  const {ctx}=fixture(),n=note(tpl,t.family==='psych'?'Psychiatry':t.family==='wm'?'Weight management':'Primary care');
  const main=PN.render(n.psy,{}, {part:'O',skip:['scr','lab','res']});
  const panel=ctx.resultsMonitoring(n,{});const all=main+panel;
  assert.equal((panel.match(/id="resultsMonitoring"/g)||[]).length,1,tpl);
  for(const k of ['labs','screen','home','data','findings'])assert.equal((panel.match(new RegExp('data-assess-key="rm_'+k+'"','g'))||[]).length,1,tpl);
  assert.equal((all.match(/name="psys_0_tool"/g)||[]).length,0,tpl);
  assert.equal((all.match(/id="screenToolPicker"/g)||[]).length,1,tpl);
  assert.doesNotMatch(panel,/Manual \/ outside screening results/);
  assert.equal((all.match(/name="o"/g)||[]).length,1,tpl);
  assert.ok(panel.includes('id="rmTestList"')&&panel.includes('name="data_outside"'));
  assert.ok(!main.includes('name="psys_')&&!main.includes('name="psy_homeR"'));
  if(t.sections.some(s=>s.part==='O'&&s.items.some(i=>i[1]==='labT'&&Array.isArray(i[4]))))assert.ok(panel.includes('data-rm-lab-choose'));
 }
});
test('appointment, clinician and explicitly attached historical results populate, unrelated result does not',()=>{
 const {ctx,patient}=fixture(),n=note('pcfu');
 patient.screenings=[rec('portal',{appointment:'a1'}),rec('clinician',{encounter:'n1',kind:'gad',score:5,source:'Clinician'}),rec('history',{date:'2026-10-01',appointment:'old'}),rec('other',{appointment:'other'}),rec('flag',{appointment:'a1',kind:'cssrs',score:null,flag:true,severity:'Affirmative response'})];
 n.screeningAttachedIds=['history','history'];
 const panel=ctx.resultsMonitoring(n,{});assert.deepEqual(Array.from(n.screeningSnapshot,r=>r.id),['portal','clinician','history','flag']);
 assert.match(panel,/Suicide-related response/);assert.match(panel,/flagged · review required/);assert.match(panel,/Attach a previous result/);
 assert.match(ctx.screeningSignGuard(n),/Review all associated/);
 const text=ctx.buildText(n);assert.match(text,/PHQ-9 8\/27 · Mild · Patient portal · 2026-12-21/);
 assert.match(text,/GAD-7 5\/21/);assert.match(text,/2026-10-01/);assert.match(text,/Suicide-related response identified/);
 patient.screenings.filter(r=>r.id!=='other').forEach(r=>r.review={by:'Test clinician',note:'Reviewed'});ctx.syncEncounterScreenings(n);assert.equal(ctx.screeningSignGuard(n),'');assert.match(ctx.buildText(n),/Reviewed by Test clinician/);
});
test('suppress only identical linked/manual template scores; preserve other manual results and legacy rows',()=>{
 const {ctx,patient}=fixture(),n=note('init','Psychiatry');patient.screenings=[rec('portal',{appointment:'a1'})];
 n.psy.v.screens=[{tool:'PHQ-9',score:'8/27',interp:'Mild'},{tool:'PHQ-9',score:'8/27',interp:'Mild; outside record Oct 1'},{tool:'AIMS',score:'2',interp:'Outside record'}];
 ctx.syncEncounterScreenings(n);const text=ctx.buildText(n);
 assert.equal((text.match(/PHQ-9 8\/27 · Mild · Patient portal/g)||[]).length,1);assert.doesNotMatch(text,/PHQ-9: 8\/27 — Mild\n/);assert.match(text,/outside record Oct 1/);assert.match(text,/AIMS: 2/);
 assert.equal(n.psy.v.screens.length,3);n.signedBody={body:'Original frozen text'};patient.screenings.push(rec('late',{appointment:'a1'}));ctx.syncEncounterScreenings(n);assert.equal(n.screeningSnapshot.length,1);assert.equal(n.signedBody.body,'Original frozen text');
});
test('existing selected lab snapshots survive result ageing and outside documentation remains editable',()=>{
 const {ctx}=fixture(),n=note('pcfu');n.dataReviewed=[{id:'old-result',summary:'Old result, source and date'},{id:'cbc',summary:'Previously reviewed CBC'}];n.dataOutside='Outside record';n.resultsMonitoring={reviewed:['Consultation notes'],home:[['Weight','180 lb','2026-12-20','Patient reported']]};
 const panel=ctx.resultsMonitoring(n,{});assert.match(panel,/value="old-result" checked/);assert.match(panel,/Previously reviewed CBC/);assert.match(panel,/Outside record/);assert.match(panel,/180 lb/);
 const text=ctx.buildText(n);assert.match(text,/Old result, source and date/);assert.match(text,/Consultation notes/);assert.match(text,/Weight · Value: 180 lb · Date: 2026-12-20 · Source: Patient reported/);
});
test('template-off supports manual lab and home readings without defaults and preserves legacy screening rows',()=>{
 const {ctx}=fixture(),n=note(null);
 n.resultsMonitoring={manualScreens:[["AIMS","2","External"]]};
 const panel=ctx.resultsMonitoring(n,{});assert.match(panel,/name="rm_manualLabs_0_0"/);assert.doesNotMatch(panel,/name="rm_manualScreens_0_0"/);assert.match(panel,/Previously documented in this note/);assert.match(panel,/name="rm_home_0_0"/);assert.doesNotMatch(panel,/checked/);
 const values={'rm_home_0_0':'Blood pressure','rm_home_0_1':'122/76 mmHg','rm_home_0_2':'2026-12-21','rm_home_0_3':'Patient reported','rm_manualLabs_0_0':'CBC','rm_manualLabs_0_1':'Recorded result','rm_manualLabs_0_3':'Reviewed-abnormal'};
 const f={querySelector(q){if(q==='#resultsMonitoring')return {};let name=q.match(/name="([^"]+)"/)?.[1];return name&&Object.hasOwn(values,name)?{value:values[name]}:null},querySelectorAll(){return []}};
 ctx.rmCapture(f,n);assert.match(ctx.buildText(n),/122\/76 mmHg/);assert.match(ctx.buildText(n),/CBC · Result: Recorded result/);assert.match(ctx.buildText(n),/AIMS · Score: 2/);assert.match(ctx.buildText(n),/Interpretation: Reviewed-abnormal/);assert.equal(n.resultsMonitoringVersion,1);
});

test('all additional screening choices launch guided clinician forms in the one picker only',()=>{
 const {ctx}=fixture(),n=note('pcfu');
 const panel=ctx.resultsMonitoring(n,{});
 for(const [k,label] of Object.entries({mdq:'MDQ',pcl5:'PCL-5',aims:'AIMS',moca:'MoCA',auditc:'AUDIT-C',dast10:'DAST-10',other:'Other screening tool'})){
  assert.ok(panel.includes('value="'+k+'">'+label+'</option>'),k);
  const form=ctx.screeningResultTemplate(k);
  assert.match(form,/resultSource/);assert.match(form,/resultDate/);assert.match(form,/resultInterpretation/);assert.match(form,/data-guided-fields/);assert.match(form,/data-recorded-fields hidden disabled/);assert.doesNotMatch(panel,/result template/);
  const patientReady=['mdq','pcl5','auditc','dast10'].includes(k);
  assert.equal(ctx.screenConfigFields([]).includes('name="screen_'+k+'"'),patientReady);
  assert.equal(Array.from(ctx.checkedScreeners([k])).length,patientReady?1:0);
  assert.equal(Array.from(ctx.screenKeysFromForm({['screen_'+k]:true})).length,patientReady?1:0);
 }
 assert.match(panel,/PHQ-9/);assert.match(panel,/GAD-7/);assert.match(panel,/C-SSRS/);
 assert.match(ctx.screenConfigFields([]),/screen_phq/);
});
test('new result score entry validates ranges, explicit source, score zero and dates; does not guess interpretation',()=>{
 const {ctx}=fixture(),base={resultSource:'Clinician-administered',resultDate:'2026-12-21'};
 for(const [k,max] of Object.entries({mdq:13,pcl5:80,aims:28,auditc:12,dast10:10})){
  assert.equal(ctx.scoreResultTemplate(k,{...base,resultTotal:'0'}).score,0);
  assert.equal(ctx.scoreResultTemplate(k,{...base,resultTotal:String(max)}).score,max);
  assert.equal(ctx.scoreResultTemplate(k,{...base,resultTotal:String(max+1)}),null);
  assert.equal(ctx.scoreResultTemplate(k,{...base,resultTotal:'-1'}),null);
  assert.equal(ctx.scoreResultTemplate(k,{...base,resultTotal:'1.5'}),null);
  assert.equal(ctx.scoreResultTemplate(k,base),null);
  assert.equal(ctx.scoreResultTemplate(k,{...base,resultSource:'',resultTotal:'2'}),null);
  assert.equal(ctx.scoreResultTemplate(k,{...base,resultDate:'2026-12-22',resultTotal:'2'}),null);
 }
 const m=ctx.scoreResultTemplate('mdq',{...base,resultTotal:'6',resultTogether:'Yes',resultImpact:'Moderate'});assert.equal(m.severity,'');assert.equal(m.answers.length,2);
 assert.equal(ctx.scoreResultTemplate('moca',{...base,resultScoreText:'24/30'}).scoreText,'24/30');
 assert.equal(ctx.scoreResultTemplate('moca',{...base,resultScoreText:'23/22'}),null);
 assert.equal(ctx.scoreResultTemplate('other',{...base,resultScoreText:'10'}),null);
 assert.equal(ctx.scoreResultTemplate('other',{...base,resultName:'Example instrument',resultScoreText:'10'}).resultName,'Example instrument');
});
test('guided scoring accepts all actual item values, rejects incomplete or contradictory totals',()=>{
 const {ctx}=fixture(),base={resultSource:'Clinician-administered'};
 for(const [k,n,max] of [['pcl5',20,4],['aims',7,4],['auditc',3,4],['dast10',10,1]]){
  const d={...base};for(let i=0;i<n;i++)d['ri'+i]=String(max);
  assert.equal(ctx.scoreResultTemplate(k,d).score,n*max);
  assert.equal(ctx.scoreResultTemplate(k,{...d,resultTotal:'0'}),null);
  assert.equal(ctx.scoreResultTemplate(k,{...d,ri0:''}),null);
  assert.equal(ctx.scoreResultTemplate(k,{...d,ri0:'5'}),null);
  assert.equal(ctx.scoreResultTemplate(k,{...d,resultTotal:String(n*max)}).answers.length,n);
 }
});
test('new chart results of every tool link to visit, retain actual source, and require review unless reviewed',()=>{
 const {ctx,patient}=fixture(),n=note('wmfu','Weight management');
 patient.screenings=[{id:'new1',kind:'aims',score:0,recordedResult:true,source:'Outside record',date:'2026-12-20',encounter:'n1',severity:'Clinician interpretation',resultDetails:'Follow-up recorded',answers:[],review:null}, {id:'new2',kind:'other',resultName:'Example scale',scoreText:'5/8',recordedResult:true,date:'2026-12-21',source:'Clinician-administered',encounter:'n1',review:{by:'Test clinician'},answers:[]}];
 assert.match(ctx.resultsMonitoring(n,{}),/AIMS/);
 const noteText=ctx.buildText(n);
 assert.match(noteText,/AIMS 0\/28 · Clinician interpretation · Follow-up recorded · Outside record · 2026-12-20/);
 assert.match(noteText,/Example scale 5\/8/);
 assert.match(ctx.screeningSignGuard(n),/Review all associated/);
 patient.screenings[0].review={by:'Test clinician'};assert.equal(ctx.screeningSignGuard(n),'');
});
test('all lab grids offer four explicit interpretation choices, preserve existing custom text, and default blank',()=>{
 const {ctx}=fixture();
 for(const [tpl,t] of Object.entries(PN.TEMPLATES)){
  const item=t.sections.flatMap(s=>s.items).find(i=>['labT','resT'].includes(i[1]));assert.ok(item,tpl);
  const idx=item[3].indexOf('Interpretation');assert.ok(idx>=0,tpl);
  const n=note(tpl,t.family==='wm'?'Weight management':t.family==='psych'?'Psychiatry':'Primary care');
  n.psy.v[item[1]]={['0_'+idx]:'Historical detail'};
  const panel=ctx.resultsMonitoring(n,{});
  assert.match(panel,new RegExp('<select name="psyg_'+item[1]+'_0_'+idx+'"'));
  for(const name of ['Reviewed-WNL','Pending','Reviewed-see notes','Reviewed-abnormal'])assert.ok(panel.includes('value="'+name+'"'),tpl);
  assert.match(panel,/value="Historical detail" selected/);
  assert.match(panel,/<option value="" selected>Select interpretation/);
  assert.match(PN.text(n.psy,'O'),/Interpretation Historical detail/);
 }
 const n=note(null);n.resultsMonitoring={manualLabs:[['CBC','Value','Date','Legacy interpretation']]};
 const panel=ctx.resultsMonitoring(n,{});assert.match(panel,/name="rm_manualLabs_0_3"/);assert.match(panel,/value="Legacy interpretation" selected/);
});
test('capturing a draft with no obsolete screening grid preserves prior entries and interpretation',()=>{
 const n={tpl:'init',v:{screens:[{tool:'AIMS',score:'2',interp:'Prior result'}],scrD:'Previously documented interpretation'}};
 PN.capture({querySelector:()=>null,querySelectorAll:()=>[]},n);
 assert.equal(n.v.screens[0].score,'2');assert.equal(n.v.scrD,'Previously documented interpretation');
});
test('saving clinician result template associates it with the actual note, preserves source/date and review state',()=>{
 const {ctx,patient}=fixture(),n=note('pcfu');
 Object.assign(ctx,{noteDraft:n,screeningFormState:{scope:'scope',patient:'p1',kind:'pcl5',encounter:'n1',appointment:'a1',patientEntry:false},clinicalSessionKey:()=>'scope',sessionBlocked:()=>false,external:false,screeningAppointment:id=>({id,patient:'p1'}),screenAudit:()=>{},recordTransaction:fn=>{fn();return true},previewAccount:()=>({name:'Test clinician'}),role:'Provider',uid:()=> 'new-id',close:()=>{},render:()=>{},captured:()=>{},toast:msg=>{ctx.lastToast=msg}});
 const score=script.slice(script.indexOf('function screeningScore('),script.indexOf('function screeningResultText('));
 const save=script.slice(script.indexOf('function saveScreening('),script.indexOf('function screenRecord('));
 vm.runInContext(score+'\n'+save,ctx);
 ctx.saveScreening({resultSource:'Outside record',resultDate:'2026-12-19',resultTotal:'31',resultInterpretation:'Documented interpretation',resultReviewed:'on'});
 const r=patient.screenings[0];assert.equal(r.kind,'pcl5');assert.equal(r.encounter,'n1');assert.equal(r.appointment,'a1');assert.equal(r.score,31);assert.equal(r.source,'Outside record');assert.equal(r.date,'2026-12-19');assert.equal(r.review.by,'Test clinician');assert.match(ctx.buildText(n),/PCL-5 31\/80/);
 ctx.screeningFormState={scope:'scope',patient:'p1',kind:'pcl5',encounter:'n1',appointment:'a1',patientEntry:true};ctx.syncScheduleFromStorage=()=>{};ctx.patientScreenAllowed=()=>false;
 ctx.saveScreening({resultSource:'Outside record',resultTotal:'30'});assert.equal(patient.screenings.length,1);
 ctx.screeningFormState={scope:'scope',patient:'p1',kind:'pcl5',encounter:'n1',appointment:'a1',patientEntry:false};
 ctx.saveScreening({resultSource:'Outside record',resultTotal:'100'});assert.equal(patient.screenings.length,1);assert.match(ctx.lastToast,/valid source/);
 ctx.saveScreening({resultSource:'Outside record',resultTotal:'30',resultFlag:'on',resultReviewed:'on'});assert.equal(patient.screenings[1].review,null);assert.match(ctx.screeningSignGuard(n),/Review all associated/);
});

test('all named tools render the full required guided response fields by default',()=>{
 const {ctx}=fixture();
 for(const [k,n] of [['mdq',13],['pcl5',20],['aims',12],['auditc',3],['dast10',10]]){
  const f=ctx.screeningResultTemplate(k);
  for(let i=0;i<n;i++)assert.ok(f.includes('name="gq'+i+'"'),k+' item '+i);
  assert.match(f,/data-guided-fields style/);assert.match(f,/data-guided-score/);
  assert.match(f,/Complete the screening tool/);
 }
 const mdq=ctx.screeningResultTemplate('mdq');assert.match(mdq,/name="gTogether"/);assert.match(mdq,/name="gImpact"/);
 const moca=ctx.screeningResultTemplate('moca');for(const name of ['gMocaVersion','gMocaMax','gMocaCompleted','gMocaScore','gMocaEducation'])assert.ok(moca.includes('name="'+name+'"'));
 assert.match(moca,/without reproducing protected test tasks/);
 assert.match(ctx.screeningResultTemplate('other'),/name="gOtherResponses"/);
});
function guidedAnswers(count,val){return Object.fromEntries(Array.from({length:count},(_,i)=>['gq'+i,typeof val==='function'?val(i):val]))}
test('MDQ requires all symptom answers plus concurrence and functional impact',()=>{
 const {ctx}=fixture(),d={...guidedAnswers(13,i=>i<7?'Yes':'No'),gTogether:'Yes',gImpact:'Moderate'};
 assert.equal(ctx.guidedScreenOutcome('mdq',d).score,7);assert.match(ctx.guidedScreenOutcome('mdq',d).severity,/^Meets MDQ/);
 assert.match(ctx.guidedScreenOutcome('mdq',{...d,gTogether:'No'}).severity,/Does not meet/);
 assert.match(ctx.guidedScreenOutcome('mdq',{...d,gImpact:'Minor'}).severity,/Does not meet/);
 assert.equal(ctx.guidedScreenOutcome('mdq',{...d,gImpact:''}),null);
 assert.equal(ctx.guidedScreenOutcome('mdq',{...d,gq12:''}),null);
 assert.equal(ctx.guidedScreenOutcome('mdq',{...d,gTogether:'Not applicable (fewer than two endorsements)'}),null);
 const zero={...guidedAnswers(13,'No'),gTogether:'Not applicable (fewer than two endorsements)',gImpact:'Not applicable (no endorsements)'};
 assert.equal(ctx.guidedScreenOutcome('mdq',zero).score,0);
});
test('PCL-5, AUDIT-C, DAST-10 and all AIMS ratings calculate correctly without defaulting missing answers',()=>{
 const {ctx}=fixture();
 const pcl=guidedAnswers(20,'4');assert.equal(ctx.guidedScreenOutcome('pcl5',pcl).score,80);assert.equal(ctx.guidedScreenOutcome('pcl5',{...pcl,gq19:''}),null);
 const audit={gq0:'4',gq1:'4',gq2:'4'};assert.equal(ctx.guidedScreenOutcome('auditc',audit).score,12);assert.equal(ctx.guidedScreenOutcome('auditc',{...audit,gq0:'0'}),null);assert.equal(ctx.guidedScreenOutcome('auditc',{...audit,gq1:''}),null);
 const noProblems={...guidedAnswers(10,'No'),gq2:'Yes'};assert.equal(ctx.guidedScreenOutcome('dast10',noProblems).score,0);assert.equal(ctx.guidedScreenOutcome('dast10',{...noProblems,gq2:'No'}).score,1);assert.equal(ctx.guidedScreenOutcome('dast10',{...guidedAnswers(10,'Yes'),gq2:'No'}).score,10);assert.equal(ctx.guidedScreenOutcome('dast10',{...noProblems,gq9:''}),null);
 const aims={...guidedAnswers(10,'4'),gq10:'Yes',gq11:'No'};assert.equal(ctx.guidedScreenOutcome('aims',aims).score,28);assert.equal(ctx.guidedScreenOutcome('aims',{...aims,gq7:'0',gq8:'0',gq9:'0'}).score,28);assert.equal(ctx.guidedScreenOutcome('aims',{...aims,gq11:''}),null);assert.match(ctx.guidedScreenOutcome('aims',aims).answers.join(' '),/Dental problems: Yes/);
});
test('guided MoCA requires authorized administration, records exact version denominator and rejects out-of-range score',()=>{
 const {ctx}=fixture(),d={gMocaVersion:'standard',gMocaScore:'24',gMocaCompleted:'on',gMocaEducation:'Already incorporated per official instructions'};
 assert.equal(ctx.guidedScreenOutcome('moca',d).scoreText,'24/30');assert.equal(ctx.guidedScreenOutcome('moca',{...d,gMocaVersion:'blind',gMocaScore:'21'}).scoreText,'21/22');
 assert.equal(ctx.guidedScreenOutcome('moca',{...d,gMocaVersion:'blind'}),null);
 assert.equal(ctx.guidedScreenOutcome('moca',{...d,gMocaCompleted:''}),null);
 assert.equal(ctx.guidedScreenOutcome('moca',{...d,gMocaEducation:''}),null);
 assert.equal(ctx.guidedScreenOutcome('moca',{...d,gMocaVersion:'other',gMocaMax:'40'}).scoreText,'24/40');
 assert.equal(ctx.guidedScreenOutcome('moca',{...d,gMocaVersion:'other',gMocaMax:''}),null);
});
test('guided result fires existing save workflow, preserves responses, and automatically populates note',()=>{
 const {ctx,patient}=fixture(),n=note('pcfu');
 Object.assign(ctx,{noteDraft:n,screeningFormState:{scope:'scope',patient:'p1',kind:'dast10',encounter:'n1',appointment:'a1',patientEntry:false},clinicalSessionKey:()=>'scope',sessionBlocked:()=>false,external:false,screeningAppointment:id=>({id,patient:'p1'}),screenAudit:()=>{},recordTransaction:fn=>{fn();return true},previewAccount:()=>({name:'Test clinician'}),role:'Provider',uid:()=> 'guided-id',close:()=>{},render:()=>{},captured:()=>{},toast:msg=>{ctx.lastToast=msg}});
 vm.runInContext(script.slice(script.indexOf('function screeningScore('),script.indexOf('function screeningResultText('))+'\n'+script.slice(script.indexOf('function saveScreening('),script.indexOf('function screenRecord(')),ctx);
 const d={screenMode:'guided',...guidedAnswers(10,'No'),gq2:'Yes',resultSource:'Clinician-administered',resultDate:'2026-12-21',resultReviewed:'on'};
 ctx.saveScreening({...d,gq9:''});assert.equal(patient.screenings.length,0);
 ctx.saveScreening(d);assert.equal(patient.screenings.length,1);const r=patient.screenings[0];assert.equal(r.score,0);assert.equal(r.guidedResult,true);assert.equal(r.answers.length,10);assert.equal(r.review.by,'Test clinician');assert.match(ctx.buildText(n),/DAST-10 0\/10/);assert.match(ctx.resultsMonitoring(n,{}),/Responses/);assert.doesNotMatch(ctx.buildText(n),/Item 1 response/);
});
test('MoCA, other instrument and previous result workflow keep actual details without inventing scores',()=>{
 const {ctx}=fixture(),d={resultSource:'Outside record',resultDate:'2026-12-20',screenMode:'guided',resultName:'Example validated tool',gOtherResponses:'Recorded actual responses'};
 const r=ctx.guidedScreenRecord('other',d);assert.equal(r.resultName,'Example validated tool');assert.match(r.answers[0],/Recorded actual responses/);assert.equal(r.score,null);
 assert.equal(ctx.guidedScreenRecord('other',{...d,resultName:''}),null);
 assert.equal(ctx.guidedScreenRecord('other',{...d,resultDate:'2026-12-22'}),null);
 assert.equal(ctx.scoreResultTemplate('pcl5',{resultSource:'Outside record',resultTotal:'33',screenMode:'recorded'}).score,33);
});

test('PHQ-2 uses the native two-item questionnaire, valid 0–6 scoring and its own threshold',()=>{
 const {ctx}=fixture();
 vm.runInContext(script.slice(script.indexOf('function screeningScore('),script.indexOf('function screeningResultText('))+'\n'+script.slice(script.indexOf('function screenQuestionnaire('),script.indexOf('function validCheckin('))+'\nconst phqGadSource="https://example.invalid";',ctx);
 const form=ctx.screenQuestionnaire('phq2',false);
 for(const k of ['q0','q1'])assert.ok(form.includes('name="'+k+'"'));
 assert.doesNotMatch(form,/name="q2"|name="difficulty"/);
 for(const [a,b,total] of [['0','0',0],['1','1',2],['1','2',3],['3','3',6]]){
  const r=ctx.screeningScore('phq2',{q0:a,q1:b});
  assert.equal(r.score,total);assert.equal(r.flag,false);assert.equal(r.urgent,false);assert.equal(r.difficulty,'');
  assert.match(r.severity,total>=3?/^Positive depression screen/:/^Below PHQ-2 cutoff/);
 }
 assert.equal(ctx.screeningScore('phq2',{q0:'0'}),null);assert.equal(ctx.screeningScore('phq2',{q0:'4',q1:'0'}),null);
 assert.equal(ctx.screeningScore('phq',{...Object.fromEntries(Array.from({length:9},(_,i)=>['q'+i,'0'])),q8:'1'}).flag,true);
 assert.match(ctx.screenConfigFields([]),/name="screen_phq2"/);
 assert.equal(ctx.checkedScreeners(['phq2'])[0],'phq2');
 assert.equal(ctx.screenKeysFromForm({screen_phq2:true})[0],'phq2');
});

test('all five new screening choices appear in one picker; ADHD and MMSE are clinician-guided',()=>{
 const {ctx}=fixture(),panel=ctx.resultsMonitoring(note('init','Psychiatry'),{});
 for(const [k,label] of Object.entries({phq2:'PHQ-2',mmse:'MMSE',asrs:'ASRS v1.1 · Adult ADHD',vanderbiltParent:'Vanderbilt · Parent ADHD',vanderbiltTeacher:'Vanderbilt · Teacher ADHD'})){
  assert.equal(panel.split('value="'+k+'">'+label+'</option>').length,2,k);
  if(k==='phq2')continue;
  const form=ctx.screeningResultTemplate(k);assert.match(form,/data-guided-fields/);assert.match(form,/data-guided-score/);assert.match(form,/Open authorized instrument/);
  assert.equal(ctx.checkedScreeners([k]).length,k==='asrs'?1:0);
 }
 const asrs=ctx.screeningResultTemplate('asrs');
 for(let i=0;i<6;i++)assert.ok(asrs.includes('name="gq'+i+'"'));
 assert.match(asrs,/Never/);assert.match(asrs,/Very often/);
 const mmse=ctx.screeningResultTemplate('mmse');assert.match(mmse,/name="gMMSECompleted"/);assert.match(mmse,/name="gMMSEScore"/);
 for(const [k,n] of [['vanderbiltParent',55],['vanderbiltTeacher',43]]){
  const form=ctx.screeningResultTemplate(k);for(let i=0;i<n;i++)assert.ok(form.includes('name="gq'+i+'"'),k+' '+i);
  assert.doesNotMatch(form,new RegExp('name="gq'+n+'"'));assert.match(form,/Not rated \/ unavailable/);
 }
});

test('ASRS counts the six classic item-specific thresholds, not the raw frequency sum',()=>{
 const {ctx}=fixture();
 const border=guidedAnswers(6,i=>i<3?'2':'3');
 assert.equal(ctx.guidedScreenOutcome('asrs',border).score,6);
 const justBelow=guidedAnswers(6,i=>i<3?'1':'2');
 assert.equal(ctx.guidedScreenOutcome('asrs',justBelow).score,0);
 const positive={...justBelow,gq0:'2',gq1:'2',gq2:'2',gq3:'3'};
 assert.equal(ctx.guidedScreenOutcome('asrs',positive).score,4);assert.match(ctx.guidedScreenOutcome('asrs',positive).severity,/^Meets/);
 assert.equal(ctx.guidedScreenOutcome('asrs',{...positive,gq3:'2'}).score,3);
 assert.match(ctx.guidedScreenOutcome('asrs',{...positive,gq3:'2'}).severity,/ADHD is not excluded/);
 assert.equal(ctx.guidedScreenOutcome('asrs',{...positive,gq5:''}),null);
 assert.equal(ctx.guidedScreenOutcome('asrs',{...positive,gq0:'5'}),null);
 assert.equal(ctx.scoreResultTemplate('asrs',{resultSource:'Outside record',resultTotal:'7'}),null);
});

test('Vanderbilt initial parent and teacher calculate core totals, domain counts, impairment and comorbidity separately',()=>{
 const {ctx}=fixture();
 for(const [kind,end,n] of [['vanderbiltParent',47,55],['vanderbiltTeacher',35,43]]){
  const d={...guidedAnswers(n,i=>i<end?(i<6||i>=9&&i<15?'2':'0'):'1'),['gq'+end]:'4',gVInformant:'Informant',gVMedication:'On medication'};
  let r=ctx.guidedScreenOutcome(kind,d);
  assert.equal(r.score,24);assert.match(r.severity,/^Meets Vanderbilt ADHD screening criteria for inattention and hyperactivity/);
  assert.match(r.answers.join('; '),/Inattention: 6\/9/);assert.match(r.answers.join('; '),/Performance: 1 impaired of 8\/8 rated; average 1\.38/);
  assert.match(r.answers.join('; '),/Informant: Informant/);
  r=ctx.guidedScreenOutcome(kind,{...d,['gq'+end]:'1'});assert.match(r.severity,/required performance impairment not documented/);
  r=ctx.guidedScreenOutcome(kind,{...d,['gq'+end]:'NA'});assert.match(r.severity,/incomplete/);assert.match(r.answers.join('; '),/0 impaired of 7\/8 rated; average 1\.00/);
  r=ctx.guidedScreenOutcome(kind,{...d,...Object.fromEntries(Array.from({length:8},(_,i)=>['gq'+(end+i),'NA']))});assert.match(r.severity,/incomplete/);assert.match(r.answers.join('; '),/average not available/);
  assert.equal(ctx.guidedScreenOutcome(kind,{...d,gq0:''}),null);
  assert.equal(ctx.guidedScreenOutcome(kind,{...d,['gq'+(n-1)]:'0'}),null);
  assert.equal(ctx.guidedScreenOutcome(kind,{...d,['gq'+(n-1)]:''}),null);
  r=ctx.guidedScreenOutcome(kind,guidedAnswers(n,i=>i<end?'3':'5'));
  assert.equal(r.score,54);assert.match(r.answers.join('; '),/Additional screen criteria met/);assert.match(r.answers.join('; '),/8 impaired of 8\/8 rated; average 5\.00/);
  r=ctx.guidedScreenOutcome(kind,guidedAnswers(n,i=>i<end?'0':'1'));assert.equal(r.score,0);assert.match(r.severity,/threshold not met/);
 }
});

test('MMSE verifies completed authorized original form and accepts only scores 0–30',()=>{
 const {ctx}=fixture(),base={gMMSECompleted:'on',gMMSEScore:'28',gMMSELanguage:'English',gMMSELimit:'Hearing limitation'};
 const r=ctx.guidedScreenOutcome('mmse',base);assert.equal(r.score,28);assert.equal(r.severity,'');assert.match(r.answers.join(' '),/Hearing limitation/);
 for(const invalid of ['','-1','31','25.5'])assert.equal(ctx.guidedScreenOutcome('mmse',{...base,gMMSEScore:invalid}),null);
 assert.equal(ctx.guidedScreenOutcome('mmse',{...base,gMMSECompleted:''}),null);
 assert.equal(ctx.guidedScreenOutcome('mmse',{...base,gMMSEScore:'0'}).score,0);
 assert.equal(ctx.scoreResultTemplate('mmse',{resultSource:'Outside record',resultTotal:'30'}).score,30);
});

test('new screening results populate encounter text and retain item responses in the chart',()=>{
 const {ctx,patient}=fixture(),n=note('init','Psychiatry'),base={resultSource:'Clinician-administered',resultDate:'2026-12-21'};
 const records=[['asrs',guidedAnswers(6,'4')],['mmse',{gMMSECompleted:'on',gMMSEScore:'27'}],['vanderbiltParent',guidedAnswers(55,i=>i<47?'2':'4')],['vanderbiltTeacher',guidedAnswers(43,i=>i<35?'0':'1')]];
 patient.screenings=records.map(([kind,d],i)=>({id:'r'+i,kind,encounter:n.id,review:{by:'Clinician'},...ctx.guidedScreenRecord(kind,{...base,...d})}));
 patient.screenings.push({id:'phq2',kind:'phq2',encounter:n.id,score:3,severity:'Positive depression screen; follow up with PHQ-9 and clinical assessment',review:{by:'Clinician'},answers:[2,1]});
 ctx.syncEncounterScreenings(n);const rendered=ctx.buildText(n);
 for(const expected of ['ASRS v1.1 · Adult ADHD 6/6','MMSE 27/30','Vanderbilt · Parent ADHD 36/54','Vanderbilt · Teacher ADHD 0/54','PHQ-2 3/6'])assert.ok(rendered.includes(expected),expected);
 assert.doesNotMatch(rendered,/Item 1 response/);assert.equal(patient.screenings[2].answers.filter(x=>x.startsWith('Item ')).length,55);
 assert.equal(ctx.screeningSignGuard(n),'');
 patient.screenings[2].review=null;assert.match(ctx.screeningSignGuard(n),/Review all associated/);
 n.signedBody={body:'Signed original note'};patient.screenings.push({kind:'phq2',id:'later',encounter:n.id,score:6});ctx.syncEncounterScreenings(n);assert.equal(n.screeningSnapshot.length,5);assert.equal(n.signedBody.body,'Signed original note');
});

const patientReadyKeys=['phq','phq2','gad','cssrs','pcl5','auditc','dast10','asrs','mdq'];
function patientForms(ctx){
 vm.runInContext(script.slice(script.indexOf('function screeningScore('),script.indexOf('function screeningResultText('))+'\n'+script.slice(script.indexOf('function screenQuestionnaire('),script.indexOf('function validCheckin('))+'\nconst phqGadSource="https://example.invalid";',ctx);
}
test('all self-report standard tools are ready to assign without custom templates; cognitive and informant tools are not',()=>{
 const {ctx}=fixture();patientForms(ctx);
 assert.deepEqual(Array.from(ctx.checkedScreeners(patientReadyKeys)),patientReadyKeys);
 for(const [k,n] of [['pcl5',20],['auditc',3],['dast10',10],['asrs',6],['mdq',13]]){
  assert.match(ctx.screenConfigFields([]),new RegExp('name="screen_'+k+'"'));
  const html=ctx.screenQuestionnaire(k,true);
  for(let i=0;i<n;i++)assert.ok(html.includes('name="gq'+i+'"'),k+' item '+i);
  assert.match(html,/Open the complete official questionnaire/);assert.match(html,/rel="noopener noreferrer"/);
  assert.match(html,/name="officialFormRead" required/);assert.doesNotMatch(html,/name="resultSource"|name="resultReviewed"|name="resultTotal"/);
 }
 const mdq=ctx.screenQuestionnaire('mdq',true);for(const field of ['gTogether','gImpact','gFamily','gPrior'])assert.ok(mdq.includes('name="'+field+'"'));
 for(const k of ['mmse','moca','aims','vanderbiltParent','vanderbiltTeacher','other']){
  assert.equal(ctx.checkedScreeners([k]).length,0);
  assert.equal(ctx.screenQuestionnaire(k,true),'');
  assert.equal(ctx.screeningScore(k,{resultTotal:'1',resultSource:'Clinician-administered'},true),null);
 }
});
test('patient versions validate required fields and use clinical scoring, not patient-supplied totals or interpretation',()=>{
 const {ctx}=fixture();patientForms(ctx);const read={officialFormRead:'on',resultSource:'Faked source',resultTotal:'99',resultFlag:'on',resultVersion:'fake-version',resultReviewed:'on'};
 const pcl={...read,...guidedAnswers(20,'4')};
 let r=ctx.screeningScore('pcl5',pcl,true);assert.equal(r.score,80);assert.match(r.severity,/provisional/);assert.equal(r.flag,false);assert.doesNotMatch(r.version,/fake-version/);
 assert.equal(ctx.screeningScore('pcl5',{...pcl,gq19:''},true),null);
 assert.equal(ctx.screeningScore('pcl5',{...pcl,officialFormRead:''},true),null);
 assert.equal(ctx.screeningScore('auditc',{...read,gq0:'0',gq1:'none',gq2:'0'},true).score,0);
 assert.equal(ctx.screeningScore('auditc',{...read,gq0:'0',gq1:'0',gq2:'0'},true),null);
 assert.equal(ctx.screeningScore('auditc',{...read,gq0:'1',gq1:'none',gq2:'0'},true),null);
 assert.equal(ctx.screeningScore('auditc',{...read,gq0:'4',gq1:'4',gq2:'4'},true).score,12);
 assert.equal(ctx.screeningScore('dast10',{...read,...guidedAnswers(10,'No'),gq2:'Yes'},true).score,0);
 assert.equal(ctx.screeningScore('dast10',{...read,...guidedAnswers(10,'Yes'),gq2:'No'},true).score,10);
 assert.equal(ctx.screeningScore('asrs',{...read,...guidedAnswers(6,i=>i<3?'2':i===3?'3':'0')},true).score,4);
 const mdq={...read,...guidedAnswers(13,i=>i<7?'Yes':'No'),gTogether:'Yes',gImpact:'Moderate'};
 assert.match(ctx.screeningScore('mdq',mdq,true).severity,/^Meets MDQ/);
 assert.match(ctx.screeningScore('mdq',{...mdq,gTogether:'No'},true).severity,/Does not meet/);
 assert.match(ctx.screeningScore('mdq',{...mdq,gImpact:'Minor'},true).severity,/Does not meet/);
 assert.equal(ctx.screeningScore('mdq',{...mdq,gImpact:''},true),null);
});

test('standard legacy aliases normalize to one assignable tool, retain old responses and clinic authorized wording without leaking between clinics',()=>{
 const {ctx,patient}=fixture();patient.clinic='c1';patient.screenings=[{kind:'x_old',appointment:'a1',score:5,answers:['yes']}];
 const template=(id,clinic,standard,retired)=>({id,clinic,kind:'screen',name:'Legacy MDQ',standard,items:Array.from({length:15},(_,i)=>'Authorized '+(i+1)),options:[['No',0],['Yes',1]],bands:[],retired});
 ctx.db={patients:[patient],templates:[template('old','c1','mdq'),template('other','c2','mdq')]};ctx.sc=()=>({types:[]});
 vm.runInContext(script.slice(script.indexOf('function syncCustomScreens('),script.indexOf('function lines('))+'\n'+fn('assignedScreeners')+'\n'+fn('pendingScreeners'),ctx);
 ctx.syncCustomScreens();assert.deepEqual(Array.from(ctx.checkedScreeners(['x_old','mdq'])),['mdq']);
 assert.equal(ctx.clinicianScreenKeys().filter(k=>k==='mdq'||k==='x_old').length,1);
 assert.equal(ctx.screeningResults(patient)[0].kind,'x_old');
 assert.equal(vm.runInContext('builtinStandardWording.mdq.items.length',ctx),15);
 const a={id:'a1',patient:'p1',screeners:['x_old','mdq','phq']};
 assert.deepEqual(Array.from(ctx.pendingScreeners(a)),['phq']);
 ctx.db.templates[0].retired='2026-12-21';ctx.syncCustomScreens();assert.deepEqual(Array.from(ctx.checkedScreeners(['x_old'])),['mdq']);assert.equal(ctx.screeningResults(patient).length,1);
 assert.equal(vm.runInContext('builtinStandardWording.mdq',ctx),undefined);
 ctx.clinicId='c2';ctx.syncCustomScreens();assert.deepEqual(Array.from(ctx.checkedScreeners(['x_old','x_other'])),['mdq']);assert.equal(ctx.screeningResults(patient).length,0);
});
test('Templates has one built-in catalog, with correct availability and no duplicate clinic standard rows',()=>{
 const {ctx}=fixture();
 ctx.panel=(title,sub,action,body)=>'<section><h2>'+title+'</h2>'+sub+action+body+'</section>';ctx.badge=s=>'<span>'+s+'</span>';ctx.empty=s=>s;
 ctx.customTemplates=()=>[{id:'s1',standard:'mdq',name:'Legacy MDQ',items:[],options:[]},{id:'c1',name:'Clinic questionnaire',items:['Question'],options:[['Yes',1]]}];
 vm.runInContext(script.slice(script.indexOf('function builtInScreensPanel('),script.indexOf('function stdScreenForm('))+'\n'+fn('tplScreensTab'),ctx);
 const h=ctx.tplScreensTab();assert.match(h,/Clinic screening tools/);assert.match(h,/Clinic questionnaire/);assert.doesNotMatch(h,/Legacy MDQ|Standard tools patients can complete|Not set up/);
 assert.equal((h.match(/Patient-ready<\/span>/g)||[]).length,9);assert.match(h,/Built-in screening tools/);assert.match(h,/Parent \/ teacher informant/);
});
test('a real patient submission saves only derived responses, links the actual appointment and remains awaiting clinical review',()=>{
 const {ctx,patient}=fixture(),n=note('pcfu');patient.clinic='c1';
 Object.assign(ctx,{noteDraft:n,screeningFormState:{scope:'scope',patient:'p1',kind:'asrs',encounter:'',appointment:'a1',patientEntry:true},clinicalSessionKey:()=>'scope',sessionBlocked:()=>false,external:false,screeningAppointment:id=>({id,patient:'p1',screeners:['asrs']}),screenAudit:()=>{},recordTransaction:fn=>{fn();return true},role:'Patient',uid:()=> 'patient-result',close:()=>{},render:()=>{},toast:msg=>{ctx.lastToast=msg},syncScheduleFromStorage:()=>{},patientScreenAllowed:()=>true,sc:()=>({types:[]})});
 patientForms(ctx);vm.runInContext(fn('assignedScreeners')+'\n'+fn('pendingScreeners')+'\n'+script.slice(script.indexOf('function saveScreening('),script.indexOf('function screenRecord(')),ctx);
 ctx.saveScreening({officialFormRead:'on',...guidedAnswers(6,'4'),resultReviewed:'on',resultSource:'Outside record',resultDate:'2020-01-01',resultFlag:'on'});
 const r=patient.screenings[0];assert.equal(r.kind,'asrs');assert.equal(r.appointment,'a1');assert.equal(r.score,6);assert.equal(r.review,null);assert.equal(r.source,'Patient self-report');assert.equal(r.date,'2026-12-21');assert.equal(r.flag,false);
 ctx.syncEncounterScreenings(n);assert.match(ctx.buildText(n),/ASRS v1.1 · Adult ADHD 6\/6/);assert.match(ctx.screeningSignGuard(n),/Review all associated/);
 assert.equal(ctx.pendingScreeners({id:'a1',patient:'p1',screeners:['asrs']}).length,0);
 ctx.screeningFormState={scope:'scope',patient:'p1',kind:'asrs',encounter:'',appointment:'a1',patientEntry:true};ctx.saveScreening({officialFormRead:'on',...guidedAnswers(6,'4')});assert.equal(patient.screenings.length,1);
});

const apiSource=fs.readFileSync(path.join(__dirname,'../lib/api.mjs'),'utf8');
const apiSlice=(start,end)=>apiSource.slice(apiSource.indexOf(start),apiSource.indexOf(end,apiSource.indexOf(start)));
const document=(coll,item,patient='')=>({_id:coll+'__'+item.id,clinic:item.clinic||item.id,patient,coll,data:JSON.stringify(item)});
test('patient DB projection includes only assigned and online-bookable screening templates, not SOAP or other-clinic templates',()=>{
 const ctx=vm.createContext({});
 vm.runInContext(apiSlice('function patientScreenTemplateDocs(','// Everything this person may see'),ctx);
 const me={clinic:'c1',recordId:'p1'},clinic=document('clinics',{id:'c1',scheduling:{types:[{id:'t1',screeners:['x_default']},{id:'online',online:true,active:true,screeners:['x_bookable']}]}}),own=[
  document('appointments',{id:'a1',clinic:'c1',patient:'p1',screeners:['mdq','x_old']},'p1'),
  document('appointments',{id:'a2',clinic:'c1',patient:'p1',typeId:'t1'},'p1'),
  document('patients',{id:'p1',clinic:'c1',screenings:[{kind:'x_history'}]},'p1'),
  document('appointments',{id:'wrong',clinic:'c1',patient:'p2',screeners:['x_secret']},'p2')];
 const tpl=(id,standard,extra={})=>document('templates',{id,clinic:'c1',kind:'screen',name:id,standard,items:['Q'],options:[['Yes',1]],updatedBy:'Staff name',...extra});
 const candidates=[tpl('old','mdq'),tpl('current','mdq'),tpl('default',''),tpl('bookable',''),tpl('history','',{retired:'y'}),tpl('secret',''),tpl('soap','',{kind:'note'}),tpl('other','mdq',{clinic:'c2'})];
 const visible=ctx.patientScreenTemplateDocs(me,own,clinic,candidates).map(x=>JSON.parse(x.data));
 assert.deepEqual(Array.from(visible.map(t=>t.id)),['old','current','default','bookable','history']);
 assert.ok(visible.every(t=>!Object.hasOwn(t,'updatedBy')&&t.kind==='screen'&&t.clinic==='c1'));
});
test('email request only sends when eligible assigned results remain outstanding; private link respects tenant without requiring portal access',async()=>{
 const ctx=vm.createContext({console,notifyTimes:new Map(),mailConfigured:true,SITE:'https://ehr.example.invalid',clinicTz:()=> 'America/Chicago',normEmail:x=>String(x||'').trim().toLowerCase(),emailOk:x=>x.includes('@'),HttpError:class extends Error{constructor(status,m){super(m);this.status=status}},Date});
 const clinic={id:'c1',scheduling:{types:[]},portalVisibility:{defaults:{appointments:true}}};
 const patient={id:'p1',clinic:'c1',email:'test@example.invalid',dob:'1980-01-01',portalAccess:{status:'Enabled'},screenings:[]};
 const date=new Date(Date.now()+864e5).toISOString().slice(0,10);
 const a={id:'a1',clinic:'c1',patient:'p1',date,status:'Scheduled',screeners:['mdq','x_old','mmse']};
 const templates=[{id:'old',clinic:'c1',kind:'screen',standard:'mdq',items:['Q'],options:[['Yes',1]]}];
 const mail=[];ctx.sendMail=async x=>mail.push(x);ctx.store={query:async()=>templates.map(t=>document('templates',t))};ctx.issueQuestionnaireLink=async()=>ctx.SITE+'/questionnaires#'+'T'.repeat(32);
 ctx.readRecord=async (coll,id)=>coll==='appointments'&&id==='a1'?{clinic:'c1',item:a}:coll==='patients'&&id==='p1'?{clinic:'c1',item:patient}:coll==='clinics'&&id==='c1'?{clinic:'c1',item:clinic}:null;
 vm.runInContext(apiSlice('function pendingPatientQuestionnaires(','export { HttpError };').replace('export async function notifyScreeningAssignment','async function notifyScreeningAssignment'),ctx);
 assert.deepEqual(Array.from(ctx.pendingPatientQuestionnaires(a,patient,clinic,templates)),['mdq']);
 const staff={kind:'staff',role:'Clinician',clinic:'c1',recordId:'s1'};
 await assert.rejects(ctx.notifyScreeningAssignment({kind:'patient',clinic:'c1'},{appointment:'a1'}),e=>e.status===403);
 await assert.rejects(ctx.notifyScreeningAssignment({...staff,clinic:'c2'},{appointment:'a1'}),e=>e.status===404);
 patient.portalVisibility={overrides:{appointments:'hide'}};patient.portalAccess.status='No access';
 ctx.mailConfigured=false;await assert.rejects(ctx.notifyScreeningAssignment(staff,{appointment:'a1'}),/not configured/);ctx.mailConfigured=true;
 const sent=await ctx.notifyScreeningAssignment(staff,{appointment:'a1'});assert.equal(sent.sent,true);assert.equal(mail.length,1);assert.match(mail[0].text,/https:\/\/ehr\.example\.invalid\/questionnaires#/);assert.doesNotMatch(mail[0].text,/MDQ|MMSE|a1|p1/);assert.match(mail[0].html,/No patient portal account is needed/);
 patient.screenings=[{kind:'x_old',appointment:'a1'}];assert.equal(ctx.pendingPatientQuestionnaires(a,patient,clinic,templates).length,0);
 await assert.rejects(ctx.notifyScreeningAssignment(staff,{appointment:'a1'}),/No assigned questionnaires/);assert.equal(mail.length,1);
});

test('every newly assignable screening uses clickable, initially unselected answer choices for patients and clinicians',()=>{
 const {ctx}=fixture();patientForms(ctx);
 for(const [kind,count] of [['mdq',13],['pcl5',20],['auditc',3],['dast10',10],['asrs',6]]){
  for(const patientEntry of [true,false]){
   const html=ctx.screenQuestionnaire(kind,patientEntry);
   for(let i=0;i<count;i++){
    const n='gq'+i;
    const controls=[...html.matchAll(new RegExp('<input type="radio" name="'+n+'" value="([^"]*)" ([^>]*)>','g'))];
    assert.ok(controls.length>=2,kind+' '+n);
    assert.ok(controls.every(m=>m[2].includes('required')&&!m[2].includes('checked')));
    assert.doesNotMatch(html,new RegExp('<(?:select|textarea)[^>]*name="'+n+'"'));
    if(kind==='mdq'||kind==='dast10')assert.deepEqual(controls.map(m=>m[1]),['Yes','No']);
    else assert.ok(controls.some(m=>m[1]==='0'));
   }
  }
 }
 const m=ctx.screenQuestionnaire('mdq',true);
 assert.match(m,/type="radio" name="gFamily" value=""/);assert.match(m,/type="radio" name="gPrior" value="Yes"/);
 assert.match(ctx.screenQuestionnaire('auditc',true),/type="radio" name="gq1" value="none"/);
 assert.match(ctx.screenQuestionnaire('asrs',true),/Very often/);
 assert.match(ctx.screenQuestionnaire('pcl5',true),/Extremely/);
});

function deliveryFixture(){
 const {ctx,patient}=fixture();const appts=[];const events=[];const type={id:'t1',name:'Initial evaluation',duration:20,active:true,modes:['In person'],screeners:['phq','asrs']};
 Object.assign(patient,{name:'Fictional Patient',dob:'1980-01-01',email:'patient@example.invalid',phone:'6155550123',smsConsent:'Yes',portalAccess:{status:'Enabled'}});
 Object.assign(ctx,{
  page:'schedule',db:{appointments:appts,patients:[patient],audit:[]},clinicId:'c1',screeningAppointment:id=>appts.find(a=>a.id===id),sc:()=>({types:[type]}),
  canAssignScreeners:()=>true,canAssignCheckinScreeners:()=>true,portalAllowed:p=>p?.portalAccess?.status==='Enabled',
  effectivePages:()=>['schedule'],activeTypes:()=>[type],activeProviders:()=>[{name:'Clinician'}],staffDefaultMode:()=> 'In person',staffModeOpts:()=>[['In person','In person']],typeById:()=>type,
  scoped:k=>k==='appointments'?appts:k==='patients'?[patient]:[],clinicNow:()=>({date:'2026-12-21'}),scheduleDate:'2026-12-21',canRegisterPatient:()=>true,staffPatientPicker:()=>'<input name="patient">',
  modal:(title,html,form,button)=>{ctx.modalResult={title,html,form,button}},callout:s=>s,updateStaffSlots:()=>{},staffOverrideToggle:()=>{},syncScheduleFromStorage:()=>{},
  uid:()=> 'appt-new',isTime:v=>/^\d\d:\d\d$/.test(v),providerFits:()=>true,a0mode:()=>'',audit:()=>events.push('schedule persisted'),close:()=>{},render:()=>{},
  clinicalSessionKey:()=> 'staff-c1',sessionBlocked:()=>false,confirm:()=>true,toast:m=>events.push(m),window:{EDGE_REAL:{},EdgeSync:{flush:async()=>events.push('flush')},EdgeAuth:{api:async(path,r)=>{const d=JSON.parse(r.body);events.push(d);return {sent:true,status:'queued'}}}},
 });
 vm.runInContext(fn('assignedScreeners')+'\n'+fn('pendingScreeners')+'\n'+fn('eligiblePatientScreenAppointment')+'\n'+script.slice(script.indexOf('function screenDeliveryReason('),script.indexOf('function syncEncounterScreenings('))+'\n'+fn('appointmentForm')+'\n'+fn('saveStaffAppointment')+'\n'+fn('checkinScreenPanel'),ctx);
 return {ctx,patient,type,events,appts};
}
test('appointment form lists every patient-ready screening, check-in defaults and unselected delivery choices',()=>{
 const {ctx,patient}=deliveryFixture();
 ctx.appointmentForm(null,'p1');let h=ctx.modalResult.html;
 for(const k of patientReadyKeys)assert.match(h,new RegExp('name="screen_'+k+'"'));
 for(const k of ['aims','mmse','moca','vanderbiltParent','vanderbiltTeacher'])assert.doesNotMatch(h,new RegExp('name="screen_'+k+'"'));
 assert.match(h,/name="screen_phq" type="checkbox" checked/);assert.match(h,/name="screen_asrs" type="checkbox" checked/);
 assert.match(h,/name="sendScreen_email" [^>]*>/);assert.match(h,/name="sendScreen_sms" [^>]*>/);
 assert.doesNotMatch(h,/name="sendScreen_(?:email|sms)"[^>]*checked/);
 patient.smsOptOut=true;ctx.appointmentForm(null,'p1');h=ctx.modalResult.html;
 assert.match(h,/name="sendScreen_sms" disabled/);assert.match(h,/opted out/);
 assert.doesNotMatch(h,/name="sendScreen_email" disabled/);
 patient.portalAccess.status='No access';ctx.appointmentForm(null,'p1');h=ctx.modalResult.html;
 assert.doesNotMatch(h,/name="sendScreen_email" disabled/);assert.match(h,/name="sendScreen_sms" disabled/);patient.smsOptOut=false;ctx.appointmentForm(null,'p1');assert.doesNotMatch(ctx.modalResult.html,/name="sendScreen_(?:email|sms)" disabled/);
});
test('saving a new appointment assigns all chosen questionnaires, exposes them at check-in, and sends selected channels only after persistence',async()=>{
 const {ctx,appts,events}=deliveryFixture();
 ctx.panel=(title,sub,action,body)=>title+sub+body;ctx.badge=x=>x;
 await ctx.saveStaffAppointment({patient:'p1',typeId:'t1',date:'2026-12-21',time:'10:00',duration:'20',mode:'In person',provider:'Clinician',screenAssignmentPresent:'yes',screen_mdq:'on',screen_dast10:'on',sendScreen_sms:'on',sendScreen_email:'on'});
 assert.equal(appts.length,1);assert.deepEqual(Array.from(appts[0].screeners),['dast10','mdq']);
 assert.deepEqual(events.slice(0,2),['schedule persisted','flush']);
 for(const [i,channel] of ['email','sms'].entries()){let d=events[2+i];assert.equal(d.appointment,'appt-new');assert.equal(d.patient,'p1');assert.equal(d.channel,channel);assert.deepEqual(d.tools,['dast10','mdq']);}
 const h=ctx.checkinScreenPanel(appts[0]);assert.match(h,/screenpatient:appt-new:dast10/);assert.match(h,/screenpatient:appt-new:mdq/);
 assert.doesNotMatch(h,/screenpatient:appt-new:phq/);
});
test('check-in-only scheduling never triggers delivery; a failed email does not prevent a selected SMS',async()=>{
 const {ctx,appts,events}=deliveryFixture();const base={patient:'p1',typeId:'t1',date:'2026-12-21',time:'10:00',duration:'20',mode:'In person',provider:'Clinician',screenAssignmentPresent:'yes',screen_pcl5:'on'};
 await ctx.saveStaffAppointment(base);assert.equal(appts.length,1);assert.ok(!events.some(x=>typeof x==='object'));assert.deepEqual(Array.from(appts[0].screeners),['pcl5']);
 ctx.window.EdgeAuth.api=async (path,r)=>{let d=JSON.parse(r.body);events.push(d);if(d.channel==='email')throw Error('Email unavailable');return {sent:true}};
 await ctx.deliverScreeners(appts[0].id,['email','sms']);assert.match(events.at(-1),/Email unavailable.*SMS: submitted/);
 const before=events.length;ctx.window.EdgeSync.flush=async()=>{appts[0].patient='other'};await ctx.deliverScreeners(appts[0].id,['sms']);assert.equal(events.slice(before).filter(x=>typeof x==='object').length,0);
});
test('SMS endpoint checks saved assignment, expected patient, clinic, consent and opt-outs, and sends only a generic private questionnaire link',async()=>{
 const ctx=vm.createContext({console,notifyTimes:new Map(),mailConfigured:true,SITE:'https://ehr.example.invalid',clinicTz:()=> 'America/Chicago',normEmail:x=>String(x||'').trim(),emailOk:x=>x.includes('@'),e164:x=>/^\+?\d{10,15}$/.test(String(x||''))?x:'',smsConfigured:()=>true,HttpError:class extends Error{constructor(status,m){super(m);this.status=status}},Date});
 const clinic={id:'c1',portalVisibility:{defaults:{appointments:true}}},p={id:'p1',dob:'1980-01-01',phone:'6155550123',smsConsent:'Yes',email:'',portalAccess:{status:'Enabled'},screenings:[]},a={id:'a1',clinic:'c1',patient:'p1',date:new Date(Date.now()+864e5).toISOString().slice(0,10),status:'Scheduled',screeners:['phq2','pcl5','asrs','mdq']};
 const msgs=[];ctx.store={query:async()=>[]};ctx.issueQuestionnaireLink=async()=>ctx.SITE+'/questionnaires#'+'T'.repeat(32);ctx.textPatient=async(pat,kind,makeBody,extra)=>{msgs.push({id:pat.item.id,kind,body:makeBody('Clinic'),extra});return {status:'queued'}};
 ctx.readRecord=async(coll,id)=>coll==='appointments'&&id==='a1'?{clinic:'c1',item:a}:coll==='patients'&&id==='p1'?{clinic:'c1',item:p}:coll==='clinics'&&id==='c1'?{clinic:'c1',item:clinic}:null;
 vm.runInContext(apiSlice('function pendingPatientQuestionnaires(','export { HttpError };').replace('export async function notifyScreeningAssignment','async function notifyScreeningAssignment'),ctx);
 const staff={kind:'staff',role:'Front desk',clinic:'c1',recordId:'s1'},body={appointment:'a1',patient:'p1',channel:'sms',tools:['phq2','pcl5','asrs','mdq']};
 await assert.rejects(ctx.notifyScreeningAssignment({...staff,clinic:'c2'},body),e=>e.status===404);
 await assert.rejects(ctx.notifyScreeningAssignment({kind:'patient',clinic:'c1'},body),e=>e.status===403);
 await assert.rejects(ctx.notifyScreeningAssignment(staff,{...body,patient:'other'}),e=>e.status===409);
 await assert.rejects(ctx.notifyScreeningAssignment(staff,{...body,tools:['phq2']}),e=>e.status===409);
 await assert.rejects(ctx.notifyScreeningAssignment(staff,{...body,channel:'fax'}),e=>e.status===400);
 p.smsConsent='No';await assert.rejects(ctx.notifyScreeningAssignment(staff,body),/OK to text/);p.smsConsent='Yes';p.smsOptOut=true;await assert.rejects(ctx.notifyScreeningAssignment(staff,body),/opted out/);p.smsOptOut=false;
 p.portalAccess.status='No access';
 ctx.smsConfigured=()=>false;await assert.rejects(ctx.notifyScreeningAssignment(staff,body),/isn't connected/);ctx.smsConfigured=()=>true;
 assert.equal(msgs.length,0);
 const res=await ctx.notifyScreeningAssignment(staff,body);assert.equal(res.status,'queued');assert.equal(res.channel,'sms');assert.equal(msgs.length,1);assert.equal(msgs[0].kind,'questionnaire');assert.equal(msgs[0].extra.appointment,'a1');assert.match(msgs[0].body,/https:\/\/ehr\.example\.invalid\/questionnaires#/);assert.match(msgs[0].body,/Reply STOP/);assert.doesNotMatch(msgs[0].body,/phq2|pcl5|asrs|mdq|p1|a1|6155550123|Clinic/);
 for(let i=0;i<4;i++)await ctx.notifyScreeningAssignment(staff,body);
 await assert.rejects(ctx.notifyScreeningAssignment(staff,body),e=>e.status===429);assert.equal(msgs.length,5);
 p.screenings=a.screeners.map(kind=>({kind,appointment:a.id}));await assert.rejects(ctx.notifyScreeningAssignment(staff,body),/No assigned questionnaires/);
});
