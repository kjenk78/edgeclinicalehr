import test from "node:test";import assert from "node:assert/strict";
import * as T from "../lib/time-rules.mjs";
const tz="America/Chicago",v=(x={},from="1900-01-01")=>[{from,...x}],at=(d,t)=>new Date(T.toInstant(d,t,tz)).toISOString(),shift=(d,a,b,d2=d)=>({in:at(d,a),out:at(d2,b)}),h=o=>[o.regular/60,o.overtime/60,o.double/60];
const week=(hours,start="2027-01-03")=>Object.fromEntries(hours.map((n,i)=>[T.addDays(start,i),n*60]).filter(x=>x[1]));
const sum=o=>Object.values(o).reduce((a,x)=>[a[0]+x.regular/60,a[1]+x.overtime/60,a[2]+x.double/60],[0,0,0]);
test("weekly overtime starts after 40 hours and resets each workweek",()=>{
 assert.deepEqual(sum(T.classify(week([0,9,9,9,9,9]),v())),[40,5,0]);assert.deepEqual(sum(T.classify(week([0,8,8,8,8,8]),v())),[40,0,0]);
 const two={...week([0,10,10,10]),...week([0,10,10,10],"2027-01-10")};assert.deepEqual(sum(T.classify(two,v())),[60,0,0]);
 const last=T.classify(week([0,9,9,9,9,9]),v())["2027-01-08"];assert.deepEqual(h(last),[4,5,0]);assert.equal(last.pay/60,11.5);
});
test("daily overtime and double time come first, and no hour counts twice",()=>{
 const r=v({dailyOt:8,dailyDouble:12});assert.deepEqual(h(T.classify(week([0,14]),r)["2027-01-04"]),[8,4,2]);
 assert.deepEqual(sum(T.classify(week([0,10,10,10,10,10]),r)),[40,10,0]);assert.deepEqual(sum(T.classify(week([0,10,10,10,10,10,6]),r)),[40,16,0]);
});
test("the seventh day in a row, the workweek start and exempt staff",()=>{
 const r=v({seventhDay:true});assert.deepEqual(h(T.classify(week([5,5,5,5,5,5,5]),r)["2027-01-09"]),[0,5,0]);assert.deepEqual(sum(T.classify(week([5,5,5,5,5,5]),r)),[30,0,0]);
 const days={...week([0,0,0,0,0,0,10]),...week([10,10,10,10],"2027-01-10")};assert.deepEqual(sum(T.classify(days,v({weekStart:0}))),[50,0,0]);assert.deepEqual(sum(T.classify(days,v({weekStart:6}))),[40,10,0]);
 assert.deepEqual(sum(T.classify(week([0,12,12,12,12]),v({dailyOt:8}),true)),[48,0,0]);assert.deepEqual(sum(T.classify(week([0,12,12,12,12]),v({weeklyOt:0}))),[48,0,0]);
});
test("new rules start on their date and leave earlier hours alone",()=>{
 const r=[...v(),{from:"2027-01-10",dailyOt:8}],o=T.classify({...week([0,10]),...week([0,10],"2027-01-10")},r);assert.deepEqual(h(o["2027-01-04"]),[10,0,0]);assert.deepEqual(h(o["2027-01-11"]),[8,2,0]);
});
test("rounding, automatic breaks and shifts past midnight",()=>{
 const s=shift("2027-01-04","08:07","17:08");assert.equal(T.shiftDays(s,v(),tz).minutes,541);assert.equal(T.shiftDays(s,v({rounding:15}),tz).minutes,555);
 const m=v({mealAfter:6,mealMinutes:30});assert.equal(T.shiftDays(shift("2027-01-04","08:00","16:00"),m,tz).minutes,450);assert.equal(T.shiftDays(shift("2027-01-04","08:00","14:00"),m,tz).minutes,360);assert.equal(T.shiftDays({...shift("2027-01-04","08:00","16:00"),noMeal:true},m,tz).minutes,480);
 const n=shift("2027-01-09","22:00","06:00","2027-01-10");assert.deepEqual(T.shiftDays(n,v(),tz).days,[["2027-01-09",120],["2027-01-10",360]]);assert.deepEqual(T.shiftDays(n,v({midnight:"start"}),tz).days,[["2027-01-09",480]]);
});
test("real hours are counted when the clocks change",()=>{
 assert.equal(T.shiftDays(shift("2027-03-13","22:00","06:00","2027-03-14"),v(),tz).minutes,420);assert.equal(T.shiftDays(shift("2027-11-06","22:00","06:00","2027-11-07"),v(),tz).minutes,540);assert.equal(T.localTime(T.toInstant("2027-07-01","08:30",tz),tz),"08:30");
});
test("pay periods",()=>{
 const b={type:"biweekly",start:"2027-01-03"};assert.deepEqual(T.payPeriod(b,"2027-01-16"),{from:"2027-01-03",to:"2027-01-16"});assert.deepEqual(T.payPeriod(b,"2027-01-17"),{from:"2027-01-17",to:"2027-01-30"});assert.deepEqual(T.payPeriod(b,"2027-01-02"),{from:"2026-12-20",to:"2027-01-02"});assert.deepEqual(T.payPeriod(b,"2027-01-17",-1),{from:"2027-01-03",to:"2027-01-16"});
 const s={type:"semimonthly"};assert.deepEqual(T.payPeriod(s,"2027-02-20"),{from:"2027-02-16",to:"2027-02-28"});assert.deepEqual(T.payPeriod(s,"2027-01-10",-1),{from:"2026-12-16",to:"2026-12-31"});assert.deepEqual(T.payPeriod({type:"monthly"},"2027-01-10",-1),{from:"2026-12-01",to:"2026-12-31"});
});
test("unworkable rules are refused",()=>{
 for(const b of [{weeklyOt:200},{dailyOt:10,dailyDouble:8},{mealAfter:6},{rounding:7},{weekStart:9}])assert.throws(()=>T.cleanRules(b),e=>e.status===400);assert.equal(T.cleanRules({weeklyOt:40}).otRate,1.5);
});
