// The fallback engine. A key has an ordered chain of models (primary first). A call tries them in order and the first that answers wins:
//   - a model is skipped when its OWN ledger cannot cover the call (out of budget): no provider call, no latency;
//   - a model that fails (down 503, overloaded 429, timeout 408, all provider-origin) is skipped;
//   - each model has its own ledger, charged only when that model serves.
// The release-contract controls: exactly one fallback; provider-origin 404/408/429/500/503/529 and connection failure cascade;
// 400/401/403/422 and a gateway/key rate-limit stop immediately; a late stream failure never tries another model.
// Budgets have a lab-controlled period. Resetting it clears spend, so the primary is eligible again.
// If no model answers the result is a NAMED refusal that says which budgets ran out and which providers failed, never a blank.
// Deterministic: no network, no randomness, time only from the lab clock. The behaviour is THIS LAB'S MODEL, UNVERIFIED against the
// product beyond the 2026-11-21 release notes. Retry before fallback and the guard on a fallback's answer are not modelled.
// The lab's demonstrated policy (not an inferred product log): no fallback after streamed output or a gateway/key rate limit.
import { createProvider } from './model-gateway-sim/providerStub.js';
import { createLlmKey } from './model-gateway-sim/llmKey.js';
import { CASCADE_STATUSES, validatePrompt, validateProviderStates } from './validate.js';

export const LATENCY_MS = 400;
export const REPLY_TOKENS = 120;

const wordCount = (s) => (s.trim() ? s.trim().split(/\s+/).length : 0);
// What a call is expected to cost: the provider stub charges input words plus a fixed reply, so the estimate equals the charge.
export const estimateTokens = (prompt) => wordCount(prompt) + REPLY_TOKENS;

const REASON = { provider_unavailable: 'provider_down', provider_overloaded: 'provider_overloaded', provider_timeout: 'provider_timeout' };
const WHY = {
  provider_down: 'is down (503)',
  provider_overloaded: 'is overloaded (429 from the provider)',
  provider_timeout: 'timed out (408)',
  provider_408: 'timed out (408)',
  provider_404: 'is unavailable (404)',
  provider_500: 'failed (500)',
  provider_503: 'is down (503)',
  provider_529: 'is overloaded (529)',
  connection_failure: 'could not be reached before a reply',
};

// chain: [{provider, model, budgetTokens}] (already validated). One provider stub and one ledger per entry; the clock is shared.
export function createKey({ chain, timeoutMs }, clock) {
  const entries = chain.map(({ provider, model, budgetTokens }) => ({
    provider, model, budgetTokens,
    stub: createProvider({ id: provider, model, latencyMs: LATENCY_MS, timeoutMs, replyTokens: REPLY_TOKENS }, clock),
    llm: createLlmKey({ id: `${provider}/${model}`, budgetTokens }),
  }));
  return { id: 'key-1', timeoutMs, clock, entries, periodStartedAt: clock.now() };
}

export function resetBudgetPeriod(key) {
  if (!key || !Array.isArray(key.entries) || !key.clock) throw new TypeError('a key is required');
  for (const e of key.entries) e.llm = createLlmKey({ id: `${e.provider}/${e.model}`, budgetTokens: e.budgetTokens });
  key.periodStartedAt = key.clock.now();
  return ledgerSnapshots(key);
}

export function ledgerSnapshots(key) {
  return key.entries.map((e, position) => ({
    position, provider: e.provider, model: e.model,
    limit: e.llm.ledger.limit, spent: e.llm.ledger.spent(), remaining: e.llm.ledger.remaining(), periodStartedAt: key.periodStartedAt,
  }));
}

function refusalFor(key, attempts, needed) {
  const snaps = ledgerSnapshots(key);
  const budgetsExhausted = attempts.filter((a) => a.reason === 'out_of_budget' || a.reason === 'budget_exceeded_after_call')
    .map((a) => ({ provider: a.provider, model: a.model, limit: snaps[a.position].limit, spent: snaps[a.position].spent, remaining: snaps[a.position].remaining, neededTokens: needed }));
  const providersFailed = attempts.filter((a) => a.origin === 'provider').map((a) => ({ provider: a.provider, model: a.model, status: a.status, error: a.error }));
  const single = key.entries.length === 1;
  const code = single ? 'no_fallback_configured'
    : budgetsExhausted.length === attempts.length ? 'all_budgets_exhausted'
      : providersFailed.length === attempts.length ? 'all_providers_failed' : 'chain_exhausted';
  const parts = attempts.map((a) => {
    const s = snaps[a.position];
    const why = WHY[a.reason] || (a.origin === 'gateway' ? 'was rate-limited by the AI Gateway/key (429); this is not a provider-origin 429 and does not cascade' : a.origin === 'provider' ? `responded HTTP ${a.status}; this status does not cascade` : `is out of budget (${s.remaining} of ${s.limit} tokens left, this call needs about ${needed})`);
    return `${a.provider}/${a.model} ${why}`;
  });
  const message = `No model could answer: ${parts.join('; ')}.${single ? ' This key has no fallback model configured.' : ''}`;
  if (attempts.some((a) => a.origin === 'gateway')) return { code: 'gateway_rate_limited', message, fallbackConfigured: !single, budgetsExhausted, providersFailed };
  if (attempts.some((a) => /^stop_/.test(a.reason))) return { code: 'provider_rejected', message, fallbackConfigured: !single, budgetsExhausted, providersFailed };
  return { code, message, fallbackConfigured: !single, budgetsExhausted, providersFailed };
}

