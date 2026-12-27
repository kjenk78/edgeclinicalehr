"use strict";
window.EdgeInventoryAudit=(()=>{
  const $=id=>document.getElementById(id),h=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const columns={
    inventory:[["name","Medication"],["strength","Strength"],["ndc","Package NDC"],["productType","Product type"],["schedule","Recorded schedule"],["lot","Lot"],["form","Stock type"],["expiry","Expiration"],["quantity","On hand"],["unit","Units"],["quarantine","Quarantine"]],
    dispenses:[["date","Date"],["patient","Patient"],["name","Medication"],["strength","Strength"],["ndc","Package NDC"],["productType","Product type"],["schedule","Recorded schedule"],["quantity","Qty"],["unit","Unit"],["lot","Lot"],["expiry","Expiry"],["prescriber","Prescriber"],["dispensedBy","Actual handoff"],["recordedBy","Recorded by"],["status","Status"],["id","Dispense ID"],["order","Linked chart prescription ID"]],
    counts:[["at","Date"],["id","Count ID"],["timing","Timing"],["status","Status"],["name","Medication"],["lot","Lot"],["expected","Expected"],["actual","Actual"],["variance","Variance"],["postedDelta","Posted adjustment"],["person","Counted/posted by"],["reason","Reason"],["note","Lot comment"]],
    movements:[["at","Date"],["name","Medication"],["lot","Lot"],["form","Stock type"],["kind","Movement"],["schedule","Recorded schedule"],["supplier","Supplier"],["invoice","Invoice"],["delta","Change"],["before","Before"],["after","After"],["recordedBy","Recorded by"],["reason","Reason"]],
    labels:[["at","Date"],["dispense","Dispense ID"],["actorName","Requested by"],["role","Role"],["copies","Copies"],["size","Size"],["action","Action"]]};
  const titles={inventory:"Current inventory by lot",dispenses:"Dispensing history",counts:"Physical count detail",movements:"Inventory movements and adjustments",labels:"Label print requests"};
  let active;
  const clinic=()=>active?.ctx.clinic;
  const valid=s=>active===s&&s.ctx.valid()&&$("inv-audit-root")?.dataset.session===s.id;
  const msg=(s,t)=>{if(valid(s))$("inv-audit-message").textContent=t};
  async function label(clinic,dispense,copies,size){if(window.EdgeSync)await EdgeSync.flush();return EdgeAuth.api("/api/inventory-audit/label",{method:"POST",body:JSON.stringify({clinic,dispense,copies,size})})}
  function open(ctx){
    const s=active={ctx,id:crypto.randomUUID(),data:null,view:"dispenses"};
    ctx.modal("Inventory & dispensing reports",'<div id="inv-audit-root" data-session="'+h(s.id)+'"><p>Saved clinic data only. Current lot balances are as of report generation; date range applies to activity. Exports contain confidential records, store securely.</p><div class="form-grid"><label>Time frame<select class="input" id="inv-audit-frame">'+frameOptions("custom")+'</select></label><label>Start date<input class="input" type="date" id="inv-audit-from" value="'+h(ctx.date.slice(0,7)+"-01")+'"></label><label>End date<input class="input" type="date" id="inv-audit-to" value="'+h(ctx.date)+'"></label><label>Report<select class="input" id="inv-audit-view">'+Object.entries(titles).map(([k,t])=>'<option value="'+k+'"'+(k==="dispenses"?' selected':'')+'>'+h(t)+'</option>').join("")+'</select></label><label>Filter visible rows<input class="input" type="search" id="inv-audit-search" placeholder="Medication, lot, staff, patient, reason…"></label></div><div class="heading-actions"><button type="button" class="btn primary" id="inv-audit-run">Run report</button><button type="button" class="btn" id="inv-audit-csv" disabled>Export current report CSV</button></div><p role="status" class="muted" id="inv-audit-message">Select dates and run report.</p><div id="inv-audit-data"></div></div>',"","Close",true);
    $("inv-audit-run").onclick=()=>run(s);$("inv-audit-search").oninput=()=>draw(s);$("inv-audit-view").onchange=()=>draw(s);
    $("inv-audit-csv").onclick=()=>download(s);wireFrame($("inv-audit-frame"),$("inv-audit-from"),$("inv-audit-to"),()=>run(s));run(s);
  }
  async function run(s){
    if(!valid(s))return;const ticket=s.ticket=crypto.randomUUID(),button=$("inv-audit-run");button.disabled=true;msg(s,"Loading clinic report…");
    try{if(window.EdgeSync)await EdgeSync.flush();const all=$("inv-audit-frame").value==="all"&&frameDates("all"),from=all?all.from:$("inv-audit-from").value,to=all?all.to:$("inv-audit-to").value;
      const data=await EdgeAuth.api("/api/inventory-audit/report?"+new URLSearchParams({clinic:s.ctx.clinic,from,to}));
      if(!valid(s)||s.ticket!==ticket)return;s.data=data;draw(s);
    }catch(e){if(valid(s)){s.data=null;$("inv-audit-csv").disabled=true;$("inv-audit-data").innerHTML="";msg(s,e.message)}}finally{button.disabled=false}
  }
  function rows(s){const view=$("inv-audit-view").value,q=$("inv-audit-search").value.trim().toLowerCase(),c=columns[view];return {view,c,rows:(s.data?.[view]||[]).filter(r=>!q||c.some(([k])=>String(r[k]??"").toLowerCase().includes(q)))}}
  function draw(s){if(!valid(s)||!s.data)return;const {view,c,rows:r}=rows(s);
    const total=view==="dispenses"?r.filter(x=>x.status==="Recorded").length:view==="counts"?r.filter(x=>Number(x.variance)!==0&&x.variance!=="").length:view==="movements"?r.filter(x=>["Inventory count","Count adjustment"].includes(x.kind)).length:null;
    msg(s,r.length+" matching records · "+(view==="inventory"?"Current balances":s.data.from==="1900-01-01"?"All dates":s.data.from+" through "+s.data.to)+(total===null?"":view==="dispenses"?" · "+total+" recorded supplies":view==="counts"?" · "+total+" variances":" · "+total+" adjustments"));
    $("inv-audit-data").innerHTML='<div class="table-wrap"><table><thead><tr>'+c.map(([,l])=>'<th>'+h(l)+'</th>').join("")+'</tr></thead><tbody>'+r.map(x=>'<tr>'+c.map(([k])=>'<td>'+h(x[k])+'</td>').join("")+'</tr>').join("")+'</tbody></table></div>'+(!r.length?'<p>No matching records.</p>':"");$("inv-audit-csv").disabled=false;
  }
  const csv=v=>{let t=String(v??"");if(/^[\s]*[=+\-@]/.test(t))t="'"+t;return '"'+t.replace(/"/g,'""')+'"'};
  function download(s){if(!valid(s)||!s.data)return;const {view,c,rows:r}=rows(s),out=[c.map(([,l])=>csv(l)).join(","),...r.map(x=>c.map(([k])=>csv(x[k])).join(","))].join("\r\n");const u=URL.createObjectURL(new Blob(["\ufeff",out],{type:"text/csv;charset=utf-8"})),a=document.createElement("a");a.href=u;a.download="EdgeClinical-"+view+"-"+s.data.from+"-"+s.data.to+".csv";a.click();setTimeout(()=>URL.revokeObjectURL(u),1000)}
  return {open,clinic,label};
})();
