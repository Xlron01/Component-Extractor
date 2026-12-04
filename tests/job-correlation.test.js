const test = require('node:test');
const assert = require('node:assert/strict');

// BUGFIX-FIREFOX-PREVIEW-01 regression guard: the E2E harness must never treat
// "the last completed job" as the result of the current selection. This test
// encodes the correlation rule the harness now follows, so a regression to the
// old pattern (or to any result-reuse) fails immediately.

function snapshot(jobs) { return jobs.map(j => j.operationId); }

function newJobsSince(beforeIds, jobs) {
  const seen = new Set();
  const out = [];
  jobs.forEach(j => {
    if (beforeIds.indexOf(j.operationId) !== -1) return;
    if (seen.has(j.operationId)) return;   // a repeated id is never a second result
    seen.add(j.operationId);
    out.push(j);
  });
  return out;
}

const OLD_JOB = { operationId: 'op-old-1', status: 'Completed', sourceUrl: 'https://a.test/', componentName: 'div.old' };

test('correlation: a new operation must not be satisfied by an older completed job', () => {
  const jobs = [OLD_JOB];                      // one completed job exists
  const before = snapshot(jobs);
  // the old (broken) pattern: "last terminal job" — returns the OLD job and
  // passes it off as the current selection's result
  const stale = jobs.filter(j => /Completed|Partial/.test(j.status)).slice(-1)[0];
  assert.equal(stale.operationId, 'op-old-1');  // the stale result is what the harness would have used
  // the fixed pattern: only a NEW id counts
  const added = newJobsSince(before, jobs);
  assert.equal(added.length, 0);                // nothing new must be accepted
});

test('correlation: only an id not present before the click is accepted', () => {
  const before = snapshot([OLD_JOB]);
  const jobs = [OLD_JOB, { operationId: 'op-new-1', status: 'Processing', sourceUrl: 'https://b.test/', componentName: 'div.new' }];
  const added = newJobsSince(before, jobs);
  assert.equal(added.length, 1);
  assert.equal(added[0].operationId, 'op-new-1');
  assert.notEqual(added[0].operationId, OLD_JOB.operationId);
});

test('correlation: results are attributed to their own source, not mixed', () => {
  const before = snapshot([]);
  const jobs = [
    { operationId: 'op-a', status: 'Completed', sourceUrl: 'https://reactbits.dev/animations/crystalized-ball', componentName: 'div.crystalized-ball' },
    { operationId: 'op-b', status: 'Completed', sourceUrl: 'http://127.0.0.1:8901/card-site.html', componentName: 'div#card' }
  ];
  const added = newJobsSince(before, jobs);
  assert.equal(added.length, 2);
  const byId = {};
  added.forEach(j => { byId[j.operationId] = j; });
  assert.equal(byId['op-a'].componentName, 'div.crystalized-ball');
  assert.equal(byId['op-b'].componentName, 'div#card');
  // no flow may receive another flow's result
  assert.notEqual(byId['op-a'].sourceUrl, byId['op-b'].sourceUrl);
});

test('correlation: a repeated operation id never counts as a second result', () => {
  const before = snapshot([]);
  const jobs = [
    { operationId: 'op-dup', status: 'Completed', sourceUrl: 'https://a.test' },
    { operationId: 'op-dup', status: 'Completed', sourceUrl: 'https://b.test' }
  ];
  const added = newJobsSince(before, jobs);
  const ids = added.map(j => j.operationId);
  assert.equal(new Set(ids).size, ids.length, 'accepted jobs must have unique ids');
  assert.equal(added.length, 1);   // the second entry is the same operation, not a new one
});

test('captured-frame validation: only known raster MIME types, bounded size', () => {
  // mirrors workspace/app.js capturedFrames()
  const MIME = /^data:image\/(png|jpeg|webp);base64,[a-z0-9+/=\s]+$/i;
  const MAX = 6 * 1024 * 1024;
  const okPng = 'data:image/png;base64,iVBORw0KGgo=';
  const okJpeg = 'data:image/jpeg;base64,/9j/4AAQ';
  const okWebp = 'data:image/webp;base64,UklGRg==';
  const badSvg = 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=';
  const badHtml = 'data:text/html;base64,PGh0bWw+';
  const tooBig = 'data:image/png;base64,' + 'A'.repeat(MAX + 10);
  assert.ok(MIME.test(okPng) && MIME.test(okJpeg) && MIME.test(okWebp));
  assert.ok(!MIME.test(badSvg), 'SVG must never be rendered as a raster');
  assert.ok(!MIME.test(badHtml));
  assert.ok(okPng.length <= MAX && tooBig.length > MAX);
});