// Real login UX, mocked Google Identity Platform REST responses. No actual
// credential, MFA secret, second-factor code or external Google request.
const assert=require("node:assert/strict"),{chromium}=require("playwright");
process.env.EDGE_STORE="memory";process.env.EDGE_AUTH="mock";process.env.PORT="18983";process.env.OWNER_EMAIL="mfa-owner@example.invalid";
const base="http://localhost:18983",email="mfa-test@example.invalid";
(async()=>{
 await import("../server.mjs");
 const browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),args:["--no-sandbox"]});
 try{
  const page=await browser.newPage(),calls=[];let enrolled=false;
  await page.route("**/api/config",r=>r.fulfill({contentType:"application/json",body:JSON.stringify({mock:false,apiKey:"fictional",workforceMfaEnrollment:true,workforceMfaRequired:false})}));
  await page.route("https://identitytoolkit.googleapis.com/**",r=>{
    const url=new URL(r.request().url()),b=r.request().postDataJSON();calls.push(url.pathname);
    let result;
    if(url.pathname.endsWith("accounts:signInWithPassword"))result=enrolled?{mfaPendingCredential:"FICTIONAL_PENDING",mfaInfo:[{mfaEnrollmentId:"fixture",displayName:"Fixture authenticator",totpInfo:{}}]}:{idToken:"FICTIONAL_FIRST_FACTOR",refreshToken:"FICTIONAL_FIRST_REFRESH",expiresIn:"3600"};
    else if(url.pathname.endsWith("accounts:lookup"))result={users:[{emailVerified:true}]};
    else if(url.pathname.endsWith("mfaEnrollment:start")){assert.equal(b.idToken,"FICTIONAL_FIRST_FACTOR");result={totpSessionInfo:{sharedSecretKey:"FICTIONALKEYONLY",sessionInfo:"FICTIONAL_ENROLLMENT",verificationCodeLength:6}};}
    else if(url.pathname.endsWith("mfaEnrollment:finalize")){assert.deepEqual(b.totpVerificationInfo,{sessionInfo:"FICTIONAL_ENROLLMENT",verificationCode:"123456"});enrolled=true;result={idToken:"FICTIONAL_ENROLLED",refreshToken:"FICTIONAL_ENROLLED_REFRESH"};}
    else if(url.pathname.endsWith("mfaSignIn:finalize")){assert.deepEqual(b,{mfaPendingCredential:"FICTIONAL_PENDING",mfaEnrollmentId:"fixture",totpVerificationInfo:{verificationCode:"654321"}});result={idToken:"mock:"+email,refreshToken:"FICTIONAL_AUTH_REFRESH"};}
    else throw Error("Unexpected identity route "+url.pathname);
    return r.fulfill({contentType:"application/json",body:JSON.stringify(result)});
  });
  await page.route(base+"/app",r=>r.fulfill({contentType:"text/html",body:"<h1>Fictional signed-in workspace</h1>"}));
  await page.goto(base+"/#staff-login");
  await page.locator("#staff-email").fill(email);await page.locator("#staff-password").fill("Fictional-password-123");
  await page.locator("#staff-enroll-mfa").check();await page.locator("#staff-login").click();
  const modal=page.locator("dialog").filter({has:page.getByRole("heading",{name:"Set up an authenticator app"})});
  await modal.waitFor();await modal.getByText("FICTIONALKEYONLY").waitFor();assert.equal(await page.evaluate(()=>sessionStorage.getItem("edge-session")),null);
  await modal.locator("input").fill("123456");await modal.getByRole("button",{name:"Enroll authenticator"}).click();
  await page.getByText(/Authenticator enrolled. Sign in again/).waitFor();
  assert.equal(await page.evaluate(()=>sessionStorage.getItem("edge-session")),null);
  await page.locator("#staff-enroll-mfa").uncheck();await page.locator("#staff-login").click();
  const challenge=page.locator("dialog").filter({has:page.getByRole("heading",{name:"Two-step verification"})});await challenge.waitFor();
  await challenge.locator("input").fill("654321");await challenge.getByRole("button",{name:"Verify"}).click();
  await page.getByRole("heading",{name:"Fictional signed-in workspace"}).waitFor();
  const session=await page.evaluate(()=>sessionStorage.getItem("edge-session"));
  assert.ok(session.includes("FICTIONAL_AUTH_REFRESH"));assert.doesNotMatch(session,/PENDING|ENROLLMENT|FIRST_FACTOR|123456|654321|FICTIONALKEYONLY/);
  assert.ok(calls.some(x=>x.endsWith("mfaSignIn:finalize")));
  console.log("Workforce authenticator enrollment and login challenge browser regression passed.");
 }finally{await browser.close();}
 process.exit(0);
})().catch(e=>{console.error(e);process.exit(1)});
