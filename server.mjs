import { automationApi } from "./lib/clinic-automations.mjs";
import { clinicAutomationDeps, sweepClinicAutomations } from "./lib/api.mjs";
import { telnyxWorkspace } from "./lib/telnyx-workspace.mjs";
import { aestheticConsentWorkspace } from "./lib/aesthetic-consent-workspace.mjs";
import { procedureWorkspace } from "./lib/procedure-workspace.mjs";
import { labcorpSetupApi } from "./lib/labcorp-setup.mjs";
import { radiologySetupApi } from "./lib/radiology-setup.mjs";
import { radiologyWorkspace } from "./lib/radiology-workspace.mjs";
// EdgeClinical EHR server.
// - Public site.
// - Real accounts: /app workspace, /activate, and a JSON API that checks the
//   signed-in user on every request and scopes records by clinic and patient.
// Google Cloud Run handles TLS.
import http from "node:http";
import {createPharmacyDirectory, PharmacyDirectoryError} from "./lib/pharmacy-directory.mjs";
import { visitLinkApi } from "./lib/visit-link.mjs";
import { deleteAppointmentApi } from "./lib/appointment-delete.mjs";
import { publicTimeClock, timeClinics, timeClockApi, timeClockTidy } from "./lib/time-clock.mjs";
import {pharmacyPreferenceApi, readRecord} from "./lib/api.mjs";
import { medicationIntelligenceApi, MedicationRequestError } from "./lib/medication-intelligence.mjs";
import { mockNdcFetch } from "./lib/rx-ndc.mjs";
import { mockClassFetch } from "./lib/medication-history-checks.mjs";
import { enavviApi, receiveWebhook } from "./lib/enavvi.mjs";
import { payApi, publicPayApi, receiveStripe, visitPayment, assertVisitPaid, payClinics, runPayReminders } from "./lib/patient-payments.mjs";
import { readFileSync, existsSync } from "node:fs";
import { publicLimit, telehealthLink, checkVisitLink, insuranceCardViaVisit, vitalsViaVisit, session, loadDb, saveRecords, setDefaultClinic, setHighContrast, setClinicStatus, deletePatient, invite, activateOwner, passwordReset, resetLink, billingUsage, billingSettingsSave, signForm, notifySignRequests, notifyScreeningAssignment, openQuestionnaireLink, submitQuestionnaireLink, createSignLink, openSignLink, signViaLink, publicLoginInfo, intakeViaLink, photoIdViaLink, startPacket, runPacketReminders, HttpError, exchangeSetupLink, wlFollowup, smsStatus, smsTest, smsInbox, smsReview, smsAdministrativeText, smsFollowupLink, runSmsReminders, followupViaLink, publicRegister, publicBookInfo, publicBook , runTelehealthReminders} from "./lib/api.mjs";
import { isMock } from "./lib/identity.mjs";
import { telnyxCallback, signalwireInbound, signalwireDelivery } from "./lib/sms.mjs";
import { reviewRequest } from "./lib/trust-request.mjs";
import { mailConfigured as trustMailConfigured } from "./lib/mailer.mjs";
import { contact } from "./lib/contact.mjs";
import { scanApi } from "./lib/scan.mjs";
import { patientLettersApi } from "./lib/patient-letters.mjs";
import { membershipApi, runMembershipDues } from "./lib/memberships.mjs";
import { clinicAgreementsApi } from "./lib/clinic-agreements.mjs";
import { agreementRequestsApi, agreementLinkApi } from "./lib/agreement-requests.mjs";
import { clientAddress, clinicNetworkApi, networkAllows, requireNetwork } from "./lib/clinic-network.mjs";
import { mayView, noteActivity, noteBlocked, noteFailure, noteSignIn, noteSuspended, requireCountry, runDaily, securityApi } from "./lib/security-monitor.mjs";
import { scribeApi, scribeClinics, scribeTidy } from "./lib/scribe.mjs";
import { faxApi, faxMedia, faxStatusCallback, faxClinics } from "./lib/fax.mjs";
import { approvedScanInstaller, scanInstallerReadiness } from "./lib/scan-installer.mjs";
import { migrationSourceApi } from "./lib/migration-source.mjs";
import { csmdApi } from "./lib/csmd.mjs";
import { csmdQueryApi } from "./lib/csmd-query.mjs";
import { signPinApi } from "./lib/sign-pin.mjs";
import { csmdSiteApi } from "./lib/csmd-site.mjs";
import { csmdReportApi, runCsmdDaily } from "./lib/csmd-report.mjs";
import { clinicIdentifiersApi } from "./lib/clinic-identifiers.mjs";
import { mergeCharts, mergePreview } from "./lib/chart-merge.mjs";
import { removalApi } from "./lib/record-removal.mjs";
import { credentialRequestsApi } from "./lib/credential-requests.mjs";
import { sharedBranchApi } from "./lib/shared-branch-charts.mjs";
import { branchesApi } from "./lib/branches.mjs";
import { clinicThemeApi } from "./lib/clinic-theme.mjs";
import { billingPlansApi } from "./lib/billing-plans.mjs";
import { clinicInvoicesApi } from "./lib/clinic-invoices.mjs";
import { bulkApi } from "./lib/bulk-inventory.mjs";
import { inventoryCostApi } from "./lib/inventory-acquisition-cost.mjs";
import { inventoryApi } from "./lib/inventory-audit.mjs";
import { telehealthApi, pilotConfig, clinicVideoAvailability, adminVideoClinics, telehealthSettingsApi } from "./lib/telehealth.mjs";
import { insuranceSettingsApi } from "./lib/insurance-settings.mjs";
import { eligibilityApi } from "./lib/eligibility-api.mjs";
import { clearinghouseKeysApi, eligibilityClinics } from "./lib/clearinghouse-live.mjs";
import { clearinghouseWorkspaceApi } from "./lib/clearinghouse-workspace-api.mjs";
import { clinicAccessApi, clinicChoices } from "./lib/clinic-access.mjs";
import { mfaCheck, mfaSelfApi, mfaAdminApi } from "./lib/mfa.mjs";
import { recordDisclosure, recordWorkspaceDisclosure, privacyAuditApi, accessRevision } from "./lib/privacy-audit.mjs";

const pharmacyDirectory=createPharmacyDirectory({mock:isMock});
const port = Number(process.env.PORT || "8080");
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error("PORT must be a valid TCP port");
}

const file = name => readFileSync(new URL("./dist/" + name, import.meta.url));
const asset = (name, contentType) => ({ body: file(name), contentType });
const HTML = "text/html; charset=utf-8", JS = "text/javascript; charset=utf-8";
const installerPath = new URL("./dist/downloads/EdgeClinical_Scan_Manager_Setup.exe",import.meta.url);
const approvedInstaller = approvedScanInstaller(installerPath,process.env.EDGE_SCAN_INSTALLER_SHA256);
const scanScript = Buffer.concat([Buffer.from("window.EDGE_SCAN_INSTALLER_READY="+Boolean(approvedInstaller)+";\nwindow.EDGE_SCAN_INSTALLER_STATUS="+JSON.stringify(scanInstallerReadiness(installerPath,process.env.EDGE_SCAN_INSTALLER_SHA256,approvedInstaller))+";\n"),file("edge-scan.js")]);

