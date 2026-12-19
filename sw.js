const CACHE_PREFIX = 'menumargin-shell-' + encodeURIComponent(new URL(self.registration.scope).pathname) + '-';
const CACHE_NAME = CACHE_PREFIX + 'v2.0.43-kitchen';
const cachedResponse = request => caches.open(CACHE_NAME).then(cache => cache.match(request));
const SHELL = [
  "./",
  "./index.html",
  "./privacy.html",
  "./help.html",
  "./terms.html",
  "./manifest.webmanifest",
  "./icons/favicon.png",
  "./icons/miseenprice-logo.jpg",
  "./icons/icon-180.png",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./js/security-guard.js",
  "./styles.css?v=1.0.10-trial-entry",
  "./styles/invoice-scanner.css?v=2",
  "./styles/recipe-price-links.css?v=2.1.1",
  "./styles/account.css?v=2.1.1",
  "./styles/app-analytics.css?v=1",
  "./styles/menu.css?v=2.2.0",
  "./vendor/supabase/supabase.js",
  "./js/site-config.js?v=2.1.1",
  "./styles/recipe-scan.css?v=0.4.0-manual-prices",
  "./styles/app-ios.css?v=20261219-kitchen",
  "./styles/first-use.css?v=1.1.0-sample-dish",
  "./styles/price-impact.css?v=1.0.0",
  "./styles/recipe-attention.css?v=1.0.0",
  "./js/runtime-errors.js",
  "./js/cloud-data.js?v=2.1.1",
  "./js/pricing.js?v=2.1.0",
  "./js/auth-recovery.js?v=20261215-confirmation",
  "./js/app-analytics.js?v=6-partner-trials",
  "./js/calculator-draft.js?v=20261215-costing",
  "./js/auth.js?v=20261219-kitchen",
  "./js/recipe.js?v=20261219-kitchen",
  "./js/pricebook.js?v=2.2.0-menu-share",
  "./vendor/scanner/client.js?v=2.0.4-native-recipe-pdf",
  "./js/invoice.js?v=2.1.3-stock-first-import",
  "./js/recipe-scan-ui.mjs?v=20261219-costing",
  "./js/recipe-scan-parser.mjs?v=0.5.3-portions",
  "./js/recipe-price-suggestions.mjs?v=0.5.0-manual-prices",
  "./js/startup.js?v=2.1.3-email",
  "./js/menu.js?v=2.2.0",
  "./js/app-ui.js?v=1.0.2-cost-screen",
  "./js/first-use.js?v=20261219-kitchen",
  "./js/recipe-csv-ui.mjs?v=20261215-costing",
  "./js/recipe-csv.mjs?v=2",
  "./js/price-impact.js?v=20261215-costing",
  "./js/price-impact-ui.js?v=20261219-kitchen",
  "./js/recipe-attention.js?v=20261215-costing",
  "./js/recipe-attention-ui.js?v=1.0.0"
];

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE_NAME).then(cache => cache.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME).map(key => caches.delete(key)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (request.mode === 'navigate') {
    event.respondWith(fetch(request).then(response => {
      if (response.ok && response.type === 'basic') {
        const copy = response.clone();
        event.waitUntil(caches.open(CACHE_NAME).then(cache => cache.put(request, copy)).catch(() => {}));
      }
      return response;
    }).catch(() => cachedResponse(request).then(response => response || (url.pathname === new URL(self.registration.scope).pathname || url.pathname.endsWith('/index.html') ? cachedResponse('./index.html') : new Response('This page is unavailable offline. Return to Mise en Price when connected.', {status:503,headers:{'content-type':'text/plain'}})))));
    return;
  }

  event.respondWith(cachedResponse(request).then(cached => {
    if (cached) return cached;
    return fetch(request).then(response => {
      if (response.ok && response.type === 'basic') {
        const copy = response.clone();
        event.waitUntil(caches.open(CACHE_NAME).then(cache => cache.put(request, copy)).catch(() => {}));
      }
      return response;
    });
  }));
});
