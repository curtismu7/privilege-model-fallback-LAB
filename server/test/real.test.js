// Real mode against loopback fakes only. SENTINEL is not a real credential and must never leave the process in output or logs.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import dns from 'node:dns';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRealGateway, gatewaySelfTest, headerAllowed, isPrivateAddress, makeLookup, parseGatewayUrl, readRealSettings, LANE_PATH, REAL_LIMITS } from '../src/realGateway.js';
import { assertTrace } from '../src/gatewayTrace.js';
import { assertRunObservability } from '../src/runObservability.js';
import { startLab } from './helpers.js';
import { installNetguard } from '../src/netguard.js';

const SENTINEL = 'pmf-test-sentinel-9f3a1c77d2e84b5aa0c6';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const OVERRIDE = Object.freeze({ allowLoopbackHttp: true });
const PUBLIC = (rest) => `https://${rest}`;
const PROMPT = 'Which model answered this request?';

async function fakeGateway(handler) {
  const seen = [];
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', async () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      let json = null; try { json = JSON.parse(raw); } catch { /* invalid */ }
      seen.push({ method: req.method, url: req.url, headers: req.headers, json });
      const out = await handler(seen.at(-1), seen.length);
      if (out === 'hang') return;
      res.writeHead(out.status ?? 200, out.headers ?? {});
      res.end(out.body ?? '');
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { url: `http://127.0.0.1:${server.address().port}`, seen, close: () => new Promise((r) => { server.closeAllConnections(); server.close(r); }) };
}
const answer = (text, extra = {}) => ({
  status: 200,
  headers: { 'content-type': 'application/json', 'x-request-id': 'req-123', 'x-not-listed': 'not-shown', ...(extra.headers ?? {}) },
  body: JSON.stringify({ model: 'fake-model', choices: [{ message: { content: text }, finish_reason: 'stop' }], usage: { prompt_tokens: 12, completion_tokens: 7, nested: { no: 1 } }, ...(extra.body ?? {}) }),
});
const envFor = (gw, extra = {}) => ({ PMF_LLM_GATEWAY_URL: gw.url, PMF_LLM_VIRTUAL_KEY: SENTINEL, ...extra });
async function withLab(opts, fn) {
  const lines = [];
  const lab = await startLab({ log: (l) => lines.push(l), gatewayTestOverride: OVERRIDE, ...opts });
  try { return await fn(lab, { lines }); } finally { await lab.close(); }
}

for (const [name, env, reason] of [
  ['nothing set', {}, /needs PMF_LLM_GATEWAY_URL .* and PMF_LLM_VIRTUAL_KEY/],
  ['only a URL', { PMF_LLM_GATEWAY_URL: 'https://gateway.example' }, /needs PMF_LLM_GATEWAY_URL .* and PMF_LLM_VIRTUAL_KEY/],
  ['only a key', { PMF_LLM_VIRTUAL_KEY: SENTINEL }, /needs PMF_LLM_GATEWAY_URL .* and PMF_LLM_VIRTUAL_KEY/],
  ['a malformed key', { PMF_LLM_GATEWAY_URL: 'https://gateway.example', PMF_LLM_VIRTUAL_KEY: 'not a key' }, /space, line break/],
  ['http', { PMF_LLM_GATEWAY_URL: 'http://gateway.example', PMF_LLM_VIRTUAL_KEY: SENTINEL }, /must be an https URL/],
  ['a private address', { PMF_LLM_GATEWAY_URL: PUBLIC('10.1.2.3'), PMF_LLM_VIRTUAL_KEY: SENTINEL }, /public host/],
  ['userinfo', { PMF_LLM_GATEWAY_URL: 'https://u:p@gateway.example', PMF_LLM_VIRTUAL_KEY: SENTINEL }, /user name or password/],
  ['a query', { PMF_LLM_GATEWAY_URL: 'https://gateway.example/?key=x', PMF_LLM_VIRTUAL_KEY: SENTINEL }, /query or fragment/],
]) test(`Real is unavailable for ${name}, with an explanatory 409 and Mock still usable`, async () => {
  await withLab({ env }, async (lab) => {
    const info = (await lab.get('/api/info')).json;
    assert.equal(info.source, 'mock'); assert.equal(info.realAvailable, false); assert.match(info.realReason, reason);
    const mode = await lab.send('POST', '/api/mode', { source: 'real' });
    assert.equal(mode.status, 409); assert.equal(mode.json.message, info.realReason);
    assert.equal((await lab.send('POST', '/api/real/run', { prompt: PROMPT })).json.error, 'real_not_active');
    assert.equal((await lab.send('POST', '/api/run', { prompt: PROMPT })).status, 200);
    assert.doesNotMatch(info.realReason + mode.text, new RegExp(SENTINEL));
  });
});

