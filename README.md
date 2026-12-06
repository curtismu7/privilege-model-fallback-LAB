# privilege-model-fallback-LAB

**Tier: Demo.** An LLM key with one configured fallback answers when the primary is down, overloaded or out of budget. Deterministic Mock providers show the prioritized release contract; an explicitly configured Real lane makes one bounded, read-only request to the AI Gateway.

**Status: step 2 of 3 (web UI, presenter mode, talk track, content pack, Docker).** Step 3 (shelf registry entry, proxy route, submodule pin, release) is the owner's integration step and is not done here.

## What is simulated

Mock model providers, an LLM key with a separate token ledger per model and a lab clock make no outbound call (a netguard enforces it). The release-contract trigger/refusal matrix, accounting and statuses are the lab's own model and **UNVERIFIED** against the product. Only the sentence about a second model, another provider and its own budget comes from the 2026-11-21 release notes (see `docs/spec.md` and Limits).

With valid `PMF_LLM_GATEWAY_URL` and `PMF_LLM_VIRTUAL_KEY`, Real defaults on per workspace. It sends one bounded, non-streaming OpenAI-compatible request and shows observed response evidence only. It never replaces a failed request, including an AI Gateway 429, with a Mock answer or treats it as fallback permission. No live AI Gateway verification has been run. The Mock or Real modal opens once per browser session.

## Run
```sh
npm ci
npm run build      # builds web/dist, which the server serves
npm start          # http://127.0.0.1:7836/  (loopback only; the API is under /api)
npm test           # server (lab + src/brand/*.test.mjs), web (vitest), scripts (node --test scripts/*.test.mjs)
npm run doctor     # one check per scenario, kit pin, stories and diagram, netguard, an HTTP run of every scenario
npm run reset      # resets ONE workspace's Mock state/evidence; preserves its mode and Real anti-abuse counters
                   # PMF_WORKSPACE=<id> or node scripts/reset.mjs [base-url] [workspace] picks another workspace
./scripts/run.sh   # install if needed, build if needed, doctor, start
```
Docker (OrbStack): `HOST_PORT=7836 docker compose up --build -d`, published on `127.0.0.1` only, non-root, `restart: unless-stopped`, healthcheck on `/api/health`. Branding in Docker: copy `customer.config.example.json` to `customer.config.json`, uncomment the `volumes` block in `docker-compose.yml` and set `CUSTOMER_CONFIG=/config/customer.config.json`; the root filesystem stays read-only.

Node 26. Heavy work on the Air: `air-test . -- npm test` (git add new files first). Tests need no web build and Real tests use loopback fakes, never live credentials.

## Pages
The page follows the final UI standard (`docs/FINAL-UI-CONVERSION.md`): the shared header in one row (tabs, the Mock/Real switch, the Vertical picker, Present, the talk track, one View menu for theme and text size, the Demo Shelf link, Help, the version and Reset; on a phone the tabs and Vertical move into the menu sheet), the shared Mock or Real pop-up, and the shared verdict banner, chips and notices. Red is only the one primary action (Run in Mock, Send one Real request in Real) and a deny.

- **Fallback**: in Mock, a primary plus at most one fallback (provider, model, separate budget and next provider state), a prompt, eleven scenarios and an explicit budget-period reset. The result puts the verdict first, then every attempt, budget meters, `GatewayTrace`, run observability and raw evidence. Real has a separate request panel and the same observed-result/evidence presentation.
- **Diagram**: `model-fallback`, loaded by name from diagram-studio data: movable boxes, Simulate, Prev/Next, speed and Reset (also restores box positions).
- **Stories and talk track**: eleven stories as data with `{{cast}}` tokens and four vertical packs (airlines, retail, health, finance; default PingAir Airlines, a fictional airline), each opening its scenario. `docs/talk-track.md` feeds the page, header dialog and presenter mode (`P`).
- **Limits (UNVERIFIED)**: what the release notes say, what is the lab's own model, and what no Real observation can establish.

## Port
**7836 is PROVISIONAL and NOT CLAIMED yet** (claim it with `npm run ports -- --next` in demo-shelf-LAB before shipping). Set `PORT` (7800-7999) to move it.

## Mock and Real
`GET /api/info` reports the workspace's `source`, `realAvailable` and an explanatory `realReason`; `POST /api/mode` accepts exactly `{"source":"mock"|"real"}`. Invalid/missing Real settings leave Mock directly usable and selecting Real answers 409. Mock remains usable through its deterministic Mock routes while Real is selected.

Real uses the settings in `.env.example`: one public HTTPS AI Gateway origin, a write-only llm-scoped virtual key, no redirects/private destinations, DNS address checks and prompt/response/time/call caps. Calls are capped per workspace **and process-wide** (10/minute, 100/24 hours, one in flight), so opening or recreating workspaces cannot reset the safety ceiling. `POST /api/real/run` is one request to `/llm/openai/v1/chat/completions`; `GET /api/real` reports status/counters without the key. Reset does not clear those anti-abuse counters. Bedrock remains a reference-only configuration target without a live implementation.

## Workspaces and branding
Each browser tab sends `X-Workspace` (default `default`); source, Mock key/budgets/clock, displayed Real counters and last-run evidence are per workspace. The Real safety caps and in-flight lock are additionally enforced across the whole process. The server answers `X-Workspace-Fresh: 1` when a request recreates a forgotten workspace; the tab then says so and reloads. `customer.config.json` (git-ignored) sets the lab name, tagline, vertical and five cast words; a bad field falls back with a warning. An explicit `cast.brand` still wins. To return to the shared PingAir Airlines default after an older override, remove the override or replace the config with the current example, then restart the lab.

## Scenarios
`GET /api/scenarios`; `POST /api/scenario/:id`: `primary-healthy`, `primary-down`, `primary-overloaded`, `primary-out-of-budget`, `fallback-different-provider`, `both-budgets-exhausted`, `both-providers-down`, `gateway-rate-limited`, `one-model-chain`, `primary-connection-failure`, `slow-primary-timeout`. Each has a hand-written expected result and the UI shows whether it matched. `POST /api/budget-period/reset` restores Mock budgets independently of workspace Reset.

## Observability (rule 27)
Mock leaves one stdout decision line per event and a shared six-layer panel: every event is tagged **simulated**, empty layers say **not logged**, and no product log is claimed read. The trace distinguishes budget checks, provider-origin failures, connection failure, AI Gateway/key 429 and the serving attempt.

Real records only **response** evidence: the AI Gateway's OpenAI-compatible HTTP status, bounded response text/usage and allowed serving-model/fallback/request headers; otherwise it records absent evidence. It never reads logs, invents internal authentication/policy/fallback decisions or calls an observed fallback header proof of an internal AI Gateway decision. Its stdout line contains only timestamp, lab, status and latency, never a prompt or key. The panel names where real product logs *could* stream, not where this lab read them.

## Vendored
`server/src/model-gateway-sim/` is copied byte for byte from `shared/model-gateway-sim` and pinned by `server/test/model-gateway-sim.sha256`. `server/src/health.js`, `gatewayTrace.js`, `runObservability.js`, `web/src/{top-menu,floating-dialog,diagram-kit,gateway-trace,run-observability,talk-track}/`, `web/src/components/JsonPane.*` and `web/src/standalone-ui.css` are family copies pinned by tests. Never hand-edit: change shared first, re-vendor and re-pin. `server/diagrams/model-fallback.json` is a pinned byte copy of diagram-studio data.
