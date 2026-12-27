import {test} from "node:test";
import assert from "node:assert/strict";
import {validateIdentityClaims,checkIdentityAccount,checkWorkforceMfa} from "../lib/identity.mjs";
test("verified-token claim validation and revoked/disabled account cutoffs",()=>{
 const now=100000,claims={sub:"fixture",aud:"fake-project",iss:"https://securetoken.google.com/fake-project",exp:now+600,iat:now-10,auth_time:now-100,email:"example@example.invalid",firebase:{sign_in_second_factor:"totp"}};
 const who=validateIdentityClaims(claims,"fake-project",now);
 assert.equal(who.secondFactor,"totp");
 for(const change of [{exp:undefined},{exp:now},{iat:undefined},{auth_time:undefined},{sub:""},{aud:"wrong"},{auth_time:now+301}])assert.throws(()=>validateIdentityClaims({...claims,...change},"fake-project",now));
 const acct={localId:who.uid,email:who.email,validSince:String(now-100)};
 assert.doesNotThrow(()=>checkIdentityAccount(who,acct));
 for(const change of [{disabled:true},{validSince:String(now-99)},{email:"different@example.invalid"},{localId:"other"}])assert.throws(()=>checkIdentityAccount(who,{...acct,...change}));
 assert.doesNotThrow(()=>checkWorkforceMfa("staff",who,{EDGE_REQUIRE_WORKFORCE_MFA:"true"}));
 assert.throws(()=>checkWorkforceMfa("admin",{...who,secondFactor:""},{EDGE_REQUIRE_WORKFORCE_MFA:"true"}),{status:403});
 assert.doesNotThrow(()=>checkWorkforceMfa("patient",{...who,secondFactor:""},{EDGE_REQUIRE_WORKFORCE_MFA:"true"}));
 assert.doesNotThrow(()=>checkWorkforceMfa("staff",{...who,secondFactor:""},{}));
});
