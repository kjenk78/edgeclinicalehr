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
  // Open the dedicated procedure sections on first encounter; normal visit templates keep their prior behavior.
  replace('if(sec.parentElement===f&&!sectSeen.has(h)){sectSeen.add(h);sectCollapsed.add(h)}','if(sec.parentElement===f&&!sectSeen.has(h)){sectSeen.add(h);if(!noteDraft?.aesthetics)sectCollapsed.add(h)}');
  // IV administration records use existing nurse-note list, inbox and co-sign flow.
  replace('function nurseNoteView(id){let n=(db.nurseNotes||[]).find(x=>x.id===id&&x.clinic===clinicId);if(!n)return;','function nurseNoteView(id){let n=(db.nurseNotes||[]).find(x=>x.id===id&&x.clinic===clinicId);if(!n)return;if(n.ivTherapy)return EdgeIV.view(n);');
  replace('panel("Nurse injection notes",','panel("Nursing procedure notes",');
  replace('empty("No injection notes yet.")','empty("No nursing procedure notes yet.")');
  return source;
}
