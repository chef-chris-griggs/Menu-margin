/* Website analytics only. Load the supplied Google tag after explicit opt-in. */
(() => {
  'use strict';
  if (window.__mepAnalyticsBooted) return;
  window.__mepAnalyticsBooted = true;
  const key = 'mep-analytics-consent-v1';
  const measurementId = 'G-E2DHD366MW';
  const maxAge = 180 * 24 * 60 * 60 * 1000;
  let allowed = false, loaded = false, usedCalculator = false, sawValidCalculatorResult = false;
  let banner, settings;

  function readChoice() {
    try {
      const choice = JSON.parse(localStorage.getItem(key));
      if (!choice || !['accepted', 'rejected'].includes(choice.value) ||
          !Number.isFinite(choice.at) || choice.at > Date.now() || Date.now() - choice.at >= maxAge) return null;
      return choice.value;
    } catch { return null; }
  }
  function saveChoice(value) {
    try { localStorage.setItem(key, JSON.stringify({value, at: Date.now()})); } catch { /* Current-page choice still applies. */ }
  }
  function gtag() { window.dataLayer.push(arguments); }
  function safeLocation() {
    const url = new URL(location.origin + location.pathname);
    const source = new URLSearchParams(location.search);
    for (const name of ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term']) {
      const value = source.get(name);
      // Keep campaign attribution, never arbitrary search, email or auth parameters.
      if (value && /^[a-z0-9_-]{1,80}$/i.test(value)) url.searchParams.set(name, value);
    }
    // Google marks UK generative search visits with this one documented value.
    // Never retain arbitrary googsrc values or ambiguous repeated parameters.
    const searchSources = source.getAll('googsrc');
    if (searchSources.length === 1 && searchSources[0] === 'ai-uk') url.searchParams.set('googsrc', 'ai-uk');
    return url.href;
  }
  // Exact public link tuples only. Never forward raw query strings or UTM content.
  const calculatorCampaigns = new Map([
    ['bar_magazine/email/sharing_plate', 'bar_sharing_plate'],
    ['facebook/organic_social/same_dish_less_profit', 'facebook_same_dish'],
    ['facebook/organic_social/uk_catering_pack_cost', 'facebook_catering_pack'],
    ['facebook/organic_social/uk_chefs_usable_yield', 'facebook_chefs_yield'],
    ['costing_worksheet/referral/chicken_wrap_exercise', 'worksheet_chicken_wrap'],
    ['school_food_people/referral/school_chef_costing_2027', 'school_chef_costing'],
    ['buoy_events/referral/new_trader_costing', 'buoy_trader_costing'],
    ['great_british_food_festival/referral/trader_resource', 'food_festival_traders'],
    ['norwich_bid/referral/norwich_food_week_2027', 'norwich_food_week'],
    ['new_anglia_growth_hub/referral/hospitality_matters_2027', 'suffolk_hospitality_workshop'],
    ['nmtf/referral/young_traders_costing', 'nmtf_young_traders'],
    ['direct_outreach/email/one_dish_december', 'outreach_one_dish']
  ]);
  window.mepCalculatorCampaign = () => {
    if (!allowed || !loaded || readChoice() !== 'accepted' || location.origin !== 'https://miseenprice.co.uk') return null;
    let params = new URLSearchParams(location.search);
    // Only the immediate GP to recipe step. Never copy the referring URL into storage or analytics.
    if (location.pathname === '/free-recipe-costing-calculator' && !location.search && document.referrer) {
      try {
        const previous = new URL(document.referrer);
        const consent = JSON.parse(localStorage.getItem(key));
        if (previous.origin !== location.origin || previous.pathname !== '/food-gp-calculator' ||
            !(consent.at <= performance.timeOrigin)) return null;
        params = previous.searchParams;
      } catch { return null; }
    }
    const values = ['utm_source', 'utm_medium', 'utm_campaign'].map(name => params.getAll(name));
    if (values.some(parts => parts.length !== 1 || !/^[a-z0-9_]{1,50}$/.test(parts[0]))) return null;
    return calculatorCampaigns.get(values.map(parts => parts[0]).join('/')) || null;
  };
  function safeReferrer() {
    try { return document.referrer ? new URL(document.referrer).origin + '/' : ''; } catch { return ''; }
  }
  function loadTag() {
    if (loaded || !allowed) return;
    loaded = true;
    window['ga-disable-' + measurementId] = false;
    window.dataLayer = window.dataLayer || [];
    window.gtag = gtag;
    gtag('consent', 'default', {analytics_storage: 'denied', ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied'});
    gtag('consent', 'update', {analytics_storage: 'granted', ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied'});
    gtag('set', {
      page_location: safeLocation(), page_referrer: safeReferrer(),
      allow_google_signals: false, allow_ad_personalization_signals: false,
      ads_data_redaction: true, user_data: {}, cookie_expires: maxAge / 1000
    });
    // Keep campaign attribution when an opted-in visitor opens the app.
    // Both domains must also be configured in GA4 Admin cross-domain settings.
    gtag('set', 'linker', {
      domains: ['miseenprice.co.uk', 'app.miseenprice.co.uk', 'menu-margin.pages.dev'],
      accept_incoming: true
    });
    gtag('js', new Date());
    gtag('config', measurementId, {send_page_view: true});
    const script = document.createElement('script');
    script.async = true;
    script.src = 'https://www.googletagmanager.com/gtag/js?id=' + encodeURIComponent(measurementId);
    script.id = 'mep-google-tag';
    document.head.append(script);
  }
  function clearAnalyticsCookies() {
    const names = document.cookie.split(';').map(c => c.trim().split('=')[0]).filter(n => /^_ga(?:_|$)/.test(n));
    const parts = location.hostname.split('.');
    const domains = ['', location.hostname, '.' + location.hostname];
    for (let i = 1; i < parts.length - 1; i++) domains.push('.' + parts.slice(i).join('.'));
    for (const name of names) for (const domain of domains) {
      document.cookie = name + '=; Max-Age=0; Path=/; SameSite=Lax' + (location.protocol === 'https:' ? '; Secure' : '') + (domain ? '; Domain=' + domain : '');
    }
  }
  function choose(value) {
    allowed = value === 'accepted';
    saveChoice(value);
    banner.hidden = true;
    settings.setAttribute('aria-expanded', 'false');
    if (allowed) loadTag();
    else {
      window['ga-disable-' + measurementId] = true;
      clearAnalyticsCookies();
      // Unload the already running library rather than continuing cookieless pings.
      if (loaded) location.reload();
    }
  }
  function event(name, details = {}) {
    if (allowed && loaded) gtag('event', name, {...details, user_data: {}});
  }
  // The calculator cancels normal navigation. Only the original click which
  // opened an app tab may count. No recipe or tab data is retained.
  const openedTrialClicks = new WeakSet();
  window.mepTrialTabOpened = click => openedTrialClicks.add(click);
  window.mepTransferOutcome = outcome => {
    if (readChoice() === 'accepted' && ['invalid','waiting','blocked','timeout','unavailable','received'].includes(outcome))
      event('calculator_transfer', {outcome});
  };
  function init() {
    banner = document.createElement('aside');
    banner.className = 'mep-cookie-banner';
    banner.id = 'mep-cookie-banner';
    banner.setAttribute('role', 'region');
    banner.setAttribute('aria-label', 'Analytics cookies');
    const copy = document.createElement('div');
    const title = document.createElement('h2');
    title.textContent = 'Help us improve Mise en Price';
    const text = document.createElement('p');
    text.textContent = 'Allow Google Analytics cookies to help us understand visits and calculator use? The calculator works either way. ';
    const privacy = document.createElement('a');
    privacy.href = '/website-privacy';
    privacy.textContent = 'Privacy and cookies';
    text.append(privacy); copy.append(title, text);
    const actions = document.createElement('div');
    actions.className = 'mep-cookie-actions';
    for (const [value, label] of [['accepted', 'Accept analytics'], ['rejected', 'Reject analytics']]) {
      const button = document.createElement('button');
      button.type = 'button'; button.textContent = label;
      button.addEventListener('click', () => choose(value)); actions.append(button);
    }
    banner.append(copy, actions);
    const controls = document.createElement('div');
    controls.className = 'mep-cookie-controls';
    settings = document.createElement('button');
    settings.type = 'button'; settings.textContent = 'Cookie settings';
    settings.setAttribute('aria-controls', banner.id);
    settings.setAttribute('aria-expanded', 'false');
    settings.addEventListener('click', () => {
      banner.hidden = false; settings.setAttribute('aria-expanded', 'true');
      const firstChoice = actions.querySelector('button');
      if (banner.parentElement === inlineConsentSlot) {
        firstChoice.focus({preventScroll:true});
        banner.scrollIntoView({block:'center',behavior:'instant'});
      } else firstChoice.focus();
    });
    controls.append(settings); document.body.append(controls, banner);
    // The homepage choices always follow its actions. Keep the existing
    // compact-only placement on the standalone calculator.
    const homeConsentSlot = document.getElementById('mep-home-consent-slot');
    const inlineConsentSlot = homeConsentSlot || document.getElementById('mep-calculator-consent-slot');
    if (homeConsentSlot) homeConsentSlot.append(banner);
    else if (inlineConsentSlot && typeof matchMedia === 'function') {
      const compactScreen = matchMedia('(max-width: 480px)');
      const placeBanner = () => {
        const target = compactScreen.matches ? inlineConsentSlot : document.body;
        if (banner.parentElement === target) return;
        const focus = banner.contains(document.activeElement) ? document.activeElement : null;
        target.append(banner);
        if (focus) focus.focus({preventScroll:true});
      };
      placeBanner();
      if (typeof compactScreen.addEventListener === 'function') compactScreen.addEventListener('change', placeBanner); else if (typeof compactScreen.addListener === 'function') compactScreen.addListener(placeBanner);
    }
    const choice = readChoice();
    banner.hidden = !!choice;
    allowed = choice === 'accepted';
    if (allowed) loadTag();
    else { window['ga-disable-' + measurementId] = true; clearAnalyticsCookies(); }
    window.addEventListener('storage', e => {
      if (e.key !== key) return;
      const choice = readChoice();
      if (loaded && choice !== 'accepted') {
        allowed = false; window['ga-disable-' + measurementId] = true; clearAnalyticsCookies(); location.reload();
      } else if (choice === 'accepted') { allowed = true; banner.hidden = true; loadTag(); }
    });
    // Fixed labels only. Never send field values, visible results or link URLs.
    const tools = new Map([
      ['/food-truck-menu-costing', 'food_truck_pitch'],
      ['/buffet-pricing-calculator', 'buffet_pricing'],
      ['/food-waste-yield-calculator', 'food_waste_yield'],
      ['/menu-price-vat-calculator', 'menu_price_vat'],
      ['/ingredient-price-increase-calculator', 'ingredient_price_increase'],
      ['/wedding-catering-profit-calculator', 'wedding_catering_profit'],
      ['/recipe-scaling-calculator', 'recipe_scaling'],

      ['/free-recipe-costing-calculator', 'one_recipe'],
      ['/food-gp-calculator', 'food_gp'],
      ['/price-per-100g-calculator', 'pack_price'],
      ['/catering-recipe-costing', 'catering']
    ]);
    document.addEventListener('kitchen-result', () => {
      const calculator = tools.get(location.pathname);
      if (!calculator || !allowed || !loaded || readChoice() !== 'accepted' || sawValidCalculatorResult) return;
      sawValidCalculatorResult = true;
      event('calculator_interaction', {calculator});
      event('calculator_result_viewed', {calculator});
    });
    const validPack = key => ['price-', 'weight-'].every(prefix =>
      document.getElementById(prefix + key)?.validity.valid);
    document.addEventListener('input', e => {
      const field = e.target;
      if (!allowed || !loaded || !(field instanceof Element)) return;
      const root = field.closest('#demoForm, #gp-fields, #packs, #event-fields');
      if (!root) return;
      const calculator = root.id === 'demoForm' ? 'one_recipe' :
        root.id === 'gp-fields' ? 'food_gp' : root.id === 'event-fields' ? 'catering' : 'pack_price';
      if (!usedCalculator) {
        usedCalculator = true;
        event('calculator_interaction', {calculator});
      }
      if (sawValidCalculatorResult) return;
      // Only count a calculation after an edit. Ignore prefilled results,
      // edits to a recipe name, and untouched valid packs beside invalid ones.
      queueMicrotask(() => {
        if (!allowed || !loaded || sawValidCalculatorResult) return;
        let valid = false;
        if (calculator === 'one_recipe') {
          valid = (field.matches('#sellPrice, #portions') || field.closest('#ingredientRows')) &&
            document.getElementById('portionCost')?.hasAttribute('data-valid-cost');
        } else if (calculator === 'catering') {
          valid = field.matches('input') && !root.querySelector('input:invalid') &&
            document.getElementById('event-output')?.hidden === false &&
            document.getElementById('event-price')?.textContent.startsWith('£');
        } else if (calculator === 'food_gp') {
          valid = !root.hidden && !root.querySelector('input:invalid') &&
            document.getElementById('gp-percent')?.textContent.includes('%') &&
            (field.id !== 'gp-rise' && field.id !== 'gp-target' || field.value !== '');
        } else {
          const key = field.id === 'serving' ? null : field.id.slice(-1);
          valid = !root.hidden && document.getElementById('serving')?.validity.valid &&
            (key ? validPack(key) : validPack('a') || validPack('b'));
        }
        if (valid) {
          sawValidCalculatorResult = true;
          event('calculator_result_viewed', {calculator});
        }
      });
    });
    document.addEventListener('click', e => {
      const a = e.target instanceof Element ? e.target.closest('a[href]') : null;
      if (!a) return;
      if (a.id === 'carryDish' && e.defaultPrevented && !openedTrialClicks.has(e)) return;
      const url = new URL(a.href, location.href);
      const destination = tools.get(url.pathname);
      if (destination && url.origin === location.origin && url.pathname !== location.pathname) {
        event('calculator_link_click', {destination});
      }
      if (url.hostname === 'app.miseenprice.co.uk' && url.pathname === '/') {
        const trialLink = url.searchParams.get('intent') === 'trial';
        if (trialLink) {
          // All free-trial CTAs lead to signup-first presentation; sign-in
          // links keep their original destinations. No identity information
          // or recipe values are added to the URL.
          const location = a.closest('#dishTransferStatus') ? 'calculator_fallback' :
            a.closest('.price-rise-trial') ? 'price_rise_result' :
            a.closest('.pack-trial') ? 'pack_result' :
            a.closest('.event-next') ? 'catering_result' :
            a.closest('.homepage-hero, .hero') ? 'hero' :
            a.closest('.homepage-demo, .demo-cta') ? 'calculator' : 'other';
          // Record trial intent first, before a navigation can interrupt queued
          // analytics events. This is not a signup or verified trial start.
          event('trial_cta_click', {cta_location: location});
        }
        event('app_link_click', {link_purpose: trialLink ? 'start_trial' : 'open_app'});
      }
      if (readChoice() === 'accepted' && url.origin === location.origin && url.pathname === '/menu-cost-analysis.xlsx') {
        event('menu_sheet_download_click', {file_format: 'xlsx'});
      }
      if (readChoice() === 'accepted' && url.origin === location.origin && ['/recipe-costing-template.csv','/recipe-costing-template.xlsx'].includes(url.pathname)) {
        event('costing_template_download', {file_format: url.pathname.endsWith('.xlsx') ? 'xlsx' : 'csv'});
      }
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, {once: true});
  else init();
})();
