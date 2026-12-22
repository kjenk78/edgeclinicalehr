import {test} from "node:test";
import assert from "node:assert/strict";
import {routingPreflight,profiles} from "../lib/clearinghouse-preflight.mjs";
const claim={clinicId:"fictional",kind:"professional",coverage:{payerId:"internal"}};
const config={vendor:"availity",transport:"sftp",environment:"test",clinicId:"fictional",submitterId:"TEST",routes:[{internalPayerId:"internal",externalPayerId:"TEST",transaction:"837P",enrollmentVerified:true}]};
test("Availity test route is configurable but never transmittable",()=>{const r=routingPreflight(claim,config);assert.equal(r.configurationReady,true);assert.equal(r.transmittable,false);assert.equal(r.version,"005010X222A1");assert.equal(profiles.availity.outbox,"SendFiles")});
test("Inovalon API profile",()=>assert.equal(routingPreflight(claim,{...config,vendor:"inovalon",transport:"api"}).configurationReady,true));
test("reject cross clinic, production, unknown vendor and unverified enrollment",()=>{for(const change of [{clinicId:"other"},{environment:"production"},{vendor:"unknown"},{routes:[]},{routes:[{...config.routes[0],enrollmentVerified:false}]}])assert.equal(routingPreflight(claim,{...config,...change}).configurationReady,false)});
test("institutional route cannot reuse professional enrollment",()=>assert.equal(routingPreflight({...claim,kind:"institutional"},config).configurationReady,false));
