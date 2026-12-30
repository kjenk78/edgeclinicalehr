import test from "node:test";import assert from "node:assert/strict";
process.env.EDGE_STORE="memory";process.env.EDGE_AUTH="mock";
const {store}=await import("../lib/store.mjs"),{timeClockApi,publicTimeClock,timeClinics}=await import("../lib/time-clock.mjs"),{localDay,addDays}=await import("../lib/time-rules.mjs");
const rec=(coll,x)=>({coll:"records",id:coll+"__"+x.id,fields:{coll,rid:x.id,clinic:x.clinic||x.id,patient:"",data:JSON.stringify(x)}}),staff=(id,name,role,access={},clinic="c1",x={})=>rec("staff",{id,name,role,clinic,access:{status:"Active",grants:[],...access},...x});
await store.commit([rec("clinics",{id:"c1",name:"North",scheduling:{timezone:"America/Chicago"}}),rec("clinics",{id:"c2",name:"South"}),staff("nina","Nina Hart, RN","Nurse"),staff("nora","Nora Hale","Front desk"),staff("nina2","Nina Holt","Nurse"),staff("gone","Old Person","Nurse",{status:"Suspended"}),staff("sub","Sam Sub","Subadministrator"),staff("hr","Hana Ross","Billing",{grants:["timeclock"]}),staff("rep","Rae Port","Billing",{reportAccess:{view:["timeclock"]}}),staff("far","Fay South","Nurse",{},"c2"),staff("doc","Kay Owner, NP","Clinician",{},"c1",{adminLink:"o@example.invalid"})]);
const me=(id,role,clinic="c1")=>({uid:"u-"+id,kind:"staff",role,clinic,recordId:id}),admin={uid:"o",kind:"admin",email:"O@example.invalid"},nina=me("nina","Nurse"),sub=me("sub","Subadministrator"),hr=me("hr","Billing");
const get=(m,a,q={})=>timeClockApi(m,"GET",a,new URLSearchParams({clinic:"c1",...q})),post=(m,a,b={})=>timeClockApi(m,"POST",a,null,{clinic:"c1",...b}),no=(s,p)=>assert.rejects(p,e=>e.status===s);
const today=localDay(Date.now(),"America/Chicago"),D=n=>addDays(today,n),all={from:"2020-01-01",to:"2999-12-31"};let token;
const pub=(b,t=token,ip="9.9.9.9")=>publicTimeClock(t,b,{ip}),back=async(id,hrs)=>{const r=(await store.query("timeShifts",[["staff",id]])).find(x=>!JSON.parse(x.data).out),s=JSON.parse(r.data);s.in=new Date(Date.now()-hrs*36e5).toISOString();await store.commit([{coll:"timeShifts",id:r._id,fields:{clinic:r.clinic,staff:r.staff,data:JSON.stringify(s)}}])};
test("off until an administrator or subadministrator turns it on",async()=>{
 assert.deepEqual(await get(nina,"mine"),{enabled:false,manage:false});await no(403,post(nina,"punch",{dir:"in"}));await no(403,post(nina,"settings",{enabled:true}));await no(403,post(hr,"settings",{enabled:true}));await no(403,post(me("sub","Subadministrator","c2"),"settings",{enabled:true}));
 await post(sub,"settings",{enabled:true});token=(await get(sub,"settings")).link;assert.match(token,/^[\w-]{32}$/);assert.deepEqual(await timeClinics(nina),["c1"]);assert.deepEqual(await timeClinics(me("far","Nurse","c2")),[]);assert.deepEqual(await timeClinics({uid:"p",kind:"patient",clinic:"c1"}),[]);
});
test("in the EHR: in, out, and never twice",async()=>{
 const r=await Promise.allSettled([post(nina,"punch",{dir:"in"}),post(nina,"punch",{dir:"in"})]);assert.equal(r.filter(x=>x.status==="fulfilled").length,1);await no(409,post(nina,"punch",{dir:"in"}));
 await back("nina",3);const o=await post(nina,"punch",{dir:"out"});assert.equal(o.status,"out");assert.equal(Math.round(o.week)>0,true);await no(409,post(nina,"punch",{dir:"out"}));
 assert.equal((await post(admin,"punch",{dir:"in"})).status,"in","the owner's own linked record");await post(admin,"punch",{dir:"out"});
});
test("the shared page shows short names only and needs that person's PIN",async()=>{
 const o=await pub({action:"open"});assert.deepEqual(o.people.map(p=>p.name),["Hana R.","Kay O.","Nina Hart","Nina Holt","Nora H.","Rae P.","Sam S."]);assert.ok(!JSON.stringify(o).includes("example"));
 await no(409,pub({action:"in",staff:"nora",pin:"2580"}));await no(400,post(me("nora","Front desk"),"pin",{pin:"1234"}));await post(me("nora","Front desk"),"pin",{pin:"2580"});
 assert.equal((await pub({action:"in",staff:"nora",pin:"2580"})).status,"in");assert.equal((await pub({action:"status",staff:"nora",pin:"2580"})).status,"in");await no(404,pub({action:"in",staff:"gone",pin:"2580"}));await no(404,pub({action:"in",staff:"far",pin:"2580"}));
 for(let i=0;i<4;i++)await no(403,pub({action:"status",staff:"nora",pin:"0001"}));await assert.rejects(pub({action:"status",staff:"nora",pin:"0001"}),/Wait 15 minutes/);await no(429,pub({action:"out",staff:"nora",pin:"2580"}));
 await no(403,post(nina,"resetpin",{staff:"nora",pin:"1357"}));await post(hr,"resetpin",{staff:"nora",pin:"1357"});assert.equal((await pub({action:"out",staff:"nora",pin:"1357"})).status,"out");
 assert.ok(!JSON.stringify(await store.query("timeClockPins")).includes("1357"));
});
test("guessing links is slowed, and a new link or turning it off ends the old one",async()=>{
 for(let i=0;i<40;i++)await no(404,pub({action:"open"},"x".repeat(32),"6.6.6.6"));await no(429,pub({action:"open"},"x".repeat(32),"6.6.6.6"));await pub({action:"open"});
 const old=token;await post(sub,"settings",{newLink:true});token=(await get(sub,"settings")).link;assert.notEqual(old,token);await no(404,pub({action:"open"},old));
 await post(sub,"settings",{enabled:false});await no(404,pub({action:"open"}));await no(403,post(nina,"punch",{dir:"in"}));await post(sub,"settings",{enabled:true});await pub({action:"open"});
});
test("a forgotten clock-out never adds hours, and the person can still clock in",async()=>{
 await post(nina,"punch",{dir:"in"});await back("nina",20);assert.equal((await get(nina,"mine")).self.status,"missed");await assert.rejects(post(nina,"punch",{dir:"out"}),/16 hours/);
 const before=(await get(sub,"report",all)).clinics[0].rows.find(r=>r.staff==="nina");assert.equal(before.missing,1);assert.equal((await post(nina,"punch",{dir:"in"})).status,"in");
 const rep=(await get(sub,"report",all)).clinics[0],miss=rep.shifts.find(s=>s.missed);assert.equal(miss.minutes,0);await no(400,post(sub,"shift",{staff:"nina",id:miss.id,day:miss.day,in:"00:00",out:"00:30"}));
});
test("corrections need a manager and a reason, keep the old times, and can't be your own",async()=>{
 const add=(m,x)=>post(m,"shift",{staff:"nora",day:D(-3),in:"08:00",out:"16:30",reason:"Tablet was down",...x});
 await no(403,add(nina,{}));await no(400,add(hr,{reason:""}));await no(403,add(hr,{staff:"hr"}));await no(404,add(hr,{staff:"far"}));await no(400,add(hr,{day:D(3)}));await add(hr,{});await no(409,add(hr,{in:"16:00",out:"17:00"}));
 let s=(await get(hr,"report",all)).clinics[0].shifts.find(x=>x.day===D(-3));assert.equal(s.minutes,510);await add(sub,{id:s.id,out:"17:00",reason:"Left at five"});
 s=(await get(hr,"report",all)).clinics[0].shifts.find(x=>x.day===D(-3));assert.equal(s.minutes,540);assert.equal(s.edits.length,2);assert.ok(s.edits[1].was.out);assert.equal(s.edits[1].by,"Sam Sub");
 await add(hr,{day:D(-5),in:"22:00",out:"06:00"});assert.equal((await get(hr,"report",all)).clinics[0].shifts.find(x=>x.day===D(-5)).outDay,D(-4));
 await post(sub,"shift",{staff:"nora",id:s.id,remove:true,reason:"Entered twice"});assert.ok(!(await get(hr,"report",all)).clinics[0].shifts.some(x=>x.id===s.id));assert.ok(JSON.parse((await store.get("timeShifts",s.id)).data).void,"kept");
 const log=(await store.query("records",[["coll","audit"]])).map(r=>JSON.parse(r.data).msg).join("|");assert.match(log,/entry removed for Nora Hale/);assert.match(log,/PIN set for Nora Hale/);assert.ok(!/1357|2580/.test(log));
});
test("who can read hours",async()=>{
 await no(403,get(nina,"report",all));await no(403,get(nina,"team"));await no(403,get(nina,"settings"));await no(403,get(me("far","Nurse","c2"),"mine"));await no(403,get(sub,"report",{clinic:"all",...all}));
 assert.equal((await get(me("rep","Billing"),"report",all)).clinics.length,1);await no(403,get(me("rep","Billing"),"team"));assert.equal((await get(admin,"report",{clinic:"all",...all})).clinics.length,1);
 const card=(await get(nina,"mine")).self.card;assert.ok(card.shifts.every(s=>s.staff==="nina"));
});
test("clinic rules: overtime, exempt staff, and new rules only from their date",async()=>{
 const week=addDays(today,-new Date(today+"T12:00:00Z").getUTCDay()-14);for(let i=1;i<=5;i++)await post(sub,"shift",{staff:"nina2",day:addDays(week,i),in:"08:00",out:"18:00",reason:"Test week"});
 const row=async()=>{const r=(await get(sub,"report",{from:week,to:addDays(week,6)})).clinics[0].rows.find(r=>r.staff==="nina2");return [r.regular/60,r.overtime/60,r.double/60,r.pay/60]};assert.deepEqual(await row(),[40,10,0,55]);
 await no(400,post(sub,"settings",{rules:{weeklyOt:999},rulesFrom:today}));await post(sub,"settings",{rules:{weeklyOt:40,dailyOt:8},rulesFrom:today});assert.deepEqual(await row(),[40,10,0,55]);
 await post(sub,"settings",{rules:{weeklyOt:0,dailyOt:9,dailyDouble:0,otRate:2},rulesFrom:week});assert.deepEqual(await row(),[45,5,0,55]);await post(sub,"settings",{exempt:["nina2"]});assert.deepEqual(await row(),[50,0,0,50]);
 // Part of a week still counts the whole week's overtime on the right days.
 await post(sub,"settings",{exempt:[],rules:{weeklyOt:40},rulesFrom:week});const r=(await get(sub,"report",{from:addDays(week,5),to:addDays(week,6)})).clinics[0].rows.find(r=>r.staff==="nina2");assert.deepEqual([r.regular/60,r.overtime/60],[0,10]);
 await post(sub,"settings",{off:["nina2"]});assert.ok(!(await pub({action:"open"})).people.some(p=>p.id==="nina2"));
});
test("clock-in photos: off by default, required when chosen, only managers see them, deleted on time",async()=>{
 const {timeClockTidy}=await import("../lib/time-clock.mjs"),jpg="data:image/jpeg;base64,"+Buffer.concat([Buffer.from([0xff,0xd8,0xff,0xe0]),Buffer.alloc(900,7)]).toString("base64");
 await post(sub,"resetpin",{staff:"hr",pin:"8642"});assert.equal((await pub({action:"open"})).photo,false);await pub({action:"in",staff:"hr",pin:"8642",photo:jpg});assert.equal((await store.query("timePhotos")).length,0,"nothing kept while it's off");
 await no(403,post(hr,"settings",{photo:"all"}));await no(400,post(sub,"settings",{photo:"faces"}));await post(sub,"settings",{photo:"shared",photoRequired:true,photoDays:30});
 for(const photo of [undefined,"data:image/png;base64,AAAA","data:image/jpeg;base64,"+Buffer.alloc(900,1).toString("base64"),"data:image/jpeg;base64,"+"A".repeat(130000)])await no(400,pub({action:"out",staff:"hr",pin:"8642",photo}));
 await pub({action:"out",staff:"hr",pin:"8642",photo:jpg});const rows=await store.query("timePhotos");assert.equal(rows.length,1);
 await post(hr,"punch",{dir:"in"});await post(hr,"punch",{dir:"out"}); // the EHR isn't covered by "shared"
 const s=(await get(sub,"report",all)).clinics[0].shifts.find(x=>x.photoOut);assert.equal(s.photoOut,rows[0]._id);assert.equal((await get(sub,"photo",{id:s.photoOut})).photo,jpg);await no(403,get(nina,"photo",{id:s.photoOut}));await no(404,get(sub,"photo",{id:"nope"}));
 await post(sub,"settings",{photoRequired:false});await pub({action:"in",staff:"hr",pin:"8642"});assert.ok((await get(sub,"report",all)).clinics[0].shifts.some(x=>x.photoIn==="none"));
 await timeClockTidy(Date.now()+20*864e5);assert.equal((await store.query("timePhotos")).length,1);await timeClockTidy(Date.now()+32*864e5);assert.equal((await store.query("timePhotos")).length,0);
});