test('the public URL policy and DNS-pinning lookup reject redirects, unusual addresses and rebinding', async () => {
  for (const ok of ['https://gateway.example', 'https://gateway.example:8443/base/', PUBLIC('203.0.114.9')]) assert.equal(parseGatewayUrl(ok).ok, true, ok);
  for (const bad of ['', 'gateway.example', 'http://gateway.example', PUBLIC('127.1'), PUBLIC('2130706433'), 'https://[::1]', PUBLIC('[::ffff:127.0.0.1]'), PUBLIC('[fd00::1]'), PUBLIC('172.16.0.1'), PUBLIC('192.168.1.1'), PUBLIC('169.254.169.254'), 'https://localhost', PUBLIC('app.example:99999'), PUBLIC('printer.example:99999'), PUBLIC('svc.example:99999'), PUBLIC('intranet'), 'https://u@gateway.example', 'https://gateway.example#x', 'https://gateway.example/a b']) assert.equal(parseGatewayUrl(bad).ok, false, bad);
  assert.equal(parseGatewayUrl('http://127.0.0.1:9', { allowLoopbackHttp: true }).ok, true);
  assert.equal(parseGatewayUrl('https://127.0.0.1', { allowLoopbackHttp: true }).ok, false);
  for (const a of ['127.0.0.1', '10.0.0.1', '169.254.1.1', '::1', 'fe80::1', 'fc00::1', '::ffff:7f00:1', '0.0.0.0', 'nope']) assert.equal(isPrivateAddress(a), true, a);
  for (const a of ['8.8.8.8', '2001:4860:4860::8888']) assert.equal(isPrivateAddress(a), false, a);
  for (const all of [false, true]) {
    const lookup = (_h, _o, cb) => all ? cb(null, [{ address: '127.0.0.1', family: 4 }]) : cb(null, '127.0.0.1', 4);
    const code = await new Promise((r) => makeLookup(lookup)('gateway.example', { all }, (e) => r(e?.code)));
    assert.equal(code, 'PMF_PRIVATE_ADDRESS');
  }
  assert.equal(gatewaySelfTest().ok, true);
});

test('the production send path refuses a private DNS answer before sending anything', async () => {
  const asked = [];
  const lookup = (host, opts, cb) => { asked.push(host); return opts?.all ? cb(null, [{ address: '127.0.0.1', family: 4 }]) : cb(null, '127.0.0.1', 4); };
  await withLab({ env: { PMF_LLM_GATEWAY_URL: 'https://gateway.example', PMF_LLM_VIRTUAL_KEY: SENTINEL }, gatewayTestOverride: { lookup } }, async (lab) => {
    assert.equal((await lab.get('/api/info')).json.realAvailable, true);
    const r = await lab.send('POST', '/api/real/run', { prompt: PROMPT });
    assert.equal(r.json.error.code, 'private_address'); assert.deepEqual(asked, ['gateway.example']);
    assert.equal(r.json.sent, true, 'a call was attempted, but no HTTP response is claimed');
    assert.equal(r.json.status, null); assert.deepEqual(assertTrace(r.json.trace.exchanges[0].trace), []);
  });
});

