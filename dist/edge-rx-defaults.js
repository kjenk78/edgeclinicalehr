"use strict";
// Prescription form helpers: instruction choices from inventory, dose defaults, route and
// frequency lists, and diagnoses for the indication. Every value stays editable free text.
window.EdgeRx=(()=>{
  const ROUTES=["by mouth","under the tongue (sublingual)","between cheek and gum (buccal)","subcutaneously","intramuscularly","intradermally","intravenously","to the skin (topical)","as a skin patch (transdermal)","in the eye(s)","in the ear(s)","in the nose","by inhalation","rectally","vaginally"];
  const FREQUENCIES=["once daily","every morning","every evening","at bedtime","twice daily","three times daily","four times daily","every 4 hours","every 6 hours","every 8 hours","every 12 hours","every 4 to 6 hours as needed","every 6 hours as needed","every 8 hours as needed","as needed","every other day","once weekly","twice weekly","every 2 weeks","once monthly","before meals","with meals"];
  const DURATIONS=["for 3 days","for 5 days","for 7 days","for 10 days","for 14 days","for 30 days","for 90 days"];
  const MAX=8;
  const norm=v=>String(v??"").normalize("NFKC").toLowerCase().replace(/\s+/g," ").trim();
  const clean=(v,n)=>String(v??"").replace(/\s+/g," ").trim().slice(0,n);
  // ---- Pure helpers (also covered by unit tests) ----
  function ranked(values){
    const seen=new Map();
    values.forEach((v,i)=>{const t=clean(v,200),k=norm(t);if(!k||t.length>80)return;const e=seen.get(k)||{text:t,count:0,last:0};e.count++;e.last=i;e.text=t;seen.set(k,e)});
    return [...seen.values()].sort((a,b)=>b.count-a.count||b.last-a.last);
  }
  // Orders count toward a default only once signed. Free text from cancelled orders is never offered.
  const signed=r=>!!r&&(!!r.signedAt||/^Signed/.test(r.status||""));
  const usable=r=>!!r&&!/cancel|void/i.test(r.status||"")&&!r.void;
  function doseDefault(orders,name,strength){
    const n=norm(name),s=norm(strength);if(!n)return null;
    const same=ranked(orders.filter(r=>signed(r)&&usable(r)&&norm(r.name)===n&&norm(r.strength)===s).map(r=>r.dose));
    const total=same.reduce((a,x)=>a+x.count,0);
    if(same[0]&&same[0].count>=2&&same[0].count*2>total)return {dose:same[0].text,from:"history",count:same[0].count};
    const form=/\boral (?:[a-z]+ )*?(tablet|capsule)\b/i.exec(name+" "+strength);
    return form&&!/\bpack\b/i.test(name)?{dose:"1 "+form[1].toLowerCase(),from:"form"}:null;
  }
  const dxText=d=>{const code=clean(d?.[0],12),label=clean(d?.[1],150).replace(/;/g,",");return label&&code?label+" ("+code+")":label||code};
  const parts=v=>String(v||"").split(";").map(x=>x.trim()).filter(Boolean);
  function dxCodes(text){return [...new Set([...String(text||"").matchAll(/\(([A-TV-Z]\d[0-9A-Z](?:\.[0-9A-Z]{1,4})?)\)/g)].map(m=>m[1]))]}
  function withDuration(value,duration){return (clean(value,300).replace(/\s*\bfor \d+ (?:days?|weeks?|months?)$/i,"")+" "+duration).trim()}
  function instructions(item){return (Array.isArray(item?.rxInstructions)?item.rxInstructions:[]).filter(x=>x?.dose&&x.route&&x.frequency).slice(0,MAX)}
  function readInstructions(d){
    const out=[];
    for(let i=0;i<MAX;i++){
      const x={dose:clean(d["dose_"+i],80),route:clean(d["route_"+i],80),frequency:clean(d["frequency_"+i],200)},qty=clean(d["quantity_"+i],8);
      if(!x.dose&&!x.route&&!x.frequency&&!qty)continue;
      if(!x.dose||!x.route||!x.frequency)return {error:"Complete the dose, route and directions for each choice, or clear the row."};
      if(qty&&!/^[1-9]\d{0,5}$/.test(qty))return {error:"Enter the quantity as a whole number."};
      out.push({...x,...(qty?{quantity:Number(qty)}:{}),...(String(d.defaultChoice)===String(i)?{isDefault:true}:{})});
    }
    return {list:out};
  }
  // ---- Workspace data ----
  const el=(tag,cls,txt)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(txt!=null)e.textContent=txt;return e};
  const orders=()=>[...scoped("rxOrders"),...scoped("dispenses").filter(x=>!x.rxOrder&&!x.void).map(x=>({...x,status:"Signed"}))].filter(usable);
  function scheduleChoices(item){
    if(typeof wlDrugs!=="function")return [];
    const drug=Object.values(wlDrugs()).find(d=>d.match?.test(item.name||""));if(!drug)return [];
    return drug.steps.map(step=>{const m=/^([\d.]+)\s*mg\s*(.*)$/i.exec(step);if(!m)return null;return {dose:m[1]+" mg",route:drug.custom&&drug.route?drug.route:drug.cls==="glp"?"subcutaneously":"by mouth",frequency:m[2].trim()||(drug.cls==="glp"?"once weekly":"once daily"),schedule:true}}).filter(Boolean).slice(0,MAX);
  }
  function setValue(input,value){if(!input)return;input.value=value;input.dispatchEvent(new Event("input",{bubbles:true}));input.dispatchEvent(new Event("change",{bubbles:true}))}
  function hint(input,text){const host=input.closest("label")||input;let h=host.parentNode.querySelector('.erx-hint[data-for="'+input.name+'"]');if(!text)return h?.remove();if(!h){h=el("small","erx-hint");h.dataset.for=input.name;h.setAttribute("role","status");host.append(h)}h.textContent=text}
  // ---- Free-text field with a list ----
  let serial=0;
  function combo(input,groups,onPick){
    if(input.dataset.rxList||input.readOnly||input.disabled)return;
    input.dataset.rxList="1";input.autocomplete="off";
    const list=el("div","erx-list"),id="erx-list-"+(++serial);list.id=id;list.hidden=true;list.setAttribute("role","listbox");
    const toggle=el("button","erx-toggle","▾");toggle.type="button";toggle.tabIndex=-1;toggle.setAttribute("aria-label","Show choices");
    const wrap=el("span","erx-wrap");input.replaceWith(wrap);wrap.append(input,toggle,list);
    input.setAttribute("role","combobox");input.setAttribute("aria-autocomplete","list");input.setAttribute("aria-controls",id);input.setAttribute("aria-expanded","false");
    let active=-1,items=[];
    const close=()=>{list.hidden=true;active=-1;items=[];list.replaceChildren();input.setAttribute("aria-expanded","false");input.removeAttribute("aria-activedescendant")};
    const pick=x=>{setValue(input,onPick?onPick(input.value,x):x.text);close();input.focus()};
    const mark=i=>{active=i;[...list.querySelectorAll('[role="option"]')].forEach((o,j)=>{o.setAttribute("aria-selected",String(i===j));if(i===j){input.setAttribute("aria-activedescendant",o.id);o.scrollIntoView({block:"nearest"})}})};
    function open(filter){
      const q=filter?norm(input.value):"";close();
      for(const g of groups()){
        const hit=g.items.filter(x=>!q||norm(x.text).includes(q));if(!hit.length)continue;
        const h=el("div","erx-group",g.label);h.setAttribute("aria-hidden","true");list.append(h);
        for(const x of hit){const o=el("div","erx-option",x.text);o.id=id+"-"+items.length;o.setAttribute("role","option");o.setAttribute("aria-selected","false");if(x.note)o.append(el("small","",x.note));o.addEventListener("pointerdown",e=>e.preventDefault());const pickable={...x,group:g.key};o.addEventListener("click",e=>{e.preventDefault();pick(pickable)});items.push(pickable);list.append(o)}
      }
      if(q&&items.length===1&&norm(items[0].text)===q)return close();
      if(items.length){list.hidden=false;input.setAttribute("aria-expanded","true")}
    }
    toggle.addEventListener("pointerdown",e=>e.preventDefault());
    toggle.addEventListener("click",e=>{e.preventDefault();if(list.hidden){input.focus();open(false)}else close()});
    input.addEventListener("click",()=>{if(list.hidden)open(false)});
    input.addEventListener("input",e=>{if(e.isTrusted)open(true)});
    input.addEventListener("blur",close);
    input.addEventListener("keydown",e=>{
      if(e.key==="ArrowDown"||e.key==="ArrowUp"){if(list.hidden)open(false);if(!items.length)return;e.preventDefault();mark((active+(e.key==="ArrowDown"?1:-1)+items.length)%items.length)}
      else if(e.key==="Enter"&&!list.hidden&&active>=0){e.preventDefault();e.stopPropagation();pick(items[active])}
      else if(e.key==="Escape"&&!list.hidden){e.preventDefault();e.stopPropagation();close()}
    });
  }
  const group=(key,label,texts)=>({key,label,items:texts.map(t=>typeof t==="string"?{text:t}:t)});
  const without=(list,used)=>list.filter(x=>!used.has(norm(x.text??x)));
  function mountIndication(form,input,patient,note){
    const source=(note?.dx?.length?note.dx:patient?.dx)||[],all=[...new Set([...source,...(patient?.dx||[])].map(dxText).filter(Boolean))];
    const chips=el("div","erx-chips");(input.closest("label")||input).after(chips);
    const draw=()=>{chips.replaceChildren();for(const [i,x] of parts(input.value).entries()){const c=el("span","erx-chip",x),b=el("button","","×");b.type="button";b.setAttribute("aria-label","Remove "+x);b.addEventListener("click",()=>{setValue(input,parts(input.value).filter((_,j)=>j!==i).join("; "));input.focus()});c.append(b);chips.append(c)}};
    combo(input,()=>[group("dx",note?.dx?.length?"Diagnoses on this visit and chart":"Diagnoses on the chart",without(all,new Set(parts(input.value).map(norm))))],(cur,x)=>[...parts(cur),x.text].join("; "));
    input.addEventListener("input",e=>{if(e.isTrusted)hint(input,"");draw()});
    return ()=>{
      if(!input.value.trim()&&source.length){const fill=[...new Set(source.map(dxText).filter(Boolean))];setValue(input,fill.slice(0,4).join("; "));hint(input,"Filled from "+(note?.dx?.length?"this visit’s":"the chart’s")+" diagnoses. Remove any that don’t apply to this medication."+(fill.length>4?" "+(fill.length-4)+" more in the list.":""))}
      draw();
    };
  }
  // Looks up the product code while prescribing. The server matches again from the saved order before sending.
  function mountCode(form,nameInput,strength){
    const hidden=el("input");hidden.type="hidden";hidden.name="productCode";form.append(hidden);let timer,seq=0;
    const look=()=>{
      clearTimeout(timer);hidden.value="";const mine=++seq,name=nameInput.value.trim(),str=strength.value.trim();hint(strength,"");if(!name||!str)return;
      timer=setTimeout(async()=>{
        let r;try{r=await EdgeAuth.api("/api/medication-intelligence/ndc",{method:"POST",body:JSON.stringify({name,strength:str})})}catch{r={status:"unavailable"}}
        if(mine!==seq||!form.isConnected)return;
        if(r.status==="found"){hidden.value=JSON.stringify({ndc:r.ndc,packageNdc:r.packageNdc,schedule:r.schedule,name,strength:str});hint(strength,"NDC "+r.packageNdc+" matched"+(r.schedule?" · Schedule "+r.schedule.slice(1):"")+". The pharmacy may use another manufacturer.")}
        else hint(strength,r.status==="unavailable"?"Product code lookup isn’t available right now.":r.reason==="strength"?"This strength doesn’t match the medication name. Check both.":"No exact product code. This drug will need to be entered in eNavvi.");
      },350);
    };
    for(const x of [nameInput,strength]){x.addEventListener("input",look);x.addEventListener("change",look)}
    setTimeout(look,200);
  }
  const FORMS=new Set(["rxorder","stockrxorder","stockdispense","medication"]);
  function mount(form){
    const type=form.dataset.form;if(!FORMS.has(type)||form.dataset.rxDefaults)return;
    form.dataset.rxDefaults="1";
    const f=n=>form.elements.namedItem(n),patient=P(f("patient")?.value),lot=f("lot")?.value,item=lot?stockItem(stockLot(lot)?.item):null;
    const enc=f("encounter")?.value,note=enc?(typeof noteDraft!=="undefined"&&noteDraft?.id===enc?noteDraft:scoped("notes").find(n=>n.id===enc)):null;
    const med=()=>item?{name:item.name,strength:item.strength}:{name:f("name")?.value||"",strength:f("strength")?.value||""};
    const sameMed=r=>{const m=med();return !!norm(m.name)&&norm(r.name)===norm(m.name)};
    const past=(key,all)=>{const list=orders(),here=ranked(list.filter(sameMed).map(r=>r[key]));return {here,rest:all?without(ranked(list.map(r=>r[key])),new Set(here.map(x=>norm(x.text)))):[]}};
    const used=x=>({text:x.text,note:"used "+x.count+(x.count===1?" time":" times")});
    const route=f("route"),freq=f("frequency"),dose=f("dose"),ind=f("indication");
    if(route?.tagName==="INPUT")combo(route,()=>[group("routes","Common routes",ROUTES)]);
    if(freq)combo(freq,()=>{const h=past("frequency",true),seen=new Set([...h.here,...h.rest].map(x=>norm(x.text)));return [group("here","Used for this medication",h.here.slice(0,6).map(used)),group("clinic","Used in this clinic",h.rest.slice(0,8).map(used)),group("common","Common frequencies",without(FREQUENCIES,seen)),group("duration","Add a duration",DURATIONS)]},(cur,x)=>x.group==="duration"?withDuration(cur,x.text):x.text);
    if(type==="medication")return;
    if(dose)combo(dose,()=>{const h=past("dose").here.slice(0,6),seen=new Set(h.map(x=>norm(x.text))),d=doseDefault(orders(),med().name,med().strength);return [group("here","Used for this medication",h.map(used)),group("form","From the product",d&&d.from==="form"&&!seen.has(norm(d.dose))?[d.dose]:[])]});
    const fillIndication=ind?mountIndication(form,ind,patient,note):()=>{};
    let autoDose=null;
    function fillDose(){
      if(!dose||dose.value.trim()&&dose.value!==autoDose)return;
      const d=doseDefault(orders(),med().name,med().strength);
      if(!d){if(autoDose!=null&&dose.value===autoDose)setValue(dose,"");autoDose=null;return hint(dose,"")}
      autoDose=d.dose;if(dose.value!==d.dose)setValue(dose,d.dose);
      hint(dose,d.from==="history"?"Most common signed dose here for this medication ("+d.count+" orders). Check it for this patient.":"Starting point from the product form, not a recommended dose. Check it for this patient.");
    }
    dose?.addEventListener("input",e=>{if(e.isTrusted){autoDose=null;hint(dose,"")}});
    // Inventory instruction choices for clinic stock.
    let applyDefault=()=>{};
    if(item){
      const own=instructions(item),choices=own.length?own:scheduleChoices(item);
      if(choices.length){
        const label=el("label","field span"),sel=el("select");sel.className="erx-instructions";sel.append(new Option(own.length?"Choose prescribing instructions":"Choose from the clinic dosing schedule",""));
        choices.forEach((c,i)=>sel.append(new Option([c.dose,c.route,c.frequency].join(" ")+(c.isDefault?" (default)":""),String(i))));
        label.append(el("span","","Prescribing instructions"),sel);(dose?.closest("label")||dose).before(label);
        const apply=c=>{autoDose=null;hint(dose,"");setValue(dose,c.dose);setValue(route,c.route);setValue(freq,c.frequency);const q=f("quantity");if(c.quantity&&q&&!q.value&&(!q.max||c.quantity<=Number(q.max)))setValue(q,String(c.quantity))};
        sel.addEventListener("change",()=>{const c=choices[Number(sel.value)];if(sel.value!==""&&c)apply(c)});
        // Applied only as a whole set, and never over directions already on the order.
        applyDefault=()=>{const i=choices.findIndex(c=>c.isDefault);if(i>=0&&![dose,route,freq].some(x=>x?.value.trim())){sel.value=String(i);apply(choices[i]);hint(dose,"Default instructions from inventory. Check them for this patient.")}};
      }
    }
    // Wait for the workspace's own prefill (visit tile, linked order) so it always wins.
    setTimeout(()=>{if(!form.isConnected)return;applyDefault();fillDose();fillIndication()},160);
    if(type==="rxorder")mountCode(form,f("name"),f("strength"));
    if(!item)for(const n of ["name","strength"])f(n)?.addEventListener("change",()=>setTimeout(fillDose,0));
  }
  // ---- Inventory setup ----
  function summary(item){
    const list=instructions(item);
    return '<h3 style="margin:20px 0 10px">Prescribing instructions</h3>'+(list.length?'<ul class="erx-setup">'+list.map(x=>'<li>'+esc([x.dose,x.route,x.frequency].join(" "))+(x.quantity?' · '+x.quantity+' '+esc(item.unit):"")+(x.isDefault?' <strong>(default)</strong>':"")+'</li>').join("")+'</ul>':'<p class="muted">None set up. Prescribers type the dose, route and directions each time.</p>')+(stockManagers()?btn(list.length?"Edit instructions":"Set up instructions","stockinstructions:"+item.id,"note","small"):"");
  }
  function openSetup(id){
    const item=stockManagers()&&stockItem(id);if(!item)return;
    const own=instructions(item),start=own.length?own:scheduleChoices(item),rows=Math.max(3,Math.min(MAX,start.length+1));
    const row=i=>{const x=start[i]||{};return '<fieldset class="erx-row"><legend>Choice '+(i+1)+'</legend>'+field("Dose","dose_"+i,"text",x.dose||"","maxlength=80")+field("Route","route_"+i,"text",x.route||"","maxlength=80")+field("Frequency / directions","frequency_"+i,"text",x.frequency||"","maxlength=200")+field("Quantity ("+item.unit+", optional)","quantity_"+i,"number",x.quantity||"","min='1' step='1'")+'<label class="check"><input type="radio" name="defaultChoice" value="'+i+'"'+(x.isDefault?" checked":"")+'> Use as the default</label></fieldset>'};
    modal("Prescribing instructions · "+item.name+" "+item.strength,callout((own.length?"":start.length?"These rows start from the clinic’s dosing schedule. ":"")+"Prescribers can pick one of these when ordering or dispensing this item, and can still change it. The default fills in automatically when the order has no directions yet.")+'<div class="erx-rows">'+Array.from({length:rows},(_,i)=>row(i)).join("")+'</div><label class="check"><input type="radio" name="defaultChoice" value=""'+(start.some(x=>x.isDefault)?"":" checked")+'> No default</label>'+hid("id",id),"stockinstructions","Save instructions",true);
    const form=document.querySelector('form[data-form="stockinstructions"]');
    for(const x of form.querySelectorAll('[name^="route_"]'))combo(x,()=>[group("routes","Common routes",ROUTES)]);
    for(const x of form.querySelectorAll('[name^="frequency_"]'))combo(x,()=>[group("common","Common frequencies",FREQUENCIES),group("duration","Add a duration",DURATIONS)],(cur,p)=>p.group==="duration"?withDuration(cur,p.text):p.text);
  }
  function saveSetup(d){
    const item=stockManagers()&&stockItem(d.id);if(!item)return;
    const r=readInstructions(d);if(r.error)return toast(r.error);
    if(!recordTransaction(()=>{const x=stockItem(d.id);if(r.list.length)x.rxInstructions=r.list;else delete x.rxInstructions;audit("Prescribing instructions updated for stock item "+x.id)}))return;
    close();render();stockDetail(d.id);toast("Prescribing instructions saved.");
  }
  if(typeof document!=="undefined"&&document.body!==undefined){
    const scan=()=>{if(!window.EDGE_REAL)return;for(const form of document.querySelectorAll("form[data-form]"))mount(form)};
    new MutationObserver(scan).observe(document.documentElement,{childList:true,subtree:true});
  }
  return {summary,openSetup,saveSetup,dxCodes,_test:{ranked,doseDefault,dxText,dxCodes,withDuration,readInstructions,instructions}};
})();
