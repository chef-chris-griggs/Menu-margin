import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', 'marketing');
const origin = 'https://miseenprice.co.uk';
const sitemap = readFileSync(join(root, 'sitemap.xml'), 'utf8');
const robots = readFileSync(join(root, 'robots.txt'), 'utf8');
const urls = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
assert(urls.length > 0, 'Sitemap must include public marketing pages');
assert.equal(new Set(urls).size, urls.length, 'Sitemap has duplicate URLs');
assert(robots.includes(`Sitemap: ${origin}/sitemap.xml`), 'robots.txt sitemap mismatch');

// These pages intentionally share their visible search metadata with WebPage markup.
const sharedWebPageMetadata = new Set([
  'free-recipe-costing-calculator.html',
  'price-per-100g-calculator.html',
  'recipe-scanning-for-chefs.html',
  'what-is-menu-costing.html',
  'catering-recipe-costing.html',
  'recipe-costing-software.html',
]);

function decodeHtmlMetadata(text) {
  const namedEntities = { amp: '&', apos: "'", quot: '"', lt: '<', gt: '>' };
  return text.replace(/&(amp|apos|quot|lt|gt|#\d+|#x[\da-f]+);/gi, (entity, key) => {
    const normalized = key.toLowerCase();
    if (normalized[0] !== '#') return namedEntities[normalized];
    const hex = normalized[1] === 'x';
    const codePoint = Number.parseInt(normalized.slice(hex ? 2 : 1), hex ? 16 : 10);
    return codePoint <= 0x10ffff ? String.fromCodePoint(codePoint) : entity;
  }).trim();
}

for (const url of urls) {
  const parsed = new URL(url);
  assert.equal(parsed.origin, origin, `Sitemap has off-domain URL: ${url}`);
  assert(!parsed.search && !parsed.hash, `Sitemap URL has query or hash: ${url}`);
  assert(!parsed.pathname.endsWith('.html'), `Sitemap must use canonical extensionless URLs: ${url}`);
  const path = parsed.pathname === '/' ? 'index.html' : `${parsed.pathname.slice(1)}.html`;
  const file = join(root, path);
  assert(existsSync(file), `Sitemap page missing: ${path}`);
  const html = readFileSync(file, 'utf8');
  const title = html.match(/<title>([\s\S]*?)<\/title>/i)?.[1]?.trim();
  const description = html.match(/<meta\s+name="description"\s+content="([^"]+)"/i)?.[1];
  const canonical = html.match(/<link\s+rel="canonical"\s+href="([^"]+)"/i)?.[1];
  // Keep the active search experiment intact when updating calculator examples.
  if (path === 'free-recipe-costing-calculator.html') {
    assert.match(title || '', /cost per portion/i, 'Calculator title must state the per-portion outcome');
    assert.match(description || '', /supplier pack prices/i, 'Calculator description must explain pack-price inputs');
    assert.match(description || '', /no sign-up/i, 'Calculator description must explain free access');
  }
  assert(title && title.length > 15, `Missing or weak title: ${path}`);
  assert(description && description.length > 50, `Missing or weak meta description: ${path}`);
  assert.equal(canonical, url, `Canonical does not match sitemap: ${path}`);
  assert.equal((html.match(/<h1(?:\s|>)/gi) || []).length, 1, `Expected one H1: ${path}`);
  assert(!/<meta\s+name="robots"\s+content="[^"]*noindex/i.test(html), `Sitemap contains noindex page: ${path}`);
  for (const match of html.matchAll(/<script\b[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/gi)) {
    const data = JSON.parse(match[1]);
    assert.equal(data['@context'], 'https://schema.org', `Invalid structured-data context: ${path}`);
    assert(data['@type'], `Missing structured-data type: ${path}`);
    assert.equal(data.url, url, `Structured-data URL differs from canonical: ${path}`);
    assert(data.name && data.description, `Incomplete structured-data description: ${path}`);
    if (data['@type'] === 'WebPage' && sharedWebPageMetadata.has(path)) {
      assert.equal(data.name, decodeHtmlMetadata(title), `WebPage structured-data name differs from HTML title: ${path}`);
      assert.equal(data.description, decodeHtmlMetadata(description), `WebPage structured-data description differs from HTML description: ${path}`);
    }
  }
}

