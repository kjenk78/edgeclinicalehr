"use strict";
// Prescription form helpers: instruction choices from inventory, dose defaults, route and
// frequency lists, and diagnoses for the indication. Every value stays editable free text.
window.EdgeRx=(()=>{
  const ROUTES=["by mouth","under the tongue (sublingual)","between cheek and gum (buccal)","subcutaneously","intramuscularly","intradermally","intravenously","to the skin (topical)","as a skin patch (transdermal)","in the eye(s)","in the ear(s)","in the nose","by inhalation","rectally","vaginally"];
  const FREQUENCIES=["once daily","every morning","every evening","at bedtime","twice daily","three times daily","four times daily","every 4 hours","every 6 hours","every 8 hours","every 12 hours","every 4 to 6 hours as needed","every 6 hours as needed","every 8 hours as needed","as needed","every other day","once weekly","twice weekly","every 2 weeks","once monthly","before meals","with meals"];
  const DURATIONS=["for 3 days","for 5 days","for 7 days","for 10 days","for 14 days","for 30 days","for 90 days"];
  // The choices and order eNavvi shows, paired with the plain wording saved on the order, label and sig.
  const ENAVVI_ROUTES=[["Oral","by mouth",["orally","po"]],["Sublingual","under the tongue (sublingual)",["under the tongue"]],["Buccal","between cheek and gum (buccal)"],["Rectal","rectally"],["Intravenous","intravenously"],["Intramuscular","intramuscularly"],["Subcutaneous","subcutaneously",["subcut"]],["Nasal","in the nose",["intranasally"]],["Inhalation","by inhalation",["inhaled"]],["Vaginal","vaginally"],["Transdermal","as a skin patch (transdermal)"],["Topical","to the skin (topical)",["topically","to the skin"]],["Ophthalmic","in the eye(s)"],["Otic","in the ear(s)"],["Dental","to the teeth (dental)"],["Intradermal","intradermally"],["Transmucosal","to the mucous membrane (transmucosal)"]];
  // Third value: doses per day, used only to work out a tablet or capsule count.
  const ENAVVI_FREQUENCIES=[["Once daily (QD)","once daily",1,["daily","every day","once a day"]],["Twice daily (BID)","twice daily",2,["twice a day","2 times daily","two times daily"]],["3× daily (TID)","three times daily",3,["three times a day","3 times daily"]],["4× daily (QID)","four times daily",4,["four times a day","4 times daily"]],["Once weekly","once weekly",1/7,["once a week","weekly","every week"]],["Twice weekly","twice weekly",2/7,["twice a week"]],["Once monthly","once monthly",0,["once a month","monthly"]],["Every 2 hours (Q2H)","every 2 hours",12],["Every 4 hours (Q4H)","every 4 hours",6],["Every 4–6 hours","every 4 to 6 hours",0,["every 4-6 hours","every 4–6 hours"]],["Every 6 hours (Q6H)","every 6 hours",4],["Every 8 hours (Q8H)","every 8 hours",3],["Every 12 hours (Q12H)","every 12 hours",2],["Every 24 hours","every 24 hours",1],["Every other day","every other day",.5],["Every 48 hours","every 48 hours",.5],["Every 72 hours","every 72 hours",1/3],["Every morning (QAM)","every morning",1],["Every evening (QPM)","every evening",1],["At bedtime (QHS)","at bedtime",1],["STAT (one time)","one time now (STAT)",0],["As needed (PRN)","as needed",0],["As directed","as directed",0]];
  const METHOD_FOR={Oral:"Take",Sublingual:"Dissolve",Buccal:"Place",Rectal:"Insert",Intravenous:"Inject",Intramuscular:"Inject",Subcutaneous:"Inject",Intradermal:"Inject",Nasal:"Instill",Inhalation:"Inhale",Vaginal:"Insert",Transdermal:"Apply",Topical:"Apply",Ophthalmic:"Instill",Otic:"Instill"};
  const PRODUCT_ROUTES=[[/\bsublingual\b/i,"Sublingual"],[/\bbuccal\b/i,"Buccal"],[/\bophthalmic\b/i,"Ophthalmic"],[/\botic\b/i,"Otic"],[/\bnasal\b/i,"Nasal"],[/\brectal\b/i,"Rectal"],[/\bvaginal\b/i,"Vaginal"],[/\btransdermal\b/i,"Transdermal"],[/\btopical\b/i,"Topical"],[/\binhal/i,"Inhalation"],[/\boral\b/i,"Oral"]];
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
  const words=x=>[x[0].replace(/\s*\([^)]*\)$/,""),x[1],...(Array.isArray(x.at(-1))?x.at(-1):[])].map(norm);
  // Splits saved directions into an eNavvi choice and the clinician's extra words. Null when none fits exactly.
  function matchChoice(list,value,extra=false){
    const text=clean(value,1000),low=text.toLowerCase();let best=null;
    list.forEach((x,i)=>words(x).forEach(k=>{if(low===k||extra&&(low.startsWith(k+" ")||low.startsWith(k+",")))if(!best||k.length>best.n)best={index:i,n:k.length,rest:text.slice(k.length).replace(/^[\s,]+/,"")}}));
    return best&&{index:best.index,rest:best.rest};
  }
  const productRoute=(name,strength)=>{const t=name+" "+strength;if(/\binject/i.test(t))return "";const hit=PRODUCT_ROUTES.find(x=>x[0].test(t));return hit?ENAVVI_ROUTES.find(x=>x[0]===hit[1])[1]:""};
  // A saved clinic standard wins; otherwise directions used on more than half of at least two signed orders.
  function regimenDefault(orders,name,strength){
    const n=norm(name),s=norm(strength);if(!n||!s)return null;
    const same=orders.filter(r=>signed(r)&&usable(r)&&r.fulfillment!=="stock"&&norm(r.name)===n&&norm(r.strength)===s&&r.dose&&r.route&&r.frequency),at=r=>String(r.signedAt||r.date||"");
    const take=(r,from,count)=>({method:r.method||"",dose:r.dose,route:r.route,frequency:r.frequency,daysSupply:r.daysSupply||"",quantity:r.quantity||"",from,count});
    const saved=same.filter(r=>r.rxStandard).sort((a,b)=>at(b).localeCompare(at(a)))[0];if(saved)return take(saved,"standard",1);
    const groups=new Map();for(const r of same){const k=[r.dose,r.route,r.frequency].map(norm).join("|");groups.set(k,[...(groups.get(k)||[]),r])}
    const top=[...groups.values()].sort((a,b)=>b.length-a.length)[0];if(!top||top.length<2||top.length*2<=same.length)return null;
    const latest=top.sort((a,b)=>at(b).localeCompare(at(a)))[0],agree=k=>top.every(r=>norm(r[k])===norm(latest[k]));
    return {...take(latest,"history",top.length),...(agree("quantity")&&agree("daysSupply")?{}:{quantity:"",daysSupply:""})};
  }
  // Tablets and capsules on a plain daily schedule only. Anything else is left for the clinician.
  function tabletCount(dose,frequency,days){
    const m=/^(\d+(?:\.\d+)?|1\/2|½)\s+(tablet|capsule)s?$/i.exec(clean(dose,80)),f=matchChoice(ENAVVI_FREQUENCIES,frequency),per=f&&ENAVVI_FREQUENCIES[f.index][2],n=Number(days);
    if(!m||!per||!Number.isInteger(n)||n<1||n>365)return "";
    const each=/^(1\/2|½)$/.test(m[1])?.5:Number(m[1]),total=Math.ceil(Number((each*per*n).toFixed(6)));
    return total>0?total+" "+m[2].toLowerCase()+(total===1?"":"s"):"";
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
  // An eNavvi-style list in front of the saved text. "Other" opens the text box for directions that don't fit.
  function picker(input,list,{label,history,extra,onUser}){
    const box=input.closest(".erx-wrap")||input,sel=el("select","erx-select");sel.dataset.erx=input.name;sel.setAttribute("aria-label",label);sel.required=input.required;input.required=false;input.setAttribute("aria-label",label+" (typed)");box.before(sel);
    const more=extra?el("input","erx-extra"):null;if(more){more.type="text";more.maxLength=255;more.placeholder="Additional sig instructions (optional)";more.setAttribute("aria-label","Additional sig instructions");box.after(more)}
    let other=false,busy=false;
    const draw=()=>{const h=(history?.()||[]).filter(x=>{const m=matchChoice(list,x.text,extra);return !(m&&!m.rest)});sel.replaceChildren(new Option("Choose",""));
      if(h.length){const g=el("optgroup");g.label="Used for this medication";h.forEach(x=>g.append(new Option(x.text,"h:"+x.text)));sel.append(g)}
      const g=h.length?el("optgroup"):sel;if(h.length){g.label=label;sel.append(g)}
      list.forEach((x,i)=>g.append(new Option(x[0],"e:"+i)));sel.append(new Option("Other (type in instructions)","other"))};
    const sync=()=>{if(busy)return;const v=input.value.trim(),m=matchChoice(list,v,extra);if(v)other=!m;draw();sel.value=other?"other":m?"e:"+m.index:"";box.hidden=!other;if(more){more.hidden=!m||other;more.value=m?m.rest:""}};
    const write=v=>{busy=true;setValue(input,v);busy=false;onUser()};
    sel.addEventListener("change",()=>{const v=sel.value;
      if(v==="other"){other=true;box.hidden=false;if(more)more.hidden=true;input.required=true;input.focus();return onUser()}
      other=false;input.required=false;write(v.startsWith("h:")?v.slice(2):v.startsWith("e:")?[list[Number(v.slice(2))][1],more&&!more.hidden?more.value.trim():""].filter(Boolean).join(" "):"");sync()});
    more?.addEventListener("input",()=>{const m=/^e:(\d+)$/.exec(sel.value);if(m)write([list[Number(m[1])][1],clean(more.value,255)].filter(Boolean).join(" "))});
    input.addEventListener("input",e=>{if(e.isTrusted)onUser();else sync()});
    // The list is redrawn for the current medication just before it is used.
    sel.addEventListener("pointerdown",()=>{const v=sel.value;draw();sel.value=v});
    sync();return sync;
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
    const hidden=el("input");hidden.type="hidden";hidden.name="productCode";form.append(hidden);let timer,seq=0,asked=null;
    const look=()=>{
      const name=nameInput.value.trim(),str=strength.value.trim(),ask=JSON.stringify([name,str]);if(ask===asked)return;asked=ask;// Same drug: keep the code and its message in place.
      clearTimeout(timer);hidden.value="";const mine=++seq;hint(strength,"");if(!name||!str)return;
      timer=setTimeout(async()=>{
        let r;try{r=await EdgeAuth.api("/api/medication-intelligence/ndc",{method:"POST",body:JSON.stringify({name,strength:str})})}catch{r={status:"unavailable"}}
        if(mine!==seq||!form.isConnected)return;
        if(r.status==="unavailable")asked=null;// Leaving the field tries again.
        if(r.status==="found"){hidden.value=JSON.stringify({ndc:r.ndc,packageNdc:r.packageNdc,schedule:r.schedule,name,strength:str});hint(strength,"NDC "+r.packageNdc+" matched"+(r.schedule?" · Schedule "+r.schedule.slice(1):"")+". The pharmacy may use another manufacturer.")}
        else hint(strength,r.status==="unavailable"?"Product code lookup isn’t available right now.":r.reason==="strength"?"This strength doesn’t match the medication name. Check both.":"No exact product code. This drug will need to be entered in eNavvi.");
      },350);
    };
    for(const x of [nameInput,strength]){x.addEventListener("input",look);x.addEventListener("change",look)}
    setTimeout(look,200);
  }
  // Prescription form only: eNavvi's lists, days supply, and starting values that stay editable.
  function mountPrescription(form,f,med,past,used){
    const KEYS=["method","dose","route","frequency","daysSupply","quantity"],x=Object.fromEntries(KEYS.map(k=>[k,f(k)]));
    if(KEYS.some(k=>!x[k]))return null;
    // Edits, refills and medication-list entries already carry directions, so nothing is filled over them.
    const fresh=!f("id")?.value&&!f("refillOf")&&!x.dose.value.trim()&&!x.route.value.trim()&&!x.frequency.value.trim(),auto={},own=new Set();let regimen=null,filling=false;
    const preview=el("div","erx-preview span");preview.setAttribute("role","status");x.daysSupply.closest("label").before(preview);
    const source=el("div","erx-source span");source.setAttribute("role","status");x.method.closest("label").before(source);
    const sig=()=>{const q=x.frequency.value.trim(),verb=/^(take|inject|apply|use|place|dissolve|inhale|instill|chew|insert)\b/i;return verb.test(q)?q:[verb.test(x.dose.value)?"":x.method.value,x.dose.value.trim(),x.route.value.trim(),q].filter(Boolean).join(" ")};
    const show=()=>{const t=x.frequency.value.trim()?sig():"";preview.textContent=t?"Patient directions: "+t:""};
    const open=k=>!own.has(k)&&(!x[k].value.trim()||x[k].value===auto[k]);// Blank, or still the value filled here.
    const put=(k,v)=>{v=String(v??"");if(!open(k))return;if(v)auto[k]=v;else delete auto[k];if(x[k].value!==v)setValue(x[k],v)};
    function counts(){if(!fresh)return;
      const same=regimen&&["dose","route","frequency"].every(k=>norm(x[k].value)===norm(regimen[k]));
      if(same&&regimen.daysSupply)put("daysSupply",regimen.daysSupply);else if(!same&&auto.daysSupply)put("daysSupply","");
      put("quantity",same&&regimen.quantity&&(!regimen.daysSupply||String(regimen.daysSupply)===x.daysSupply.value)&&(regimen.daysSupply||!x.daysSupply.value)?regimen.quantity:tabletCount(x.dose.value,x.frequency.value,x.daysSupply.value));
      hint(x.quantity,auto.quantity&&x.quantity.value===auto.quantity?"Filled from the directions. Check it for this patient.":"")}
    function method(){if(!fresh)return;const m=matchChoice(ENAVVI_ROUTES,x.route.value);put("method",m&&METHOD_FOR[ENAVVI_ROUTES[m.index][0]]||"")}
    function changed(){if(filling)return;filling=true;method();counts();filling=false;show()}
    const touch=k=>{own.add(k);delete auto[k];source.textContent=regimen||Object.keys(auto).length?"Starting directions changed for this patient.":"";changed()};
    const history=k=>()=>past(k).here.slice(0,6);
    const syncRoute=picker(x.route,ENAVVI_ROUTES,{label:"Route",history:history("route"),extra:false,onUser:()=>touch("route")});
    const syncFrequency=picker(x.frequency,ENAVVI_FREQUENCIES,{label:"Frequency",history:history("frequency"),extra:true,onUser:()=>touch("frequency")});
    x.method.addEventListener("change",e=>{if(e.isTrusted)touch("method");else show()});
    for(const k of ["daysSupply","quantity"])x[k].addEventListener("input",e=>{if(e.isTrusted)touch(k)});
    const quick=el("span","erx-quick");for(const n of [30,60,90]){const b=el("button","",n+" days");b.type="button";b.addEventListener("click",e=>{e.preventDefault();setValue(x.daysSupply,String(n));touch("daysSupply")});quick.append(b)}
    x.daysSupply.closest("label").append(quick);
    // Values set by script without an event still show in the lists before the form is checked.
    form.addEventListener("click",()=>{for(const [k,sync] of [["route",syncRoute],["frequency",syncFrequency]]){const s=form.querySelector('select[data-erx="'+k+'"]');if(x[k].value.trim()&&!s.value)sync()}},true);
    setTimeout(show,200);
    // Returns true when a whole set of directions was filled, so the dose-only default is skipped.
    function fill(){
      if(!fresh)return false;
      const m=med(),chosen=["dose","route","frequency"].some(k=>!open(k)),next=chosen?null:regimenDefault(orders(),m.name,m.strength);regimen=next;filling=true;
      if(next){for(const k of ["dose","route","frequency","method"])put(k,next[k])}
      else{put("dose","");put("frequency","");put("route",m.name&&m.strength?productRoute(m.name,m.strength):"")}
      if(!next?.method)method();counts();filling=false;show();
      source.textContent=chosen?"":next?(next.from==="standard"?"Filled from your clinic’s saved standard for this medication.":"Filled from this clinic’s usual signed directions ("+next.count+" orders).")+" Check every field for this patient.":m.name&&m.strength?"No saved standard for this medication and strength yet. Choose the directions.":"";
      return !!next;
    }
    return {fill,touch,changed};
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
    const rx=type==="rxorder"?mountPrescription(form,f,med,past,used):null;
    if(dose)combo(dose,()=>{const h=past("dose").here.slice(0,6),seen=new Set(h.map(x=>norm(x.text))),d=doseDefault(orders(),med().name,med().strength);return [group("here","Used for this medication",h.map(used)),group("form","From the product",d&&d.from==="form"&&!seen.has(norm(d.dose))?[d.dose]:[])]});
    const fillIndication=ind?mountIndication(form,ind,patient,note):()=>{};
    let autoDose=null;
    let filledFor=null;
    function fillDose(){
      // Leaving the drug field without changing it must not refill: the page would move under the next click.
      if(rx){const k=norm(med().name)+"|"+norm(med().strength);if(k===filledFor)return;filledFor=k}
      if(rx&&autoDose!=null&&dose.value===autoDose){autoDose=null;hint(dose,"");setValue(dose,"")}
      if(rx?.fill())return;
      if(!dose||dose.value.trim()&&dose.value!==autoDose)return;
      const d=doseDefault(orders(),med().name,med().strength);
      if(!d){if(autoDose!=null&&dose.value===autoDose)setValue(dose,"");autoDose=null;return hint(dose,"")}
      autoDose=d.dose;if(dose.value!==d.dose)setValue(dose,d.dose);
      hint(dose,d.from==="history"?"Most common signed dose here for this medication ("+d.count+" orders). Check it for this patient.":"Starting point from the product form, not a recommended dose. Check it for this patient.");
    }
    dose?.addEventListener("input",e=>{if(e.isTrusted){autoDose=null;hint(dose,"");rx?.touch("dose")}else rx?.changed()});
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
    // Picking a drug from the search sets the strength by script, which fires "input" but not "change".
    let wait;if(rx)for(const n of ["name","strength"])f(n).addEventListener("input",()=>{clearTimeout(wait);wait=setTimeout(()=>{if(form.isConnected)fillDose()},300)});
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
  return {summary,openSetup,saveSetup,dxCodes,_test:{matchChoice,regimenDefault,tabletCount,productRoute,ENAVVI_ROUTES,ENAVVI_FREQUENCIES,ranked,doseDefault,dxText,dxCodes,withDuration,readInstructions,instructions}};
})();
