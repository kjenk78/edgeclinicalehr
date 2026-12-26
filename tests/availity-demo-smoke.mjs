// Manual, credentialed smoke test ONLY (not part of automatic CI).
// It uses fixed synthetic scenarios, never EHR records or arbitrary URLs.
import {availityDemoClient as client,demoOptions,DemoError} from "../lib/availity-demo.mjs";
const selected=process.argv.slice(2);
const scenarios=selected.length===1&&selected[0]==="--all"?demoOptions:
  selected.length===0?demoOptions.filter(s=>s.documented):
  selected.map(id=>demoOptions.find(s=>s.id===id));
if(scenarios.some(s=>!s)){
  console.error("Unknown demo scenario. Allowed: "+demoOptions.map(s=>s.id).join(", "));
  process.exitCode=2;
}else if(!client.config().available){
  console.error("BLOCKED: Demo is disabled or the two approved sandbox credentials are absent. No request sent.");
  process.exitCode=2;
}else{
  let failed=false;
  for(let i=0;i<scenarios.length;i++){
    if(i)await new Promise(resolve=>setTimeout(resolve,1600));
    try{
      const r=await client.run(scenarios[i].id);
      console.log(JSON.stringify(r));
      if(!r.passed)failed=true;
    }catch(e){
      console.error(JSON.stringify({scenario:scenarios[i].id,passed:false,message:e instanceof DemoError?e.message:"Sandbox request could not be completed."}));
      failed=true;
    }
  }
  process.exitCode=failed?1:0;
}
