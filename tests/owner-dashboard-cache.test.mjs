import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const source = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8');
test('owner dashboard and trial messaging share a fresh PWA revision', () => {
 const html = source('index.html');
 const sw = source('sw.js');
 const auth = source('js/auth.js');
 assert.match(html, /id="mmOwnerDashboardLink" hidden/);
 assert.ok(html.includes('js/auth.js?v=2.1.9-calculator-confirmation'));
 assert.ok(sw.includes('js/auth.js?v=2.1.9-calculator-confirmation'));
 assert.match(sw, /v2\.0\.(?:5-trial-clarity|6-recipe-scanner|7-pricebook-suggestions|9-scanner-recovery|10-real-recipe-ocr|11-invoice-recovery|12-release-candidate|13-manual-recipe-prices|14-ios-interface|15-official-logo|16-first-use-guide|17-supplier-price-alerts|18-needs-attention|19-recipe-snapshot-isolation|20-calculator-draft|22-signup-source|23-root-layout|24-first-recipe|25-trial-submit|26-calculator-confirmation)/);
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
