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
