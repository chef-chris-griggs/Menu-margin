import assert from 'node:assert/strict';
import { test } from 'node:test';
import worker from './mta-sts-policy.mjs';

const url = 'https://mta-sts.miseenprice.co.uk/.well-known/mta-sts.txt';

test('publishes only a non-enforcing policy matching the three verified MX hosts', async () => {
  const response = worker.fetch(new Request(url));
  assert.equal(response.status, 200);
  assert.match(response.headers.get('Content-Type'), /^text\/plain/);
  assert.equal(response.headers.get('Location'), null);
  assert.equal(await response.text(), [
    'version: STSv1', 'mode: testing',
    'mx: route1.mx.cloudflare.net', 'mx: route2.mx.cloudflare.net',
    'mx: route3.mx.cloudflare.net', 'max_age: 86400', ''
  ].join('\r\n'));
});
test('HEAD works; all other hosts, routes and methods are non-served', async () => {
  const head = worker.fetch(new Request(url, { method: 'HEAD' }));
  assert.equal(head.status, 200);
  assert.equal(await head.text(), '');
  assert.equal(worker.fetch(new Request(url, { method: 'POST' })).status, 405);
  for (const address of [url + '?other=1', url.replace('https:', 'http:'), url.replace('mta-sts.miseenprice.co.uk', 'miseenprice.co.uk'), new URL('/', url).href]) {
    assert.equal(worker.fetch(new Request(address)).status, 404);
  }
});
