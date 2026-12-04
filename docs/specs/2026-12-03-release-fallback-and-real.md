# Release-contract model fallback and Real gateway spec

**Status:** implementation verification in progress 2026-12-03  **Owner:** Curtis Muir  **Tier:** Demo (Tier 2)

## Goal
Make the existing fallback lab demonstrate the detailed 2026-11-21 release contract and, when explicitly configured, run read-only LLM requests through the owner's Privilege gateway. Mock remains deterministic and available. Never replace a failed Real request with a mock answer.

## Acceptance criteria
1. The mock chain accepts one fallback, including Bedrock assumed-role target configuration by reference (no credentials), and never attempts a third model.
2. Cascade on provider-origin 404/408/429/500/503/529, primary budget exhaustion, or connection failure. Never cascade on 400/401/403/422, a gateway/key rate-limit refusal, or after streamed output begins.
3. Primary/fallback budgets are separate; normally only the serving attempt is charged. The explicit stream-failure Mock control charges the model that produced partial output although no complete response was served; this is the lab's own model, not a verified product accounting rule. Resetting the budget period restores the primary's eligibility. The five provider families are reference release-contract metadata; Mock configuration uses two lab provider ids plus the explicit Bedrock reference-only stub, not five implemented provider protocols.
4. The serving result carries `x-llmgw-model-fallback: <from> -> <to>` only on a fallback response. Usage records include Served by and per-model spend after fallback.
5. `GET /api/info` reports current source and `realAvailable`; `POST /api/mode` accepts exactly `{source:"mock"|"real"}`. Real defaults on only when `PMF_LLM_GATEWAY_URL` and `PMF_LLM_VIRTUAL_KEY` are valid; otherwise 409 explains the missing settings.
6. `POST /api/real/run` sends a bounded non-streaming request through the gateway OpenAI lane, records status, bounded response, serving-model/fallback headers and usage actually observed. No invented internal gateway decisions.
7. The UI preserves existing Mock scenarios and presents the new contract and real observations with matching tests.
8. The real adapter has one HTTPS public origin, no redirects/userinfo/private addresses, DNS pinning checks, prompt/response/time/call caps and write-only key handling.

## Unhappy paths
- Invalid, duplicate or oversized chains and unknown providers; empty or long prompt; malformed key and gateway settings.
- Exhausted primary with healthy fallback; exhausted both; forbidden primary status; late streaming failure must not fallback.
- Gateway timeout, non-JSON response, oversized response, 401/403, 429, 5xx. Return a named visible error and never silently switch to Mock.
- Reset and workspaces cannot share Mock budgets, displayed real-call counters or results between tabs. Real enforces additional process-wide minute/day safety caps and one in-flight call so workspace rotation or eviction cannot bypass the ceiling.
- Independent review reproductions to fix before completion: a completed Real run must disappear from `GET /api/log` on a switch to Mock and stay absent on switching back. Observability publication is guarded by request sequence/run identity and mismatched records are not rendered. Investigations on 2026-12-03 found that ordinary Reset and mode-switch clicks are blocked by the existing operation lock, so the suggested later-run browser interleaving was not reproduced; do not weaken that lock to create it.

## Out of scope
- Changing the live tenant's key or model configuration, proving the tenant's fallback behavior without the owner, inventing provider-native exception semantics, streaming representative in Real until gateway streaming behavior is verified.
- Shelf/proxy registration, deployment, merges and publishing without owner approval.

## Protected / must not break
Mock's deterministic clock, shared simulator pin, offline netguard, existing scenario expectations unless changed contract deliberately updates them, Host/same-origin checks, Docker read-only non-root runtime, visible Mock/Real selector and evidence labels.

## Verification plan
Node 26 server/web/scripts tests via `air-test`, doctor, real adapter against local loopback fake, real-browser desktop/mobile Mock and configured Real with fake gateway, diff review, owner-only live gateway smoke test. Output saved outside the repo.