// The real workspace is the same app as the demo, but its main script only runs
// after edge-app.js has loaded the signed-in person's records from the server.
const workspaceSource = radiologyWorkspace(telnyxWorkspace(file("workspace.html").toString("utf8")));
const mainStart = workspaceSource.lastIndexOf("<script>");
if (mainStart < 0) throw new Error("workspace.html has no inline script");
// Extend the existing billing page without changing its ledger or claim worksheet handlers.
const claimsDashboardSource = file("edge-claims-dashboard.js").toString("utf8");
const realWorkspace = Buffer.from(
  workspaceSource.slice(0, mainStart).replace("</head>", '<style>.recent-dispense-table table{width:100%;min-width:0;table-layout:fixed}.recent-dispense-table td,.recent-dispense-table th{white-space:normal;overflow-wrap:anywhere;vertical-align:top}.recent-dispense-table td small{display:block;margin-top:4px}.recent-dispense-table td:last-child button{white-space:normal;margin:2px 0}.recent-dispense-table th:nth-child(3){width:38%}.recent-dispense-table th:last-child{width:17%}</style><link rel="stylesheet" href="/edge-medication-intelligence.css"><link rel="stylesheet" href="/edge-pharmacy.css"><link rel="stylesheet" href="/edge-rx-defaults.css"><link rel="stylesheet" href="/edge-procedure-notes.css"></head>') +
  '<script src="/edge-auth.js"></script><script src="/edge-medication-intelligence.js"></script><script src="/edge-pharmacy.js"></script><script src="/edge-duplicate-charts.js"></script><script src="/edge-branches.js"></script><script src="/edge-removal.js"></script><script src="/edge-agreement-send.js"></script><script src="/edge-my-credentials.js"></script><script src="/time-camera.js"></script><script src="/edge-time-clock.js"></script><script src="/edge-clearinghouse-keys.js"></script><script src="/edge-clinic-invoices.js"></script><script src="/edge-shared-branch-charts.js"></script><script src="/edge-rx-defaults.js"></script><script src="/edge-scan.js"></script><script src="/edge-patient-letters.js"></script><script src="/edge-clinic-agreements.js"></script><script src="/edge-csmd.js"></script><script src="/edge-bulk.js"></script><script src="/edge-inventory-audit.js"></script><script src="/edge-telehealth.js"></script><script src="/edge-fax.js"></script><script src="/edge-clinic-network.js"></script><script src="/edge-security.js"></script><script src="/edge-labcorp.js"></script><script src="/edge-radiology.js"></script><script src="/edge-scribe.js"></script><script src="/edge-brief-notes.js"></script><script src="/aesthetic-record.js"></script><script src="/aesthetics-intake.js"></script><script src="/edge-aesthetics.js"></script><script src="/iv-record.js"></script><script src="/edge-iv.js"></script><script src="/edge-procedure-templates.js"></script><script src="/edge-vial-labels.js"></script><script src="/edge-themes.js"></script><script src="/edge-note-items.js"></script><script src="/edge-visit-link.js"></script><script src="/edge-patient-payments.js"></script><script src="/edge-automations.js"></script><script src="/edge-memberships.js"></script><script src="/edge-mfa.js"></script><script src="/edge-app.js" defer></script><script type="text/plain" id="edge-main">' +
  claimsDashboardSource + "\n" + aestheticConsentWorkspace(procedureWorkspace(workspaceSource.slice(mainStart + "<script>".length))).replace(/(function recentDispenseTable\(\)[\s\S]*?return ds\.length\?'<div class=")table-wrap"/,'$1table-wrap recent-dispense-table"').replace(/<small>'\+esc\(c\.scope==="all"\?"All lots":"Lots with stock"\)\+\(c\.blind\?"[^"]*blind count":""\)\+'<\/small>/,'').replace('btn("Adjust","stockadjust:"+l.id,"note","small")','btn("Add / remove / adjust","stockadjust:"+l.id,"note","small")').replace('btn("Lots","stockdetail:"+i.id,"file","small"))','btn("Lots","stockdetail:"+i.id,"file","small"))+(stockAdjusters()?btn("Adjust inventory","stockdetail:"+i.id,"note","small"):"")').replace('["inventory","Stock inventory","View/manage stock; does not grant prescribing or dispensing"],','["inventory","Stock inventory","View/manage stock; does not grant prescribing or dispensing"],["inventoryAdjust","Adjust inventory","Add or remove existing lot stock with documented reason"],').replace('else p.add(k)}if(extraReportTypes()','else if(k==="inventoryAdjust")p.add("inventory");else p.add(k)}if(extraReportTypes()').replace('const stockView=()=>stockManagers()||role==="Nurse";','const stockView=()=>stockManagers()||role==="Nurse"||hasGrant("inventoryAdjust");').replace('const stockAdjusters=()=>!sessionBlocked()&&','const stockAdjusters=()=>!sessionBlocked()&&(hasGrant("inventoryAdjust")||').replace('window.EDGE_REAL.me.clinic===clinicId);\nconst canDispense','window.EDGE_REAL.me.clinic===clinicId));\nconst canDispense').replace('function billing(){let bs=scoped("claims");return head(','function billing(){let bs=scoped("claims");return edgeClaimsDashboard(bs)+head(')
);

const home = asset("index.html", HTML);
const assets = new Map([
  ["/", home],
  ["/index.html", home],
  ["/robots.txt", { body: Buffer.from("User-agent: *\nAllow: /$\nAllow: /privacy\nAllow: /trust\nAllow: /terms\nAllow: /pricing\nAllow: /pricing.js\nAllow: /features\nAllow: /site.css\nAllow: /style.css\nDisallow: /app\nDisallow: /api/\nDisallow: /sign\nDisallow: /visit\nDisallow: /pay\nDisallow: /book\nDisallow: /activate\nDisallow: /questionnaires\nDisallow: /login\nDisallow: /portal\nDisallow: /timeclock\nDisallow: /help\n\nSitemap: https://edgeclinicalehr.com/sitemap.xml\n"), contentType: "text/plain; charset=utf-8" }],
  ["/sitemap.xml", { body: Buffer.from('<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n<url><loc>https://edgeclinicalehr.com/</loc></url>\n<url><loc>https://edgeclinicalehr.com/pricing</loc></url>\n<url><loc>https://edgeclinicalehr.com/features</loc></url>\n<url><loc>https://edgeclinicalehr.com/trust</loc></url>\n<url><loc>https://edgeclinicalehr.com/privacy</loc></url>\n<url><loc>https://edgeclinicalehr.com/terms</loc></url>\n</urlset>\n'), contentType: "application/xml; charset=utf-8" }],
  ["/media/visit-demo-2.mp4", { ...asset("media/visit-demo-2.mp4", "video/mp4"), cache: true, ranges: true }],
  ["/media/visit-demo-poster-3.jpg", { ...asset("media/visit-demo-poster-3.jpg", "image/jpeg"), cache: true }],
  ["/pricing", asset("pricing.html", HTML)], ["/pricing/", asset("pricing.html", HTML)], ["/pricing.js", asset("pricing.js", JS)],
  ["/features", asset("features.html", HTML)], ["/features/", asset("features.html", HTML)], ["/features.js", asset("features.js", JS)],
  ["/site.css", asset("site.css", "text/css; charset=utf-8")],
  ["/media/dm-sans.woff2", { ...asset("media/dm-sans.woff2", "font/woff2"), cache: true }],
  ["/trust", asset("trust.html", HTML)], ["/trust/", asset("trust.html", HTML)],
  ["/trust.css", asset("trust.css", "text/css; charset=utf-8")],
  ["/trust.js", asset("trust.js", JS)],
  ["/privacy", asset("privacy.html", HTML)], ["/privacy/", asset("privacy.html", HTML)],
  ["/terms", asset("terms.html", HTML)], ["/terms/", asset("terms.html", HTML)],
  ["/app", { body: realWorkspace, contentType: HTML, private: true }],
  ["/help", { ...asset("help.html", HTML), private: true }], ["/help/", { ...asset("help.html", HTML), private: true }],
  ["/activate", { ...asset("activate.html", HTML), private: true }],
  ["/questionnaires", { ...asset("questionnaires.html", HTML), private:true }],
  ["/agreement", { ...asset("agreement.html", HTML), private: true }],
  ["/sign", { ...asset("sign.html", HTML), private: true }],
  ["/visit", { ...asset("visit.html", HTML), private: true }],
  ["/book", { ...asset("book.html", HTML), private: true }],
  ["/style.css", asset("style.css", "text/css; charset=utf-8")],
  ["/app.js", asset("app.js", JS)],
  ["/login", asset("login.html", HTML)], ["/login/", asset("login.html", HTML)], ["/portal", asset("portal.html", HTML)], ["/portal/", asset("portal.html", HTML)], ["/clinic-colors.js", asset("clinic-colors.js", JS)], ["/login.js", asset("login.js", JS)],
  ["/edge-auth.js", asset("edge-auth.js", JS)],
  ["/edge-rx-defaults.js", asset("edge-rx-defaults.js", JS)],
  ["/edge-rx-defaults.css", asset("edge-rx-defaults.css", "text/css; charset=utf-8")],
  ["/edge-pharmacy.js", asset("edge-pharmacy.js", JS)],
  ["/edge-pharmacy.css", asset("edge-pharmacy.css", "text/css; charset=utf-8")],
  ["/edge-medication-intelligence.js", asset("edge-medication-intelligence.js", JS)],
  ["/edge-medication-intelligence.css", asset("edge-medication-intelligence.css", "text/css; charset=utf-8")],
  ["/edge-app.js", asset("edge-app.js", JS)],
  ["/edge-scan.js", {body:scanScript,contentType:JS,private:true}],
  ["/edge-patient-letters.js", {...asset("edge-patient-letters.js",JS),private:true}],
  ["/edge-clinic-agreements.js", {...asset("edge-clinic-agreements.js",JS),private:true}],
  ["/edge-fax.js", {...asset("edge-fax.js",JS),private:true}],
  ["/edge-labcorp.js", {...asset("edge-labcorp.js",JS),private:true}],
  ["/edge-radiology.js", {...asset("edge-radiology.js",JS),private:true}],
  ["/edge-security.js", {...asset("edge-security.js",JS),private:true}],
  ["/edge-shared-branch-charts.js", {...asset("edge-shared-branch-charts.js",JS),private:true}],
  ["/edge-branches.js", {...asset("edge-branches.js",JS),private:true}],
  ["/edge-duplicate-charts.js", {...asset("edge-duplicate-charts.js",JS),private:true}],
  ["/edge-brief-notes.js", {...asset("edge-brief-notes.js",JS),private:true}],
  ["/aesthetic-record.js", {...asset("aesthetic-record.cjs",JS),private:true}],
  ["/aesthetics-intake.js", {...asset("aesthetics-intake.cjs",JS),private:true}],
  ["/preventive-care.js", {...asset("preventive-care.cjs",JS),private:true}],
  ["/edge-aesthetics.js", {...asset("edge-aesthetics.js",JS),private:true}],
  ["/iv-record.js", {...asset("iv-record.cjs",JS),private:true}],
  ["/edge-iv.js", {...asset("edge-iv.js",JS),private:true}],
  ["/edge-procedure-templates.js", {...asset("edge-procedure-templates.js",JS),private:true}],
  ["/edge-procedure-notes.css", {...asset("edge-procedure-notes.css","text/css; charset=utf-8"),private:true}],
  ["/edge-time-clock.js", {...asset("edge-time-clock.js",JS),private:true}],
  ["/edge-clinic-invoices.js", {...asset("edge-clinic-invoices.js",JS),private:true}],
  ["/edge-clearinghouse-keys.js", {...asset("edge-clearinghouse-keys.js",JS),private:true}],
  ["/timeclock", {...asset("timeclock.html",HTML),private:true}], ["/timeclock.js", {...asset("timeclock.js",JS),private:true}], ["/time-camera.js", {...asset("time-camera.js",JS),private:true}],
  ["/edge-note-items.js", {...asset("edge-note-items.js",JS),private:true}],
  ["/edge-themes.js", {...asset("edge-themes.js",JS),private:true}],
  ["/edge-visit-link.js", {...asset("edge-visit-link.js",JS),private:true}],
  ["/edge-vial-labels.js", {...asset("edge-vial-labels.js",JS),private:true}],
  ["/edge-memberships.js", {...asset("edge-memberships.js",JS),private:true}],
  ["/edge-automations.js", {...asset("edge-automations.js",JS),private:true}],
  ["/edge-patient-payments.js", {...asset("edge-patient-payments.js",JS),private:true}],
  ["/pay", { ...asset("pay.html", HTML), private: true }],
  ["/edge-scribe.js", {...asset("edge-scribe.js",JS),private:true}],
  ["/edge-clinic-network.js", {...asset("edge-clinic-network.js",JS),private:true}],
  ["/edge-csmd.js", asset("edge-csmd.js", JS)],
  ["/edge-bulk.js", asset("edge-bulk.js", JS)],
  ["/edge-mfa.js", asset("edge-mfa.js", JS)],
  ["/edge-my-credentials.js", {...asset("edge-my-credentials.js", JS),private:true}],
  ["/edge-agreement-send.js", {...asset("edge-agreement-send.js", JS),private:true}],
  ["/edge-removal.js", {...asset("edge-removal.js", JS),private:true}],
  ["/vendor/qrcode.js", { ...asset("vendor/qrcode.js", JS), cache: true }],
  ["/edge-inventory-audit.js", asset("edge-inventory-audit.js", JS)],
  ["/edge-telehealth.js", asset("edge-telehealth.js", JS)],
  ["/health-history.js", asset("health-history.js", JS)],
  ["/psych-intake.js", asset("psych-intake.js", JS)],
  ["/psych-note.js", asset("psych-note.js", JS)],
  ["/clinical-exam.js", asset("clinical-exam.js", JS)],
  ["/edge-migration-export.js", asset("edge-migration-export.js", JS)],
  ["/note-scrub.js", asset("note-scrub.js", JS)],
  ["/pc-intake.js", asset("pc-intake.js", JS)],
  ["/forms/Primary_Care_New_Patient_Intake.docx", asset("forms/Primary_Care_New_Patient_Intake.docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document")],
  ["/forms/Psychiatric_New_Patient_Intake.docx", asset("forms/Psychiatric_New_Patient_Intake.docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document")],
  ["/wl-followup.js", asset("wl-followup.js", JS)],
  ["/photo-id.js", asset("photo-id.js", JS)],
  // In-browser text reading for ID expiration dates (self-hosted; the photo never leaves the device for this).
  ["/ocr/tesseract.min.js", { ...asset("ocr/tesseract.min.js", JS), cache: true }],
  ["/ocr/worker.min.js", { ...asset("ocr/worker.min.js", JS), cache: true }],
  ["/ocr/tesseract-core-lstm.wasm.js", { ...asset("ocr/tesseract-core-lstm.wasm.js", JS), cache: true }],
  ["/ocr/tesseract-core-simd-lstm.wasm.js", { ...asset("ocr/tesseract-core-simd-lstm.wasm.js", JS), cache: true }],
  ["/ocr/eng.traineddata.gz", { ...asset("ocr/eng.traineddata.gz", "application/octet-stream"), cache: true }],
  ["/booking-core.js", asset("booking-core.js", JS)],
  ["/forms/New_Patient_Health_History_Weight_Loss.docx", asset("forms/New_Patient_Health_History_Weight_Loss.docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document")],
  ["/health", { body: Buffer.from("ok\n"), contentType: "text/plain; charset=utf-8" }],
  ["/healthz", { body: Buffer.from("ok\n"), contentType: "text/plain; charset=utf-8" }],
]);

// Release only the explicitly approved setup bytes, never the legacy PowerShell ZIP.
if(approvedInstaller) assets.set("/downloads/EdgeClinical_Scan_Manager_Setup.exe",{body:approvedInstaller,contentType:"application/octet-stream",private:true});

// The optional vendor SDK is built into the pilot image, never pulled from a CDN by browsers.
const videoSdkPath="vendor/livekit-client.umd.js";
const videoSdkAvailable=existsSync(new URL("./dist/"+videoSdkPath,import.meta.url));
if(videoSdkAvailable)assets.set("/"+videoSdkPath,asset(videoSdkPath,JS));

// Public address. Other custom domains (www, edgeehr.com) redirect here.
const CANONICAL_HOST = "edgeclinicalehr.com";
const REDIRECT_HOSTS = new Set(["www.edgeclinicalehr.com", "edgeehr.com", "www.edgeehr.com"]);

const headers = {
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "strict-origin",
  "X-Frame-Options": "DENY",
  "Strict-Transport-Security": "max-age=31536000"
};

function readBody(req, limit = 25 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on("data", c => { size += c.length; if (size > limit) { reject(new HttpError(413, "Request too large.")); req.destroy(); } else chunks.push(c); });
    req.on("end", () => { try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString("utf8")) : {}); } catch { reject(new HttpError(400, "Invalid JSON.")); } });
    req.on("error", reject);
  });
}

