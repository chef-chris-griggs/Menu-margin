(() => {
  const tool = document.getElementById('event-calculator');
  if (!tool) return;
  const get = id => document.getElementById('event-' + id);
  const cost = get('cost'), guests = get('guests'), target = get('target');
  const output = get('output');
  const currency = new Intl.NumberFormat('en-GB', {style:'currency', currency:'GBP'});
  const money = pence => currency.format(pence / 100);

  function render() {
    const error = !cost.validity.valid ? 'Enter a food cost from £0.01 to £9,999,999.99, with up to two decimal places.' :
      !guests.validity.valid ? 'Enter a whole number of paying guests from 1 to 100,000.' :
      !target.validity.valid ? 'Enter a GP from 0 to 99.99%, with up to two decimal places.' : '';
    get('message').textContent = error;
    output.hidden = Boolean(error);
    if (error) return;

    // Divide once, in pence and basis points. Rounding the portion cost
    // before calculating the selling price can undershoot the requested GP.
    const total = Math.round(cost.valueAsNumber * 100);
    const covers = guests.valueAsNumber;
    const foodShare = 10000 - Math.round(target.valueAsNumber * 100);
    const price = Math.ceil(total * 10000 / (covers * foodShare));
    const sales = price * covers;
    get('per-head').textContent = total < covers ? 'Under £0.01' : money(total / covers);
    get('price').textContent = money(price);
    get('sales').textContent = money(sales);
    get('profit').textContent = money(sales - total);
  }

  get('fields').addEventListener('input', render);
  get('clear').addEventListener('click', () => {
    cost.value = guests.value = target.value = '';
    render();
    cost.focus();
  });
  get('reset').addEventListener('click', () => {
    for (const field of [cost, guests, target]) field.value = field.defaultValue;
    render();
  });
  render();
  tool.hidden = false;
})();
