const fields = document.getElementById('gp-fields');
const cost = document.getElementById('gp-cost');
const price = document.getElementById('gp-price');
const target = document.getElementById('gp-target');
const targetPrice = document.getElementById('gp-target-price');
const targetMessage = document.getElementById('gp-target-message');
const money = new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP' });
const percent = new Intl.NumberFormat('en-GB', { style: 'percent', maximumFractionDigits: 1 });

function updateGrossProfit() {
  const valid = cost.validity.valid && price.validity.valid;
  const profit = price.valueAsNumber - cost.valueAsNumber;
  document.getElementById('gp-error').textContent = valid ? '' :
    'Enter a cost of £0 or more and a selling price of at least £0.01 in whole pennies.';
  document.getElementById('gp-cash').textContent = valid ? money.format(profit) : '—';
  document.getElementById('gp-percent').textContent = valid ? percent.format(profit / price.valueAsNumber) : '—';
  document.getElementById('gp-food-cost').textContent = valid ? percent.format(cost.valueAsNumber / price.valueAsNumber) : '—';
}

function updateTargetPrice() {
  targetPrice.textContent = '—';
  let message = '';
  if (target.validity.badInput || (target.value && !target.validity.valid)) {
    message = 'Enter a GP target from 0% to 99.9% in steps of 0.1%.';
  } else if (target.value && cost.validity.valid) {
    if (cost.valueAsNumber === 0) {
      message = 'Enter a cost above £0 to work out a price for this target.';
    } else {
      const suggested = cost.valueAsNumber / (1 - target.valueAsNumber / 100);
      if (Number.isFinite(suggested)) {
        targetPrice.textContent = money.format(suggested);
      } else {
        message = 'Enter a smaller ingredient cost.';
      }
    }
  }
  targetMessage.textContent = message;
  targetMessage.hidden = !message;
}

function updateCalculators() {
  updateGrossProfit();
  updateTargetPrice();
}

fields.addEventListener('input', updateCalculators);
window.addEventListener('pageshow', updateCalculators);
fields.hidden = false;
updateCalculators();
