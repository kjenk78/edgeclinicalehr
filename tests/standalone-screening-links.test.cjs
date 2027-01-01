const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),crypto=require('node:crypto');
const src=fs.readFileSync(require('node:path').join(__dirname,'../lib/api.mjs'),'utf8');
const slice=(a,b)=>src.slice(src.indexOf(a),src.indexOf(b,src.indexOf(a)));
async function fixture(){
 const {createQuestionnaireCatalog}=await import('../lib/screening-questionnaires.mjs');
 const records=new Map(),mail=[],sms=[];
 const store={
  async get(c,id){return records.get(c+'/'+id)||null},
  async query(c,filters=[]){return [...records].filter(([k,v])=>k.startsWith(c+'/')&&filters.every(([f,x])=>v[f]===x)).map(([k,v])=>({...v,_id:k.slice(c.length+1)}))},
  async commit(rows){for(const r of rows)if(r.createOnly&&records.has(r.coll+'/'+r.id))throw Error('exists');for(const r of rows)records.set(r.coll+'/'+r.id,{...r.fields,_id:r.id});}
 };
 const put=(coll,id,item)=>records.set('records/'+coll+'__'+id,{clinic:item.clinic||item.id,patient:item.patient||item.id,coll,data:JSON.stringify(item)});
 const today=new Date(Date.now()+864e5).toISOString().slice(0,10);
 const p={id:'p',clinic:'c',dob:'1980-01-02',email:'test@example.invalid',phone:'6155550100',smsConsent:'Yes',portalAccess:{status:'No access'},portalVisibility:{overrides:{appointments:'hide'}},screenings:[]};
 const a={id:'a',clinic:'c',patient:'p',date:today,status:'Scheduled',screeners:['phq','gad','cssrs']};
 const c={id:'c',access:{status:'Active'},portalVisibility:{defaults:{appointments:false}}};
 put('patients','p',p);put('appointments','a',a);put('clinics','c',c);
 const context=vm.createContext({crypto,createQuestionnaireCatalog,store,Date,Intl,console,LINK_DAYS:7,LINK_MAX_TRIES:5,SITE:'https://ehr.example.invalid',tokenId:t=>crypto.createHash('sha256').update(String(t)).digest('hex'),publicLimit:()=>{},docId:(c,id)=>c+'__'+id,notifyTimes:new Map(),clinicTz:()=> 'America/Chicago',normEmail:x=>x||'',emailOk:x=>x.includes('@'),mailConfigured:true,smsConfigured:()=>true,e164:x=>x,sendMail:async x=>mail.push(x),textPatient:async(p,k,body)=>{sms.push(body());return{status:'queued'}},HttpError:class extends Error{constructor(status,m){super(m);this.status=status}}});
 vm.runInContext(slice('async function readRecord(','// Resolve the caller')+'\n'+slice('async function issueQuestionnaireLink(','export { HttpError };').replaceAll('export async function ','async function '),context);
 const staff={kind:'staff',clinic:'c',role:'Front desk',uid:'staff'};
 const send=async(channel='email')=>{await context.notifyScreeningAssignment(staff,{appointment:'a',patient:'p',channel});const text=channel==='email'?mail.at(-1).text:sms.at(-1);return /questionnaires#([A-Za-z0-9_-]{32})/.exec(text)[1]};
 return {context,p,a,c,put,store,records,mail,sms,send};
}
test('email and consented SMS work without any portal access and require DOB before forms are revealed',async()=>{
 const {context,p,send,mail,sms,records}=await fixture(),token=await send(),smsToken=await send('sms');
 assert.notEqual(token,smsToken);assert.equal(p.portalAccess.status,'No access');assert.doesNotMatch(mail[0].text.replace(token,'<random code>'),/PHQ|GAD|C-SSRS|1980/);assert.match(sms[0],/Reply STOP/);
 assert.ok(![...records.keys()].some(k=>k.includes(token)));
 await assert.rejects(context.openQuestionnaireLink({token,dob:'1981-01-01'},'ip'),e=>e.status===403);
 const open=await context.openQuestionnaireLink({token,dob:p.dob},'ip');
 assert.deepEqual(Array.from(open.questionnaires,x=>x.kind),['phq','gad','cssrs']);assert.deepEqual(Object.keys(open).sort(),["colors","questionnaires"]);assert.equal(open.colors,"");
 assert.ok(open.questionnaires.every(x=>x.html&&x.version&&!x.patient&&!x.appointment));
});
test('link scope, scoring, duplicates, expiration, appointment cancellation and assigned tool removal',async()=>{
 const {context,p,a,c,put,store,send}=await fixture(),token=await send(),body={token,dob:p.dob};
 const {questionnaires}=await context.openQuestionnaireLink(body,'ip'),phq=questionnaires[0];
 await assert.rejects(context.submitQuestionnaireLink({...body,kind:'mdq',version:phq.version,answers:{}},'ip'),e=>e.status===409);
 await assert.rejects(context.submitQuestionnaireLink({...body,kind:'phq',version:'wrong',answers:{}},'ip'),e=>e.status===409);
 await assert.rejects(context.submitQuestionnaireLink({...body,kind:'phq',version:phq.version,answers:{}},'ip'),e=>e.status===400);
 const answers=Object.fromEntries(Array.from({length:9},(_,i)=>['q'+i,i===8?'2':'0'])); answers.score='0';answers.flag='false';answers.review='true';
 const result=await context.submitQuestionnaireLink({...body,kind:'phq',version:phq.version,answers},'ip');assert.equal(result.saved,true);assert.equal(result.remaining.length,2);
 const chart=(await context.readRecord('patients','p')).item;assert.equal(chart.screenings[0].score,2);assert.equal(chart.screenings[0].flag,true);assert.equal(chart.screenings[0].review,null);assert.equal(chart.screenings[0].appointment,'a');
 // Saving an older patient chart does not erase a linked result.
 put('patients','p',{...p,screenings:[]});assert.equal((await context.readRecord('patients','p')).item.screenings.length,1);
 await assert.rejects(context.submitQuestionnaireLink({...body,kind:'phq',version:phq.version,answers},'ip'),e=>e.status===409);
 a.screeners=['cssrs'];put('appointments','a',a);assert.deepEqual(Array.from((await context.openQuestionnaireLink(body,'ip')).questionnaires,x=>x.kind),['cssrs']);
 a.status='Cancelled';put('appointments','a',a);await assert.rejects(context.openQuestionnaireLink(body,'ip'),e=>e.status===404);
 a.status='Scheduled';put('appointments','a',a);c.access.status='Suspended';put('clinics','c',c);await assert.rejects(context.openQuestionnaireLink(body,'ip'),e=>e.status===404);
 c.access.status='Active';put('clinics','c',c);const id=crypto.createHash('sha256').update(token).digest('hex'),link=await store.get('screeningLinks',id);await store.commit([{coll:'screeningLinks',id,fields:{...link,expiresAt:'2000-01-01'}}]);await assert.rejects(context.openQuestionnaireLink(body,'ip'),e=>e.status===404);
});
test('five incorrect DOB attempts lock a questionnaire link even if portal is disabled',async()=>{
 const {context,p,send}=await fixture(),token=await send();
 for(let i=0;i<5;i++)await assert.rejects(context.openQuestionnaireLink({token,dob:'1999-01-01'},'ip'),e=>e.status===403);
 await assert.rejects(context.openQuestionnaireLink({token,dob:p.dob},'ip'),e=>e.status===423);
});
test('all patient-ready instruments render the same validated answer controls; clinician-only tools are absent',async()=>{
 const {createQuestionnaireCatalog}=await import('../lib/screening-questionnaires.mjs');const c=createQuestionnaireCatalog([],'c');
 assert.deepEqual(c.keys,['phq','phq2','gad','cssrs','aestheticsIntake','pcl5','auditc','dast10','asrs','mdq']);
 for(const k of c.keys)assert.match(c.get(k).html,/<(?:select|input)/);
 assert.equal(c.get('moca'),null);assert.equal(c.get('aims'),null);
 assert.equal(c.score('cssrs',{q0:'No',q1:'No',q5:'No'}).flag,false);
 assert.equal(c.score('cssrs',{q0:'No',q1:'Yes',q2:'Yes',q3:'Yes',q4:'No',q5:'No'}).urgent,true);
 assert.equal(c.score('auditc',{gq0:'0',gq1:'none',gq2:'0',officialFormRead:'on'}).score,0);
});
test('aesthetics questionnaire uses generic private delivery and validated immutable patient responses',async()=>{
 const Q=require('../dist/aesthetics-intake.cjs'),{context,p,a,put,send,sms}=await fixture();a.screeners=[Q.KIND];put('appointments','a',a);
 const token=await send('sms'),body={token,dob:p.dob};
 assert.doesNotMatch(sms[0].replace(token,'<token>'),/aesthetic|toxin|filler|Kybella|1980/i);
 const form=(await context.openQuestionnaireLink(body,'ip')).questionnaires[0];assert.equal(form.kind,Q.KIND);
 const answers={treatment:Q.treatments[3],...Object.fromEntries(Q.items.map(([k])=>[k,'No'])),...Object.fromEntries(Q.fields.map(([k])=>[k,'None reported'])),swallow:'Yes',coldBlood:'Not sure'};
 await assert.rejects(context.submitQuestionnaireLink({...body,kind:Q.KIND,version:form.version,answers:{...answers,swallow:""}},'ip'),e=>e.status===400);
 await context.submitQuestionnaireLink({...body,kind:Q.KIND,version:form.version,answers},'ip');
 const saved=(await context.readRecord('patients','p')).item.screenings[0];
 assert.equal(saved.kind,Q.KIND);assert.equal(saved.review,null);assert.equal(saved.aestheticResponses.coldBlood,'Not sure');assert.match(saved.resultDetails,/Kybella/);assert.equal(saved.flag,false);
});
