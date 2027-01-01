"use strict";
// The clinic's color theme on pages outside the staff workspace: clinic sign-in links, booking, patient forms,
// questionnaires, video visits and bills. The server names the theme once it knows the clinic. Without one, a page keeps
// its standard blue. Screen only; error, success and safety colors never change. The values match edge-themes.js (tested).
window.ClinicColors=(()=>{
// dark, primary, page, tint, pale, outline, line
const T={
 teal:["#0b4549","#0b7177","#dbeaea","#eaf5f5","#d9eeee","#598488","#b4c8c9"],
 evergreen:["#1c4032","#2b6a4d","#e0eae4","#edf5f0","#dfeee5","#68847d","#bbc8c4"],
 indigo:["#2a2f63","#4650a8","#e5e6f3","#f0f1fa","#e4e6f6","#727a9d","#c0c3d3"],
 plum:["#472a52","#7a4390","#ece5ef","#f6f0f8","#eee2f3","#857694","#c8c1cf"],
 graphite:["#2b333a","#46596a","#e4e7ea","#eff1f3","#e2e6ea","#727e86","#c0c5c9"],
 sandstone:["#44352b","#76503a","#ede7e2","#f6f1ec","#eee4da","#867d79","#c9c4c3"],
 ocean:["#123a7a","#1d5fc4","#e6ebf3","#eef3fa","#dfe9f8","#6380a7","#b9c6d7"],
 olive:["#3a401f","#5d6a23","#e9eae3","#f2f3ea","#e6e9d5","#78816a","#c2c6bc"],
 rosewood:["#552a3c","#924262","#ede8ea","#f6f0f2","#f0e1e7","#8e7886","#ccc2c9"],
 midnight:["#15172b","#5146b8","#e7e7ee","#f0f0f7","#e4e2f4","#7a7aa5","#c3c3d6"],
 contrast:["#000000","#00478f","#e6e9ec","#eef1f4","#d6e4f2","#1f2a33","#767676"]
};
const on='html[data-clinic-colors]',css='@media screen{'+on+'{--teal:var(--cc-primary);--brand:var(--cc-primary);--bg:var(--cc-page);--line:var(--cc-line)}'+on+','+on+' body{background:var(--cc-page)}'+on+' body>header{background:var(--cc-dark);color:#fff}'+
on+' .card,'+on+' .signin-card,'+on+' main>section{border-color:var(--cc-outline)}'+
on+' :is(input,select,textarea):not([type=checkbox],[type=radio]),'+on+' :is(.slot,.choice,.day,canvas){border-color:var(--cc-outline)}'+on+' :is(.day,.slot).sel{border-color:var(--cc-primary)}'+on+' .choice:is(:hover,:focus-visible){background:var(--cc-tint)}'+on+' .pill.done{background:var(--cc-pale);color:var(--cc-dark)}'+on+' .ok{color:var(--cc-dark)}'+
on+' :is(.ins-card,.vit-card,.callout):not(.ins-done,.vit-done){background:var(--cc-tint);border-color:var(--cc-line)}'+on+' .day.sel small{color:#fff}'+
on+' .signin-side{background:var(--cc-dark);color:#fff}'+on+' .signin-side :is(h2,p,.signin-safe){color:#fff}'+on+' .signin-side .signin-brand .ec-word small{color:#fff!important}'+on+' .signin-side .brand-symbol{background:#0000004d}'+
on+' .signin-side[data-light]{background:var(--cc-pale)}'+on+' .signin-side[data-light] :is(h2,p,.signin-safe,.signin-brand,.ec-word,.ec-word *){color:var(--cc-dark)}'+on+' .signin-side[data-light] .signin-brand .ec-word small{color:var(--cc-dark)!important}'+on+' .signin-side[data-light] .brand-symbol{background:var(--cc-dark)}'+
on+' :is(.signin-form h1,.signin-clinic-name){color:var(--cc-dark)}'+on+' .signin :is(.signin-reset button,.signin-more a){color:var(--cc-primary)}'+on+' .signin .button.primary{background:var(--cc-primary);border-color:var(--cc-primary);color:#fff}'+on+' .signin-form input:is([type=email],[type=password]){color:var(--cc-dark)}'+
on+'[data-clinic-colors] .screening button:not(.secondary){background:var(--cc-primary);border-color:var(--cc-primary);color:#fff}'+on+' .screening button.secondary,'+on+' .screening #tools button{background:#fff;border-color:var(--cc-primary);color:var(--cc-primary)}'+on+' .screening a{color:var(--cc-primary)}'+on+' .screening :is(input[type=radio],input[type=checkbox]){accent-color:var(--cc-primary)}'+on+' .screening .screen-choice-option:has(input:checked){background:var(--cc-tint);border-color:var(--cc-primary)}'+'}';
document.head.insertAdjacentHTML("beforeend",'<style id="clinic-colors">'+css+'</style>');
function use(theme){const r=document.documentElement,t=Object.hasOwn(T,theme||"")?T[theme]:null;if(!t){delete r.dataset.clinicColors;return}["dark","primary","page","tint","pale","outline","line"].forEach((k,i)=>r.style.setProperty("--cc-"+k,t[i]));r.dataset.clinicColors=theme}
return {use,themes:T};
})();
