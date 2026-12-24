// Run with node tests/limb-map.browser.mjs using Chromium or set EDGE_BROWSER.
import {readFileSync,writeFileSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {execFileSync} from 'node:child_process';
import assert from 'node:assert/strict';
const source=readFileSync(new URL('../dist/workspace.html',import.meta.url),'utf8');
const start=source.indexOf('// Canonical 130'),end=source.indexOf('{const baseNoteDocument=noteDocument;no',start);
assert.ok(start>0&&end>start);
const html="<meta charset=\"UTF-8\"><style>body{margin:0;display:flex}body>div{width:260px}svg{width:260px;display:block}.wm-art{fill:none;stroke:#7b8894;stroke-width:1.3}.wm-lbl{fill:#5d6b78;stroke:none;font-size:11px}</style><body><script>let esc=s=>s;"+source.slice(start,end)+String.raw`const $=q=>document.querySelector(q),icon=()=>"",btn=()=>"",uid=()=>String(Math.random()),toast=()=>{},noteDraft={},canEdit=()=>true,page="composer",locked=()=>false,render=()=>{},close=()=>{},clone=structuredClone,captured=()=>{},modal=()=>{};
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
document.title="PASS "+assertions
}catch(e){document.title="FAIL "+e.message}</script>`;
const folder=mkdtempSync(join(tmpdir(),'edge-limb-test-'));
try{
 const file=join(folder,'map.html');
 writeFileSync(file,html);
 const dom=execFileSync(process.env.EDGE_BROWSER||'chromium',['--headless=new','--disable-gpu','--no-first-run','--disable-background-networking','--user-data-dir='+join(folder,'profile'),'--window-size=1100,950','--dump-dom',pathToFileURL(file).href],{encoding:'utf8',timeout:30000});
 const title=dom.match(/<title>([^<]*)/i)?.[1];
 assert.equal(title,'PASS 89');
 console.log(title);
}finally{rmSync(folder,{recursive:true,force:true,maxRetries:5});}
