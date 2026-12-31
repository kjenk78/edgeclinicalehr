// Clinic-selectable templates, not an authorization to treat without individualized discussion.
// FDA/manufacturer references and content review notes are in docs/aesthetics-consents.md.
const intro = `MY CHOICE
I understand this is an elective cosmetic procedure. My clinician has discussed the intended benefit, the exact product or device, treatment area, risks specific to me, expected recovery, costs and alternatives (including doing nothing or waiting). I have shared my medical history, medicines and supplements, allergies, pregnancy/breastfeeding status and prior procedures or reactions. I have had a chance to ask questions and received answers. Results vary and are not guaranteed. Further sessions, maintenance or corrective care may be needed; any new or changed treatment requires a new discussion and consent. I can decline or withdraw before treatment. This consent is only for the treatment described above, not for future or additional procedures.

`;
const ending = `

FOLLOW-UP AND MY DECISION
I will follow my individualized aftercare instructions, attend recommended follow-up, and contact the clinic promptly about unexpected symptoms. In an emergency I will call 911 or go to an emergency department; I will not wait for a portal, text or voicemail reply. This form does not authorize photographs for marketing or publication.

[[check*:aes_understood|I understand the proposed treatment, benefits, risks and alternatives, and my questions have been answered.]]
[[check*:aes_voluntary|I voluntarily consent to the specified procedure for this visit.]]`;
export const AESTHETIC_CONSENTS = {
  general:{title:"Aesthetics – General evaluation and consultation consent",category:"Consent",body:`PURPOSE
I agree to an aesthetic evaluation, including discussion of my goals, medical history, medications, allergies, examination of the areas of concern, and treatment planning. This consent does not authorize injections, fat reduction, laser treatment or other aesthetic procedures. Separate consent for the actual procedure is needed after discussion with my clinician.

MY RIGHTS
Cosmetic treatment is elective. I may ask questions, seek another opinion, decline or stop the evaluation. No outcome is guaranteed. My health information is handled under the clinic’s privacy practices. Clinical photography is separately optional; nothing here authorizes marketing or publication.

[[check*:aes_understood|I have read this form and had the opportunity to ask questions.]]
[[check*:aes_voluntary|I voluntarily consent to the aesthetic consultation only.]]`},
  toxin:{title:"Aesthetics – Botulinum toxin (Botox / neurotoxin) consent",category:"Consent",body:intro+`ABOUT THE TREATMENT
Botulinum toxin temporarily reduces activity of selected muscles to soften expression lines or address the specific concern discussed. Different brands are not interchangeable. Effects vary and wear off; repeat treatments may be considered.

RISKS
Possible effects include injection discomfort, bruising, redness, swelling, headache, uneven results, weakness in nearby muscles, reduced facial movement, drooping brows or eyelids, dry eye or visual symptoms. The effect may not be as intended and cannot be immediately reversed. Rare but serious effects include severe allergic reactions and spread of toxin beyond the treated area, which may cause generalized weakness, difficulty speaking, swallowing or breathing and can be life-threatening. These problems may develop hours to weeks later. The clinician will review for allergy to the product, infection at the site, neuromuscular conditions, difficulty swallowing or breathing and interacting medicines.

Get emergency care immediately for difficulty breathing, swallowing or speaking, marked generalized weakness, or serious allergic symptoms. Contact the clinic promptly for new eyelid droop, eye irritation, double vision or other concerning symptoms; sudden vision changes warrant emergency evaluation.`+ending},
  filler:{title:"Aesthetics – Dermal filler consent",category:"Consent",body:intro+`ABOUT THE TREATMENT
Dermal filler can add or restore volume or soften certain lines. The effect and duration depend on the exact filler and intended area; some fillers may be difficult or impossible to remove. Not all products or treatment areas have FDA approval. Reasonable alternatives may include other products or cosmetic approaches, deferring or no treatment.

RISKS
Possible effects include pain, tenderness, swelling, redness, bruising, itching, bumps, asymmetry and over- or under-correction. Delayed inflammation, nodules or granulomas, infection, allergic reaction, discoloration, migration and scarring may occur; treatment or removal may be needed. An accidental blockage of a blood vessel or interruption of blood supply is uncommon but can cause skin or tissue death, permanent scarring, vision loss/blindness or stroke. Review product ingredients/allergies, active infection or inflammation, prior fillers or surgery, and bleeding and immune-related history.

Seek immediate medical attention for unusual or worsening pain, pale, gray, blue or mottled skin, or any vision change during or after injection. Call 911 for sudden visual loss, facial droop, difficulty speaking, weakness, severe headache or other stroke symptoms, breathing difficulty or severe allergic symptoms. Do not wait for a scheduled follow-up.`+ending},
  cooling:{title:"Aesthetics – Cryolipolysis (CoolSculpting) consent",category:"Consent",body:intro+`ABOUT THE TREATMENT
Controlled cooling is used to reduce localized subcutaneous fat. It is not a treatment for obesity or a means of weight loss, and results emerge over weeks to months. Additional sessions may be considered; alternatives include accepting the current appearance, other body-contouring approaches or surgery after consultation.

RISKS
Common effects include pulling, intense cold, aching, stinging, redness, swelling, bruising, tenderness, temporary firmness and numbness or altered sensation. Pain or numbness can persist. Less common serious problems include cold burns, skin or fat injury, nerve injury, prolonged pain, hernia or aggravation of a hernia, contour irregularity and paradoxical adipose hyperplasia (the treated fat enlarges rather than shrinking, sometimes months later; it may require surgery and may not resolve on its own). The clinician will screen for cold-related blood disorders, impaired circulation/sensation, hernia, recent surgery or scars and skin conditions in the treatment area, and review the safety information for the actual device.

Contact the clinic promptly for blistering, skin breakdown, severe or persistent pain, worsening numbness, or an enlarging firm bulge in the treated area. Seek emergency evaluation for severe abdominal pain, persistent vomiting, breathing or swallowing problems, or other emergency symptoms.`+ending},
  kybella:{title:"Aesthetics – Kybella (deoxycholic acid) consent",category:"Consent",body:intro+`ABOUT THE TREATMENT
Kybella is an injectable prescription medication for reducing moderate to severe fat fullness beneath the chin in adults. It is not approved for fat outside the under-chin region, and that use is not recommended. Results may take weeks and more than one session; alternatives include other appropriately indicated cosmetic approaches, surgery consultation or no treatment.

RISKS
Common effects include swelling, bruising, pain, numbness, redness, hardness and discoloration. The treatment can cause injury to a facial nerve, resulting in an uneven smile or facial weakness; swallowing difficulty; bleeding; skin ulceration, tissue death, infection, scarring or hair loss. Other tissue injury can occur and additional treatment may be needed. The clinician must consider infection in the treatment area, swallowing problems, bleeding risks, prior procedures or altered anatomy, and other causes of fullness.

Contact the clinic promptly for a new uneven smile, facial weakness, worsening swelling, skin sores, signs of infection or persistent pain. Get emergency care immediately for breathing or significant swallowing difficulty, rapidly progressive neck swelling or severe allergic symptoms.`+ending},
  photo:{title:"Aesthetics – Optional clinical photography consent",category:"Consent",body:`OPTIONAL CLINICAL PHOTOGRAPHY
I authorize photographs of only the described treatment area(s) for clinical assessment, procedure documentation and comparison of results. Images will be stored in my health record with appropriate access controls and may be used or disclosed as permitted for my care and under the clinic’s privacy practices. My face, distinctive marks or other features may identify me.

I may decline photographs or ask that photography stop; my clinician can explain any effect on documenting or safely evaluating my care. No marketing, social media, external publication, or public use is authorized by this form. Such use requires separate authorization where applicable.

[[check*:aes_understood|I have discussed the proposed clinical images and understand how they will be used.]]
[[check*:aes_voluntary|I voluntarily agree to the specific clinical photographs described above.]]`},
  marketing:{title:"Aesthetics – OPTIONAL photo marketing authorization",category:"Privacy & HIPAA",body:`VOLUNTARY AUTHORIZATION FOR SPECIFIED MARKETING USE
I authorize only the use or disclosure of the photograph(s) specifically described above, by the identified discloser to the identified recipients, through the named channels for the stated marketing purpose. The authorization expires on the specified date or event. I understand that the images may identify me even if my name is not used. Public recipients may copy or redisclose them, and they may no longer be protected by federal privacy rules; prior public distribution may not be recoverable.

I may refuse to sign this form without affecting my treatment, payment, enrollment or benefit eligibility. I may revoke my permission in writing at any time by delivering it to the clinic privacy contact shown above; revocation does not affect actions already taken in reliance on my authorization. I can obtain a copy of this signed authorization. This authorization is separate from clinical photography and treatment consent, does not permit undisclosed uses or recipients, and does not authorize additional photographs or extend beyond the stated expiration.

[[check*:aes_understood|I understand the scope, potential public exposure, expiration, and how to revoke this authorization.]]
[[check*:aes_voluntary|I freely AUTHORIZE the specified marketing disclosure. I understand I may decline by not signing.]]`}
};
export const consentKey = f => typeof f?.aestheticConsent==="string" && Object.hasOwn(AESTHETIC_CONSENTS,f.aestheticConsent)?f.aestheticConsent:"";
export const consentId = id => typeof id==="string" && id.startsWith("aes-consent-");
export const procedure = key => ["toxin","filler","cooling","kybella"].includes(key);
export const FIELD_LABELS = {
  general:[["date","Consultation date"]],
  toxin:[["date","Treatment date"],["product","Exact product / brand"],["area","Treatment area(s)"],["discussion","Individualized discussion / additional risks, benefits, choices and applicable off-label use"]],
  filler:[["date","Treatment date"],["product","Exact filler / brand"],["area","Treatment area(s)"],["discussion","Individualized discussion / additional risks, benefits, choices and applicable off-label use"]],
  cooling:[["date","Treatment date"],["product","Exact device / model"],["area","Treatment area(s)"],["discussion","Individualized discussion / additional risks, benefits, choices and applicable off-label use"]],
  kybella:[["date","Treatment date"],["product","Exact product / brand"],["area","Treatment area(s)"],["discussion","Individualized discussion / additional risks, benefits, choices and applicable off-label use"]],
  photo:[["date","Visit date"],["area","Photographs / areas and clinical purpose"]],
  marketing:[["images","Exact images to be used (date and description)"],["discloser","Person or clinic authorized to disclose"],["recipients","Specific recipient(s) or audience and publication channels"],["purpose","Specific marketing purpose"],["expiration","Expiration date or event"],["revocation","Clinic privacy contact and written revocation delivery address"],["remuneration","Third-party remuneration: state whether the clinic will receive it and, if so, describe it"]]
};
const error=(status,message)=>Object.assign(new Error(message),{status});
export function normalizeConsentContext(key,raw) {
  if(!Object.hasOwn(FIELD_LABELS,key)||raw?.confirmed!==true)throw error(400,"Confirm the discussion before requesting this consent.");
  const out={confirmed:true};
  for(const [field,label] of FIELD_LABELS[key]){
    const value=typeof raw[field]==="string"?raw[field].replace(/[\x00-\x1f\x7f]/g," ").trim():"";
    if(!value||value.length>(field==="discussion"?1000:300)||value.includes("[[")||value.includes("]]"))throw error(400,"Enter "+label+" before requesting consent.");
    if(field==="date"&&(!/^\d{4}-\d{2}-\d{2}$/.test(value)||!Number.isFinite(Date.parse(value))||new Date(value).toISOString().slice(0,10)!==value))throw error(400,"Enter the actual visit date.");
    out[field]=value;
  }
  return out;
}
export function consentBody(form,ctx,by) {
 const key=consentKey(form);
 const lines=FIELD_LABELS[key].map(([field,label])=>label+": "+ctx[field]);
 return "PATIENT-SPECIFIC PLAN\n"+lines.join("\n")+"\nDiscussed and prepared by: "+by+"\n\n"+form.body;
}
export function validateTemplate(f,prior,canManage) {
 const key=consentKey(f);
 if(!canManage)throw error(403,"Only authorized form managers can change aesthetics consent templates.");
 if(!key||!consentId(f.id)||!f.clinic||f.clinic==="__all__"||f.packet!==false||f.kind!=="text"||typeof f.body!=="string"||f.body.length>30000||!f.body.includes("[[check*:aes_understood|")||!f.body.includes("[[check*:aes_voluntary|")||typeof f.version!=="string"||!f.version.trim())throw error(400,"Invalid clinic aesthetics consent. Keep the required acknowledgments and do not add this form to automatic packets.");
 const fields=[...f.body.matchAll(/\[\[(check|text|tel)(\*?):([a-z0-9_]{1,40})\|([^\]\n]{1,600})\]\]/g)];
 if(fields.some(m=>m[3].startsWith("sms_"))||["aes_understood","aes_voluntary"].some(k=>fields.filter(m=>m[3]===k).length!==1||!fields.some(m=>m[1]==="check"&&m[2]==="*"&&m[3]===k)))throw error(400,"Keep exactly one required checkbox for each consent acknowledgment; SMS permission is separate.");
 if(prior&&(prior.clinic!==f.clinic||consentKey(prior)!==key))throw error(403,"A clinic aesthetics consent cannot be moved or converted.");
 if(prior&&prior.body!==f.body&&prior.version===f.version)throw error(400,"Change the version when revising an aesthetics consent.");
}
export function mayPrepareConsent(me){return me?.kind==="admin"||me?.kind==="staff"&&(["Clinician","Supervisor"].includes(me.role)||me.role==="Subadministrator"&&me.isProvider===true);}
