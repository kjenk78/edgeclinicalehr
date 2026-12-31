"use strict";
// Feature filters. Every feature is in the page, so it reads in full without this script.
const filters=[...document.querySelectorAll("[data-area]")],groups=[...document.querySelectorAll("[data-group]")];
function show(area){
  if(!filters.some(f=>f.dataset.area===area))area="all";
  filters.forEach(f=>{const on=f.dataset.area===area;f.classList.toggle("active",on);f.setAttribute("aria-pressed",String(on))});
  groups.forEach(g=>{g.hidden=area!=="all"&&g.dataset.group!==area});
}
filters.forEach(f=>f.addEventListener("click",()=>{show(f.dataset.area);history.replaceState(null,"",f.dataset.area==="all"?"/features":"/features#"+f.dataset.area)}));
const fromHash=()=>{if(location.hash.length>1)show(location.hash.slice(1))};
addEventListener("hashchange",fromHash);fromHash();
