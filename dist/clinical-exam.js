/* Optional structured findings. No defaults imply an examination was performed.
 * Shared pure projection for drafts, previews and signed snapshots. */
(function(root,factory){
  const api=factory();
  if(typeof module==="object"&&module.exports)module.exports=api;
  else root.EdgeClinicalExam=api;
})(typeof globalThis==="object"?globalThis:this,function(){
  "use strict";
  const list=s=>s.split("|");
  const unable="Unable to assess";
  const normal=["Intact","Abnormal",unable], sensory=["Intact","Diminished","Absent","Hypersensitive","Asymmetric",unable], provocative=["Negative","Positive","Equivocal",unable];
  const groups=[];
  const group=(id,label,tests,options=provocative,bilateral=false)=>groups.push({id,label,tests:tests.map(t=>typeof t==="string"?{name:t,options,bilateral}:t)});
  const test=(name,options=normal,details=[],bilateral=false)=>({name,options,details,bilateral});
  group("sensory","Neurological — sensory",list("Pinprick sensation|Light touch (cotton wool)|Vibration (128 Hz)|Temperature discrimination|Proprioception|Two-point discrimination|Sharp/dull discrimination|Stereognosis|Graphesthesia"),sensory);
  group("motor","Neurological — motor, reflexes and coordination",[
    ...list("Shoulder abduction|Elbow flexion|Elbow extension|Wrist extension|Finger abduction|Hip flexion|Knee extension|Ankle dorsiflexion|Ankle plantarflexion").map(x=>test(x,["5/5","4/5","3/5","2/5","1/5","0/5",unable],[],true)),
    ...list("Biceps reflex|Brachioradialis reflex|Triceps reflex|Patellar reflex|Achilles reflex").map(x=>test(x,["0","1+","2+","3+","4+",unable],[],true)),
    ...list("Babinski response|Clonus|Pronator drift|Romberg").map(x=>test(x,provocative)),
    ...list("Finger-to-nose|Heel-to-shin|Rapid alternating movements|Gait|Tandem gait|Muscle tone").map(x=>test(x,normal))
  ]);
  const cn=[
    ["I — Olfactory","Anosmia|Hyposmia|Altered smell"],
    ["II — Optic","Reduced visual acuity|Visual field defect|Relative afferent pupillary defect|Abnormal fundoscopic findings"],
    ["III — Oculomotor","Ptosis|Anisocoria|Impaired pupillary response|Impaired adduction|Impaired elevation|Impaired depression"],
    ["IV — Trochlear","Vertical diplopia|Impaired depression in adduction"],
    ["V — Trigeminal","Decreased V1 sensation|Decreased V2 sensation|Decreased V3 sensation|Weak mastication|Reduced corneal reflex (afferent)"],
    ["VI — Abducens","Impaired abduction|Horizontal diplopia"],
    ["VII — Facial","Forehead weakness|Lower facial weakness|Incomplete eye closure|Facial asymmetry|Altered anterior tongue taste"],
    ["VIII — Vestibulocochlear","Decreased hearing|Abnormal Weber test|Abnormal Rinne test|Nystagmus|Vestibular dysfunction"],
    ["IX — Glossopharyngeal","Impaired pharyngeal sensation|Reduced gag reflex (afferent)|Altered posterior tongue taste"],
    ["X — Vagus","Dysphonia|Dysphagia|Palatal weakness|Uvula deviation|Reduced gag reflex (efferent)"],
    ["XI — Spinal accessory","Weak shoulder shrug|Weak head rotation"],
    ["XII — Hypoglossal","Tongue deviation|Tongue weakness|Atrophy|Fasciculations"]
  ];
  group("cn","Cranial nerves",cn.map(([name,details])=>test("CN "+name,normal,list(details))));
  const ortho={
    shoulder:["Shoulder","Empty can (Jobe)|Full can|Hawkins-Kennedy|Neer impingement|Drop arm|Speed's|Yergason's|Lift-off|Apprehension|Cross-body adduction"],
    elbow:["Elbow","Cozen's|Mill's|Maudsley's|Tinel's at cubital tunnel|Valgus stress|Varus stress"],
    wrist:["Wrist / hand","Phalen's|Reverse Phalen's|Tinel's at carpal tunnel|Finkelstein's|Durkan's compression|CMC grind"],
    hip:["Hip","FABER (Patrick's)|FADIR|Trendelenburg|Thomas|Ober|Log roll"],
    knee:["Knee","Anterior drawer|Posterior drawer|Lachman|McMurray|Thessaly|Apley compression|Valgus stress|Varus stress|Patellar apprehension|Patellar grind"],
    ankle:["Ankle / foot","Anterior drawer|Talar tilt|Thompson|Squeeze test|Windlass"],
    cervical:["Cervical spine","Spurling's|Cervical distraction|Upper limb tension|Lhermitte's sign"],
    lumbar:["Lumbar spine / SI joint","Straight leg raise|Crossed straight leg raise|Slump test|Femoral nerve stretch|Gaenslen's|SI compression|SI distraction|Thigh thrust"]
  };
  for(const [id,[label,names]] of Object.entries(ortho))group(id,"Musculoskeletal — "+label,[
    ...list(names).map(x=>test(x,provocative,[],true)),
    ...list("Active range of motion|Passive range of motion").map(x=>test(x,["Full","Reduced","Painful",unable],[],true)),
    ...list("Tenderness|Swelling|Effusion|Deformity|Instability|Crepitus").map(x=>test(x,["Absent","Present",unable],[],true)),
    test("Strength",["5/5","4/5","3/5","2/5","1/5","0/5",unable],[],true)
  ]);
  group("eyes","Eyes",[test("Visual acuity (Snellen)",["Recorded",unable]),test("Pupillary response",normal,[],true),test("Extraocular movements",normal),test("Visual fields",normal,[],true),test("Fundoscopy",normal,[],true)]);
  group("ent","ENT",[test("Weber",["Midline","Lateralizes left","Lateralizes right",unable]),test("Rinne",["Air conduction > bone conduction","Bone conduction ≥ air conduction",unable],[],true),test("Otoscopy",normal,[],true),test("Dix-Hallpike",provocative,[],true)]);
  group("cv","Cardiovascular",[test("Murmur",["Absent","Grade I/VI","Grade II/VI","Grade III/VI","Grade IV/VI","Grade V/VI","Grade VI/VI",unable]),test("Capillary refill",["≤ 2 seconds","> 2 seconds",unable]),test("Edema",["Absent","Trace","1+","2+","3+","4+",unable],[],true)]);
  group("resp","Respiratory",[test("Egophony",provocative),test("Tactile fremitus",["Normal","Increased","Decreased",unable]),test("Whispered pectoriloquy",provocative),test("Percussion",["Resonant","Dull","Hyperresonant",unable])]);
  group("abd","Abdominal",["Murphy's","McBurney point tenderness","Rovsing's","Psoas","Obturator","Rebound tenderness","CVA tenderness"]);
  group("vascular","Peripheral vascular",[...list("Radial pulse|Posterior tibial pulse|Dorsalis pedis pulse").map(x=>test(x,["0","1+","2+","3+","4+",unable],[],true)),test("Modified Allen test",["Normal","Abnormal",unable],[],true),test("Venous findings",normal),test("Arterial findings",normal)]);
  group("foot","Diabetic foot",[test("10-g monofilament (protective sensation)",sensory,[],true),test("Vibration (128 Hz)",sensory,[],true),test("Skin / ulcer inspection",normal,[],true),test("Pedal pulses",["Palpable","Diminished","Absent",unable],[],true)]);
  const catalog=new Map();
  for(const g of groups)for(const t of g.tests)for(const side of t.bilateral?["Left","Right"]:[""])catalog.set([g.id,t.name,side].join("|"),{...t,group:g.id,label:g.label,side});
  const clean=(v,max=500)=>typeof v==="string"?v.trim().slice(0,max).replace(/\s+/g," "):"";
  const sides=["Left","Right","Bilateral","Midline","Not applicable"];
  function normalizeExam(entries){
    const out={};
    for(const [key,t] of catalog){
      const r=entries?.[key];
      if(!r||!t.options.includes(r.result))continue;
      const item={result:r.result};
      if(!t.side&&sides.includes(r.side))item.side=r.side;
      const note=clean(r.note);
      if(note)item.note=note;
      if(r.result==="Abnormal"&&t.details?.length&&Array.isArray(r.details)){
        const ds=t.details.filter(v=>r.details.includes(v));if(ds.length)item.details=ds;
      }
      out[key]=item;
    }
    return out;
  }
  function examText(entries){
    const by=new Map();
    for(const [key,r] of Object.entries(normalizeExam(entries))){
      const t=catalog.get(key);
      const side=t.side||r.side;
      const line=t.name+(side&&side!=="Not applicable"?" ("+side.toLowerCase()+")":"")+": "+r.result+(r.details?.length?" — "+r.details.join(", "):"")+(r.note?" — "+r.note:"")+".";
      if(!by.has(t.label))by.set(t.label,[]);by.get(t.label).push(line);
    }
    return [...by].map(([label,lines])=>label+":\n"+lines.join("\n")).join("\n");
  }
  const painChoices={
    frequency:list("Intermittent|Occasional|Frequent|Constant"),
    quality:list("Aching|Burning|Dull|Sharp|Shooting|Stabbing|Throbbing|Tightness|Numbness|Tingling|Cramping"),
    radiation:list("None|Left arm|Right arm|Left leg|Right leg|Neck|Back|Other"),
    mechanism:list("Gradual|Sudden|Fall|Lifting|Accident|Work-related|Unknown"),
    aggravating:list("Bending|Lifting|Movement|Sitting|Standing|Walking|Twisting|Other"),
    relieving:list("Rest|Medication|Heat|Ice|Massage|Physical therapy|None|Other"),
    function:list("Sleep|Mobility|Work|Activities of daily living|None|Other"),
    associated:list("Weakness|Paresthesia|Swelling|Stiffness|None|Other")
  };
  const views=["figure","cranial","palmar","dorsalHand","plantar","dorsalFoot","spine"];
  function normalizePain(rows){
    if(!Array.isArray(rows))return [];
    return rows.slice(0,30).flatMap(p=>{
      if(!p||!views.includes(p.view)||typeof p.x!=="number"||typeof p.y!=="number"||!Number.isFinite(p.x)||!Number.isFinite(p.y)||p.x<0||p.x>260||p.y<0||p.y>300||!clean(p.loc,120))return [];
      const r={view:p.view,x:Math.round(p.x),y:Math.round(p.y),loc:clean(p.loc,120)};
      if(p.score!==""&&p.score!=null&&/^([0-9]|10)$/.test(String(p.score)))r.score=String(p.score);
      for(const k of ["frequency","mechanism"])if(painChoices[k].includes(p[k]))r[k]=p[k];
      for(const k of ["quality","radiation","aggravating","relieving","function","associated"])if(Array.isArray(p[k])){
        let a=painChoices[k].filter(v=>p[k].includes(v));if(a.length>1)a=a.filter(v=>v!=="None");if(a.length)r[k]=a;
      }
      for(const k of ["onset","radiationOther","aggravatingOther","relievingOther","functionOther","associatedOther","notes"]){const s=clean(p[k]);if(s&&(!k.endsWith("Other")||r[k.slice(0,-5)]?.includes("Other")))r[k]=s}
      return [r];
    });
  }
  const labels={quality:"Quality",radiation:"Radiation",aggravating:"Aggravated by",relieving:"Relieved by",function:"Functional impact",associated:"Associated symptoms"};
  function painText(rows){
    return normalizePain(rows).map((p,i)=>{
      const parts=["Pain #"+(i+1)+": "+p.loc,p.score!==undefined?"Severity "+p.score+"/10":"",p.frequency?"Frequency: "+p.frequency:"",p.onset?"Onset / duration: "+p.onset:"",p.mechanism?"Onset / mechanism: "+p.mechanism:""];
      for(const [k,label] of Object.entries(labels))if(p[k]?.length)parts.push(label+": "+p[k].map(v=>v==="Other"&&p[k+"Other"]?p[k+"Other"]:v).join(", "));
      if(p.notes)parts.push(p.notes);
      return parts.filter(Boolean).join("; ")+".";
    }).join("\n");
  }
  // These are explicitly conflicting broad normal checkboxes, not inferred diagnoses.
  // Keep unrelated routine results and free-text intact.
  function reconcile(n){
    const a={...(n.assessmentSelections||{})};
    const v=n.psy?.v?{...n.psy.v}:null;
    const remove=(keys,fields)=>{for(const k of keys)delete a[k];if(v)for(const [k,vals] of Object.entries(fields||{}))if(Array.isArray(v[k]))v[k]=v[k].filter(x=>!vals.includes(x));};
    // The same for the psychiatric follow-up choices and the full physical exam window.
    const plain=(vals,px)=>{remove([],{pe:vals});if(v?.peX&&px){const [sys,finds]=px,r=v.peX[sys];if(Array.isArray(r?.f))v.peX={...v.peX,[sys]:{...r,f:r.f.filter(x=>!finds.includes(x))}}}};
    const exam=normalizeExam(n.detailedExam);
    for(const [key,r] of Object.entries(exam)){
      const t=catalog.get(key),g=t.group;
      const nonnormal=!(["Intact","Negative","Normal","Full","5/5","2+","Palpable","Absent","≤ 2 seconds","Air conduction > bone conduction","Midline","Resonant"].includes(r.result));
      if(g==="cn"&&r.result!=="Intact")remove(["pe_10_5"],{pNeuro:["CN grossly intact on exam"]});
      if(g==="sensory"&&r.result!=="Intact"||g==="foot"&&t.name.includes("monofilament")&&r.result!=="Intact")remove(["pe_10_6","pe_10_15"],{pNeuro:["Sensation intact"]});
      if((g==="cn"||g==="sensory")&&r.result!=="Intact"||g==="motor"&&nonnormal)remove(["pe_10_2"],{pNeuro:["No focal deficits on exam"],peNeuro:["No focal deficits on exam"]});
      if((g==="cn"||g==="sensory")&&r.result!=="Intact"||g==="motor"&&nonnormal)plain(["No focal neurological deficit"],["Neurologic",["No focal deficit on exam"]]);
      if(g==="cn"&&r.result!=="Intact")plain([],["Neurologic",["Cranial nerves II to XII grossly intact"]]);
      if(g==="sensory"&&r.result!=="Intact")plain([],["Neurologic",["Sensation intact"]]);
      if(g==="motor"&&["Gait","Tandem gait"].includes(t.name)&&nonnormal)plain(["Gait steady"],["Neurologic",["Gait steady"]]);
      if(g==="motor"&&t.name==="Muscle tone"&&nonnormal)plain(["Muscle tone normal"],["Movement / medication effects",["Muscle tone normal"]]);
      if((g==="motor"||Object.hasOwn(ortho,g))&&/^([0-4]\/5)$/.test(r.result)&&t.options.includes("5/5"))plain(["Strength grossly normal"],["Musculoskeletal",["Strength 5/5 in all extremities"]]);
      if(g==="cv"&&t.name==="Murmur"&&nonnormal)plain([],["Cardiovascular",["No murmurs, rubs or gallops"]]);
      if(g==="cv"&&t.name==="Edema"&&nonnormal)plain(["No swelling in legs or feet"],["Extremities",["No peripheral edema"]]);
      if(g==="eyes"&&t.name==="Pupillary response"&&nonnormal)plain(["Pupils equal and reactive"],["Head / eyes",["Pupils equal, round and reactive to light"]]);
      if((g==="motor"||Object.hasOwn(ortho,g))&&t.name==="Gait"&&nonnormal)remove(["pe_8_7","pe_10_4"],{pMsk:["Normal gait"],pExt:["Normal gait"]});
      if((g==="motor"||Object.hasOwn(ortho,g))&&/^([0-4]\/5|Unable to assess)$/.test(r.result)&&t.options.includes("5/5"))remove(["pe_8_5"],{pNeuro:["Strength intact"]});
      if(g==="motor"&&t.name.endsWith("reflex")&&r.result!=="2+")remove(["pe_10_8"]);
      if(g==="motor"&&["Finger-to-nose","Heel-to-shin","Rapid alternating movements"].includes(t.name)&&nonnormal)remove(["pe_10_9"]);
      if(Object.hasOwn(ortho,g)&&t.name.includes("range of motion")&&r.result!=="Full")remove(["pe_8_0"],{pMsk:["Normal ROM in examined joints"]});
      if(Object.hasOwn(ortho,g)&&r.result==="Present"&&["Swelling","Deformity"].includes(t.name))remove([],{pMsk:[t.name==="Swelling"?"No swelling":"No deformity"]});
      if(g==="cv"&&t.name==="Murmur"&&r.result!=="Absent")remove(["pe_4_3"],{pCv:["No murmur"]});
      if(g==="cv"&&t.name==="Edema"&&r.result!=="Absent")remove(["pe_7_0"],{pExt:["No edema"]});
      if((g==="vascular"||g==="foot")&&(t.name.toLowerCase().includes("pulse"))&&nonnormal)remove(["pe_7_2"],{pCv:["Pulses intact"]});
      if(g==="abd"&&r.result==="Positive")remove(["pe_6_1","pe_6_10"],{pAbd:["Nontender"]});
      if(g==="eyes"&&t.name==="Extraocular movements"&&nonnormal)remove(["pe_1_5"],{pEye:["EOM intact"]});
      if(g==="eyes"&&t.name==="Pupillary response"&&nonnormal)remove(["pe_1_1"],{pEye:["PERRLA"]});
    }
    return {...n,assessmentSelections:a,...(v?{psy:{...n.psy,v}}:{})};
  }
  return {groups,catalog,painChoices,views,sides,normalizeExam,normalizePain,examText,painText,reconcile};
});
