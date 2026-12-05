import { useEffect, useState } from "react";
import TopMenu, { applyFontSize } from "./top-menu/TopMenu.jsx";
import TalkTrackDialog from "./talk-track/TalkTrackDialog.jsx";
import PresenterSay from "./components/PresenterSay.jsx";
import useLab from "./hooks/useLab";
import FallbackPage from "./pages/FallbackPage.jsx";
import DiagramPage from "./pages/DiagramPage.jsx";
import StoriesPage from "./pages/StoriesPage.jsx";
import LimitsPage from "./pages/LimitsPage.jsx";
import { visible } from "./safeText";
import { Notice, NoticeIcon } from "./components/Bits.jsx";
import { FORGOTTEN_EVENT } from "./workspace.js";
import { dialogItems } from "./talk";
import AboutDialog from "./about/AboutDialog.jsx";
import ModeModal from "./mode-modal/ModeModal.jsx";

export const PAGES = [
  { id: "fallback", label: "Fallback", View: FallbackPage },
  { id: "diagram", label: "Diagram", View: DiagramPage },
  { id: "stories", label: "Stories and talk track", short: "Stories", View: StoriesPage },
  { id: "limits", label: "Limits (UNVERIFIED)", short: "Limits", View: LimitsPage },
];
// The Real-or-mock modal's lines (it replaces the old simulation banner). The server still sends its own `banner` in /api/info (server tests pin it); the page no longer reads it.
export const MODE_LINES = {
  mock: "Everything here is simulated: a mock LLM key, mock model providers and a lab clock, and nothing leaves this machine. Only one sentence comes from the 2026-11-21 release notes; every other behaviour is this lab's own model and UNVERIFIED.",
  real: "The optional Real lane sends one bounded, non-streaming request to the AI Gateway in PingOne Privilege that you explicitly configured, and shows only observed request/response evidence. A failed request is never replaced with a Mock answer. The deterministic Mock controls and their provider behavior remain the lab's own model of the 2026-11-21 release contract and UNVERIFIED.",
};
// One line per page above the content.
const PAGE_INTRO = {
  fallback: "An LLM key names an ordered chain of models. Run a scenario or your own prompt: the verdict says which model answered, or names the refusal, then every attempt, each model's own budget and what the run left behind.",
  diagram: "The flow from the app to the models, drawn from diagram-studio data. Drag the boxes, Simulate the arrows, Reset puts everything back.",
  stories: "Eleven stories as data, told for an invented company. Each one opens the scenario it teaches. The talk track is the script behind them.",
  limits: "Exactly what the release notes say, and what is this lab's own model.",
};
// Which talk-track items the presenter sees on each page (ids from the server's talkTrack). The Fallback page shows the story of the scenario in view.
const PRESENTER_TALK = { diagram: ["what-is-simulated-and-what-is-not"], limits: ["what-is-simulated-and-what-is-not"], stories: ["before-you-start"] };
const THEME_KEY = "pmf.theme";
const FONT_KEY = "pmf.font";
const THEMES = ["auto", "light", "dark"];
function initialTheme() { try { const v = localStorage.getItem(THEME_KEY); if (THEMES.includes(v)) return v; } catch { /* storage blocked */ } return "auto"; }
function initialFont() { try { const f = localStorage.getItem(FONT_KEY); return ["S", "M", "L"].includes(f) ? f : "M"; } catch { return "M"; } }
// "#fallback/<scenario>" opens the Fallback page and runs that scenario: the page is the part before the slash.
// A key typed into a field is never a shortcut; "P" is not one either when it is aimed at the focused button, link or an editable area.
export const inField = (t) => !!t && (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable === true);
export const inControl = (t) => !!t && (/^(INPUT|TEXTAREA|SELECT|BUTTON|A)$/.test(t.tagName) || t.isContentEditable === true);
const pageFromHash = () => { const h = window.location.hash.replace("#", "").split("/")[0]; return PAGES.some((p) => p.id === h) ? h : "fallback"; };

