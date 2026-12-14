// This worked example uses fixed recipe quantities and ex-VAT prices.
(() => {
  const editor = document.getElementById('impact-editor');
  if (!editor) return;
  const fields = [...editor.querySelectorAll('input')];
  const [bag, curry, pudding] = fields;
  const results = editor.querySelector('.impact-results');
  const detail = document.getElementById('impact-detail');
  const gbp = new Intl.NumberFormat('en-GB', {style: 'currency', currency: 'GBP'});

  function update() {
    const mains = curry.valueAsNumber;
    const desserts = pudding.valueAsNumber;
    const invalid = fields.find(field => !field.validity.valid);
    results.hidden = Boolean(invalid) || mains + desserts === 0;
    if (results.hidden) {
      detail.textContent = invalid ? invalid.labels[0].textContent + '. ' + invalid.validationMessage :
        'Enter at least one portion sold to calculate food GP.';
      return;
    }

    // Use thousandths of a penny until display. A portion consumes 20 or 8
    // thousandths of a bag. Do not round fractional pennies per serving.
    const change = (Math.round(bag.valueAsNumber * 100) - 1000) * (20 * mains + 8 * desserts);
    const cost = (240 * mains + 120 * desserts) * 1000 + change;
    const sales = (800 * mains + 400 * desserts) * 1000;
    const money = amount => gbp.format(amount / 100000);
    const shift = change === 0 ? 'No change' : Math.abs(change) < 500 ? 'Under 1p' : money(Math.abs(change));
    document.getElementById('impact-cost').textContent = shift + (change > 0 ? ' more' : change < 0 ? ' less' : '');
    document.getElementById('impact-gp').textContent = '70% → ' + ((sales - cost) * 100 / sales).toFixed(2) + '%';
    detail.textContent = money(sales) + ' sales excluding VAT, ' + money(cost) + ' ingredients and ' +
      money(sales - cost) + ' food GP before labour and overheads.';
  }

  editor.addEventListener('input', update);
  document.getElementById('impact-reset').addEventListener('click', () => {
    for (const field of fields) field.value = field.defaultValue;
    update();
  });
  update();
  editor.hidden = false;
})();
