"use strict";
// Boots the workspace with real records from the server, and saves changes
// back record by record. Nothing real is written to localStorage.
window.EdgeSync = (() => {
  let baseline = null, timer = null, saving = null, pending = false, failed = false;
  const collections = db => Object.keys(db).filter(k => Array.isArray(db[k]));

  async function keyOf(item) {
    if (typeof item.id === "string" && item.id) return item.id;
    const buf = await crypto.subtle.digest("SHA-1", new TextEncoder().encode(JSON.stringify(item)));
    return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, "0")).join("").slice(0, 24);
  }
  async function snapshot(db) {
    const snap = { colls: {}, settings: JSON.stringify(db.settings || {}) };
    for (const c of collections(db)) {
      snap.colls[c] = new Map();
      for (const item of db[c]) snap.colls[c].set(await keyOf(item), JSON.stringify(item));
    }
    return snap;
  }

  function status(text, kind = "") {
    let el = document.getElementById("edge-save-status");
    if (!el) {
      el = document.createElement("div");
      el.id = "edge-save-status";
      el.setAttribute("role", "status");
      el.style.cssText = "position:fixed;right:14px;bottom:14px;z-index:9999;padding:7px 12px;border-radius:8px;font:600 13px/1.3 system-ui,sans-serif;box-shadow:0 2px 10px rgba(0,0,0,.15);background:#fff;color:#193241";
      document.body.append(el);
    }
    el.textContent = text;
    el.style.background = kind === "error" ? "#fde8e8" : "#fff";
    el.style.color = kind === "error" ? "#8a1c1c" : "#193241";
    el.hidden = !text;
  }

  async function flush() {
    clearTimeout(timer); timer = null;
    if (saving) { pending = true; return saving; }
    const db = window.db_ref?.();
    if (!db || !baseline) return;
    saving = (async () => {
      const next = await snapshot(db);
      const upserts = [], deletes = [];
      for (const c of Object.keys(next.colls)) {
        const before = baseline.colls[c] || new Map();
        for (const [id, json] of next.colls[c]) if (before.get(id) !== json) upserts.push({ coll: c, item: JSON.parse(json) });
        for (const id of before.keys()) if (!next.colls[c].has(id)) deletes.push({ coll: c, id });
      }
      const body = { upserts, deletes };
      if (next.settings !== baseline.settings && window.EDGE_REAL.me.kind === "admin") body.settings = JSON.parse(next.settings);
      if (!upserts.length && !deletes.length && !body.settings) { if (!failed) status(""); return; }
      status("Saving…");
      try {
        const result=await EdgeAuth.api("/api/records", { method: "POST", body: JSON.stringify(body) });
        baseline = next; failed = false;
        for(const {coll,item} of [...(result.inventoryRecords||[]),...(result.screeningRecords||[]),...(result.pharmacyRecords||[]),...(result.visitRecords||[])]){
          const old=next.colls[coll]?.get(item.id), current=db[coll]?.find(x=>x.id===item.id);
          if(current&&JSON.stringify(current)===old)accept(coll,item);
        }
        status("All changes saved");
        setTimeout(() => { if (!saving && !failed) status(""); }, 2500);
      } catch (e) {
        failed = true;
        if (e.status === 401) { location.replace("/#staff-login"); return; }
        status("Changes not saved: " + e.message + " Reload the page to see the saved version.", "error");
      }
    })();
    try { await saving; } finally {
      saving = null;
      if (pending) { pending = false; flush(); }
    }
  }

  // Called by the workspace whenever it would have saved to localStorage.
  function schedule() {
    const db = window.db_ref?.();
    if (!db) return;
    if (!baseline) { snapshot(db).then(s => { baseline ||= s; }); return; } // first call: data as loaded
    clearTimeout(timer);
    timer = setTimeout(flush, 600);
  }

  async function invite(kind, recordId, email) {
    clearTimeout(timer);
    await flush();
    if (failed) throw new Error("Save the record first.");
    return EdgeAuth.api("/api/invite", { method: "POST", body: JSON.stringify({ kind, recordId, email }) });
  }

  // Take in records the server just wrote (e.g. a signed form) without re-sending them.
  function accept(coll, item) {
    const db = window.db_ref?.();
    if (!db || !item?.id) return;
    db[coll] ??= [];
    const i = db[coll].findIndex(x => x.id === item.id);
    if (i >= 0) db[coll][i] = item; else db[coll].push(item);
    if (baseline) { baseline.colls[coll] ??= new Map(); baseline.colls[coll].set(item.id, JSON.stringify(item)); }
  }

  // Pull in records other people saved (e.g. a clinician's visit draft) without touching anything
  // changed here and not yet saved. Returns how many records changed.
  async function refresh(colls, skip = () => false) {
    const db = window.db_ref?.();
    if (!db || !baseline || saving || timer || failed) return 0;
    let server;
    try { server = (await EdgeAuth.api("/api/session")).db; } catch { return 0; }
    if (saving || timer || failed || !server) return 0;
    let changed = 0;
    for (const c of colls) {
      for (const item of server[c] || []) {
        if (!item?.id || skip(c, item)) continue;
        const json = JSON.stringify(item), local = (db[c] || []).find(x => x.id === item.id);
        const base = baseline.colls[c]?.get(item.id);
        if (local ? JSON.stringify(local) !== base || json === base : base !== undefined) continue;
        accept(c, item); changed++;
      }
    }
    return changed;
  }

  window.addEventListener("beforeunload", e => { if (timer || saving || failed) { flush(); e.preventDefault(); } });
  // Used by administrative actions that must not claim success while pending
  // edits failed to save. Wait for an in-flight queued flush, then surface errors.
  async function flushConfirmed() {
    if (!baseline) throw new Error("The workspace is still loading. Try again.");
    await flush();
    while (saving) await saving;
    if (failed) throw new Error("Other changes have not saved. Resolve the save error before continuing.");
  }
  // The server merged this chart into another one: forget it, and anything still filed under it, without
  // sending deletions. Its records were taken in under the kept chart.
  function dropPatient(id) {
    const db = window.db_ref?.();
    if (!db || !id) return;
    for (const c of collections(db)) {
      const gone = db[c].filter(x => c === "patients" ? x.id === id : x.patient === id);
      if (!gone.length) continue;
      db[c] = db[c].filter(x => !gone.includes(x));
      for (const x of gone) baseline?.colls[c]?.delete(x.id);
    }
  }
  return { schedule, flush, flushConfirmed, invite, accept, refresh, dropPatient };
})();

