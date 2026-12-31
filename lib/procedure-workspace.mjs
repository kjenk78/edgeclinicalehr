// Keep the procedure templates independent of the large legacy workspace.
// Each integration seam must occur exactly once: fail at startup rather than
// silently ship a composer that cannot capture or freeze its clinical data.
export function procedureWorkspace(source){
  function replace(before,after){const i=source.indexOf(before);if(i<0||source.indexOf(before,i+before.length)>=0)throw Error("Procedure workspace integration anchor changed: "+before.slice(0,80));source=source.slice(0,i)+after+source.slice(i+before.length);}
  replace('(window.EdgeBrief?.button(p)||"")','(window.EdgeBrief?.button(p)||"")+(window.EdgeAesthetics?.chartButton(p)||"")+(window.EdgeIV?.chartButton(p)||"")');
  replace('const data=new FormData(f);for(let [k,v]of data)','if(noteDraft.aesthetics)EdgeAesthetics.capture(f,noteDraft);const data=new FormData(f);for(let [k,v]of data)');
  replace('if(n.brief)return EdgeBrief.composer(n);','if(n.aesthetics)return EdgeAesthetics.composer(n);if(n.brief)return EdgeBrief.composer(n);');
  replace('if(n.brief)return EdgeBrief.text(n);','if(n.aesthetics)return EdgeAesthetics.content(n);if(n.brief)return EdgeBrief.text(n);');
  replace('if(n.brief)return EdgeBrief.checks(n);','if(n.aesthetics)return EdgeAesthetics.checks(n);if(n.brief)return EdgeBrief.checks(n);');
  replace('if(n.brief)return EdgeBrief.warnings(n);','if(n.aesthetics)return EdgeAesthetics.warnings(n);if(n.brief)return EdgeBrief.warnings(n);');
  replace('if(!n.date)return "Enter the encounter date before signing.";','if(!n.date)return "Enter the encounter date before signing.";if(n.aesthetics){const err=EdgeAesthetics.validate(n);if(err)return err;}');
  replace('...(n.brief?{brief:true,briefImage:clone(n.briefImage||null)}:{})','...(n.brief?{brief:true,briefImage:clone(n.briefImage||null)}:{}),...(n.aesthetics?{aesthetics:clone(n.aesthetics)}:{})');
  replace('nested=f.brief?(title==="OBJECTIVE"?EdgeBrief.docImage(f):"")','nested=f.brief?(title==="OBJECTIVE"?(f.aesthetics?EdgeAesthetics.print(f.aesthetics):EdgeBrief.docImage(f)):"")');
  replace('esc(f.brief?EdgeBrief.docTitle(title)[0]:title[0]||"")','esc(f.aesthetics?EdgeAesthetics.title(title)[0]:f.brief?EdgeBrief.docTitle(title)[0]:title[0]||"")');
  replace('esc(f.brief?EdgeBrief.docTitle(title):title[0]+title.slice(1).toLowerCase())','esc(f.aesthetics?EdgeAesthetics.title(title):f.brief?EdgeBrief.docTitle(title):title[0]+title.slice(1).toLowerCase())');
  replace('btn("Print / Save PDF","printnote:"+id,"file","primary")','(window.EdgeAesthetics?.ledgerButton(n)||"")+btn("Print / Save PDF","printnote:"+id,"file","primary")');
  replace('let sel={general:"[name=s]",','let sel={aesVisit:\'[data-aes-field="visit"]\',aesConsent:\'[data-aes-field="consent"]\',aesProducts:\'[data-aes-action^="product-add"]\',aesAssessment:\'[data-aes-field="assessment"]\',aesAftercare:\'[data-aes-field="aftercare"]\',general:"[name=s]",');
  // The built-in, unscored aesthetics intake uses the existing secure questionnaire workflow.
  replace('const screenDefs={','const screenDefs={aestheticsIntake:{name:EdgeAestheticsIntake.NAME,label:"Procedure-specific health history and precautions",items:EdgeAestheticsIntake.items.map(x=>x[1])},');
  replace('const BUILTIN_NATIVE_PATIENT=["phq","phq2","gad","cssrs"];','const BUILTIN_NATIVE_PATIENT=["phq","phq2","gad","cssrs","aestheticsIntake"];');
  replace('function screeningScore(kind,d,patientEntry=false){','function screeningScore(kind,d,patientEntry=false){if(kind===EdgeAestheticsIntake.KIND)return EdgeAestheticsIntake.score(d);');
  replace('function screenQuestionnaire(kind,patient){','function screenQuestionnaire(kind,patient){if(kind===EdgeAestheticsIntake.KIND)return EdgeAestheticsIntake.html();');
  replace('source:f.patientEntry?"Patient self-report":"Clinician-administered"','source:f.patientEntry?"Patient self-report":f.kind===EdgeAestheticsIntake.KIND?"Patient-reported (staff-assisted)":"Clinician-administered"');
  replace('review:!f.patientEntry&&!outcome.flag&&','review:f.kind!==EdgeAestheticsIntake.KIND&&!f.patientEntry&&!outcome.flag&&');
  replace('function screeningReviewForm(pid,id){let r=screenRecord(pid,id);if(!r||!canEdit()||r.review)return;',`function screeningReviewForm(pid,id){let r=screenRecord(pid,id);if(!r||!canEdit()||r.review)return;if(r.kind===EdgeAestheticsIntake.KIND){if(page==="composer")captured();modal("Review aesthetics health history",callout("Patient-reported history. Verify the current proposed treatment, product or device labeling, patient history and examination. Review does not establish clearance.", "warn") + '<div style="white-space:pre-wrap">'+esc(r.resultDetails)+'</div><details><summary>All patient responses</summary>'+(r.answers||[]).map(a=>'<div class="file-row">'+esc(a)+'</div>').join("")+'</details>'+area(r.aestheticReviewRequired?"Clinical assessment, clarifications and plan (required)":"Clinical review note (optional)","note","","Document applicable contraindications, precautions and plan; do not treat if contraindicated.","span")+'<label class="check"><input type="checkbox" name="confirmed" required> I verified the patient-reported answers and assessed the proposed treatment. This is not an automatic treatment clearance.</label>'+hid("patient",pid)+hid("id",id),"screenreview","Document review",true);return;}`);
  replace('if(r.flag&&!d.note?.trim())return toast("Document your assessment and follow-up of the suicide-related response.");','if(r.flag&&!d.note?.trim())return toast("Document your assessment and follow-up of the suicide-related response.");if(r.kind===EdgeAestheticsIntake.KIND&&r.aestheticReviewRequired&&!d.note?.trim())return toast("Document clinical assessment and clarification of the aesthetics history before review.");');
  // Open the dedicated procedure sections on first encounter; normal visit templates keep their prior behavior.
  replace('if(sec.parentElement===f&&!sectSeen.has(h)){sectSeen.add(h);sectCollapsed.add(h)}','if(sec.parentElement===f&&!sectSeen.has(h)){sectSeen.add(h);if(!noteDraft?.aesthetics)sectCollapsed.add(h)}');
  // IV administration records use existing nurse-note list, inbox and co-sign flow.
  replace('function nurseNoteView(id){let n=(db.nurseNotes||[]).find(x=>x.id===id&&x.clinic===clinicId);if(!n)return;','function nurseNoteView(id){let n=(db.nurseNotes||[]).find(x=>x.id===id&&x.clinic===clinicId);if(!n)return;if(n.ivTherapy)return EdgeIV.view(n);');
  replace('panel("Nurse injection notes",','panel("Nursing procedure notes",');
  replace('empty("No injection notes yet.")','empty("No nursing procedure notes yet.")');
  return source;
}
