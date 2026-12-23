import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { resolve, extname, sep } from 'node:path';
import { chromium, webkit } from 'playwright';

const root = resolve('marketing');
const cloudflareHeaders = await readFile(resolve(root,'_headers'),'utf8');
if (!cloudflareHeaders.includes('Referrer-Policy: strict-origin-when-cross-origin')) throw new Error('Website must pass only origin to the app for attribution');
const csp = cloudflareHeaders.match(/Content-Security-Policy:\s*([^\r\n]+)/)?.[1];
if (!csp) throw new Error('Cloudflare CSP header missing');
const mime = { '.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8','.webp':'image/webp','.png':'image/png','.svg':'image/svg+xml','.xml':'application/xml' };
const server = createServer(async (req,res)=>{
  try {
    const pathname = decodeURIComponent(new URL(req.url,'http://localhost').pathname);
    const filePath = pathname==='/'?'/index.html':(!extname(pathname)?pathname+'.html':pathname);
    const target = resolve(root, '.' + filePath);
    if (!(target === root || target.startsWith(root+sep))) {res.writeHead(403).end();return;}
    const contents = await readFile(target);
    res.writeHead(200,{'content-type':mime[extname(target)]||'application/octet-stream','cache-control':'no-store','content-security-policy':csp}).end(contents);
  } catch {res.writeHead(404).end('Not found');}
});
// Verify the indexable URL inventory before testing interactions.
const sitemap = await readFile(resolve(root,'sitemap.xml'),'utf8');
const sitemapUrls = [...sitemap.matchAll(/<loc>(.*?)<\/loc>/g)].map(m=>m[1]);
const titles = new Set();
for (const url of sitemapUrls) {
  const pathname = new URL(url).pathname;
  const html = await readFile(resolve(root, pathname==='/'?'index.html':pathname.slice(1)+'.html'),'utf8');
  const title = html.match(/<title>(.*?)<\/title>/s)?.[1];
  if (!title || titles.has(title)) throw new Error('Missing or duplicate title: '+url);
  titles.add(title);
  if (!html.includes('href="'+url+'"')) throw new Error('Missing self canonical: '+url);
  if (/<style[\s>]| style=/i.test(html)) throw new Error('Styles blocked by production CSP: '+url);
  if (/noindex/i.test(html)) throw new Error('Indexable sitemap URL contains noindex: '+url);
}
const notFound = await readFile(resolve(root,'404.html'),'utf8');
if (!notFound.includes('noindex, follow')) throw new Error('404 page must not be indexed');

