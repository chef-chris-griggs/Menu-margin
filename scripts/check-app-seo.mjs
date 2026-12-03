import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';

const appOrigin = 'https://app.miseenprice.co.uk';
const helpCanonical = appOrigin + '/help';
const sitemapCanonical = appOrigin + '/sitemap.xml';
const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const supportPages = [
  'index.html',
  'catering-recipe-costing.html',
  'food-gp-calculator.html',
  'food-truck-menu-costing.html',
  'free-recipe-costing-calculator.html',
  'restaurant-menu-pricing-guide.html',
  'website-privacy.html',
];
const legacySupport = /https:\/\/app\.miseenprice\.co\.uk\/(?:help|privacy|terms)\.html(?=["'#?])/i;

function checkRecognisableAssets(robots, sitemap) {
  const activeRules = robots.split(/\r?\n/).map((line) => line.trim()).filter((line) => line && !line.startsWith('#'));
  assert.deepEqual(activeRules, ['User-agent: *', 'Allow: /', `Sitemap: ${sitemapCanonical}`],
    'The app robots file must advertise only its sitemap and preserve the current open crawl policy');
  assert.match(sitemap, /<urlset xmlns="http:\/\/www\.sitemaps\.org\/schemas\/sitemap\/0\.9">/);
  assert.deepEqual([...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1]),
    [helpCanonical], 'The app sitemap must list only canonical public Help, not the account/app/legacy entry points');
}

checkRecognisableAssets(read('../robots.txt'), read('../sitemap.xml'));
assert(read('../help.html').includes(`rel="canonical" href="${helpCanonical}"`), 'App sitemap Help canonical mismatch');
for (const page of supportPages) {
  assert(!legacySupport.test(read(`../marketing/${page}`)), `Remove the redundant .html redirect in marketing/${page}`);
}
console.log('App SEO source checks passed: crawler files, Help canonical and direct cross-site support links');

const { values } = parseArgs({
  options: { 'app-origin': { type: 'string' }, 'marketing-origin': { type: 'string' } },
});
const deployedApp = values['app-origin'];
const deployedMarketing = values['marketing-origin'];
if (deployedApp || deployedMarketing) {
  assert(deployedApp && deployedMarketing, 'Provide both --app-origin and --marketing-origin');
  async function expectDirect(origin, path, mime) {
    const url = new URL(path, origin);
    const response = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(12000) });
    assert.equal(response.status, 200, `Expected direct HTTP 200 for ${url}`);
    assert.match(response.headers.get('content-type') ?? '', mime, `Unexpected content type for ${url}`);
    return response.text();
  }
  const [robots, sitemap, help, privacy, terms, signIn, marketingRobots, marketingSitemap, ...marketing] = await Promise.all([
    expectDirect(deployedApp, '/robots.txt', /^text\/plain\b/i),
    expectDirect(deployedApp, '/sitemap.xml', /^(application|text)\/xml\b/i),
    expectDirect(deployedApp, '/help', /^text\/html\b/i),
    expectDirect(deployedApp, '/privacy', /^text\/html\b/i),
    expectDirect(deployedApp, '/terms', /^text\/html\b/i),
    expectDirect(deployedApp, '/?intent=trial', /^text\/html\b/i),
    expectDirect(deployedMarketing, '/robots.txt', /^text\/plain\b/i),
    expectDirect(deployedMarketing, '/sitemap.xml', /^(application|text)\/xml\b/i),
    ...supportPages.map((page) => expectDirect(deployedMarketing,
      page === 'index.html' ? '/' : `/${page.slice(0, -5)}`, /^text\/html\b/i)),
  ]);
  checkRecognisableAssets(robots, sitemap);
  assert(help.includes(`rel="canonical" href="${helpCanonical}"`), 'Served Help lost its canonical');
  assert.match(privacy, /<title>Privacy/);
  assert.match(terms, /<title>Terms/);
  assert.match(signIn, /id="mmAuthForm"/, 'App trial entry no longer returns the app');
  assert.match(marketingRobots, /^Sitemap: https:\/\/miseenprice\.co\.uk\/sitemap\.xml$/m);
  assert.match(marketingSitemap, /<loc>https:\/\/miseenprice\.co\.uk\/free-recipe-costing-calculator<\/loc>/);
  for (const [index, html] of marketing.entries()) {
    assert(!legacySupport.test(html), `Served marketing page ${supportPages[index]} still links through a .html redirect`);
  }
  console.log('Deployed app and marketing SEO HTTP smoke checks passed');
}
