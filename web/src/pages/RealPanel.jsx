import { useCallback, useEffect, useState } from "react";
import { getReal } from "../api";
import { Card, Loading } from "../components/Bits.jsx";
import { visible } from "../safeText";

export default function RealPanel({ lab }) {
  const [status, setStatus] = useState(null);
  const [prompt, setPrompt] = useState(lab.info.defaultPrompt);
  const [error, setError] = useState(null);
  const [running, setRunning] = useState(false);

  const refresh = useCallback(async () => {
    const r = await getReal();
    if (r.ok) setStatus(r.body);
    else setError(r.body?.message || "Real settings could not be loaded.");
  }, []);
  useEffect(() => { if (lab.source === "real") refresh(); }, [lab.source, lab.epoch, lab.last?.runId, refresh]);

  const run = async () => {
    setError(null); setRunning(true);
    try {
      const r = await lab.runReal(prompt);
      if (!r.ok) { setError(r.message); return; }
      refresh();
    } finally { setRunning(false); }
  };

  if (lab.source !== "real") return null;
  if (!status) return error ? <Card tone="warn" title="Real AI Gateway settings"><p role="alert">{visible(error)}</p></Card> : <Loading />;
  const promptTooLong = prompt.length > status.limits.maxPromptChars;
  return (
    <section className="card" data-testid="real-panel">
      <p className="kicker">Real AI Gateway lane</p>
      <h2 className="card__title">One bounded OpenAI-compatible request</h2>
      <p className="muted">This calls the AI Gateway you configured directly. It does not use the Mock chain above, and it never turns an AI Gateway 429 or another failure into fallback permission. Settings and keys remain server-side.</p>
      <dl className="kv">
        <dt>Model configured</dt><dd data-testid="real-model">{visible(status.model)}</dd>
        <dt>Streaming</dt><dd>off</dd>
        <dt>Calls used</dt><dd data-testid="real-calls">{status.used.minute} this minute; {status.used.day} in 24 hours in this workspace</dd>
        <dt>Whole-lab safety ceiling</dt><dd data-testid="real-process-calls">{status.processUsed.minute} this minute; {status.processUsed.day} in 24 hours; at most one request in flight across all workspaces</dd>
        <dt>Prompt cap</dt><dd>{status.limits.maxPromptChars} characters</dd>
      </dl>
      <label>Prompt for the Real AI Gateway
        <textarea rows={3} value={prompt} onChange={(e) => setPrompt(e.target.value)} data-testid="real-prompt" maxLength={status.limits.maxPromptChars + 1000} />
      </label>
      {promptTooLong && <p className="field-error" role="alert">The Real prompt is over its {status.limits.maxPromptChars}-character cap.</p>}
      <button type="button" className="primary" onClick={run} disabled={lab.busy || running || !prompt.trim() || promptTooLong} data-testid="real-run">{running ? "Calling the AI Gateway…" : "Send one Real request"}</button>
      {error && <p className="field-error" role="alert" data-testid="real-run-error">{visible(error)}</p>}
      {lab.last?.kind === "real" && <p className="muted" data-testid="real-observed-summary">Observed HTTP {lab.last.result.status ?? "no response"}: {lab.last.result.error ? visible(lab.last.result.error.message) : "assistant text received"}.</p>}
    </section>
  );
}
