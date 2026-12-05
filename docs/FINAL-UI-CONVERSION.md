# Final UI conversion: privilege-model-fallback-LAB

Date: 2026-12-05   Standard: `AI-DEMO-Standalone/docs/specs/2026-11-29-final-ui-standard.md` @ `c09918f5` (meta `origin/main`)   PR: https://github.com/curtismu7/privilege-model-fallback-LAB/pull/14 (draft)
Classification: agent run **none** (no agent: an LLM key, a prompt and Run) · business story **yes** · Story **no** · take/e2e **no**
State at the end: **NOT COMPLETE: parked items below**

- [x] **2 Palette and shared packages**: top-menu, mode-modal, floating-dialog, diagram-kit, gateway-trace, run-observability, JsonPane (plus the missing `Json.jsx`) and `standalone-ui.css` copied byte for byte from meta `origin/main` and re-pinned; every older copy was BEHIND, none DIVERGED. The cmp loop gives 35 equal; one declared exception: `web/src/diagram-kit/diagramKit.test.js` keeps its earlier pinned revision, because the current one imports `agent-run`, which this lab does not have. `check-pins.sh`: all 7 packages OK. `check-ui-standard.sh`: OK against the canonical sheet.
- [x] **3 Header**: the shared `TopMenu` with the tabs in its nav slot and in the phone sheet (with the Vertical picker); the lab's `ModeToggle`, theme and text-size selects and `ShelfLink` are gone; one View menu; the shelf link is the `shelf` prop (`check-shelf-link`: OK; the server half `shelfLink.js` is pinned by `server/test/shelf-link-server.sha256`). One row at 1600 and 1280 (53px), 900 (62px) and 375 (57px); the Vertical picker and the View button share the Mock button's centre line. From 600 to 899px the tabs take a second row (102px at 768), as in the converted semantic-cache lab; the standard sets one row from 900px up and the sheet below 600px. Old test ids moved: `mode-seg`, `mode-mock`, `mode-real`, `view-menu`, `menu-button`, `sheet-vertical-select`.
- [x] **4 Mode modal**: the shared `ModeModal`. The Real line now names the AI Gateway in PingOne Privilege that you configured. The Limits page names the mode the lab is in ("Real is configured", or "Mock is the only mode today" plus the reason). Real is offered only with its two settings (locked with its reason otherwise); the Real path is tested against a loopback fake (`server/test/real.test.js`, `web/src/test/real.test.jsx`). The shared mode switch has no busy state: a switch during a run sends nothing (the guard in `useLab`) and a notice says why.
- [x] **5 Agent run**: N/A, no agent persona (the same call shape as semantic-cache). An open question for the owner, below.
- [x] **6 Story**: N/A, no Story mode.
- [x] **7 Ping names**: every lab-owned line says "AI Gateway" (first use "the AI Gateway in PingOne Privilege"): run rows, the log-stream list, Mock and Real trace titles and decisions, refusal text, the Real lane and its error messages, the Limits list, the S10 story, the talk track, README, safety notes, shelf entry and content pack. Identifiers such as `gateway_rate_limited` are unchanged. `server/test/names.test.js` (6 tests) pins it. Parked: the diagram and the shared panels (items 1 and 3).
- [x] **8 Airline default**: `airlines`, AirGuard Airlines on a fresh load (unchanged).
- [x] **9 Take and e2e**: N/A, none.
- [x] **10 Docs**: README (header and look), CLAUDE.md (converted line, never-repeat lessons), content pack rebuilt, shelf entry text, talk track.
- [x] **Look rules**: the shared verdict banner (ANSWERED / REFUSED with a mark and a word), `.chip[data-tone]` for outcomes, `.notice[data-tone]` for the workspace, mode, load and reset notices; selection is a neutral fill, bold text and the `--accent-line` underline; card labels 13px, no caps; no lab side stripes. One red button per view: Run on this key in Mock, Send one Real request in Real (Run is then plain), Simulate on Diagram, none on Stories and Limits.
- [x] **11 Verification**: server 154, web 241 (18 files), scripts 39, all pass; build, doctor (27 PASS on a free port), content pack valid, `check-ui-standard.sh`, `check-pins.sh`, `check-shelf-link` pass; `check-css.sh` and `check-ui-patterns` as under Expected notices; `check-no-ai-attribution.sh` 0; `git diff --check` clean.
- [x] **Browser**: own Mock server (`GET /api/info` says `source: mock`), Chromium at 1600, 1280, 900, 768 and 375 in light and dark: no sideways scroll; exactly one red button; all 11 scenarios reach their verdict and match their expectation; a 96-character model name shows its field error ("at most 64 characters") and a 64-character one wraps without sideways scroll; Diagram (Simulate, reduced motion), Stories (Show it opens and runs its scenario), Limits, the talk-track dialog, presenter `P` and Escape, About, the phone sheet, a vertical change and Reset; keyboard only: the pop-up opens with focus on Got it, Enter and Escape close it, Tab reaches every header control and a scenario, Enter runs it (3px focus outline), the View menu opens and closes with Escape. Screenshots read.
- [ ] **Independent review**: PENDING (the parent session reviews the diff).

## Parked

1. **Diagram data**: `server/diagrams/model-fallback.json` is a byte copy from diagram-studio and still says "Gateway" (a box, "Gateway returns the answer", "answer to the gateway"). It needs a diagram-studio change and a re-export, as semantic-cache had in diagram-studio #43. The lab copy is never edited.
2. **Shared CSS this lab cannot change**: `run-observability.css` has side stripes, 12px text and one italic rule (S1, T5, `check-css` italics), and `gateway-trace.css` fills its step-number circles red.
3. **Shared panel wording**: the run-observability panel shows an "Agent gateway" layer, and the gateway-trace panel says "agent gateway" and "the gateway" in its own headings; the standard retires that wording (owner decision 9.4-2).
4. **Shared header**: the mode switch has no busy or disabled state (the lab guards and explains instead), and the talk-track dialog docks over the right end of the header at 1280 (its own Close works).
5. **600 to 899px**: the header takes two rows (tabs below); the standard does not set this range. Owner question below.

## Blocked (questions for the owner)

- None blocking. Open: should this lab have an agent persona (chat) for B5, or stay a key, a prompt and Run like semantic-cache? Should the 600 to 899px header be one row?

## Expected notices

`check-ui-patterns` with this lab's pages on the allowlist: 4 pages ENFORCED PASS. P9 on Stories and Limits uses the escape in `web/src/App.jsx` (read-only pages with no action that moves the story; Dismiss and Try again belong to their notices); S1 and T5 on Fallback come only from the shared `run-observability.css` (parked item 2). Without an allowlist entry the four pages are advisory PASS.
`check-css.sh` exits 1 only for the italic rule in the shared `run-observability.css` (line 86), byte-identical to the shared file; the converted semantic-cache and bedrock labs show the same.
