const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),vm=require("node:vm");
const src=fs.readFileSync(__dirname+"/../dist/workspace.html","utf8");
const grab=n=>{const i=src.indexOf("function "+n+"(");let d=0,j=src.indexOf("{",i);for(let k=j;k<src.length;k++){if(src[k]=="{")d++;else if(src[k]=="}"&&--d===0)return src.slice(i,k+1)}};
test("printed notes carry the patient on every page and Page X of Y",()=>{
  const els={};const h={fmtDate:d=>d,C:()=>({name:"Main clinic"}),document:{getElementById:id=>els[id]||null,createElement:()=>({remove(){delete els["print-page-box"]}}),head:{append(e){els[e.id]=e}}}};
  vm.createContext(h);["cssStr","printHeaderFor","printPageBox"].forEach(n=>vm.runInContext(grab(n),h));
  const page=h.printHeaderFor({name:'Ana "Q" Test',dob:"1990-01-02",id:"p9"},"Follow-up · 2026-12-25");
  assert.equal(page.left,'Ana "Q" Test · DOB 1990-01-02 · Record P9');
  h.printPageBox(page);const css=els["print-page-box"].textContent;
  assert.match(css,/@top-left\{content:"Ana \\"Q\\" Test · DOB 1990-01-02 · Record P9"/);
  assert.match(css,/@bottom-right\{content:"Page " counter\(page\) " of " counter\(pages\)/);
  assert.match(css,/Main clinic · EdgeClinical EHR · Confidential patient record/);
  h.printPageBox(null);assert.equal(els["print-page-box"],undefined);
  assert.equal(h.printHeaderFor(null),null);
});
test("note and chart printing pass the header; save notice and split headings are kept off the page",()=>{
  assert.match(src,/printContent\(noteDocument\(n,true\),printHeaderFor\(P\(n\.patient\)/);
  assert.match(src,/printContent\(parts,printHeaderFor\(p,/);
  assert.match(src,/@media print\{#edge-save-status\{display:none!important\}/);
  assert.match(src,/#print-root \.doc-wound-map,#print-root \.doc-signatures[^}]*break-inside:avoid/);
});
