// Non-PHI credential test only. An actual Labcorp-issued test environment is
// required; no production calls, no orders, and no patient results.
const endpoints=Object.freeze({sandbox:"https://auth-stage.dev.aperture.labcorp.com/oauth2/token",certification:"https://auth-certification.dev.aperture.labcorp.com/oauth2/token"});
const env=process.env.EDGE_LABCORP_TEST_ENV,client=process.env.EDGE_LABCORP_TEST_CLIENT_ID,secret=process.env.EDGE_LABCORP_TEST_CLIENT_SECRET;
if(!Object.hasOwn(endpoints,env)||process.env.EDGE_LABCORP_TEST_CONFIRMED!=="1"||!client||!secret){
 console.error("Configure a confirmed Labcorp sandbox or certification client and secret before testing. No request sent.");process.exitCode=2;
}else{
 try{
  const response=await fetch(endpoints[env],{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded",Accept:"application/json"},body:new URLSearchParams({grant_type:"client_credentials",client_id:client,client_secret:secret}),redirect:"error",signal:AbortSignal.timeout(20000)});
  if(!response.ok)throw Error("HTTP "+response.status);
  const data=await response.json();if(typeof data.access_token!=="string"||!data.access_token||String(data.token_type).toLowerCase()!=="bearer"||!Number.isFinite(Number(data.expires_in))||Number(data.expires_in)<=0)throw Error("Malformed token response");
  console.log("Labcorp "+env+" credential exchange succeeded; API entitlements and interface certification are not verified.");
 }catch{console.error("Labcorp test credential exchange failed. Check issued environment and access; no token or credential displayed.");process.exitCode=1;}
}
