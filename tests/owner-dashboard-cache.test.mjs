import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const source = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8');
test('owner dashboard and trial messaging share a fresh PWA revision', () => {
 const html = source('index.html');
 const sw = source('sw.js');
 const auth = source('js/auth.js');
 assert.match(html, /id="mmOwnerDashboardLink" hidden/);
 const authRevision = 'js/auth.js?v=2.1.12-confirmation-handoff';
 assert.ok(html.includes(authRevision));
 assert.ok(sw.includes(authRevision));
 assert.match(sw, /const CACHE_NAME = CACHE_PREFIX \+ 'v2\.0\.34-confirmation-handoff';/);
 assert.ok(auth.includes('mmRefreshOwnerDashboardLink'));
 assert.ok(auth.includes("rpc('menu_margin_owner_signup_metrics')"));
});
test('access gate distinguishes optional trial from paid checkout without changing Stripe logic', () => {
 const html = source('index.html');
 const auth = source('js/auth.js');
 assert.ok(html.includes('£9.99/month'));
 assert.ok(html.includes('There is no automatic charge'));
 assert.ok(auth.includes('menu_margin_start_cardless_trial'));
 assert.ok(auth.includes("functions.invoke('create-checkout-session')"));
 assert.ok(auth.includes('Your free trial is unavailable or has already been used'));
});

test('sample dish assets use the same revisions online and in the offline shell', () => {
 const html = source('index.html');
 const sw = source('sw.js');
 for (const asset of ['js/first-use.js', 'styles/first-use.css']) {
  const url = html.split('"').find(value => value.startsWith('./' + asset + '?v='));
  assert.ok(url && sw.includes("'" + url + "'"), asset);
 }
});