export function runFallback(key, prompt, clock, { providerStates } = {}) {
  if (!key || key.clock !== clock) throw new TypeError('the key must be built on the same lab clock');
  validatePrompt(prompt);
  const states = validateProviderStates(providerStates, key.entries.length);
  key.entries.forEach((e, i) => e.stub.setState(states[i] === 'down' ? 'down' : states[i] === 'overloaded' ? 'overloaded' : ['timeout', 'slow'].includes(states[i]) ? states[i] : 'healthy'));

  const startedAt = clock.now();
  const needed = estimateTokens(prompt);
  const attempts = [];
  let served = null;
  let answer = null;

  for (let position = 0; position < key.entries.length; position++) {
    const e = key.entries[position];
    const base = { position, provider: e.provider, model: e.model };
    const ledger = e.llm.ledger;
    // A gateway/key refusal is key-level: on the primary it stops the request even if that primary's budget is also exhausted.
    if (states[0] === 'gateway-rate-limited') {
      attempts.push({ ...base, ok: false, status: 429, error: 'gateway_rate_limited', origin: 'gateway', latencyMs: 0, tokens: 0, reason: 'gateway_rate_limited' });
      break;
    }
    // A zero-token spend always succeeds in the kit, so "out of budget" is decided here from remaining() and the expected cost.
    if (ledger.remaining() <= 0 || !ledger.canSpend(needed)) {
      attempts.push({ ...base, ok: false, status: null, error: 'out_of_budget', origin: 'key-budget', latencyMs: 0, tokens: 0, reason: 'out_of_budget' });
      continue;
    }
    if (states[position] === 'connection-failure') {
      clock.advance(20);
      attempts.push({ ...base, ok: false, status: null, error: 'connection_failure', origin: 'provider', latencyMs: 20, tokens: 0, reason: 'connection_failure' });
      continue;
    } else if (/^status-\d+$/.test(states[position])) {
      const status = Number(states[position].slice(7));
      const allowed = CASCADE_STATUSES.includes(status);
      e.stub.setState(status === 503 ? 'down' : status === 429 ? 'overloaded' : 'healthy');
      const latency = [503, 429].includes(status) ? 20 : 40;
      clock.advance(latency);
      attempts.push({ ...base, ok: false, status, error: allowed ? 'provider_error' : 'provider_rejected', origin: 'provider', latencyMs: latency, tokens: 0, reason: allowed ? `provider_${status}` : `stop_${status}` });
      if (!allowed) break;
      continue;
    }
    const r = e.stub.call({ prompt });
    if (!r.ok) {
      // The shared stub uses 504; this lab's release-contract scenario surfaces its timeout as the documented 408.
      const status = r.error === 'provider_timeout' ? 408 : r.status;
      attempts.push({ ...base, ok: false, status, error: r.error, origin: r.origin, latencyMs: r.latencyMs, tokens: 0, reason: REASON[r.error] });
      continue;
    }
    const tokens = r.usage.inputTokens + r.usage.outputTokens;
    // The ledger never overdraws; a refused charge means the call is not served by this model (cannot happen while estimate equals charge).
    if (!ledger.spend(tokens)) {
      attempts.push({ ...base, ok: false, status: r.status, error: 'budget_exceeded_after_call', origin: 'key-budget', latencyMs: r.latencyMs, tokens: 0, reason: 'budget_exceeded_after_call' });
      continue;
    }
    e.llm.usage.record();
    const late = states[position] === 'stream-failure';
    attempts.push({ ...base, ok: !late, status: r.status, error: late ? 'stream_failure' : null, origin: late ? 'provider-stream' : null, latencyMs: r.latencyMs, tokens, reason: late ? 'stream_failure' : 'served' });
    served = late ? null : { position, provider: e.provider, model: e.model };
    answer = late ? { text: r.text, partial: true } : r.text;
    break;
  }

  const headers = {};
  const lateFailure = attempts.some((a) => a.reason === 'stream_failure');
  if (!lateFailure && served?.position === 1) headers['x-llmgw-model-fallback'] = `${key.entries[0].model} -> ${key.entries[1].model}`;
  return {
    ok: served !== null && !lateFailure,
    servedBy: served,
    answer,
    attempts,
    totals: {
      attempts: attempts.length,
      fallbackUsed: served !== null && served.position > 0,
      latencyMs: clock.now() - startedAt,
      tokensCharged: attempts.reduce((n, a) => n + a.tokens, 0),
    },
    ledgers: ledgerSnapshots(key),
    headers,
    usage: { requests: key.entries.reduce((n, e) => n + e.llm.usage.snapshot().requests, 0), servedBy: served ? `${served.provider}/${served.model}` : null, perModel: ledgerSnapshots(key) },
    refusal: attempts.some((a) => a.reason === 'stream_failure') ? { code: 'stream_failure', message: 'The serving model produced output and then failed. The lab never attempts a fallback after streamed output begins.', fallbackConfigured: key.entries.length > 1, budgetsExhausted: [], providersFailed: [] } : served ? null : refusalFor(key, attempts, needed),
    clock: { startedAt, endedAt: clock.now() },
  };
}
