import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {spawn} from "node:child_process";
const page=readFileSync(new URL("../dist/pricing.html",import.meta.url),"utf8"),home=readFileSync(new URL("../dist/index.html",import.meta.url),"utf8");
test("pricing page states the prices, who is free, and no weight-loss content",()=>{
 const main=page.slice(page.indexOf("<main"),page.indexOf("</main>"));
 for(const t of [/\$49\.00[\s\S]*per clinician, per month/,/No charge[\s\S]*Support staff[\s\S]*Clerical staff/,/EPCS[\s\S]*\$30\.00/,/in available states/])assert.match(main,t);
 for(const t of ["Telehealth","reminders","Guided documentation","Revenue management","Onsite dispensing"])assert.ok(main.includes(t),t);
 assert.doesNotMatch(page,/supervising/i);assert.doesNotMatch(main,/weight|GLP|phentermine|obesity|BMI|semaglutide/i);
 for(const [,id] of page.matchAll(/href="\/#([\w-]+)"/g))assert.ok(["contact","staff-login","patient-login","admin-login"].includes(id)||home.includes('id="'+id+'"'),id);
 assert.ok(!/data-access|data-contact/.test(page));assert.ok(home.includes('href="/pricing"'));
});
test("the public server serves the page and search engines may read it",async()=>{
 const port=18987,child=spawn(process.execPath,["server.mjs"],{cwd:new URL("..",import.meta.url),env:{...process.env,PORT:String(port),EDGE_STORE:"memory",EDGE_AUTH:"mock"},stdio:"ignore"}),get=async p=>{for(let i=0;;i++)try{return await fetch("http://127.0.0.1:"+port+p)}catch(e){if(i>40)throw e;await new Promise(r=>setTimeout(r,150))}};
 try{for(const p of ["/pricing","/pricing/","/pricing.js"]){const r=await get(p);assert.equal(r.status,200,p);assert.equal(r.headers.get("x-robots-tag"),null)}assert.match(await (await get("/robots.txt")).text(),/Allow: \/pricing/);assert.match(await (await get("/sitemap.xml")).text(),/\/pricing</)}finally{child.kill()}
});
