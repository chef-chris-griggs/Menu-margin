(() => {
  const el = name => document.getElementById('gp-' + name);
  const fields = el('fields');
  const cost = el('cost');
  const price = el('price');
  const target = el('target');
  const rise = el('rise');
  const currency = new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP' });
  const percentage = new Intl.NumberFormat('en-GB', { style: 'percent', maximumFractionDigits: 2 });
  const money = n => currency.format(n);
  const percent = n => percentage.format(n);
  const write = (name, value) => { el(name).textContent = value ?? '—'; };

  function update() {
    const vat = el('vat').checked;
    const factor = vat ? 120 : 100;
    write('basis', vat ? 'We divide the menu price by 1.20 before calculating GP.' :
      'Enter the price excluding VAT. Leave unticked if no VAT applies.');

    // Keep bounds in integers. Costs use millionths of a pound, prices use
    // pennies, and 70.1% corresponds to 701 out of 1000. Input limits keep
    // intermediate products within Number.MAX_SAFE_INTEGER.
    const pennies = Math.round(price.valueAsNumber * 100);
    const units = Math.round(cost.valueAsNumber * 1e6);
    const net = pennies / factor;
    const profit = net - units / 1e6;
    const validPrice = price.validity.valid;
    const validCost = cost.validity.valid;
    const valid = validCost && validPrice;
    const errors = [];
    if (!validCost) errors.push('Enter an ingredient cost from £0 to £1,000,000 with up to six decimal places.');
    if (!validPrice) errors.push('Enter a selling price from £0.01 to £1,000,000 in whole pennies.');
    write('net', validPrice ? money(net) : null);
    write('cash', valid ? money(profit) : null);
    write('percent', valid ? percent(profit / net) : null);
    write('food-cost', valid ? percent(units / (1e6 * net)) : null);

    const hasTarget = target.validity.valid && target.value !== '';
    if (!target.validity.valid) errors.push('Enter a target from 0% to 99.9% in steps of 0.1%.');
    el('goal').hidden = !hasTarget;
    const share = 1000 - Math.round(target.valueAsNumber * 10);
    // Round each minimum separately, without applying VAT to a rounded price.
    const minimum = (amount, basis) => Math.ceil(amount * basis / (1000 * share));
    if (hasTarget) {
      write('goal-label', 'At ' + target.valueAsNumber + '% target GP');
      const canPrice = validCost && units > 0;
      write('target-price', canPrice ? money(minimum(units, 100) / 100) : null);
      write('gross', canPrice ? money(minimum(units, 120) / 100) : null);
      write('max', validPrice ? money(Math.floor(pennies * share / (10 * factor)) / 100) : null);
      let message = '';
      if (validCost && !units) message = 'Enter a cost above £0 to calculate a minimum selling price.';
      if (valid && pennies < minimum(units, factor)) {
        message = 'Below target. Raise your ' + (vat ? 'VAT-inclusive' : 'ex-VAT') +
          ' price by at least ' + money((minimum(units, factor) - pennies) / 100) + ' per portion.';
      }
      write('target-message', message);
      el('target-message').hidden = !message;
    }

    let impact = '';
    if (!rise.validity.valid) {
      errors.push('Enter an increase from £0 to £1,000,000 per portion with up to six decimal places.');
    } else if (valid && rise.value !== '') {
      const increase = Math.round(rise.valueAsNumber * 1e6);
      const newUnits = units + increase;
      const newProfit = net - newUnits / 1e6;
      impact = money(increase / 10000) + ' extra across 100 portions. At the same selling price, ingredients cost ' + money(newUnits / 1e6) +
        ' and GP becomes ' + money(newProfit) + ' per portion (' + percent(newProfit / net) + ').';
      if (hasTarget && newUnits > 0) {
        impact += ' Minimum price for ' + target.valueAsNumber + '% GP: ' +
          money(minimum(newUnits, factor) / 100) + (vat ? ' including 20% VAT.' : ' excluding VAT.');
      }
    }
    write('impact', impact);
    el('impact').hidden = !impact;
    write('error', errors.join(' '));
  }

  fields.addEventListener('input', update);
  window.addEventListener('pageshow', update);
  update();
  fields.hidden = false;
})();
