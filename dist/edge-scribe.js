/* Fictional-data-only encounter scribe. No network, audio capture or persistence. */
(function(){
"use strict";
const templates={
"SOAP note":["Subjective","Objective","Assessment","Plan"],
"Psychiatric evaluation":["Psychiatric history","Observed mental status","Clinician assessment","Treatment and safety plan"],
"Medication management":["Response and tolerability","Observed findings","Clinician assessment","Medication and follow-up plan"],
"Weight management":["Weight history and tolerance","Measured weight and vitals","Clinician assessment","Treatment and follow-up"],
"Primary care":["Interval history","Exam and results","Clinician assessment","Treatment and follow-up"],
"Psychotherapy":["Reported concerns","Observed behavior","Clinician formulation","Interventions and follow-up"],
"Telehealth":["Reported history","Remote observations","Clinician assessment","Plan and precautions"]};
let active=null;
function enabled(){return !window.EDGE_REAL && !external && C()?.id===clinicId && C().edgeScribeEnabled===true;}
function adminAllowed(){return !window.EDGE_REAL && orgAdmin() && !external;}
window.edgeScribeEnabled=enabled;
window.edgeScribeAdminPanel=function(){if(!adminAllowed())return "";return panel("Optional clinical features","AI Scribe is off by default. Providers may always document manually.","",'<div class="panel-body">'+db.clinics.map(c=>'<div class="row" style="margin-bottom:12px"><strong>'+esc(c.name)+'</strong><span>'+(c.edgeScribeEnabled===true?"Enabled":"Disabled")+'</span><button type="button" class="btn small" data-edge-scribe-toggle="'+esc(c.id)+'">'+(c.edgeScribeEnabled===true?"Disable":"Enable")+' AI Scribe</button></div>').join("")+'<small>Fictional-data preview only. No AI service or audio recording is connected.</small></div>');};
function permitted(){return enabled()&&page==="composer"&&noteDraft&&canEdit()&&!locked(noteDraft)&&!sessionBlocked();}
function open(){
if(!permitted())return;
captured();
const id=noteDraft.id,patient=noteDraft.patient;
modal("Edge AI Scribe — development preview",'<div id="edgeScribe"><p><strong>Fictional encounters only.</strong> This local prototype organizes clinician-labeled text; no microphone or AI service is connected. Never enter real patient information.</p><label class="field"><span>Template</span><select id="esTemplate">'+Object.keys(templates).map(t=>'<option>'+t+'</option>').join("")+'</select></label><label class="check"><input id="esConfirm" type="checkbox"> I confirm this is fictional sample data.</label><label class="field"><span>Encounter text (label each line S:, O:, A: or P:)</span><textarea id="esSource" rows="7" maxlength="20000" placeholder="S: Patient reports..."></textarea></label><div class="row"><button type="button" class="btn" id="esSample">Load fictional example</button><button type="button" class="btn primary" id="esGenerate">Organize draft</button></div><p id="esStatus" role="status"></p><div id="esDraft" hidden><div id="esFields"></div><label class="check"><input id="esReview" type="checkbox"> I reviewed the draft and verified its contents.</label><button type="button" class="btn primary" id="esApply">Append to unsigned encounter</button></div></div>',"", "",true);
const root=document.getElementById("edgeScribe"),q=s=>root.querySelector(s);
active=root;
let generated=false;
function invalidate(){generated=false;q("#esDraft").hidden=true;q("#esStatus").textContent="Generate a new draft after changes.";}
q("#esTemplate").onchange=invalidate;q("#esSource").oninput=invalidate;q("#esConfirm").onchange=invalidate;
q("#esSample").onclick=()=>{q("#esSource").value="S: Fictional patient reports improved appetite control and mild nausea.\nO: No measurements supplied in this example.\nA: Clinician documented weight-management follow-up.\nP: Clinician discussed nutrition and follow-up in four weeks.";invalidate();};
q("#esGenerate").onclick=()=>{
if(!q("#esConfirm").checked){q("#esStatus").textContent="Confirm fictional data first.";return;}
const raw=q("#esSource").value.trim();if(!raw){q("#esStatus").textContent="Enter fictional encounter text.";return;}
const sections={s:[],o:[],a:[],p:[]};let current=null,unassigned=[];
for(const line of raw.split(/\r?\n/)){const m=line.match(/^\s*([SOAP]):\s*(.*)$/i);if(m){current=m[1].toLowerCase();if(m[2])sections[current].push(m[2]);}else if(line.trim()){if(current)sections[current].push(line);else unassigned.push(line);}}
if(unassigned.length){q("#esStatus").textContent="Label all text with S:, O:, A: or P: before generating.";return;}
const fields=q("#esFields");fields.replaceChildren();
Object.keys(sections).forEach((k,i)=>{const label=document.createElement("label");label.className="field";const span=document.createElement("span");span.textContent=templates[q("#esTemplate").value][i];const ta=document.createElement("textarea");ta.id="es-"+k;ta.rows=4;ta.value=sections[k].join("\n");ta.oninput=()=>{q("#esReview").checked=false;};label.append(span,ta);fields.append(label);});
q("#esReview").checked=false;q("#esDraft").hidden=false;generated=true;q("#esStatus").textContent="Local draft created. Empty sections were not inferred.";
};
q("#esApply").onclick=()=>{
if(!generated||!q("#esConfirm").checked||!q("#esReview").checked){q("#esStatus").textContent="Generate and review the draft first.";return;}
if(!permitted()||noteDraft.id!==id||noteDraft.patient!==patient){q("#esStatus").textContent="Encounter changed or is locked. Nothing was applied.";return;}
captured();
for(const k of ["s","o","a","p"]){const v=q("#es-"+k).value.trim();if(v)noteDraft[k]=[noteDraft[k],v].filter(Boolean).join("\n\n");}
close();render();toast("Reviewed fictional scribe text appended to unsigned encounter. Save draft when ready.");
};
}
document.addEventListener("click",e=>{const toggle=e.target.closest("[data-edge-scribe-toggle]");if(toggle){e.preventDefault();if(!adminAllowed())return;const c=db.clinics.find(c=>c.id===toggle.dataset.edgeScribeToggle);if(!c)return;const next=c.edgeScribeEnabled!==true;if(!recordTransaction(()=>{c.edgeScribeEnabled=next;db.audit.unshift({clinic:c.id,time:new Date().toISOString(),role,msg:"AI Scribe preview "+(next?"enabled":"disabled")});}))return;render();toast("AI Scribe "+(next?"enabled":"disabled")+" for "+c.name);return;}const b=e.target.closest("[data-edge-scribe]");if(b){e.preventDefault();open();}});
})();