test('mode switches and Reset cannot be undone by a late Real response', async () => {
  for (const clear of ['mode', 'reset']) {
    let release;
    const gw = await fakeGateway(async () => { await new Promise((resolve) => { release = resolve; }); return answer('late result'); });
    try {
      await withLab({ env: envFor(gw) }, async (lab, { lines }) => {
        const pending = lab.send('POST', '/api/real/run', { prompt: PROMPT });
        while (!release) await new Promise((resolve) => setImmediate(resolve));
        await lab.send('POST', clear === 'mode' ? '/api/mode' : '/api/reset', clear === 'mode' ? { source: 'mock' } : {});
        assert.equal((await lab.get('/api/run-observability')).json.record, null);
        release();
        const late = await pending;
        assert.equal(late.status, 409); assert.equal(late.json.error, 'stale_response');
        assert.equal(late.json.text, undefined); assert.equal(late.json.trace, undefined);
        assert.equal((await lab.get('/api/run-observability')).json.record, null);
        if (clear === 'reset') {
          assert.equal((await lab.send('POST', '/api/run', { prompt: PROMPT })).json.text, undefined);
          assert.equal((await lab.get('/api/run-observability')).json.record.source, 'mock', 'later Mock evidence stays Mock; the invalidated Real response cannot overwrite it');
        }
        assert.equal((await lab.get('/api/log')).json.runs.length, clear === 'reset' ? 1 : 0);
        assert.equal((await lab.get('/api/log')).json.runs[0]?.kind, clear === 'reset' ? 'live' : undefined);
        assert.equal(lines.some((line) => /kind=real|step=gateway-response/.test(line)), false, 'invalidated Real responses emit no evidence decisions');
      });
    } finally { await gw.close(); }
  }
});

test('a mode switch away and back cannot revive a pre-switch Real response', async () => {
  let release;
  const gw = await fakeGateway(async () => { await new Promise((resolve) => { release = resolve; }); return answer('obsolete result'); });
  try {
    await withLab({ env: envFor(gw) }, async (lab, { lines }) => {
      const pending = lab.send('POST', '/api/real/run', { prompt: PROMPT });
      while (!release) await new Promise((resolve) => setImmediate(resolve));
      await lab.send('POST', '/api/mode', { source: 'mock' });
      await lab.send('POST', '/api/mode', { source: 'real' });
      release();
      const late = await pending;
      assert.equal(late.status, 409); assert.equal(late.json.error, 'stale_response');
      assert.equal(late.json.text, undefined); assert.equal(late.json.trace, undefined);
      assert.equal((await lab.get('/api/run-observability')).json.record, null);
      assert.deepEqual((await lab.get('/api/log')).json.runs, []);
      assert.equal(lines.length, 1, 'only the response status line is emitted, no evidence decisions');
    });
  } finally { await gw.close(); }
});

test('mode switches clear completed run history as well as current observability evidence', async () => {
  const gw = await fakeGateway(() => answer('completed before switching'));
  try {
    await withLab({ env: envFor(gw) }, async (lab) => {
      assert.equal((await lab.send('POST', '/api/real/run', { prompt: PROMPT })).status, 200);
      assert.deepEqual((await lab.get('/api/log')).json.runs.map((entry) => entry.kind), ['real']);
      await lab.send('POST', '/api/mode', { source: 'mock' });
      assert.deepEqual((await lab.get('/api/log')).json.runs, []);
      assert.equal((await lab.get('/api/run-observability')).json.record, null);
      await lab.send('POST', '/api/run', { prompt: PROMPT });
      assert.deepEqual((await lab.get('/api/log')).json.runs.map((entry) => entry.kind), ['live']);
      await lab.send('POST', '/api/mode', { source: 'real' });
      assert.deepEqual((await lab.get('/api/log')).json.runs, []);
      assert.equal((await lab.get('/api/run-observability')).json.record, null);
    });
  } finally { await gw.close(); }
});

