/* Shared patient/staff intake definition and response interpretation. No score, clearance, or treatment advice. */
(function(root,factory){
  const api=factory();if(typeof module==="object"&&module.exports)module.exports=api;else root.EdgeAestheticsIntake=api;
})(typeof window==="object"?window:globalThis,function(){
  "use strict";
  const KIND="aestheticsIntake",NAME="Aesthetics · New patient health history",VERSION="Aesthetics health history v1 (2026-12-31)";
  const answerChoices=["Yes","No","Not sure","Prefer not to answer"];
  const treatments=["Botulinum toxin (Botox or similar)","Dermal filler","Cryolipolysis (CoolSculpting)","Deoxycholic acid (Kybella)","Other aesthetic treatment","Multiple treatments / not sure"];
  // Flags only describe relevance to a specific procedure and labeling. They are not a diagnosis.
  const groups=[
    {title:"Health and safety history",items:[
      ["pregnancy","Are you pregnant, trying to become pregnant, or breastfeeding?","precaution","Pregnancy/lactation: safety data may be limited; review the proposed product or device."],
      ["allergy","Have you had anaphylaxis (a severe allergic reaction), or multiple severe allergies?","precaution","Severe allergies: some dermal fillers have product-specific contraindications; verify ingredients and history."],
      ["infection","Do you have an infection, cold sore, open sore or wound in the area you want treated?","warning","Possible local infection/wound: infection at injection site is a labeled contraindication for Botox Cosmetic and Kybella; active infection requires deferral of fillers. Verify site and cause."],
      ["inflammation","Do you have active rash, hives, acne cysts, or other inflamed skin in the area?","precaution","Active inflammation: defer dermal filler at an affected site until managed; assess other procedures."],
      ["bleeding","Do you have a bleeding/clotting disorder, easy bruising, or take blood thinners (including aspirin or antiplatelet medicine)?","precaution","Bleeding/antithrombotic history: review bruising/bleeding risk, especially for injections and cryolipolysis; do not change medicines without clinician guidance."],
      ["healing","Do you have diabetes, an immune condition, immune-suppressing treatment, or trouble healing wounds?","precaution","Healing/immune history: review infection, healing and product/device-specific precautions."],
      ["scars","Have you developed raised scars or keloids, or had a poor skin-healing reaction after a procedure?","precaution","Scarring/healing history: review proposed skin or injectable treatment."],
      ["cardiac","Do you have heart disease or another significant cardiovascular condition?","precaution","Cardiovascular disease: Botox Cosmetic labeling calls for caution; assess other procedures individually."],
      ["previousReaction","Have you had a complication or unexpected reaction to any aesthetic treatment (e.g., prolonged swelling, nodules, infection, tissue injury, weakness or vision symptoms)?","precaution","Previous aesthetic complication: clarify treatment, timing, resolution and any ongoing symptoms."]
    ]},
    {title:"Botulinum toxin / neurotoxin",items:[
      ["toxinAllergy","Have you ever been allergic to Botox, another botulinum toxin product, or one of its ingredients?","contra","Botox Cosmetic: known hypersensitivity to botulinum toxin/formulation components is a labeled contraindication. Confirm product and reaction."],
      ["muscleNerve","Do you have myasthenia gravis, Lambert-Eaton syndrome, ALS, another nerve/muscle disorder, or unexplained muscle weakness?","precaution","Neurotoxin: neuromuscular disorders can increase effects; assess separately."],
      ["swallow","Do you currently have, or have you ever had, trouble swallowing?","warning","Kybella labeling advises avoidance with current/prior dysphagia; Botox Cosmetic calls for caution with swallowing impairment. Clarify history."],
      ["breathing","Do you have ongoing trouble breathing, significant respiratory disease, or problems speaking due to weakness?","precaution","Neurotoxin: respiratory/speech impairment may increase risk; clinician assessment required."],
      ["toxinMeds","Do you use muscle relaxants, medicines for nerve/muscle disorders, or have you recently received injectable antibiotics?","precaution","Neurotoxin: review specific medicines, including aminoglycosides and agents affecting neuromuscular transmission."],
      ["recentToxin","Have you received botulinum toxin for cosmetic or medical reasons recently (including the last four months)?","precaution","Neurotoxin: establish product, date, amount and reaction; different toxin units are not interchangeable."]
    ]},
    {title:"Dermal fillers",items:[
      ["fillerAllergy","Have you reacted to a filler, hyaluronic acid filler ingredients, lidocaine/other numbing agents, or other injectable materials?","warning","Filler: some products contraindicate hypersensitivity to particular ingredients (including lidocaine in some products); verify exact product labeling."],
      ["priorFiller","Have you ever had filler, permanent filler, silicone injection, implants or surgery in the proposed area?","precaution","Filler: establish prior material, location and procedures before evaluation."],
      ["dental","Have you had a recent infection, dental procedure or vaccination, or do you have one planned soon?","precaution","Filler: inflammatory reactions have been reported around infections, dental procedures or vaccination; review timing and clinical context."]
    ]},
    {title:"Cryolipolysis / CoolSculpting",items:[
      ["coldBlood","Have you ever been diagnosed with cryoglobulinemia, cold agglutinin disease or paroxysmal cold hemoglobinuria?","contra","CoolSculpting/CoolSculpting Elite: these cold-sensitive blood disorders are manufacturer contraindications."],
      ["coldSkin","Do you have Raynaud’s disease, cold-induced hives, chilblains/pernio, or another condition triggered by cold?","warning","Cryolipolysis: FDA advises against fat freezing with cold sensitivity disorders; check device-specific labeling."],
      ["circulation","Do you have poor circulation, numbness, neuropathy or reduced skin sensation in the proposed area?","warning","Cryolipolysis: poor local circulation is an FDA do-not-treat condition; reduced sensation also warrants device-specific review."],
      ["hernia","Do you have a hernia, separated abdominal muscles, a surgical scar or recent surgery in the area?","warning","Cryolipolysis: FDA advises against treatment in/near hernias or structurally weak areas. Confirm site, scar and surgery history."],
      ["pah","Have you ever had fat freezing followed by a persistent enlarged or firm bulge in the treated area?","precaution","Cryolipolysis: assess prior possible paradoxical adipose hyperplasia or other complication."]
    ]},
    {title:"Deoxycholic acid / Kybella and other procedures",items:[
      ["neck","Have you had face, neck or chin surgery, prior cosmetic treatments, or a medical condition/lump in or near the neck?","precaution","Kybella: clarify anatomy, prior procedures and neck conditions. Labeling limits approved use to adult submental fat."],
      ["devices","Do you have any implanted electrical device, metal implant, or other implant in/near the area?","precaution","Other device-based treatments: confirm implanted-device compatibility and exact treatment labeling."],
      ["skinProducts","Are you using prescription acne medication, retinoids, photosensitizing medicines or other skin treatment products?","precaution","Laser/energy or skin procedures: check medicine, timing, skin condition and device-specific requirements."]
    ]}
  ];
  const items=groups.flatMap(g=>g.items);
  const fields=[["goals","What would you like to address? Include the area(s) and your goals."],["medications","List all medicines, vitamins, supplements and skin products, or say if none."],["allergies","List allergies and reactions, or say if none known."],["previous","List previous aesthetic procedures, approximate dates, product/device names if known, and any complications."],["details","Tell us more about any Yes, Not sure, or Prefer not to answer responses you want to discuss, or any other relevant medical conditions."]];
  const e=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  function choose(label,key,options){return '<label class="question-label">'+e(label)+'<select name="'+e(key)+'" required><option value="">Select response</option>'+options.map(v=>'<option value="'+e(v)+'">'+e(v)+'</option>').join("")+'</select></label>'}
  function html(){return '<p class="callout">Tell us about your health and past cosmetic treatments. Choose Not sure or Prefer not to answer if needed. Your answers are patient-reported; this form does not provide medical clearance or replace a consultation and consent.</p>'+choose("Which treatment are you considering?","treatment",treatments)+fields.map(([k,l])=>'<label class="question-label">'+e(l)+'<textarea name="'+k+'" rows="2" maxlength="1000" placeholder="Add details, or leave blank if you prefer to discuss in person."></textarea></label>').join("")+groups.map(g=>'<h3>'+e(g.title)+'</h3><div class="screen-question-list">'+g.items.map(([k,l])=>'<div class="screen-question">'+choose(l,k,answerChoices)+'</div>').join("")+'</div>').join("")+'<p class="muted">Please discuss any changes to medicines, health conditions or symptoms with the clinician before treatment. Do not stop prescribed medications based on this form.</p>'}
  function score(d){
    if(!d||typeof d!=="object"||Array.isArray(d)||!treatments.includes(d.treatment))return null;
    const raw={treatment:d.treatment};
    for(const [k] of fields){const v=d[k]??"";if(typeof v!=="string"||v.length>1000)return null;raw[k]=v.trim()}
    for(const [k] of items){if(!answerChoices.includes(d[k]))return null;raw[k]=d[k]}
    const answers=["Treatment interest: "+raw.treatment,...fields.map(([k,l])=>l+" — "+(raw[k]||"Not provided")),...items.map(([k,l])=>l+" — "+raw[k])];
    const prompts=items.filter(([k])=>raw[k]==="Yes").map(([k,l,level,detail])=>({level,text:detail}));
    const uncertain=items.filter(([k])=>raw[k]==="Not sure"||raw[k]==="Prefer not to answer").map(([k,l])=>l+" ("+raw[k]+")");
    const missing=fields.filter(([k])=>!raw[k]).map(([k,l])=>l);
    const requiresContext=!!(prompts.length||uncertain.length||missing.length);
    const summary=[...prompts.map(x=>({"contra":"Reported possible labeled contraindication","warning":"Reported warning / possible treatment deferral","precaution":"Reported precaution / review"})[x.level]+": "+x.text),...uncertain.map(x=>"Clarify: "+x),...missing.map(x=>"Not provided: "+x)].join("\n");
    return {answers,score:null,severity:requiresContext?"Clinical follow-up needed · patient-reported":"No affirmative or uncertain responses reported; clinician review still required",version:VERSION,resultDetails:summary||"No flagged history from these answers. Verify actual history, medicines, labeling, examination and consent; this is not clearance.",aestheticResponses:raw,aestheticReviewRequired:requiresContext,recordedResult:true,guidedResult:true,flag:false,urgent:false,difficulty:""};
  }
  function validReview(r){return !!(r?.review?.at&&r.review.by&&(!r.aestheticReviewRequired||String(r.review.note||"").trim()))}
  return {KIND,NAME,VERSION,items,fields,treatments,answerChoices,html,score,validReview};
});
