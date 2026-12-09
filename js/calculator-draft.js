// The calculator and app use separate origins. Transfer only between the two
// tabs involved in the click. Recipe data never enters a URL or analytics.
(() => {
  const key = 'mep-calculator-draft-v1';
  const website = 'https://miseenprice.co.uk';
  const panel = document.getElementById('calculatorDraftPanel');
  const units = {g:'weight', kg:'weight', l:'volume', ml:'volume', each:'each'};
  function valid(dish) {
    return dish && typeof dish.name === 'string' && Number.isSafeInteger(dish.yield) && dish.yield > 0 &&
      Number.isFinite(dish.sellingPrice) && dish.sellingPrice >= 0 && Array.isArray(dish.ingredients) &&
      dish.ingredients.length > 0 && dish.ingredients.every(row => row && typeof row.name === 'string' && row.name.trim() &&
        Object.hasOwn(units,row.qtyUnit) && units[row.qtyUnit] === units[row.packUnit] &&
        Number.isFinite(row.qty) && row.qty > 0 && Number.isFinite(row.pack) && row.pack > 0 &&
        Number.isFinite(row.price) && row.price >= 0);
  }
  const accountKey = id => key + '::user:' + id;
  function read(storage, storageKey) {
    try {
      const saved = JSON.parse(storage.getItem(storageKey));
      const age = Date.now() - saved?.at;
      if (Number.isFinite(age) && age >= 0 && age < 86400000 && valid(saved.dish)) return saved;
      storage.removeItem(storageKey);
    } catch {}
    return null;
  }
  function currentDraft(id) {
    const tab = read(sessionStorage, key);
    if (tab && (!tab.account || tab.account === id)) {
      if (!tab.account) {
        tab.account = id;
        try { sessionStorage.setItem(key, JSON.stringify(tab)); } catch { return null; }
      }
      return tab;
    }
    const pending = read(localStorage, accountKey(id));
    return pending?.account === id ? pending : null;
  }
  // The confirmation link can open another tab. Only a newly created
  // identity returned by signup may claim this browser-only copy.
  window.mmKeepCalculatorDraftForConfirmation = id => {
    if (!id) return false;
    const saved = read(sessionStorage, key);
    if (!saved || (saved.account && saved.account !== id)) return false;
    saved.account = id;
    try { sessionStorage.setItem(key, JSON.stringify(saved)); } catch { return false; }
    try {
      localStorage.setItem(accountKey(id), JSON.stringify(saved));
      sessionStorage.removeItem(key);
      return true;
    } catch { return false; }
  };
  window.mmDiscardCalculatorDraft = id => {
    panel.hidden = true;
    try {
      const tab = read(sessionStorage, key);
      if (!tab?.account || tab.account === id) sessionStorage.removeItem(key);
    } catch {}
    try { if (id) localStorage.removeItem(accountKey(id)); } catch {}
  };
  function activeAccount() {
    return document.body.classList.contains('mm-authenticated') && typeof mmUser !== 'undefined' ? mmUser?.id : null;
  }
  window.mmRefreshCalculatorDraft = () => {
    const id = activeAccount();
    panel.hidden = !(id && currentDraft(id));
  };
  window.addEventListener('storage', event => {
    const id = activeAccount();
    if (id && event.key === accountKey(id)) window.mmRefreshCalculatorDraft();
  });
  document.getElementById('discardCalculatorDraft').onclick = () => window.mmDiscardCalculatorDraft(activeAccount());
  document.getElementById('reviewCalculatorDraft').onclick = () => {
    const id = activeAccount(), saved = id && currentDraft(id);
    if (!saved || !maybeSaveChanges() || activeAccount() !== id) return;
    const dish = saved.dish;
    const ingredients = dish.ingredients.map(({name, qty, qtyUnit, pack, packUnit, price}) => ({
      name, qty, qtyUnit, pack, packUnit, price, priceEntered:true, priceLinkMode:'manual'
    }));
    loadRecipe({name:dish.name, yield:dish.yield, sellingPrice:dish.sellingPrice, ingredients});
    hasUnsavedChanges = true;
    setActiveView('costing');
    updateRecipeHeader();
    if (mmSaveRecipeDraft()) window.mmDiscardCalculatorDraft(id);
  };
  if (window.opener && new URLSearchParams(location.search).get('from') === 'calculator') {
    const opener = window.opener;
    let attempts = 0;
    let requestTimer;
    function requestDraft() {
      if (opener.closed || ++attempts > 20) {
        clearInterval(requestTimer);
        const notice = document.getElementById('calculatorDraftNotice');
        notice.hidden = false;
        notice.textContent = 'The calculator did not respond. Return to your calculator tab and try again. Your dish has not been saved.';
        return;
      }
      opener.postMessage('mep-request-calculator-draft', website);
    }
    function receive(event) {
      if (event.source !== opener || event.origin !== website || event.data?.type !== 'mep-calculator-draft' || !valid(event.data.draft)) return;
      try {
        sessionStorage.setItem(key, JSON.stringify({at:Date.now(),dish:event.data.draft}));
      } catch {
        clearInterval(requestTimer);
        window.removeEventListener('message', receive);
        opener.postMessage('mep-calculator-draft-unavailable', website);
        document.getElementById('calculatorDraftNotice').hidden = false;
        return;
      }
      clearInterval(requestTimer);
      opener.postMessage('mep-calculator-draft-received', website);
      window.removeEventListener('message', receive);
      window.mmRefreshCalculatorDraft();
    }
    window.addEventListener('message', receive);
    requestTimer = setInterval(requestDraft, 500);
    requestDraft();
  }
})();
