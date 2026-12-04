// A Real trace contains only the request the lab sent and fields in the gateway's response.
// No "checked" gateway decisions: a status or serving-model header is an observation, not a log or a per-policy breakdown.
import { failureTrace } from './gatewayTrace.js';
import { LANE_PATH } from './realGateway.js';

export function realExchangeFor(result, via) {
  const rpc = result.request ? { model: result.request.model, max_tokens: result.request.maxTokens, stream: false, messages: result.request.messages } : null;
  const headers = Object.fromEntries((result.headers || []).map(({ name, value }) => [name, value]));
  return {
    step: 1,
    title: `App to Privilege gateway: ${result.text !== null ? 'answer observed' : 'named error, no mock replacement'}`,
    status: result.status,
    trace: result.status === null ? failureTrace({ url: `${via}${LANE_PATH}`, authorization: 'Bearer ******** (write-only virtual key; never read back)', requestHeaders: { accept: 'application/json', 'content-type': 'application/json' }, rpc, error: result.error?.message ?? 'No HTTP response was received.' }) : {
      source: 'real',
      request: { method: 'POST', url: `${via}${LANE_PATH}`, headers: { authorization: 'Bearer ******** (write-only virtual key; never read back)', accept: 'application/json', 'content-type': 'application/json' }, body: rpc },
      response: { status: result.status, headers, body: result.error ? { error: result.error, observation: result.observation ?? null } : { model: result.model, servingModel: result.servingModel, choices: result.text === null ? [] : [{ message: { content: result.text }, finish_reason: result.finishReason }], usage: result.usage } },
      decisions: [{ id: 'reply', label: 'Observed gateway response', outcome: result.error ? 'info' : 'pass', basis: 'observed', evidence: result.error?.message ?? 'Response fields and allow-listed headers only. No authentication, policy or fallback decision is inferred from this HTTP response.' }],
      record: null,
    },
  };
}
