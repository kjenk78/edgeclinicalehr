import { AESTHETIC_CONSENTS, FIELD_LABELS } from "./aesthetic-consents.mjs";
export function aestheticConsentWorkspace(source){
 const replace=(before,after)=>{const i=source.indexOf(before);if(i<0||source.indexOf(before,i+before.length)>=0)throw Error("Aesthetics consent workspace anchor: "+before.slice(0,90));source=source.slice(0,i)+after+source.slice(i+before.length)};
 replace('m?btn("New text form","formnew","note","")','m?aestheticInstallButton()+btn("New text form","formnew","note","")');
 replace('function formsPage(){','function formsPage(){'); // explicit anchor
 replace('canSendForms()&&f.status!=="Archived"?btn("Send to patient"','canSendForms()&&aestheticCanPrepare(f)&&f.status!=="Archived"?btn("Send to patient"');
 replace('function formMetaFrom(d,old){','function formMetaFrom(d,old){if(old?.aestheticConsent){d.scope="clinic";delete d.packet;}');
 replace('function formMetaFields(f){return','function formMetaFields(f){if(f?.aestheticConsent)return field("Title","title","text",f.title,"required maxlength=140","span")+select("Category","category",FORM_CATEGORIES,f.category,"required")+hid("scope","clinic")+field("Version (change after editing text)","version","text",f.version,"required maxlength=20")+field("Effective date","effective","date",f.effective||today())+callout("This clinic-specific copy is never automatically sent with a registration packet. Keep the two required acknowledgment fields.");return');
 // Use the same form chooser, delivery methods, and request lifecycle.
 replace('let forms=formList().filter(f=>f.status!=="Archived"&&clinicSignable(f)).sort','let forms=formList().filter(f=>f.status!=="Archived"&&clinicSignable(f)&&aestheticCanPrepare(f)).sort');
 replace(`+(f.kind==="file"?" · file":"")+'</span></label>').join("")+'</div></div>'`,`+(f.kind==="file"?" · file":"")+'</span></label>').join("")+'</div></div>'+forms.map(f=>aestheticContextFields(f,f.id===formId)).join("")`);
 replace('let picked=formList().filter(f=>d["f_"+f.id]&&f.status!=="Archived");','let picked=formList().filter(f=>d["f_"+f.id]&&f.status!=="Archived"&&clinicSignable(f)&&aestheticCanPrepare(f));');
 replace('let fresh=picked.filter(f=>!dup.includes(f));','let fresh=picked.filter(f=>!dup.includes(f));if(picked.some(f=>f.aestheticConsent==="marketing")&&picked.length!==1)return toast("Request optional marketing authorization separately from treatment forms.");const contexts={};for(const f of fresh){if(!f.aestheticConsent)continue;let ctx=aestheticReadContext(f,d);if(!ctx)return;contexts[f.id]=ctx;}');
 replace('body:f.kind==="text"?f.body:undefined,file:f.kind==="file"?f.file:undefined,status:"Pending",requestedAt:now,requestedBy:topName()});audit("Forms sent to sign: "','body:f.kind==="text"?(f.aestheticConsent?aestheticPreviewBody(f,contexts[f.id]):f.body):undefined,file:f.kind==="file"?f.file:undefined,status:"Pending",requestedAt:now,requestedBy:topName(),...(f.aestheticConsent?{aestheticConsent:f.aestheticConsent,aestheticContext:contexts[f.id]}:{})});audit("Forms sent to sign: "');
 // A clinic can explicitly add independent editable copies, never auto-enrolled.
 const client=`
const AESTHETIC_CONSENT_CATALOG=${JSON.stringify(AESTHETIC_CONSENTS)}, AESTHETIC_CONSENT_FIELDS=${JSON.stringify(FIELD_LABELS)};
function aestheticCanPrepare(f){return !f.aestheticConsent||orgAdmin()||role==="Clinician"||role==="Supervisor"||meProvider()}
function aestheticInstallButton(){return Object.keys(AESTHETIC_CONSENT_CATALOG).some(key=>!formList().some(f=>f.clinic===clinicId&&f.aestheticConsent===key))?'<button type="button" class="btn" data-aesthetic-consent-install>Add aesthetics consents</button>':""}
function aestheticInstall(){
 if(!canManageForms()||sessionBlocked())return;
 let now=new Date().toISOString(),missing=Object.entries(AESTHETIC_CONSENT_CATALOG).filter(([key])=>!formList().some(f=>f.clinic===clinicId&&f.aestheticConsent===key));
 if(!missing.length)return toast("Aesthetics consent templates are already installed.");
 if(!recordTransaction(()=>{for(let [key,def] of missing)db.formTemplates.push({id:"aes-consent-"+key+"-"+uid().slice(0,10),clinic:clinicId,...def,kind:"text",version:"1.0",effective:today(),status:"Active",starter:true,note:STARTER_NOTE,packet:false,aestheticConsent:key,updatedAt:now,updatedBy:topName()});audit("Added clinic-specific aesthetics consent starter templates")}))return;
 render();toast("Aesthetics consent templates added. Review before use and choose clinic signing availability in Settings.");
}
function aestheticContextFields(f,selected){
 const fs=AESTHETIC_CONSENT_FIELDS[f.aestheticConsent];if(!fs)return "";
 let prefix="aes_"+f.id+"_";
 return '<div data-aesthetic-consent-context="'+esc(f.id)+'" '+(selected?"":"hidden")+' class="span" style="grid-column:1/-1;margin:0 0 4px;padding:12px;border-left:3px solid #a9bfce;background:#f4f8fb;border-radius:6px">'+
 '<strong>'+esc(f.title)+'</strong><p class="muted" style="margin-top:6px">'+(f.aestheticConsent==="marketing"?"Optional, separate authorization. Never a condition of treatment.":"Complete only after the clinician has discussed this specific plan with the patient.")+'</p>'+
 fs.map(([k,label])=>'<label class="field" style="margin-top:8px"><span>'+esc(label)+'</span>'+(k==="discussion"?'<textarea name="'+esc(prefix+k)+'" maxlength="1000" rows="3"></textarea>':'<input name="'+esc(prefix+k)+'" type="'+(k==="date"?"date":"text")+'" maxlength="300">')+'</label>').join("")+
 '<label class="check" style="margin-top:10px"><input type="checkbox" name="'+esc(prefix+"confirmed")+'"> '+(f.aestheticConsent==="marketing"?"I reviewed the specific optional authorization with the patient, including the right to decline.":"I discussed this specific plan, material risks, benefits, alternatives and questions with the patient. No unselected procedure is authorized.")+'</label></div>';
}
function aestheticReadContext(f,d){
 let prefix="aes_"+f.id+"_",out={confirmed:!!d[prefix+"confirmed"]};
 for(const [k,label] of AESTHETIC_CONSENT_FIELDS[f.aestheticConsent]){const v=String(d[prefix+k]||"").replace(/[\\x00-\\x1f\\x7f]/g," ").trim();if(!v||v.includes("[[")||v.includes("]]")){toast("Complete "+label+" for "+f.title);return null}out[k]=v}
 if(!out.confirmed){toast("Confirm the discussion for "+f.title);return null}return out;
}
function aestheticPreviewBody(f,ctx){return "PATIENT-SPECIFIC PLAN\\n"+AESTHETIC_CONSENT_FIELDS[f.aestheticConsent].map(([k,label])=>label+": "+ctx[k]).join("\\n")+"\\nDiscussed and prepared by: "+topName()+"\\n\\n"+f.body}
document.addEventListener("click",e=>{if(e.target.closest("[data-aesthetic-consent-install]")){e.preventDefault();e.stopImmediatePropagation();aestheticInstall();}},true);
document.addEventListener("change",e=>{if(!e.target.name?.startsWith("f_"))return;const id=e.target.name.slice(2);for(const x of document.querySelectorAll("[data-aesthetic-consent-context]"))if(x.dataset.aestheticConsentContext===id)x.hidden=!e.target.checked;},true);
`;
 return client+"\n"+source;
}
