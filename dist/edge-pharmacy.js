"use strict";
// This public directory assists selection; it does not verify or transmit an eRx.
window.EdgePharmacy=(()=>{
  const label=p=>typeof p==="string"?p:p?[p.name,[p.address1,p.address2].filter(Boolean).join(" "),[p.city,[p.state,p.zip].filter(Boolean).join(" ")].filter(Boolean).join(", ")].filter(Boolean).join(" · "):"";
  const manual=v=>String(v||"").trim()?{name:String(v).trim().slice(0,200),source:"manual"}:null;
  const key=p=>[p?.npi,p?.address1,p?.address2,p?.city,p?.state,p?.zip].map(v=>String(v||"").toLowerCase().trim()).join("|");
  function read(d){try{const p=JSON.parse(d.pharmacyDirectory||"null");return p?.source==="NPPES"&&label(p)===String(d.pharmacy||"").trim()?p:null}catch{return null}}
  const forms=new Set(["rxorder","patient","enavvirecord","portalmessage","pharmacy-preferred"]);
  const el=(tag,cls,txt)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(txt)e.textContent=txt;return e};
  const btn=(txt,click)=>{const b=el("button","ep-button",txt);b.type="button";b.addEventListener("click",click);return b};
  let serial=0;
  function mount(form){
    const input=form.querySelector('input[name="pharmacy"]');if(!input||input.dataset.pharmacyReady)return;
    if(typeof clinicId==="undefined"||!window.EDGE_REAL)return;
    input.dataset.pharmacyReady="1";input.autocomplete="off";input.maxLength=500;
    const type=form.dataset.form,scope=clinicId,portal=type==="portalmessage"||type==="pharmacy-preferred",pid=form.elements.patient?.value||(type==="patient"?form.elements.id?.value:""),orderId=(type==="rxorder"||type==="enavvirecord")?form.elements.id?.value:"";
    const order=orderId?getRx(orderId):null,patient=pid?P(pid):order?P(order.patient):null;
    const refillOf=form.elements.refillOf?.value,refilled=refillOf&&patient?.medications?.find(m=>m.id===refillOf),prior=refilled&&typeof refillSource==="function"?refillSource(patient,refilled).pharmacyDirectory:getRx(form.elements.carryFrom?.value||"")?.pharmacyDirectory||null;
    let selected=order?.pharmacyDirectory||(!order?(prior&&label(prior)===input.value?prior:patient?.preferredPharmacy):null);
    if(selected?.source!=="NPPES"||label(selected)!==input.value)selected=null;
    const hidden=el("input");hidden.type="hidden";hidden.name="pharmacyDirectory";hidden.value=selected?JSON.stringify(selected):"";form.append(hidden);
    const section=el("div","ep-directory span"),loc=el("input","ep-location"),filter=el("label","ep-filter"),status=el("div","ep-status"),results=el("div","ep-results"),meta=el("div","ep-meta"),fav=el("div","ep-favorites");
    const id="ep-results-"+(++serial);results.id=id;results.setAttribute("role","listbox");results.hidden=true;
    status.setAttribute("role","status");input.setAttribute("role","combobox");input.setAttribute("aria-autocomplete","list");input.setAttribute("aria-controls",id);input.setAttribute("aria-expanded","false");
    loc.type="text";loc.maxLength=80;loc.autocomplete="off";loc.placeholder="City, state or ZIP";filter.append(el("span","","Narrow by location"),loc);
    section.append(filter,status,results,meta,fav);
    (input.closest("label")||input).after(section);
    if(type==="rxorder"){const l=el("label","check ep-preference"),c=el("input");c.type="checkbox";c.name="savePreferredPharmacy";l.append(c,document.createTextNode(" Also save as the patient’s preferred pharmacy"));section.append(l)}
    const note=el("div","ep-note",type==="enavvirecord"?"Record the exact pharmacy used in eNavvi. Directory selection does not verify e-prescribing routing.":"CMS pharmacy directory • You may enter a pharmacy manually. Directory selection does not verify e-prescribing eligibility or routing.");
    section.append(note);
    let timer,seq=0,items=[],active=-1,busy=false;
    const live=()=>form.isConnected&&clinicId===scope;
    function clear(){seq++;clearTimeout(timer);items=[];active=-1;results.replaceChildren();results.hidden=true;input.setAttribute("aria-expanded","false");input.removeAttribute("aria-activedescendant")}
    function showMeta(){meta.replaceChildren();if(selected){meta.append(el("div","",["NPI "+selected.npi,selected.phone?"Phone "+selected.phone:"",selected.fax?"Fax "+selected.fax:"",selected.classification].filter(Boolean).join(" · ")))}
      if(!portal&&selected&&(role==="Administrator"||role==="Subadministrator")){
        const existing=(C()?.pharmacyFavorites||[]).some(p=>key(p)===key(selected));
        meta.append(btn(existing?"Remove from clinic favorites":"Add to clinic favorites",async()=>{
          if(busy||!live())return;busy=true;const p=selected;
          try{await EdgeSync.flushConfirmed();if(!live())return;const res=await EdgeAuth.api("/api/pharmacy/favorite",{method:"POST",body:JSON.stringify({clinic:scope,operation:existing?"remove":"add",pharmacy:p})});if(!live())return;EdgeSync.accept("clinics",res.clinic);renderFav();showMeta();toast(existing?"Removed from clinic favorites.":"Added to clinic favorites.")}
          catch(e){if(live())status.textContent=e.message||"Favorite could not be saved."}finally{busy=false}
        }))
      }
    }
    function choose(p){clear();selected=p;input.value=label(p);hidden.value=JSON.stringify(p);status.textContent="Directory pharmacy selected.";showMeta()}
    function renderFav(){fav.replaceChildren();if(portal)return;const list=C()?.pharmacyFavorites||[];if(!list.length)return;const f=el("label","ep-filter"),sel=el("select","ep-location");const first=el("option","","Choose a clinic favorite");first.value="";sel.append(first);list.forEach((p,i)=>{const o=el("option","",label(p));o.value=String(i);sel.append(o)});sel.addEventListener("change",()=>{if(sel.value!=="")choose(list[Number(sel.value)]);sel.value=""});f.append(el("span","","Clinic favorites"),sel);fav.append(f)}
    function highlight(i){active=i;[...results.children].forEach((x,j)=>x.setAttribute("aria-selected",String(j===i)));if(i>=0){const b=results.children[i];input.setAttribute("aria-activedescendant",b.id);b.scrollIntoView({block:"nearest"})}}
    function display(data){items=data.matches||[];results.replaceChildren();active=-1;status.textContent=items.length?(data.limited?"Showing directory matches; narrow by location for more specific results.":"Choose the correct pharmacy location."):"No matches. Try another name or location, or enter manually.";
      items.forEach((p,i)=>{const b=btn("",()=>choose(p));b.className="ep-result";b.id=id+"-"+i;b.setAttribute("role","option");b.setAttribute("aria-selected","false");b.append(el("strong","",p.name),el("span","",[p.address1,p.address2,p.city,p.state,p.zip].filter(Boolean).join(", ")),el("small","",[p.phone?"Phone "+p.phone:"",p.fax?"Fax "+p.fax:"","NPI "+p.npi,p.classification].filter(Boolean).join(" · ")));b.addEventListener("pointerdown",e=>e.preventDefault());results.append(b)});
      results.hidden=!items.length;input.setAttribute("aria-expanded",String(!!items.length))
    }
    function search(){clear();const q=input.value.trim(),location=loc.value.trim(),n=seq;if(q.length<3){status.textContent="Type at least 3 characters to search.";return}if(q.length>80){status.textContent="Enter a shorter pharmacy name to search, or keep the manual entry.";return}
      status.textContent="Searching pharmacy directory…";timer=setTimeout(async()=>{try{const data=await EdgeAuth.api("/api/pharmacy/search",{method:"POST",body:JSON.stringify({query:q,location})});if(live()&&n===seq)display(data)}catch(e){if(live()&&n===seq)status.textContent=e.message||"Directory unavailable. Enter manually."}},400)
    }
    input.addEventListener("input",()=>{selected=null;hidden.value="";showMeta();search()});loc.addEventListener("input",()=>{if(selected){status.textContent="Edit the pharmacy name to search another location.";return}search()});
    input.addEventListener("keydown",e=>{if(!items.length)return;if(e.key==="ArrowDown"||e.key==="ArrowUp"){e.preventDefault();highlight(e.key==="ArrowDown"?(active+1)%items.length:(active<=0?items.length-1:active-1))}else if(e.key==="Enter"&&active>=0){e.preventDefault();choose(items[active])}else if(e.key==="Escape"){e.preventDefault();e.stopPropagation();clear()}});
    renderFav();showMeta();status.textContent=selected?"Directory pharmacy selected.":"Type at least 3 characters to search.";
  }
  function scan(){document.querySelectorAll("form[data-form]").forEach(f=>{if(forms.has(f.dataset.form))mount(f)})}
  new MutationObserver(scan).observe(document.documentElement,{childList:true,subtree:true});
  document.addEventListener("DOMContentLoaded",scan);
  function portalPanel(p){return panel("Preferred pharmacy","Used as the default when the clinic prepares a prescription.","",'<div class="panel-body"><p>'+esc(label(p.preferredPharmacy)||"No preferred pharmacy on file.")+'</p><button class="btn small" type="button" onclick="EdgePharmacy.openPreferred()">Update preferred pharmacy</button></div>')}
  function openPreferred(){const p=portalFeaturePatient("pharmacy");if(!p)return;modal("Update preferred pharmacy",'<div class="form-grid">'+field("Preferred pharmacy (optional)","pharmacy","text",label(p.preferredPharmacy),"","span")+hid("patient",p.id)+'</div>',"pharmacy-preferred","Save preferred pharmacy")}
  document.addEventListener("submit",async e=>{const f=e.target;if(f.dataset?.form!=="pharmacy-preferred")return;e.preventDefault();e.stopImmediatePropagation();if(f.dataset.saving)return;const d=Object.fromEntries(new FormData(f)),p=portalFeaturePatient("pharmacy"),scope=clinicId;if(!p||p.id!==d.patient)return;f.dataset.saving="1";try{await EdgeSync.flushConfirmed();if(!f.isConnected||scope!==clinicId)return;const result=await EdgeAuth.api("/api/pharmacy/preferred",{method:"POST",body:JSON.stringify({patient:p.id,pharmacy:read(d)||manual(d.pharmacy)})});if(scope!==clinicId)return;EdgeSync.accept("patients",result.patient);if(f.isConnected){close();render();toast("Preferred pharmacy saved.")}}catch(e){toast(e.message||"Unable to save preferred pharmacy.")}finally{delete f.dataset.saving}},true);
  return {label,manual,read,portalPanel,openPreferred};
})();
