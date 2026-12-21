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
 const code=definitions+'\n'+['checkedScreeners','screenConfigFields','screenKeysFromForm','screeningResults','screeningResultText','screeningText','syncEncounterScreenings','screeningSignGuard','screenResultRow','screenToolPicker','encounterScreenings','psyScreenRow','dataReviewed','dataReviewedText','reviewableResults','resultSummary','buildText','captureGuided'].map(fn).join('\n')+'\n'+rmb;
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
  assert.doesNotMatch(ctx.screenConfigFields([]),new RegExp('name="screen_'+k+'"'));
  assert.equal(Array.from(ctx.checkedScreeners([k])).length,0);
  assert.equal(Array.from(ctx.screenKeysFromForm({['screen_'+k]:true})).length,0);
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
 ctx.screeningFormState={scope:'scope',patient:'p1',kind:'pcl5',encounter:'n1',appointment:'a1',patientEntry:true};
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
  assert.equal(ctx.checkedScreeners([k]).length,0);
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