export default function App() {
  const lab = useLab();
  const [page, setPage] = useState(pageFromHash());
  const [presenter, setPresenter] = useState(false);
  const [talkOpen, setTalkOpen] = useState(false);
  const [theme, setTheme] = useState(initialTheme);
  const [fontStep, setFontStep] = useState(initialFont);
  const [resetMsg, setResetMsg] = useState("");
  const [forgotten, setForgotten] = useState(false);
  const [aboutOpen, setAboutOpen] = useState(false);
  const [modeWait, setModeWait] = useState(false);

  // The server forgot this tab's workspace (a restart, or more than 20 workspaces): say so plainly and read the key and state again.
  const { resync } = lab; // the scenario hash goes too, or the remount would run its scenario again
  useEffect(() => { const on = () => { setForgotten(true); clearScenarioHash(); resync(); }; window.addEventListener(FORGOTTEN_EVENT, on); return () => window.removeEventListener(FORGOTTEN_EVENT, on); }, [resync]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (lab.last?.runId) setResetMsg(""); }, [lab.last?.runId]); // the Reset note belongs to the moment of the reset, not to the run after it
  useEffect(() => { if (lab.epoch > 0) clearScenarioHash(); }, [lab.epoch]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (theme === "auto") delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = theme; }, [theme]);
  useEffect(() => { applyFontSize(fontStep); try { localStorage.setItem(FONT_KEY, fontStep); } catch { /* not remembered */ } }, [fontStep]);
  useEffect(() => { const on = () => setPage(pageFromHash()); window.addEventListener("hashchange", on); return () => window.removeEventListener("hashchange", on); }, []);
  useEffect(() => {
    const on = (e) => {
      if (e.key === "Escape") { setPresenter(false); return; } // leaves presenter mode from anywhere, a field included
      if (inField(e.target)) return; // typing
      if ((e.key === "p" || e.key === "P") && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey && !inControl(e.target)) setPresenter((v) => !v); // never Ctrl/Cmd+P (print), a held key or a key aimed at a focused control
    };
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, []);

  const pickTheme = (next) => { try { if (next === "auto") localStorage.removeItem(THEME_KEY); else localStorage.setItem(THEME_KEY, next); } catch { /* not remembered */ } setTheme(next); };
  const select = (id) => { setPage(id); try { window.history.replaceState(null, "", `#${id}`); } catch { /* ignore */ } };
  // A new epoch (Reset, a new vertical, a mode switch) remounts the page; "#fallback/<scenario>" would run that scenario again, so the scenario part goes.
  const clearScenarioHash = () => { try { if (window.location.hash.includes("/")) window.history.replaceState(null, "", `#${pageFromHash()}`); } catch { /* ignore */ } };
  const reset = async () => {
    clearScenarioHash();
    setForgotten(false);
    const ok = await lab.reset();
    setResetMsg(ok ? "Reset: the key is back to its default chain with empty budgets, the lab clock is at zero, the last run is cleared and the diagram is back in place. Wait for any request already in flight to settle before starting another." : "Reset failed on the server; the view was reloaded.");
  };

  // The header's Mock | Real (shared TopMenu) cannot be disabled, so a switch asked for while a run is in flight is refused here (useLab
  // already refuses it: one decision at a time) and the page says why; the next press after the run works.
  const switchMode = async (next) => {
    const r = await lab.switchMode(next);
    setModeWait(Boolean(r?.busy));
  };
  useEffect(() => { if (!lab.busy) setModeWait(false); }, [lab.busy]);
  // A tab picked in the phone menu closes the menu: TopMenu owns the sheet, so press its own button, which also takes the focus.
  const closeMenuOnTab = (event) => {
    if (!event.target.closest(".sheet > .sheet__nav a[href]")) return;
    const button = document.querySelector('[data-testid="menu-button"]');
    button?.click();
    button?.focus();
  };

  const { source, story, info } = lab;
  const View = PAGES.find((p) => p.id === page).View;
  // The tabs are drawn twice: in the bar, and again in the phone menu sheet (TopMenu's children). A narrow bar shows the short label; the name stays full.
  const tabLinks = PAGES.map((p) => (
    <a key={p.id} href={`#${p.id}`} aria-label={p.short ? p.label : undefined} title={p.short ? p.label : undefined} aria-current={page === p.id ? "page" : undefined} onClick={(e) => { e.preventDefault(); select(p.id); }}>
      <span className={p.short ? "nav-label__full" : undefined}>{p.label}</span>
      {p.short && <span className="nav-label__short" aria-hidden="true">{p.short}</span>}
    </a>
  ));
  // Until the server has answered, no mode is claimed and Real is not offered.
  const realOff = info ? info.realAvailable === false : false;
  const realWhy = info?.realReason || "Real is not available. Mock keeps working.";
  const verticals = story ? story.verticals.map((v) => v.id) : [];
  const vertical = lab.vertical || story?.vertical || "airlines";
  const sc = lab.last?.scenario ? story?.stories.find((s) => s.scenario === lab.last.scenario.id) : null;
  const say = !story ? [] : page === "fallback" ? story.talkTrack.filter((x) => x.id === (sc ? sc.id : "before-you-start")) : story.talkTrack.filter((x) => (PRESENTER_TALK[page] || []).includes(x.id));

  return (
    <div className={`app${presenter ? " app--presenter" : ""}`}>
      <header className="shell-bar" onClick={closeMenuOnTab}>
        <span className="shell-brand">
          <span className="shell-logo" aria-hidden="true">PMF</span>
          <h1 title={visible(story?.name || "Privilege model fallback LAB")}>{visible(story?.name || "Privilege model fallback LAB")}</h1>
          {source && <span className="mode-chip" data-mode={source} data-testid="mode" title={source === "real" ? "Real: the Real AI Gateway lane sends one bounded request to the AI Gateway you configured. The Mock chain stays simulated." : "Mock: nothing leaves this machine"}>{source === "real" ? "Real" : "Mock"}</span>}
        </span>
        <nav className="shell-nav shell-bar__nav" aria-label="Lab sections">{tabLinks}</nav>
        <TopMenu
          // Rule 19: the server decides what a mode switch does (POST /api/mode with exactly { source }).
          mode={{ value: source || "", onChange: switchMode, realAvailable: Boolean(info) && !realOff, realHint: realOff ? realWhy : "Real: one bounded request to your Privilege AI Gateway (owner-run)", realHintAlways: true }}
          vertical={story ? { value: vertical, onChange: lab.setVertical, options: verticals } : undefined}
          theme={{ value: theme, onChange: pickTheme }}
          fontSize={{ value: fontStep, onChange: setFontStep }}
          present={{ active: presenter, onToggle: () => setPresenter((v) => !v), label: "Present (P)" }}
          talkTrack={{ active: talkOpen, onToggle: () => setTalkOpen((v) => !v) }}
          shelf
          help={{ href: "https://github.com/curtismu7/privilege-model-fallback-LAB#readme" }}
          version={info?.version ? `v${info.version}` : null}
          onVersion={() => setAboutOpen((v) => !v)}
          onReset={reset}
        >
          <div className="sheet__nav" aria-label="Menu sections">
            {tabLinks}
            {story && (
              <label className="sheet__vertical">Vertical
                <select aria-label="Vertical menu" data-testid="sheet-vertical-select" value={vertical} onChange={(e) => lab.setVertical(e.target.value)}>
                  {verticals.map((v) => <option key={v} value={v}>{v}</option>)}
                </select>
              </label>
            )}
          </div>
        </TopMenu>
        {realOff && <span className="sr-only" data-testid="real-reason">{realWhy}</span>}
      </header>
      <main className="page">
        {forgotten && (
          /* ui-pattern: allow P9 Stories and Limits are read-only pages with no action that moves the story, so they have no primary; Dismiss and Try again are the notices' own recovery actions */
          <Notice tone="warn" testId="workspace-forgotten" action={<button type="button" onClick={() => setForgotten(false)} data-testid="workspace-forgotten-dismiss">Dismiss</button>}>
            The server forgot this workspace; the lab was reset to its defaults.
          </Notice>
        )}
        {lab.modeError && <Notice tone="error" testId="mode-error-banner">{lab.modeError}</Notice>}
        {modeWait && <Notice tone="info" testId="mode-wait">Wait for this run to finish before changing modes. The mode did not change.</Notice>}
        {lab.error && (
          <Notice tone="error" testId="load-error" action={<button type="button" onClick={lab.reload} data-testid="retry">Try again</button>}>
            Could not load the lab ({lab.error}). Check the lab server is running, then Try again.
          </Notice>
        )}
        {/* Always mounted, so a screen reader hears the reset; it is a visible notice only while it has words. */}
        <div className={resetMsg ? "notice reset-note" : "sr-only"} data-tone="info" role="status" aria-live="polite" data-testid="reset-note">{resetMsg && <NoticeIcon tone="info" />}{resetMsg && <div className="notice__body">{resetMsg}</div>}</div>
        {!presenter && <div className="page-head">{story?.tagline && <p className="muted" data-testid="tagline">{visible(story.tagline)}</p>}<p className="head__intro" data-testid="head-intro">{PAGE_INTRO[page]}</p></div>}
        {presenter && <PresenterSay say={say} heading={null} />}
        <div id={`panel-${page}`}>
          {lab.error && !story ? null : !story || !info ? <p className="muted" role="status">Loading...</p> : <View key={`${page}-${lab.epoch}`} lab={lab} />}
        </div>
      </main>
      <ModeModal mode={info ? source : null} lines={MODE_LINES} storageKey="pmf-mode" />
      <AboutDialog isOpen={aboutOpen} onClose={() => setAboutOpen(false)} info={info} version={info?.version ? `v${info.version}` : ""} />
      <TalkTrackDialog isOpen={talkOpen} onClose={() => setTalkOpen(false)} talk={dialogItems(story?.talkTrack ?? [])} />
    </div>
  );
}