test('a virtual key pasted into the Real prompt is redacted from request and trace evidence', async () => {
  const gw = await fakeGateway(() => answer('done'));
  try {
    await withLab({ env: envFor(gw) }, async (lab) => {
      const r = await lab.send('POST', '/api/real/run', { prompt: `Do not expose ${SENTINEL} here.` });
      assert.equal(gw.seen[0].json.messages[0].content.includes(SENTINEL), true, 'the grading fixture sees the submitted prompt');
      assert.equal(r.json.request.messages[0].content, 'Do not expose [key removed] here.');
      assert.equal(JSON.stringify(r.json).includes(SENTINEL), false);
    });
  } finally { await gw.close(); }
});

test('configured Real defaults on, switches both ways per workspace, and only the test argument enables loopback http', async () => {
  const gw = await fakeGateway(() => answer('ok'));
  try {
    assert.equal(readRealSettings(envFor(gw)).available, false, 'an environment variable cannot activate the test seam');
    await withLab({ env: envFor(gw) }, async (lab) => {
      assert.equal((await lab.get('/api/info')).json.source, 'real');
      assert.equal((await lab.send('POST', '/api/mode', { source: 'mock' })).json.source, 'mock');
      assert.equal((await lab.send('POST', '/api/real/run', { prompt: PROMPT })).status, 409);
      assert.equal(gw.seen.length, 0);
      assert.equal((await lab.get('/api/info', { 'x-workspace': 'other' })).json.source, 'real', 'another workspace stays Real');
      assert.equal((await lab.send('POST', '/api/mode', { source: 'real' })).json.source, 'real');
      for (const body of [{}, { source: 'live' }, { source: 'mock', extra: true }, []]) assert.equal((await lab.send('POST', '/api/mode', body)).status, 400);
      await lab.send('POST', '/api/reset');
      assert.equal((await lab.get('/api/info')).json.source, 'real');
      assert.equal((await lab.send('POST', '/api/run', { prompt: PROMPT })).json.source, undefined, 'the Mock route remains directly usable');
      assert.equal(gw.seen.length, 0);
    });
  } finally { await gw.close(); }
});

test('Real success sends one non-streaming bounded OpenAI request and shows only observed evidence', async () => {
  const gw = await fakeGateway(() => answer('an answer', { headers: { 'x-llmgw-model-fallback': 'model-a -> model-b', 'x-llmgw-model-served': 'model-b' } }));
  try {
    await withLab({ env: envFor(gw) }, async (lab, { lines }) => {
      const r = await lab.send('POST', '/api/real/run', { prompt: PROMPT });
      assert.equal(r.status, 200); assert.equal(gw.seen.length, 1);
      assert.deepEqual(gw.seen[0].json, { model: 'gpt-4o-mini', max_tokens: 128, stream: false, messages: [{ role: 'user', content: PROMPT }] });
      assert.equal(gw.seen[0].headers.authorization, `Bearer ${SENTINEL}`); assert.equal(gw.seen[0].url, LANE_PATH);
      assert.equal(r.json.text, 'an answer'); assert.equal(r.json.servingModel, 'model-b'); assert.equal(r.json.fallbackHeader, 'model-a -> model-b');
      assert.equal(r.json.runId, 'run-1');
      assert.deepEqual((await lab.get('/api/log')).json.runs.map((entry) => entry.runId), ['run-1']);
      assert.deepEqual(r.json.usage, { prompt_tokens: 12, completion_tokens: 7 }); assert.equal(r.json.headers.some((h) => h.name === 'x-not-listed'), false);
      const trace = r.json.trace.exchanges[0].trace; assert.deepEqual(assertTrace(trace), []); assert.equal(trace.decisions.every((d) => d.basis === 'observed'), true);
      const obs = (await lab.get('/api/run-observability')).json.record;
      assert.equal(obs.source, 'real'); assert.deepEqual(assertRunObservability(obs), []); assert.equal(obs.rows.filter((x) => x.origin === 'response').length, 1);
      assert.doesNotMatch(r.text + JSON.stringify(obs) + lines.join('\n'), new RegExp(SENTINEL));
    });
  } finally { await gw.close(); }
});