// Keep the legacy HTML as a fallback for static hosts and local browser tests.
const legacyDemo = readFileSync(join(root, 'one-recipe-demo.html'), 'utf8');
assert(!urls.includes(`${origin}/one-recipe-demo`), 'Duplicate calculator must not be proposed as a sitemap canonical');
assert(legacyDemo.includes(`rel="canonical" href="${origin}/free-recipe-costing-calculator"`), 'Legacy demo must consolidate with the full calculator');
assert(!/noindex/i.test(legacyDemo), 'Keep the fallback crawlable so its canonical can be read');
const primaryCalculator = readFileSync(join(root, 'free-recipe-costing-calculator.html'), 'utf8');
const legacyAnchors = [...legacyDemo.matchAll(/\sid="([^"]+)"/gi)].map((match) => match[1]);
const primaryAnchors = new Set([...primaryCalculator.matchAll(/\sid="([^"]+)"/gi)].map((match) => match[1]));
for (const anchor of legacyAnchors) {
  assert(primaryAnchors.has(anchor), `Primary calculator must keep legacy fragment #${anchor}`);
}
for (const path of ['recipe-costing-software.html', 'recipe-scanning-for-chefs.html']) {
  const html = readFileSync(join(root, path), 'utf8');
  assert(html.includes('"@type":"WebPage"'), `Public feature page needs its structured description: ${path}`);
}

const redirects = readFileSync(join(root, '_redirects'), 'utf8');
const redirectRules = redirects.split(/\r?\n/).map((line) => line.trim()).filter((line) => line && !line.startsWith('#'));
for (const legacyPath of ['/one-recipe-demo', '/one-recipe-demo.html', '/one-recipe-demo/']) {
  const matching = redirectRules.filter((rule) => rule.split(/\s+/)[0] === legacyPath);
  assert.deepEqual(matching, [`${legacyPath} /free-recipe-costing-calculator 301`],
    `Legacy calculator must redirect directly without replacing query or fragment: ${legacyPath}`);
}
for (const url of urls.filter((item) => item !== origin + '/')) {
  const canonicalPath = new URL(url).pathname;
  const expected = `${canonicalPath}.html ${canonicalPath} 301`;
  // Cloudflare Pages can canonicalise existing .html assets automatically.
  // Explicit rules are optional, but any rule present must target the canonical URL.
  const matching = redirectRules.filter((rule) => rule.split(/\s+/)[0] === `${canonicalPath}.html`);
  assert(matching.length <= 1, `Duplicate redirect rules for ${canonicalPath}.html`);
  if (matching.length) assert.equal(matching[0], expected, `Unexpected redirect target: ${matching[0]}`);
}

// UK acquisition routes should take chefs to the actual working calculator,
// not rely on an unrelated homepage fragment.
const catering = readFileSync(join(root, 'catering-recipe-costing.html'), 'utf8');
assert(!catering.includes('href="./#try-recipe"'), 'Catering trial funnel points to the homepage instead of calculator');
assert(catering.includes('href="./free-recipe-costing-calculator#try-recipe"'), 'Catering calculator link is missing');
for (const slug of ['index','recipe-costing-software','restaurant-menu-pricing-guide','food-gp-calculator','what-is-menu-costing']) {
  const source = readFileSync(join(root,slug+'.html'),'utf8');
  assert(/href="\.?\/catering-recipe-costing"/.test(source), slug+' needs a direct link to the catering calculator');
}
const gp = readFileSync(join(root, 'food-gp-calculator.html'), 'utf8');
assert(gp.includes('free food GP and recipe calculator'), 'Food GP page lacks a clear calculator action');
const homepage = readFileSync(join(root, 'index.html'), 'utf8');
assert(!/href="#"/.test(homepage), 'Homepage contains empty-fragment links; use / for home');
console.log(`SEO checks passed for ${urls.length} sitemap pages, canonicals, titles, descriptions, H1s, and robots.txt`);

await import('./check-app-seo.mjs');

// The pack tool should be discoverable from both search and related pages.
assert(urls.includes(origin + '/price-per-100g-calculator'));
for (const page of ['index', 'restaurant-supplier-price-tracking', 'free-recipe-costing-calculator']) {
  assert(readFileSync(join(root, page + '.html'), 'utf8').includes('href="./price-per-100g-calculator"'),
    page + ' needs a working link to the pack comparison');
}
const guide = readFileSync(join(root, 'restaurant-menu-pricing-guide.html'), 'utf8');
const prices = guide.match(/<table id="menu-targets">([\s\S]*?)<\/table>/)?.[1] || '';
const targets = Array.from(prices.matchAll(/<th scope="col">(\d+)% GP<\/th>/g), m=>Number(m[1]));
assert.deepEqual(targets, [65,70,75]);
const examples = Array.from(prices.matchAll(/<tr><th scope="row">(.+?)<\/tr>/g), m=>m[1]);
assert.equal(examples.length, 6);
for (const example of examples) {
  const [cost, ...minimums] = Array.from(example.matchAll(/£(\d+\.\d{2})/g), m=>Math.round(Number(m[1])*100));
  assert.deepEqual(minimums, targets.map(target=>Math.ceil(cost * 100 / (100-target))));
}