function automaticTelehealthOptions(){
  const config=pilotConfig(process.env,videoSdkAvailable&&!isMock);
  return {videoAvailable:(clinic,patient)=>clinicVideoAvailability(config,clinic,patient)};
}
const automationListSeen=new Map();
function automationListLogged(me,clinic,r){
  if(!r.runs?.length&&!r.waitlist?.length&&!r.history?.length)return false;
  const key=me.uid+"|"+clinic,now=Date.now();if(now-(automationListSeen.get(key)||0)<3600e3)return false;
  if(automationListSeen.size>5000)automationListSeen.clear();automationListSeen.set(key,now);return true;
}
async function handleApi(req, path) {
  if (path === "/api/config" && req.method === "GET") return { apiKey: process.env.WEB_API_KEY || "", mock: isMock, workforceMfaEnrollment: process.env.EDGE_WORKFORCE_MFA_ENROLLMENT==="true", workforceMfaRequired:process.env.EDGE_REQUIRE_WORKFORCE_MFA==="true" };
  if (path === "/api/owner-activation" && req.method === "POST") return activateOwner();
  if (path === "/api/password-reset" && req.method === "POST") return passwordReset(await readBody(req, 4096));
  if (path === "/api/reset-link" && req.method === "POST") return resetLink(await readBody(req, 4096), String(req.headers["x-forwarded-for"] || req.socket.remoteAddress || "").split(",")[0].trim());
  if (path === "/api/setup-link" && req.method === "POST") return exchangeSetupLink(await readBody(req, 4096), String(req.headers["x-forwarded-for"] || req.socket.remoteAddress || "").split(",")[0].trim());
  const clientIp = String(req.headers["x-forwarded-for"] || req.socket.remoteAddress || "").split(",")[0].trim();
  if (path === "/api/public-screening/open" && req.method === "POST") return openQuestionnaireLink(await readBody(req,4096),clientIp);
  if (path === "/api/public-screening/submit" && req.method === "POST") return submitQuestionnaireLink(await readBody(req,32768),clientIp);
  if (path.startsWith("/api/public-agreement/") && req.method === "POST") {
    publicLimit(clientIp || "unknown");
    try { return await agreementLinkApi(path.slice("/api/public-agreement/".length), await readBody(req, 4096), { ip: clientIp, userAgent: req.headers["user-agent"] || "" }); } catch (e) { throw e.status ? new HttpError(e.status, e.message) : e; }
  }
  if (path.startsWith("/api/public-timeclock/") && req.method === "POST") return publicTimeClock(path.slice("/api/public-timeclock/".length), await readBody(req, 131072), { ip: clientIp, address: clientAddress(req) });
  if (path === "/api/public-sign/open" && req.method === "POST") return openSignLink(await readBody(req, 4096), clientIp);
  if (path === "/api/packet/reminders/run" && req.method === "POST") {
    const key = process.env.PACKET_CRON_KEY || "";
    if (!key || req.headers["x-cron-key"] !== key) throw new HttpError(403, "Not allowed.");
    const packets = await runPacketReminders(true);
    const automations=await sweepClinicAutomations(true).catch(()=>({error:"Automation sweep failed; review protected run history"}));
    await runDaily(true).catch(e => console.error("daily security check", e.message));
    return { ...packets, automations, texts: await runSmsReminders(true).catch(e => ({ error: e.message })) };
  }
  if (path === "/api/telehealth/reminders/run" && req.method === "POST") {
    const key = process.env.PACKET_CRON_KEY || "";
    if (!key || req.headers["x-cron-key"] !== key) throw new HttpError(403, "Not allowed.");
    await runDaily(true).catch(e => console.error("daily security check", e.message));
    return runTelehealthReminders(automaticTelehealthOptions());
  }
  if (path === "/api/csmd-report/run" && req.method === "POST") {
    const key = process.env.PACKET_CRON_KEY || "";
    if (!key || req.headers["x-cron-key"] !== key) throw new HttpError(403, "Not allowed.");
    return runCsmdDaily();
  }
  if (path === "/api/sms/reminders/run" && req.method === "POST") {
    const key = process.env.PACKET_CRON_KEY || "";
    if (!key || req.headers["x-cron-key"] !== key) throw new HttpError(403, "Not allowed.");
    await runDaily(true).catch(e => console.error("daily security check", e.message));
    await scribeTidy().catch(e => console.error("scribe tidy", e.message));
    await runMembershipDues().catch(e => console.error("membership dues", e?.name||"Error"));
    await runPayReminders().catch(e => console.error("payment reminders", e.message));
    return runSmsReminders(true);
  }
  if (path === "/api/public-sign/followup" && req.method === "POST") return followupViaLink(await readBody(req, 16384), clientIp);
  if (path === "/api/public-login/info" && req.method === "POST") return publicLoginInfo(await readBody(req, 2048), clientIp);
  if (path === "/api/public-book/info" && req.method === "POST") return publicBookInfo(await readBody(req, 4096), clientIp);
  if (path === "/api/public-book/register" && req.method === "POST") return publicRegister(await readBody(req, 8192), clientIp);
  if (path === "/api/public-book/book" && req.method === "POST") return publicBook(await readBody(req, 700000), clientIp, automaticTelehealthOptions());
  if (path === "/api/public-sign/photo-id" && req.method === "POST") return photoIdViaLink(await readBody(req, 700000), clientIp);
  if (path === "/api/public-sign/intake" && req.method === "POST") return intakeViaLink(await readBody(req, 60000), clientIp);
  if (path === "/api/public-sign/submit" && req.method === "POST") return signViaLink(await readBody(req, 600000), { ip: clientIp, userAgent: req.headers["user-agent"] || "" });
  if (path.startsWith("/api/public-visit/") && req.method === "POST") {
    const action = path.slice("/api/public-visit/".length);
    if (!["open", "status", "join", "check", "insurance-card", "vitals"].includes(action)) throw new HttpError(404, "Not found.");
    const body = await readBody(req, action === "insurance-card" ? 900000 : 2048);
    const v = await checkVisitLink(body, clientIp, action);
    if (action === "insurance-card") return insuranceCardViaVisit(v.link, body?.image);
    if (action === "vitals") return vitalsViaVisit(v.link, v.appointment, body);
    if (action === "open") { const vc = pilotConfig(process.env, videoSdkAvailable && !isMock); return { ...v.info, insuranceCard: v.insuranceCard, vitals: v.vitals, payment: await visitPayment(v.appointment), video: await clinicVideoAvailability(vc, v.me.clinic, v.me.recordId) }; }
    if (action === "join") await assertVisitPaid(v.appointment);
    return telehealthApi(v.me, "POST", action, { appointment: v.appointment, ...(action === "join" ? { confirm: body?.confirm === true } : {}) }, { sdkAvailable: videoSdkAvailable && !isMock });
  }
  if (path.startsWith("/api/public-pay/") && req.method === "POST") return publicPayApi(path.slice("/api/public-pay/".length), await readBody(req, 4096), clientIp);
  if (path === "/api/trust-request" && req.method === "POST") {
    if (!trustMailConfigured) throw new HttpError(503, "Email unavailable.");
    const request = reviewRequest(await readBody(req, 4096), trustMailConfigured);
    if (!request) throw new HttpError(400, "Check the request fields.");
    return contact(request, clientIp);
  }
  if (path === "/api/contact" && req.method === "POST") return contact(await readBody(req, 16384), String(req.headers["x-forwarded-for"] || req.socket.remoteAddress || "").split(",")[0].trim());
  // The caller's own public address, as the network check sees it.
  if (path === "/api/my-address" && req.method === "GET") return { address: clientAddress(req) };
  const address = clientAddress(req), opening = path === "/api/session", quiet = p => p.catch(e => console.error("security monitor", e.message));
  if (path === "/api/signin-failed" && req.method === "POST") { await quiet(noteFailure(await readBody(req, 1024), address)); return { ok: true }; }
  let me; try { me = await session(req, (clinic, staff) => networkAllows(clinic, address, staff)); } catch (e) { if (opening && e.suspended) await quiet(noteSuspended(e.suspended, address)); throw e; }
  // The monitor never stops someone from working if it has a problem of its own.
  const needsCode = await mfaCheck(req, me);
  if (opening && !needsCode) await quiet(noteSignIn(me, address));
  try { await requireNetwork(me, address, opening); await requireCountry(me, address); } catch (e) { if (opening && e.status === 403) await quiet(noteBlocked(me, address, "location")); throw e; }
  // Two-step sign-in: until the second step passes, only that person's own sign-in step is reachable.
  if (path.startsWith("/api/mfa/")) return mfaSelfApi(req, me, req.method, path.slice("/api/mfa/".length), req.method === "POST" ? await readBody(req, 2048) : null);
  if (needsCode) throw needsCode;
  if (path.startsWith("/api/mfa-admin/")) return mfaAdminApi(me, req.method, path.slice("/api/mfa-admin/".length), new URL(req.url, "http://x").searchParams, req.method === "POST" ? await readBody(req, 4096) : null);
  if (path === "/api/session-status" && req.method === "GET") return {accessRevision:await accessRevision(me)};
  if (path === "/api/privacy-audit" && req.method === "GET") { try { return await privacyAuditApi(me,new URL(req.url,"http://x").searchParams); } catch(e) { if(e.status)throw new HttpError(e.status,e.message);throw e; } }
  if (path.startsWith("/api/security/") && ["GET","POST"].includes(req.method)) return securityApi(me, req.method, path.slice("/api/security/".length), new URL(req.url, "http://x").searchParams, req.method === "POST" ? await readBody(req, 65536) : null, address);
  if (path === "/api/clinic-theme" && req.method === "POST") return clinicThemeApi(me, await readBody(req, 1024));
  if (path === "/api/clinic-network" && ["GET","POST"].includes(req.method)) return clinicNetworkApi(me, req.method, new URL(req.url, "http://x").searchParams, req.method === "POST" ? await readBody(req, 16384) : null, address);
  if(path.startsWith("/api/pharmacy/")&&req.method==="POST"){
    const action=path.slice("/api/pharmacy/".length),body=await readBody(req,4096);
    try{return action==="search"?await pharmacyDirectory.search(me,body):await pharmacyPreferenceApi(me,action,body)}catch(e){if(e instanceof PharmacyDirectoryError)throw new HttpError(e.status,e.message);throw e}
  }
  if (path.startsWith("/api/medication-intelligence/")) {
    try { return await medicationIntelligenceApi(me, req.method, path.slice("/api/medication-intelligence/".length), req.method === "POST" ? await readBody(req, 65536) : null, {pilot: isMock || process.env.EDGE_MEDICATION_SAFETY_PILOT === "true", ...(isMock ? {fetchImpl: mockNdcFetch, classFetch: mockClassFetch} : {})}); }
    catch (e) { if (e instanceof MedicationRequestError) throw new HttpError(e.status,e.message); throw e; }
  }
  if (path === "/api/admin/clinic-status" && req.method === "POST") { const b = await readBody(req, 8192), out = await setClinicStatus(me, b); await quiet(noteActivity(me, b?.clinic, b?.status === "Suspended" ? "Clinic suspended" : "Clinic restored", address)); return out; }
  if (path === "/api/admin/delete-patient" && req.method === "POST") { const out = await deletePatient(me, await readBody(req, 4096)); await quiet(noteActivity(me, "", "Patient chart deleted", address)); return out; }
  if (path.startsWith("/api/agreement-requests/") && ["GET","POST"].includes(req.method)) {
    try { return await agreementRequestsApi(me, req.method, path.slice("/api/agreement-requests/".length), new URL(req.url, "http://x").searchParams, req.method === "POST" ? await readBody(req, 16384) : null); }
    catch (e) { throw e.status ? new HttpError(e.status, e.message) : e; }
  }
  if (path.startsWith("/api/credentials/") && ["GET","POST"].includes(req.method)) {
    try { return await credentialRequestsApi(me, req.method, path.slice("/api/credentials/".length), new URL(req.url, "http://x").searchParams, req.method === "POST" ? await readBody(req, 4096) : null); }
    catch (e) { throw e.status ? new HttpError(e.status, e.message) : e; }
  }
  if (path.startsWith("/api/removal/") && ["GET","POST"].includes(req.method)) {
    const action = path.slice("/api/removal/".length), b = req.method === "POST" ? await readBody(req, 4096) : null;
    try { const out = await removalApi(me, req.method, action, new URL(req.url, "http://x").searchParams, b); if (b) await quiet(noteActivity(me, "", action === "clinic" ? "Clinic site deleted" : "Patient chart deleted", address)); return out; }
    catch (e) { throw e.status ? new HttpError(e.status, e.message) : e; }
  }
  if (["/api/charts/merge-preview","/api/charts/merge"].includes(path) && req.method === "POST") { const b = await readBody(req, 8192); try { if (path.endsWith("preview")) return await mergePreview(me, b); const out = await mergeCharts(me, b); await quiet(noteActivity(me, "", "Patient charts merged", address)); return out; } catch (e) { if (e instanceof HttpError || !e.status) throw e; throw new HttpError(e.status, e.message); } }
  if (path === "/api/high-contrast" && req.method === "POST") return setHighContrast(me, await readBody(req, 1024));
  if (path === "/api/default-clinic" && req.method === "POST") return setDefaultClinic(me, await readBody(req, 1024));
  if (path === "/api/clinic-access" && ["GET","POST"].includes(req.method)) { try { return await clinicAccessApi(me, req.method, req.method === "POST" ? await readBody(req, 4096) : null, (ups, who) => saveRecords(who, { upserts: ups })); } catch (e) { if (e instanceof HttpError || !e.status) throw e; throw new HttpError(e.status, e.message); } }
  if (path === "/api/telehealth-settings") return telehealthSettingsApi(me,req.method,new URL(req.url,"http://x").searchParams,req.method==="POST"?await readBody(req,4096):null,{sdkAvailable:videoSdkAvailable && !isMock});
  if (path.startsWith("/api/telehealth/")) {
    const action=path.slice("/api/telehealth/".length),body=req.method==="POST"?await readBody(req,2048):null;
    if(me.kind==="patient"&&action==="join"&&typeof body?.appointment==="string"){const a=await readRecord("appointments",body.appointment);if(a?.clinic===me.clinic&&a.item.patient===me.recordId)await assertVisitPaid(a.item.id)}
    return telehealthApi(me,req.method,action,body,{sdkAvailable:videoSdkAvailable && !isMock});
  }
  if (path.startsWith("/api/pay/") && ["GET","POST"].includes(req.method)) return payApi(me,req.method,path.slice("/api/pay/".length),new URL(req.url,"http://x").searchParams,req.method==="POST"?await readBody(req,8192):null);
  if (path.startsWith("/api/csmd-site/")) { const action=path.slice("/api/csmd-site/".length); return csmdSiteApi(me,req.method,action,new URL(req.url,"http://x").searchParams,req.method==="POST"?await readBody(req,action==="certificate"?5600000:8192):null); }
  if (path.startsWith("/api/enavvi/")) return enavviApi(me, req.method, path.slice("/api/enavvi/".length), req.method === "POST" ? await readBody(req, 4096) : null, process.env, isMock ? { fetchImpl: mockNdcFetch } : {});
  if (path.startsWith("/api/clearinghouse/")) return clearinghouseWorkspaceApi(me,req.method,path.slice("/api/clearinghouse/".length),new URL(req.url,"http://x").searchParams,req.method==="POST"?await readBody(req,path==="/api/clearinghouse/setup"?16384:4096):null);
  if (path.startsWith("/api/clearinghouse-keys/")) return clearinghouseKeysApi(me,req.method,path.slice("/api/clearinghouse-keys/".length),new URL(req.url,"http://x").searchParams,req.method==="POST"?await readBody(req,4096):null);
  if (path === "/api/insurance-billing/eligibility") return eligibilityApi(me,req.method,req.method==="POST"?await readBody(req,1024):null);
  if (path === "/api/insurance-billing/settings") return insuranceSettingsApi(me,req.method,new URL(req.url,"http://x").searchParams,req.method==="POST"?await readBody(req,2048):null);
  if (path === "/api/labcorp-setup") return labcorpSetupApi(me,req.method,new URL(req.url,"http://x").searchParams,req.method==="POST"?await readBody(req,4096):null);
  if (path === "/api/radiology-setup" || path === "/api/radiology-setup/test") return radiologySetupApi(me,req.method,path.endsWith("/test")?"test":"setup",new URL(req.url,"http://x").searchParams,req.method==="POST"?await readBody(req,4096):null);
  if (path === "/api/clinic-identifiers") return clinicIdentifiersApi(me,req.method,new URL(req.url,"http://x").searchParams,req.method==="POST"?await readBody(req,2048):null);
  if (path === "/api/inventory-cost" && ["GET","POST"].includes(req.method)) return inventoryCostApi(me,req.method,new URL(req.url,"http://x").searchParams,req.method==="POST"?await readBody(req,8192):null);
  if (path.startsWith("/api/inventory-audit/") && ["GET","POST"].includes(req.method)) return inventoryApi(me,req.method,path.slice("/api/inventory-audit/".length),new URL(req.url,"http://x").searchParams,req.method==="POST"?await readBody(req,8192):null);
  if (path.startsWith("/api/bulk-inventory/") && ["GET","POST"].includes(req.method)) return bulkApi(me,req.method,path.slice("/api/bulk-inventory/".length),new URL(req.url,"http://x").searchParams,req.method==="POST"?await readBody(req,32768):null);
  if (path.startsWith("/api/csmd-report/") && ["GET","POST"].includes(req.method)) return csmdReportApi(me,req.method,path.slice("/api/csmd-report/".length),req.method==="POST"?await readBody(req,4096):null,new URL(req.url,"http://x").searchParams);
  if (path.startsWith("/api/sign-pin/") && ["GET","POST"].includes(req.method)) { try { return await signPinApi(me,req.method,path.slice("/api/sign-pin/".length),req.method==="POST"?await readBody(req,1024):null,new URL(req.url,"http://x").searchParams); } catch (e) { if (e instanceof HttpError || !e.status) throw e; throw new HttpError(e.status, e.message); } }
  if (path.startsWith("/api/csmd-query/")) return csmdQueryApi(me,req.method,path.slice("/api/csmd-query/".length),req.method==="POST"?await readBody(req,2048):null);
  if (path.startsWith("/api/csmd/") && ["GET","POST"].includes(req.method)) return csmdApi(me,req.method,path.slice("/api/csmd/".length),new URL(req.url,"http://x").searchParams,req.method==="POST"?await readBody(req,4096):null);
  if (path.startsWith("/api/scribe/") && ["GET","POST"].includes(req.method)) { const action=path.slice("/api/scribe/".length); return scribeApi(me,req.method,action,new URL(req.url,"http://x").searchParams,req.method==="POST"?await readBody(req,action==="draft"?21*1024*1024:16384):null); }
  if (path.startsWith("/api/fax/") && ["GET","POST"].includes(req.method)) { const action=path.slice("/api/fax/".length); const fb=req.method==="POST"?await readBody(req,action==="preview"?4000000:2048):null,out=await faxApi(me,req.method,action,new URL(req.url,"http://x").searchParams,fb); if(action==="send"||action==="site"&&req.method==="POST")await quiet(noteActivity(me,fb.clinic,action==="send"?"Faxed patient records":"Outbound fax turned "+(out.enabled?"on":"off"),address)); return out; }
  if (path.startsWith("/api/clinic-automations/") && ["GET","POST"].includes(req.method)) {
    const action=path.slice("/api/clinic-automations/".length),q=new URL(req.url,"http://x").searchParams,b=req.method==="POST"?await readBody(req,8192):null;
    const result=await automationApi(me,req.method,action,q,b,Date.now(),clinicAutomationDeps());
    // Open screens re-check this list every 30 seconds: log it once an hour, and only when it holds patient items.
    if(req.method==="GET"){if(action!=="list"||automationListLogged(me,q.get("clinic"),result))await recordDisclosure(me,"clinic-automation-"+action,{clinic:q.get("clinic"),patient:result.patient||"",target:result.id||"",counts:{runs:result.runs?.length||0,waitlist:result.waitlist?.length||result.candidates?.length||0}});}
    else await recordDisclosure(me,"clinic-automation-"+action,{clinic:b.clinic,target:b.id||"",counts:{}});
    return result;
  }
  if (path.startsWith("/api/memberships/") && ["GET","POST"].includes(req.method)) return membershipApi(me,req.method,path.slice("/api/memberships/".length),new URL(req.url,"http://x").searchParams,req.method==="POST"?await readBody(req,8192):null);
  if (path.startsWith("/api/clinic-agreements/") && ["GET","POST"].includes(req.method)) { try { return await clinicAgreementsApi(me,req.method,path.slice("/api/clinic-agreements/".length),new URL(req.url,"http://x").searchParams,req.method==="POST"?await readBody(req,4096):null); } catch(e) { if(e instanceof HttpError || !e.status) throw e; throw new HttpError(e.status,e.message); } }
  if (path.startsWith("/api/patient-letters/") && ["GET","POST"].includes(req.method)) return patientLettersApi(me,req.method,path.slice("/api/patient-letters/".length),new URL(req.url,"http://x").searchParams,req.method==="POST"?await readBody(req,4096):null);
  if (path.startsWith("/api/scans/") && ["GET","POST"].includes(req.method)) {
    const action=path.slice("/api/scans/".length),q=new URL(req.url,"http://x").searchParams;
    const result=await scanApi(me,req.method,action,q,req.method==="POST"?await readBody(req,850000):null);
    if(req.method==="GET"&&["file","list","export"].includes(action))await recordDisclosure(me,"scan-"+action,{clinic:result.doc?.clinic||q.get("clinic")||me.clinic,patient:result.doc?.patient||q.get("patient")||"",target:result.doc?.id||"",counts:{documents:result.docs?.length|| (result.doc?1:0)}});
    return result;
  }
  if (path === "/api/session" && req.method === "GET") {
    // Staff sign-ins also run the hourly new-patient form reminder sweep (no scheduler needed).
    if (me.kind !== "patient") runPacketReminders(false).catch(e => console.error("packet sweep", e.message));
    if(me.kind!=="patient")sweepClinicAutomations().catch(()=>console.error("clinic automation sweep failed"));
    if (me.kind !== "patient") timeClockTidy().catch(e => console.error("time clock tidy", e.message));
    if (me.kind !== "patient") runDaily().catch(e => console.error("daily security check", e.message));
    if (me.kind !== "patient") runSmsReminders(false).catch(e => console.error("sms sweep", e.message));
    const vc=pilotConfig(process.env,videoSdkAvailable && !isMock);
    const telehealthPilot=(me.kind==="staff"||me.kind==="patient")&&await clinicVideoAvailability(vc,me.clinic,me.kind==="patient"?me.recordId:null);
    const telehealthClinics=await adminVideoClinics(me,vc);
    const clinics = await clinicChoices(me);
    const defaultClinic = me.kind === "staff" && !clinics.some(c => c.id === me.defaultClinic) ? clinics[0]?.id || "" : me.defaultClinic;
    const db=await loadDb(me);
    await recordWorkspaceDisclosure(me,db);
    return { me: { ...me, clinics, defaultClinic,accessRevision:await accessRevision(me) }, db, telehealthPilot, telehealthClinics, faxClinics: await faxClinics(me), scribeClinics: await scribeClinics(me).catch(() => []), timeClinics: await timeClinics(me).catch(() => []), securityView: await mayView(me).catch(() => false), payClinics: await payClinics(me).catch(() => ({})), eligibilityClinics: await eligibilityClinics(me).catch(() => []) };
  }
  if (path === "/api/packet/start" && req.method === "POST") return startPacket(me, await readBody(req, 4096));
  if (path.startsWith("/api/timeclock/")) return timeClockApi(me, req.method, path.slice("/api/timeclock/".length), new URL(req.url, "http://x").searchParams, req.method === "POST" ? await readBody(req, 131072) : null);
  if (path === "/api/appointments/delete" && req.method === "POST") return deleteAppointmentApi(me, await readBody(req, 2048));
  if (path === "/api/visit-link" && req.method === "POST") return visitLinkApi(me, await readBody(req, 2048));
  if (path === "/api/wl-followup" && req.method === "POST") return wlFollowup(me, await readBody(req, 16384));
  if (path === "/api/sms/status" && req.method === "GET") return smsStatus(me,new URL(req.url,"http://x").searchParams.get("clinic"));
  if (path === "/api/sms/inbox" && req.method === "GET") return smsInbox(me,new URL(req.url,"http://x").searchParams.get("clinic"));
  if (path === "/api/sms/review" && req.method === "POST") return smsReview(me, await readBody(req,4096));
  if (path === "/api/sms/send" && req.method === "POST") return smsAdministrativeText(me, await readBody(req,4096));
  if (path === "/api/sms/test" && req.method === "POST") return smsTest(me, await readBody(req, 4096));
  if (path === "/api/sms/followup-link" && req.method === "POST") return smsFollowupLink(me, await readBody(req, 4096));
  if (path === "/api/telehealth-link" && req.method === "POST") return telehealthLink(me, await readBody(req, 2048));
  if (path === "/api/migration/source" && ["GET","POST"].includes(req.method)) return migrationSourceApi(me,req.method,new URL(req.url,"http://x").searchParams,req.method==="POST"?await readBody(req,6*1024*1024):null);
  if (path === "/api/records" && req.method === "POST") {
    const body = await readBody(req), out = await saveRecords({...me,sharedTab:String(req.headers["x-edge-chart-session"]||"")}, body, automaticTelehealthOptions());
    for (const u of (Array.isArray(body?.upserts) ? body.upserts : []).filter(u => u?.coll === "audit").slice(0, 50)) await quiet(noteActivity(me, u.item?.clinic, u.item?.msg, address, u.item?.id));
    return out;
  }
  if (path === "/api/invite" && req.method === "POST") return invite(me, await readBody(req));
  if (path === "/api/sign" && req.method === "POST") return signForm(me, await readBody(req, 600000), { ip: String(req.headers["x-forwarded-for"] || req.socket.remoteAddress || "").split(",")[0].trim(), userAgent: req.headers["user-agent"] || "" });
  if (path === "/api/sign-links" && req.method === "POST") return createSignLink(me, await readBody(req, 4096));
  if (path === "/api/sign-requests/notify" && req.method === "POST") return notifySignRequests(me, await readBody(req, 4096));
  if (path === "/api/screening/notify" && req.method === "POST") return notifyScreeningAssignment(me, await readBody(req, 4096));
  if (path === "/api/billing/plans" && ["GET","POST"].includes(req.method)) { try { return await billingPlansApi(me, req.method, req.method === "POST" ? await readBody(req, 4096) : null); } catch (e) { if (e instanceof HttpError || !e.status) throw e; throw new HttpError(e.status, e.message); } }
  if(path.startsWith("/api/shared-branches/")&&req.method==="POST")return sharedBranchApi(me,path.slice("/api/shared-branches/".length),await readBody(req,8192));
  if (path === "/api/branches" && ["GET","POST"].includes(req.method)) {
    // A subadministrator may act on another of their branches only from where, and signed in how, that branch allows.
    const reach = new Set(me.kind === "staff" ? [me.clinic] : []);
    if (me.kind === "staff") for (const m of me.clinics || []) if (m.clinic !== me.clinic && await networkAllows(m.clinic, address, m.recordId) && !await mfaCheck(req, { ...me, clinic: m.clinic, recordId: m.recordId })) reach.add(m.clinic);
    const b = req.method === "POST" ? await readBody(req, 16384) : null;
    try { const out = await branchesApi(me, req.method, null, b, { reach, save: (upserts, who) => saveRecords(who, { upserts }) }); if (b && ["access","approve"].includes(b.action)) await quiet(noteActivity(me, b.clinic || out.clinic || me.clinic, "Branch access changed", address)); return out; }
    catch (e) { if (e instanceof HttpError || !e.status) throw e; throw new HttpError(e.status, e.message); }
  }
  if (path.startsWith("/api/clinic-invoices/") && ["GET","POST"].includes(req.method)) return clinicInvoicesApi(me, req.method, path.slice("/api/clinic-invoices/".length), new URL(req.url, "http://x").searchParams, req.method === "POST" ? await readBody(req, 4096) : null);
  if (path === "/api/billing/usage" && req.method === "GET") return billingUsage(me, new URL(req.url, "http://x").searchParams.get("month"));
  if (path === "/api/billing/settings" && req.method === "POST") return billingSettingsSave(me, await readBody(req, 4096));
  throw new HttpError(404, "Not found.");
}

