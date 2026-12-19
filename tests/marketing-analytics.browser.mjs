import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {resolve, extname, sep} from 'node:path';
import {chromium, webkit} from 'playwright';

const root = resolve('marketing');
const csp = (await readFile(resolve(root, '_headers'), 'utf8')).match(/Content-Security-Policy:\s*([^\r\n]+)/)[1];
assert.ok(!csp.includes('unsafe-inline') && !csp.includes('unsafe-eval'));
const server = createServer(async (req, res) => {
  try {
    let pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    pathname = pathname === '/' ? '/index.html' : extname(pathname) ? pathname : pathname + '.html';
    const target = resolve(root, '.' + pathname);
    if (!target.startsWith(root + sep)) throw Error('Invalid path');
    const mime = {'.html':'text/html', '.js':'text/javascript', '.css':'text/css', '.svg':'image/svg+xml', '.webp':'image/webp', '.png':'image/png'};
    const body = await readFile(target);
    res.writeHead(200, {'content-type':mime[extname(target)] || 'application/octet-stream', 'content-security-policy':csp});
    res.end(body);
  } catch { res.writeHead(404).end('Not found'); }
});
await new Promise(ok => server.listen(0, '127.0.0.1', ok));
const origin = 'http://127.0.0.1:' + server.address().port;
const key = 'mep-analytics-consent-v1';
const errors = [];
let checks = 0;
function check(value, message) { assert.ok(value, message); checks++; }

