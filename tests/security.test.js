const test = require('node:test');
const assert = require('node:assert/strict');
const S = require('../background/security.js');

function makeResponse(status, options) {
  const opts = options || {};
  return {
    status,
    ok: status >= 200 && status < 300,
    url: opts.url || '',
    headers: {
      get(name) {
        return String(name).toLowerCase() === 'location' ? (opts.location || null) : null;
      }
    },
    json: async () => opts.json,
    blob: async () => ({ type: 'image/png' })
  };
}

test('redactUrl removes query and fragment and redacts token-like path segments', () => {
  const opaque = 'AbCdEf12345678901234567890';
  const url = 'https://example.com/api/token/' + opaque + '?secret=xyz&page=1#frag';
  assert.equal(S.redactUrl(url), 'https://example.com/api/[redacted]/[redacted]');
  assert.ok(!S.redactUrl(url).includes('secret'));
  assert.equal(S.redactUrl('not a url'), '[invalid-url]');
});

test('sanitizeUrl keeps the metadata-only shape used by the CDP adapter', () => {
  const result = S.sanitizeUrl('https://example.com/api?token=SECRET&page=1');
  assert.equal(result.endpoint, 'https://example.com/api');
  assert.ok(result.queryKeys.includes('token=[redacted]'));
  assert.ok(result.queryKeys.includes('page'));
  assert.ok(!JSON.stringify(result).includes('SECRET'));
  const sw = S.sanitizeUrl('https://example.com/sw.js?token=abc');
  assert.match(sw.endpoint, /sw\.js$/);
  assert.ok(!sw.endpoint.includes('abc'));
});

test('redactText removes embedded URL secrets from free-form error strings', () => {
  const text = S.redactText('fetch failed https://x.test/token/SECRET12345678901234567890?key=abc#f');
  assert.ok(!text.includes('SECRET12345678901234567890'));
  assert.ok(!text.includes('?key=abc'));
});

test('assertHttpUrl allows only http(s) and rejects credentials', () => {
  assert.equal(S.assertHttpUrl('https://example.com/x').protocol, 'https:');
  assert.equal(S.assertHttpUrl('http://example.com/x').protocol, 'http:');
  for (const bad of ['file:///etc/passwd', 'javascript:alert(1)', 'data:text/plain,hi',
    'chrome-extension://abc/popup.html']) {
    assert.throws(() => S.assertHttpUrl(bad), /Blocked scheme/);
  }
  assert.throws(() => S.assertHttpUrl('https://user:pass@example.com/'), /credentials/);
});

test('safeFetch issues manual redirects and never calls fetch for blocked schemes', async () => {
  let calls = 0;
  const fetchImpl = async () => { calls++; return makeResponse(200); };
  await S.safeFetch('https://example.com/a.png', { fetch: fetchImpl });
  assert.equal(calls, 1);
  await assert.rejects(S.safeFetch('file:///etc/passwd', { fetch: fetchImpl }), /Blocked scheme/);
  assert.equal(calls, 1);
});

test('safeFetch follows http(s) redirects but blocks redirects to private schemes', async () => {
  const seen = [];
  const fetchImpl = async url => {
    seen.push(url);
    if (seen.length === 1) return makeResponse(302, { location: 'https://cdn.test/img.png' });
    return makeResponse(200, { url });
  };
  const response = await S.safeFetch('https://example.com/start', { fetch: fetchImpl });
  assert.equal(response.status, 200);
  assert.deepEqual(seen, ['https://example.com/start', 'https://cdn.test/img.png']);

  const badFetch = async () => makeResponse(302, { location: 'file:///etc/passwd' });
  await assert.rejects(S.safeFetch('https://example.com/start', { fetch: badFetch }),
    /Blocked scheme/);
});

test('safeFetch caps redirect chains', async () => {
  let calls = 0;
  const fetchImpl = async () => {
    calls++;
    return makeResponse(302, { location: 'https://example.com/loop' });
  };
  await assert.rejects(S.safeFetch('https://example.com/loop', { fetch: fetchImpl }),
    /Too many redirects/);
  assert.equal(calls, S.MAX_REDIRECTS + 1);
});

test('Unicorn fetch validates project ids and only uses fixed https hosts', async () => {
  const urls = [];
  const fetchImpl = async url => {
    urls.push(url);
    if (urls.length === 1) return makeResponse(404);
    return makeResponse(200, { json: { ok: true } });
  };
  const data = await S.fetchUnicornScene('abc-123', { fetch: fetchImpl });
  assert.deepEqual(data, { ok: true });
  assert.deepEqual(urls, [
    'https://assets.unicorn.studio/embeds/abc-123',
    'https://storage.googleapis.com/unicornstudio-production/embeds/abc-123'
  ]);
  await assert.rejects(S.fetchUnicornScene('../../evil', { fetch: fetchImpl }),
    /Invalid Unicorn project id/);
  assert.equal(urls.length, 2);
});
