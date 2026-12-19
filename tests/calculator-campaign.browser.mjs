import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {extname} from 'node:path';
import {chromium,webkit} from 'playwright';

// Two production origins, real frontend files, and a synthetic auth/database.
const website='https://miseenprice.co.uk', app='https://app.miseenprice.co.uk';
const alternateWebsite='https://www.miseenprice.co.uk';
const campaignKey='mep-calculator-campaign-v1';
const school=['school_food_people','referral','school_chef_costing_2027','school_chef_costing'];
const newPartners=[
  ['bar_magazine','email','sharing_plate','bar_sharing_plate'],
  ['norwich_bid','referral','norwich_food_week_2027','norwich_food_week'],
  ['new_anglia_growth_hub','referral','hospitality_matters_2027','suffolk_hospitality_workshop'],
  ['nmtf','referral','young_traders_costing','nmtf_young_traders'],
];
const cases=[{tags:school,costOnly:false},{tags:school,costOnly:true},...newPartners.map(tags=>({tags,costOnly:false}))];
const events = page => page.evaluate(() => (window.dataLayer || []).map(a=>Array.from(a)).filter(a=>a[0]==='event'));
const draftKey='mep-calculator-draft-v1', account='calculator-test-account', email='chef@example.invalid';
const mime={'.js':'application/javascript','.mjs':'application/javascript','.css':'text/css','.html':'text/html','.jpg':'image/jpeg','.png':'image/png','.svg':'image/svg+xml','.webmanifest':'application/manifest+json'};
for (const engine of (process.argv.includes('--chromium') ? [chromium] : [chromium,webkit])) for (const {tags,costOnly} of cases) {
  const [partner,medium,campaign,label]=tags;
  const taggedPath='/free-recipe-costing-calculator?utm_source='+partner+'&utm_medium='+medium+'&utm_campaign='+campaign+'&utm_content=ignore_me';
  const browser=await engine.launch(engine===chromium && process.env.MEP_TEST_CHROMIUM ? {executablePath:process.env.MEP_TEST_CHROMIUM} : {});
  try {
    const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,serviceWorkers:'block'});
    const errors=[];
    context.on('page',page=>page.on('pageerror',error=>errors.push(error.message)));
    await context.route('**/*',async route=>{
      const url=new URL(route.request().url());
      if (url.origin==='https://www.googletagmanager.com') return route.fulfill({contentType:'application/javascript',body:''});
      if (url.origin!==website && url.origin!==alternateWebsite && url.origin!==app) return route.abort();
      if (url.pathname==='/vendor/supabase/supabase.js') return route.fulfill({contentType:'application/javascript',body:'window.supabase={createClient:()=>window.__testClient};'});
      const root=url.origin===app?'':'marketing/';
      const file=url.pathname==='/'?'index.html':extname(url.pathname)?url.pathname.slice(1):url.pathname.slice(1)+'.html';
      try {await route.fulfill({contentType:mime[extname(file)]||'application/octet-stream',body:await readFile(root+file)});}
      catch {await route.fulfill({status:404});}
    });
    await context.addInitScript(({app,account,email})=>{
      if (location.origin!==app) return;
      const isConfirmation=new URL(location.href).searchParams.has('simulate-email-confirmation');
      let started=false;
      const user={id:account,email,identities:[{id:'identity-one'}]};
      window.__writes=[];
      window.__signupOptions=[];
      window.__testClient={
        auth:{
          getSession:async()=>({data:{session:isConfirmation?{user}:null}}),
          onAuthStateChange(){},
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
    },{app,account,email});
    const site=await context.newPage();
    for (const path of ['/', '/one-recipe-demo', taggedPath]) {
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
    assert.equal(await site.evaluate(()=>mepCalculatorCampaign()),null,'No attribution before website consent');
    await site.getByRole('button',{name:costOnly?'Reject analytics':'Accept analytics'}).click();
    assert.equal(await site.evaluate(()=>mepCalculatorCampaign()),costOnly?null:label);
    if (!costOnly) {
      for (const [key,value] of [['utm_source',partner],['utm_medium',medium],['utm_campaign',campaign]]) {
        await site.evaluate(path=>history.replaceState(null,'',path),taggedPath+'&'+key+'='+value);
        assert.equal(await site.evaluate(()=>mepCalculatorCampaign()),null,'Repeated '+key+' is not attributable');
      }
      await site.evaluate(path=>history.replaceState(null,'',path),taggedPath.replace('utm_campaign='+campaign,'utm_campaign=unknown_campaign'));
      assert.equal(await site.evaluate(()=>mepCalculatorCampaign()),null,'A known partner and medium do not allow an unknown campaign');
      await site.evaluate(path=>history.replaceState(null,'',path),taggedPath);
      assert.equal(await site.evaluate(()=>{
        const key='mep-analytics-consent-v1';
        const accepted=localStorage.getItem(key);
        localStorage.setItem(key,JSON.stringify({value:'accepted',at:0}));
        const result=mepCalculatorCampaign();
        localStorage.setItem(key,accepted);
        return result;
      }),null,'Expired website consent cannot transfer a campaign');
    }
    await site.locator('#recipeName').fill('Soup for Friday');
    if(costOnly){
      await site.locator('#sellPrice').fill('');
      assert.equal(await site.locator('#portionCost').textContent(),'£0.52');
      assert.equal(await site.locator('#gpPercent').textContent(),'—');
      assert.equal(await site.locator('#demoError').textContent(),'');
      await site.locator('#demoPriceHint').waitFor();
    }
    await site.evaluate(()=>Object.defineProperty(navigator,'clipboard',{configurable:true,value:undefined}));
    await site.getByRole('button',{name:'Copy my recipe details'}).click();
    assert.match(await site.locator('#recipeCopyText').inputValue(),costOnly?/Soup for Friday[\s\S]*Selling price per portion ex VAT: Not entered/:/Soup for Friday/);
    const pending=context.waitForEvent('page');
    await site.locator('#carryDish').click();
    const signup=await pending;
    await site.getByText(/Your dish is in the app tab/).waitFor();
    assert.ok(!signup.url().includes('Soup'));
    assert.equal(await signup.evaluate(k=>localStorage.getItem(k),campaignKey),null);
    assert.equal(await signup.evaluate(()=>typeof gtag),'undefined','Website consent cannot enable app analytics');
    // Explicit rejection must not request a campaign or load Google.
    await signup.getByRole('button',{name:'Reject analytics'}).click();
    assert.equal(await signup.evaluate(()=>typeof gtag),'undefined');
    assert.equal(await signup.evaluate(k=>localStorage.getItem(k),campaignKey),null);
    await signup.reload();
    await signup.getByRole('button',{name:'Analytics settings'}).click();
    await signup.getByRole('button',{name:'Accept analytics'}).click();
    if (!costOnly) await site.waitForFunction(()=>document.querySelector('#mep-google-tag'));

    const source=signup.locator('#mmSignupSourceField');
    assert.equal(await source.evaluate(el=>el.open),false,'The optional question stays collapsed on the trial entry page');
    const submitBox=await signup.locator('#mmSignUp').boundingBox();
    const sourceBox=await source.boundingBox();
    assert.ok(submitBox&&sourceBox&&submitBox.y<sourceBox.y,'The signup action is above the optional question on mobile');
    await signup.locator('#mmEmail').fill('existing@example.invalid');
    await signup.locator('#mmPassword').fill('test-password');
    await signup.locator('#mmSignUp').click();
    await signup.getByText(/Check your inbox for the Mise en Price confirmation link/).waitFor();
    assert.equal(await signup.evaluate(k=>localStorage.getItem(k+'::user:obfuscated'),draftKey),null);
    assert.equal(await signup.evaluate(()=>Object.hasOwn(__signupOptions[0],'data')),false,'Signup can skip attribution');
    await source.locator('summary').click();
    await signup.locator('#mmSignupSource').selectOption({label:'Search engine'});
    await signup.locator('#mmEmail').fill(email);
    await signup.locator('#mmSignUp').click();
    await signup.getByText(/review your dish/).waitFor();
    assert.deepEqual(await signup.evaluate(()=>__signupOptions[1].data),{signup_source:'Search engine'});
    const expectedCampaign=costOnly?undefined:label;
    const signupEvents=await events(signup);
    assert.deepEqual(signupEvents.map(e=>e[1]),['signup_start','signup_start','sign_up']);
    assert.equal(signupEvents[2][2].trial_campaign,expectedCampaign);
    assert.doesNotMatch(JSON.stringify(signupEvents),/ignore_me|chef@example|calculator-test-account|Soup for Friday/);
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
    assert.equal((await events(other)).find(e=>e[1]==='trial_started')?.[2].trial_campaign,undefined,
      'A different account must never inherit this campaign');
    await other.close();
    const confirmed=await context.newPage();
    const confirmationUrl=app+'/?simulate-email-confirmation';
    await confirmed.goto(confirmationUrl);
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
    assert.equal(await confirmed.locator('#recipeName').inputValue(),'Soup for Friday');
    assert.equal(Number(await confirmed.locator('#sellingPrice').inputValue()),costOnly?0:5);
    assert.equal(await confirmed.evaluate(()=>__writes.filter(row=>row.table==='recipes').length),0,'Loading a recipe never saves it automatically');
    assert.equal(await confirmed.locator('#ingredients tr').count(),3);
    assert.equal(await confirmed.locator('#ingredients .price').first().inputValue(),'8');
    assert.equal(await confirmed.evaluate(()=>recipeData().ingredients[0].priceLinkMode),'manual');
    assert.equal(await confirmed.locator('#calculatorDraftPanel').isHidden(),true);
    assert.equal(await confirmed.evaluate(k=>localStorage.getItem(k),draftKey+'::user:'+account),null);
    await confirmed.locator(costOnly?'#saveRecipe':'#firstUseNextAction').click();
    await confirmed.waitForFunction(()=>__writes.some(row=>row.table==='recipes' && row.name==='Soup for Friday'));
    const saved=await confirmed.evaluate(()=>__writes.find(row=>row.table==='recipes'));
    assert.equal(saved.user_id,account);
    assert.equal(saved.recipe_data.ingredients[0].price,8);
    assert.equal(saved.recipe_data.sellingPrice,costOnly?0:5);
    const firstEvents=await events(confirmed);
    assert.deepEqual(firstEvents.map(e=>e[1]),['trial_started','first_recipe_saved']);
    for (const event of firstEvents) assert.equal(event[2].trial_campaign,expectedCampaign);
    assert.doesNotMatch(JSON.stringify(firstEvents),/ignore_me|chef@example|calculator-test-account|Soup for Friday/);
    assert.equal(await confirmed.evaluate(k=>localStorage.getItem(k),campaignKey),null,'No campaign record remains after the first save');
    if (!costOnly) {
      const injectedUrl=website+'/one-recipe-demo?utm_source=not_approved&utm_medium=referral&utm_campaign=client_name';
      await site.goto(injectedUrl);
      assert.equal(await site.evaluate(()=>mepCalculatorCampaign()),null,'Unknown campaign labels are excluded');
      await site.goto(alternateWebsite+taggedPath);
      await site.getByRole('button',{name:'Accept analytics'}).click();
      assert.equal(await site.evaluate(()=>mepCalculatorCampaign()),null,'A noncanonical site must not initiate attribution');
    }
    if (label === 'bar_sharing_plate') {
      await site.goto(website+'/food-gp-calculator?utm_source=bar_magazine&utm_medium=email&utm_campaign=sharing_plate');
      await site.locator('a[href="./free-recipe-costing-calculator#try-recipe"]').first().click();
      await site.waitForURL('**/free-recipe-costing-calculator#try-recipe');
      assert.equal(await site.evaluate(()=>mepCalculatorCampaign()), label);
      assert.equal(new URL(site.url()).search, '');
      await site.evaluate(()=>window.mepTransferOutcome('private-value'));
      assert.ok(!JSON.stringify(await events(site)).includes('private-value'));
    }
    assert.deepEqual(errors,[]);
    console.log(engine.name()+': '+label+' '+(costOnly?'cost-only':'priced')+' calculator, email confirmation in a new tab, trial activation and explicit first recipe save passed');
  } finally {await browser.close();}
}