test('request-scoped egress: a Mock workspace never unlocks the Real gateway, even during an overlapping Real request', async () => {
  const g = installNetguard();
  const env = { PMF_LLM_GATEWAY_URL: 'https://gateway.example', PMF_LLM_VIRTUAL_KEY: SENTINEL };
  let announceLookup = () => {};
  const lookupStarted = new Promise((resolve) => { announceLookup = resolve; });
  let releaseLookup = () => {};
  const lookupReleased = new Promise((resolve) => { releaseLookup = resolve; });
  // Hold the only Real lookup at the authorization boundary. It then stops locally, so this test never opens a public socket.
  const lookup = (_host, _opts, cb) => {
    announceLookup();
    lookupReleased.then(() => { const e = new Error('test stopped before connecting'); e.code = 'PMF_TEST_STOP'; cb(e); });
  };
  const lab = await startLab({ env, gatewayTestOverride: { lookup }, netguard: g });
  try {
    await lab.send('POST', '/api/mode', { source: 'mock' });
    await assert.rejects(dns.promises.lookup('gateway.example'), /network blocked/);
    assert.deepEqual(g.attempts, ['dns:gateway.example']);
    g.attempts.length = 0;
    const real = lab.send('POST', '/api/real/run', { prompt: PROMPT }, { 'x-workspace': 'other' });
    await lookupStarted;
    for (const route of ['chain', 'run', 'scenario']) {
      assert.equal((await lab.send(route === 'chain' ? 'PUT' : 'POST', `/api/${route}${route === 'scenario' ? '/primary-healthy' : ''}`, route === 'run' ? { prompt: PROMPT } : route === 'chain' ? { chain: [{ provider: 'provider-a', model: 'm', budgetTokens: 100 }] } : {})).status, 200, route);
    }
    assert.equal(g.wouldAllow('gateway.example'), false, 'a concurrent Mock request cannot inherit the Real request context');
    await assert.rejects(dns.promises.lookup('gateway.example'), /network blocked/, 'an actual lookup in the Mock context is refused, not merely checked');
    assert.deepEqual(g.attempts, ['dns:gateway.example']);
    releaseLookup();
    const finished = await real;
    assert.equal(finished.json.error.code, 'unreachable');
    assert.equal(g.wouldAllow('gateway.example'), false, 'end-of-request does not leak Real authorization');
  } finally { releaseLookup(); await lab.close(); g.restore(); }
});

test('the guarded DNS resolver path runs through makeLookup with every address checked', async () => {
  const original = dns.lookup;
  dns.lookup = (_host, _opts, cb) => cb(null, '127.0.0.1', 4);
  try {
    await withLab({ env: { PMF_LLM_GATEWAY_URL: 'https://gateway.example', PMF_LLM_VIRTUAL_KEY: SENTINEL }, gatewayTestOverride: {} }, async (lab) => {
      const r = await lab.send('POST', '/api/real/run', { prompt: PROMPT });
      assert.equal(r.json.error.code, 'private_address');
      assert.equal(r.json.status, null);
    });
  } finally { dns.lookup = original; }
});

test('a response containing an API error is not presented as assistant success', async () => {
  const gw = await fakeGateway(() => answer('not an answer', { body: { error: { message: 'the gateway reported an error' } } }));
  try {
    await withLab({ env: envFor(gw) }, async (lab) => {
      const r = await lab.send('POST', '/api/real/run', { prompt: PROMPT });
      assert.equal(r.json.error?.code, 'gateway_error');
      assert.match(r.json.error.message, /the gateway reported an error/);
      assert.equal(r.json.text, null);
    });
  } finally { await gw.close(); }
});

