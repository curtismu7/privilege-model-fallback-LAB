import test from 'node:test';
import assert from 'node:assert/strict';
import { STORIES, scanStories, buildStories } from '../src/stories.js';
import { VERTICALS, CAST_KEYS, DEFAULT_VERTICAL, tokensIn, unfilled, castFor, verticalFrom } from '../src/cast.js';
import fs from 'node:fs';
import { loadTalkTrack, buildTalkTrack } from '../src/talkTrack.js';
import { validateConfig, castForVertical, loadCustomerConfig, logCustomerWarnings, publicConfig } from '../src/customer.js';
import { SCENARIOS, runScenario } from '../src/scenarios.js';
import { startLab } from './helpers.js';
import { AIRLINE, findRetiredNames } from '../src/brand/airlineBrand.js';
import { eventsFor, buildRunRecord } from '../src/runObs.js';
import { exchangesFor } from '../src/runTrace.js';
import { estimateTokens } from '../src/fallback.js';

test('four vertical packs define the same cast keys, all plain text', () => {
  assert.deepEqual(Object.keys(VERTICALS).sort(), ['airlines', 'finance', 'health', 'retail']);
  for (const v of Object.values(VERTICALS)) {
    assert.deepEqual(Object.keys(v.cast).sort(), [...CAST_KEYS].sort(), v.id);
    for (const [k, t] of Object.entries(v.cast)) assert.ok(typeof t === 'string' && t.length > 0 && !/[<>{}]|:\/\//.test(t), `${v.id}.${k}`);
  }
});

test('every token a story or a talk-track section uses is defined by every vertical pack (a test fails on an undefined token)', () => {
  const talk = Object.fromEntries(loadTalkTrack().map((t) => [`talk-track ${t.id}`, t]));
  const scan = scanStories(STORIES, VERTICALS, talk);
  assert.deepEqual(scan.missing, []);
  assert.ok(scan.tokens.length >= 4, 'the stories really use {{cast}} tokens');
});

test('the check does fail on an undefined token and an unfilled one is left visible', () => {
  const bad = scanStories([{ id: 'S99', title: 'x {{castNope}}' }], VERTICALS);
  assert.match(bad.missing.join(), /S99 uses \{\{castNope\}\} which airlines lacks/);
  assert.deepEqual([...tokensIn({ a: ['{{ castBrand }}', { b: '{{castKey}}' }] })].sort(), ['castBrand', 'castKey']);
  assert.deepEqual(unfilled({ a: '{{castBrand}} {{nope}}' }, castFor('airlines')), ['nope']);
});

test('eleven stories, one per scenario, each with its own talk-track section; the story names a scenario that passes its expectation', () => {
  assert.equal(STORIES.length, 11);
  assert.deepEqual(STORIES.map((s) => s.scenario).sort(), SCENARIOS.map((s) => s.id).sort());
  const sections = new Set(loadTalkTrack().map((t) => t.id));
  for (const s of STORIES) {
    assert.match(s.id, /^S\d{2}$/);
    assert.ok(sections.has(s.id), `${s.id} has a talk-track section`);
    assert.equal(runScenario(s.scenario).pass, true, s.scenario);
  }
});

test('stories are filled for the picked vertical and never leave a token behind', () => {
  for (const v of Object.values(VERTICALS)) {
    const filled = JSON.stringify([buildStories(v.cast), buildTalkTrack(v.cast)]);
    assert.doesNotMatch(filled, /\{\{/, v.id);
    assert.ok(filled.includes(v.cast.castBrand), v.id);
  }
});

test('the talk track says what is sourced and never overclaims', () => {
  const text = loadTalkTrack().map((t) => t.say).join('\n');
  assert.match(text, /2026-11-21 release notes/);
  assert.match(text, /UNVERIFIED/);
  assert.match(text, /the AI Gateway's own rate-limit refusal never triggers/);
});

test('customer.config (rule 12): bad fields fall back to defaults with a warning, never a throw; markup and links are refused', () => {
  const ok = validateConfig({ name: 'Acme Test', vertical: 'health', cast: { brand: 'Acme Test', keyName: 'acme-key' } });
  assert.equal(ok.config.name, 'Acme Test'); assert.equal(ok.config.cast.castBrand, 'Acme Test'); assert.equal(ok.config.cast.castKey, 'acme-key'); assert.deepEqual(ok.warnings, []);
  const bad = validateConfig({ name: '<script>', vertical: 'mining', cast: { keyName: 'Bad Key!', app: 'see https://evil.example', extra: 'x' }, other: 1 });
  assert.equal(bad.config.name, 'Privilege model fallback LAB');
  assert.equal(bad.config.vertical, 'airlines');
  assert.ok(bad.warnings.length >= 5, bad.warnings.join('; '));
  assert.deepEqual(validateConfig('nope').config.vertical, 'airlines');
  assert.match(loadCustomerConfig({ file: '/nonexistent/customer.config.json', env: {} }).config.name, /fallback LAB/);
  assert.equal(castForVertical(ok, 'finance').vertical, 'finance');
  assert.equal(castForVertical(ok, 'nope'), null);
  assert.equal(publicConfig(ok).verticals.length, 4);
});

test('GET /api/story: the vertical picker, the configured brand on its own vertical, a 400 for an unknown vertical', async () => {
  const customer = validateConfig({ vertical: 'health', cast: { brand: 'Test Brand Co' } });
  const lab = await startLab({ customer });
  try {
    const mine = (await lab.get('/api/story')).json;
    assert.equal(mine.vertical, 'health'); assert.equal(mine.cast.castBrand, 'Test Brand Co');
    assert.equal(mine.stories.length, 11); assert.equal(mine.verticals.length, 4);
    assert.ok(mine.talkTrack.every((t) => t.id && t.title && t.say));
    const other = (await lab.get('/api/story?vertical=finance')).json;
    assert.equal(other.cast.castBrand, VERTICALS.finance.cast.castBrand, 'another pack never carries the customer\'s brand');
    const bad = await lab.get('/api/story?vertical=__proto__');
    assert.deepEqual([bad.status, bad.json.error], [400, 'unknown_vertical']);
    assert.equal((await lab.send('POST', '/api/story', {})).status, 405);
  } finally { await lab.close(); }
});

test('a bad customer.config field is never silent: each warning is logged at start-up with the key sanitised, and /api/story carries them (and the tagline) for the page', async () => {
  const customer = validateConfig({ tagline: '<b>x</b>', name: 'Ok Name', vertical: 'mining', 'bad\nkey': 1, cast: { app: 'see https://evil.example' } });
  assert.ok(customer.warnings.length >= 4, customer.warnings.join('; '));
  const lines = [];
  assert.equal(logCustomerWarnings(customer, (l) => lines.push(l), '[t]'), customer.warnings.length);
  assert.equal(lines.length, customer.warnings.length);
  for (const l of lines) { assert.match(l, /^\[t\] customer\.config: /); assert.ok(!/[\r\n]/.test(l), 'one line per warning'); }
  assert.equal(logCustomerWarnings(validateConfig({}), () => assert.fail('nothing to log')), 0);
  const lab = await startLab({ customer });
  try {
    const story = (await lab.get('/api/story')).json;
    assert.deepEqual(story.warnings, customer.warnings);
    assert.equal(story.tagline, `For ${AIRLINE.name}: an LLM key names a second model that answers when the first cannot.`, 'a bad tagline falls back to the default, which is what the page shows, and it names the airline');
    assert.equal(story.name, 'Ok Name');
  } finally { await lab.close(); }
  const good = validateConfig({ tagline: 'Fallback, in plain words' });
  const lab2 = await startLab({ customer: good });
  try { assert.equal((await lab2.get('/api/story')).json.tagline, 'Fallback, in plain words'); } finally { await lab2.close(); }
});

test('the default tagline (the subtitle on the default page) names the customer of the pack in view; a customer\'s own tagline is shown as written', async () => {
  const lab = await startLab({ customer: validateConfig({}) });
  try {
    assert.equal((await lab.get('/api/story')).json.tagline, `For ${AIRLINE.name}: an LLM key names a second model that answers when the first cannot.`);
    assert.equal((await lab.get('/api/story?vertical=airlines')).json.tagline, `For ${AIRLINE.name}: an LLM key names a second model that answers when the first cannot.`);
    for (const [v, brand] of [['retail', 'Northwind Retail'], ['health', 'Contoso Health'], ['finance', 'Fabrikam Bank']]) {
      const tagline = (await lab.get(`/api/story?vertical=${v}`)).json.tagline;
      assert.equal(tagline, `For ${brand}: an LLM key names a second model that answers when the first cannot.`, v);
      assert.deepEqual(findRetiredNames(tagline), [], v);
    }
  } finally { await lab.close(); }
});

// Retired names: the earlier airline brands and the other packs' brands must not appear anywhere in the airline run.
const RETIRED = ['Meridian Air', 'Meridian Journeys', 'Skyline Air', 'Northwind', 'Contoso', 'Fabrikam', 'Tessera Travel', 'Harbor', 'Vellum'];
const retiredIn = (text) => [...RETIRED.filter((n) => text.includes(n)), ...findRetiredNames(text)];

test('the default story is the shared airline: a fresh run (no config) shows it, an unknown vertical falls back to it, and the older packs still render their own brands', async () => {
  assert.equal(DEFAULT_VERTICAL, AIRLINE.vertical);
  assert.equal(verticalFrom('mining'), 'airlines'); assert.equal(verticalFrom(undefined), 'airlines');
  assert.equal(VERTICALS.airlines.cast.castBrand, AIRLINE.name);
  assert.equal(validateConfig({}).config.vertical, 'airlines');
  assert.equal(validateConfig({}).config.cast.castBrand, AIRLINE.name);
  assert.equal(validateConfig({ vertical: 'retail' }).config.vertical, 'retail', 'a saved config that says retail keeps working');
  const lab = await startLab();
  try {
    const story = (await lab.get('/api/story')).json;
    assert.equal(story.vertical, 'airlines'); assert.equal(story.cast.castBrand, AIRLINE.name);
    assert.deepEqual(story.verticals.map((v) => v.id), ['airlines', 'finance', 'health', 'retail']);
    for (const [id, brand] of [['retail', 'Northwind Retail'], ['health', 'Contoso Health'], ['finance', 'Fabrikam Bank'], ['airlines', AIRLINE.name]]) {
      const o = (await lab.get(`/api/story?vertical=${id}`)).json;
      assert.equal(o.cast.castBrand, brand); assert.ok(JSON.stringify(o.stories).includes(brand), id);
    }
  } finally { await lab.close(); }
});

test('the airline run carries no retired or other-pack brand: stories, talk track, diagram, a run, the example config and the content pack', async () => {
  const lab = await startLab();
  try {
    const seen = { story: (await lab.get('/api/story')).text, diagram: (await lab.get('/api/diagram?name=model-fallback')).text, scenarios: (await lab.get('/api/scenarios')).text, info: (await lab.get('/api/info')).text };
    const ran = await lab.send('POST', '/api/run', { prompt: 'Summarise the open support cases for this week.', providerStates: ['down'] });
    seen.run = ran.text;
    for (const [what, text] of Object.entries(seen)) assert.deepEqual(retiredIn(text), [], what);
    assert.ok(seen.story.includes(AIRLINE.name));
  } finally { await lab.close(); }
  const BASE = Date.parse('2026-12-06T00:00:00.000Z');
  const evidence = await Promise.all(SCENARIOS.map(async (s) => {
    const out = runScenario(s.id);
    const needed = estimateTokens(s.prompt);
    const events = eventsFor(out.result, { needed, baseMs: BASE });
    const record = await buildRunRecord({ id: `brand-${s.id}`, startedAt: new Date(BASE).toISOString(), endedAt: new Date(BASE + out.result.totals.latencyMs).toISOString(), events }, { clock: () => BASE });
    return { out, events, record, trace: exchangesFor(out.result, { prompt: s.prompt, needed }) };
  }));
  assert.deepEqual(retiredIn(JSON.stringify(evidence)), [], 'every scenario result, event, trace and observability record');
  assert.deepEqual(retiredIn(JSON.stringify(buildStories(VERTICALS.airlines.cast)) + JSON.stringify(buildTalkTrack(VERTICALS.airlines.cast))), []);
  assert.deepEqual(retiredIn(JSON.stringify(VERTICALS.airlines)), []);
  for (const f of ['customer.config.example.json', 'content-pack.json']) assert.deepEqual(retiredIn(fs.readFileSync(new URL(`../../${f}`, import.meta.url), 'utf8')), [], f);
});
