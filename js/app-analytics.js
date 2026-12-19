/* Optional app analytics. No third-party code or Google requests before consent. */
(() => {
  'use strict';
  const measurementId = 'G-E2DHD366MW';
  const consentKey = 'mep-app-analytics-consent-v1';
  const campaignKey = 'mep-calculator-campaign-v1';
  const website = 'https://miseenprice.co.uk';
  const campaignLabels = new Set([
    'bar_sharing_plate', 'facebook_same_dish', 'facebook_catering_pack', 'facebook_chefs_yield',
    'worksheet_chicken_wrap', 'school_chef_costing', 'buoy_trader_costing', 'food_festival_traders', 'outreach_one_dish',
    'norwich_food_week', 'suffolk_hospitality_workshop', 'nmtf_young_traders'
  ]);
  const retention = 180 * 86400000;
  const campaignLifetime = 86400000;
  const pendingLifetime = 1800000;
  let pendingCampaign = null, stopListening = null;
  let enabled = false, loaded = false, controls, banner;
  const analyticsName = 'ga-disable-' + measurementId;
  function choice() {
    try {
      const saved = JSON.parse(localStorage.getItem(consentKey));
      if (saved && ['accepted', 'rejected'].includes(saved.value) &&
          Number.isFinite(saved.at) && saved.at <= Date.now() &&
          Date.now() - saved.at < retention) return saved.value;
    } catch {}
    return null;
  }
  function safeLocation() {
    // Auth links can contain secrets; do not forward any query or fragment.
    return location.origin + location.pathname;
  }
  function safeReferrer() {
    // Preserve the source origin across website-to-app navigation without
    // exposing any referrer path, query parameters or auth fragments.
    try {
      const referrer = new URL(document.referrer);
      return referrer.protocol === 'https:' || referrer.protocol === 'http:'
        ? referrer.origin + '/' : '';
    } catch { return ''; }
  }
  function clearCookies() {
    for (const value of document.cookie.split(';')) {
      const cookieName = value.trim().split('=')[0];
      if (!/^_ga(?:_|$)/.test(cookieName)) continue;
      document.cookie = cookieName + '=; Max-Age=0; Path=/; SameSite=Lax' +
        (location.protocol === 'https:' ? '; Secure' : '');
    }
  }
  function gtag() { window.dataLayer.push(arguments); }
  function enable() {
    if (loaded) return;
    loaded = true;
    window[analyticsName] = false;
    window.dataLayer = window.dataLayer || [];
    window.gtag = gtag;
    gtag('consent', 'default', {
      analytics_storage: 'denied', ad_storage: 'denied',
      ad_user_data: 'denied', ad_personalization: 'denied'
    });
    gtag('consent', 'update', {
      analytics_storage: 'granted', ad_storage: 'denied',
      ad_user_data: 'denied', ad_personalization: 'denied'
    });
    gtag('set', {
      page_location: safeLocation(), page_referrer: safeReferrer(),
      allow_google_signals: false, allow_ad_personalization_signals: false,
      ads_data_redaction: true, user_data: {}, cookie_expires: retention / 1000
    });
    // Cross-domain linker requires GA4 admin setup for BOTH domains as well.
    gtag('set', 'linker', {
      domains: ['miseenprice.co.uk', 'app.miseenprice.co.uk', 'menu-margin.pages.dev'], accept_incoming: true
    });
    gtag('js', new Date());
    gtag('config', measurementId, {send_page_view: true});
    const tag = document.createElement('script');
    tag.async = true;
    tag.id = 'mep-app-google-tag';
    tag.src = 'https://www.googletagmanager.com/gtag/js?id=' + encodeURIComponent(measurementId);
    document.head.append(tag);
  }
  function requestCalculatorCampaign() {
    const opener = window.opener;
    const url = new URL(location.href);
    if (!enabled || choice() !== 'accepted' || !opener || url.origin !== 'https://app.miseenprice.co.uk' ||
        url.pathname !== '/' || url.searchParams.get('from') !== 'calculator' ||
        url.searchParams.get('intent') !== 'trial') return;
    function receive(event) {
      if (!enabled || choice() !== 'accepted' || event.source !== opener || event.origin !== website ||
          event.data?.type !== 'mep-calculator-campaign-v1' ||
          !campaignLabels.has(event.data.campaign)) return;
      pendingCampaign = {campaign: event.data.campaign, at: Date.now()};
      cleanup();
    }
    let timer;
    function cleanup() {
      window.removeEventListener('message', receive);
      clearTimeout(timer);
      stopListening = null;
    }
    stopListening = cleanup;
    window.addEventListener('message', receive);
    timer = setTimeout(cleanup, 5000);
    opener.postMessage('mep-request-calculator-campaign-v1', website);
  }
  function readCampaign() {
    if (choice() !== 'accepted') return null;
    try {
      const record = JSON.parse(localStorage.getItem(campaignKey));
      const age = Date.now() - record?.at;
      if (age >= 0 && age < campaignLifetime && campaignLabels.has(record.campaign) &&
          typeof record.account === 'string' && typeof record.started === 'boolean') return record;
      localStorage.removeItem(campaignKey);
    } catch {}
    return null;
  }
  function storeCampaign(record) {
    try { localStorage.setItem(campaignKey, JSON.stringify(record)); } catch {}
  }
  function forgetCampaign() {
    pendingCampaign = null;
    stopListening?.();
    try { localStorage.removeItem(campaignKey); } catch {}
  }
  function pendingLabel() {
    if (choice() !== 'accepted') return null;
    const age = Date.now() - pendingCampaign?.at;
    return age >= 0 && age < pendingLifetime ? pendingCampaign.campaign : null;
  }
  function campaignParameters(campaign) {
    return campaignLabels.has(campaign) ? {trial_campaign: campaign} : {};
  }
  window.mmAnalyticsTrack = (name, parameters = {}, accountId) => {
    if (!enabled || !loaded || !['sign_up', 'signup_start', 'trial_started'].includes(name)) return;
    let campaign = null;
    if (name === 'signup_start' || name === 'sign_up') {
      campaign = pendingLabel();
      if (name === 'sign_up') {
        // Bind to the newly created account locally. An unrelated sign-in,
        // even in a later tab, must not inherit the campaign.
        if (campaign && accountId) storeCampaign({campaign, account: accountId, at: Date.now(), started: false});
        pendingCampaign = null;
        stopListening?.();
      }
    } else {
      const record = readCampaign();
      if (accountId && record?.account === accountId && !record.started) {
        campaign = record.campaign;
        storeCampaign({...record, started: true});
      }
    }
    const details = name === 'trial_started'
      ? (parameters.trial_type === 'cardless_14_day' ? {trial_type: 'cardless_14_day'} : {})
      : (parameters.method === 'email' ? {method: 'email'} : {});
    gtag('event', name, {...details, ...campaignParameters(campaign), user_data: {}});
  };
  // The account key stays on the device. Event payloads contain no business data.
  window.mmTrackFirstUse = (name, accountId) => {
    if (!accountId || !enabled || !loaded || !['first_recipe_saved', 'first_invoice_imported'].includes(name)) return;
    const key = 'mep-first-use:' + accountId + ':' + name;
    try {
      if (localStorage.getItem(key)) return;
      localStorage.setItem(key, '1');
      const record = name === 'first_recipe_saved' ? readCampaign() : null;
      const campaign = record?.account === accountId && record.started ? record.campaign : null;
      gtag('event', name, {...campaignParameters(campaign), user_data: {}});
      if (campaign) localStorage.removeItem(campaignKey);
    } catch {}
  };
  function apply(value) {
    enabled = value === 'accepted';
    try { localStorage.setItem(consentKey, JSON.stringify({value, at:Date.now()})); } catch {}
    banner.hidden = true;
    controls.setAttribute('aria-expanded', 'false');
    if (enabled) {
      enable();
      requestCalculatorCampaign();
    } else {
      forgetCampaign();
      window[analyticsName] = true;
      clearCookies();
      // Stop previously loaded Google code on withdrawal.
      if (loaded) location.reload();
    }
  }
  function init() {
    controls = document.createElement('button');
    controls.type = 'button';
    controls.className = 'mep-app-cookie-settings';
    controls.textContent = 'Analytics settings';
    controls.setAttribute('aria-controls', 'mep-app-analytics-banner');
    controls.setAttribute('aria-expanded', 'false');
    banner = document.createElement('aside');
    banner.id = 'mep-app-analytics-banner';
    banner.className = 'mep-app-analytics-banner';
    banner.setAttribute('role', 'region');
    banner.setAttribute('aria-label', 'Optional app analytics');
    const title = document.createElement('strong');
    title.textContent = 'Optional app analytics';
    const paragraph = document.createElement('p');
    paragraph.textContent = 'Help us measure signups, trial starts and the first recipe save and invoice import on this device. If you accept analytics on both sites, a known calculator campaign can be linked to signup, trial and first save in this browser. This is a separate choice from website analytics. We do not send email, account IDs, recipes, prices or invoice data to Google. Your app works without analytics. ';
    const policy = document.createElement('a');
    policy.href = './privacy.html';
    policy.textContent = 'Privacy information';
    paragraph.append(policy);
    const buttons = document.createElement('div');
    buttons.className = 'mep-app-analytics-actions';
    for (const [value, label] of [['rejected', 'Reject analytics'], ['accepted', 'Accept analytics']]) {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = label;
      b.addEventListener('click', () => apply(value));
      buttons.append(b);
    }
    banner.append(title, paragraph, buttons);
    controls.addEventListener('click', () => {
      banner.hidden = false;
      controls.setAttribute('aria-expanded', 'true');
    });
    // Optional analytics must not push the signed-out entry below the first screen.
    // The form remains usable without choosing; consent is still disabled by default.
    const authGate = document.getElementById('mmAuthGate');
    if (authGate) authGate.after(banner, controls);
    else document.body.prepend(banner, controls);
    const saved = choice();
    banner.hidden = saved !== null;
    enabled = saved === 'accepted';
    if (enabled) {
      enable();
      readCampaign(); // Expire any previously consented campaign record.
      requestCalculatorCampaign();
    } else { forgetCampaign(); window[analyticsName] = true; clearCookies(); }
    window.addEventListener('storage', event => {
      if (event.key !== consentKey || choice() === 'accepted') return;
      enabled = false;
      forgetCampaign();
      window[analyticsName] = true;
      clearCookies();
      if (loaded) location.reload();
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, {once:true});
  else init();
})();
