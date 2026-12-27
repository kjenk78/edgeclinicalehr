const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const workspace=fs.readFileSync(path.join(__dirname,'../dist/workspace.html'),'utf8');
const api=fs.readFileSync(path.join(__dirname,'../lib/api.mjs'),'utf8');
const server=fs.readFileSync(path.join(__dirname,'../server.mjs'),'utf8');
const sync=fs.readFileSync(path.join(__dirname,'../dist/edge-app.js'),'utf8');
const segment=(s,a,b)=>s.slice(s.indexOf(a),s.indexOf(b,s.indexOf(a)));
const line=(s,a)=>s.slice(s.indexOf(a),s.indexOf('\n',s.indexOf(a)));
const clone=x=>JSON.parse(JSON.stringify(x));
const HttpError=class extends Error{constructor(status,msg){super(msg);this.status=status}};
const clinic=(id,status='Active')=>({id,name:'Fictional '+id,access:{status,history:[]},scheduling:{types:[{id:'t1'}]},phone:'5550000000'});
const staff=(id,c,status='Active')=>({id,clinic:c,role:'Clinician',access:{status,grants:[],history:[]}});
const admin={kind:'admin',uid:'admin1',email:'admin@example.invalid',role:'Administrator'};
const doc=(coll,item)=>({coll,rid:item.id,clinic:coll==='clinics'?item.id:item.clinic,patient:coll==='patients'?item.id:'',data:JSON.stringify(item)});
function serverFixture(){
 const data=new Map(),writes=[];
 function put(coll,item){data.set('records/'+coll+'__'+item.id,doc(coll,item))}
 put('clinics',clinic('c1'));put('clinics',clinic('c2'));
 put('staff',staff('s1','c1'));put('staff',staff('s2','c1','Suspended'));put('staff',staff('s3','c2'));
 put('patients',{id:'p1',clinic:'c1',dob:'2000-01-01',portalAccess:{status:'Enabled'}});
 const store={query:async()=>[],get:async(c,id)=>clone(data.get(c+'/'+id)??null),commit:async batch=>{writes.push(clone(batch));for(let w of batch)if(w.delete)data.delete(w.coll+'/'+w.id);else data.set(w.coll+'/'+w.id,clone(w.fields))}};
 const ctx=vm.createContext({store,crypto,Date,Buffer,HttpError,MAX_ITEM_BYTES:900000,docId:(c,id)=>c+'__'+id,console,verifyIdToken:async token=>({uid:token,email:token+'@example.invalid'}),checkWorkforceMfa:()=>{},memberships:async email=>email==='multi@example.invalid'?[{clinic:'c2',recordId:'s3'}]:[],OWNER_EMAIL:'',publicLimit:()=>{},tokenId:x=>x,LINK_MAX_TRIES:5});
 const body=segment(api,'function normalizedClinicAccess(','// Staff records decide')+'\n'+segment(api,'async function readRecord(','async function ensureFirstClinic()').replace('export async function session','async function session')+'\n'+segment(api,'export async function setClinicStatus(','// Organization administrator only: permanently delete').replace('export async function setClinicStatus','async function setClinicStatus')+'\n'+segment(api,'async function checkLink(','// ---- Photo ID');
 vm.runInContext(body,ctx);
 function item(coll,id){return JSON.parse(data.get('records/'+coll+'__'+id).data)}
 return {ctx,data,put,item,writes};
}
const change=(id='c1',status='Suspended',expected='Active')=>({clinic:id,status,expected,category:'Compliance concern',reason:'Fictional access test',confirmed:true});
test('clinic-wide suspension and staff clinic-site linking have distinct actions, form names, and handlers',()=>{
 assert.match(workspace,/\?"Restore access":"Suspend clinic","clinicsuspend:"\+c\.id/);
 assert.match(workspace,/\?"Clinic sites":"Add clinic site","clinicaccess:"\+u\.id/);
 for(const k of ['clinicSuspensionForm','saveClinicSuspension','clinicAccessForm','saveClinicAccess'])assert.equal((workspace.match(new RegExp('function '+k+'\\(','g'))||[]).length,1,k);
 assert.match(workspace,/cmd==="clinicsuspend"\)clinicSuspensionForm\(id\)/);
 assert.match(workspace,/cmd==="clinicaccess"\)clinicAccessForm\(id\)/);
 assert.match(workspace,/t==="clinicsuspend"\)saveClinicSuspension\(d\)/);
 assert.match(workspace,/t==="clinicaccess"\)saveClinicAccess\(d\)/);
 assert.match(workspace,/orgAdmin\(\)&&\["nav","navgroup","close","about","clinicsuspend"/);
 assert.match(workspace,/orgAdmin\(\)&&\["clinicsuspend","clinicaccess","staffaccess"/);
 assert.match(server,/path === "\/api\/admin\/clinic-status" && req.method === "POST"\) \{ const b = await readBody\(req, 8192\), out = await setClinicStatus\(me, b\);.*return out; \}/);
});
function clientFixture(real=true){
 const data={clinics:[clinic('c1'),clinic('c2')],staff:[staff('s1','c1','Suspended')],audit:[]},events=[];
 const ctx=vm.createContext({db:data,role:'Administrator',assignedLogin:null,staffPreviewId:'',external:false,clinicId:'c1',page:'accessconsole',previewAccount:()=>null,
 portalEnabled:()=>true,P:()=>null,console,Date,modal:(title,html,form,label)=>events.push({title,html,form,label}),callout:x=>x,esc:x=>String(x),select:(l,n,opts)=>'<select name="'+n+'"></select>',area:(l,n)=>'<textarea name="'+n+'"></textarea>',hid:(n,v)=>'<input name="'+n+'" value="'+v+'">',
 toast:m=>events.push(m),close:()=>events.push('close'),render:()=>events.push('render'),normalizeStaffAccess:()=>{},accessActor:()=> 'Administrator',recordTransaction:fn=>{fn();return true},
 window:real?{EDGE_REAL:{me:{kind:'admin'}},EdgeSync:{flushConfirmed:async()=>events.push('flush'),accept:(coll,it)=>{let i=data[coll].findIndex(x=>x.id===it.id);if(i<0)data[coll].push(clone(it));else data[coll][i]=clone(it)}},EdgeAuth:{api:async(url,r)=>{const d=JSON.parse(r.body);events.push({url,d});const c=clone(data.clinics.find(x=>x.id===d.clinic));c.access.status=d.status;return {clinic:c,audit:{id:'audit-'+d.status,clinic:c.id,msg:'status updated'}}}}}:{}
 });
 vm.runInContext(line(workspace,'function orgAdmin()')+'\n'+line(workspace,'function clinicSuspended()')+'\n'+line(workspace,'function sessionBlocked()')+'\n'+line(workspace,'function accessEvent(')+'\n'+segment(workspace,'function clinicSuspensionForm(','function staffAccessForm('),ctx);
 return {ctx,data,events};
}
const form=(next='Suspended',expected='Active')=>({id:'c1',next,expected,category:'Compliance concern',reason:'Reason',confirmed:'on'});
test('console opens the correct confirmation and allows restore even while selected site is suspended',async()=>{
 const {ctx,data,events}=clientFixture();
 ctx.clinicSuspensionForm('c1');assert.equal(events[0].form,'clinicsuspend');assert.equal(events[0].label,'Suspend clinic');assert.match(events[0].html,/name="expected" value="Active"/);
 await ctx.saveClinicSuspension(form());assert.equal(data.clinics[0].access.status,'Suspended');assert.equal(data.clinics[1].access.status,'Active');assert.equal(ctx.sessionBlocked(),true);assert.equal(ctx.orgAdmin(),true);
 assert.equal(events[1],'flush');assert.equal(events[2].url,'/api/admin/clinic-status');assert.equal(events[2].d.confirmed,true);
 ctx.clinicSuspensionForm('c1');assert.equal(events.at(-1).label,'Restore clinic');assert.match(events.at(-1).html,/name="expected" value="Suspended"/);
 await ctx.saveClinicSuspension(form('Active','Suspended'));assert.equal(data.clinics[0].access.status,'Active');assert.equal(ctx.sessionBlocked(),false);assert.equal(data.staff[0].access.status,'Suspended');
});
test('client never marks clinic suspended on rejected flush, failed server response, or missing confirmation',async()=>{
 const {ctx,data,events}=clientFixture();
 ctx.window.EdgeSync.flushConfirmed=async()=>{throw Error('Other changes have not saved.')};
 await ctx.saveClinicSuspension(form());assert.equal(data.clinics[0].access.status,'Active');assert.match(events.at(-1),/not saved/);assert.ok(!events.includes('close'));
 ctx.window.EdgeSync.flushConfirmed=async()=>{};
 ctx.window.EdgeAuth.api=async()=>{throw Error('Permission denied')};
 await ctx.saveClinicSuspension(form());assert.equal(data.clinics[0].access.status,'Active');assert.match(events.at(-1),/Permission denied/);
 await ctx.saveClinicSuspension({...form(),confirmed:''});assert.match(events.at(-1),/confirm/);assert.equal(data.audit.length,0);
 ctx.role='Subadministrator';await ctx.saveClinicSuspension(form());assert.match(events.at(-1),/organization administrator/);
});
test('preview suspension uses the separate local path, preserves records and restores',async()=>{
 const {ctx,data}=clientFixture(false);
 await ctx.saveClinicSuspension(form());assert.equal(data.clinics[0].access.status,'Suspended');assert.match(data.audit[0].msg,/Clinic suspended/);
 await ctx.saveClinicSuspension(form('Active','Suspended'));assert.equal(data.clinics[0].access.status,'Active');assert.equal(data.clinics[0].access.history.length,2);
});
test('dedicated server route rejects non-admin, missing confirmation, bad category and stale status; commits only the chosen clinic and audit',async()=>{
 const {ctx,item,writes}=serverFixture();
 await assert.rejects(ctx.setClinicStatus({kind:'staff',role:'Subadministrator'},change()),e=>e.status===403);
 await assert.rejects(ctx.setClinicStatus(admin,{...change(),confirmed:false}),e=>e.status===400);
 await assert.rejects(ctx.setClinicStatus(admin,{...change(),reason:''}),e=>e.status===400);
 await assert.rejects(ctx.setClinicStatus(admin,{...change(),category:'other'}),e=>e.status===400);
 await assert.rejects(ctx.setClinicStatus(admin,change('missing')),e=>e.status===404);assert.equal(writes.length,0);
 const r=await ctx.setClinicStatus(admin,change());assert.equal(r.clinic.access.status,'Suspended');assert.match(r.clinic.access.history[0].by,/admin@example.invalid/);assert.match(r.audit.msg,/Clinic suspended/);
 assert.equal(item('clinics','c1').access.status,'Suspended');assert.equal(item('clinics','c2').access.status,'Active');assert.equal(item('staff','s1').access.status,'Active');assert.equal(item('staff','s2').access.status,'Suspended');assert.equal(item('patients','p1').portalAccess.status,'Enabled');
 assert.deepEqual(writes[0].map(w=>w.fields.coll),['clinics','audit']);assert.deepEqual(item('clinics','c1').scheduling.types,[{id:'t1'}]);
 await assert.rejects(ctx.setClinicStatus(admin,change()),e=>e.status===409);
 const restored=await ctx.setClinicStatus(admin,change('c1','Active','Suspended'));assert.equal(restored.clinic.access.status,'Active');assert.equal(restored.clinic.access.history.length,2);assert.match(restored.clinic.access.history[0].kind,/restored/);assert.equal(item('staff','s2').access.status,'Suspended');
});
test('ordinary clinic saves cannot bypass the suspension endpoint or accidentally overwrite a newer status',()=>{
 const {ctx}=serverFixture(),old=clinic('c1'),current=clinic('c1','Suspended');current.access.history=[{by:'admin',kind:'Clinic suspended'}];
 for(const me of [admin,{kind:'staff',role:'Subadministrator',clinic:'c1'},{kind:'staff',role:'Front desk',clinic:'c1'}])assert.throws(()=>ctx.assertAllowed(me,'clinics',{clinic:'c1'},doc('clinics',current),false,old),e=>e.status===(me.kind==='admin'?409:403));
 assert.doesNotThrow(()=>ctx.assertAllowed(admin,'clinics',{clinic:'c1'},doc('clinics',current),false,{...current,phone:'1234567890'}));
 assert.doesNotThrow(()=>ctx.assertAllowed({kind:'staff',clinic:'c1',role:'Subadministrator'},'clinics',{clinic:'c1'},doc('clinics',{id:'c1'}),false,clinic('c1')));
 assert.match(api,/u\.coll !== "staff" && u\.coll !== "clinics"/);
});
test('suspended clinic rejects staff, patients and old public questionnaire links; linked staff can still use active clinic',async()=>{
 const {ctx,data}=serverFixture();
 for(const [uid,kind,id] of [['single','staff','s1'],['multi','staff','s1'],['patient','patient','p1'],['individual','staff','s2']])data.set('users/'+uid,{kind,recordId:id,clinic:'c1',role:kind==='patient'?'Patient':'Clinician',status:'Active'});
 data.set('users/owner',{kind:'admin',role:'Administrator',status:'Active'});
 const token='fictional-sign-token-123456';data.set('signLinks/'+token,{patient:'p1',clinic:'c1',attempts:'0',expiresAt:new Date(Date.now()+864e5).toISOString()});
 const req=(u,c)=>({headers:{authorization:'Bearer '+u,...(c?{'x-edge-clinic':c}:{})}});
 await ctx.setClinicStatus(admin,change());
 await assert.rejects(ctx.session(req('single')),e=>e.status===403&&/clinic/.test(e.message));
 await assert.rejects(ctx.session(req('patient')),e=>e.status===403);
 await assert.rejects(ctx.checkLink(token,'2000-01-01','fictional'),e=>e.status===403);
 await assert.rejects(ctx.session(req('multi','c1')),e=>e.status===403);
 assert.equal((await ctx.session(req('multi'))).clinic,'c2');assert.equal((await ctx.session(req('multi','c2'))).clinic,'c2');assert.equal((await ctx.session(req('owner'))).kind,'admin');
 await ctx.setClinicStatus(admin,change('c1','Active','Suspended'));
 assert.equal((await ctx.session(req('single'))).clinic,'c1');assert.equal((await ctx.session(req('patient'))).recordId,'p1');assert.equal((await ctx.checkLink(token,'2000-01-01','fictional')).pat.item.id,'p1');
 await assert.rejects(ctx.session(req('individual')),e=>e.status===403&&/staff account/.test(e.message));
});
test('clinic suspension prevents new no-login links and makes automatic reminder sweeps skip suspended clinics',()=>{
 assert.match(segment(api,'export async function createSignLink','async function checkLink'),/signClinic\.item\.access\?\.status === "Suspended"/);
 assert.match(segment(api,'async function textPatient','export async function smsStatus'),/clinic\.item\.access\?\.status === "Suspended"/);
 assert.match(segment(api,'export async function runSmsReminders','\/\/ ---- New-patient packet'),/c\.access\?\.status === "Suspended"/);
 assert.match(segment(api,'export async function runPacketReminders','// Email the patient'),/clinic\.item\.access\?\.status === "Suspended"/);
 assert.match(segment(api,'async function clinicBySlug','export async function publicLoginInfo'),/access\?\.status !== "Suspended"/);
 assert.match(sync,/async function flushConfirmed\(\)[\s\S]*?if \(failed\) throw new Error/);
});
