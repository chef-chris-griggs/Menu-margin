(() => {
  const tool = document.getElementById('pitch-tool');
  const inputs = [...tool.querySelectorAll('input')];
  const result = tool.querySelector('.pitch-summary');
  const money = pence => (pence / 100).toLocaleString('en-GB', {style:'currency', currency:'GBP'});

  function render(edited) {
    result.replaceChildren();
    if (inputs.some(field => !field.validity.valid)) {
      result.textContent = 'Enter a positive price and non-negative costs to the nearest penny. Use whole servings. Maximum per field is 1,000,000.';
      return;
    }
    const [price, food, extras, pitch, other, sales] = inputs.map((field, i) =>
      i === 5 ? field.valueAsNumber : Math.round(field.valueAsNumber * 100));
    const margin = price - food - extras;
    const fixed = pitch + other;
    const balance = margin * sales - fixed;
    const threshold = margin > 0 ? Math.ceil(fixed / margin).toLocaleString('en-GB') :
      margin === 0 && fixed === 0 ? 'Every sale breaks even' : 'No positive sales volume breaks even';
    for (const [label, value] of [
      ['Contribution per serving', money(margin)],
      ['Servings to break even', threshold],
      ['Balance at expected sales', money(balance)]
    ]) {
      const row = document.createElement('div');
      const amount = document.createElement('strong');
      amount.textContent = value;
      row.append(label, amount);
      result.append(row);
    }
    if (edited) document.dispatchEvent(new Event('kitchen-result'));
  }
  tool.addEventListener('input', () => render(true));
  tool.querySelector('button').addEventListener('click', () => {
    inputs.forEach(field => { field.value = field.defaultValue; });
    render(false);
  });
  render(false);
  tool.hidden = false;
})();
