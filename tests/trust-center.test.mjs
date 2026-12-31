import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {reviewRequest} from "../lib/trust-request.mjs";
const read=p=>readFileSync(new URL("../dist/"+p,import.meta.url),"utf8");
const html=read("trust.html");
const input={topic:"Business Associate Agreement",name:"Test Reviewer",organization:"Example",email:"test@example.invalid",elapsed:3500};
test("Trust Center links, topics and sections resolve",()=>{
  for(const p of ["index.html","terms.html","privacy.html"]) assert.match(read(p),/href="\/trust"/);
  for(const [,id] of html.matchAll(/href="#([^"]+)"/g))assert.ok(html.includes('id="'+id+'"'));
  const options=Array.from(html.matchAll(/<option>([^<]+)<\/option>/g),m=>m[1]);
  assert.equal(options.length,5);
  for(const topic of options)assert.ok(reviewRequest({...input,topic},true));
  for(const [,topic] of html.matchAll(/data-topic="([^"]+)"/g))assert.ok(options.includes(topic));
  assert.match(html,/does not claim a SOC 2/);
  assert.doesNotMatch(html,/type="file"|textarea|src="https:/);
});
test("No mock success, injected topic, recipient, arbitrary text or attachments",()=>{
  assert.equal(reviewRequest(input,false),null);
  for(const change of [{elapsed:10},{website:"spam"},{organization:" "},{name:"a\nb"},{email:"a"},{topic:"unlisted"}])
    assert.equal(reviewRequest({...input,...change},true),null);
  const clean=reviewRequest({...input,message:"discard",to:"discard",attachment:"discard"},true);
  assert.ok(clean.message.includes(input.topic));
  assert.ok(!JSON.stringify(clean).includes("discard"));
});