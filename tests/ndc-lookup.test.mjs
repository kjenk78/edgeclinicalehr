import {test} from "node:test";
import assert from "node:assert/strict";
process.env.EDGE_STORE="memory";process.env.EDGE_AUTH="mock";
const {searchProducts,shipmentNdc,validPackageNdc,packageNdcForms}=await import("../lib/ndc-lookup.mjs");
test("exact hyphenated package NDC lookup prepopulates shipment details and rejects nonmatching packages",async()=>{
 const ndc="01234-5678-9",product={generic_name:"Fictional generic",brand_name:"Fictional brand",dosage_form:"TABLET",active_ingredients:[{name:"Fictional ingredient",strength:"test strength"}],labeler_name:"Test manufacturer",dea_schedule:"CIV",packaging:[{package_ndc:ndc,description:"Example package"}]};
 const got=await shipmentNdc(ndc,async u=>{assert.equal(u.origin,"https://api.fda.gov");assert.equal(u.searchParams.get("search"),'packaging.package_ndc:"'+ndc+'"');return {ok:true,json:async()=>({results:[product,{...product,packaging:[{package_ndc:"99999-9999-9"}]},{...product,marketing_category:"COMPOUNDED"}]})}});
 assert.equal(got.matches.length,1);assert.equal(got.matches[0].ndc,ndc);assert.equal(got.matches[0].schedule,"CIV");assert.equal(got.matches[0].strength,"Fictional ingredient test strength");
 assert.equal(validPackageNdc("01234567890"),false);assert.equal(validPackageNdc("12345-12345-67"),false);
 await assert.rejects(shipmentNdc("wrong",()=>{throw Error("no request allowed")}),{status:400});
});
test("missing or unavailable FDA response supports manual entry",async()=>{
 assert.deepEqual((await shipmentNdc("1234-5678-90",async()=>({status:404}))).matches,[]);
 await assert.rejects(shipmentNdc("1234-5678-90",async()=>{throw Error("offline")}),{status:503});
});
test("an NDC typed with or without hyphens finds the same package, and an ambiguous one is not guessed",async()=>{
 assert.deepEqual(packageNdcForms("1234567890"),["1234-5678-90","12345-678-90","12345-6789-0"]);
 assert.deepEqual(packageNdcForms("01234567890"),["1234-5678-90"]);assert.deepEqual(packageNdcForms("01234-5678-90"),["1234-5678-90"]);
 assert.deepEqual(packageNdcForms("12345067890"),["12345-678-90"]);assert.deepEqual(packageNdcForms("12345678900"),["12345-6789-0"]);
 for(const bad of ["","12345","123456789012","12345678911",null,'1234-5678-90" OR x'])assert.deepEqual(packageNdcForms(bad),[]);
 const fda=(...listed)=>async u=>{const n=/"(.+)"/.exec(u.searchParams.get("search"))[1];return listed.includes(n)?{ok:true,json:async()=>({results:[{generic_name:"Fictional generic",dosage_form:"TABLET",active_ingredients:[{name:"FICTIONAL SALT",strength:"37.5 mg/1"}],packaging:[{package_ndc:n}]}]})}:{status:404}};
 const one=await shipmentNdc("1234567890",fda("12345-678-90"));assert.equal(one.matches.length,1);assert.equal(one.matches[0].ndc,"12345-678-90");assert.equal(one.matches[0].strength,"37.5 mg tablet");
 const two=await shipmentNdc("1234567890",fda("1234-5678-90","12345-6789-0"));assert.equal(two.matches.length,2);assert.match(two.message,/hyphens/);
});
test("a combination product keeps each ingredient with its own strength and its release form",async()=>{
 const got=await shipmentNdc("12345-678-90",async()=>({ok:true,json:async()=>({results:[{generic_name:"A and B",dosage_form:"CAPSULE, EXTENDED RELEASE",active_ingredients:[{name:"A",strength:"15 mg/1"},{name:"B",strength:"92 mg/1"}],packaging:[{package_ndc:"12345-678-90"}]}]})}));
 assert.equal(got.matches[0].strength,"A 15 mg; B 92 mg capsule, extended release");
});
test("a medication name search asks FDA for the name only, narrows by strength and maker here, and is remembered briefly",async()=>{
 const x=(name,strength,maker,ndc,o={})=>({generic_name:name,brand_name:name,dosage_form:"TABLET",labeler_name:maker,dea_schedule:"CIV",active_ingredients:[{name,strength:strength+" mg/1"}],packaging:[{package_ndc:ndc,description:"100 TABLET in 1 BOTTLE"}],...o});
 let calls=0;const get=async u=>{calls++;assert.equal(u.origin,"https://api.fda.gov");assert.equal(u.searchParams.get("search"),"(generic_name:fictamine* brand_name:fictamine*)");return {ok:true,json:async()=>({results:[x("Fictamine","37.5","Beta Labs","12345-678-90"),x("Fictamine","15","Alpha Labs","12345-677-90"),x("Fictamine and Other","37.5","Alpha Labs","12345-676-90"),x("Fictamine","37.5","Alpha Labs","bad"),x("Fictamine","37.5","Mixer","12345-675-90",{marketing_category:"COMPOUNDED"}),x("Fictamine","37.5","Alpha Labs","12345-674-90",{packaging:[{package_ndc:"12345-674-90",sample:true}]})]})}};
 const ndcs=async q=>(await searchProducts(q,get,1000)).matches.map(m=>m.ndc);
 assert.deepEqual(await ndcs("Fictamine"),["12345-677-90","12345-678-90","12345-676-90"]);assert.deepEqual(await ndcs("Fictamine 37.5"),["12345-678-90","12345-676-90"]);assert.deepEqual(await ndcs("fictamine 37.5 mg tab beta"),["12345-678-90"]);assert.deepEqual(await ndcs("fictamine 7.5"),[]);assert.equal(calls,1);
 const one=(await searchProducts("Fictamine 15",get,1000)).matches[0];assert.equal(one.strength,"15 mg tablet");assert.equal(one.schedule,"CIV");
 await searchProducts("Fictamine",get,1000+600_001);assert.equal(calls,2);
 for(const bad of ["","ab","12.5",null])await assert.rejects(searchProducts(bad,get),{status:400});
 assert.deepEqual((await searchProducts("nothinghere",async()=>({status:404}))).matches,[]);
 await assert.rejects(searchProducts("offlinedrug",async()=>{throw Error("offline")}),{status:503});await assert.rejects(searchProducts("offlinedrug",async()=>({status:500})),{status:503});
});
