import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {extname} from 'node:path';
import {chromium,webkit} from 'playwright';

// Two production origins, real frontend files, and a synthetic auth/database.
const website='https://miseenprice.co.uk', app='https://app.miseenprice.co.uk';
const draftKey='mep-calculator-draft-v1', account='calculator-test-account', email='chef@example.invalid';
const mime={'.js':'application/javascript','.mjs':'application/javascript','.css':'text/css','.html':'text/html','.jpg':'image/jpeg','.png':'image/png','.svg':'image/svg+xml','.webmanifest':'application/manifest+json'};
for (const engine of (process.argv.includes('--chromium') ? [chromium] : [chromium,webkit])) for (const scenario of ['priced','cost-only','burger']) {
  const costOnly=scenario==='cost-only', burger=scenario==='burger';
  const name=burger?'Cheeseburger (example)':'Soup for Friday';
  const packPrice=burger?18.50:8, menuPrice=burger?9.50:costOnly?0:5;
  const browser=await engine.launch(engine===chromium && process.env.MEP_TEST_CHROMIUM ? {executablePath:process.env.MEP_TEST_CHROMIUM} : {});
  try {
    const errors=[];
    async function createPhoneContext(){
      const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,serviceWorkers:'block'});
      context.on('page',page=>page.on('pageerror',error=>errors.push(error.message)));
      await context.route('**/*',async route=>{
        const url=new URL(route.request().url());
        if (url.origin!==website && url.origin!==app) return route.abort();
        if (url.pathname==='/vendor/supabase/supabase.js') return route.fulfill({contentType:'application/javascript',body:'window.supabase={createClient:()=>window.__testClient};'});
        const root=url.origin===website?'marketing/':'';
        const file=url.pathname==='/'?'index.html':extname(url.pathname)?url.pathname.slice(1):url.pathname.slice(1)+'.html';
        try {await route.fulfill({contentType:mime[extname(file)]||'application/octet-stream',body:await readFile(root+file)});}
        catch {await route.fulfill({status:404});}
      });
      await context.addInitScript(({app,account,email})=>{
        if (location.origin!==app) return;
        const isConfirmation=new URL(location.href).searchParams.has('simulate-email-confirmation');
        let started=false;
        const authListeners=[];
        const user={id:account,email,identities:[{id:'identity-one'}]};
        window.__writes=[];
        window.__signupOptions=[];
        window.__confirmationResends=[];
        window.__testClient={
          auth:{
            getSession:async()=>({data:{session:isConfirmation?{user}:null}}),
            onAuthStateChange(callback){authListeners.push(callback);},
            async signInWithPassword({email:address,password}){
              if(window.__testOfflineSignIn)throw new Error('Synthetic connection loss');
              if(address!==email || password!=='test-password'){
                return {error:{code:'invalid_credentials',message:'Invalid login credentials'}};
              }
              if(!window.__testEmailConfirmed)return {error:{code:'email_not_confirmed',message:'Email not confirmed'}};
              authListeners.forEach(callback=>callback('SIGNED_IN',{user}));
              return {error:null};
            },
            resend(request){
              window.__confirmationResends.push(request);
              return new Promise(resolve=>{window.__finishConfirmationResend=error=>resolve({error});});
            },
            signUp:async({email:address,options})=>{
              window.__signupOptions.push(options);
              return {data:{user:address===email?user:{id:'obfuscated',identities:[]},session:null},error:null};
            },
          },
          rpc:async name=>{
            if(name==='menu_margin_start_cardless_trial'){started=true;return {data:new Date(Date.now()+86400000).toISOString(),error:null};}
            return {data:({menu_margin_billing_enabled:true,menu_margin_has_paid_access:started})[name]??null,error:null};
          },
          from(table){
            let write;
            const query={select(){return query;},eq(){return query;},order(){return query;},range(){return query;},abortSignal(){return query;},
              upsert(value){write=value;return query;},then(resolve){
                if(write){window.__writes.push({table,...write});return Promise.resolve(resolve({data:[{id:write.id,updated_at:write.updated_at}],error:null}));}
                return Promise.resolve(resolve({data:[],count:0,error:null}));
              }};
            return query;
          }
        };
        window.__testAnalytics=[];
        window.addEventListener('DOMContentLoaded',()=>{
          window.mmAnalyticsTrack=name=>window.__testAnalytics.push(name);
          window.mmTrackFirstUse=(name,id)=>window.__testAnalytics.push([name,id]);
        });
      },{app,account,email});
      return context;
    }
    const context=await createPhoneContext();
    if(scenario==='priced'){
      const phone=await context.newPage();
      await phone.goto(app+'/?intent=trial');
      const field=phone.locator('#mmEmail'),password=phone.locator('#mmPassword');
      const resend=phone.getByRole('button',{name:'Resend confirmation email'});
      const resendStatus=phone.locator('#mmResendConfirmationStatus');
      assert.equal(await resend.isHidden(),true);
      await field.fill(email);await password.fill('unmatched-password');
      await phone.evaluate(()=>{window.__testOfflineSignIn=true;});
      await phone.locator('#mmSignIn').click();
      await phone.getByText('Could not sign in right now. Check your connection and try again.',{exact:true}).waitFor();
      assert.equal(await phone.locator('#mmSignIn').isEnabled(),true,'Sign in must be available for a retry');
      assert.equal(await resend.isHidden(),true,'Network error does not arm a resend');
      await phone.evaluate(()=>{window.__testOfflineSignIn=false;});
      await phone.locator('#mmSignIn').click();
      await phone.getByText('Invalid login credentials',{exact:true}).waitFor();
      assert.equal(await resend.isHidden(),true,'Invalid sign-in does not arm a resend');
      await field.fill('existing@example.invalid');await password.fill('test-password');
      // Advance the synthetic clock after signup without delaying the test.
      await phone.evaluate(()=>{window.realNow=Date.now;Date.now=()=>window.realNow()-61000;});
      await phone.locator('#mmSignUp').click();
      await resend.waitFor();
      assert.equal(await resend.isDisabled(),true);
      assert.match(await resend.textContent(),/in [0-9]+s/);
      assert.equal(await phone.locator('#mmSignUp').isHidden(),true);
      assert.equal(await password.getAttribute('autocomplete'),'current-password');
      await password.press('Enter');
      await phone.getByText('Invalid login credentials',{exact:true}).waitFor();
      assert.equal(await phone.evaluate(()=>__signupOptions.length),1,'Enter signs in without submitting another signup');
      await phone.evaluate(()=>{Date.now=window.realNow;});
      assert.deepEqual(await phone.evaluate(()=>__confirmationResends),[],'Pending signup never automatically resends');
      await field.fill(email);
      assert.equal(await phone.locator('#mmSignUp').isVisible(),true,'A typo can be corrected');
      assert.equal(await resend.isHidden(),true,'Editing the address revokes the prior offer');
      await phone.locator('#mmSignIn').click();
      await resend.waitFor();
      assert.deepEqual(await phone.evaluate(()=>__confirmationResends),[],'An email_not_confirmed error never automatically resends');
      await resend.click();
      assert.equal(await phone.getByRole('button',{name:'Requesting email…'}).isDisabled(),true);
      await phone.locator('#mmResendConfirmation').evaluate(button=>button.dispatchEvent(new MouseEvent('click')));
      assert.deepEqual(await phone.evaluate(()=>__confirmationResends),[{type:'signup',email,options:{emailRedirectTo:app+'/'}}]);
      await phone.evaluate(()=>__finishConfirmationResend({code:'user_not_found',message:'Account detail must not be shown'}));
      await resendStatus.getByText(/If this address needs confirmation/).waitFor();
      assert.equal(await resend.isDisabled(),true);
      let timer=await phone.evaluate(()=>sessionStorage.getItem('menumargin-confirmation-resend-until'));
      assert.match(timer,/^\d+$/,'Only a numerical cooldown is persisted');
      await phone.reload();
      await field.fill(email);await password.fill('test-password');
      await phone.locator('#mmSignIn').click();
      await resend.waitFor();
      assert.equal(await resend.isDisabled(),true,'Cooldown survives reload in the same tab');
      assert.deepEqual(await phone.evaluate(()=>__confirmationResends),[]);
      assert.equal(await phone.evaluate(()=>sessionStorage.getItem('menumargin-confirmation-resend-until')),timer);
      await phone.evaluate(()=>{const getNow=Date.now;Date.now=()=>getNow()+61000;});
      await phone.waitForFunction(()=>!document.getElementById('mmResendConfirmation').disabled);
      await resend.click();
      await phone.evaluate(()=>__finishConfirmationResend({code:'over_email_send_rate_limit',status:429,message:'Provider detail'}));
      await resendStatus.getByText(/Too many email requests right now/).waitFor();
      assert.equal(await resend.isDisabled(),true);
      await phone.evaluate(()=>{const getNow=Date.now;Date.now=()=>getNow()+61000;});
      await phone.waitForFunction(()=>!document.getElementById('mmResendConfirmation').disabled);
      await resend.click();
      await phone.evaluate(()=>__finishConfirmationResend({status:503,message:'Provider detail'}));
      await resendStatus.getByText(/Could not request a confirmation email/).waitFor();
      assert.doesNotMatch(await resendStatus.textContent(),/Provider detail/);
      await phone.evaluate(()=>{__testClient.auth.signUp=async()=>{throw Error('Simulated outage');};});
      await phone.locator('#mmSignUp').click();
      await phone.locator('#mmAuthMessage').filter({hasText:/Could not finish creating/}).waitFor();
      assert.equal(await phone.locator('#mmSignUp').isEnabled(),true);
      assert.equal(await phone.evaluate(()=>__writes.length),0);
      assert.equal(await phone.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
      await phone.close();
    }
    const site=await context.newPage();
    for (const path of ['/', '/one-recipe-demo', '/free-recipe-costing-calculator']) {
      await site.goto(website+path);
      const cta=site.getByRole('link',{name:'Take this dish into my free trial'});
      await cta.waitFor();
      assert.match(await cta.getAttribute('href'),/intent=trial$/);
      assert.match(await site.locator('#demo-trial-terms').textContent(),/14 days free.*No card or automatic charge.*£9.99/);
      const resultBox=await site.locator('.demo-results').boundingBox();
      const ctaBox=await cta.boundingBox();
      const copyBox=await site.locator('#copyDemoRecipe').boundingBox();
      assert.ok(resultBox&&ctaBox&&copyBox&&resultBox.y+resultBox.height<=ctaBox.y&&ctaBox.y+ctaBox.height<=copyBox.y,
        'The trial action follows the results and is above the free copy option');
      assert.ok(ctaBox.height>=44&&ctaBox.x>=0&&ctaBox.x+ctaBox.width<=390,
        'The primary action fits a phone-sized screen and has a comfortable tap target');
    }
    if(burger){
      await site.goto(website+'/free-recipe-costing-calculator?example=burger&example=burger#try-recipe');
      assert.equal(await site.locator('#recipeName').inputValue(),'Roast tomato soup');
      await site.goto(website+'/food-truck-menu-costing');
      await site.getByRole('link',{name:'Try the burger example',exact:true}).click();
      await site.locator('#burgerExampleStatus').waitFor();
      assert.equal(await site.locator('#recipeName').inputValue(),name);
      assert.equal(await site.locator('#portionCost').textContent(),'£2.80');
      assert.equal(await site.locator('#gpPercent').textContent(),'70.5%');
      await site.locator('.demo-ingredient').first().getByLabel('Pack price (£)',{exact:true}).fill('18.50');
      assert.equal(await site.locator('#portionCost').textContent(),'£3.00');
      assert.equal(await site.locator('#gpPercent').textContent(),'68.4%');
      assert.equal(await site.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
    }else{
      await site.locator('#recipeName').fill(name);
    }
    if(costOnly){
      await site.locator('#sellPrice').fill('');
      assert.equal(await site.locator('#portionCost').textContent(),'£0.52');
      assert.equal(await site.locator('#gpPercent').textContent(),'—');
      assert.equal(await site.locator('#demoError').textContent(),'');
      await site.locator('#demoPriceHint').waitFor();
    }
    await site.evaluate(()=>Object.defineProperty(navigator,'clipboard',{configurable:true,value:undefined}));
    await site.getByRole('button',{name:'Copy my recipe details'}).click();
    assert.match(await site.locator('#recipeCopyText').inputValue(),costOnly?/Soup for Friday[\s\S]*Selling price per portion ex VAT: Not entered/:burger?/Cheeseburger \(example\)/:/Soup for Friday/);
    // Hold the app's handoff script until we verify the calculator keeps the dish
    // pending. Releasing the request models a slow first load on mobile.
    let releaseStartup, markStartupHeld;
    const startupGate = new Promise(resolve => { releaseStartup = resolve; });
    const startupHeld = new Promise(resolve => { markStartupHeld = resolve; });
    if (burger) {
      await context.route(app + '/js/calculator-draft.js*', async route => {
        markStartupHeld();
        await startupGate;
        await route.fallback();
      }, {times:1});
    }
    const pending=context.waitForEvent('page');
    await site.locator('#carryDish').click();
    if (burger) {
      try {
        await Promise.race([
          startupHeld,
          new Promise((_, reject) => {
            const timer = setTimeout(() => reject(new Error('App handoff script did not load')), 10000);
            timer.unref();
          })
        ]);
        await site.getByText('Keep this calculator open until the app receives your dish.').waitFor();
        assert.equal(await site.locator('#portionCost').textContent(), '£3.00');
      } finally {
        releaseStartup();
      }
    }
    const signup=await pending;
    const handoff=site.getByText(/Your dish is in the app tab/);
    await handoff.waitFor();
    assert.match(await handoff.textContent(), /opens in another browser, come back to the app tab and sign in/);
    await signup.locator('#dishReceipt').waitFor({state:'visible'});
    await site.locator('#sellPrice').fill('12.78');
    assert.match(await site.locator('#dishTransferStatus').textContent(),/changed the dish/);
    assert.match(await site.locator('#carryDish').textContent(),/Send updated dish/);
    assert.ok(!signup.url().includes('Soup')&&!signup.url().includes('burger'));
    await signup.reload();
    const source=signup.locator('#mmSignupSourceField');
    assert.equal(await source.evaluate(el=>el.open),false,'The optional question stays collapsed on the trial entry page');
    const submitBox=await signup.locator('#mmSignUp').boundingBox();
    const sourceBox=await source.boundingBox();
    assert.ok(submitBox&&sourceBox&&submitBox.y<sourceBox.y,'The signup action is above the optional question on mobile');
    await signup.locator('#mmEmail').fill('existing@example.invalid');
    await signup.locator('#mmPassword').fill('test-password');
    await signup.locator('#mmSignUp').click();
    const notice=signup.getByRole('status').filter({hasText:'Check your inbox for the Mise en Price confirmation link'});
    await notice.waitFor();
    assert.match(await notice.textContent(),/Spam or Junk.*After confirming, return here and sign in.*start your free trial/);
    const noticeBox=await notice.boundingBox();
    assert.ok(noticeBox&&noticeBox.y+noticeBox.height<submitBox.y,'Confirmation guidance sits above the form on a phone');
    assert.equal(await signup.evaluate(k=>localStorage.getItem(k+'::user:obfuscated'),draftKey),null);
    assert.equal(await signup.evaluate(()=>Object.hasOwn(__signupOptions[0],'data')),false,'Signup can skip attribution');
    await source.locator('summary').click();
    await signup.locator('#mmSignupSource').selectOption({label:'Search engine'});
    await signup.locator('#mmEmail').fill(email);
    await signup.locator('#mmSignUp').click();
    const instruction=signup.locator('#mmAuthMessage');
    await instruction.filter({hasText:/If the link opens in a different browser, come back to this browser and sign in with the same email and password/}).waitFor();
    assert.match(await instruction.textContent(),/Spam or Junk.*Start your trial here to review your dish.*up to 24 hours/);
    assert.deepEqual(await signup.evaluate(()=>__signupOptions[1].data),{signup_source:'Search engine'});
    assert.equal(await signup.evaluate(k=>sessionStorage.getItem(k),draftKey),null);
    // The original app tab is gone, as it can be when returning from Mail.
    await signup.close();
    const other=await context.newPage();
    await other.goto(app);
    await other.evaluate(()=>mmEnterApp({id:'unrelated-account',email:'other@example.invalid'}));
    await other.locator('#mmStartTrial').click();
    await other.waitForFunction(()=>document.body.classList.contains('mm-authenticated'));
    assert.equal(await other.locator('#calculatorDraftPanel').isHidden(),true);
    assert.equal(await other.locator('#recipeName').inputValue(),'');
    await other.close();
    const confirmed=await context.newPage();
    const confirmationUrl=app+'/?simulate-email-confirmation';
    if(costOnly){
      // An email app opens a different browser with its own storage. It has
      // the confirmed account, but the dish never follows the email link.
      const mailContext=await createPhoneContext();
      const mail=await mailContext.newPage();
      await mail.goto(confirmationUrl);
      await mail.locator('#mmStartTrial').waitFor();
      assert.equal(await mail.evaluate(k=>localStorage.getItem(k),draftKey+'::user:'+account),null);
      assert.equal(await mail.locator('#calculatorDraftPanel').isHidden(),true);
      assert.equal(await mail.evaluate(()=>__writes.length),0);
      await mailContext.close();
      // Return to the browser that kept the draft, in a new tab.
      await confirmed.goto(app);
      // Model the auth server now accepting the confirmed account.
      await confirmed.evaluate(()=>{window.__testEmailConfirmed=true;});
      await confirmed.locator('#mmEmail').fill(email);
      await confirmed.locator('#mmPassword').fill('test-password');
      await confirmed.locator('#mmSignIn').click();
    }else{
      await confirmed.goto(confirmationUrl);
    }
    await confirmed.locator('#mmStartTrial').waitFor();
    assert.equal(await confirmed.locator('#calculatorDraftPanel').isHidden(),true);
    assert.equal(await confirmed.evaluate(()=>__writes.length),0);
    await confirmed.locator('#mmStartTrial').click();
    const review=confirmed.locator('#reviewCalculatorDraft');
    await review.waitFor();
    await confirmed.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    assert.equal(await confirmed.locator('#firstUseGuide').isHidden(),true,'A carried dish must not compete with a second onboarding prompt');
    assert.equal(await confirmed.locator('#firstUseSample').isHidden(),true,'A carried dish takes precedence over the sample');
    await review.click();
    await confirmed.locator('#firstUseGuide').waitFor();
    if(!costOnly)await confirmed.waitForFunction(()=>document.getElementById('firstUseNextAction').textContent==='Save recipe');
    assert.equal(await confirmed.locator('#firstUseSample').isHidden(),true,'The example stays out of the way while reviewing the real dish');
    assert.equal(await confirmed.locator('#recipeName').inputValue(),name);
    assert.equal(Number(await confirmed.locator('#sellingPrice').inputValue()),menuPrice);
    assert.equal(await confirmed.evaluate(()=>__writes.filter(row=>row.table==='recipes').length),0,'Loading a recipe never saves it automatically');
    assert.equal(await confirmed.locator('#ingredients tr').count(),burger?6:3);
    assert.equal(await confirmed.locator('#ingredients .price').first().inputValue(),String(packPrice));
    assert.equal(await confirmed.evaluate(()=>recipeData().ingredients[0].priceLinkMode),'manual');
    assert.equal(await confirmed.locator('#calculatorDraftPanel').isHidden(),true);
    assert.equal(await confirmed.evaluate(k=>localStorage.getItem(k),draftKey+'::user:'+account),null);
    await confirmed.locator(costOnly?'#saveRecipe':'#firstUseNextAction').click();
    await confirmed.waitForFunction(n=>__writes.some(row=>row.table==='recipes' && row.name===n),name);
    const saved=await confirmed.evaluate(()=>__writes.find(row=>row.table==='recipes'));
    assert.equal(saved.user_id,account);
    assert.equal(saved.recipe_data.ingredients[0].price,packPrice);
    assert.equal(saved.recipe_data.sellingPrice,menuPrice);
    assert.deepEqual(await confirmed.evaluate(()=>__testAnalytics),['trial_started',['first_recipe_saved',account]]);
    assert.deepEqual(errors,[]);
    console.log(engine.name()+': '+(burger?'editable burger preset and changed pack price':costOnly?'cost-only calculator, confirmation in a different browser, return and sign in':'priced calculator, confirmation in a new tab')+', trial activation and explicit first recipe save passed');
  } finally {await browser.close();}
}

// Run the separate consent and attribution fixture in the same CI step.
await import('./calculator-campaign.browser.mjs');
