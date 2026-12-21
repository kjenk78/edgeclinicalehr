const {test}=require("node:test");
const assert=require("node:assert/strict");
const PN=require("../dist/psych-note.js");

function fakeForm(entries){
  const all=Object.entries(entries).map(([name,value])=>({name,value}));
  return {
    querySelectorAll(selector){
      const p=selector.match(/^\[name\^="([^"]+)"\]$/);
      return p?all.filter(e=>e.name.startsWith(p[1])):[];
    },
    querySelector(selector){
      return null;
    }
  };
}

test("medication plan has six individually labelled action menus in all six templates",()=>{
  for(const tpl of Object.keys(PN.TEMPLATES)){
    const note={tpl,v:{}},html=PN.render(note,{rx:true},{part:"P"});
    assert.equal((html.match(/<select name="psyg_rxT_\d+_action"/g)||[]).length,6,tpl);
    for(const a of ["New","Continue","Dose change","Discontinue","Refill"])assert.match(html,new RegExp('value="'+a+'"'));
    assert.equal((html.match(/value="" selected>Select action/g)||[]).length,6);
  }
});
test("selected row decisions persist and appear in generated plan narrative",()=>{
  for(const tpl of Object.keys(PN.TEMPLATES)){
    const note={tpl,v:{}};
    PN.capture(fakeForm({"psyg_rxT_0_0":"Medication A","psyg_rxT_0_action":"New","psyg_rxT_1_0":"Medication B","psyg_rxT_1_action":"Dose change","psyg_rxT_2_0":"Medication C","psyg_rxT_2_action":"Discontinue","psyg_rxT_4_action":"New"}),note);
    const text=PN.text(note,"P");
    assert.match(text,/Medication A · Action New/);
    assert.match(text,/Medication B · Action Dose change/);
    assert.match(text,/Medication C · Action Discontinue/);
    assert.doesNotMatch(text,/^\- Action New$/m);
    assert.match(PN.render(note,{rx:true},{part:"P"}),/value="Dose change" selected/);
  }
});
test("prior free-text action stays selectable and printable; unsafe HTML is escaped",()=>{
  const note={tpl:"pcinit",v:{rxT:{"0_0":"Medication A","0_1":'Individualized <review>','0_2':"Existing dose","0_3":"Indication"}}};
  let html=PN.render(note,{rx:true},{part:"P"});
  assert.match(html,/value="Individualized &lt;review&gt;" selected/);
  assert.doesNotMatch(html,/<review>/);
  assert.match(PN.text(note,"P"),/Action Individualized <review>/);
  assert.match(PN.text(note,"P"),/Dose\/frequency Existing dose/);
  PN.capture(fakeForm({"psyg_rxT_0_0":"Medication A","psyg_rxT_0_action":"Discontinue","psyg_rxT_0_2":"Existing dose"}),note);
  assert.equal(note.v.rxT["0_action"],"Discontinue");
  assert.match(PN.text(note,"P"),/Action Discontinue/);
});
test("chart-prefilled medications have no presumptive action",()=>{
  for(const tpl of Object.keys(PN.TEMPLATES)){
    const filled=PN.prefill(tpl,null,{meds:[{name:"Medication A",dose:"Example amount",frequency:"Example schedule"}]});
    assert.equal(filled.v.rxT["0_action"],undefined);
    assert.match(PN.render({tpl,v:filled.v},{rx:true},{part:"P"}),/value="" selected>Select action/);
  }
});