test('Real failure matrix: timeout, unreachable, redirects, 401/403/429/5xx, malformed and oversized responses are named, never replaced by Mock', async () => {
  const cases = [
    ['timeout', () => 'hang', 'timeout', { timeoutMs: 80 }],
    ['redirect', () => ({ status: 302, headers: { location: 'https://other.example/' } }), 'redirect_not_followed'],
    ['401', () => ({ status: 401, body: JSON.stringify({ error: { message: `bad ${SENTINEL}` } }) }), 'key_rejected'],
    ['403', () => ({ status: 403, body: '{}' }), 'key_rejected'],
    ['429', () => ({ status: 429, body: JSON.stringify({ error: { message: 'slow down' } }) }), 'rate_limited_observed'],
    ['503', () => ({ status: 503, body: 'temporarily unavailable' }), 'gateway_error'],
    ['non JSON', () => ({ status: 200, body: 'not json' }), 'bad_response'],
    ['missing text', () => ({ status: 200, body: '{"choices":[]}' }), 'bad_response'],
    ['oversized', () => ({ status: 200, body: 'z'.repeat(300 * 1024) }), 'response_too_large'],
  ];
  for (const [name, handler, code, extra] of cases) {
    const gw = await fakeGateway(handler);
    try {
      await withLab({ env: envFor(gw), ...(extra ? { gatewayTestOverride: { ...OVERRIDE, ...extra } } : {}) }, async (lab) => {
        const r = await lab.send('POST', '/api/real/run', { prompt: PROMPT });
        assert.equal(r.status, 200, name); assert.equal(r.json.error.code, code, name); assert.equal(r.json.text, null);
        assert.equal(r.json.source, 'real'); assert.equal(r.json.runId, 'run-1');
        assert.deepEqual(assertTrace(r.json.trace.exchanges[0].trace), [], name);
        if (code === 'timeout' || code === 'response_too_large') assert.equal(r.json.status, code === 'timeout' ? null : 200);
        else assert.equal(typeof r.json.status, 'number');
        assert.doesNotMatch(r.text, new RegExp(SENTINEL));
        assert.equal((await lab.get('/api/info')).json.source, 'real');
        const obs = (await lab.get('/api/run-observability')).json.record; assert.deepEqual(assertRunObservability(obs), [], name);
      });
    } finally { await gw.close(); }
  }
  const gw = await fakeGateway(() => answer('unused')); const env = envFor(gw); await gw.close();
  await withLab({ env }, async (lab) => {
    const r = await lab.send('POST', '/api/real/run', { prompt: PROMPT });
    assert.equal(r.json.error.code, 'unreachable'); assert.equal(r.json.status, null); assert.equal(r.json.trace.exchanges[0].trace.response, null);
  });
});

test('malformed mode and Real requests create and evict no workspace', async () => {
  const gw = await fakeGateway(() => answer('unused'));
  try {
    await withLab({ env: envFor(gw) }, async (lab) => {
      for (let i = 0; i < 20; i += 1) assert.equal((await lab.get('/api/chain', { 'x-workspace': `occupied-${i}` })).status, 200);
      for (const [path, body] of [
        ['/api/mode', {}], ['/api/mode', { source: 'live' }], ['/api/mode', { source: 'mock', extra: true }],
        ['/api/real/run', {}], ['/api/real/run', { prompt: '' }], ['/api/real/run', { prompt: 'x'.repeat(REAL_LIMITS.maxPromptChars + 1) }], ['/api/real/run', { prompt: PROMPT, extra: true }],
      ]) {
        const r = await lab.send('POST', path, body, { 'x-workspace': 'must-not-exist' });
        assert.equal(r.status, 400, `${path}: ${r.text}`);
        assert.equal(r.headers.get('x-workspace-fresh'), null, `${path} must not acquire the workspace`);
      }
      for (let i = 0; i < 20; i += 1) {
        const r = await lab.get('/api/chain', { 'x-workspace': `occupied-${i}` });
        assert.equal(r.headers.get('x-workspace-fresh'), '0', `occupied-${i} was not evicted`);
      }
      assert.equal(gw.seen.length, 0);
    });
  } finally { await gw.close(); }
});