const server = http.createServer(async (request, response) => {
  const send = (code, body, contentType = "text/plain; charset=utf-8", extra = {}) => {
    response.writeHead(code, { ...headers, ...extra, "Content-Type": contentType, "Content-Length": body.length });
    response.end(request.method === "HEAD" ? undefined : body);
  };
  const host = String(request.headers.host || "").toLowerCase().replace(/:\d+$/, "");
  if (REDIRECT_HOSTS.has(host)) {
    const target = "https://" + CANONICAL_HOST + (request.url || "/");
    return send(301, Buffer.from("Moved to " + target + "\n"), undefined, { "Location": target });
  }
  const path = (request.url || "").split("?")[0];
  // The browser-only demo has been retired; old links open the real workspace.
  if (path === "/workspace.html") return send(302, Buffer.from("Moved to /app\n"), undefined, { "Location": "/app" });
  // Direct links that open a sign-in screen (share these with staff and patients).
  const SIGN_IN_LINKS = { "/clinic-sign-in": "/login", "/patient-sign-in": "/portal", "/admin-sign-in": "/login#admin" };
  if (path.replace(/\/+$/, "").toLowerCase() === "/contact") return send(302, Buffer.from("Opening contact form\n"), undefined, { "Location": "/#contact" });
  const screen = SIGN_IN_LINKS[path.replace(/\/+$/, "").toLowerCase()];
  if (screen) return send(302, Buffer.from("Opening sign in\n"), undefined, { "Location": screen });

  if(path==="/api/sms/telnyx/webhook") {
    if(request.method!=="POST")return send(405,Buffer.from("Method not allowed"));
    if(request.url!==path || !/^application\/json(?:;|$)/i.test(request.headers["content-type"]||""))return send(400,Buffer.from("Invalid callback"));
    try {
      const chunks=[];
      let size=0;
      for await(const chunk of request) {
        size+=chunk.length;
        if(size>65536)return send(413,Buffer.from("Request too large"));
        chunks.push(chunk);
      }
      await telnyxCallback(request.headers,Buffer.concat(chunks));
      return send(200,Buffer.from("OK"));
    } catch(e) {return send(e.status===403?403:503,Buffer.from("Callback not accepted"));}
  }
  // No EHR sign-in for provider callbacks: authenticate the exact signed form instead.
  if (["/api/sms/signalwire/inbound","/api/sms/signalwire/delivery","/api/fax/signalwire/status"].includes(path)) {
    if (request.method !== "POST") return send(405,Buffer.from("Method not allowed"));
    if (request.url !== path || !/^application\/x-www-form-urlencoded(?:;|$)/i.test(String(request.headers["content-type"]||""))) return send(400,Buffer.from("Invalid callback"));
    try {
      let size=0;const chunks=[];
      for await (const chunk of request) {
        size+=chunk.length;
        if(size>32768) return send(413,Buffer.from("Request too large"));
        chunks.push(chunk);
      }
      const callback=path==="/api/fax/signalwire/status"?faxStatusCallback:path.endsWith("/delivery")?signalwireDelivery:signalwireInbound;
      const xml=await callback(request.headers["x-signalwire-signature"],Buffer.concat(chunks).toString("utf8"));
      return send(200,Buffer.from(xml),"application/xml; charset=utf-8");
    } catch(e) {
      return send(e.status===403?403:500,Buffer.from(e.status===403?"Invalid callback":"Callback unavailable"));
    }
  }
  // SignalWire downloads a queued fax here. The random key in the address is the only access, for one fax and a short time.
  const faxDoc = /^\/api\/fax\/media\/([\w-]{1,120})\/([A-Za-z0-9_-]{43})\.pdf$/.exec(path);
  if (faxDoc) {
    if (!["GET","HEAD"].includes(request.method)) return send(405,Buffer.from("Method not allowed"));
    try { const pdf = await faxMedia(faxDoc[1],faxDoc[2]); return pdf ? send(200,pdf,"application/pdf",{"X-Robots-Tag":"noindex, nofollow","Cache-Control":"no-store"}) : send(404,Buffer.from("Not found")); }
    catch { return send(500,Buffer.from("Document unavailable")); }
  }
  // Stripe payment news: the signature is checked against the exact bytes received.
  if (path.startsWith("/api/stripe/webhook/")) {
    if (request.method !== "POST" || request.url !== path) return send(405, Buffer.alloc(0));
    try {
      let size = 0; const chunks = [];
      for await (const chunk of request) { size += chunk.length; if (size > 262144) return send(413, Buffer.alloc(0)); chunks.push(chunk); }
      return send((await receiveStripe(request.headers["stripe-signature"], Buffer.concat(chunks), path.slice("/api/stripe/webhook/".length))).status, Buffer.alloc(0));
    } catch (e) { console.error("stripe webhook", e?.name || "Error"); return send(500, Buffer.alloc(0)); }
  }
  // eNavvi prescription updates: verified twice (HMAC + RS256 JWS) inside receiveWebhook, answered fast.
  if (path === "/enavvi/prescription-updates") {
    if (request.method !== "POST" || request.url !== path) return send(405, Buffer.alloc(0));
    try {
      let size = 0; const chunks = [];
      for await (const chunk of request) { size += chunk.length; if (size > 16384) return send(401, Buffer.alloc(0)); chunks.push(chunk); }
      const r = await receiveWebhook(request.headers, Buffer.concat(chunks));
      if (r.status === 401) console.warn("enavvi webhook rejected:", r.why);
      return send(r.status, Buffer.alloc(0));
    } catch (e) { console.error("enavvi webhook", e?.message); return send(500, Buffer.alloc(0)); }
  }
  if (path.startsWith("/api/")) {
    try {
      const result = await handleApi(request, path);
      return send(200, Buffer.from(JSON.stringify(result)), "application/json; charset=utf-8");
    } catch (e) {
      const status = e instanceof HttpError ? e.status : 500;
      if (status === 500) console.error("Authenticated API operation failed", e?.name || "Error");
      return send(status, Buffer.from(JSON.stringify({ error: status === 500 ? "Server error. Please try again." : e.message, ...(e.mfa && status !== 500 ? { mfa: e.mfa } : {}), ...(e.pay && status === 402 ? { pay: e.pay } : {}) })), "application/json; charset=utf-8");
    }
  }

  if (!["GET", "HEAD"].includes(request.method)) {
    return send(405, Buffer.from("Method not allowed\n"), undefined, { "Allow": "GET, HEAD" });
  }
  // Serve only the explicitly-listed files. No arbitrary filesystem access.
  const entry = path.startsWith("/sign/") && path.length < 120 ? assets.get("/sign") : path.startsWith("/timeclock/") && path.length < 120 ? assets.get("/timeclock") : path.startsWith("/agreement/") && path.length < 120 ? assets.get("/agreement") : (path.startsWith("/book/") || path.startsWith("/register/")) && path.length < 120 ? assets.get("/book") : /^\/(login|portal)\/[a-z0-9-]{4,80}\/?$/i.test(path) ? assets.get(path.toLowerCase().startsWith("/portal") ? "/portal" : "/login") : assets.get(path);
  if (!entry) return send(404, Buffer.from("Not found\n"));
  // Browsers ask for video in pieces, and iPhones won't play it without them.
  if (entry.ranges) {
    const size = entry.body.length, extra = { "Accept-Ranges": "bytes", "Cache-Control": "public, max-age=2592000, immutable" }, m = /^bytes=(\d*)-(\d*)$/.exec(String(request.headers.range || ""));
    if (m && (m[1] || m[2])) {
      const start = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2])), end = m[1] && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
      if (start > end || start >= size) return send(416, Buffer.from(""), undefined, { "Content-Range": "bytes */" + size });
      return send(206, entry.body.subarray(start, end + 1), entry.contentType, { ...extra, "Content-Range": "bytes " + start + "-" + end + "/" + size });
    }
    return send(200, entry.body, entry.contentType, extra);
  }
  send(200, entry.body, entry.contentType, { ...(entry.private ? { "X-Robots-Tag": "noindex, nofollow", "Referrer-Policy":"no-referrer" } : {}), ...(entry.cache ? { "Cache-Control": "public, max-age=2592000, immutable" } : {}) });
});
server.listen(port, "0.0.0.0", () => {
  console.log("EdgeClinical EHR listening on port " + port + (isMock ? " (local test mode)" : ""));
});
process.on("SIGTERM", () => server.close(() => process.exit(0)));