test("stock dispensing prefill does not mix the selected medication action into directions",()=>{
  const vm=require("node:vm"),fs=require("node:fs"),s=fs.readFileSync(require("node:path").join(__dirname,"../dist/workspace.html"),"utf8");
  const func=(name)=>{const start=s.indexOf("function "+name+"("),end=s.indexOf("\nfunction ",start+1);assert.ok(start>=0&&end>start);return s.slice(start,end)};
  const context=vm.createContext({PN,P:()=>({medications:[]}),scoped:()=>[]});
  vm.runInContext(func("psyRxCols")+"\n"+func("dispensePrefill"),context);
  for(const tpl of Object.keys(PN.TEMPLATES)){
    const n={patient:"example",psy:{tpl,v:{rxT:{"0_0":"Medication A","0_action":"Dose change"}}}};
    const c=context.psyRxCols(n);
    n.psy.v.rxT["0_"+c.dose]="Example schedule";
    n.psy.v.rxT["0_"+c.ind]="Example indication";
    if(c.dose!==1&&c.ind!==1)n.psy.v.rxT["0_1"]="New";
    const pre=context.dispensePrefill(n,{name:"Medication A"});
    assert.equal(pre.frequency,"Example schedule",tpl);
    assert.equal(pre.indication,"Example indication",tpl);
  }
});

test("combined editor shows one management grid, row controls, all captured medications, and legacy actions without global pills",()=>{
  const snapshot=Array.from({length:9},(_,i)=>({id:"id-"+i,name:"Synthetic medication "+i,dose:"Example dose "+i,frequency:"Example schedule",status:"Active",source:"Patient report"}));
  for(const tpl of Object.keys(PN.TEMPLATES)){
    const note={tpl,v:PN.prefill(tpl,null,{meds:snapshot}).v};
    note.v.action=["Continue"];note.v.action_x="Legacy decision";
    PN.syncMedicationSnapshot(note,snapshot);
    const opts={combinedMedications:true,medSnapshot:snapshot};
    const s=PN.render(note,{}, {...opts,part:"S"}),p=PN.render(note,{rx:true},{...opts,part:"P"});
    assert.doesNotMatch(s,/name="psyg_meds_|data-psy-sec="med(?:s|rev)?"/);
    assert.doesNotMatch(p,/name="psy_action"/);
    assert.match(p,/Previously documented section-wide action/);
    assert.match(p,/Legacy decision/);
    assert.equal((p.match(/name="psyg_rxT_\d+_action"/g)||[]).length,9);
    assert.equal((p.match(/name="psyg_rxT_\d+_reconciliation"/g)||[]).length,9);
    assert.equal((p.match(/data-action="psyrx:\d+"/g)||[]).length,9);
    assert.match(p,/Synthetic medication 8/);
    assert.equal(PN.medicationRows(note,snapshot).length,9);
    assert.ok(PN.medicationRows(note,snapshot).every(r=>!r.action&&r.chart.id===r.chartId));
  }
});

test("snapshot refresh and template changes retain user decisions and don't merge equal names with different regimens",()=>{
  const snapshot=[{id:"a",name:"Synthetic medication",dose:"Dose A"},{id:"b",name:"Synthetic medication",dose:"Dose B"}];
  const n={tpl:"pcinit",v:PN.prefill("pcinit",null,{meds:snapshot}).v};
  n.v.rxT["0_action"]="Dose change";n.v.rxT["0_2"]="New directions";n.v.rxT["0_reconciliation"]="Confirmed";n.v.rxT["0_response"]="Fictional response";
  const original=JSON.stringify(snapshot);
  PN.syncMedicationSnapshot(n,snapshot);
  PN.syncMedicationSnapshot(n,[...snapshot,{id:"c",name:"Synthetic medication",dose:"Dose C"}]);
  assert.equal(PN.medicationRows(n,snapshot).length,3);
  const target={tpl:"pcfu",v:{rxT:PN.remapMedicationGrid(n,"pcfu")}};
  const r=PN.medicationRows(target,snapshot).find(x=>x.chartId==="a");
  assert.equal(r.action,"Dose change");assert.equal(r.dose,"New directions");assert.equal(r.reconciliation,"Confirmed");assert.equal(r.response,"Fictional response");assert.equal(r.chart.dose,"Dose A");
  assert.equal(JSON.stringify(snapshot),original);
  assert.match(PN.text(target,"P"),/Response \/ adverse effects Fictional response/);
  assert.doesNotMatch(PN.text(target,"P",{skipMedicationGrid:true}),/New directions/);
});
