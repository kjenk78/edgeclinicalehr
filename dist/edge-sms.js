"use strict";
// Staff-only SMS workspace. All authorization, destinations and templates
// are validated by the server. No gateway secrets or PHI in browser storage.
window.EdgeSms = (() => {
  const roles = new Set(["Subadministrator","Clinician","Supervisor","Nurse","Front desk"]);
  const allowed = () => {
    const me=window.EDGE_REAL?.me, ctx=window.edgeSmsContext?.();
    return !!ctx && !ctx.blocked && !ctx.external && !!me && (me.kind==="admin" || me.kind==="staff" && roles.has(me.role));
  };
  const esc = x => String(x??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const call = (path, clinic, data, extra={}) => data===undefined?
    EdgeAuth.api("/api/sms/"+path+"?"+new URLSearchParams({clinic,...extra})):
    EdgeAuth.api("/api/sms/"+path,{method:"POST",body:JSON.stringify({clinic,...data})});
  const mark = (checked)=>checked?" checked":"";
  const button = (text,action,extra="")=>'<button type="button" class="btn small '+extra+'" data-sms-action="'+action+'">'+esc(text)+'</button>';
  let token=0;
  function panel(patient="") {
    if(!allowed()) return "";
    const id=esc(patient);
    return '<div class="panel" style="margin:0 0 18px"><div class="panel-head"><div><h2>Text messaging</h2><p class="muted">SMS Gateway for Android · appointment and form reminders</p></div><button type="button" class="btn primary small" data-sms-open="'+id+'">Open SMS workspace</button></div></div>';
  }
  function body(root,html) { root.querySelector(".sms-body").innerHTML=html; }
  function notice(root,message,error=false) {
    const n=root.querySelector(".sms-status");
    n.textContent=message; n.style.color=error?"#a42626":"#14604f";
  }
  function renderLog(entries,ctx) {
    if(!entries.length)return '<p class="muted">No SMS activity yet.</p>';
    return '<div class="table-wrap"><table><thead><tr><th>Date / time</th><th>Patient</th><th>Type</th><th>Status</th></tr></thead><tbody>'+
      entries.map(e=>{
        const p=ctx.patients.find(p=>p.id===e.patient);
        const detail=e.direction==="in"?'<br><small style="white-space:pre-wrap;overflow-wrap:anywhere">'+esc(e.text)+'</small>':"";
        return '<tr><td>'+esc(new Date(e.at).toLocaleString())+'</td><td>'+esc(p?.name||e.sender||"Unmatched")+detail+'</td><td>'+esc(e.direction==="in"?"Incoming":e.kind==="forms"?"Forms reminder":"Appointment reminder")+'</td><td>'+esc(e.status)+'</td></tr>';
      }).join("")+'</tbody></table></div>';
  }
  async function open(patient="") {
    if(!allowed())return;
    const ctx=window.edgeSmsContext(), clinic=ctx.clinic, gen=++token;
    window.edgeSmsModal("Text messaging",'<div id="edge-sms-modal"><div class="sms-status" role="status" style="margin-bottom:10px"></div><div class="sms-body"><p>Loading clinic SMS settings…</p></div></div>',true);
    const root=document.getElementById("edge-sms-modal");
    if(!root)return;
    let settings, current=patient, selected=null;
    const valid=()=>gen===token&&root.isConnected&&allowed()&&window.edgeSmsContext().clinic===clinic;
    const run=async(fn)=>{try{if(!valid())return;await fn();}catch(e){if(valid())notice(root,e.message||"Unable to complete the SMS request.",true);}};
    async function refresh(){
      settings=await call("settings",clinic);
      if(!valid())return;
      const cfg=settings.config;
      const cfgHtml=settings.canConfigure?'<div class="panel" style="padding:14px;margin:12px 0"><h3>Clinic SMS settings</h3><p class="muted">'+(settings.connected?"Private gateway credentials provisioned. Verify the device before activating.":"Private gateway not provisioned. Test mode does not send texts.")+'</p><div class="form-grid" style="margin-top:10px"><label>Mode<select id="sms-mode"><option value="disabled"'+(cfg.mode==="disabled"?" selected":"")+'>Disabled</option><option value="test"'+(cfg.mode==="test"?" selected":"")+'>Test / simulation</option><option value="live"'+(cfg.mode==="live"?" selected":"")+'>Live SMS</option></select></label><div class="checkbox-list">'+
        '<label class="check"><input type="checkbox" id="sms-24"'+mark(cfg.hours24)+'> 24-hour appointment reminders</label><label class="check"><input type="checkbox" id="sms-2"'+mark(cfg.hours2)+'> 2-hour appointment reminders</label><label class="check"><input type="checkbox" id="sms-forms"'+mark(cfg.forms)+'> Outstanding forms (2–3 days before visit)</label></div></div><label class="check" style="margin-top:8px"><input id="sms-ack" type="checkbox"> Clinic has approved the private gateway, consent process, security, carrier plan and staff monitoring for live delivery.</label><div class="heading-actions" style="margin-top:10px">'+button("Save settings","save","primary")+button("Verify device","verify")+'</div></div>':'<p class="muted">Mode: '+esc(cfg.mode)+' · Only clinic administrators can change settings.</p>';
      body(root,'<p class="muted">Only generic reminders are sent. Incoming replies may contain sensitive information; monitor this inbox and direct urgent concerns to emergency services. Do not use SMS for clinical care.</p>'+cfgHtml+
        '<h3 style="margin-top:12px">Patient reminder</h3><label class="muted">Search patients<input id="sms-search" type="search" placeholder="Name, DOB or ID" autocomplete="off"></label><label>Patient<select id="sms-patient"><option value="">Select a patient</option></select></label><div id="sms-patient-detail" style="margin:12px 0"></div><div class="divider"></div><div class="heading-actions" style="justify-content:space-between"><h3>Clinic SMS inbox and delivery log</h3>'+button("Refresh","refresh")+'</div><p class="muted">Messages are not monitored by the gateway for emergencies. Review incoming replies in the clinic.</p><div id="sms-log">Loading…</div>');
      populate("");
      if(current)await loadPatient();
      await loadLog();
    }
    function populate(filter) {
      const q=String(filter).toLowerCase().trim(), select=root.querySelector("#sms-patient");
      const list=ctx.patients.filter(p=>!q||[p.name,p.dob,p.id].some(v=>String(v||"").toLowerCase().includes(q)));
      const choices=list.slice(0,200);if(current&&!choices.some(p=>p.id===current)){const p=ctx.patients.find(p=>p.id===current);if(p)choices.unshift(p);}
      select.innerHTML='<option value="">Select a patient</option>'+choices.map(p=>'<option value="'+esc(p.id)+'"'+(current===p.id?" selected":"")+'>'+esc(p.name+" · "+(p.dob||"DOB not recorded"))+'</option>').join("");
    }
    async function loadPatient(){
      const pid=current, target=root.querySelector("#sms-patient-detail");
      if(!pid){selected=null;target.innerHTML="";return;}
      target.innerHTML="<p>Loading patient settings…</p>";
      const data=await call("patients",clinic,undefined,{patient:pid});
      if(!valid()||pid!==current)return;
      selected=data;
      const consent=data.consent;
      target.innerHTML='<div class="callout"><strong>SMS consent: '+(consent.enabled?"Opted in":"Not opted in")+'</strong> · '+esc(consent.phone||"No valid mobile number on file")+(consent.optedOut?' · STOP received':'')+
        '<div class="heading-actions" style="margin-top:8px">'+button("Record verified opt-in","optin")+button("Opt out","optout")+'</div></div>'+
        '<label style="display:block;margin:12px 0">Upcoming appointment<select id="sms-appt"><option value="">Select appointment</option>'+data.appointments.map(a=>'<option value="'+esc(a.id)+'">'+esc(a.date+" · "+a.time)+'</option>').join("")+'</select></label><div class="heading-actions">'+
        (data.appointments.length?button("Send appointment reminder","appointment","primary")+(data.formsDue?button("Remind about incomplete forms","forms"):""):"<p class='muted'>No upcoming appointments.</p>")+'</div>';
    }
    async function loadLog(){
      const entries=await call("log",clinic);
      if(valid())root.querySelector("#sms-log").innerHTML=renderLog(entries.entries,ctx);
    }
    root.addEventListener("input",e=>{if(e.target.id==="sms-search")populate(e.target.value);});
    root.addEventListener("change",e=>{if(e.target.id==="sms-patient"){current=e.target.value;selected=null;run(loadPatient);}});
    root.addEventListener("click",ev=>{
      const btn=ev.target.closest("[data-sms-action]");if(!btn)return;
      const action=btn.dataset.smsAction;
      run(async()=>{
        btn.disabled=true;
        try{
          if(action==="refresh"){await refresh();return;}
          if(action==="save"){
            const val=id=>root.querySelector("#"+id);
            const mode=val("sms-mode").value;
            if(mode==="live"&&!window.confirm("Enable real patient SMS for this clinic?"))return;
            await call("settings",clinic,{mode,hours24:val("sms-24").checked,hours2:val("sms-2").checked,forms:val("sms-forms").checked,acknowledged:val("sms-ack").checked});
            await refresh();notice(root,"Clinic SMS settings saved.");return;
          }
          if(action==="verify"){
            const res=await call("connection",clinic,{});
            notice(root,res.reachable?"Device found. Last seen: "+(res.lastSeen||"not reported"):"Configured device not found.",!res.reachable);return;
          }
          if(!current||!selected)return notice(root,"Choose a patient first.",true);
          if(action==="optin"||action==="optout"){
            const enabled=action==="optin", pid=current;
            if(enabled&&!window.confirm("Confirm that the patient verified this mobile number and explicitly agreed to nonclinical SMS reminders. Document permission in the chart as required."))return;
            await call("consent",clinic,{patient:pid,enabled,confirmed:enabled});
            await loadPatient();notice(root,enabled?"Opt-in recorded.":"Opt-out recorded.");return;
          }
          if(action==="appointment"||action==="forms"){
            const appt=root.querySelector("#sms-appt").value;
            if(!appt)return notice(root,"Choose an upcoming appointment.",true);
            if(settings.config.mode==="live"&&!window.confirm("Send a real generic SMS reminder to the consented mobile number?"))return;
            const res=await call("send",clinic,{patient:current,appointment:appt,kind:action});
            notice(root,res.status,!(["Accepted by gateway","Simulated"].includes(res.status)));
            await loadLog();
          }
        }finally{btn.disabled=false;}
      });
    });
    await run(refresh);
  }
  document.addEventListener("click",e=>{const b=e.target.closest("[data-sms-open]");if(b){e.preventDefault();open(b.dataset.smsOpen);}});
  return {panel,allowed};
})();