const port = await new Promise((ok,fail)=>server.listen(0,'127.0.0.1',()=>ok(server.address().port)).on('error',fail));
const origin = 'http://127.0.0.1:'+port;
let count=0;
function check(condition,message){if(!condition)throw new Error(message);count++;}
async function run(browserType,viewport) {
  const browser = await browserType.launch({headless:true});
  try {
    const page=await browser.newPage({viewport,deviceScaleFactor:1});
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    await page.addInitScript(()=>localStorage.setItem('mep-analytics-consent-v1',JSON.stringify({value:'rejected',at:Date.now()})));
    const response=await page.goto(origin+'/',{waitUntil:'networkidle'});
    const coverage = page.getByRole('link', {name:'The Caterer’s hospitality technology roundup', exact:true});
    check(await coverage.isVisible() && await coverage.getAttribute('href') === 'https://www.thecaterer.com/products--equipment/ai-reception-the-best-hospitality-technology', 'homepage must link to the verified independent coverage');
    check((await page.getByText('This is a contributor article written by our founder, not an independent review.', {exact:false}).count()) === 1, 'founder article disclosure must remain');
    check(response.status()===200,'homepage did not return 200');
    check(response.headers()['content-security-policy']?.includes("script-src 'self'"),'Cloudflare CSP does not allow local calculator JavaScript');
    check(await page.title() === 'Recipe Costing App for UK Chefs | Mise en Price','wrong homepage title');
    check(await page.locator('img[src="/brand-header.webp"]').count()>=1,'missing branded logo');
    check(await page.locator('#hero-title').isVisible(),'missing homepage headline');
    const appBridge=page.locator('.homepage-hero');
    check((await appBridge.locator('.intro').textContent()).includes('update it once and see which dishes cost more to serve'), 'homepage must explain the recurring app benefit');
    check((await appBridge.locator('.small').textContent()).includes('No card required'), 'homepage must show trial reassurance near the app CTA');
    check(await appBridge.locator('.mep-hero-actions a[href="#try-recipe"]').count()===1, 'hero calculator action must remain available');
    check(await appBridge.getByRole('link',{name:'Start your free 14-day trial',exact:true}).getAttribute('href')==='https://app.miseenprice.co.uk/?intent=trial', 'hero trial must open the existing app signup');

    check(await page.locator('#features a[href="/recipe-costing-software"]').count()===1,'homepage features need a direct software page link');
    const assetResults=await page.locator('.mep-screen img').evaluateAll(imgs=>imgs.map(i=>({url:i.getAttribute('src'),ok:i.complete&&i.naturalWidth>0,width:i.naturalWidth,height:i.naturalHeight})));
    check(assetResults.length===3 && assetResults.every(x=>x.ok),'real screenshot assets missing: '+JSON.stringify(assetResults));
    check(await page.locator('.mep-screen').count()===3,'iPhone frames missing');
    const ratio=await page.locator('.mep-screen').first().evaluate(e=>e.offsetHeight/e.offsetWidth);
    check(ratio>=1.8&&ratio<=2.7,'unrealistic iPhone mockup ratio '+ratio);
    check(await page.locator('#demoForm').isVisible(),'real free recipe calculator not visible');
    await page.waitForFunction(()=>document.querySelector('#gpPercent')?.textContent?.includes('%'));
    check((await page.locator('#batchCost').textContent())==='£5.20','initial demo batch cost incorrect');
    check((await page.locator('#portionCost').textContent())==='£0.52','initial demo per-portion cost incorrect');
    check((await page.locator('#gpPercent').textContent())==='89.6%','initial demo GP incorrect');
    await page.locator('#sellPrice').fill('10');
    check((await page.locator('#gpPercent').textContent())==='94.8%','changing sale price did not update GP');
    // Cost-only kitchens see useful costs without misleading GP values.
    for (const value of ['', '0']) {
      await page.locator('#sellPrice').fill(value);
      check((await page.locator('#demoError').textContent())==='','missing selling price blocked costing');
      check(await page.locator('#demoPriceHint').isVisible(),'optional-price explanation hidden');
      check((await page.locator('#batchCost').textContent())==='£5.20','missing price blanked ingredient batch cost');
      check((await page.locator('#portionCost').textContent())==='£0.52','missing price blanked cost per portion');
      for (const id of ['gpValue','gpPercent','foodCostPercent']) {
        check((await page.locator('#'+id).textContent())==='—','missing price displayed misleading '+id);
      }
    }
    await page.locator('#sellPrice').fill('-1');
    check((await page.locator('#demoError').textContent()).includes('Enter a valid selling price'),'negative selling price accepted');
    check((await page.locator('#gpPercent').textContent())==='—','negative selling price displayed GP');
    await page.locator('#sellPrice').fill('10');
    check((await page.locator('#demoError').textContent())==='','valid selling price did not recover');
    check((await page.locator('#gpPercent').textContent())==='94.8%','restored selling price GP incorrect');
    await page.locator('#portions').fill('');
    check((await page.locator('#demoError').textContent()).includes('valid portion count'),'blank portions accepted as zero');
    check((await page.locator('#gpPercent').textContent())==='—','blank portions displayed GP');
    await page.locator('#portions').fill('0');
    check((await page.locator('#demoError').textContent()).includes('valid portion count'),'zero portions accepted');
    check((await page.locator('#gpPercent').textContent())==='—','zero portions displayed GP');
    await page.locator('#portions').fill('1.5');
    check((await page.locator('#demoError').textContent()).includes('valid portion count'),'fractional portions accepted');
    check((await page.locator('#gpPercent').textContent())==='—','fractional portions displayed GP');
    await page.locator('#portions').fill('10');
    check((await page.locator('#gpPercent').textContent())==='94.8%','restored portions GP incorrect');
    const firstPrice=page.locator('.demo-ingredient').first().locator('input[type="number"]').nth(2);
    await firstPrice.fill('');
    check((await page.locator('#demoError').textContent()).includes('pack price'),'blank pack price was silently treated as free');
    for (const id of ['batchCost','portionCost','gpValue','gpPercent']) {
      check((await page.locator('#'+id).textContent())==='—','blank pack price left a misleading '+id);
    }
    await firstPrice.fill('0');
    check((await page.locator('#demoError').textContent())==='','intentional zero pack price was rejected');
    check((await page.locator('#batchCost').textContent())==='£2.00','intentional zero pack price calculated incorrectly');
    await firstPrice.fill('8');
    check((await page.locator('#batchCost').textContent())==='£5.20','batch cost did not recover after restoring pack price');
    check((await page.locator('#gpPercent').textContent())==='94.8%','GP did not recover after restoring pack price');
    await page.locator('#addIngredient').click();
    check(await page.locator('.demo-ingredient').count()===4,'add ingredient failed');
    check(await page.locator('.demo-new-ingredient').count()===1,'new ingredient not highlighted');
    check(await page.locator('#demoAddStatus').textContent()==='Ingredient added. Enter a name and pack details.','ingredient feedback not shown');
    check(await page.locator('.demo-ingredient').last().locator('input[type="text"]').evaluate(e=>document.activeElement===e),'new ingredient name not focused');
    check((await page.locator('#demoError').textContent()).includes('Complete each ingredient'),'invalid empty row was not rejected');
    await page.locator('.demo-ingredient').last().getByRole('button',{name:'Remove ingredient'}).click();
    check(await page.locator('.demo-ingredient').count()===3,'remove ingredient failed');
    check((await page.locator('#gpPercent').textContent())==='94.8%','GP did not recover after row removed');
    const second=page.locator('.demo-ingredient').nth(1);
    await second.locator('select').first().selectOption('ml');
    check((await page.locator('#demoError').textContent()).includes('units must match'),'unit-family mismatch not rejected');
    await second.locator('select').first().selectOption('kg');
    check((await page.locator('#demoError').textContent())==='','valid units did not recover');
    const trialEntry=await page.getByRole('link',{name:/Start your free 14-day trial/i}).first().getAttribute('href');
    check(trialEntry==='https://app.miseenprice.co.uk/?intent=trial','Hero trial CTA must signal account creation intent');
    const trialUrls=await page.locator('a[href*="app.miseenprice.co.uk"]').evaluateAll(links=>links.map(a=>a.href));
    check(trialUrls.length>=3&&trialUrls.every(x=>x.startsWith('https://app.miseenprice.co.uk/')),'trial/signup links invalid');
    check(await page.locator('#pricing').isVisible(),'pricing section missing');
    check(await page.locator('#faq-title').isVisible(),'FAQ missing');
    check(await page.locator('.mep-proof-panel a[href="/website-privacy"]').count()===1,'privacy link missing');
    const width=await page.evaluate(()=>({scroll:document.documentElement.scrollWidth,client:document.documentElement.clientWidth}));
    check(width.scroll<=width.client+2,'horizontal overflow at '+viewport.width+'px: '+JSON.stringify(width));
    check(errors.length===0,'browser JS errors: '+errors.join(' | '));
    const packs = await browser.newPage({viewport});
    try {
      await packs.addInitScript(()=>localStorage.setItem('mep-analytics-consent-v1',JSON.stringify({value:'rejected',at:Date.now()})));
      await packs.goto(origin+'/price-per-100g-calculator');
      const read = id=>packs.locator('#'+id).textContent();
      const fillPack = (id, value)=>packs.locator('#'+id).fill(value);
      check(await read('hundred-a')==='£0.60' && await read('kilo-b')==='£6.80', 'mixed kg and g pack costs');
      check(await read('each-b')==='£0.51' && (await read('pack-result')).includes('£6.00 over 100'), 'mushroom cost over 100 pies');
      check((await read('pack-limit')).includes('£15.00') && (await read('pack-limit')).includes('£2.00 off'), 'compare supplier quote with current rate');
      check(await packs.locator('.pack-trial a').getAttribute('href')==='https://app.miseenprice.co.uk/?intent=trial','trial link omits pack data');
      await fillPack('price-b','15');
      check(!(await read('pack-limit')).includes('off Pack B'),'no discount needed for a tie');
      check((await read('pack-result')).includes('same per gram'), 'equal rates must tie');
      await fillPack('price-b','14.99');
      check((await read('pack-result')).includes('Pack B costs less. You save £0.03'), 'compare small savings before rounding');
      await fillPack('weight-a','0');
      check(await read('hundred-a')==='–' && await read('warning-a') && !(await read('pack-result')).includes('save'), 'zero weight must clear stale results');
      check(!(await read('pack-limit')), 'invalid pack clears limit');
      await fillPack('weight-a','3');
      await fillPack('price-a','10');
      check((await read('pack-limit')).includes('£8.33'), 'round down to whole pennies');
      await fillPack('price-a','11');
      check((await read('pack-limit')).includes('£9.16'), 'never round a quote above the benchmark');
      await packs.locator('#clear-packs').click();
      check(!(await read('pack-limit')), 'clear removes the quote');
      await fillPack('price-a','4.50');
      await fillPack('weight-a','750');
      check(await read('kilo-a')==='£6.00' && await read('each-a')==='£0.60', 'single pack calculation');
      await fillPack('price-a','0.01');
      await fillPack('weight-a','200');
      check(await read('hundred-a')==='£0.01', 'round half a penny up');
      await fillPack('serving','');
      check(await read('each-a')==='–' && await read('kilo-a')==='£0.05','blank serving retains pack price');
      check(await packs.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+2), 'pack calculator overflows');
      await packs.getByRole('link',{name:'Open the free recipe costing calculator'}).click();
      check(await packs.locator('#demoForm').isVisible(), 'pack comparison must lead to full calculator');
    } finally { await packs.close(); }
    const seoPages = [
      'free-recipe-costing-calculator.html',
      'restaurant-menu-pricing-guide.html',
      'restaurant-supplier-price-tracking.html',
      'catering-recipe-costing.html',
      'recipe-costing-software.html',
      'invoice-scanning-for-chefs.html',
      'recipe-scanning-for-chefs.html'
    ];
    for (const slug of seoPages) {
      const seo = await browser.newPage({viewport,deviceScaleFactor:1});
      const issues = [];
      seo.on('pageerror', e=>issues.push(e.message));
      seo.on('console', e=>{if(e.type()==='error' && /Content Security Policy|violates.*directive/i.test(e.text())) issues.push(e.text());});
      const reply = await seo.goto(origin+'/'+slug,{waitUntil:'networkidle'});
      check(reply.status()===200,slug+' HTTP status is not 200');
      check(await seo.locator('h1').count()===1,slug+' needs one H1');
      check(await seo.locator('h1').isVisible(),slug+' H1 not visible');
      check(await seo.locator('link[rel="canonical"]').getAttribute('href')==='https://miseenprice.co.uk/'+slug.replace(/\.html$/,''),slug+' canonical changed');
      check(await seo.locator('img[src="/brand-header.webp"]').first().isVisible(),slug+' branded logo missing');
      check(await seo.locator('link[href="./seo-premium.css"]').count()===1,slug+' premium stylesheet missing');
      if (slug !== 'recipe-scanning-for-chefs.html') {
        const image=seo.locator('.premium-visual img').first();
        if (slug==='free-recipe-costing-calculator.html') {
          const field=await seo.locator('#recipeName').boundingBox();
          check(field?.y+field?.height<viewport.height*0.75, 'usable recipe inputs must be above the fold');
          check(await seo.locator('#demoForm').evaluate(form=>Boolean(form.compareDocumentPosition(document.querySelector('.premium-visual'))&Node.DOCUMENT_POSITION_FOLLOWING)),'calculator must precede the promotional screenshot');
          await image.scrollIntoViewIfNeeded();
          await image.evaluate(img=>img.decode());
        }
        const shot=await image.evaluate(i=>({ready:i.complete,width:i.naturalWidth,visible:!!i.getClientRects().length}));
        check(shot.ready&&shot.width>0&&shot.visible,slug+' product screenshot not loaded');
      }
      if (slug === 'recipe-costing-software.html') {
        const demo=seo.locator('.supplier-demo');
        const figures=demo.locator('figure img');
        check(await figures.count()===2,'supplier demo needs two real app screens');
        for (const image of await figures.all()) {
          await image.scrollIntoViewIfNeeded();
          await image.evaluate(img=>img.decode());
          check(await image.evaluate(img=>img.naturalWidth>0&&img.alt.length>0),'supplier demo screenshot or description missing');
        }
        const proofJump=seo.locator('.hero a[href="#food-costing-software"]');
        check(await proofJump.count()===1 && await proofJump.isVisible(),'software hero must link directly to the app proof');
        const tryCurry=demo.getByRole('link',{name:'Try the curry example in the free calculator',exact:true});
        const curryLink='/free-recipe-costing-calculator?example=rice-price-change#try-recipe';
        check(await tryCurry.getAttribute('href')===curryLink,'supplier proof must link directly to the matching editable curry');
        const curry=await browser.newPage({viewport});
        try {
          await curry.addInitScript(()=>localStorage.setItem('mep-analytics-consent-v1',JSON.stringify({value:'rejected',at:Date.now()})));
          await curry.route('**/*',route=>route.request().url().startsWith(origin+'/') ? route.continue() : route.abort());
          await curry.goto(origin+'/recipe-costing-software');
          await curry.getByRole('link',{name:'See one supplier price change affect two dishes in the app'}).click();
          check(await curry.locator(':target').getAttribute('id')==='food-costing-software', 'hero jump must reach the actual app proof');
          await curry.getByRole('link',{name:'Cost these 20 steak pies in the free calculator'}).click();
          await curry.locator('#pieExampleStatus').waitFor({state:'visible'});
          check(await curry.locator('#batchCost').textContent()==='£54.00' && await curry.locator('#portionCost').textContent()==='£2.70' && await curry.locator('#gpPercent').textContent()==='70.0%','Steak pie costing example');
          await curry.locator('.demo-ingredient').first().locator('input[type="number"]').nth(2).fill('50');
          check(await curry.locator('#portionCost').textContent()==='£2.90' && await curry.locator('#gpPercent').textContent()==='67.8%','Repriced pies must match the guide');
          await curry.goto(origin+'/recipe-costing-software');
          const impact = curry.locator('#menu-impact');
          const change = impact.locator('#impact-cost');
          const combined = impact.locator('#impact-gp');
          check(await change.textContent()==='£4.40 more' && await combined.textContent()==='70% → 69.39%', 'combined food GP must use total sales');
          await impact.locator('#bag-price').fill('7.50');
          check(await change.textContent()==='£4.40 less', 'lower supplier price should save money');
          await impact.locator('#pudding-count').fill('0');
          check(await combined.textContent()==='70% → 70.63%', 'single dish GP');
          await impact.locator('#curry-count').fill('0');
          check(await change.isHidden(), 'no GP without sales');
          await impact.locator('#curry-count').fill('1.5');
          check(await change.isHidden(), 'fractional sales are invalid');
          await impact.locator('#impact-reset').click();
          check(await change.textContent()==='£4.40 more', 'reset must restore the example');
          await impact.locator('#bag-price').fill('10.01');
          check(await change.textContent()==='£0.02 more', 'round only after combining dishes');
          await impact.locator('#bag-price').fill('');
          check(await change.isHidden(), 'invalid pack price must clear results');
          await curry.getByRole('link',{name:'Try the curry example in the free calculator',exact:true}).click();
          check(curry.url()===origin+curryLink,'supplier proof link must navigate to the matching preset');
          await curry.locator('#ricePriceExampleStatus').waitFor({state:'visible'});
          check(await curry.locator('#recipeName').inputValue()==='Chicken curry with rice (example)' && await curry.locator('#sellPrice').inputValue()==='8.00','curry example seeded the wrong dish or price');
          const ricePack=curry.locator('.demo-ingredient').first().locator('input[type="number"]').nth(2);
          check(await ricePack.inputValue()==='10.00' && await curry.locator('#portionCost').textContent()==='£2.40' && await curry.locator('#gpPercent').textContent()==='70.0%', 'curry base cost and GP');
          await ricePack.fill('12.50');
          check(await curry.locator('#portionCost').textContent()==='£2.45' && await curry.locator('#gpPercent').textContent()==='69.4%','editable curry must reproduce the cost rise shown on the real app screen');
          await curry.goto(origin+'/free-recipe-costing-calculator?example=rice-price-change&example=burger#try-recipe');
          check(await curry.locator('#ricePriceExampleStatus').isHidden() && await curry.locator('#batchCost').textContent()==='£5.20','repeated example parameters must fall back to the default');
        } finally {
          await curry.close();
        }
      }
      if (slug === 'invoice-scanning-for-chefs.html' || slug === 'restaurant-supplier-price-tracking.html') {
        check(await seo.locator('main a[href="/recipe-costing-software#food-costing-software"]').count()===1,slug+' missing link to actual supplier-price example');
      }
      if (slug === 'free-recipe-costing-calculator.html') {
        check(await seo.locator('main a[href="/recipe-costing-software"]').count()>=1,slug+' missing link to full costing software');
        check(await seo.locator('a[href="#try-recipe"]').count()>=1,slug+' in-page calculator link missing');
        check(await seo.locator('#demoForm').isVisible(),slug+' real calculator not visible');
        await seo.waitForFunction(()=>document.querySelector('#gpPercent')?.textContent?.includes('%'));
        check((await seo.locator('#batchCost').textContent())==='£5.20',slug+' incorrect initial batch cost');
        check((await seo.locator('#gpPercent').textContent())==='89.6%',slug+' incorrect initial GP');
        await seo.locator('#addIngredient').click();
        check(await seo.locator('.demo-ingredient').count()===4,slug+' add-ingredient action failed');
        await seo.locator('.demo-ingredient').last().locator('input[type="text"]').fill('Butter');
        const newInputs=seo.locator('.demo-ingredient').last().locator('input[type="number"]');
        check(await newInputs.nth(2).inputValue()===''&&await seo.locator('#gpPercent').textContent()==='—','name alone must not imply a free pack');
        await newInputs.nth(0).fill('1000');await newInputs.nth(1).fill('1');
        check(await newInputs.nth(2).getAttribute('aria-invalid')==='true','missing price must be marked');
        await newInputs.nth(2).fill('6');
        check(await seo.locator('#gpPercent').textContent()==='77.6%','new ingredient must affect cost');
        await newInputs.nth(2).fill('0');
        check((await seo.locator('#demoError').textContent())==='',slug+' explicit zero pack rejected');
        await seo.locator('#sellPrice').fill('0');
        check((await seo.locator('#demoError').textContent())==='',slug+' zero selling price blocked costing');
        check((await seo.locator('#portionCost').textContent())==='£0.52',slug+' cost per portion incorrect without selling price');
        check((await seo.locator('#foodCostPercent').textContent())==='—',slug+' food cost percentage shown without selling price');
        await seo.locator('#sellPrice').fill('5');
        await seo.locator('.demo-ingredient').last().locator('.demo-remove').click();
        check(await seo.locator('.demo-ingredient').count()===3,slug+' remove-ingredient action failed');
        check((await seo.locator('#gpPercent').textContent())==='89.6%',slug+' GP did not recover');
        // Reproduce the visible worked example in the actual calculator.
        const exampleRows = await seo.locator('#soup-costing-ingredients tbody tr').evaluateAll(rows=>rows.map(row=>[...row.children].map(cell=>cell.textContent.trim())));
        check(exampleRows.length===9, 'worked example needs all nine ingredients, including bread and butter');
        check(await seo.locator('.walkthrough-disclosure').textContent().then(t=>t.includes('Illustrative example.')&&t.includes('sample pack prices')&&t.includes('assumed yield')), 'sample prices must be disclosed');
        const measure = text => { const m=text.match(/^([\d.]+) (kg|g|ml|l|each)$/); if(!m)throw Error('Invalid worked quantity: '+text);return {value:m[1],unit:m[2],base:Number(m[1])*(m[2]==='kg'||m[2]==='l'?1000:1)}; };
        let exampleTotal=0;
        for(const [name,used,pack,price,cost] of exampleRows){
          const calculated=measure(used).base/measure(pack).base*Number(price.replace('£',''));
          check(Math.abs(calculated-Number(cost.replace('£','')))<0.000001, 'incorrect visible ingredient cost: '+name);
          exampleTotal+=calculated;
        }
        check(Math.abs(exampleTotal-24)<0.000001, 'visible ingredient table must total £24');
        const chooseDish = async key => {
          await seo.locator('#dishExamples summary').click();
          await seo.locator('[data-dish="'+key+'"]').click();
        };
        await seo.locator('#recipeName').fill('Keep this dish');
        seo.once('dialog',dialog=>dialog.dismiss());
        await chooseDish('burger');
        check(await seo.locator('#recipeName').inputValue()==='Keep this dish','cancel example switch preserves edits');
        await seo.locator('#dishExamples summary').click();
        seo.once('dialog',dialog=>dialog.accept());
        for (const [key,cost] of [['burger','£2.80'],['rice-price-change','£2.40'],['loaded-fries','£1.16'],['steak-pies','£2.70']]) {
          await chooseDish(key);
          check(await seo.locator('#portionCost').textContent()===cost,'on-page preset cost '+key);
          check(await seo.locator('#demoForm [id$="ExampleStatus"]:not([hidden]):not(#soupExampleStatus)').count()===1,'only active dish should be labelled');
        }
        const loadSoup=seo.getByRole('button',{name:'Load 20-portion soup example'});
        await seo.locator('#recipeName').fill('My own soup');
        seo.once('dialog',dialog=>dialog.dismiss());
        await loadSoup.click();
        check(await seo.locator('#recipeName').inputValue()==='My own soup', 'cancelling must preserve user edits');
        check(await seo.locator('.demo-ingredient').count()===5, 'cancelling must preserve ingredients');
        await seo.route('https://www.googletagmanager.com/**',route=>route.fulfill({body:'',contentType:'text/javascript'}));
        await seo.getByRole('button',{name:'Accept analytics',exact:true}).click();
        const calculatorEvents=()=>seo.evaluate(()=>window.dataLayer.filter(event=>event[0]==='event' && event[1].startsWith('calculator_')).map(event=>event[1]));
        seo.once('dialog',dialog=>dialog.accept());
        await loadSoup.click();
        check(await seo.locator('.demo-ingredient').count()===exampleRows.length, 'example must load all nine table ingredients');
        check(await seo.locator('#recipeName').inputValue()==='Tomato soup, bread and butter', 'example name missing');
        check(await seo.locator('#portions').inputValue()==='20'&&await seo.locator('#sellPrice').inputValue()==='4.00', 'example portions and sale price missing');
        check((await calculatorEvents()).length===0, 'loading preset must not generate a calculator analytics event');
        check(await seo.locator('#batchCost').textContent()==='£24.00', 'worked example batch cost');
        check(await seo.locator('#portionCost').textContent()==='£1.20', 'worked example portion cost');
        check(await seo.locator('#gpValue').textContent()==='£2.80', 'worked example cash GP');
        check(await seo.locator('#gpPercent').textContent()==='70.0%', 'worked example GP');
        await seo.locator('.demo-ingredient').first().locator('input[type="number"]').nth(2).fill('15');
        check((await calculatorEvents()).includes('calculator_result_viewed'), 'an actual user price edit must still count');
        await seo.locator('.demo-ingredient').first().locator('input[type="number"]').nth(2).fill('12.50');
        await seo.locator('#portions').fill('18');
        check(await seo.locator('#portionCost').textContent()==='£1.33', 'reduced yield must change portion cost');
        await seo.locator('#portions').fill('20');
        await seo.locator('.demo-ingredient').first().locator('input[type="number"]').nth(2).fill('15');
        check(await seo.locator('#batchCost').textContent()==='£26.00', 'tomato pack increase must add £2 to batch');
        check(await seo.locator('#portionCost').textContent()==='£1.30', 'changed-price portion cost');
        check(await seo.locator('#gpPercent').textContent()==='67.5%', 'changed-price GP');
        check(Math.ceil((1.30/(1-0.70))*100)/100===4.34, 'target selling price must round upwards');
        check((4.33-1.30)/4.33*100<70, '£4.33 does not reach the unrounded target');
        check(await seo.locator('.costing-walkthrough').textContent().then(t=>t.includes('£4.34')&&t.includes('2.5 percentage points')), 'written target/GP change explanation');
        const exampleTableLayout=await seo.locator('.walkthrough-table-scroll').evaluate(e=>({width:e.clientWidth,scroll:e.scrollWidth,overflow:getComputedStyle(e).overflowX}));
        check(exampleTableLayout.overflow==='auto', 'mobile table must scroll within its container');
      } else {
        if (slug === 'recipe-scanning-for-chefs.html') {
          check(await seo.locator('a[href="/free-recipe-costing-calculator#try-recipe"]').count()===1,slug+' public calculator link missing');
          check(await seo.locator('#review-title').isVisible(),slug+' manual review explanation missing');
        } else if (['restaurant-menu-pricing-guide.html','food-gp-calculator.html'].includes(slug)) {
          check(await seo.locator('a[href="./free-recipe-costing-calculator#try-recipe"]').count()>=1,slug+' dedicated calculator link missing');
          if (slug === 'restaurant-menu-pricing-guide.html') {
            const cells = await seo.locator('#menu-pricing-example td').allTextContents();
            const number = text => Number(text.match(/[0-9]+(?:\.[0-9]+)?/)?.[0]);
            const cost = number(cells[0]), target = number(cells[1]), price = number(cells[2]);
            check(Number.isFinite(cost) && cost > 0 && target > 0 && target < 100 && price > 0, 'menu pricing example needs valid visible inputs');
            check((price-cost)/price*100 >= target, 'published menu price must actually meet its target GP');
            check((price-0.01-cost)/(price-0.01)*100 < target, 'menu price should be the minimum whole-penny price meeting the target');
            check(await seo.locator('#menu-costing-definition').isVisible(), 'menu costing definition missing');
            const salesMix = seo.locator('section[aria-labelledby="menu-food-gp-sales-mix"]');
            const salesMixText = await salesMix.textContent();
            check(await salesMix.isVisible() && ['£1,360', '£420', '69.1%', '65%', '£1,840', '£780', '57.6%', '£1,060'].every(value => salesMixText.includes(value)), 'menu guide must show both worked sales mixes');
            check(await seo.locator('a[href="./free-recipe-costing-calculator#soup-costing-walkthrough"]').count() === 1, 'menu guide needs the existing whole-dish costing example');
          }
        } else if (slug === 'recipe-costing-software.html') {
          check(await seo.locator('a[href="/free-recipe-costing-calculator#try-recipe"]').count()>=1,slug+' dedicated calculator link missing');
        } else if (slug === 'catering-recipe-costing.html') {
          check(await seo.locator('a[href="./free-recipe-costing-calculator#try-recipe"]').count()>=2,slug+' both calculator actions must reach the dedicated page');
          check(await seo.locator('a[href="./#try-recipe"]').count()===0,slug+' legacy homepage calculator link remains');
          const value = id => seo.locator('#event-'+id).textContent();
          const field = id => seo.locator('#event-'+id);
          check(await field('cost').isVisible() && (await field('cost').boundingBox()).y < viewport.height, 'catering inputs should be in view');
          check(await value('per-head')==='£4.00' && await value('price')==='£16.00' &&
                await value('sales')==='£640.00' && await value('profit')==='£480.00','40 guest buffet must match published figures');
          await field('guests').fill('32');
          check(await value('per-head')==='£5.00' && await value('price')==='£20.00','lower covers must reprice buffet');
          await field('guests').fill('40');
          await field('target').fill('70');
          check(await value('price')==='£13.34' && await value('sales')==='£533.60','round selling price up before totalling');
          const canapes = seo.locator('section').filter({has:seo.locator('#canapes-cost-per-person')});
          check(await canapes.isVisible() && (await canapes.textContent()).includes('£5.40 per guest'), 'canapés example must display its example price');
          await field('cost').fill('151.20');
          await field('guests').fill('80');
          await field('target').fill('65');
          check(await value('per-head')==='£1.89' && await value('price')==='£5.40' &&
                await value('sales')==='£432.00' && await value('profit')==='£280.80','canapés example must match the published price');
          await field('target').fill('70');
          await field('cost').fill('100');
          await field('guests').fill('3');
          check(await value('price')==='£111.12','avoid rounding ingredient cost first');
          for (const [key, bad] of [['cost','0'],['cost','2.001'],['guests','0'],['guests','2.5'],['target','-1'],['target','100']]) {
            await field('reset').click();
            await field(key).fill(bad);
            check(await field('output').isHidden() && await field('message').isVisible(),'invalid '+key+' must hide stale results');
          }
          await field('clear').click();
          check(await field('output').isHidden() && await field('cost').inputValue()==='', 'clear example');
          await field('reset').click();
          check(await value('price')==='£16.00' && await field('output').isVisible(), 'load example');
          check(await seo.locator('.event-next a.seo-button').getAttribute('href')==='https://app.miseenprice.co.uk/?intent=trial','catering trial route must exclude event values');
          check(await seo.locator('.event-next a[href="/recipe-costing-software"]').isVisible(), 'repeat catering jobs must link to the software overview');
          check(await seo.getByRole('link', {name:'free recipe costing calculator', exact:true}).getAttribute('href') === './free-recipe-costing-calculator#try-recipe', 'buffet example must link directly to the free recipe tool');
        } else {
          check(await seo.locator('a[href="./free-recipe-costing-calculator#try-recipe"]').count()>=1,slug+' free calculator link missing');
        }
      }
      check(await seo.locator('a[href="https://app.miseenprice.co.uk/?intent=trial"]').count()>=1,slug+' app trial link missing');
      const layout=await seo.evaluate(()=>({scroll:document.documentElement.scrollWidth,client:document.documentElement.clientWidth}));
      check(layout.scroll<=layout.client+2,slug+' overflows '+viewport.width+'px: '+JSON.stringify(layout));
      check(issues.length===0,slug+' JavaScript errors '+issues.join('; '));
      await seo.close();
    }
    if (viewport.width === 390) {
      for (const width of [320, 390]) {
        const yieldGuide = await browser.newPage({viewport: {...viewport, width}});
        try {
          await yieldGuide.goto(origin+'/food-truck-menu-costing#street-food-batch-yield', {waitUntil:'domcontentloaded'});
          const workedYield = yieldGuide.locator('section[aria-labelledby="street-food-batch-yield"]');
          check(await workedYield.isVisible() && await yieldGuide.locator(':target').getAttribute('id')==='street-food-batch-yield', 'saleable yield example must be visible and directly linkable');
          const numbers = (await workedYield.locator('strong').allTextContents()).map(s => Number.parseFloat(s.replace('£','')));
          const total = 20 + 28;
          check(numbers.length===4 && numbers[0]===total && numbers[1]===total/40 && numbers[2]===total/32 &&
            numbers[3]===Math.round((total/32-total/40)*100), 'saleable yield example arithmetic');
          const layout = await yieldGuide.evaluate(() => ({scroll:document.documentElement.scrollWidth, client:document.documentElement.clientWidth}));
          check(layout.scroll<=layout.client+2, 'street-food guide overflows '+width+'px: '+JSON.stringify(layout));
          check(await yieldGuide.getByRole('link',{name:'Try the burger example',exact:true}).getAttribute('href')==='./free-recipe-costing-calculator?example=burger#try-recipe', 'burger example link changed');
          await workedYield.getByRole('link',{name:'free recipe calculator',exact:true}).click();
          check(new URL(yieldGuide.url()).pathname==='/free-recipe-costing-calculator' && new URL(yieldGuide.url()).hash==='#try-recipe' &&
            await yieldGuide.locator('#demoForm').isVisible(), 'saleable yield CTA must reach the working calculator');
        } finally {
          await yieldGuide.close();
        }
      }
    }
    // Simulate tab outcomes without loading the app or sending analytics.
    const handoff = await browser.newPage({viewport});
    try {
      await handoff.route('**/*', route => route.request().url().startsWith(origin+'/') ? route.continue() : route.abort());
      await handoff.addInitScript(() => {
        localStorage.setItem('mep-analytics-consent-v1', JSON.stringify({value:'accepted', at:Date.now()}));
        window.open = () => null;
      });
      for (const path of ['/', '/free-recipe-costing-calculator']) {
        await handoff.goto(origin+path);
        const counts = () => handoff.evaluate(() => {
          const events = window.dataLayer.filter(e => e[0] === 'event');
          return ['trial_cta_click','app_link_click'].map(name => events.filter(e => e[1] === name).length).join('/');
        });
        const tap = () => handoff.locator('#carryDish').evaluate(a => a.click());
        const portions = handoff.locator('#portions');
        const previous = await portions.inputValue();
        await portions.fill('0');
        await tap();
        check(await counts()==='0/0', 'invalid dish must not count as a trial click');
        await portions.fill(previous);
        await tap();
        check(await counts()==='0/0', 'blocked pop-up must not count as a trial click');
        const fallback = handoff.locator('#dishTransferStatus a');
        check(await fallback.count()===1, 'blocked tab must offer same-tab signup');
        await fallback.evaluate(a => {
          a.addEventListener('click', e => e.preventDefault(), {once:true});
          a.click();
        });
        check(await counts()==='1/1', 'fallback link counts once');
        await handoff.evaluate(() => { window.open = () => ({closed:false, focus(){}}); });
        await tap();
        await tap();
        check(await counts()==='2/2', 'one tab and a waiting tap add only one click');
        const outcomes = await handoff.evaluate(() => window.dataLayer.filter(e=>e[1]==='calculator_transfer').map(e=>e[2].outcome));
        check(await handoff.evaluate(() => window.dataLayer.some(e => e[1]==='trial_cta_click' && e[2].cta_location==='calculator_fallback')), 'fallback has its own location');
        check(outcomes.join(',')==='invalid,blocked,waiting', 'retain diagnostics separately');
      }
    } finally { await handoff.close(); }

    // Follow the real street-food CTA and verify the worked figures stay editable.
    const fries = await browser.newPage({viewport});
    await fries.goto(origin+'/food-truck-menu-costing', {waitUntil:'domcontentloaded'});
    const burger = await browser.newPage({viewport});
    try {
      await burger.goto(origin+'/food-truck-menu-costing');
      const hero = burger.locator('.premium-hero');
      check(await hero.getByRole('link',{name:'Cost a different dish free'}).getAttribute('href')==='./free-recipe-costing-calculator#try-recipe', 'keep a direct route to the general calculator');
      await hero.getByRole('link',{name:'Cost a burger with your prices'}).click();
      await burger.locator('#burgerExampleStatus').waitFor({state:'visible'});
      check(await burger.locator('#portionCost').textContent()==='£2.80' && await burger.locator('#gpPercent').textContent()==='70.5%', 'burger must match the guide');
    } finally { await burger.close(); }
    const pitch = fries.locator('#pitch-tool');
    const figures = () => pitch.locator('strong').allTextContents();
    check(await pitch.isVisible() && (await figures()).join('|')==='£6.45|47|£87.00','pitch fee example');
    const volume = pitch.getByLabel('Expected servings sold');
    await volume.fill('46');
    check((await figures())[2]==='-£3.30','below break even');
    await volume.fill('47');
    check((await figures())[2]==='£3.15','above break even');
    await volume.fill('1.5');
    check(!(await figures()).length,'invalid servings must clear stale totals');
    await volume.fill('60');
    await pitch.getByLabel('Selling price per serving').fill('3.05');
    check((await figures())[1]==='No positive sales volume breaks even','zero contribution');
    await pitch.getByRole('button').click();
    check((await figures())[1]==='47','reset trading example');
    const traderOffer = fries.locator('section[aria-labelledby="keep-trading-costs-current"]');
    check(await traderOffer.isVisible() && (await traderOffer.textContent()).includes('update that pack once'), 'street-food app offer must explain retained costing');
    const offerCopy = await traderOffer.textContent();
    check(offerCopy.includes('14 days, no card required') && offerCopy.includes('no automatic charge'), 'street-food app offer must explain trial terms');
    check(await traderOffer.getByRole('link',{name:'Try the full app free',exact:false}).getAttribute('href')==='https://app.miseenprice.co.uk/?intent=trial', 'street-food app offer must use existing signup');
    check(await fries.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2), 'street-food guide overflows at '+viewport.width+'px');
    const rowsInGuide = await fries.locator('[aria-label="Loaded fries ingredient costs"] tbody tr th').allTextContents();
    await fries.getByRole('link',{name:'Try the loaded fries example',exact:true}).click();
    check(new URL(fries.url()).search==='?example=loaded-fries' && new URL(fries.url()).hash==='#try-recipe','fries CTA must open the seeded calculator');
    await fries.locator('#loadedFriesExampleStatus').waitFor({state:'visible'});
    check(await fries.locator('#recipeName').inputValue()==='Loaded fries (example)','fries recipe name missing');
    check(await fries.locator('#portions').inputValue()==='1' && await fries.locator('#sellPrice').inputValue()==='6.00','fries preset yield or sale price mismatch');
    const seededNames=await fries.locator('.demo-ingredient input[type="text"]').evaluateAll(inputs=>inputs.map(input=>input.value));
    check(JSON.stringify(seededNames)===JSON.stringify(rowsInGuide.slice(0,-1)),'fries preset ingredients must match the guide');
    check(await fries.locator('#portionCost').textContent()==='£1.16','fries base portion cost');
    check(await fries.locator('#gpValue').textContent()==='£4.84' && await fries.locator('#gpPercent').textContent()==='80.7%','fries base food GP');
    await fries.locator('#comparePack summary').click();
    const trialContrast = await fries.locator('#carryDish').evaluate(link => {
      const style = getComputedStyle(link);
      const luminance = colour => {
        const [r, g, b] = colour.match(/[0-9]+/g).slice(0,3).map(n => Number(n) / 255)
          .map(x => x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4);
        return 0.2126*r + 0.7152*g + 0.0722*b;
      };
      const fg = luminance(style.color), bg = luminance(style.backgroundColor);
      return (Math.max(fg, bg) + 0.05) / (Math.min(fg, bg) + 0.05);
    });
    check(trialContrast >= 4.5, 'trial action needs readable foreground and background contrast');
    const projected = fries.locator('#compareImpact');
    const newPack = fries.locator('#comparePrice');
    await newPack.fill('6');
    check((await projected.innerText()).includes('£10.00 more across 100 portions. New cost per portion £1.26. Food GP at the same selling price 79.0%'), 'fries comparison must calculate cost and GP');
    check(await fries.locator('#portionCost').innerText()==='£1.16','comparison must leave live recipe unchanged');
    await newPack.fill('4');
    check((await projected.innerText()).includes('£10.00 less'), 'lower price must show a saving');
    await fries.locator('#compareIngredient').selectOption({index:1});
    check(await newPack.inputValue()==='' && await projected.textContent()==='', 'changing ingredient clears previous comparison');
    await newPack.fill('8.01');
    check((await projected.innerText()).includes('£0.05 more'), 'sub-penny deltas must be scaled before rounding');
    await fries.locator('.demo-ingredient').first().locator('input[type="number"]').nth(2).fill('6');
    check(await fries.locator('#portionCost').textContent()==='£1.26' && await fries.locator('#gpPercent').textContent()==='79.0%','editing the fries pack price must recalculate the real result');
    await fries.goto(origin+'/free-recipe-costing-calculator?example=loaded-fries&example=burger#try-recipe');
    check(await fries.locator('#loadedFriesExampleStatus').isHidden() && await fries.locator('#burgerExampleStatus').isHidden(),'mixed duplicate example query must not load any preset');
    check(await fries.locator('#batchCost').textContent()==='£5.20','mixed query must keep the default recipe');
    await fries.locator('#startDish').click();
    check(await fries.locator('.demo-ingredient').count()===1 && await fries.locator('#sellPrice').inputValue()==='', 'personal costing starts with one empty row without a price');
    check(await fries.locator('#comparePack').isHidden(), 'an incomplete recipe cannot offer price projections');
    const own = fries.locator('.demo-ingredient');
    await own.locator('input[type="text"]').fill('Cheddar');
    const ownNumbers = own.locator('input[type="number"]');
    await ownNumbers.nth(0).fill('50');
    await ownNumbers.nth(1).fill('1');
    await ownNumbers.nth(2).fill('8');
    check((await fries.locator('#portionJump').textContent()).includes('£0.40'), 'single ingredient in g from kg pack');
    fries.once('dialog', dialog=>dialog.dismiss());
    await fries.locator('#startDish').click();
    check(await fries.locator('#portionCost').textContent()==='£0.40', 'cancelling reset must preserve costing');
    await fries.close();
    const gpPage = await browser.newPage({viewport});
    await gpPage.goto(origin+'/food-gp-calculator.html');
    const gpNext = gpPage.locator('#gp-next-step');
    check(await gpNext.isVisible() && (await gpNext.textContent()).includes('changing the portion size or the selling price'), 'GP result should give a practical next step');
    const gpTrial = gpPage.locator('#gp-next-step + a');
    check(await gpTrial.getAttribute('href')==='https://app.miseenprice.co.uk/?intent=trial', 'GP trial must open signup without forwarding entered figures');
    check((await gpPage.locator('#gp-next-step + a + p').textContent()).includes('These figures stay on this page'), 'GP tool must not imply a calculation handoff');
    const gpPrice = gpPage.locator('#gp-price');
    const gpCost = gpPage.locator('#gp-cost');
    const gpPercent = gpPage.locator('#gp-percent');
    check(await gpCost.isVisible(), 'food GP inputs must be visible');
    check(await gpPercent.textContent() === '70%', 'default food GP');
    await gpCost.fill('15');
    check(await gpPercent.textContent() === '-25%', 'loss-making dish GP');
    check(await gpPage.locator('#gp-cash').textContent() === '-£3.00', 'loss-making dish cash GP');
    check(await gpPage.locator('#gp-food-cost').textContent() === '125%', 'loss-making dish food cost');
    await gpPrice.fill('0');
    check(await gpPercent.textContent() === '—', 'invalid price must clear previous GP');
    await gpPrice.fill('20');
    await gpCost.fill('0');
    check(await gpPercent.textContent() === '100%', 'zero ingredient cost is valid');
    await gpCost.fill('');
    check(await gpPercent.textContent() === '—', 'blank cost must clear previous GP');
    check(await gpPage.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 2), 'food GP page horizontal overflow');
    await gpPage.close();
    const legacy = await browser.newPage({viewport,deviceScaleFactor:1});
    await legacy.goto(origin+'/one-recipe-demo', {waitUntil:'networkidle'});
    check(await legacy.locator('link[rel="canonical"]').getAttribute('href')==='https://miseenprice.co.uk/free-recipe-costing-calculator', 'legacy demo canonical must point to the fuller calculator');
    check(await legacy.locator('#demoForm').isVisible(), 'legacy demo must stay usable');
    await legacy.waitForFunction(()=>document.querySelector('#gpPercent')?.textContent?.includes('%'));
    check(await legacy.locator('#batchCost').textContent()==='£5.20', 'legacy batch calculation changed');
    await legacy.locator('#sellPrice').fill('10');
    check(await legacy.locator('#gpPercent').textContent()==='94.8%', 'legacy GP interaction changed');
    await legacy.locator('#addIngredient').click();
    check(await legacy.locator('.demo-ingredient').count()===4, 'legacy add ingredient failed');
    await legacy.locator('.demo-ingredient').last().getByRole('button',{name:'Remove ingredient'}).click();
    check(await legacy.locator('.demo-ingredient').count()===3, 'legacy remove ingredient failed');
    await legacy.close();
    const templatePage = await browser.newPage({viewport,deviceScaleFactor:1});
    const templateErrors=[];
    templatePage.on('pageerror', e=>templateErrors.push(e.message));
    templatePage.on('console', e=>{if(e.type()==='error' && /Content Security Policy|violates.*directive/i.test(e.text())) templateErrors.push(e.text());});
    const templateResponse=await templatePage.goto(origin+'/recipe-costing-spreadsheet-template.html',{waitUntil:'networkidle'});
    check(templateResponse.status()===200,'template page not found');
    check(await templatePage.locator('h1').count()===1,'template page H1 missing');
    check(await templatePage.locator('link[rel="canonical"]').getAttribute('href')==='https://miseenprice.co.uk/recipe-costing-spreadsheet-template','template canonical wrong');
    check(await templatePage.locator('img[src="/brand-header.webp"]').first().isVisible(),'template brand missing');
    check(await templatePage.locator('a[href="./recipe-costing-template.csv"]').count()===1,'CSV download link missing');
    const workbook = templatePage.getByRole('link',{name:'Download Excel workbook (.xlsx) ↓',exact:true});
    check(await workbook.isVisible(),'Excel workbook download missing');
    check(await workbook.getAttribute('href')==='./recipe-costing-template.xlsx','Excel workbook URL changed');
    const [download] = await Promise.all([templatePage.waitForEvent('download'), workbook.click()]);
    check(download.suggestedFilename()==='recipe-costing-template.xlsx' && await download.failure()===null,'Excel workbook download failed');
    const xlsx = await readFile(await download.path());
    check(xlsx.readUInt32LE(0)===0x04034b50 && xlsx.includes(Buffer.from('xl/worksheets/sheet1.xml')), 'Excel download is not a workbook');
    check(await templatePage.getByText('The app cannot open an XLSX file or a whole recipe book.',{exact:false}).isVisible(),'App CSV requirement missing');

    const csvResponse=await templatePage.request.get(origin+'/recipe-costing-template.csv');
    check(csvResponse.status()===200,'CSV file not served');
    const csvBody=await csvResponse.text();
    check(csvBody.includes('Ingredient cost GBP') && csvBody.includes('COUNT(C41:E41)<>3') && csvBody.includes('SUM(F2:F41)/G2') && csvBody.includes('COUNTIF(F2:F41') && csvBody.includes('I2<=0'), 'CSV guarded costing formulas or headers missing');
    const templateWidth=await templatePage.evaluate(()=>({scroll:document.documentElement.scrollWidth,client:document.documentElement.clientWidth}));
    check(templateWidth.scroll<=templateWidth.client+2,'template mobile overflow '+viewport.width+': '+JSON.stringify(templateWidth));
    check(await templatePage.locator('.template-hero').evaluate(e=>parseFloat(getComputedStyle(e).borderRadius))===22,'template stylesheet blocked or missing');
    check(templateErrors.length===0,'template browser errors '+templateErrors.join('; '));
    await templatePage.close();
    const dishes = await browser.newPage({viewport});
    for (const [id, status, cost] of [
      ['pies','pieExampleStatus','£2.70'], ['burger','burgerExampleStatus','£2.80'],
      ['curry','ricePriceExampleStatus','£2.40'], ['fries','loadedFriesExampleStatus','£1.16']
    ]) {
      await dishes.goto(origin+'/recipe-costing-examples');
      check(await dishes.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'example page overflow');
      await dishes.locator('#'+id+' .seo-button').click();
      await dishes.locator('#'+status).waitFor({state:'visible'});
      check(await dishes.locator('#portionCost').textContent()===cost,'wrong example cost for '+id);
    }
    await dishes.close();
    await page.close();
    console.log('PASS',browserType.name(),viewport.width+'x'+viewport.height,'checks',count,'screenshots',assetResults.map(x=>x.width+'x'+x.height).join(','));
  } finally {await browser.close();}
}
try {
  for(const engine of [chromium,webkit]) for(const viewport of [{width:1440,height:900},{width:390,height:844}]) await run(engine,viewport);
  console.log('MARKETING HOMEPAGE BROWSER TESTS PASSED:',count,'assertions');
} catch(err) {console.error('MARKETING HOMEPAGE BROWSER TEST FAILED:',err.stack||err);process.exitCode=1;}
finally {await new Promise(ok=>server.close(ok));}
