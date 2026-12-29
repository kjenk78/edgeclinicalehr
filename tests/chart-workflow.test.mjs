import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import vm from "node:vm";
const html=readFileSync(new URL("../dist/workspace.html",import.meta.url),"utf8");
const code=html.slice(html.indexOf("function openChartWorkflow("),html.indexOf("function chartActionSummary("));
test("chart open workflow action shows only the selected patient's currently actionable items",()=>{
  let opened,toast;
  const sandbox={P:id=>({id,name:"Synthetic "+id}),page:"chart",selectedPatient:"p1",workStaff:()=>true,sessionBlocked:()=>false,inboxItems:()=>[{patient:"p1",action:"opennote:n1"},{patient:"p2",action:"taskopen:t2"},{patient:"p1",action:"rxdetail:r1"}],inboxTable:items=>JSON.stringify(items),modal:(title,body)=>{opened={title,body}},toast:m=>{toast=m}};
  vm.runInNewContext(code+"\nopenChartWorkflow('p1')",sandbox);
  assert.match(opened.title,/Open workflow items/);assert.match(opened.body,/2 open items/);
  assert.match(opened.body,/opennote:n1/);assert.match(opened.body,/rxdetail:r1/);assert.doesNotMatch(opened.body,/taskopen:t2/);
  opened=null;vm.runInNewContext("openChartWorkflow('p2')",sandbox);assert.equal(opened,null);assert.match(toast,/not available/i);
  sandbox.workStaff=()=>false;vm.runInNewContext("openChartWorkflow('p1')",sandbox);assert.equal(opened,null);
  assert.match(html,/row\("Open workflow items",count\?count\+"[^"]+"\+L\("Open","chartworkflow:"\+p\.id\)/);
  assert.match(html,/cmd==="chartworkflow"\)openChartWorkflow\(id\)/);
});
