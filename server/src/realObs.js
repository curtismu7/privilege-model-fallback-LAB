// Real evidence: response rows only. The lab reads no product logs and must not imply that one HTTP answer is a gateway log.
import { createRunObservability, LAYERS } from './runObservability.js';
import { SERVICE } from './runObs.js';

const WHY = {
  person: 'This lab has no signed-in person: the virtual key belongs to an app.',
  authorize: 'No separate Authorize decision is returned by this OpenAI-compatible lane.',
  gateway: 'The observed AI Gateway response is under Privilege; this lab reads no AI Gateway logs.',
  agent: 'The app request was made, but it left no product log that this lab reads.',
  resource: 'No provider-native response or provider log is separately observed by this lane.',
};

export function realEventsFor(result, baseMs) {
  const at = new Date(baseMs).toISOString();
  return [{
    at, layer: 'privilege', step: 'gateway-response', actor: 'app',
    outcome: result.error ? 'info' : 'allowed',
    message: result.error ? `The lab observed ${result.error.code}: ${result.error.message}` : `The AI Gateway answered HTTP ${result.status}. Observed serving model: ${result.servingModel ?? 'not stated'}. Observed fallback header: ${result.fallbackHeader ?? 'not present'}. No internal fallback decision is claimed.`,
    detail: { source: 'real', status: result.status, observation: result.observation ?? null, servingModel: result.servingModel, fallbackHeader: result.fallbackHeader, usage: result.usage, evidence: 'response' },
  }];
}

export async function buildRealRunRecord(run, { clock = Date.now } = {}) {
  if (!run) return null;
  const layers = LAYERS.map((layer) => ({
    layer, products: [], reason: WHY[layer],
    responses: run.events.filter((e) => e.layer === layer).map(({ at, outcome, message, detail }) => ({ at, product: 'AI Gateway response (observed)', outcome, message, detail })),
  }));
  return createRunObservability({ clock }).collectRun({ runId: run.id, startedAt: run.startedAt, endedAt: run.endedAt, source: 'real', layers });
}

export function realDecisionLine(event, runId) {
  const clean = (v) => String(v).replace(/[^A-Za-z0-9._:/@-]/g, '_').slice(0, 64);
  return `${event.at} ${SERVICE} decision step=${clean(event.step)} actor=app result=${event.outcome === 'allowed' ? 'passed' : 'unclear'} run=${clean(runId)} evidence=response`;
}
