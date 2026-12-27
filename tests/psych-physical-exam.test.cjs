// Full physical exam window on the psychiatric notes. Run: node --test tests/psych-physical-exam.test.cjs
const test=require("node:test"),assert=require("node:assert/strict"),PN=require("../dist/psych-note.js"),CE=require("../dist/clinical-exam.js");
const X=()=>({}),items=t=>PN.TEMPLATES[t].sections.find(s=>s.id==="pe").items;
test("every contradiction rule names real findings, and names are unique in a system",()=>{
 for(const s of PN.PX){const all=[...s.normal,...s.abnormal];assert.equal(new Set(all).size,all.length,s.system);for(const ns of Object.values(s.rules))for(const n of ns)assert.ok(s.normal.includes(n),s.system+": "+n)}
 for(const t of ["init","fu"])assert.ok(items(t).some(i=>i[0]==="px"),t);assert.ok(items("wmfu").some(i=>i[0]==="px"));for(const t of ["pcinit","pcfu","wminit"])assert.ok(!items(t).some(i=>i[0]==="px"),t);
 const pe=items("fu").find(i=>i[1]==="pe")[3];assert.ok(pe.length>=16);for(const old of ["No acute distress observed","Respiratory effort normal","Abnormal findings","Not assessed"])assert.ok(pe.includes(old),old);
});
test("weight management follow-up drops HEENT/neck and skin, but never hides what a draft already says",()=>{
 const html=v=>PN.render({tpl:"wmfu",v},{},{part:"O"}),txt=v=>PN.text({tpl:"wmfu",v},"O");
 let h=html({});assert.doesNotMatch(h,/HEENT\/neck|name="psy_pSkin"/);assert.match(h,/Additional findings<\/span>[\s\S]*data-px-open="full"/);assert.match(h,/<input name="psy_peD"/);for(const x of ["pGen","pCv","pResp","pAbd","pExt","pNeuro","pPsy"])assert.match(h,new RegExp('name="psy_'+x+'"'));
 h=html({pSkin:["Rash"],pHeent_x:"goiter"});assert.match(h,/HEENT\/neck/);assert.match(h,/value="Rash" checked/);assert.match(txt({pSkin:["Rash"]}),/Skin: Rash/);
 assert.match(PN.render({tpl:"pcfu",v:{}},{},{part:"O"}),/HEENT\/neck/,"primary care is unchanged");assert.match(txt({peX:{Neck:{f:["Thyromegaly"]}}}),/- Neck: thyromegaly\./);
});
test("an abnormal choice on the note beside a normal one in the window is reported",()=>{
 assert.equal(PN.pxMismatch({pExt:["Edema"],peX:{Extremities:{f:["No peripheral edema"]}}}).length,1);assert.equal(PN.pxMismatch({pExt:["No edema"],peX:{Extremities:{f:["No peripheral edema"]}}}).length,0);assert.deepEqual(PN.pxConflicts({pExt:["No edema"],peX:{Extremities:{f:["Trace edema"]}}}),[["pExt","No edema"]]);
});
test("an abnormal finding clears only the normals it contradicts, and the reverse",()=>{
 let x=X();PN.pxNormal(x,"Cardiovascular");assert.equal(x.Cardiovascular.f.length,4);PN.pxToggle(x,"Cardiovascular","Murmur",true);assert.ok(!x.Cardiovascular.f.includes("No murmurs, rubs or gallops"));assert.ok(x.Cardiovascular.f.includes("Regular rate and rhythm"));
 PN.pxNormal(x,"Cardiovascular");assert.ok(x.Cardiovascular.f.includes("Murmur"),"Normal keeps a chosen abnormal");assert.ok(!x.Cardiovascular.f.includes("No murmurs, rubs or gallops"));
 PN.pxToggle(x,"Cardiovascular","No murmurs, rubs or gallops",true);assert.ok(!x.Cardiovascular.f.includes("Murmur"));
 PN.pxToggle(x,"Extremities","1+ pitting edema",true);PN.pxToggle(x,"Extremities","3+ pitting edema",true);assert.deepEqual(x.Extremities.f,["3+ pitting edema"]);
 PN.pxNormal(x,"Breast (if examined)");assert.ok(!x["Breast (if examined)"].f.includes("Chaperone present"),"never claims a chaperone by itself");
});
test("only known findings are kept, and the note text lists examined systems only",()=>{
 const v={pe:["Gait steady","Abnormal findings"],peX:{Skin:{f:["Healed self-harm scars","<b>x</b>"],o:"left forearm"},Bogus:{f:["Alert"]}},peD:"Seen with nurse"};
 assert.deepEqual(PN.pxClean(v.peX),{Skin:{f:["Healed self-harm scars"],o:"left forearm"}});
 for(const t of ["init","fu"]){const s=PN.text({tpl:t,v},"O");assert.match(s,/- Skin: healed self-harm scars; left forearm\./);assert.match(s,/Seen with nurse/);assert.doesNotMatch(s,/Cardiovascular|Bogus/)}
 assert.equal(PN.text({tpl:"fu",v:{}},"O"),"");
});
test("broad normals on the note that no longer fit are found",()=>{
 const c=v=>PN.pxConflicts(v).map(x=>x[1]);
 assert.deepEqual(c({pe:["Gait steady","Lungs clear","No tremor"],peX:{"Movement / medication effects":{f:["Shuffling gait"]}}}),["Gait steady"]);
 assert.deepEqual(c({peNeuro:["No focal deficits on exam"],peX:{Neurologic:{f:["Focal weakness"]}}}),["No focal deficits on exam"]);assert.deepEqual(c({pe:["Gait steady"],peX:{Neurologic:{f:["Gait steady"]}}}),[]);
 const r=CE.reconcile({detailedExam:{"motor|Gait|":{result:"Abnormal"}},psy:{v:{pe:["Gait steady","No tremor"],peX:{Neurologic:{f:["Gait steady","Alert"]}}}}});assert.deepEqual(r.psy.v.pe,["No tremor"]);assert.deepEqual(r.psy.v.peX.Neurologic.f,["Alert"]);
});