(async () => {
  const fail = msg => {
    document.body.innerHTML = '<main style="max-width:520px;margin:15vh auto;font:16px/1.5 system-ui,sans-serif;padding:0 20px;color:#193241"><h1 style="font-size:24px">EdgeClinical EHR</h1><p>' +
      msg.replace(/[<&]/g, c => ({ "<": "&lt;", "&": "&amp;" })[c]) + '</p><p><a href="/#staff-login">Back to sign in</a></p></main>';
  };
  if (!EdgeAuth.isSignedIn()) { location.replace("/#staff-login"); return; }
  try {
    // Two-step sign-in, when it applies, comes before any record is loaded.
    let opened;
    for (let i = 0; !opened; i++) try { opened = await EdgeAuth.api("/api/session"); } catch (e) { if (!e.mfa || i > 5) throw e; await EdgeMfa.signIn(e.mfa); }
    const { me, db, telehealthPilot, telehealthClinics, faxClinics, scribeClinics, securityView, payClinics, developerConsole, workspaceAppearance } = opened;
    window.EDGE_REAL = { me, db, developerConsole: developerConsole === true, workspaceAppearance, telehealthPilot: telehealthPilot === true, telehealthClinics: Array.isArray(telehealthClinics) ? telehealthClinics : [], faxClinics: Array.isArray(faxClinics) ? faxClinics : [], scribeClinics: Array.isArray(scribeClinics) ? scribeClinics : [], securityView: securityView === true, payClinics: payClinics && typeof payClinics === "object" ? payClinics : {}, clinics: Array.isArray(me.clinics) ? me.clinics : [] };
  } catch (e) {
    // A clinic chosen earlier is no longer available to this login: fall back to the home clinic.
    if (e.status === 403 && !e.mfa && sessionStorage.getItem("edge-clinic")) { sessionStorage.removeItem("edge-clinic"); location.reload(); return; }
    if (e.status === 401) { EdgeAuth.signOut(); location.replace("/#staff-login"); return; }
    return fail(e.message || "Unable to open your workspace.");
  }
  const main = document.getElementById("edge-main");
  // Settings › Integrations opens the same guided billing setup as the Billing page.
  if (window.EDGE_REAL.me.kind === "admin" && window.EDGE_REAL.me.role === "Administrator") {
    window.EdgeInsuranceSetup = { open: () => window.edgeOpenBillingSetup?.(clinicId) };
  }

  const s = document.createElement("script");
  s.textContent = main.textContent + "\nwindow.db_ref=()=>db;window.edgePage=()=>page;EdgeSync.schedule();";
  document.body.append(s);
  // The owner tools are a separate page. Only a server-confirmed owner sees the
  // shortcut; the console itself re-authenticates on every API request.
  const a=window.EDGE_REAL.workspaceAppearance;
  if(a?.navigationDensity==="compact")document.documentElement.classList.add("edge-compact-nav");
  function appearanceLinks(){
    const sign=document.getElementById("edgeSignOut");
    if(!sign||!sign.parentElement)return;
    const addLink=(id,text,href)=>{
      if(document.getElementById(id))return;
      const link=document.createElement("a");link.id=id;link.className="btn small edge-appearance-link";link.href=href;link.textContent=text;
      link.addEventListener("click",async ev=>{ev.preventDefault();try{if(typeof prepareClinicalSessionChange==="function"&&!prepareClinicalSessionChange())return;await EdgeSync.flushConfirmed();location.assign(href)}catch{if(typeof toast==="function")toast("Save pending changes before leaving the workspace.")}});
      if(id==="edgeDeveloperConsole"){const bottom=document.querySelector(".sidebar-bottom");if(bottom)bottom.prepend(link);else return;}else sign.before(link);
    };
    if(window.EDGE_REAL.developerConsole===true&&typeof orgAdmin==="function"&&orgAdmin())addLink("edgeDeveloperConsole","Developer Console","/developer");
    if(a?.showHelpShortcut===true)addLink("edgeWorkspaceHelp","Help","/help");
    if(a?.maintenanceNotice&&typeof a.maintenanceNotice==="string"&&!document.getElementById("edgeWorkspaceNotice")){
      const bar=document.createElement("div");bar.id="edgeWorkspaceNotice";bar.setAttribute("role","status");bar.textContent=a.maintenanceNotice;
      const content=document.querySelector(".work > .content");if(content)content.prepend(bar);
    }
  }
  appearanceLinks();
  if(window.EDGE_REAL.developerConsole||a?.showHelpShortcut||a?.maintenanceNotice){
    new MutationObserver(appearanceLinks).observe(document.getElementById("app"),{childList:true,subtree:true});
  }



  // Recheck current authenticated role and portal visibility while the
  // workspace is open; a stale displayed chart is not a durable permission.
  // Network outages alone do not force a logout during clinical work.
  let checkingAccess=false,accessStopped=false;
  async function recheckAccess(){
    if(checkingAccess||accessStopped||document.visibilityState!=="visible"||!window.EDGE_REAL?.me?.accessRevision)return;
    checkingAccess=true;
    const stop=(reauth)=>{
      accessStopped=true;
      const cover=document.createElement("div");cover.style.cssText="position:fixed;inset:0;z-index:100002;background:#f4f8fa;display:grid;place-items:center;color:#17364a;font:16px system-ui";
      cover.textContent=reauth?"Your access has ended. Sign in again.":"Your permissions have changed. Refreshing the workspace…";document.body.append(cover);
      if(reauth){const mode=window.EDGE_REAL.me.kind==="patient"?"patient":window.EDGE_REAL.me.kind==="admin"?"admin":"staff";EdgeAuth.signOut();location.replace("/#"+mode+"-login");}
      else location.reload();
    };
    try{const s=await EdgeAuth.api("/api/session-status");if(s.accessRevision!==window.EDGE_REAL.me.accessRevision)stop(false);}
    catch(e){if(e.status===401||e.status===403)stop(true);}
    finally{checkingAccess=false;}
  }
  setInterval(recheckAccess,60000);
  document.addEventListener("visibilitychange",recheckAccess);

  // Sign out (button rendered in the workspace top bar).
  document.addEventListener("click", async ev => {
    if (!ev.target.closest("#edgeSignOut")) return;
    try { await EdgeSync.flush(); } catch {}
    EdgeAuth.signOut(); location.replace("/");
  });

  // Automatic sign-out after 15 minutes without activity (any open workspace tab counts as activity).
  // A warning with a countdown shows for the last minute. Kiosk mode is exempt: it has its own reset.
  const IDLE_MS = 15 * 60 * 1000, WARN_MS = 60 * 1000, KEY = "edge-last-active";
  const now = () => Date.now();
  const last = () => Math.max(Number(localStorage.getItem(KEY)) || 0, lastLocal);
  let lastLocal = now(), lastWrite = 0, warnEl = null, ending = false;
  const touch = () => {
    if (ending) return;
    lastLocal = now();
    if (lastLocal - lastWrite > 5000) { lastWrite = lastLocal; try { localStorage.setItem(KEY, String(lastLocal)); } catch {} }
    if (warnEl) { warnEl.remove(); warnEl = null; }
  };
  touch();
  ["pointerdown", "keydown", "wheel", "touchstart", "input", "mousemove", "scroll"].forEach(ev =>
    document.addEventListener(ev, e => { if (!warnEl || e.type !== "mousemove") touch(); }, { capture: true, passive: true }));
  const kiosk = () => { try { return !!JSON.parse(sessionStorage.getItem("edge-kiosk") || "null"); } catch { return false; } };
  const warn = left => {
    if (!warnEl) {
      warnEl = document.createElement("div");
      warnEl.setAttribute("role", "alertdialog");
      warnEl.style.cssText = "position:fixed;inset:0;z-index:100000;background:rgba(10,30,45,.55);display:grid;place-items:center;font:15px/1.45 system-ui,sans-serif";
      warnEl.innerHTML = '<div style="background:#fff;color:#193241;border-radius:14px;padding:24px 26px;max-width:400px;box-shadow:0 20px 50px rgba(0,0,0,.25)"><h2 style="margin:0 0 6px;font-size:20px">Still there?</h2><p style="margin:0 0 16px">For patient privacy you\u2019ll be signed out in <b id="edgeIdleLeft"></b> seconds. Your work is saved first.</p><div style="display:flex;gap:10px;justify-content:flex-end"><button type="button" id="edgeIdleOut" style="padding:9px 14px;border-radius:9px;border:1px solid #c9d6dd;background:#fff;cursor:pointer">Sign out now</button><button type="button" id="edgeIdleStay" style="padding:9px 16px;border-radius:9px;border:0;background:#0f6fa8;color:#fff;font-weight:600;cursor:pointer">Stay signed in</button></div></div>';
      document.body.append(warnEl);
      warnEl.querySelector("#edgeIdleStay").addEventListener("click", touch);
      warnEl.querySelector("#edgeIdleOut").addEventListener("click", e => { e.stopPropagation(); end(); }, true);
    }
    warnEl.querySelector("#edgeIdleLeft").textContent = Math.max(0, Math.ceil(left / 1000));
  };
  async function end() {
    if (ending) return; ending = true;
    // Save an open visit draft, then hide the screen while pending saves finish.
    try { if (typeof page !== "undefined" && page === "composer" && typeof noteDraft !== "undefined" && noteDraft && typeof locked === "function" && !locked(noteDraft) && typeof canEdit === "function" && canEdit()) saveNote("Draft"); } catch {}
    const cover = document.createElement("div");
    cover.style.cssText = "position:fixed;inset:0;z-index:100001;background:#f4f8fa";
    document.body.append(cover);
    try { await Promise.race([EdgeSync.flush(), new Promise(r => setTimeout(r, 8000))]); } catch {}
    try { sessionStorage.setItem("edge-idle-signout", "1"); } catch {}
    EdgeAuth.signOut();
    location.replace("/#" + (window.EDGE_REAL?.me?.kind === "admin" ? "admin" : "staff") + "-login");
  }
  setInterval(() => {
    if (ending || kiosk()) { if (kiosk()) touch(); return; }
    const idle = now() - last();
    // A visit being recorded isn't cut off (it ends by itself within 90 minutes). The screen is hidden instead.
    if (window.EdgeScribe?.busy()) { if (warnEl) { warnEl.remove(); warnEl = null; } if (idle >= IDLE_MS - WARN_MS && !document.getElementById("edgeScribeCover")) { const c = document.createElement("div"); c.id = "edgeScribeCover"; c.setAttribute("role", "dialog"); c.setAttribute("aria-label", "Recording in progress"); c.style.cssText = "position:fixed;inset:0;z-index:100000;background:#f4f8fa;color:#193241;display:grid;place-items:center;text-align:center;font:17px/1.5 system-ui,sans-serif"; c.innerHTML = '<div><h2 style="margin:0 0 6px">Visit recording in progress</h2><p style="margin:0 0 16px">The chart is hidden for privacy.</p><button type="button" class="btn primary">Show the chart</button></div>'; c.querySelector("button").addEventListener("click", () => { c.remove(); touch(); }); document.body.append(c); } return; }
    if (idle >= IDLE_MS) end();
    else if (idle >= IDLE_MS - WARN_MS) warn(IDLE_MS - idle);
    else if (warnEl) { warnEl.remove(); warnEl = null; }
  }, 1000);
})();
