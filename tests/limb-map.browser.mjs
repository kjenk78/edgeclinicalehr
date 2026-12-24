// Run with node tests/limb-map.browser.mjs using Chromium or set EDGE_BROWSER.
import {readFileSync,writeFileSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {execFileSync} from 'node:child_process';
import assert from 'node:assert/strict';
const source=readFileSync(new URL('../dist/workspace.html',import.meta.url),'utf8');
const start=source.indexOf('// Canonical 130'),end=source.indexOf('window.PN_SKIN_EXTRA=',start);
assert.ok(start>0&&end>start);
const html="<meta charset=\"UTF-8\"><style>body{margin:0;display:flex}body>div{width:260px}svg{width:260px;display:block}.wm-art{fill:none;stroke:#7b8894;stroke-width:1.3}.wm-lbl{fill:#5d6b78;stroke:none;font-size:11px}</style><body><script>let esc=s=>s,noteDocument=()=>'<article></article>';"+source.slice(start,end)+String.raw`const $=q=>document.querySelector(q),icon=()=>"",btn=()=>"",uid=()=>String(Math.random()),toast=()=>{},noteDraft={},canEdit=()=>true,page="composer",locked=n=>!!n.signed,render=()=>{},close=()=>{},clone=structuredClone,captured=()=>{},modal=()=>{};
let assertions=0;function check(ok,msg){if(!ok)throw Error(msg);assertions++}
try{
for(let v of Object.keys(limbViews)){
 let b=document.createElement("div");b.innerHTML=woundSvg([],v,{interactive:true});document.body.append(b);
 let svg=b.firstChild;
 for(let panel of svg.querySelectorAll("[data-side]")){
 let side=panel.dataset.side;
 for(let path of panel.querySelectorAll("[data-part]")){
 let box=path.getBBox(),p=new DOMPoint(box.x+box.width*.5,box.y+box.height*(path.dataset.part==="base"?.7:.79)).matrixTransform(path.getScreenCTM());
 let hit=document.elementFromPoint(p.x,p.y),name=limbLocation(v,hit,p.x,p.y);
 check(hit===path&&name.startsWith(side),v+side+path.dataset.part+name);
 }
 }
 for(let [x,y,label] of ({palmar:[[80,176,"thenar"],[27,176,"hypothenar"],[86,58,"index"],[175,60,"index"]],dorsalHand:[[69,41,"nail"],[144,83,"little"]],plantar:[[61,244,"heel"],[31,161,"lateral"],[161,41,"great"]],dorsalFoot:[[31,36,"nail"],[196,151,"midfoot"]]}[v])){
 let node=document.elementFromPoint(b.offsetLeft+x,y),name=limbLocation(v,node,b.offsetLeft+x,y);check(name.includes(label)&&name.startsWith(x<130?"Right":"Left"),v+x+" "+name)
}
check(!limbLocation(v,document.elementFromPoint(b.offsetLeft+130,20),0,0),"gap");
}
document.body.style.display="block";document.body.innerHTML='<section id="wmRoot"></section>';

woundWork=[];woundView="palmar";woundRender();
function mark(x,y,width){
 const svg=$("#wmSvg");svg.style.width=width+"px";
 let p=new DOMPoint(x,y).matrixTransform(svg.getScreenCTM());
 document.elementFromPoint(p.x,p.y).dispatchEvent(new MouseEvent("click",{clientX:p.x,clientY:p.y,bubbles:true}));
}
mark(130,40,220);check(!woundWork.length,"blank");
mark(86,62,220);check(woundWork[0].loc.startsWith("Right index finger"),"finger");
let field=$('[data-wf="loc"]');field.value="specific site";field.dispatchEvent(new Event("input"));
$('[data-wview="plantar"]').click();mark(199,239,300);
check(woundWork[1].loc.startsWith("Left plantar heel"),"heel");
saveWoundMap();woundMapOpen();check(woundWork[0].loc==="specific site","override");
check(woundDocSection(noteDraft).match(/class="wm-mk/g).length===2,"print");
noteDraft.wounds=[{view:"hands",loc:"right palm",x:35,y:100}];woundMapOpen();mark(90,127,230);
check(woundWork.length===1&&$(".wm-mk circle").getAttribute("cx")==="35","legacy");
let accept=false;
window.confirm=()=>accept;
const remove=i=>$('[data-wremove="'+i+'"]').click();
check(document.querySelectorAll('[data-wremove]').length===1,"legacy control");
remove(0);check(woundWork.length===1,"cancel");
accept=true;remove(0);check(!woundWork.length&&woundView==="palmar","remove prior mark");
mark(86,62,220);mark(175,60,220);
$('[data-wview="plantar"]').click();mark(199,239,300);
const selected=woundWork[2];remove(0);
check(woundWork.length===2&&woundSel===1&&woundWork[1]===selected,"remove across views");
check($(".wm-mk text").textContent==="2","marker renumber");
saveWoundMap();woundMapOpen();remove(0);
check(woundWork.length===1&&woundText({wounds:woundWork}).includes("Wound #1"),"remove after reopen");
saveWoundMap();noteDraft.signed=true;
for(const print of [true,false]){
 const doc=noteDocument(noteDraft,print);
 check(doc.includes('wm-mk')&&!/Remove|data-wremove|<button|data-wi=/.test(doc),"signed and print");
}
check(!woundText(noteDraft).includes("Remove"),"plain text");
noteDraft.signed=false;woundMapOpen();noteDraft.signed=true;remove(0);check(woundWork.length===1,"locked");
noteDraft.signed=false;remove(0);saveWoundMap();
check(!noteDraft.wounds&&!woundText(noteDraft)&&!noteDocument(noteDraft,true).includes('wm-mk'),"last removal");
for(const [view,sites] of Object.entries({
 figure:[[50,88,"Right chest"],[78,88,"Left chest"],[65,120,"Midline lower abdomen"],[30,96,"Right anterior upper arm"],[103,127,"Left anterior forearm"],[21,162,"Right palm"],[50,180,"Right anterior thigh"],[80,201,"Left anterior knee"],[51,226,"Right shin"],[182,89,"Left scapular region"],[209,125,"Right lower back"],[195,144,"Midline sacral region"],[210,154,"Right buttock"],[181,225,"Left calf"],[211,275,"Right heel"]],
 cranial:[[65,60,"Midline frontal scalp"],[48,92,"Right forehead"],[83,109,"Left eyebrow"],[45,121,"Right periorbital region"],[65,144,"Midline nose"],[90,148,"Left cheek"],[13,132,"Right ear"],[65,166,"Midline lip region"],[65,186,"Midline chin"],[82,222,"Left anterior neck"],[174,80,"Left parietal scalp"],[218,146,"Right occipital scalp"],[195,227,"Midline posterior neck"],[246,137,"Right ear, posterior"]]
})){
 woundWork=[];woundView=view;woundSel=-1;woundRender();
 mark(130,100,255);check(!woundWork.length,view+" blank space");
 for(const [x,y,label] of sites){
   woundWork=[];woundSel=-1;woundRender();mark(x,y,260);
   check(woundWork[0]?.loc===label,label+" got "+woundWork[0]?.loc);
 }
 const doc=noteDocument({wounds:woundWork,signed:true},true);
 check(doc.includes("wm-mk")&&!doc.includes("data-wremove"),view+" print");
}
for(const view of ["body","head"]){
 noteDraft.wounds=[{view,x:65,y:90,loc:"prior site"}];woundMapOpen();mark(47,130,260);
 check(woundWork.length===1&&woundWork[0].loc==="prior site","legacy "+view);
 remove(0);check(woundView===priorMaps[view],"return to current "+view);
}
document.title="PASS "+assertions
}catch(e){document.title="FAIL "+e.message}</script>`;
const folder=mkdtempSync(join(tmpdir(),'edge-limb-test-'));
try{
 const file=join(folder,'map.html');
 writeFileSync(file,html);
 const dom=execFileSync(process.env.EDGE_BROWSER||'chromium',['--headless=new','--disable-gpu','--no-first-run','--disable-background-networking','--user-data-dir='+join(folder,'profile'),'--window-size=1100,950','--dump-dom',pathToFileURL(file).href],{encoding:'utf8',timeout:30000});
 const title=dom.match(/<title>([^<]*)/i)?.[1];
 assert.equal(title,'PASS 137');
 console.log(title);
}finally{rmSync(folder,{recursive:true,force:true,maxRetries:5});}
