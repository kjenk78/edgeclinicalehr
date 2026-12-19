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
        await EdgeAuth.api("/api/records", { method: "POST", body: JSON.stringify(body) });
        baseline = next; failed = false;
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

  window.addEventListener("beforeunload", e => { if (timer || saving || failed) { flush(); e.preventDefault(); } });
  return { schedule, flush, invite, accept };
})();

(async () => {
  const fail = msg => {
    document.body.innerHTML = '<main style="max-width:520px;margin:15vh auto;font:16px/1.5 system-ui,sans-serif;padding:0 20px;color:#193241"><h1 style="font-size:24px">EdgeClinical EHR</h1><p>' +
      msg.replace(/[<&]/g, c => ({ "<": "&lt;", "&": "&amp;" })[c]) + '</p><p><a href="/#staff-login">Back to sign in</a></p></main>';
  };
  if (!EdgeAuth.isSignedIn()) { location.replace("/#staff-login"); return; }
  try {
    const { me, db } = await EdgeAuth.api("/api/session");
    window.EDGE_REAL = { me, db };
  } catch (e) {
    if (e.status === 401) { EdgeAuth.signOut(); location.replace("/#staff-login"); return; }
    return fail(e.message || "Unable to open your workspace.");
  }
  const main = document.getElementById("edge-main");
  const s = document.createElement("script");
  s.textContent = main.textContent + "\nwindow.db_ref=()=>db;EdgeSync.schedule();";
  // SMS adds its own server-backed panel to existing clinical views. Its
  // credentials, consent, and message logs never enter the normal app DB.
  s.textContent += `
    window.edgeSmsContext=()=>({clinic:clinicId,external:external||role==="Patient"||(window.EDGE_REAL.me.kind==="admin"&&!!staffPreviewId),blocked:sessionBlocked(),patients:scoped("patients").map(({id,name,dob})=>({id,name,dob}))});
    window.edgeSmsModal=(title,html,wide)=>modal(title,html,"","",wide);
    const legacyReminders=reminders, legacyChartPage=chartPage, legacyInbox=inbox, legacySchedule=schedule;
    reminders=function(){
      if(!window.EdgeSms?.allowed())return legacyReminders();
      return head("Reminders","Clinic-specific automated texts and form reminders.")+EdgeSms.panel()+panel("Delivery notes","Email intake reminders continue independently.","",'<div class="panel-body"><p>Configure real SMS delivery from the SMS workspace. Old simulated reminder rows are not transmitted.</p></div>');
    };
    chartPage=function(){return (selectedPatient?EdgeSms.panel(selectedPatient):"")+legacyChartPage();};
    inbox=function(){return EdgeSms.panel()+legacyInbox();};
    schedule=function(){return EdgeSms.panel()+legacySchedule();};
    if(["reminders","chart","inbox","schedule"].includes(page))render();
  `;
  document.body.append(s);

  // Sign out (button rendered in the workspace top bar).
  document.addEventListener("click", async ev => {
    if (!ev.target.closest("#edgeSignOut")) return;
    try { await EdgeSync.flush(); } catch {}
    EdgeAuth.signOut(); location.replace("/");
  });
})();