async function run(engine, width) {
  const browser = await engine.launch({headless:true});
  try {
    const context = await browser.newContext({viewport:{width, height:900}});
    const external = [];
    await context.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.origin === origin) return route.continue();
      external.push(url.href);
      if (url.hostname === 'www.googletagmanager.com') return route.fulfill({contentType:'text/javascript', body:'window.__testVendorLoads=(window.__testVendorLoads||0)+1;'});
      return route.abort();
    });
    const page = await context.newPage();
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', e => { if (e.type() === 'error' && /Content Security Policy|violates.*directive/i.test(e.text())) errors.push(e.text()); });
    await page.goto(origin + '/?googsrc=ai-uk&email=private%40example.invalid#private-token', {waitUntil:'networkidle'});
    check(await page.getByRole('region', {name:'Analytics cookies'}).isVisible(), 'New visitor sees choices');
    check(await page.getByRole('region',{name:'Analytics cookies'}).evaluate(el=>el.parentElement.id==='mep-home-consent-slot'&&getComputedStyle(el).position==='static'),'Homepage choices stay inline at all tested widths');
    check(external.length === 0, 'No Google requests before consent');
    check((await context.cookies()).every(c => !c.name.startsWith('_ga')), 'No GA cookies before consent');
    await page.getByRole('button', {name:'Reject analytics', exact:true}).click();
    await page.reload({waitUntil:'networkidle'});
    check(external.length === 0, 'Rejected choice survives reload without Google requests');
    check(await page.getByRole('region', {name:'Analytics cookies'}).isHidden(), 'Rejected choice does not prompt on every page');
    await page.locator('#sellPrice').fill('');
    check(!(await page.evaluate(() => window.dataLayer)), 'Rejected consent emits no cost-only result event');
    await page.locator('#addIngredient').click();
    check(await page.locator('.demo-ingredient').count() === 4, 'Calculator works when analytics rejected');
    // Remove the newly added, intentionally blank ingredient before checking
    // that an edited recipe yields a valid result after consent.
    await page.getByRole('button', {name:'Remove ingredient'}).last().click();
    check(await page.locator('.demo-ingredient').count() === 3, 'Restore valid demo before result tracking test');
    await page.getByRole('button', {name:'Cookie settings', exact:true}).click();
    await page.getByRole('button', {name:'Accept analytics', exact:true}).click();
    await page.waitForFunction(() => window.__testVendorLoads === 1);
    check(external.length === 1 && external[0].includes('id=G-E2DHD366MW'), 'Only the new GA4 tag loads after acceptance');
    const consent = await page.evaluate(() => window.dataLayer.map(a => Array.from(a)));
    check(consent[0][0] === 'consent' && consent[0][1] === 'default' && consent[0][2].analytics_storage === 'denied', 'Default consent precedes initialization');
    check(consent[1][2].analytics_storage === 'granted' && consent[1][2].ad_storage === 'denied', 'Analytics-only consent, ads denied');
    const acceptedLocation = consent.find(a => a[0] === 'set' && a[1]?.page_location)[1].page_location;
    check(acceptedLocation === origin + '/?googsrc=ai-uk', 'Consent retains the exact Google UK AI marker but not private query/hash data');
    const resultEvents = () => page.evaluate(() => window.dataLayer.filter(e => e[0] === 'event' && e[1] === 'calculator_result_viewed').map(e => Array.from(e)));
    check((await resultEvents()).length === 0, 'An untouched example and pre-consent edits do not count');
    await page.locator('#portions').fill('0');
    check((await resultEvents()).length === 0, 'An invalid edit does not count');
    await page.locator('#sellPrice').fill('11');
    await page.locator('#portions').fill('10');
    await page.locator('#sellPrice').fill('12');
    const events = await page.evaluate(() => window.dataLayer.filter(a => a[0] === 'event').map(a => Array.from(a)));
    check(events.filter(e => e[1] === 'calculator_interaction').length === 1, 'One interaction event; default example is not use');
    check(events.filter(e => e[1] === 'calculator_result_viewed').length === 1, 'One valid calculator result after edits; no value payload');
    check(!JSON.stringify(events).includes('11') && !JSON.stringify(events).includes('12'), 'No entered costs in custom events');
    await page.getByRole('link', {name:/Start your free 14-day trial/i}).first().evaluate(a => {
      a.addEventListener('click', e => e.preventDefault(), {once: true});
      a.click();
    });
    const trialTarget=await page.getByRole('link', {name:/Start your free 14-day trial/i}).first().getAttribute('href');
    check(new URL(trialTarget).searchParams.get('intent')==='trial', 'Trial CTA must open the signup-first app view');
    const signInTarget=await page.getByRole('link', {name:/Sign in/i}).first().getAttribute('href');
    check(!new URL(signInTarget).searchParams.has('intent'), 'Normal sign-in link must not be rewritten');
    const linkEvents = await page.evaluate(() => window.dataLayer.filter(a => a[0] === 'event').map(a => Array.from(a)));
    check(linkEvents.some(e => e[1] === 'trial_cta_click' && e[2].cta_location === 'hero'), 'Trial CTA event records intent and location, not registration');
    const trialIndex = linkEvents.findIndex(e => e[1] === 'trial_cta_click');
    const appIndex = linkEvents.findIndex(e => e[1] === 'app_link_click' && e[2].link_purpose === 'start_trial');
    check(trialIndex >= 0 && appIndex > trialIndex, 'Prioritize trial-intent event before the outbound app-link event');
    await page.getByRole('button', {name:'Cookie settings', exact:true}).click();
    await page.getByRole('button', {name:'Accept analytics', exact:true}).click();
    check(await page.locator('#mep-google-tag').count() === 1, 'Repeated acceptance never duplicates tag');
    await context.addCookies([{name:'_ga', value:'test', url:origin}, {name:'_ga_D02CJ4WE8W', value:'test', url:origin}]);
    await page.getByRole('button', {name:'Cookie settings', exact:true}).click();
    await Promise.all([page.waitForEvent('load'), page.getByRole('button', {name:'Reject analytics', exact:true}).click()]);
    await page.waitForLoadState('networkidle');
    check((await context.cookies()).every(c => !c.name.startsWith('_ga')), 'Withdrawal removes GA cookies');
    check(external.length === 1 && await page.locator('#mep-google-tag').count() === 0, 'Withdrawal unloads Google and makes no new request');
    await page.evaluate(key => localStorage.setItem(key, JSON.stringify({value:'accepted',at:Date.now()-181*86400000})), key);
    await page.reload({waitUntil:'networkidle'});
    check(await page.getByRole('region', {name:'Analytics cookies'}).isVisible() && external.length === 1, 'Expired acceptance requires a new choice');
    const size = await page.evaluate(() => ({scroll:document.documentElement.scrollWidth, width:innerWidth}));
    check(size.scroll <= size.width + 2, 'Consent UI fits mobile/desktop');
    await page.evaluate(key => localStorage.setItem(key, JSON.stringify({value:'accepted',at:Date.now()})), key);
    await page.goto(origin + '/free-recipe-costing-calculator?example=burger', {waitUntil:'networkidle'});
    check((await resultEvents()).length === 0, 'An untouched burger preset does not count');
    await page.locator('#sellPrice').fill('');
    check((await resultEvents()).length === 1 && (await page.locator('#gpPercent').textContent()) === '—', 'A valid cost-only edit counts even without GP');
    await page.locator('#portions').fill('2');
    check((await resultEvents()).length === 1, 'Subsequent cost-only edits do not double count');
    await page.reload({waitUntil:'networkidle'});
    await page.locator('#portions').fill('0');
    await page.locator('#sellPrice').fill('');
    for (const input of await page.getByLabel('Pack price (£)', {exact:true}).all()) await input.fill('0');
    check((await resultEvents()).length === 0, 'Invalid cost-only edits do not count');
    await page.locator('#portions').fill('1');
    check((await resultEvents()).length === 1 && (await page.locator('#portionCost').textContent()) === '£0.00', 'A valid zero portion cost counts');
    // A result for another pack, or a prefilled GP example, is not user activity.
    for (const [slug, selector, calculator] of [
      ['price-per-100g-calculator', '#weight-a', 'pack_price'],
      ['food-gp-calculator', '#gp-price', 'food_gp'],
      ['catering-recipe-costing', '#event-cost', 'catering']
    ]) {
      await page.evaluate(key => localStorage.setItem(key, JSON.stringify({value:'rejected',at:Date.now()})), key);
      await page.goto(origin + '/' + slug);
      await page.locator(selector).fill('123.45');
      check(!(await page.evaluate(() => window.dataLayer)), slug + ' rejection blocks measurement');
      await page.evaluate(key => localStorage.setItem(key, JSON.stringify({value:'accepted',at:Date.now()})), key);
      await page.goto(origin + '/' + slug + '?utm_source=test_source');
      check((await resultEvents()).length === 0, slug + ' example is not a result');
      await page.locator(selector).fill('0');
      check((await resultEvents()).length === 0, slug + ' invalid number must not count');
      await page.locator(selector).fill('123.45');
      await page.locator(selector).fill('543.21');
      const results = await resultEvents();
      check(results.length === 1 && results[0][2].calculator === calculator, slug + ' counts one valid edit');
      await page.locator('a[href="./free-recipe-costing-calculator#try-recipe"]').first().evaluate(a => {
        a.addEventListener('click', e => e.preventDefault(), {once:true});
        a.click();
      });
      if (calculator === 'catering') {
        await page.locator('.event-next a.seo-button').evaluate(a => {
          a.addEventListener('click', e=>e.preventDefault(), {once:true});
          a.click();
        });
      }
      const events = await page.evaluate(()=>window.dataLayer.filter(a=>a[0]==='event').map(a=>Array.from(a)));
      if (calculator === 'catering') {
        check(events.filter(e=>e[1]==='trial_cta_click' && e[2].cta_location==='catering_result').length===1,'measure catering trial intent once');
      }
      check(events.filter(e=>e[1]==='calculator_interaction' && e[2].calculator===calculator).length===1, slug + ' one interaction');
      check(events.filter(e=>e[1]==='calculator_link_click' && e[2].destination==='one_recipe').length===1, slug + ' recipe link');
      check(!/123\.45|543\.21|test_source|try-recipe/.test(JSON.stringify(events)), slug + ' no entered values or links in event payloads');
    }
    // On a new opted-in page load, ensure other values and duplicate input
    // never become GA4 page location parameters.
    await page.evaluate(key => localStorage.setItem(key, JSON.stringify({value:'accepted',at:Date.now()})), key);
    for (const search of ['googsrc=private-token', 'googsrc=AI-UK', 'googsrc=ai-uk&googsrc=private-token']) {
      await page.goto(origin + '/?' + search + '&utm_source=instagram', {waitUntil:'networkidle'});
      const location = await page.evaluate(() => window.dataLayer.find(a => a[0] === 'set' && a[1]?.page_location)[1].page_location);
      check(location === origin + '/?utm_source=instagram', 'Unsupported or repeated Google source values are stripped and existing UTMs preserved');
    }
    await context.close();

    // Storage failures must not crash the calculator or implicitly grant consent.
    const blocked = await browser.newContext({viewport:{width,height:900}});
    await blocked.addInitScript(() => {
      Storage.prototype.getItem = function() { throw Error('Storage blocked'); };
      Storage.prototype.setItem = function() { throw Error('Storage blocked'); };
    });
    const requests = [];
    await blocked.route('**/*', route => {
      if (new URL(route.request().url()).origin === origin) return route.continue();
      requests.push(route.request().url()); return route.abort();
    });
    const deniedPage = await blocked.newPage();
    deniedPage.on('pageerror', e => errors.push(e.message));
    await deniedPage.goto(origin+'/', {waitUntil:'networkidle'});
    await deniedPage.getByRole('button', {name:'Reject analytics', exact:true}).click();
    check(requests.length === 0 && (await deniedPage.locator('#gpPercent').textContent()).includes('%'), 'Blocked storage keeps rejection and calculator functional');
    await blocked.close();
    console.log('PASS analytics consent', engine.name(), width, checks);
  } finally { await browser.close(); }
}

