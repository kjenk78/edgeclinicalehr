// CDA-shaped narrative development preview. No C-CDA template assertion,
// clinical attestation, transport, ingestion, reconciliation, or validation.
import { randomUUID } from "node:crypto";
import { PilotError } from "./fhir-read-preview.mjs";
import {previewPatientLogicalId} from "./interoperability-preview.mjs";
const LOINC="2.16.840.1.113883.6.1";
const list=x=>Array.isArray(x)?x:[];
const txt=x=>typeof x==="string"?x:"";
const desc=x=>txt(x?.text)||list(x?.coding).map(c=>[txt(c?.code),txt(c?.display)].filter(Boolean).join(" ")).join(" / ");
const missing="No mapped information in this engineering preview; absence must not be interpreted as a negative finding.";
// Reject illegal XML 1.0 characters rather than altering recorded information.
// No input can become markup, attributes, entity declarations or external URLs.
function esc(x){
  const s=String(x??"");
  if(!/^[\u0009\u000A\u000D\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]*$/u.test(s))
    throw new PilotError(422,"invalid","Source contains characters not permitted in XML.");
  return s.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;").replace(/'/g,"&apos;");
}
const tag=(name,v)=>"<"+name+">"+esc(v)+"</"+name+">";
const date=x=>txt(x).replace(/-/g,"");
const stamp=x=>x.toISOString().slice(0,19).replace(/[-:T]/g,"")+"+0000";
const code=(value,display)=>'<code code="'+esc(value)+'" codeSystem="'+LOINC+'" codeSystemName="LOINC" displayName="'+esc(display)+'"/>';
function section(title,loinc,columns,rows,notice=""){
  const header="<thead><tr>"+columns.map(x=>tag("th",x)).join("")+"</tr></thead>";
  const body="<tbody>"+rows.map(r=>"<tr>"+r.map(c=>tag("td",c)).join("")+"</tr>").join("")+"</tbody>";
  return "<component><section>"+(loinc?code(loinc,title):'<code nullFlavor="NI"/>')+tag("title",title)+"<text>"+
    (notice?tag("paragraph",notice):"")+(rows.length?'<table border="1" width="100%">'+header+body+"</table>":tag("paragraph",missing))+
    "</text></section></component>";
}
function value(r){
  return r.valueQuantity?[r.valueQuantity.value,r.valueQuantity.unit].join(" "):r.valueString!==undefined?txt(r.valueString):
    list(r.component).map(c=>desc(c.code)+": "+[c.valueQuantity?.value,c.valueQuantity?.unit].join(" ")).join("; ");
}
export function buildCdaSummary({chart,preview,clinicName,now=new Date(),documentId=randomUUID()}){
  const resources=list(preview?.bundle?.entry).map(e=>e.resource),byType=t=>resources.filter(r=>r.resourceType===t);
  const p=byType("Patient")[0];
  if(!p||p.id!==previewPatientLogicalId(chart.clinic,chart.id)||chart.id!==p.identifier?.[0]?.value)throw new PilotError(422,"invalid","Invalid summary patient.");
  for(const v of list(chart.vaccines))if(v&&(v.patient!==undefined&&v.patient!==chart.id||v.clinic!==undefined&&v.clinic!==chart.clinic))
    throw new PilotError(422,"invalid","Conflicting injection record scope.");
  const sections=[
    section("Allergy and intolerance history","48765-2",["Recorded allergy history"],txt(chart.allergies)?[[chart.allergies]]:[],
      "Source text only; no coded substance, reaction, verification or absence assertion has been generated."),
    section("Problems","11450-4",["Recorded diagnosis","Status"],byType("Condition").map(r=>[desc(r.code),"Clinical and verification status not established"])),
    section("Medications","10160-0",["Record type","Medication","Recorded status","Directions / quantity"],[
      ...byType("MedicationStatement").map(r=>["Chart medication statement",desc(r.medicationCodeableConcept),r.status,list(r.dosage).map(d=>d.text).join("; ")]),
      ...byType("MedicationRequest").map(r=>["Medication order",desc(r.medicationCodeableConcept),r.status,list(r.dosageInstruction).map(d=>d.text).join("; ")]),
      ...byType("MedicationDispense").map(r=>["Documented dispense",desc(r.medicationCodeableConcept),r.status,[r.quantity?.value,r.quantity?.unit].join(" ")])
    ],"Orders and dispenses do not establish that the patient actually took a medication. Terminology is not validated."),
    section("Vital signs","8716-3",["Measurement","Recorded value","Recorded date"],byType("Observation").filter(r=>list(r.category).some(c=>list(c.coding).some(x=>x.code==="vital-signs"))).map(r=>[desc(r.code),value(r),r.effectiveDateTime||""])),
    section("Diagnostic results","30954-2",["Result or report","Recorded value or conclusion","Recorded status"],[
      ...byType("Observation").filter(r=>r.valueString!==undefined).map(r=>[desc(r.code),value(r),r.status]),
      ...byType("DiagnosticReport").map(r=>[desc(r.code),r.conclusion||"See mapped reported values",r.status])
    ],"Local diagnostic label/value and report text only; terminology and timing remain unvalidated."),
    section("Encounters","46240-8",["Type","Calendar date","Recorded status"],byType("Encounter").map(r=>[list(r.type).map(desc).join("; "),r.period?.start||"",r.status]),
      "Only mapped completed visits with corroborating signed-note records."),
    section("Unclassified vaccine and injection records",null,["Recorded product","Date","Status","Recorded dose / route / site"],list(chart.vaccines).filter(v=>v&&txt(v.name)).map(v=>[v.name,txt(v.date),txt(v.status),[txt(v.dose),txt(v.route),txt(v.site)].filter(Boolean).join(" / ")]),
      "The source workflow combines vaccines and non-vaccine injections. These records must not be treated as an immunization registry extract."),
    section("Engineering limitations",null,["Mapping notice"],list(preview.warnings).map(w=>[w]),
      "Synthetic incomplete narrative. Not a conformant C-CDA CCD, clinical attestation, referral or transfer document. Signed-note attachments and addenda are not included.")
  ];
  const time=stamp(now);
  const xml='<?xml version="1.0" encoding="UTF-8"?>\n'+
    '<ClinicalDocument xmlns="urn:hl7-org:v3"><realmCode code="US"/><typeId root="2.16.840.1.113883.1.3" extension="POCD_HD000040"/>'+
    '<id root="'+esc(documentId)+'"/>'+code("34133-9","Summarization of episode note")+
    '<title>SYNTHETIC ENGINEERING PREVIEW — NOT FOR CLINICAL USE</title><effectiveTime value="'+time+'"/><confidentialityCode nullFlavor="UNK"/><languageCode code="en-US"/>'+
    '<recordTarget><patientRole><id root="'+esc(p.id)+'"/><patient>'+
    (p.name?.[0]?.text?tag("name",p.name[0].text):'<name nullFlavor="NI"/>')+
    '<administrativeGenderCode nullFlavor="NI"/>'+(p.birthDate?'<birthTime value="'+esc(date(p.birthDate))+'"/>':'<birthTime nullFlavor="NI"/>')+
    '</patient></patientRole></recordTarget>'+
    '<author><time value="'+time+'"/><assignedAuthor><id nullFlavor="NI"/><assignedAuthoringDevice>'+
    '<manufacturerModelName>EdgeClinical engineering preview</manufacturerModelName><softwareName>Synthetic summary generator</softwareName>'+
    '</assignedAuthoringDevice></assignedAuthor></author>'+
    '<custodian><assignedCustodian><representedCustodianOrganization><id nullFlavor="NI"/>'+
    (txt(clinicName)?tag("name",clinicName):'<name nullFlavor="NI"/>')+
    '</representedCustodianOrganization></assignedCustodian></custodian>'+
    '<component><structuredBody>'+sections.join("")+'</structuredBody></component></ClinicalDocument>';
  if(Buffer.byteLength(xml)>2*1024*1024)throw new PilotError(413,"too-costly","Summary exceeds synthetic preview limit.");
  return xml;
}
