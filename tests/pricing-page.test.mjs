import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {spawn} from "node:child_process";
const page=readFileSync(new URL("../dist/pricing.html",import.meta.url),"utf8"),home=readFileSync(new URL("../dist/index.html",import.meta.url),"utf8");
test("pricing page states the prices, who is free, and no weight-loss content",()=>{
 const main=page.slice(page.indexOf("<main"),page.indexOf("</main>"));
 for(const t of [/\$39[\s\S]*per provider, per month/,/Contact us for group or practice pricing/,/Support staff: no charge[\s\S]*clerical staff/,/EPCS[\s\S]*\$31 per prescriber/,/in available states/])assert.match(main,t);
 for(const t of ["Telehealth","reminders","Guided documentation","Revenue management","Onsite dispensing"])assert.ok(main.includes(t),t);
 assert.doesNotMatch(page,/supervising/i);assert.doesNotMatch(main.replace(/<[^>]+>/g," "),/weight|GLP|phentermine|obesity|BMI|semaglutide/i);
 for(const [,id] of page.matchAll(/href="\/#([\w-]+)"/g))assert.ok(["staff-login","patient-login","admin-login"].includes(id)||home.includes('id="'+id+'"'),id);
 assert.ok(home.includes('href="/pricing"'));
});
test("the public server serves the page and search engines may read it",async()=>{
 const port=18987,child=spawn(process.execPath,["server.mjs"],{cwd:new URL("..",import.meta.url),env:{...process.env,PORT:String(port),EDGE_STORE:"memory",EDGE_AUTH:"mock"},stdio:"ignore"}),get=async p=>{for(let i=0;;i++)try{return await fetch("http://127.0.0.1:"+port+p)}catch(e){if(i>40)throw e;await new Promise(r=>setTimeout(r,150))}};
 try{for(const p of ["/pricing","/pricing/","/pricing.js","/features","/features.js","/site.css","/media/dm-sans.woff2"]){const r=await get(p);assert.equal(r.status,200,p);assert.equal(r.headers.get("x-robots-tag"),null)}assert.match(await (await get("/robots.txt")).text(),/Allow: \/pricing/);assert.match(await (await get("/sitemap.xml")).text(),/\/pricing<[\s\S]*\/features</)}finally{child.kill()}
});