async function validateGoogleTag() {
  const proxy = process.env.MM_TEST_PROXY ? {server:process.env.MM_TEST_PROXY,bypass:'127.0.0.1,localhost'} : undefined;
  const browser = await chromium.launch({headless:true,proxy});
  try {
    const context = await browser.newContext({viewport:{width:390,height:844}});
    const hits = [], unexpected = [], consoleErrors = [];
    await context.route('**/*', async route => {
      const request = route.request(), url = new URL(request.url());
      if (url.origin === origin) return route.continue();
      if (url.hostname.endsWith('.google-analytics.com')) {
        // Verify real Google code emits GA4 requests without sending synthetic visits to production.
        hits.push({url:request.url(), body:request.postData() || ''});
        return route.fulfill({status:204});
      }
      if (url.hostname === 'www.googletagmanager.com') {
        const response = await route.fetch();
        check(response.ok(), 'Google tag library is accessible');
        return route.fulfill({response});
      }
      unexpected.push(request.url()); return route.abort();
    });
    const page = await context.newPage();
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', e => { if (e.type() === 'error' && /Content Security Policy|violates.*directive/i.test(e.text())) consoleErrors.push(e.text()); });
    await page.goto(origin+'/?email=private%40example.invalid&utm_source=instagram&utm_campaign=cost_one_recipe&googsrc=ai-uk#private-token', {waitUntil:'networkidle'});
    await page.getByRole('button', {name:'Accept analytics',exact:true}).click();
    const started = Date.now();
    while (!hits.some(h => (h.url+h.body).includes('G-E2DHD366MW')) && Date.now()-started<20000) await new Promise(ok=>setTimeout(ok,100));
    check(hits.some(h => (h.url+h.body).includes('G-E2DHD366MW')), 'Real tag routes to the correct GA4 measurement ID');
    await page.locator('#sellPrice').fill('9876.54');
    const interactionStarted = Date.now();
    while (!hits.some(h => (h.url+h.body).includes('calculator_interaction')) && Date.now()-interactionStarted<15000) await new Promise(ok=>setTimeout(ok,100));
    check(hits.some(h => (h.url+h.body).includes('calculator_interaction')), 'Real tag sends the custom calculator event');
    const payload = decodeURIComponent(hits.map(h => h.url+h.body).join('\n'));
    check(!payload.includes('private@example.invalid') && !payload.includes('private-token') && !payload.includes('9876.54'), 'Private URL parts and ingredient costs excluded from real requests');
    check(payload.includes('utm_source=instagram'), 'Campaign attribution survives URL sanitization');
    check(payload.includes('googsrc=ai-uk'), 'Google UK AI attribution survives in the real GA4 payload');
    assert.deepEqual(unexpected, [], 'No advertising or unrelated destinations');
    assert.deepEqual(consoleErrors, [], 'No CSP errors from real Google tag');
    console.log('PASS real Google tag, correct GA4 destination; synthetic collection requests intercepted:',hits.length);
  } finally { await browser.close(); }
}

