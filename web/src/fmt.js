// Plain words for the engine's reason codes, shown beside the code so a presenter and the table say the same thing.
export const REASON = {
  served: "served",
  out_of_budget: "skipped: out of budget (no provider call)",
  budget_exceeded_after_call: "refused: budget exceeded after the call",
  provider_down: "failed: provider down (503)",
  provider_overloaded: "failed: overloaded (429 from the provider)",
  provider_timeout: "failed: timed out (408)",
  provider_404: "failed: provider unavailable (404)",
  provider_408: "failed: timed out (408)",
  provider_429: "failed: overloaded (429 from the provider)",
  provider_500: "failed: provider error (500)",
  provider_503: "failed: provider down (503)",
  provider_529: "failed: overloaded (529)",
  gateway_rate_limited: "refused: rate limited by the AI Gateway/key; no fallback",
  connection_failure: "failed: connection failed before a reply",
  stream_failure: "failed: stream failed after output began; no fallback",
  stop_400: "refused: provider rejected the request (400); no fallback",
  stop_401: "refused: provider rejected the key (401); no fallback",
  stop_403: "refused: provider rejected the key (403); no fallback",
  stop_422: "refused: provider rejected the request (422); no fallback",
};
export const reasonText = (r) => REASON[r] || String(r);
export const ms = (n) => `${n} ms`;
