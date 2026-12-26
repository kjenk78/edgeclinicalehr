const {test}=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),vm=require("node:vm");
const ctx={window:{}};vm.createContext(ctx);vm.runInContext(fs.readFileSync(path.join(__dirname,"../dist/edge-rx-defaults.js"),"utf8"),ctx);
const T=ctx.window.EdgeRx._test,plain=x=>JSON.parse(JSON.stringify(x));
const o=(dose,status="Signed • not sent",extra={})=>({name:"phentermine",strength:"37.5 MG Oral Tablet",dose,status,...extra});
test("dose default needs a clear majority of signed orders, then falls back to the product form",()=>{
  const d=(list,s="37.5 MG Oral Tablet")=>plain(T.doseDefault(list,"Phentermine",s));
  assert.deepEqual(d([o("1/2 tablet"),o("1/2 tablet"),o("1 tablet")]),{dose:"1/2 tablet",from:"history",count:2});
  assert.equal(d([o("1/2 tablet"),o("1/2 tablet"),o("1 tablet"),o("1 tablet")]).from,"form");
  assert.equal(d([o("2 tablets","Draft"),o("2 tablets","Draft"),o("2 tablets","Cancelled",{signedAt:"x"}),o("2 tablets","Cancelled",{signedAt:"x"})]).dose,"1 tablet");
  assert.equal(d([],"10 MG Extended Release Oral Capsule").dose,"1 capsule");
  assert.equal(d([],"5 MG Disintegrating Oral Tablet").dose,"1 tablet");
  for(const s of ["2 MG/ML Injectable Solution","10 MG/ML Oral Solution",""])assert.equal(d([],s),null);
});
test("diagnosis text, codes and durations",()=>{
  assert.equal(T.dxText(["E66.9","Obesity; unspecified"]),"Obesity, unspecified (E66.9)");
  assert.deepEqual(plain(T.dxCodes("Obesity (E66.9); Anxiety (F41.1); note (daily)")),["E66.9","F41.1"]);
  assert.equal(T.withDuration("once daily for 7 days","for 30 days"),"once daily for 30 days");
  assert.equal(T.withDuration("","for 5 days"),"for 5 days");
});
test("remembered text is counted, newest wording kept, and long notes left out",()=>{
  const r=plain(T.ranked(["Once daily","at bedtime","once daily","x".repeat(81),""]));
  assert.deepEqual(r.map(x=>[x.text,x.count]),[["once daily",2],["at bedtime",1]]);
});
test("inventory instructions are validated",()=>{
  const ok=plain(T.readInstructions({dose_0:"1 tablet",route_0:"by mouth",frequency_0:"every morning",quantity_0:"30",defaultChoice:"0"}));
  assert.deepEqual(ok.list,[{dose:"1 tablet",route:"by mouth",frequency:"every morning",quantity:30,isDefault:true}]);
  assert.ok(T.readInstructions({dose_0:"1 tablet"}).error);assert.ok(T.readInstructions({dose_0:"1",route_0:"x",frequency_0:"y",quantity_0:"1.5"}).error);
  assert.deepEqual(plain(T.readInstructions({}).list),[]);
});
