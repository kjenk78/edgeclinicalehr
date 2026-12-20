import {test} from "node:test";
import assert from "node:assert/strict";
process.env.EDGE_STORE="memory";process.env.EDGE_AUTH="mock";
const {shipmentNdc,validPackageNdc}=await import("../lib/ndc-lookup.mjs");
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
