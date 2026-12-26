(() => {
  "use strict";
  // Enhances only editable clinical controls; never inserts data into a locked note.
  const api=(action,body)=>window.EdgeAuth.api("/api/medication-intelligence/"+action,{method:"POST",body:JSON.stringify(body)});
  const modalSelector='form[data-form="medication"],form[data-form="rxorder"]';
  const reviewSelector=modalSelector+',form[data-form="medreview"],form[data-form="rxtransition"],form[data-form="stockrxorder"],form[data-form="stockdispense"]';
  const gridName=/^psyg_rxT_\d+_0$/;
  const states=new WeakMap(),panels=new WeakMap();
  let nextId=0,openInput=null;
  function element(tag,text,cls){const e=document.createElement(tag);if(text)e.textContent=text;if(cls)e.className=cls;return e}
  function enabled(){return !!window.EDGE_REAL&&!!window.EdgeAuth?.api&&typeof sessionBlocked==="function"&&!sessionBlocked()&&(canEdit()||typeof canDispense==="function"&&canDispense())}
  function eligible(input){return input instanceof HTMLInputElement&&!input.readOnly&&!input.disabled&&
    (input.name==="name"&&input.closest(modalSelector)||gridName.test(input.name)&&input.closest("#noteForm"))}
  const field=(f,name)=>f?.elements?.namedItem(name)?.value||"";
  const statusText=s=>({IN:"Generic ingredient",BN:"Brand name",PIN:"Precise ingredient",MIN:"Combination",SCD:"Generic product",SBD:"Brand product",GPCK:"Generic pack",BPCK:"Brand pack"}[s]||"Medication");
  const current=m=>["Active","On hold"].includes(m.status);
  function activeList(p,exclude=""){return (p?.medications||[]).filter(m=>current(m)&&m.id!==exclude&&m.name).map(m=>({name:m.name,strength:m.strength||"",status:m.status}))}
  function context(form){
    if(!enabled()||!form?.isConnected)return null;
    const action=form.dataset.form;
    let candidate=null,p=null,exclude="";
    if(action==="medication"||action==="rxorder"){
      p=P(field(form,"patient"));exclude=action==="medication"?field(form,"id"):"";
      if(action==="medication"&&!["Active","On hold"].includes(field(form,"status")))return null;
      candidate={name:field(form,"name").trim(),strength:field(form,"strength"),status:"Proposed"};
    }else if(action==="rxtransition"){
      if(field(form,"action")!=="sign")return null;
      const r=getRx(field(form,"id"));if(!r)return null;
      p=P(r.patient);candidate={name:r.name,strength:r.strength||"",status:"Proposed"};
      const chartAction=field(form,"chartAction");
      if(chartAction.startsWith("update:"))exclude=chartAction.slice(7);
      if(r.fulfillment==="stock"&&r.stockMed&&r.stockMed!=="new")exclude=r.stockMed;
    }else if(action==="stockrxorder"||action==="stockdispense"){
      const lot=stockLot(field(form,"lot")),item=lot&&stockItem(lot.item);
      p=P(action==="stockdispense"?noteDraft?.patient:field(form,"patient"));if(!item)return null;
      candidate={name:item.name,strength:item.strength||"",status:"Proposed"};
      exclude=field(form,"medication")==="new"?"":field(form,"medication");
    }else if(action==="medreview"){p=P(field(form,"patient"))}
    else if(form.id==="noteForm"){
      if(!noteDraft||locked(noteDraft))return null;
      p=P(noteDraft.patient);if(!p)return null;
      // Preserve active chart entries, and add individually entered new planned medications.
      // Do not silently assume that a planned hold/stop has already occurred.
      const medications=activeList(p);
      for(const input of form.querySelectorAll('input[name^="psyg_rxT_"]')){
        if(!gridName.test(input.name)||!input.value.trim()||input.readOnly)continue;
        const prefix=input.name.slice(0,-2),decision=field(form,prefix+"_action");
        if(["Discontinue","Hold","Not taking"].includes(decision))continue;
        medications.push({name:input.value.trim(),strength:"",status:"Proposed"});
      }
      return {medications,candidate:null};
    }
    if(!p||candidate&&!candidate.name)return null;
    return {medications:activeList(p,exclude),candidate};
  }
  function panelFor(form){
    let p=panels.get(form);if(p?.box.isConnected)return p;
    const target=form.id==="noteForm"?form.querySelector(".medication-management-grid")?.closest(".psy-grid-wrap"):form.querySelector(".modal-body");
    if(!target)return null;
    const box=element("section",null,"edge-med-review");box.setAttribute("aria-label","Medication safety review");
    const title=element("strong","Medication safety review");
    const status=element("p","Enter or review medications to run the limited pilot check.","muted");status.setAttribute("role","status");
    const result=element("div");const refresh=element("button","Refresh check","btn small");refresh.type="button";
    box.append(title,refresh,status,result);
    if(form.id==="noteForm")target.after(box);else target.append(box);
    p={box,status,result,seq:0,timer:null,key:""};panels.set(form,p);
    refresh.addEventListener("click",()=>scheduleReview(form,true));return p;
  }
  function scheduleReview(form,force=false){
    if(!enabled()||!form?.isConnected)return;
    const data=context(form),p=panelFor(form);
    if(!p)return;
    const key=JSON.stringify(data);
    if(!force&&key===p.key)return;
    p.key=key;clearTimeout(p.timer);const seq=++p.seq;
    p.result.replaceChildren();
    if(!data){p.status.textContent="Enter an active medication or select a medication review.";return}
    p.status.textContent="Checking local medication rules…";
    p.timer=setTimeout(async()=>{
      try{
        const r=await api("screen",data);
        if(seq!==p.seq||!p.box.isConnected||!enabled()||JSON.stringify(context(form))!==key)return;
        p.status.textContent=r.enabled?
          "Pilot only — draft, incomplete interaction library. Not a clearance. "+r.recognized+" of "+r.screened+" medication entries matched RxNorm. Independent medication review is required.":
          r.message||"Interaction screening is not enabled.";
        if(!r.enabled)return;
        for(const a of r.alerts){
          const item=element("div",null,"edge-med-alert");item.dataset.severity=a.severity;
          item.append(element("strong",(a.severity==="contraindicated"?"Labeled contraindication":a.severity==="major"?"Major risk":a.severity==="monitor"?"Dose or monitoring review":a.kind==="class-overlap"?"Same medication class":"Possible duplicate ingredient")+" · "+a.medications.join(" + ")));
          item.append(element("p",a.risk),element("p",a.review));
          if(a.source){const link=element("a","DailyMed prescribing information (§ "+a.section+")");link.href=a.source;link.target="_blank";link.rel="noopener noreferrer";item.append(link)}
          p.result.append(item);
        }
        if(!r.alerts.length)p.result.append(element("p","No matches in the limited draft rules. This does NOT mean the medications are safe together."));
        if(r.unresolved.length)p.result.append(element("p","Not automatically mapped — review manually: "+r.unresolved.map(x=>x.name).join("; "), "edge-med-unmapped"));
        p.result.append(element("small","RxNorm "+r.release+" · rules "+r.ruleVersion+" · "+r.ruleCount+" rule groups. Dose, timing, allergies, disease and patient-specific factors are not screened.","muted"));
      }catch{
        if(seq===p.seq&&p.box.isConnected){p.status.textContent="Medication safety check unavailable. Review interactions independently; no clearance was performed.";p.result.replaceChildren()}
      }
    },250);
  }
  function hide(input){
    const s=states.get(input);if(!s)return;
    clearTimeout(s.timer);s.seq++;s.list.hidden=true;s.list.replaceChildren();s.items=[];s.index=-1;
    input.setAttribute("aria-expanded","false");input.removeAttribute("aria-activedescendant");
    if(s.status.textContent==="Searching local RxNorm catalog…")s.status.hidden=true;
    if(openInput===input)openInput=null;
  }
  function setup(input){
    if(states.has(input))return states.get(input);
    const list=element("div",null,"edge-med-suggestions");list.id="edge-med-list-"+(++nextId);list.hidden=true;list.setAttribute("role","listbox");
    const status=element("small",null,"edge-med-search-status");status.setAttribute("role","status");status.hidden=true;
    // Place siblings inside the existing field/medication cell, avoiding global overlays.
    input.after(list,status);input.setAttribute("autocomplete","off");input.setAttribute("role","combobox");
    input.setAttribute("aria-autocomplete","list");input.setAttribute("aria-controls",list.id);input.setAttribute("aria-expanded","false");
    const s={list,status,seq:0,index:-1,items:[],timer:null};states.set(input,s);
    return s;
  }
  function choose(input,m){
    if(!enabled()||!eligible(input))return;
    const s=states.get(input);hide(input);
    input.value=m.name;
    // Leave clinical directions untouched. Only copy a single exact numeric product strength, if unambiguous.
    const strength=input.closest(modalSelector)?.elements.namedItem("strength");
    if(strength&&!strength.value&&["SCD","SBD"].includes(m.tty)&&m.ingredients.length===1){
      const amounts=[...m.name.matchAll(/\b\d+(?:\.\d+)?\s+(?:MG\/ML|MCG\/ML|MG|MCG|G|UNT|IU|%)(?=\s|$)/gi)];
      if(amounts.length===1){strength.value=amounts[0][0]+(m.form?" "+m.form:"");strength.dispatchEvent(new Event("input",{bubbles:true}))}
    }else if(strength&&!strength.value&&["SCD","SBD"].includes(m.tty)){
      // Combination product: copy every ingredient's amount, in the product's own order, or nothing.
      const each=m.name.replace(/\s*\[[^\]]+\]$/,"").split(" / ").map(x=>/\b(\d+(?:\.\d+)?\s+(?:MG|MCG|G|UNT))(?=\s|$)/i.exec(x)?.[1]);
      if(each.length===m.ingredients.length&&each.every(Boolean)){strength.value=each.join(" / ")+(m.form?" "+m.form:"");strength.dispatchEvent(new Event("input",{bubbles:true}))}
    }
    s.status.hidden=false;s.status.textContent="RxNorm "+m.rxcui+" · "+statusText(m.tty)+". Verify product and directions.";
    s.selecting=true;input.dispatchEvent(new Event("input",{bubbles:true}));input.dispatchEvent(new Event("change",{bubbles:true}));s.selecting=false;scheduleReview(input.closest("form"),true);input.focus();
  }
  function highlight(input,index){
    const s=states.get(input);s.index=index;
    for(const [i,el] of Array.from(s.list.children).entries())el.setAttribute("aria-selected",String(i===index));
    if(index>=0){input.setAttribute("aria-activedescendant",s.list.children[index].id);s.list.children[index].scrollIntoView({block:"nearest"})}
    else input.removeAttribute("aria-activedescendant");
  }
  function search(input){
    if(!enabled()||!eligible(input))return;
    const s=setup(input),q=input.value.trim();hide(input);s.status.hidden=false;
    if(q.length<2){s.status.textContent="Type at least 2 characters to search.";return}
    if(openInput&&openInput!==input)hide(openInput);
    openInput=input;s.status.textContent="Searching local RxNorm catalog…";const seq=++s.seq;
    s.timer=setTimeout(async()=>{
      try{
        const r=await api("search",{query:q});
        if(seq!==s.seq||input.value.trim()!==q||!input.isConnected||document.activeElement!==input||!enabled())return;
        s.items=r.matches;s.list.replaceChildren();
        for(const [i,m] of s.items.entries()){
          const option=element("div",null,"edge-med-option");option.id=s.list.id+"-"+i;option.setAttribute("role","option");option.setAttribute("aria-selected","false");
          option.append(element("strong",m.name),element("small",statusText(m.tty)+(m.approximate?" · spelling suggestion":"")+(m.form?" · "+m.form:"")));
          option.addEventListener("pointerdown",e=>e.preventDefault());option.addEventListener("click",()=>choose(input,m));s.list.append(option);
        }
        s.list.hidden=!s.items.length;input.setAttribute("aria-expanded",String(!!s.items.length));
        s.status.textContent=s.items.length?"Choose a catalog entry, or keep your typed medication.":"No catalog match. Manual medication entry is available.";
      }catch{
        if(seq===s.seq){s.status.textContent="Medication search unavailable. Enter the medication manually.";s.list.hidden=true}
      }
    },200);
  }
  document.addEventListener("focusin",e=>{if(enabled()&&eligible(e.target)){setup(e.target);if(e.target.value.trim().length>=2)search(e.target)}});
  document.addEventListener("focusout",e=>{if(states.has(e.target))hide(e.target)});
  document.addEventListener("input",e=>{
    const input=e.target;if(!enabled())return;
    if(eligible(input)&&!states.get(input)?.selecting)search(input);
    const form=input.closest?.("form");if(form&&(form.matches(reviewSelector)||form.id==="noteForm"&&gridName.test(input.name)))scheduleReview(form);
  });
  document.addEventListener("change",e=>{
    const form=e.target.closest?.("form");if(form&&(form.matches(reviewSelector)||form.id==="noteForm"&&/^psyg_rxT_/.test(e.target.name)))scheduleReview(form);
  });
  document.addEventListener("keydown",e=>{
    const input=e.target,s=states.get(input);if(!s||s.list.hidden||!s.items.length)return;
    if(e.key==="ArrowDown"||e.key==="ArrowUp"){e.preventDefault();highlight(input,(s.index+(e.key==="ArrowDown"?1:-1)+s.items.length)%s.items.length)}
    else if(e.key==="Enter"&&s.index>=0){e.preventDefault();e.stopImmediatePropagation();choose(input,s.items[s.index])}
    else if(e.key==="Escape"){e.preventDefault();e.stopImmediatePropagation();hide(input)}
  },true);
  // Modal contents and SOAP rows are rendered dynamically by the existing workspace.
  let pending=false;
  const observer=new MutationObserver(()=>{
    if(pending)return;pending=true;
    queueMicrotask(()=>{
      pending=false;if(!enabled())return;
      for(const form of document.querySelectorAll(reviewSelector))scheduleReview(form);
      const note=document.querySelector("#noteForm");if(note?.querySelector(".medication-management-grid"))scheduleReview(note);
    });
  });
  observer.observe(document.body,{childList:true,subtree:true});
})();
