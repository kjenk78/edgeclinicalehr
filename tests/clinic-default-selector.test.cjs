const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
const path=require('node:path');
const read=p=>fs.readFileSync(path.join(__dirname,'..',p),'utf8');
const workspace=read('dist/workspace.html'),api=read('lib/api.mjs'),auth=read('dist/edge-auth.js'),server=read('server.mjs');
const segment=(s,a,b)=>s.slice(s.indexOf(a),s.indexOf(b,s.indexOf(a)));
const clone=x=>JSON.parse(JSON.stringify(x));
const clinic=(id,status='Active')=>({id,name:'Fictional clinic '+id,specialty:'Primary care',address:'Example Street',phone:'5550100',fax:'5550101',access:{status,history:[]},scheduling:{timezone:'America/Chicago',providers:[]}});
function fixture(){
 const data=new Map(),commits=[],store={get:async(c,id)=>clone(data.get(c+'/'+id)??null),commit:async writes=>{commits.push(clone(writes));for(const w of writes)data.set(w.coll+'/'+w.id,clone(w.fields))}};
 for(const c of [clinic('c1','Suspended'),clinic('c2'),clinic('c3')])data.set('records/clinics__'+c.id,{coll:'clinics',clinic:c.id,data:JSON.stringify(c)});
 for(const [id,c,status] of [['s2','c2','Active'],['s3','c3','Suspended']])data.set('records/staff__'+id,{coll:'staff',clinic:c,data:JSON.stringify({id,clinic:c,role:'Clinician',access:{status}})});
 data.set('users/admin',{kind:'admin',role:'Administrator',status:'Active',email:'admin@example.invalid',defaultClinic:'c2'});data.set('users/staff',{kind:'staff',clinic:'c2',recordId:'s2',role:'Clinician',status:'Active',email:'staff@example.invalid'});
 const ctx=vm.createContext({store,HttpError:class extends Error{constructor(status,msg){super(msg);this.status=status}},docId:(c,id)=>c+'__'+id,verifyIdToken:async token=>({uid:token,email:token+'@example.invalid'}),memberships:async()=>[],checkWorkforceMfa:()=>{},OWNER_EMAIL:''});
 vm.runInContext(segment(api,'async function readRecord(','async function ensureFirstClinic()').replace('export async function session','async function session')+'\n'+segment(api,'export async function setDefaultClinic(','export async function saveRecords(').replace('export async function setDefaultClinic','async function setDefaultClinic'),ctx);
 return {ctx,data,commits};
}
test('administrator default is persisted per account and returned at login without changing clinic records',async()=>{
 const {ctx,data,commits}=fixture(),me={kind:'admin',uid:'admin'};
 assert.equal((await ctx.session({headers:{authorization:'Bearer admin'}})).defaultClinic,'c2');
 assert.equal((await ctx.setDefaultClinic(me,{clinic:'c3'})).defaultClinic,'c3');
 assert.equal((await ctx.session({headers:{authorization:'Bearer admin'}})).defaultClinic,'c3');
 assert.equal(data.get('users/staff').defaultClinic,undefined);
 assert.equal(commits.length,1);assert.equal(commits[0][0].coll,'users');
 for(const id of ['c1','missing','bad/id'])await assert.rejects(ctx.setDefaultClinic(me,{clinic:id}),e=>e.status===400);
 assert.equal(data.get('users/admin').defaultClinic,'c3');
});
test('default endpoint checks staff memberships and rejects suspended assignments and patients',async()=>{
 const {ctx,data}=fixture(),staff={kind:'staff',uid:'staff',clinics:[{clinic:'c2',recordId:'s2'},{clinic:'c3',recordId:'s3'}]};
 await ctx.setDefaultClinic(staff,{clinic:'c2'});
 await assert.rejects(ctx.setDefaultClinic(staff,{clinic:'c3'}),e=>e.status===403);
 await assert.rejects(ctx.setDefaultClinic(staff,{clinic:'c1'}),e=>e.status===403);
 await assert.rejects(ctx.setDefaultClinic({kind:'patient',uid:'p1'},{clinic:'c2'}),e=>e.status===403);
 assert.equal(data.get('users/staff').defaultClinic,'c2');
 assert.match(server,/me.kind === "staff" && !clinics.some\(c => c.id === me.defaultClinic\)/);
});
function client(){
 const db={clinics:[clinic('c1','Suspended'),clinic('c2'),clinic('c3')],staff:[],audit:[]},storage=new Map(),calls=[],me={kind:'admin',defaultClinic:'c3'};
 const ctx=vm.createContext({db,clinicId:'c2',page:'settings',role:'Administrator',assignedLogin:null,staffPreviewId:'',external:false,sessionBlocked:()=>db.clinics.find(c=>c.id===ctx.clinicId)?.access.status==='Suspended',orgAdmin:()=>ctx.role==='Administrator'&&!ctx.assignedLogin,window:{EDGE_REAL:{me,clinics:[]}},sessionStorage:{getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)},esc:s=>String(s),select:(label,n,options,val)=>JSON.stringify({options,val}),modal:(...a)=>calls.push(a),close:()=>{},render:()=>{},toast:x=>calls.push(x),EdgeAuth:{api:async(url,opts)=>{let d=JSON.parse(opts.body);calls.push({url,d});return {defaultClinic:d.clinic}}},zoneLabels:{'America/Chicago':'Central'},badge:s=>'<span>'+s+'</span>',btn:(l,a)=>'<button data-action="'+a+'">'+l+'</button>',clinicIdentifiersButton:c=>'<button>NPI</button>',csmdSiteButton:c=>'<button>CSMD</button>',topName:()=> 'Demo Admin',panel:(t,s,a,b)=>b,empty:s=>s});
 vm.runInContext(segment(workspace,'function activeClinics()','// Organization administrator: link')+'\n'+segment(workspace,'function clinicCard(','function settings()')+'\n'+segment(workspace,'function telehealthSettingsButton(','async function openTelehealthSettings'),ctx);
 return {ctx,db,storage,calls,me};
}
test('administrator selector hides suspended site, includes default action and preserves current selection independent of default',async()=>{
 const {ctx,storage,me,calls}=client();
 let html=ctx.clinicSwitcherMarkup();
 assert.doesNotMatch(html,/clinic c1/);assert.match(html,/clinic c3 · Default/);assert.match(html,/Set default clinic/);
 ctx.defaultClinicForm();assert.match(JSON.stringify(calls.at(-1)),/Default clinic at sign-in/);assert.doesNotMatch(JSON.stringify(calls.at(-1)),/clinic c1/);
 await ctx.setMyDefaultClinic('c2');assert.equal(me.defaultClinic,'c2');assert.equal(ctx.clinicId,'c2');
 ctx.clinicId='c3';storage.set('edge-clinic','c3');assert.equal(ctx.adminInitialClinic(),'c3');
 storage.clear();assert.equal(ctx.adminInitialClinic(),'c2');
});
test('suspended saved preference falls back to active site; all suspended exposes no clinic names but retains console context',()=>{
 const {ctx,db,storage,me}=client();me.defaultClinic='c1';storage.set('edge-clinic','c1');
 assert.equal(ctx.adminInitialClinic(),'c2');assert.equal(storage.get('edge-clinic'),'c2');
 for(const c of db.clinics)c.access.status='Suspended';
 assert.equal(ctx.adminInitialClinic(),'c1');ctx.clinicId='c1';
 const html=ctx.clinicSwitcherMarkup();assert.match(html,/No active clinics/);assert.doesNotMatch(html,/Fictional clinic/);assert.match(html,/disabled/);assert.doesNotMatch(html,/Set default clinic/);
});
test('compact table is admin-only, active sites retain actions; subadministrator card is scoped and read-only',()=>{
 const {ctx,db}=client(),html=ctx.compactClinicSettings();
 assert.match(html,/clinic-compact-table/);assert.doesNotMatch(html,/clinic c1/);assert.match(html,/clinic c2/);assert.match(html,/clinic c3/);
 assert.match(html,/editclinic:c2/);assert.match(html,/sitemanage:c2/);assert.match(html,/providerrole:me/);
 // Clinic identifiers, CSMD and telehealth settings live in each site's Manage site popup.
 assert.match(workspace,/row\("Clinic identifiers"/);assert.match(workspace,/row\("CSMD tools"/);
 ctx.role='Subadministrator';ctx.assignedLogin={clinic:'c2'};ctx.window.EDGE_REAL={me:{kind:'staff',defaultClinic:'c2'},clinics:[{id:'c2',name:'Fictional clinic c2'}]};
 const card=ctx.clinicCard(db.clinics[1]);assert.match(card,/settings-card/);assert.match(card,/clinic c2/);assert.doesNotMatch(card,/clinic c3|editclinic|CSMD|NPI/);
 assert.doesNotMatch(ctx.clinicSwitcherMarkup(),/clinic c1|clinic c3|Set default clinic/);
 assert.match(workspace,/adminView\?compactClinicSettings\(\)/);assert.match(workspace,/role==="Subadministrator"&&C\(\)&&!sessionBlocked\(\)\?panel\("Clinic"/);
 assert.match(workspace,/let cs=orgAdmin\(\)\?db.clinics:\[C\(\)\]/);
});
test('fresh authentication clears only workspace selection, token refresh retains selection; handler stores current clinic on switch',()=>{
 assert.match(auth,/function clearWorkspaceSelection\(\) \{ sessionStorage.removeItem\(MFA\); sessionStorage.removeItem\("edge-clinic"\); sessionStorage.removeItem\("edge-view"\); \}/);
 assert.match(auth,/clearWorkspaceSelection\(\);\s*write\(\{ idToken: j.idToken/);
 assert.match(auth,/function signOut\(\) \{ sessionStorage.removeItem\(KEY\); clearWorkspaceSelection\(\); \}/);
 assert.match(workspace,/clinicId=t.value;if\(window.EDGE_REAL\?\.me\?\.kind==="admin"\)\{try\{sessionStorage.setItem\("edge-clinic",clinicId\)/);
 assert.match(workspace,/id==="__login_default__"\)\{t.value=clinicId;defaultClinicForm\(\);return\}/);
});
