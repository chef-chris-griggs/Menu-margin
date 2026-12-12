const hostname = 'mta-sts.miseenprice.co.uk';
const pathname = '/.well-known/mta-sts.txt';
const policy = [
  'version: STSv1',
  'mode: testing',
  'mx: route1.mx.cloudflare.net',
  'mx: route2.mx.cloudflare.net',
  'mx: route3.mx.cloudflare.net',
  'max_age: 86400',
  ''
].join('\r\n');

export default {
  fetch(request) {
    const url = new URL(request.url);
    if (url.hostname !== hostname || url.protocol !== 'https:' || url.pathname !== pathname || url.search) {
      return new Response(null, { status: 404 });
    }
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return new Response(null, { status: 405, headers: { Allow: 'GET, HEAD' } });
    }
    return new Response(request.method === 'HEAD' ? null : policy, {
      headers: {
        'Content-Type': 'text/plain; charset=utf-8',
        'Cache-Control': 'public, max-age=300',
        'X-Content-Type-Options': 'nosniff'
      }
    });
  }
};
