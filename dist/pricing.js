"use strict";
// Mobile menu for the pricing page.
const menu=document.querySelector(".mobile-menu"),nav=document.getElementById("top-navigation");
menu.addEventListener("click",()=>{const open=nav.classList.toggle("open");menu.setAttribute("aria-expanded",String(open));menu.setAttribute("aria-label",open?"Close navigation":"Open navigation")});
