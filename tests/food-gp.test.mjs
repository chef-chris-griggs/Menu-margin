import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const read = ext => readFileSync(new URL('../marketing/food-gp-calculator.' + ext, import.meta.url), 'utf8');
const html = read('html');
const script = read('js');

function calculator() {
  let update;
  const nodes = new Map();
  for (const [, name] of html.matchAll(/id="gp-([^"]+)"/g)) {
    assert(!nodes.has(name), 'duplicate id ' + name);
    nodes.set(name, { addEventListener(event, fn) { if (event === 'input') update = fn; } });
  }
  const get = key => nodes.get(key);
  function set(key, number, valid = true) {
    Object.assign(get(key), { value: String(number), valueAsNumber: number === '' ? NaN : number, validity: { valid } });
    update?.();
  }
  for (const key of ['cost', 'price', 'target', 'rise']) {
    const tag = html.match(new RegExp('<input id="gp-' + key + '"[^>]*>'))[0];
    set(key, tag.match(/value="([^"]+)"/)?.[1] ?? '');
  }
  runInNewContext(script, {
    document: { getElementById: id => get(id.slice(3)) },
    window: { addEventListener() {} }
  });
  return { get, set, text: key => get(key).textContent, vat: enabled => { get('vat').checked = enabled; update(); } };
}

test('minimum price rounds up, cost ceiling rounds down, and VAT uses the unrounded amount', () => {
  const { text, set, vat, get } = calculator();
  assert.equal(text('percent'), '70%');
  assert.equal(text('target-price'), '£12.00');
  assert.equal(text('gross'), '£14.40');
  assert.equal(text('max'), '£3.60');
  set('cost', 4);
  set('price', 13.33);
  assert.equal(text('percent'), '69.99%');
  assert.equal(text('target-price'), '£13.34');
  assert.equal(text('gross'), '£16.00');
  assert.equal(text('max'), '£3.99');
  assert.match(text('target-message'), /£0.01/);
  vat(true);
  set('price', 16);
  assert.equal(text('max'), '£4.00');
  assert.equal(text('percent'), '70%');
  assert(get('target-message').hidden);
  set('cost', 1.30);
  assert.equal(text('target-price'), '£4.34');
  set('cost', 3.600001);
  assert.equal(text('target-price'), '£12.01');
});

test('supplier change recalculates GP and each VAT basis without mutating the original', () => {
  const { text, set, vat, get } = calculator();
  set('rise', 0.005);
  assert.match(text('impact'), /£0\.50 extra across 100 portions/);
  set('rise', 0.30);
  assert.match(text('impact'), /£30\.00 extra across 100 portions/);
  assert.match(text('impact'), /£3.90.*£8.10.*67.5%.*£13.00/);
  vat(true);
  set('price', 14.40);
  assert.equal(text('net'), '£12.00');
  assert.equal(text('cash'), '£8.40');
  assert.match(text('impact'), /£3.90.*£8.10.*67.5%.*£15.60/);
  set('rise', -1, false);
  assert(get('impact').hidden);
  set('rise', '');
  assert.equal(text('error'), '');
});

test('independent targets, missing values and boundaries', () => {
  const { text, set, get } = calculator();
  set('target', 0);
  assert.equal(text('target-price'), '£3.60');
  set('target', 99.9);
  assert.equal(text('target-price'), '£3,600.00');
  set('target', 100, false);
  assert(get('goal').hidden);
  assert.match(text('error'), /99.9/);
  set('target', '');
  assert.equal(text('error'), '');
  assert(get('goal').hidden);
  set('target', 70);
  set('cost', '', false);
  assert.equal(text('max'), '£3.60');
  assert.equal(text('target-price'), '—');
  set('cost', 0);
  assert.equal(text('percent'), '100%');
  assert.equal(text('target-price'), '—');
  set('cost', 3.60);
  set('price', '', false);
  assert.equal(text('max'), '—');
  assert.equal(text('target-price'), '£12.00');
});
