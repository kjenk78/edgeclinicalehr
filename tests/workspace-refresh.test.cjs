const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const s=fs.readFileSync(path.join(__dirname,'../dist/workspace.html'),'utf8');
const code=s.slice(s.indexOf('const WORKSPACE_LOCATION_KEY='),s.indexOf('function render(){'));
const key='edge.workspace.location.v1';
function setup(overrides={}){
  const store=new Map(),patients=[{id:'p1',clinic:'c1'},{id:'p2',clinic:'c2'}],notes=[{id:'n1',clinic:'c1',patient:'p1',status:'Draft'},{id:'n2',clinic:'c1',patient:'p1',status:'Signed',signedBody:{}},{id:'n3',clinic:'c2',patient:'p2',status:'Draft'}];
  const c={window:{EDGE_REAL:{me:{kind:'staff',recordId:'u1'}}},external:false,kioskLock:()=>false,sessionStorage:{getItem:k=>store.get(k),setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)},performance:{getEntriesByType:()=>[{type:'reload'}]},clinicId:'c1',role:'Clinician',page:'dashboard',scheduleView:'Day',scheduleDate:'2026-12-21',selectedPatient:null,chartTab:'Overview',noteDraft:null,clinicalTabs:[],activeClinicalTab:'',ledgerPatient:'',assignedLogin:{clinic:'c1'},db:{clinics:[{id:'c1',access:{status:'Active'}},{id:'c2',access:{status:'Active'}}]},sessionBlocked:()=>false,effectivePages:()=>['dashboard','patients','schedule','encounters','payments'],P:id=>patients.find(p=>p.id===id&&p.clinic===c.clinicId),authorizedChartTabs:()=>['Overview','Vitals'],canEdit:()=>true,ensureClinicalScope:()=>{},ensurePatientTab:(id,section)=>({key:'chart-'+id,section}),tabKey:(kind,id)=>kind+'-'+id,currentClinicalView:()=>c.clinicalTabs.find(t=>t.key===c.activeClinicalTab),savedEncounter:t=>notes.find(n=>n.id===t.noteId&&n.clinic===c.clinicId),scoped:k=>notes.filter(n=>n.clinic===c.clinicId),locked:n=>!!n.signedBody,clone:n=>JSON.parse(JSON.stringify(n)),validDate:d=>!isNaN(Date.parse(d)),openNavGroupForPage:()=>{},...overrides};
  vm.createContext(c);vm.runInContext(code,c);return {c,store};
}
test('refresh restores scheduler and date/view for the same authenticated user',()=>{
 const {c}=setup();c.page='schedule';c.scheduleView='Week';c.scheduleDate='2026-12-23';c.rememberWorkspaceLocation();
 c.page='dashboard';c.scheduleView='Day';c.scheduleDate='2026-12-21';assert.equal(c.restoreWorkspaceLocation(),true);assert.equal(c.page,'schedule');assert.equal(c.scheduleView,'Week');assert.equal(c.scheduleDate,'2026-12-23');
});
test('refresh restores authorized chart and chart subsection, with no clinical data stored',()=>{
 const {c,store}=setup();c.page='chart';c.selectedPatient='p1';c.chartTab='Vitals';c.rememberWorkspaceLocation();
 const data=JSON.parse(store.get(key));assert.deepEqual(Object.keys(data).sort(),['account','clinic','date','page','patient','role','tab','view'].sort());
 c.page='dashboard';c.selectedPatient=null;c.chartTab='Overview';assert.equal(c.restoreWorkspaceLocation(),true);assert.equal(c.page,'chart');assert.equal(c.selectedPatient,'p1');assert.equal(c.chartTab,'Vitals');
});
test('saved draft and signed notes reopen in correct modes; unsaved note falls back securely',()=>{
 const {c,store}=setup();c.page='composer';c.clinicalTabs=[{key:'encounter-n1',noteId:'n1',patient:'p1'}];c.activeClinicalTab='encounter-n1';c.rememberWorkspaceLocation();c.page='dashboard';c.clinicalTabs=[];c.activeClinicalTab='';
 assert.equal(c.restoreWorkspaceLocation(),true);assert.equal(c.page,'composer');assert.equal(c.noteDraft.id,'n1');
 const data=JSON.parse(store.get(key));data.note='n2';store.set(key,JSON.stringify(data));assert.equal(c.restoreWorkspaceLocation(),true);assert.equal(c.page,'encounterrecord');assert.equal(c.noteDraft,null);
 c.page='composer';c.clinicalTabs=[{key:'encounter-unsaved',noteId:'unsaved',patient:'p1'}];c.activeClinicalTab='encounter-unsaved';c.rememberWorkspaceLocation();assert.equal(JSON.parse(store.get(key)).page,'encounters');
});
test('refresh cannot restore cross-user, cross-clinic, revoked or non-refresh routes',()=>{
 const {c,store}=setup();c.page='schedule';c.rememberWorkspaceLocation();const saved=JSON.parse(store.get(key));c.page='dashboard';
 for(const update of [{account:'staff:u2'},{clinic:'c2'},{page:'accessconsole'},{page:'chart',patient:'p2'},{role:'Administrator'}]){store.set(key,JSON.stringify({...saved,...update}));assert.equal(c.restoreWorkspaceLocation(),false);assert.equal(c.page,'dashboard');}
 store.set(key,JSON.stringify(saved));c.performance={getEntriesByType:()=>[{type:'navigate'}]};assert.equal(c.restoreWorkspaceLocation(),false);
 c.performance={getEntriesByType:()=>[{type:'reload'}]};c.sessionBlocked=()=>true;assert.equal(c.restoreWorkspaceLocation(),false);
});
test('staff restore ignores portal/kiosk and organization admin can restore valid clinic',()=>{
 const {c,store}=setup();c.window.EDGE_REAL.me={kind:'admin',uid:'adm1'};c.assignedLogin=null;c.role='Administrator';c.clinicId='c2';c.page='schedule';c.rememberWorkspaceLocation();c.clinicId='c1';c.page='dashboard';
 assert.equal(c.restoreWorkspaceLocation(),true);assert.equal(c.clinicId,'c2');assert.equal(c.page,'schedule');
 c.kioskLock=()=>true;c.clinicId='c1';assert.equal(c.restoreWorkspaceLocation(),false);
});
