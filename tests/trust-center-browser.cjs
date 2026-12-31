const {chromium}=require('playwright'),assert=require('node:assert/strict');
(async()=>{
  const browser=await chromium.launch();
  try{
    for(const width of [320,390,1280]){
      const page=await browser.newPage({viewport:{width,height:860}});
      const origin='http://127.0.0.1:18834';
      const errors=[];
      page.on('pageerror',e=>errors.push(e.message));
      await page.goto(origin+'/trust');
      await page.getByText('Staff access',{exact:true}).click();
      assert.equal(await page.locator('details[open]').count(),1);
      await page.locator('[data-topic]').first().click();
      assert.equal(await page.locator('select').inputValue(),'Business Associate Agreement');
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      await page.getByLabel('Your name').fill('Example Reviewer');
      await page.getByLabel('Work email').fill('review@example.invalid');
      await page.getByLabel('Organization').fill('Example Clinic');
      let calls=0;
      await page.route('**/api/trust-request',route=>route.fulfill({json:{ok:++calls>1},status:calls===1?503:200}));
      await page.waitForFunction(()=>performance.now()>3200);
      await page.getByText('Send request',{exact:true}).click();
      await page.getByText(/could not confirm/).waitFor({timeout:5000});
      await page.getByText('Send request',{exact:true}).click();
      await page.getByText(/Request sent for review/).waitFor({timeout:5000});
      assert.equal(calls,2);assert.deepEqual(errors,[]);
      await page.close();
    }
  }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});