test('caps, concurrency, per-workspace counters and Reset anti-abuse semantics', async () => {
  const gw = await fakeGateway(async () => { await new Promise((r) => setTimeout(r, 60)); return answer('ok'); });
  let t = 1_000_000;
  try {
    await withLab({ env: envFor(gw), now: () => t }, async (lab) => {
      const [a, b, other] = await Promise.all([
        lab.send('POST', '/api/real/run', { prompt: PROMPT }),
        lab.send('POST', '/api/real/run', { prompt: PROMPT }),
        lab.send('POST', '/api/real/run', { prompt: PROMPT }, { 'x-workspace': 'other' }),
      ]);
      assert.equal(a.status, 200);
      assert.deepEqual([b.status, b.json.error], [409, 'busy']);
      assert.deepEqual([other.status, other.json.error], [409, 'busy'], 'the in-flight lock cannot be bypassed by a workspace header');
      // Nine successful default-workspace calls plus one more fills the process-wide ten-call budget.
      for (let i = 1; i < REAL_LIMITS.perMinute; i += 1) assert.equal((await lab.send('POST', '/api/real/run', { prompt: PROMPT })).status, 200);
      assert.deepEqual((await lab.get('/api/real')).json.used, { minute: 10, day: 10 });
      assert.deepEqual((await lab.get('/api/real', { 'x-workspace': 'other' })).json.used, { minute: 0, day: 0 });
      assert.equal((await lab.get('/api/real', { 'x-workspace': 'other' })).json.processUsed.minute, 10);
      assert.equal((await lab.send('POST', '/api/real/run', { prompt: PROMPT })).json.error, 'minute_cap');
      assert.equal((await lab.send('POST', '/api/real/run', { prompt: PROMPT }, { 'x-workspace': 'other' })).json.error, 'process_minute_cap');
      await lab.send('POST', '/api/reset'); assert.equal((await lab.send('POST', '/api/real/run', { prompt: PROMPT })).json.error, 'minute_cap');
      t += 61_000; assert.equal((await lab.send('POST', '/api/real/run', { prompt: PROMPT })).status, 200);
      assert.equal((await lab.send('POST', '/api/real/run', { prompt: PROMPT }, { 'x-workspace': 'other' })).status, 200);
    });
  } finally { await gw.close(); }
});

test('the process-wide day cap survives workspace rotation and Reset', async () => {
  const gw = await fakeGateway(() => answer('ok'));
  let t = 1_000_000;
  try {
    const gateway = createRealGateway({ env: envFor(gw), now: () => t, testOverride: OVERRIDE });
    const workspaces = Array.from({ length: REAL_LIMITS.perDay }, (_, i) => ({ source: 'real', realCalls: [] }));
    for (const [i, ws] of workspaces.entries()) {
      if (i > 0 && i % REAL_LIMITS.perMinute === 0) t += 61_000; // isolate the day ceiling from the process-wide ten-per-minute ceiling
      const out = await gateway.run(PROMPT, ws);
      assert.equal(out.result?.text, 'ok', `call ${i + 1}: ${JSON.stringify(out.refused ?? out.result?.error)}`);
    }
    assert.equal(gw.seen.length, REAL_LIMITS.perDay);
    t += 61_000; // leave the most recent minute while all 100 calls remain inside the 24-hour process window
    for (const ws of [{ source: 'real', realCalls: [] }, workspaces[0]]) {
      const out = await gateway.run(PROMPT, ws);
      assert.deepEqual(out.refused, { status: 429, code: 'process_day_cap', message: 'The whole lab used its 100 Real calls in the last 24 hours. Opening another workspace does not reset this safety cap.' });
    }
    t += 86_400_001;
    assert.equal((await gateway.run(PROMPT, workspaces[0])).result.text, 'ok');
    assert.equal(gw.seen.length, REAL_LIMITS.perDay + 1);
  } finally { await gw.close(); }
});

