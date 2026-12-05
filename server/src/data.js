// Text the page and the API show. The banner is the one honesty text: what is simulated, and that anything beyond the release notes is UNVERIFIED.
export const LAB_ID = 'privilege-model-fallback-lab';
export const LAB_NAME = 'Privilege model fallback LAB';
export const RELEASE_NOTES_DATE = '2026-11-21';

export const BANNER = `SIMULATED. This lab runs a mock LLM key, mock model providers and a lab clock; nothing leaves this machine. `
  + `Only this is taken from the ${RELEASE_NOTES_DATE} release notes: an LLM key can name a second model, even on another provider, that answers when the first is down, overloaded or out of budget, and the fallback carries its own budget. `
  + `Every other behaviour shown here (what overloaded means, status codes, latencies, whether a retry comes first, what happens mid-stream, whether the guard re-runs on the fallback's answer, the refusal's wording) is this lab's own model and is UNVERIFIED against the product.`;

export const UNVERIFIED = Object.freeze([
  'what "overloaded" means (the lab uses a provider-origin 429)',
  'whether a retry comes before the fallback (the lab does not retry)',
  'the exact latency and wording of a late stream failure (the lab models no fallback after output begins; Real is non-streaming)',
  'whether the guard runs again on the fallback\'s answer',
  'how the response names the model that served it',
  'the refusal wording and status when no model can answer',
  'token counting (the lab charges input words plus a fixed 120-token reply)',
]);

// Real's configuration and availability are computed in realGateway.js, never assumed from the selected mode.

// The Limits page: exactly what the release notes say, what is this lab's own model, and what is not claimed. The one place these are written.
export const SOURCED = Object.freeze([
  `An LLM key can name a second model that answers when the first is down, overloaded or out of budget (${RELEASE_NOTES_DATE} release notes).`,
  'The fallback can be a different provider.',
  'The fallback carries its own budget.',
]);

export const LAB_MODEL = Object.freeze([
  'A key has a primary plus at most one fallback. Each has its own token ledger and its own mock provider, on one lab clock.',
  'A call tries the primary, then its one configured fallback if the demonstrated trigger applies; a third model is never attempted.',
  'A model is skipped, with no provider call, when its remaining budget cannot cover the call (the lab counts input words plus 120 reply tokens).',
  'Provider-origin 404, 408, 429, 500, 503, 529 and connection failure cascade. Provider 400, 401, 403, 422, AI Gateway/key 429 and a late stream failure never cascade. There is no retry before the fallback.',
  'Normally only the serving model is charged, on its own ledger. The stream-failure control explicitly charges the model that produced partial output although no model served a complete response; this exception is the lab\'s own model. A ledger never overdraws and a zero budget is out of budget at once; resetting the budget period restores primary eligibility.',
  'If no model answers, the result is a named refusal: all_budgets_exhausted, all_providers_failed, chain_exhausted (a mix) or no_fallback_configured (a one-model chain). It is returned as a normal result with ok false.',
  'Provider state is set per model in the chain, not per provider. The simulator labels remain provider-a, provider-b and bedrock-assumed-role-stub.',
  'The Bedrock assumed-role target is configuration by IAM-role reference only, with no live Bedrock implementation or credentials.',
  'With valid PMF_LLM_GATEWAY_URL and PMF_LLM_VIRTUAL_KEY, Real defaults on per workspace and sends one bounded, non-streaming OpenAI-compatible request to the AI Gateway. Without them Mock stays available and selecting Real explains the missing settings with a 409.',
  'Real reports only observed request/response fields; a failure, including an AI Gateway 429, never becomes a fallback decision or a Mock answer.',
]);

export const NOT_CLAIMED = Object.freeze([
  'How a tenant or provider implements fallback internally. The lab does not read product logs or claim that an observed serving-model/fallback response header proves a particular internal decision.',
  'Whether the product\'s status, trigger matrix, late-stream handling, budgets and accounting match the lab\'s release-contract model; no live AI Gateway verification has been run.',
]);
