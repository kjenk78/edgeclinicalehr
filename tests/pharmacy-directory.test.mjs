import test from "node:test";
import assert from "node:assert/strict";
import {createPharmacyDirectory,parseNppesPharmacies,parsePharmacySearch,normalizeSavedPharmacy,normalizeFavorites,pharmacyLabel} from "../lib/pharmacy-directory.mjs";
const staff={uid:"staff",kind:"staff"}, fixture={number:"1234567890",enumeration_type:"NPI-2",basic:{status:"A",organization_name:"Example Holdings"},other_names:[{code:"3",organization_name:"Example Pharmacy #23"}],taxonomies:[{code:"3336C0003X",desc:"Pharmacy, Community/Retail Pharmacy",primary:true}],addresses:[{address_purpose:"MAILING",country_code:"US",address_1:"PO Box 1",city:"NASHVILLE",state:"TN",postal_code:"37201"},{address_purpose:"LOCATION",country_code:"US",address_1:"23 Example Road",city:"NASHVILLE",state:"TN",postal_code:"372010123",telephone_number:"555-0100",fax_number:"555-0101"}]};
test("NPPES pharmacy results include DBA and actual locations, not mail or inactive/non-pharmacy records",()=>{
 const matches=parseNppesPharmacies({results:[fixture,fixture,{...fixture,number:"1234567891",basic:{status:"D"}},{...fixture,number:"1234567892",taxonomies:[{code:"207Q00000X",desc:"Family Medicine"}]}]},{state:"TN",city:"Nashville",zip:"37201"});
 assert.equal(matches.length,1);assert.equal(matches[0].name,"Example Pharmacy #23");assert.match(pharmacyLabel(matches[0]),/23 Example Road.*37201-0123/);assert.equal(matches[0].fax,"555-0101");assert.equal(matches[0].ncpdp,undefined);
 assert.deepEqual(parseNppesPharmacies({results:[fixture]},{state:"KY"}),[]);
});
test("search URL sends only explicit pharmacy and geographical terms; cache and validation",async()=>{
 let calls=0;const service=createPharmacyDirectory({fetchImpl:async u=>{calls++;assert.equal(u.origin,"https://npiregistry.cms.hhs.gov");assert.equal(u.searchParams.get("organization_name"),"Example*");assert.equal(u.searchParams.get("city"),"Nashville");assert.equal(u.searchParams.get("state"),"TN");assert.ok(!String(u).includes("SECRET"));return {ok:true,json:async()=>({results:[fixture],result_count:1})}}});
 const a=await service.search(staff,{query:"Example",location:"Nashville, TN",patient:"SECRET",clinic:"SECRET"});assert.equal(a.matches.length,1);assert.equal(a.networkVerified,false);
 assert.equal((await service.search(staff,{query:"Example",location:"Nashville, TN"})).cached,true);assert.equal(calls,1);
 await assert.rejects(service.search({},{}),{status:403});await assert.rejects(service.search(staff,{query:"a"}),{status:400});
 assert.deepEqual(parsePharmacySearch({query:"Example",location:"37201"}),{query:"Example",city:"",state:"",zip:"37201"});
});
test("fail closed when directory is unavailable; manual entries and favorites are bounded",async()=>{
 const service=createPharmacyDirectory({fetchImpl:async()=>({ok:false})});await assert.rejects(service.search(staff,{query:"Example"}),{status:503});
 assert.equal(normalizeSavedPharmacy("Local Pharmacy").source,"manual");assert.equal(normalizeSavedPharmacy(null),null);
 const p=parseNppesPharmacies({results:[fixture]})[0];assert.equal(normalizeFavorites([p]).length,1);
 assert.throws(()=>normalizeFavorites([p,p]),{status:400});assert.throws(()=>normalizeFavorites([{name:"Manual",source:"manual"}]),{status:400});assert.throws(()=>normalizeSavedPharmacy({name:"Fake",source:"NPPES",npi:"bad"}),{status:400});
 const clean=normalizeSavedPharmacy({...p,ncpdp:"do not infer",routingVerified:true});assert.ok(!Object.hasOwn(clean,"ncpdp"));assert.ok(!Object.hasOwn(clean,"routingVerified"));
});

process.env.EDGE_STORE="memory";process.env.EDGE_AUTH="mock";
const {store}=await import("../lib/store.mjs");
const {pharmacyPreferenceApi,saveRecords}=await import("../lib/api.mjs");
const row=(coll,item)=>({coll:"records",id:coll+"__"+item.id,fields:{coll,clinic:item.clinic||item.id,patient:coll==="patients"?item.id:"",data:JSON.stringify(item)}});
test("patient preference permission, scope, visibility, stale edits and clinic-admin favorites",async()=>{
 const c={id:"ph-c1",name:"Fictional Clinic"},other={id:"ph-c2",name:"Other Clinic"},p={id:"ph-p1",clinic:c.id,name:"Fictional Patient",portalAccess:{status:"Enabled"}},p2={...p,id:"ph-p2",clinic:other.id};
 await store.commit([row("clinics",c),row("clinics",other),row("patients",p),row("patients",p2)]);
 const admin={kind:"admin",uid:"admin"},pat={kind:"patient",uid:"pat",role:"Patient",clinic:c.id,recordId:p.id},sub={kind:"staff",role:"Subadministrator",uid:"sub",clinic:c.id},clinician={...sub,role:"Clinician"},ph=parseNppesPharmacies({results:[fixture]})[0];
 const selected=await pharmacyPreferenceApi(pat,"preferred",{patient:p.id,pharmacy:ph});assert.equal(selected.patient.preferredPharmacy.npi,ph.npi);
 await assert.rejects(pharmacyPreferenceApi(pat,"preferred",{patient:p2.id,pharmacy:ph}),{status:403});
 await assert.rejects(pharmacyPreferenceApi(clinician,"preferred",{patient:p2.id,pharmacy:ph}),{status:404});
 await saveRecords(admin,{upserts:[{coll:"patients",item:{...p,phone:"555-0100"}}]});
 const stored=JSON.parse((await store.get("records","patients__"+p.id)).data);assert.equal(stored.preferredPharmacy.npi,ph.npi);
 await assert.rejects(pharmacyPreferenceApi(pat,"favorite",{clinic:c.id,operation:"add",pharmacy:ph}),{status:403});
 await assert.rejects(pharmacyPreferenceApi(clinician,"favorite",{clinic:c.id,operation:"add",pharmacy:ph}),{status:403});
 await assert.rejects(pharmacyPreferenceApi(sub,"favorite",{clinic:other.id,operation:"add",pharmacy:ph}),{status:403});
 assert.equal((await pharmacyPreferenceApi(sub,"favorite",{clinic:c.id,operation:"add",pharmacy:ph})).clinic.pharmacyFavorites.length,1);
 let savedClinic=JSON.parse((await store.get("records","clinics__"+c.id)).data);
 await saveRecords(admin,{upserts:[{coll:"clinics",item:{...c,portalVisibility:{defaults:{pharmacy:false}}}}]});
 assert.equal(JSON.parse((await store.get("records","clinics__"+c.id)).data).pharmacyFavorites.length,1);
 await assert.rejects(pharmacyPreferenceApi(pat,"preferred",{patient:p.id,pharmacy:null}),{status:403});
 assert.equal((await pharmacyPreferenceApi(admin,"preferred",{patient:p.id,pharmacy:null})).patient.preferredPharmacy,null);
 assert.equal((await pharmacyPreferenceApi(sub,"favorite",{clinic:c.id,operation:"remove",pharmacy:ph})).clinic.pharmacyFavorites.length,0);
});
