// Ping product names (final UI standard section 9): the enforcement point an LLM key calls is the AI Gateway in PingOne Privilege.
// The lab-owned text a visitor reads (run-behind rows and reasons, the Real trace title, where logs stream) never says
// "Privilege gateway" or "LLM gateway". The shared run-observability panel's own layer label ("Agent gateway") is the shared
// kit's and is parked for the owner's decision 9.4-2.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { buildRunRecord, eventsFor, STREAMS } from '../src/runObs.js';
import { buildRealRunRecord, realEventsFor } from '../src/realObs.js';
import { realExchangeFor } from '../src/realTrace.js';
import { SCENARIOS, runScenario } from '../src/scenarios.js';
import { estimateTokens } from '../src/fallback.js';
import { exchangesFor } from '../src/runTrace.js';

const BASE = Date.parse('2026-11-24T10:00:00.000Z');
const RETIRED = /privilege gateway|llm gateway/i;

test('Mock run records and the log-stream list name the AI Gateway, never a retired gateway name', async () => {
  for (const s of SCENARIOS) {
    const out = runScenario(s.id);
    const events = eventsFor(out.result, { needed: estimateTokens(s.prompt), baseMs: BASE });
    const record = await buildRunRecord({ id: 'r', startedAt: new Date(BASE).toISOString(), endedAt: new Date(BASE + 1).toISOString(), events }, { clock: () => BASE });
    assert.doesNotMatch(JSON.stringify(record), RETIRED, s.id);
    assert.match(JSON.stringify(record), /AI Gateway/, s.id);
  }
  assert.doesNotMatch(JSON.stringify(STREAMS), RETIRED);
  assert.match(JSON.stringify(STREAMS), /AI Gateway/);
});

test('the Real record and trace title name the AI Gateway', async () => {
  for (const result of [
    { status: 200, text: 'ok', servingModel: 'm', fallbackHeader: null, usage: null, error: null, headers: [], request: { model: 'm', maxTokens: 8, messages: [] } },
    { status: 429, text: null, servingModel: null, fallbackHeader: null, usage: null, error: { code: 'rate_limited_observed', message: 'x' }, headers: [], request: { model: 'm', maxTokens: 8, messages: [] } },
  ]) {
    const events = realEventsFor(result, BASE);
    const record = await buildRealRunRecord({ id: 'r', startedAt: new Date(BASE).toISOString(), endedAt: new Date(BASE).toISOString(), events }, { clock: () => BASE });
    const ex = realExchangeFor(result, 'https://gateway.example');
    assert.doesNotMatch(JSON.stringify(record), RETIRED);
    assert.doesNotMatch(ex.title, RETIRED);
    assert.match(ex.title, /AI Gateway/);
  }
});

test('the Mock trace and refusal text call it the AI Gateway, never a bare "gateway"', () => {
  const BARE = /(^|[^I] )gateway\b|^Gateway\b|[^I] Gateway\b/;
  for (const s of SCENARIOS) {
    const out = runScenario(s.id);
    const ex = exchangesFor(out.result, { prompt: s.prompt, needed: estimateTokens(s.prompt) });
    for (const e of ex) {
      assert.doesNotMatch(e.title, BARE, `${s.id} step ${e.step}: ${e.title}`);
      for (const d of e.trace.decisions) assert.doesNotMatch(`${d.label} ${d.evidence}`, BARE, `${s.id}: ${d.id}`);
    }
    if (out.result.refusal) assert.doesNotMatch(out.result.refusal.message, BARE, s.id);
    assert.doesNotMatch(`${s.title} ${s.summary}`, BARE, s.id);
  }
});

test('a Real 200 row says the AI Gateway answered', () => {
  const ok = { status: 200, text: 'ok', servingModel: 'm', fallbackHeader: null, usage: null, error: null, headers: [], request: { model: 'm', maxTokens: 8, messages: [] } };
  const msgs = realEventsFor(ok, BASE).map((e) => e.message).join(' ');
  assert.match(msgs, /The AI Gateway answered HTTP 200/);
});

test('Mock and Real event messages say "AI Gateway"; only the shared layer is named "agent gateway"', () => {
  const BARE = /(^|[^I] )gateway\b|^Gateway\b|[^I] Gateway\b/;
  const clean = (m) => m.replace(/agent gateway/gi, '');
  for (const s of SCENARIOS) {
    const events = eventsFor(runScenario(s.id).result, { needed: estimateTokens(s.prompt), baseMs: BASE });
    for (const e of events) assert.doesNotMatch(clean(e.message), BARE, `${s.id}: ${e.message}`);
  }
  // Real: the event builder (no call is made) and every message and reason the Real lane can put in it.
  const real = [
    { status: 200, text: 'ok', servingModel: 'm', fallbackHeader: null, usage: null, error: null },
    { status: 429, observation: 'rate_limited_observed', error: { code: 'rate_limited_observed', message: 'x' } },
  ];
  for (const r of real) for (const e of realEventsFor(r, BASE)) assert.doesNotMatch(clean(e.message), BARE, e.message);
  const src = fs.readFileSync(new URL('../src/realGateway.js', import.meta.url), 'utf8');
  const lines = [...src.matchAll(/(?:message|reason): (['`])((?:(?!\1).)*)\1/g)].map((m) => m[2]);
  assert.ok(lines.length >= 10, `found ${lines.length} Real messages`);
  for (const line of lines) assert.doesNotMatch(line, BARE, line);
});

test('the Limits lists and the banner say "AI Gateway", never a bare "gateway"', async () => {
  const BARE = /(^|[^I] )gateway\b|^Gateway\b|[^I] Gateway\b/;
  const data = await import('../src/data.js');
  for (const line of [data.BANNER, ...data.UNVERIFIED, ...data.SOURCED, ...data.LAB_MODEL, ...data.NOT_CLAIMED]) assert.doesNotMatch(line, BARE, line);
});
