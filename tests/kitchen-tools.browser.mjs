import {chromium} from 'playwright';
import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
const origin='https://miseenprice.co.uk';
const browser=await chromium.launch();
try{
const cases=[
 ['buffet-pricing','£14.67',0,0],
 ['food-waste-yield','£1.00',2,6],
 ['menu-price-vat','£12.00',1,100],
 ['ingredient-price-increase','£20.00',3,0],
 ['wedding-catering-profit','£1,140.00',0,0],
 ['recipe-scaling','£90.00',0,0]
];
for(const width of [320,390,1280]){
 const page=await browser.newPage({viewport:{width,height:840}});
 const errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',async route=>{
  const u=new URL(route.request().url());
  if(u.origin!==origin)return route.fulfill({contentType:'application/javascript',body:''});
  const name=u.pathname.slice(1);
  const ext=name.split('.').pop();
  const type={css:'text/css',js:'application/javascript',webp:'image/webp'}[ext];
  try{await route.fulfill({contentType:type||'text/html;charset=UTF-8',body:await readFile('marketing/'+name+(type?'':'.html'))});}
  catch{await route.fulfill({status:404})}
 });
 for(const [slug,expected,index,invalid] of cases){
  await page.goto(origin+'/'+slug+'-calculator');
  const first=page.locator('#result strong').first();
  assert.equal(await first.textContent(),expected,slug);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),slug+' overflow');
  const input=page.locator('.fields > label input').nth(index);
  await input.fill(String(invalid));assert.equal(await first.count(),0);
  await page.locator('#reset').click();assert.equal(await first.textContent(),expected);
  const events=()=>page.evaluate(()=>(window.dataLayer||[]).filter(a=>a[1]==='calculator_result_viewed').length);
  assert.equal(await events(),0);
  if(slug==='buffet-pricing'){
    await input.fill('60');assert.equal(await events(),0);
    await page.getByRole('button',{name:'Accept analytics'}).click();
  }
  await input.fill('2');await input.fill('3');
  assert.equal(await events(),1,slug);
  if(slug==='ingredient-price-increase'){
    const link=page.locator('.price-rise-trial a');
    assert.equal(await link.getAttribute('href'),'https://app.miseenprice.co.uk/?intent=trial');
    assert.equal(await page.locator('article a[href="/free-recipe-costing-calculator#try-recipe"]').count(),1);
    const clicks=await link.evaluate(a=>{
      a.addEventListener('click',e=>e.preventDefault(),{once:true});
      a.click();
      return window.dataLayer.filter(e=>e[1]==='trial_cta_click').map(e=>e[2].cta_location);
    });
    assert.deepEqual(clicks,['price_rise_result']);
    assert.equal(await events(),1);
  }
  if(slug==='recipe-scaling'){
    await page.locator('#reset').click();
    assert.match(await page.locator('#result').innerText(),/7,500 g/);
    await page.locator('#add').click();
    assert.equal(await first.count(),0);
    await page.locator('.ingredient button').last().click();
    assert.equal(await first.textContent(),expected);
  }
 }
 await page.goto(origin+'/recipe-costing-spreadsheet-template');
 const formats=await page.evaluate(()=>{
   document.addEventListener('click',e=>e.preventDefault(),true);
   for(const ext of ['csv','xlsx'])document.querySelector('a[href$=".'+ext+'"]').click();
   return window.dataLayer.filter(e=>e[1]==='costing_template_download').map(e=>e[2].file_format)
 });
 assert.deepEqual(formats,['csv','xlsx']);
 assert.deepEqual(errors,[]);
 await page.close();
 console.log('All six tools, analytics consent and download events passed at width '+width);
}
}finally{await browser.close()}
