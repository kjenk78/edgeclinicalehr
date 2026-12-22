import { draftClaim, paperFormData, electronicClaimDraft } from "./claim-formats.mjs";
const escapeHtml=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
export function claimReview(input){
 const claim=draftClaim(input);
 const paper=paperFormData(claim);
 const electronic=electronicClaimDraft(claim);
 return {claimId:claim.id,clinicId:claim.clinicId,format:paper.format,electronicFormat:electronic.format,totalChargeCents:claim.totalChargeCents,fields:paper.fields,submissionEnabled:false};
}
export function printableClaimReview(input){
 const r=claimReview(input);
 const rows=Object.entries(r.fields).map(([k,v])=>"<tr><th>"+escapeHtml(k)+"</th><td>"+escapeHtml(typeof v==="object"?JSON.stringify(v):v)+"</td></tr>").join("");
 return '<!doctype html><html lang="en"><meta charset="utf-8"><title>Claim review</title><style>body{font:14px Arial;margin:24px}table{border-collapse:collapse;width:100%}td,th{border:1px solid #888;padding:8px;text-align:left;overflow-wrap:anywhere}h2{color:#333}</style><h1>'+escapeHtml(r.format)+' claim review</h1><h2> DRAFT — NOT FOR SUBMISSION </h2><p>This is a field review, not an official claim form.</p><table>'+rows+'</table></html>';
}
