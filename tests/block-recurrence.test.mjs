import {test} from "node:test";
import assert from "node:assert/strict";
import {createRequire} from "node:module";
const BC=createRequire(import.meta.url)("../dist/booking-core.js");
test("blocked time: one day, date range and weekly recurrence",()=>{
  const once={date:"2026-12-28"},range={repeat:"range",date:"2026-12-24",endDate:"2026-12-26"};
  assert.ok(BC.blockApplies(once,"2026-12-28"));assert.ok(!BC.blockApplies(once,"2026-12-29"));
  assert.ok(BC.blockApplies(range,"2026-12-25"));assert.ok(!BC.blockApplies(range,"2026-12-27"));assert.ok(!BC.blockApplies(range,"2026-12-23"));
  const wk={repeat:"weekly",date:"2026-12-28",days:[1,3],until:"2027-01-31"}; // Mon/Wed
  assert.ok(BC.blockApplies(wk,"2026-12-30"));assert.ok(BC.blockApplies(wk,"2027-01-04"));assert.ok(!BC.blockApplies(wk,"2027-01-05"));assert.ok(!BC.blockApplies(wk,"2027-02-01"));
  const bi={repeat:"weekly",date:"2026-12-28",days:[1],every:2};
  assert.ok(BC.blockApplies(bi,"2026-12-28"));assert.ok(!BC.blockApplies(bi,"2027-01-04"));assert.ok(BC.blockApplies(bi,"2027-01-11"));
});
test("online booking respects a recurring block",()=>{
  const s={online:true,horizon:90,lead:0,step:30,hours:Array.from({length:7},()=>({open:true,periods:[{start:"08:00",end:"17:00"}]})),providers:[{name:"Dr A",active:true,days:[0,1,2,3,4,5,6]}],types:[{id:"t",name:"Visit",duration:30,active:true,online:true,modes:["In person"]}],blocks:[{repeat:"weekly",date:"2027-01-04",days:[1],start:"12:00",end:"13:00",provider:""}]};
  const at=new Date("2027-01-01T12:00:00Z");
  const mon=BC.slots(s,[],"2027-01-11","t","",at,"In person").map(x=>x.time);
  assert.ok(!mon.includes("12:00")&&!mon.includes("12:30")&&mon.includes("13:00"),mon.join(","));
  const tue=BC.slots(s,[],"2027-01-12","t","",at,"In person").map(x=>x.time);assert.ok(tue.includes("12:00"));
});
