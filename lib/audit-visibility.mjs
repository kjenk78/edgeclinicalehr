// Authentication and clinic-access audit data is organization-admin only.
// Operational/clinical events (including signed notes, chart access, exports,
// and inventory activity) remain available under the existing role policy.
// This is a read projection: no retained audit record is edited or dropped.
const normalize=v=>String(v||"").trim().toLowerCase().replace(/[^a-z0-9]+/g,"");
const privateKinds=new Set(["signin","login","logout","signout","failed","failedsignin","failedlogin","blocked","blockedsignin","blockedlogin","suspended","authentication","auth","mfa","session","sessionstarted","sessionended","clinicaccess","accesstoclinic","cliniclogin","clinicopened","clinicaccessed","clinicswitch","access","accesschange","permissionchange","workspaceaccess","workspacedisclosed"]);
export function isPrivateAccessAudit(row){
 if(!row||typeof row!=="object")return false;
 if(["kind","type","action","event","category"].some(k=>privateKinds.has(normalize(row[k]))))return true;
 // Historic workspace entries use free-text messages rather than kinds.
 // Match sign-in/access vocabulary, not clinical note signing or chart views.
 const msg=String(row.msg||row.message||"").replace(/[\u2010-\u2015]/g,"-");
 return /\b(?:sign[ -]?in|sign[ -]?out|signed[ -]?(?:in|out)|logged[ -]?(?:in|out)|log[ -]?in|log[ -]?out|authentication|two[ -]step|mfa|session (?:started|opened|ended|expired)|clinic (?:access(?:ed)?|opened|switched|entered)|access to (?:the |this |their |a )?clinic|(?:accessed|opened|entered|switched to) (?:the |a |another )?clinic|access (?:updated|changed|suspended|restored|granted|revoked)|permissions? (?:updated|changed|granted|revoked)|view-only access:|clinic (?:suspended|restored))\b/i.test(msg);
}
// Only reviewed, clinical/record-disclosure rules can appear in restricted
// security views/reports. In particular "late" may combine sign-ins with
// other activity; do not leak its first activity timestamp or identity.
export const restrictedSecurityEvent=e=>!["chart","export","print","fax","release","delete"].includes(e?.kind);
export const restrictedSecurityFlag=f=>!["related","charts","out","bulk"].includes(f?.rule);
