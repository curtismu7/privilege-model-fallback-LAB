// Every JSON pane is the shared JsonPane (Form | JSON, full view, rule 24); it applies visible() to everything it shows.
import Json from "./JsonPane.jsx";
export { Json };

export const HOT = ["ok", "refusal", "servedBy", "code", "reason", "status", "error", "message", "expect", "pass"];

// A status with a word and a shape, so meaning never rests on colour alone: the shared chip (final UI standard 3.2). The lab's states map to its tones.
const TONE = { ok: "ok", warn: "wait", bad: "deny", info: "info", none: "neutral" };
export function Chip({ state = "none", children, testId, wrap }) {
  return <span className={`chip${wrap ? " chip--wrap" : ""}`} data-tone={TONE[state] || "neutral"} data-testid={testId}>{children}</span>;
}

// The shared verdict banner (final UI standard 3.4): a mark, a large word and one line of why. `verdict` is allow, deny, wait or none.
const MARK = { allow: "m11 18 5 5 10-10", deny: "m12 12 12 12m0-12L12 24", wait: "M18 10v9l6 4", none: "M12 18h12" };
export function VerdictBanner({ verdict, word, wordTestId, testId, children }) {
  return (
    <div className="verdict" data-verdict={verdict} data-testid={testId}>
      <svg className="verdict__mark" width="36" height="36" viewBox="0 0 36 36" aria-hidden="true"><circle cx="18" cy="18" r="16" fill="none" stroke="currentColor" strokeWidth="2" /><path d={MARK[verdict] || MARK.none} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>
      <strong className="verdict__word" data-testid={wordTestId}>{word}</strong>
      {children}
    </div>
  );
}

export const Card = ({ tone, title, kicker, children, testId, className = "" }) => (
  <section className={`card${tone ? ` card--${tone}` : ""} ${className}`.trim()} data-testid={testId}>
    {kicker && <p className="kicker">{kicker}</p>}
    {title && <h2 className="card__title">{title}</h2>}
    {children}
  </section>
);

export const Loading = () => <p className="muted" role="status">Loading...</p>;

// The shared notice (final UI standard 3.3): a 1px border in the tone, an icon, then the words and an optional action. role="alert" only for an error.
const NOTICE_ICON = {
  error: <><path d="M12 3.5 2.5 20h19z" /><path d="M12 10v4.5M12 17.2v.01" /></>,
  warn: <><path d="M12 3.5 2.5 20h19z" /><path d="M12 10v4.5M12 17.2v.01" /></>,
  ok: <><circle cx="12" cy="12" r="9" /><path d="m8 12.5 3 3 5-6" /></>,
  info: <><circle cx="12" cy="12" r="9" /><path d="M12 11v5.5M12 7.8v.01" /></>,
};
export const NoticeIcon = ({ tone }) => <svg className="notice__icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{NOTICE_ICON[tone] || NOTICE_ICON.info}</svg>;
export function Notice({ tone = "info", children, action, testId }) {
  return (
    <div className="notice" data-tone={tone} role={tone === "error" ? "alert" : "status"} data-testid={testId}>
      <NoticeIcon tone={tone} />
      <div className="notice__body">{children}</div>
      {action && <span className="notice__act">{action}</span>}
    </div>
  );
}
