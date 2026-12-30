// What a visit note put in the chart, and taking it back out when the note is masked or deleted. Nothing is erased: medications,
// vaccines and screenings are kept, marked, and left out of the chart; orders are cancelled; each step is recorded on the note
// so unmasking or restoring it puts the items back. Items that went out the door (dispensed, sent, in progress) are only pointed out.
window.EdgeNoteItems=(()=>{
const real=s=>String(s||"").trim(),dxOf=n=>(n.signedBody?.dx?.length?n.signedBody.dx:n.dx)||[],dose=m=>[m.name,m.strength&&m.strength!=="Not recorded"?m.strength:"",m.dose,m.frequency].filter(x=>real(x)&&x!=="Not recorded").join(" ");
const canDx=()=>role!=="Supervisor",cancellable=["Draft","Signed \u2022 not sent"];
const medFields=["name","strength","dose","route","frequency","indication","status","source","start","stop","stopReason","notes","recordedBy","updatedAt"];
function find(n){
 const p=P(n.patient),items=[],keep=[],done=new Set((n.chartRemovals||[]).filter(r=>!r.undone).map(r=>r.key));if(!p)return {items,keep};
 const add=(key,kind,label,on,note="")=>{if(!done.has(key))items.push({key,kind,label,on,note})},rx=scoped("rxOrders").filter(r=>r.encounter===n.id&&r.patient===p.id),given=scoped("dispenses").filter(d=>d.encounter===n.id&&!d.void);
 for(const m of p.medications||[]){if(m.removedWithNote)continue;
  const orders=rx.filter(r=>r.chartMedication===m.id&&!r.dispenseId),r=orders.at(-1),out=given.some(d=>d.medication===m.id),sent=orders.some(r=>r.erx?.vendor||r.erxPrescriptionId)||!!m.erxPrescriptionId&&orders.length>0,hist=(m.history||[]).length;
  const tie=m.fromNote?.id===n.id?{at:m.fromNote.at,added:m.fromNote.added}:m.noteId===n.id&&n.wlMedsApplied?{at:n.wlMedsApplied.at,added:!hist}:r&&/^(Added|Updated)/.test(r.chartDisposition||"")?{at:r.chartedAt,added:/^Added/.test(r.chartDisposition)}:out?{at:m.updatedAt,added:!hist}:null;
  if(!tie){if(!hist&&m.recordedBy&&m.recordedBy===n.provider&&real(m.updatedAt).slice(0,10)===n.date&&currentMedication(m)&&!orders.length)add("med+"+m.id,"Medication",dose(m),false,"Recorded the same day by the same provider. It isn\u2019t linked to the note, so check first.");continue}
  if(m.updatedAt!==tie.at){keep.push(dose(m)+": changed again after this note, so it stays. Review it on the medication list.");continue}
  const warn=out?"Dispensed at this visit. Remove it only if this patient didn\u2019t get it.":sent?"This prescription was sent. Remove it only if this patient isn\u2019t taking it, and cancel it with the pharmacy.":"";
  if(tie.added)add("med+"+m.id,"Medication",dose(m),!warn,warn);else if(hist){const b=m.history.at(-1);add("med~"+m.id,"Medication change",m.name+": back to "+[dose({...b,name:""})||"the earlier entry",b.status&&b.status!==m.status?"("+b.status.toLowerCase()+")":""].filter(Boolean).join(" "),!warn,warn)}}
 for(const r of rx){if(r.status==="Cancelled")continue;if(r.dispenseId||r.overrideDispense)keep.push(r.name+": dispensed. The dispensing record and stock don\u2019t change. Void the dispense if it shouldn\u2019t have happened.");else if(r.erx?.vendor||r.erxPrescriptionId)keep.push(r.name+": prescription sent. Cancel it in eNavvi or call the pharmacy.");else if(cancellable.includes(r.status))add("rx-"+r.id,"Prescription",[r.name,r.strength].filter(Boolean).join(" ")+" (not sent)",true)}
 for(const d of given)if(!rx.some(r=>r.dispenseId===d.id||r.overrideDispense===d.id))keep.push((d.name||"Medication")+": dispensed. The dispensing record and stock don\u2019t change.");
 for(const o of scoped("orders").filter(o=>o.encounter===n.id&&o.patient===p.id&&o.status!=="Cancelled")){if(cancellable.includes(o.status))add("order-"+o.id,"Order",o.test+" (not sent)",true);else keep.push(o.test+": "+o.status.toLowerCase()+". Contact the lab or facility if it was for the wrong patient.")}
 const others=new Set(scoped("notes").filter(x=>x.patient===p.id&&x.id!==n.id&&!x.masked).flatMap(x=>dxOf(x).map(d=>d[0])));
 if(n.status!=="Draft"||n.dxAdded)for(const d of dxOf(n))if((p.dx||[]).some(x=>x[0]===d[0])&&!others.has(d[0])&&(!n.dxAdded||n.dxAdded.includes(d[0]))){if(canDx())add("dx-"+d[0],"Diagnosis",d[0]+" "+(d[1]||""),!!n.dxAdded,n.dxAdded?"":"No other note uses it, but it may have been in the chart before this note.");else keep.push("Diagnosis "+d[0]+": ask a clinician to review the problem list.")}
 for(const v of p.vaccines||[])if(v.encounter===n.id&&!v.removedWithNote){const on=/onsite/i.test(v.status);add("vax-"+v.id,"Vaccine or injection",v.name+" ("+fmtDate(v.date)+")",!on,on?"Recorded as given here. Remove it only if this patient didn\u2019t get it. Stock doesn\u2019t change.":"")}
 for(const s of screeningResults(p))if(s.encounter===n.id){const pt=/patient|kiosk|portal/i.test(s.source||"");add("scr-"+s.id,"Screening",(screenDefs[s.kind]?.name||"Screening")+" ("+fmtDate(s.date||real(s.at).slice(0,10))+")",!pt,pt?"The patient answered this one. Remove it only if it isn\u2019t theirs.":"")}
 if(scoped("claims").some(c=>c.note===n.id&&c.status!=="Void")||scoped("patientCharges").some(c=>c.encounter===n.id&&!c.void))keep.push("Billing: this note has a charge or claim. Billing staff should review it.");
 if(scoped("nurseNotes").some(x=>x.encounter===n.id))keep.push("Nurse injection notes for this visit are separate records.");
 return {items,keep};
}
function vitalCount(n){const p=P(n.patient);if(!p)return 0;const was=n.masked,before=chartVitals(p).length;n.masked=was||{};const after=chartVitals(p).length;if(was)n.masked=was;else delete n.masked;return before-after}
function formHtml(n,later=false){const {items,keep}=find(n),v=later?0:vitalCount(n),li=x=>'<li style="margin:4px 0">'+esc(x)+'</li>';
 return '<fieldset class="note-items" style="border:1px solid var(--line);border-radius:10px;padding:10px 14px 12px;margin:14px 0 0"><legend style="font-weight:600;padding:0 6px">Also remove from the chart</legend>'+(v?'<p style="margin:0 0 6px">'+v+" vital sign reading"+(v===1?"":"s")+' will be removed automatically.</p>':"")+(items.length?'<p class="muted" style="margin:0 0 4px">Added by this note. Uncheck anything that belongs to this patient.</p>'+items.map(i=>'<label class="check" style="margin-top:8px;align-items:flex-start"><input type="checkbox" name="undoItem" value="'+esc(i.key)+'"'+(i.on?" checked":"")+'><span><strong>'+esc(i.kind)+':</strong> '+esc(i.label)+(i.note?'<small class="muted" style="display:block">'+esc(i.note)+'</small>':"")+'</span></label>').join(""):v?"":'<p class="muted" style="margin:0">Nothing else in the chart is linked to this note.</p>')+(keep.length?'<p style="margin:12px 0 2px"><strong>Stays in the chart. Check these yourself:</strong></p><ul style="margin:0;padding-left:20px">'+keep.map(li).join("")+'</ul>':"")+'<p class="muted" style="margin:10px 0 0">Allergies and medical history aren\u2019t tracked by note. If they were changed at this visit, correct them in the chart.</p></fieldset>'}
const picked=()=>[...document.querySelectorAll('#modal-root [name="undoItem"]:checked')].map(e=>e.value);
function apply(n,keys){
 const p=P(n.patient),at=new Date().toISOString(),by=topName()||role,ok=new Map(find(n).items.map(i=>[i.key,i])),log=[],mark={note:n.id,at,by};
 for(const key of keys){const item=ok.get(key);if(!item||!p)continue;const id=key.slice(4),rec={key,kind:item.kind,label:item.label,at,by};
  if(key.startsWith("med+")){const m=p.medications.find(x=>x.id===id);rec.was={status:m.status,stop:m.stop||"",stopReason:m.stopReason||"",updatedAt:m.updatedAt};Object.assign(m,{status:"Entered in error",stop:today(),stopReason:"Its visit note was masked or deleted",updatedAt:at,removedWithNote:mark})}
  else if(key.startsWith("med~")){const m=p.medications.find(x=>x.id===id),now=Object.fromEntries(medFields.map(k=>[k,m[k]??""])),last=m.lastPrescription?clone(m.lastPrescription):null;rec.was={...now,lastPrescription:last,noteId:m.noteId||"",fromNote:m.fromNote||null};Object.assign(m,m.history.at(-1),{updatedAt:at,noteId:"",fromNote:null});m.history.push({...now,stopReason:"Change undone: its visit note was masked or deleted"});if(last&&scoped("rxOrders").some(r=>r.id===last.orderId&&r.encounter===n.id)){const e=(m.prescriptionHistory||[]).filter(e=>e.encounter!==n.id).at(-1);if(e)m.lastPrescription=clone(e);else delete m.lastPrescription}}
  else if(key.startsWith("rx-")||key.startsWith("order-")){const cut=key.startsWith("rx-")?3:6,o=(cut===3?db.rxOrders:db.orders).find(x=>x.id===key.slice(cut)&&x.clinic===n.clinic);rec.was={status:o.status};o.status="Cancelled";(o.events??=[]).push({at,by,action:"Cancelled \u2014 its visit note was masked or deleted"})}
  else if(key.startsWith("dx-")){const code=key.slice(3),i=p.dx.findIndex(d=>d[0]===code);rec.was={dx:clone(p.dx[i]),primary:p.primaryDx===code};p.dx.splice(i,1);if(rec.was.primary)p.primaryDx=""}
  else if(key.startsWith("vax-")){const v=p.vaccines.find(x=>x.id===id);rec.was={status:v.status};v.status="Entered in error";v.removedWithNote=mark}
  else if(key.startsWith("scr-"))p.screenings.find(x=>x.id===id).removedWithNote=mark;
  log.push(rec)}
 if(log.length){n.chartRemovals=[...(n.chartRemovals||[]),...log];p.medReviewAt=log.some(r=>/^med/.test(r.key))?null:p.medReviewAt}
 return log}
// Puts back only what is still as this left it; anything a clinician changed since is theirs.
function undo(n){const p=P(n.patient),at=new Date().toISOString();let back=0,left=0;for(const r of (n.chartRemovals||[]).filter(r=>!r.undone)){let ok=false;const id=r.key.slice(4);if(p){
  if(r.key.startsWith("med+")){const m=p.medications.find(x=>x.id===id);if(m?.removedWithNote?.note===n.id){Object.assign(m,r.was,{removedWithNote:null});ok=true}}
  else if(r.key.startsWith("med~")){const m=p.medications.find(x=>x.id===id);if(m&&m.updatedAt===r.at){m.history.push(Object.fromEntries(medFields.map(k=>[k,m[k]??""])));const {lastPrescription,...was}=r.was;Object.assign(m,was);if(lastPrescription)m.lastPrescription=clone(lastPrescription);ok=true}}
  else if(r.key.startsWith("rx-")||r.key.startsWith("order-")){const cut=r.key.startsWith("rx-")?3:6,o=(cut===3?db.rxOrders:db.orders).find(x=>x.id===r.key.slice(cut));if(o?.status==="Cancelled"&&o.events?.at(-1)?.at===r.at){o.status=r.was.status;o.events.push({at,by:topName()||role,action:o.status+" \u2014 visit note restored"});ok=true}}
  else if(r.key.startsWith("dx-")){if(!p.dx.some(d=>d[0]===r.was.dx[0])){p.dx.push(clone(r.was.dx));if(r.was.primary&&!p.primaryDx)p.primaryDx=r.was.dx[0];ok=true}}
  else if(r.key.startsWith("vax-")){const v=(p.vaccines||[]).find(x=>x.id===id);if(v?.removedWithNote?.note===n.id){v.status=r.was.status;v.removedWithNote=null;ok=true}}
  else if(r.key.startsWith("scr-")){const s=(p.screenings||[]).find(x=>x.id===id);if(s?.removedWithNote?.note===n.id){s.removedWithNote=null;ok=true}}}
 r.undone=at;ok?back++:left++}
 return {back,left}}
const words=log=>log.length?". Also removed from the chart: "+log.map(r=>r.kind.toLowerCase()+" "+r.label).join("; "):"";
const summary=n=>{const r=(n.chartRemovals||[]).filter(x=>!x.undone);return r.length?'<p class="muted" style="margin:10px 0 0"><small>Also removed from the chart: '+esc(r.map(x=>x.label).join("; "))+'</small></p>':""};
const restored=r=>r.back||r.left?(r.back?" "+r.back+" chart item"+(r.back===1?"":"s")+" put back.":"")+(r.left?" "+r.left+" changed since, so review "+(r.left===1?"it":"them")+" yourself.":""):"";
// Notes masked or deleted before this existed: an administrator can go through the same list.
const hidden=id=>{const n=scoped("notes").find(x=>x.id===id&&x.masked);return n||scoped("noteArchive").find(a=>a.note?.id===id)?.note};
function review(id){const n=orgAdmin()&&hidden(id);if(!n)return;modal("Chart items from this note",'<p style="margin:0"><strong>'+esc(name(n.patient))+'</strong> \u00b7 '+fmtDate(n.date)+' \u00b7 '+esc(n.type||"")+'</p>'+formHtml(n,true)+hid("id",id),find(n).items.length?"noteitems":"","Remove selected")}
function saveReview(d){const n=orgAdmin()&&hidden(d.id);if(!n)return;const keys=picked();if(!keys.length)return toast("Choose at least one item, or close this window.");const log=apply(n,keys);audit("Chart items reviewed for hidden note "+n.id+words(log));close();render();toast(log.length+" item"+(log.length===1?"":"s")+" removed from the chart.")}
return {find,formHtml,picked,apply,undo,words,summary,restored,review,saveReview};
})();
