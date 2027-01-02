// Two-step sign-in screens: the code step at sign-in, a person's own setup, and the Administrator console controls.
// The server decides everything; these screens only collect codes and show its answers.
window.EdgeMfa=(()=>{
"use strict";
const h=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const call=(action,body)=>EdgeAuth.api("/api/mfa/"+action,body?{method:"POST",body:JSON.stringify(body)}:undefined);
const codeBox=(label="6-digit code",attrs='inputmode="numeric" maxlength="7"')=>'<label class="mfa-field">'+h(label)+'<input name="code" class="input" autocomplete="one-time-code" required '+attrs+'></label>';
const btn=(act,label,main=false)=>'<button type="'+(main?"submit":"button")+'" class="btn'+(main?" primary":"")+'" data-mfa="'+act+'">'+h(label)+'</button>';
const CSS='.mfa-consent{display:flex;gap:10px;align-items:flex-start;margin:14px 0}.mfa-consent input{width:20px;height:20px;flex:none;margin:3px 0 0}.mfa-card{box-sizing:border-box;max-width:460px;overflow-wrap:anywhere;margin:8vh auto;padding:26px;background:#fff;border:1px solid #d5e0e6;border-radius:12px;font:16px/1.5 system-ui,sans-serif;color:#193241}.mfa-card h1{font-size:22px;margin:0 0 8px}.mfa-card .btn,.mfa-body .btn{margin:4px 6px 4px 0}.mfa-card .btn{padding:10px 15px;border:1px solid #b9cad3;border-radius:8px;background:#fff;color:#17364a;font:inherit;cursor:pointer}.mfa-card .btn.primary{background:#0a6aa1;border-color:#0a6aa1;color:#fff}.mfa-card .btn:disabled{opacity:.6}.mfa-field{display:block;margin:14px 0;font-weight:600}.mfa-field input{display:block;width:100%;box-sizing:border-box;margin-top:4px;padding:10px;font:20px/1.3 ui-monospace,monospace;letter-spacing:.12em;border:1px solid #a9bcc7;border-radius:8px}.mfa-field input[type=tel]{letter-spacing:0}.mfa-key{display:block;padding:10px;background:#eef4f7;border-radius:8px;word-break:break-all;user-select:all;font:15px ui-monospace,monospace}.mfa-codes{columns:2;padding:12px 12px 12px 30px;background:#eef4f7;border-radius:8px;font:16px/1.8 ui-monospace,monospace}.mfa-qr svg{display:block;width:210px;height:210px;margin:10px auto}.mfa-note{min-height:1.5em;color:#8a1c1c}.mfa-note.ok{color:#1d6b45}.mfa-choice{display:block;width:100%;box-sizing:border-box;white-space:normal;text-align:left}';
function style(){if(!document.getElementById("mfa-css")){const s=document.createElement("style");s.id="mfa-css";s.textContent=CSS;document.head.append(s)}}
let qrLoad=null;const loadQr=()=>qrLoad||=new Promise((ok,no)=>{const s=document.createElement("script");s.src="/vendor/qrcode.js";s.onload=ok;s.onerror=()=>{qrLoad=null;no()};document.head.append(s)});
// The setup key is drawn into a QR picture here in the browser. It is never sent to another site.
async function drawQr(box,uri){try{await loadQr();const q=window.qrcode(0,"M");q.addData(uri);q.make();box.innerHTML=q.createSvgTag({cellSize:4,margin:4,scalable:true});box.querySelector("svg").setAttribute("role","img");box.querySelector("svg").setAttribute("aria-label","QR code for your authenticator app")}catch{box.textContent=""}}

// One set of steps, drawn either full page (sign-in) or in a window (Sign-in security).
function steps(root,done){
  style();let s=null,method="",wantsNew=false;
  const page=(title,html)=>{root.innerHTML='<form class="mfa-body" novalidate><h1>'+h(title)+'</h1>'+html+'<p class="mfa-note" role="status" aria-live="polite"></p></form>';root.querySelector("input")?.focus()};
  const note=(t,ok=false)=>{const n=root.querySelector(".mfa-note");if(n){n.textContent=t;n.classList.toggle("ok",ok)}};
  const leave=btn("signout","Sign out");
  const views={
    verify(){const sms=s.method==="sms";page("Enter your sign-in code",(sms?'<p>We text a code to your phone ending in <strong>'+h(s.phone.slice(-4))+'</strong>.</p>'+btn("send","Text me a code"):'<p>Open your authenticator app and enter the code for EdgeClinical EHR.</p>')+codeBox()+btn("verify","Continue",true)+btn("lost","I can\u2019t get a code")+leave)},
    lost(){page("Use a recovery code",'<p>Enter one of the recovery codes you saved when you set this up. Each works once.</p>'+codeBox("Recovery code",'maxlength="14" autocapitalize="characters" spellcheck="false"')+btn("verify","Continue",true)+btn("back","Back")+'<p>No recovery codes? Ask your administrator or subadministrator to reset your two-step sign-in.</p>'+leave)},
    choose(first){const m=s.methods;page(first?"Set up two-step sign-in":"Change your method",(first?'<p>'+(s.mode==="required"?"Your clinic requires":"Your clinic offers")+' a code as well as your password. Choose how to get it.</p>':"")+
      (m.app?'<button type="button" class="btn mfa-choice" data-mfa="app"><strong>Authenticator app</strong> (recommended)<br><small>Google Authenticator, Microsoft Authenticator or similar. Works without cell service.</small></button>':"")+
      (m.sms?'<button type="button" class="btn mfa-choice" data-mfa="sms"><strong>Text me a code</strong><br><small>Easier, but less secure: a phone number can be stolen or moved.</small></button>':"")+(!m.app&&!m.sms?'<p>No method is available right now. Contact your administrator.</p>':"")+(s.state==="setup"?leave:btn("home","Cancel")))},
    phone(){page("Text me a code",'<label class="mfa-field">Mobile number<input name="phone" type="tel" class="input" autocomplete="tel" required placeholder="(615) 555-0123"></label><label class="mfa-consent"><input type="checkbox" name="consent" value="yes"> <span>I agree to receive sign-in and password reset codes by text from EdgeClinical EHR, a product of APRN Edge Inc., at this number.</span></label><p><small>One text each time you ask for a code. Message frequency varies. Message and data rates may apply. Reply STOP to opt out, HELP for help. <a href="/terms" target="_blank" rel="noopener">Terms</a> and <a href="/privacy" target="_blank" rel="noopener">Privacy Policy</a>.</small></p>'+(s.methods.app?'<p><small>Texts are optional. You can use an authenticator app instead.</small></p>':"")+''+btn("phone","Send code",true)+btn("choose","Back"))},
    texted(r){method="sms";page("Enter the texted code",'<p>We sent a code to the number ending in <strong>'+h(r.phone.slice(-4))+'</strong>.</p>'+codeBox()+btn("confirm","Confirm",true)+btn("sms","Use another number"))},
    app(r){method="app";page("Add EdgeClinical to your app",'<ol><li>Open your authenticator app and add an account.</li><li>Scan this picture, or type the key.</li></ol><div class="mfa-qr"></div><code class="mfa-key">'+h(r.secret.match(/.{1,4}/g).join(" "))+'</code><p><a href="'+h(r.uri)+'">On this phone? Open it in your app</a></p>'+codeBox("Code shown in the app")+btn("confirm","Confirm",true)+btn("choose","Back"));drawQr(root.querySelector(".mfa-qr"),r.uri)},
    codes(r){page("Save your recovery codes",'<p><strong>These are shown only once.</strong> If you lose your phone, each code signs you in one time. Keep them somewhere safe, not on this computer.</p><ol class="mfa-codes">'+r.codes.map(c=>'<li>'+h(c)+'</li>').join("")+'</ol>'+btn("copy","Copy codes")+'<label style="display:block;margin:12px 0"><input type="checkbox" name="saved"> I saved these codes</label>'+btn("finish","Continue",true))},
    home(){page("Sign-in security",s.method?'<p>Two-step sign-in is <strong>on</strong>, using '+(s.method==="app"?"an <strong>authenticator app</strong>":"<strong>texts</strong> to the number ending in "+h(s.phone.slice(-4)))+'.</p><p>'+s.codesLeft+' recovery code'+(s.codesLeft===1?"":"s")+' left.</p>'+btn("choose","Change method")+btn("newcodes","New recovery codes")+(s.mode==="required"?'<p><small>Your clinic requires two-step sign-in.</small></p>':btn("remove","Turn off")):'<p>Two-step sign-in is <strong>off</strong> for your account. Turning it on protects patient records if someone learns your password.</p>'+btn("choose","Set it up"))}
  };
  const show=(r,extra)=>{s=r;extra==="home"?views.home():r.state==="verify"?views.verify():r.state==="setup"?views.choose(!r.method):views.home()};
  const act={
    signout(){EdgeAuth.signOut();location.replace("/login")},back(){views.verify()},lost(){views.lost()},home(){views.home()},choose(){views.choose(!s.method)},sms(){views.phone()},
    async send(){const r=await call("send",{});note("Code sent to the number ending in "+r.phone.slice(-4)+".",true);const b=root.querySelector('[data-mfa="send"]');if(b)b.textContent="Send a new code";root.querySelector("[name=code]")?.focus()},
    async verify(f){const r=await call("verify",{code:f.elements.code.value});EdgeAuth.setMfa(r.session);done()},
    async phone(f){views.texted(await call("setup-start",{method:"sms",phone:f.elements.phone.value,consent:f.elements.consent.checked,textUse:"sign-in and password reset"}))},
    async app(){views.app(await call("setup-start",{method:"app"}))},
    async confirm(f){const r=await call("setup-confirm",{code:f.elements.code.value});EdgeAuth.setMfa(r.session);if(window.EDGE_REAL?.me)EDGE_REAL.me.mfa={...EDGE_REAL.me.mfa,method};views.codes(r)},
    async newcodes(){if(!confirm("Make new recovery codes? Your old ones will stop working."))return;views.codes(await call("codes",{}))},
    async remove(){if(!confirm("Turn off two-step sign-in? Your account will be protected by your password only."))return;await call("remove",{});EdgeAuth.setMfa("");show(await call("status"),"home")},
    async copy(){try{await navigator.clipboard.writeText([...root.querySelectorAll(".mfa-codes li")].map(x=>x.textContent).join("\n"));note("Copied. Paste them somewhere safe.",true)}catch{note("Select the codes and copy them.")}},
    finish(f){if(!f.elements.saved.checked)return note("Save the codes, then tick the box.");done()}
  };
  const run=async(name,f)=>{const bs=[...root.querySelectorAll("button")];bs.forEach(b=>b.disabled=true);note("");try{await act[name](f)}catch(e){if(e.status===401)return act.signout();note(e.message||"Something went wrong. Try again.")}finally{bs.forEach(b=>b.disabled=false)}};
  root.addEventListener("click",e=>{const b=e.target.closest("[data-mfa]");if(b&&b.type!=="submit"){e.preventDefault();e.stopPropagation();run(b.dataset.mfa,b.form)}});
  root.addEventListener("submit",e=>{e.preventDefault();e.stopPropagation();const b=e.target.querySelector('[type="submit"]'),i=e.target.querySelector("[required]");if(i&&!i.value.trim())return note("Fill in the box first.");if(b)run(b.dataset.mfa,e.target)});
  return {show};
}
function signIn(info){return new Promise(ok=>{style();const cover=document.createElement("div");cover.id="mfa-cover";cover.style.cssText="position:fixed;inset:0;z-index:100001;background:#eef4f7;overflow:auto;padding:0 16px";cover.innerHTML='<main class="mfa-card"></main>';document.body.append(cover);steps(cover.firstChild,()=>{cover.remove();ok()}).show(info)})}

// ---- Inside the workspace ----
const on=()=>window.EDGE_REAL?.me?.mfa?.mode&&EDGE_REAL.me.mfa.mode!=="off"&&EDGE_REAL.me.kind!=="patient";
const selfButton=()=>on()?'<button type="button" class="btn small" data-mfa-self>'+(EDGE_REAL.me.mfa.method?"Sign-in security":"Set up two-step sign-in")+'</button>':"";
async function openSelf(){modal("Sign-in security",'<div data-mfa-root><p role="status">Loading\u2026</p></div>',"","Close");const root=document.querySelector("[data-mfa-root]");try{const s=await call("status");if(root.isConnected)steps(root,()=>{close();render();toast("Sign-in security updated.")}).show(s,"home")}catch(e){if(root.isConnected)root.textContent=e.message}}
const can=cid=>!external&&!sessionBlocked()&&(orgAdmin()||cid!=="org-admins"&&role==="Subadministrator"&&cid===clinicId);
const button=(cid,label="Manage MFA")=>window.EDGE_REAL&&can(cid)?'<button type="button" class="btn small" data-mfa-open="'+esc(cid)+'">'+icon("shield","tiny")+esc(label)+'</button>':"";
const MODES={off:"Off",optional:"Optional",required:"Required"},HOW={app:"Authenticator app",sms:"Texted code"},known=new Map();
const line=v=>v?MODES[v.mode]+(v.mode==="off"?"":" \u00b7 "+v.people.filter(p=>p.method).length+" of "+v.people.filter(p=>p.login).length+" set up"):"\u2026";
// Each clinic's setting lives in Manage site; its row in the console shows a small tag. Administrator logins belong to no clinic, so they keep one line of their own.
const load=cid=>queueMicrotask(async()=>{if(known.has(cid))return;known.set(cid,null);try{put(await admin("settings",cid))}catch{known.delete(cid);document.querySelectorAll('[data-mfa-line="'+CSS_ID(cid)+'"],[data-mfa-chip="'+CSS_ID(cid)+'"]').forEach(x=>x.textContent=x.dataset.mfaChip?"MFA ?":"Couldn\u2019t load")}});
const chipText=v=>v?v.mode==="off"?"MFA \u2715":v.mode==="required"?"MFA required \u2713":"MFA optional":"MFA \u2026";
const chipClass=v=>"site-chip "+(v?.mode==="required"?"on":v?.mode==="optional"?"":"off"),chipTitle=v=>v?"Two-step sign-in: "+line(v)+". Change it in Manage site.":"Two-step sign-in";
function chip(cid){if(!window.EDGE_REAL||!can(cid))return "";load(cid);const v=known.get(cid);return '<span class="'+chipClass(v)+'" data-mfa-chip="'+esc(cid)+'" title="'+esc(chipTitle(v))+'">'+esc(chipText(v))+'</span>'}
function sitePanel(){
  if(!window.EDGE_REAL||!orgAdmin())return "";load("org-admins");
  return '<div style="height:18px"></div>'+panel("Administrator sign-in security","Two-step sign-in (MFA) for organization administrator logins. Each clinic\u2019s own setting is under Manage site.",'<div class="heading-actions" style="align-items:center"><span class="muted" data-mfa-line="org-admins">'+esc(line(known.get("org-admins")))+'</span>'+button("org-admins")+'</div>',"");
}
const CSS_ID=v=>String(v).replace(/["\\]/g,"");
const put=v=>{known.set(v.clinic,v);document.querySelectorAll('[data-mfa-line="'+CSS_ID(v.clinic)+'"]').forEach(x=>x.textContent=line(v));document.querySelectorAll('[data-mfa-chip="'+CSS_ID(v.clinic)+'"]').forEach(x=>{x.textContent=chipText(v);x.className=chipClass(v);x.title=chipTitle(v)});return v};
const admin=(action,clinic,body)=>EdgeAuth.api("/api/mfa-admin/"+action+(body?"":"?"+new URLSearchParams({clinic})),body?{method:"POST",body:JSON.stringify({clinic,...body})}:undefined);
let state=null;
async function openAdmin(cid,msg=""){
  if(!can(cid))return toast("Only administrators and subadministrators can manage two-step sign-in.");const org=cid==="org-admins",name=org?"Organization administrators":db.clinics.find(c=>c.id===cid)?.name||"";
  modal("Two-step sign-in (MFA)",'<p data-mfa-wait role="status">Loading\u2026</p>',"","",true);const wait=document.querySelector("[data-mfa-wait]");
  try{const v=put(await admin("settings",cid));if(!wait.isConnected||!can(cid))return;state=v;
    const box=(n,label,small)=>'<label class="check" style="display:block;margin:6px 0"><input type="checkbox" name="'+n+'"'+(v[n]?" checked":"")+(v.ready[n]?"":" disabled")+'> <span><strong>'+label+'</strong> <small class="muted">'+(v.ready[n]?small:"Not available: "+(n==="sms"?"text messaging isn\u2019t connected":"this server isn\u2019t ready for authenticator apps"))+'</small></span></label>';
    const radio=(k,small)=>'<label class="check" style="display:block;margin:6px 0"><input type="radio" name="mode" value="'+k+'"'+(v.mode===k?" checked":"")+'> <span><strong>'+MODES[k]+'</strong> <small class="muted">'+small+'</small></span></label>';
    modal("Two-step sign-in (MFA)",'<form data-mfa-admin novalidate><p style="margin-top:0"><strong>'+esc(name)+'</strong></p>'+
      radio("off","Password only.")+radio("optional","People can turn it on for themselves.")+radio("required","Everyone needs it at their next sign-in. People already working can finish their day.")+
      '<h3 style="font-size:14px;margin:16px 0 4px">Ways to get a code</h3>'+box("app","Authenticator app","More secure. Works without cell service.")+box("sms","Texted code","Easier, but less secure.")+
      (org?"":'<p class="muted">Staff who work at several clinics follow the strictest clinic. Patients aren\u2019t affected.</p>')+
      '<p role="status" aria-live="polite">'+esc(msg)+'</p><button type="submit" class="btn primary">Save MFA settings</button></form>'+
      '<h3 style="font-size:14px;margin:20px 0 4px">'+(org?"Administrators":"Staff")+'</h3><p class="muted" style="margin:0 0 8px">Reset only when someone lost their phone and has no recovery codes. Make sure it\u2019s really them first.</p><div class="table-wrap"><table><thead><tr><th>Name</th><th>Two-step sign-in</th><th></th></tr></thead><tbody>'+
      v.people.map(p=>'<tr><td><strong>'+esc(p.name)+'</strong><small style="display:block">'+esc(p.role)+(p.self?" \u00b7 you":"")+'</small></td><td>'+(p.method?esc(HOW[p.method]+(p.phone?" "+p.phone:""))+'<small style="display:block">Since '+esc(fmtDate(new Date(p.enrolledAt).toLocaleDateString("en-CA")))+'</small>':p.login?"Not set up":"No login yet")+'</td><td>'+(p.mayReset?'<button type="button" class="btn small" data-mfa-reset="'+esc(p.id)+'">Reset</button>':"")+'</td></tr>').join("")+'</tbody></table></div>',"","Close",true);
  }catch(e){if(wait.isConnected)wait.textContent=e.message||"Couldn\u2019t load the settings."}
}
document.addEventListener("click",async e=>{
  if(e.target.closest?.("[data-mfa-self]")){e.preventDefault();return openSelf()}
  const o=e.target.closest?.("[data-mfa-open]");if(o){e.preventDefault();return openAdmin(o.dataset.mfaOpen)}
  const r=e.target.closest?.("[data-mfa-reset]");if(r){e.preventDefault();const p=state?.people.find(x=>x.id===r.dataset.mfaReset);if(!p)return;const reason=prompt("Reset two-step sign-in for "+p.name+"? They will sign in with only their password until they set it up again.\n\nReason:");if(reason===null)return;r.disabled=true;try{put(await admin("reset",state.clinic,{person:p.id,reason}));await openAdmin(state.clinic,"Reset for "+p.name+".")}catch(x){r.disabled=false;toast(x.message)}}
});
document.addEventListener("submit",async e=>{
  const f=e.target.closest?.("[data-mfa-admin]");if(!f)return;e.preventDefault();e.stopImmediatePropagation();const b=f.querySelector('[type="submit"]'),out=f.querySelector("[role=status]");if(b.disabled)return;b.disabled=true;out.textContent="Saving\u2026";
  try{const v=put(await admin("settings",state.clinic,{mode:f.elements.mode.value,app:f.elements.app.checked,sms:f.elements.sms.checked,expected:state.updatedAt}));
    // The person's own button appears or goes away without a reload.
    try{const s=await call("status");EDGE_REAL.me.mfa=s.mode==="off"?{mode:"off"}:s;render()}catch{}
    await openAdmin(v.clinic,"Saved. Two-step sign-in is "+MODES[v.mode].toLowerCase()+".")}catch(x){out.textContent=x.message;b.disabled=false}
},true);
return {signIn,selfButton,button,chip,panel:sitePanel};
})();
