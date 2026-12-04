# privilege-model-fallback-LAB spec

**Status:** step 1 (engine and server API) and step 2 (web UI, presenter mode, talk track, content pack, Docker, CI) built; the shelf entry, proxy route, submodule pin and release are step 3 (owner-gated). **Owner:** Curtis Muir (decides). **Tier:** Demo (Tier 2: colleagues will present it). Source: the 2026-11-21 vendor release notes, the only source. Everything else is **UNVERIFIED (model)** and the lab says so. Parent spec: `docs/specs/2026-11-24-model-gateway-labs.md` in AI-DEMO-Standalone, "Lab 1".

## Goal
Show an LLM key answering from a second model when its first is down, overloaded or out of budget, within the fallback's own budget, with the serving model named and every attempt traced.

## What the release notes say (the only sourced claims)
An LLM key names a second model that answers when the first is down, overloaded or out of budget; the fallback can be a different provider; the fallback carries its own budget. Nothing else is claimed.

## Model (the lab's own, UNVERIFIED)
- A key has a primary plus at most one fallback `{provider, model, budgetTokens}`; each has its own ledger and its own mock provider on one lab clock (`server/src/model-gateway-sim/`, vendored from `shared/model-gateway-sim`, pinned).
- A call tries the primary then its one configured fallback when the demonstrated trigger applies; a third model is never attempted. A model is skipped, with no provider call, when its remaining budget cannot cover the call (cost = input words + 120 reply tokens). Provider-origin 404, 408, 429, 500, 503, 529 and connection failure cascade. Provider 400, 401, 403, 422, gateway/key 429 and a failure after streamed output begins stop without fallback. There is no retry before fallback.
- Normally only the serving model is charged, on its own ledger. The stream-failure control deliberately charges the model that produced partial output even though no model served a complete response; that exception is the lab's own model, not a product accounting claim. A ledger never overdraws; a zero budget is out of budget at once.
- If nothing answers, the result is a named refusal: `all_budgets_exhausted`, `all_providers_failed`, `chain_exhausted` (mixed) or `no_fallback_configured` (one-model chain). Its message names each model and why (which budgets ran out, which providers failed). It is returned as a normal result (HTTP 200, `ok: false`); the product's refusal status is UNVERIFIED so none is imitated.
- Provider state is per chain position (a model), not per provider: the lab's simplification.
- The Bedrock assumed-role target is a labelled stub provider (`bedrock-assumed-role-stub`) until lab 4's evaluator exists.

## API (`/api`, loopback only, Host check 421, same-origin writes 403)
`GET /health` (demo-health/1), `GET /info`, `GET|POST /mode` (exactly `{source}`; unavailable Real is 409 with a reason), `GET|PUT /chain` (`{chain, timeoutMs?}`; PUT builds fresh ledgers), `POST /budget-period/reset` (restores Mock budgets), `POST /run` (`{prompt, providerStates?}`), `GET /scenarios`, `POST /scenario/:id` (fresh key and clock, never touches the live key), `POST /reset` (preserves source and Real counters). Real adds `GET /real` and `POST /real/run` (one bounded non-streaming gateway call; the key stays write-only).

## Acceptance (each is a test and, for scenarios, a `npm run doctor` check)
1. `primary-healthy`: primary serves, one attempt, no fallback in the trace.
2. `primary-down`, `primary-overloaded`, `primary-out-of-budget`: the fallback serves, the result names it, the trace lists both attempts with latency.
3. `fallback-different-provider`: a model on another provider serves.
4. `both-budgets-exhausted`: a named refusal that says which budgets ran out; no provider called; nothing charged.
5. The fallback's spend lands on its own ledger, never the primary's.
6. `slow-primary-timeout`: a slow primary reaching the key's timeout surfaces as provider-origin 408 after the timeout, then fallback. `primary-connection-failure` also falls back.
7. `one-model-chain` and `both-providers-down`: named refusals (`no_fallback_configured`, `all_providers_failed`). `gateway-rate-limited` refuses without trying or charging the fallback.
8. Zero-token budget: out of budget (the kit's zero-token spend succeeds, so `remaining()` decides). Budget-period reset restores primary eligibility without charging failed attempts.
9. Doctor passes, one check per scenario; netguard sees zero Mock outbound attempts; the kit pin matches.
10. Configured Real defaults on per workspace, sends one non-streaming request and shows only observed response fields. Invalid settings give an explanatory 409. Timeout, unreachable/malformed/oversized responses, redirects, key rejection, gateway 429 and server errors stay visible and never become Mock answers.

## Unhappy paths (each has a test)
Prompt empty, over 20000 characters or not a string (4xx; Real additionally caps at 2000); chain empty, over 2, duplicate, unknown provider id, bad model id, budget not a whole number 0 to 1,000,000, timeout outside 500 to 60000 ms; any unknown field (so no credential field can be sent to Mock); `__proto__` key; invalid JSON (400), body over 256 KB (413), wrong method (405), unknown route (404), unknown scenario (404); bad Host (421); cross-origin write (403); unavailable Real (409); error messages never echo the caller's text. Real covers invalid gateway/key settings, timeout, connection/DNS/private-address refusal, redirects, non-JSON and oversized responses, 401/403/429/5xx, call/concurrency caps (including process-wide caps that workspace rotation, eviction and Reset cannot reset) and workspace isolation.

## UNVERIFIED (model)
What "overloaded" means; retry before fallback; exact mid-stream behavior; whether the guard re-runs on the fallback's answer; how the response names the serving model; refusal wording and status; token counting; whether the product's trigger matrix and accounting match the lab. The demonstrated gateway/key 429 no-fallback policy is the lab's release contract, not an inferred product-log claim. No live-gateway verification has been run.

## Web (step 2)
Pages: Fallback (Mock key form, prompt, eleven scenarios, explicit budget reset, verdict first, attempts, budget meters, `GatewayTrace`, observability, raw result; a separate Real request panel and shared observed-result presentation), Diagram, Stories and talk track (eleven stories, four vertical packs), Limits. The Mock or Real modal opens first; the visible mode toggle posts exactly `{source}` and reloads state. State and results are per workspace (`X-Workspace`). Additional API: `GET /api/story?vertical=`, `GET /api/diagram?name=`, `GET /api/run-observability`, `GET /api/log`; `POST /run`, `POST /scenario/:id` and `POST /real/run` also return `runId` and `trace`.

## Out of scope
Direct provider calls, streaming Real requests, live Bedrock implementation, live-gateway verification by an agent, shelf registry entry, proxy route, submodule pin and release (step 3), Story mode (the guided walk-through), a Postman collection. Detailed release/Real acceptance: `docs/specs/2026-12-03-release-fallback-and-real.md`.
