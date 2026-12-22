'use strict';
(() => {
  const el = id => document.getElementById(id);
  const panel = el('packs');
  const currency = new Intl.NumberFormat('en-GB', {style:'currency', currency:'GBP'});
  // Keep prices in pennies and masses in milligrams. Round once, after scaling
  // the exact ratio to a portion or a hundred portions, including half pennies.
  const mass = grams => BigInt(Math.round(grams * 1000));
  function money(numerator, denominator) {
    const pennies = (2n * numerator + denominator) / (2n * denominator);
    if (numerator > 0n && pennies === 0n) return 'Under £0.01';
    return currency.format(Number(pennies) / 100);
  }
  const serving = el('serving');
  const result = el('pack-result');
  const clear = el('clear-packs');

  function readPack(key, grams) {
    const price = el('price-' + key);
    const weight = el('weight-' + key);
    const unit = el('unit-' + key);
    const valid = price.validity.valid && weight.validity.valid;
    const empty = !price.value && !weight.value && !price.validity.badInput && !weight.validity.badInput;
    const weightG = weight.valueAsNumber * (unit.value === 'kg' ? 1000 : 1);
    const rate = valid ? {pence:BigInt(Math.round(price.valueAsNumber * 100)), mg:mass(weightG)} : null;
    el('warning-' + key).textContent = valid || empty ? '' :
      'Enter a price of £0 or more in whole pennies and a positive weight with up to three decimal places. Maximum 1,000,000 for each.';
    for (const [id, amount] of [['hundred',100], ['kilo',1000], ['each',grams]]) {
      el(id + '-' + key).textContent = valid && amount ? money(rate.pence * mass(amount), rate.mg) : '–';
    }
    return rate;
  }

  function update() {
    const grams = serving.validity.valid ? serving.valueAsNumber : null;
    const a = readPack('a', grams);
    const b = readPack('b', grams);
    const limit = el('pack-limit');
    if (limit) {
      limit.hidden = !(a && b);
      limit.textContent = '';
      if (a && b) {
        // A quote one penny above the exact threshold would exceed A's rate.
        const maxPence = a.pence * b.mg / a.mg;
        const cut = b.pence - maxPence;
        limit.textContent = 'Maximum price for Pack B at Pack A’s rate or less: ' +
          (maxPence > 100000000n ? 'above the £1,000,000 input limit.' : money(maxPence, 1n) + '.') +
          (cut > 0n ? ' Ask for ' + money(cut, 1n) + ' off Pack B to meet that price.' : '');
      }
    }
    if (!grams) {
      result.textContent = 'Enter a portion from 0.001g to 1,000,000g with up to three decimal places.';
    } else if (a === null && b === null) {
      result.textContent = 'Enter the price and weight of one pack to get started.';
    } else if (a === null || b === null) {
      const key = a === null ? 'b' : 'a';
      result.textContent = 'Pack ' + key.toUpperCase() + ' costs ' + el('each-' + key).textContent +
        ' per portion. Add another pack to compare.';
    } else if (a.pence * b.mg === b.pence * a.mg) {
      result.textContent = 'Both packs cost the same per gram.';
    } else {
      const difference = a.pence * b.mg - b.pence * a.mg;
      const saving = money((difference < 0n ? -difference : difference) * mass(grams) * 100n, a.mg * b.mg);
      result.textContent = 'Pack ' + (difference < 0n ? 'A' : 'B') + ' costs less. ' +
        (saving.startsWith('Under') ? 'You save less than £0.01' : 'You save ' + saving) +
        ' over 100 portions of ' + grams + 'g.';
    }
  }
  panel.addEventListener('input', () => {
    clear.textContent = 'Clear figures';
    update();
  });
  panel.addEventListener('change', update);
  clear.addEventListener('click', () => {
    for (const key of ['a','b']) {
      el('price-' + key).value = '';
      el('weight-' + key).value = '';
      el('unit-' + key).value = 'g';
    }
    serving.value = '100';
    clear.textContent = 'Clear figures';
    update();
    el('price-a').focus();
  });
  window.addEventListener('pageshow', update);
  update();
  panel.hidden = false;
})();