test('rotating and recreating workspaces never resets the process-wide Real call ceiling', async () => {
  const gw = await fakeGateway(() => answer('ok'));
  try {
    await withLab({ env: envFor(gw) }, async (lab) => {
      for (let i = 0; i < REAL_LIMITS.perMinute; i += 1) {
        const r = await lab.send('POST', '/api/real/run', { prompt: PROMPT }, { 'x-workspace': `rotating-${i}` });
        assert.equal(r.status, 200, `call ${i}: ${r.text}`);
      }
      assert.equal(gw.seen.length, REAL_LIMITS.perMinute);
      for (const id of ['rotating-20', 'rotating-0', 'rotating-21']) {
        const r = await lab.send('POST', '/api/real/run', { prompt: PROMPT }, { 'x-workspace': id });
        assert.deepEqual([r.status, r.json.error], [429, 'process_minute_cap'], id);
      }
      assert.equal(gw.seen.length, REAL_LIMITS.perMinute, 'evicted and recreated ids cannot produce another upstream request');
    });
  } finally { await gw.close(); }
});

test('hostile prompts are refused before a call; echoed secrets are scrubbed after truncation', async () => {
  const gw = await fakeGateway((rec) => answer(`echo ${rec.headers.authorization}`, { headers: { 'x-request-id': rec.headers.authorization } }));
  try {
    await withLab({ env: envFor(gw) }, async (lab, { lines }) => {
      for (const body of [{}, { prompt: '' }, { prompt: 4 }, { prompt: 'x'.repeat(REAL_LIMITS.maxPromptChars + 1) }, { prompt: PROMPT, model: 'other' }]) assert.equal((await lab.send('POST', '/api/real/run', body)).status, 400);
      assert.equal(gw.seen.length, 0);
      const keyAfterCap = await answer(SENTINEL.padStart(REAL_LIMITS.textChars + 100, 'a'));
      await gw.close();
      const echo = await fakeGateway(() => keyAfterCap);
      try {
        const other = await startLab({ env: envFor(echo), gatewayTestOverride: OVERRIDE });
        try { const r = await other.send('POST', '/api/real/run', { prompt: PROMPT }); assert.doesNotMatch(r.text, new RegExp(SENTINEL)); }
        finally { await other.close(); }
      } finally { await echo.close(); }
    });
  } finally { await gw.close(); }
  for (const name of ['x-llmgw-model-fallback', 'x-llmgw-model-served', 'x-request-id', 'x-correlation-id']) assert.equal(headerAllowed(name), true);
  for (const name of ['set-cookie', 'authorization', 'x-api-key', 'server']) assert.equal(headerAllowed(name), false);
});

test('the gateway test seam and compose/env configuration stay narrow', () => {
  const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
  for (const p of ['server/src/index.js', 'Dockerfile', 'docker-compose.yml', '.env.example', 'server/src/safety.js', 'server/src/netguard.js']) assert.doesNotMatch(read(p), /gatewayTestOverride|testOverride|allowLoopbackHttp|TEST_OVERRIDE/, p);
  const users = fs.readdirSync(path.join(ROOT, 'server/src')).filter((f) => f.endsWith('.js') && /allowLoopbackHttp|testOverride|gatewayTestOverride/.test(fs.readFileSync(path.join(ROOT, 'server/src', f), 'utf8')));
  assert.deepEqual(users.sort(), ['app.js', 'realGateway.js']); assert.doesNotMatch(read('server/src/realGateway.js'), /process\.env/);
  assert.match(read('docker-compose.yml'), /PMF_LLM_GATEWAY_URL: \$\{PMF_LLM_GATEWAY_URL:-\}/); assert.match(read('docker-compose.yml'), /PMF_LLM_VIRTUAL_KEY: \$\{PMF_LLM_VIRTUAL_KEY:-\}/);
  assert.match(read('.env.example'), /write-only/);
});