async function verifyHomepageEntry(engine, width, height, mobile) {
  const browser = await engine.launch({headless:true});
  try {
    const context = await browser.newContext({viewport:{width,height},isMobile:mobile,hasTouch:mobile});
    const external = [];
    await context.route('**/*', route => {
      if(new URL(route.request().url()).origin===origin)return route.continue();
      external.push(route.request().url());
      return route.abort();
    });
    const page = await context.newPage();
    await page.goto(origin+'/',{waitUntil:'networkidle'});
    const consent=page.getByRole('region',{name:'Analytics cookies'});
    const calculator=page.locator('.homepage-hero').getByRole('link',{name:'Cost one dish free',exact:true});
    check(await consent.isVisible(),'Fresh visitor sees the optional choices');
    check(await consent.evaluate(el=>el.parentElement.id==='mep-home-consent-slot'&&getComputedStyle(el).position==='static'),'Homepage consent remains in its intended inline slot');
    const trial=page.locator('.homepage-hero').getByRole('link',{name:'Start your free 14-day trial',exact:true});
    for (const action of mobile ? [calculator] : [calculator,trial]) {
      const hit=await action.evaluate(el=>{
        const b=el.getBoundingClientRect();
        return b.y>=0 && b.bottom<=innerHeight && b.height>=44 && [2,b.height/2,b.height-2].every(y=>
          el.contains(document.elementFromPoint(b.x+b.width/2,b.y+y)));
      });
      check(hit,'Homepage action must be visible and unobstructed before any consent at '+width+'×'+height);
    }
    check(await trial.getAttribute('href')==='https://app.miseenprice.co.uk/?intent=trial','Trial destination stays unchanged');
    check(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Homepage must not scroll horizontally');
    const accept=consent.getByRole('button',{name:'Accept analytics',exact:true});
    const reject=consent.getByRole('button',{name:'Reject analytics',exact:true});
    const a=await accept.boundingBox(),r=await reject.boundingBox();
    check(a&&r&&a.width>=44&&a.height>=44&&Math.abs(a.width-r.width)<=1&&Math.abs(a.height-r.height)<=1,'Consent and decline have equal-size usable buttons');
    check(await consent.getByRole('link',{name:'Privacy and cookies'}).getAttribute('href')==='/website-privacy','Privacy link remains available');
    await calculator.focus();
    await page.keyboard.press('Enter');
    // WebKit may finish the same-document navigation after the key event resolves.
    await page.waitForURL(url => url.hash === '#try-recipe', {timeout: 5000, waitUntil: 'commit'});
    check(new URL(page.url()).hash==='#try-recipe','Keyboard can reach calculator before making analytics choice');
    check(await page.evaluate(k=>localStorage.getItem(k)===null,key),'Calculator entry changes no consent settings');
    check(external.length===0,'Unchosen analytics triggers no third-party network requests');
    await reject.click();
    check(await consent.isHidden(),'Refusing analytics dismisses the banner as before');
    const settings=page.getByRole('button',{name:'Cookie settings',exact:true});
    await settings.scrollIntoViewIfNeeded();
    check(await settings.evaluate(el=>el.getBoundingClientRect().top<innerHeight),'Footer controls are reachable');
    await settings.focus();
    await page.keyboard.press('Enter');
    check(await consent.isVisible()&&await accept.evaluate(el=>{
      const b=el.getBoundingClientRect();
      return document.activeElement===el&&b.top>=0&&b.bottom<=innerHeight;
    }),'Footer Cookie settings reopen choices in view and move keyboard focus');
    check(await page.evaluate(k=>JSON.parse(localStorage.getItem(k)).value==='rejected',key),'Reopening settings preserves the refusal');
    check(external.length===0,'Refusal and reopening controls do not load analytics');
  } finally { await browser.close(); }
}

async function verifyMobileStandaloneCalculator(engine, width, height) {
  const browser = await engine.launch({headless:true});
  try {
    for (const [suffix, expected] of [
      ['', 'Roast tomato soup'],
      ['?example=burger#try-recipe', 'Cheeseburger (example)'],
      ['?example=loaded-fries#try-recipe', 'Loaded fries (example)']
    ]) {
      const context = await browser.newContext({viewport:{width,height},isMobile:true,hasTouch:true});
      try {
        const external = [];
        await context.route('**/*', route => {
          if (new URL(route.request().url()).origin === origin) return route.continue();
          external.push(route.request().url());
          return route.abort();
        });
        const page = await context.newPage();
        await page.goto(origin + '/free-recipe-costing-calculator' + suffix, {waitUntil:'networkidle'});
        const consent = page.getByRole('region',{name:'Analytics cookies'});
        const recipe = page.locator('#recipeName');
        check(await recipe.inputValue() === expected, 'Direct and referral calculator entries show the intended recipe');
        check(!suffix || new URL(page.url()).hash === '#try-recipe', 'Referral fragment is preserved');
        check(await consent.evaluate(el => el.parentElement.id === 'mep-calculator-consent-slot' && getComputedStyle(el).position === 'static'), 'Calculator consent is inline immediately after initial controls');
        const initialControl = suffix ? recipe : page.locator('#loadSoupExample');
        await initialControl.scrollIntoViewIfNeeded();
        check(await initialControl.evaluate(el => {
          const b = el.getBoundingClientRect();
          return el.contains(document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2));
        }), 'Initial calculator control is hit-testable before consent at ' + width + '×' + height);
        if (!suffix) {
          await initialControl.click();
          check(await page.locator('#portions').inputValue() === '20', 'Soup example can load before consent');
        } else {
          check((await page.locator('#portionCost').innerText()) === (suffix.includes('loaded-fries') ? '£1.16' : '£2.80'), 'Referral portion cost is unchanged');
        }
        check(await page.locator('.demo-cta .demo-note').innerText() === 'Opens a new tab. If the email opens in a different browser, come back to this browser and sign in to pick up your dish.', 'Trial note explains how to recover the local recipe');
        const accept = consent.getByRole('button',{name:'Accept analytics',exact:true});
        const reject = consent.getByRole('button',{name:'Reject analytics',exact:true});
        const a = await accept.boundingBox(), r = await reject.boundingBox();
        check(a && r && Math.abs(a.width-r.width) <= 1 && Math.abs(a.height-r.height) <= 1, 'Both analytics choices remain equally sized');
        check(await consent.getByRole('link',{name:'Privacy and cookies'}).getAttribute('href') === '/website-privacy', 'Privacy details remain available');
        check(await page.evaluate(k => localStorage.getItem(k) === null, key), 'Analytics remains unchosen while using the calculator');
        await reject.click();
        check(await consent.isHidden(), 'Refusal dismisses the banner');
        const settings = page.getByRole('button',{name:'Cookie settings',exact:true});
        await settings.scrollIntoViewIfNeeded();
        await settings.focus();
        await page.keyboard.press('Enter');
        check(await consent.isVisible() && await accept.evaluate(el => {
          const b = el.getBoundingClientRect();
          return document.activeElement === el && b.top >= 0 && b.bottom <= innerHeight;
        }), 'Footer reopen returns focus to the inline choices and scrolls them into view');
        check(await page.evaluate(k => JSON.parse(localStorage.getItem(k)).value === 'rejected', key), 'Footer reopen preserves refusal');
        check(external.length === 0, 'Using the calculator without consent or after refusal sends no third-party requests');
      } finally { await context.close(); }
    }
  } finally { await browser.close(); }
}

try {
  for (const engine of [chromium, webkit]) {
    for (const width of [1440,390]) await run(engine, width);
    for (const [width,height] of [[1024,768],[1280,720],[1366,768],[1440,900]]) await verifyHomepageEntry(engine,width,height,false);
    for (const [width,height] of [[320,568],[375,667],[390,844]]) {
      await verifyHomepageEntry(engine,width,height,true);
      await verifyMobileStandaloneCalculator(engine,width,height);
    }
  }
  await validateGoogleTag();
  assert.deepEqual(errors, []);
  console.log('MARKETING ANALYTICS PASSED:', checks, 'assertions');
} finally { server.closeAllConnections(); await new Promise(ok=>server.close(ok)); }

await import('./kitchen-tools.browser.mjs');
