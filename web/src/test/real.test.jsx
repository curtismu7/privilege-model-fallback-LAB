import http from "node:http";
import { act, render, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { screen, text, useLabHarness, waitFor } from "./util.jsx";
import { jsonResponse } from "./harness.js";
import * as api from "../api";
import Result from "../pages/Result.jsx";

const h = useLabHarness();
const SENTINEL = "pmf-ui-test-sentinel-not-a-real-key";
const PROMPT = "Show the observed gateway response.";

async function fakeGateway(reply) {
  const seen = [];
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on("data", (chunk) => chunks.push(chunk));
    req.on("end", async () => {
      let body = null;
      try { body = JSON.parse(Buffer.concat(chunks).toString("utf8")); }
      catch { res.writeHead(400, { "content-type": "application/json" }); res.end('{"error":"fake request was not JSON"}'); return; }
      seen.push({ url: req.url, body });
      const out = await reply(body);
      res.writeHead(out.status, { "content-type": "application/json", ...(out.headers || {}) });
      res.end(JSON.stringify(out.body));
    });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  return {
    seen,
    env: { PMF_LLM_GATEWAY_URL: `http://127.0.0.1:${server.address().port}`, PMF_LLM_VIRTUAL_KEY: SENTINEL },
    close: () => new Promise((resolve) => { server.closeAllConnections(); server.close(resolve); }),
  };
}

// The header's Mock | Real is the shared TopMenu control, which cannot be disabled: a press while a run is in flight is refused by the
// page (no POST /api/mode, the mode stays) and the page says why. This is what the old disabled buttons guarded.
async function pressRefusedWhileBusy(user) {
  const posts = () => h.lab.calls.filter((c) => c.path === "/api/mode" && c.method === "POST").length;
  const before = posts();
  const mode = text("mode");
  await user.click(screen.getByTestId(mode === "Real" ? "mode-mock" : "mode-real"));
  expect(await screen.findByTestId("mode-wait")).toHaveTextContent("Wait for this run to finish before changing modes");
  expect(posts()).toBe(before);
  expect(text("mode")).toBe(mode);
}

function mountReal(gw, opts = {}) {
  return h.mount({ env: gw.env, gatewayTestOverride: { allowLoopbackHttp: true }, onStop: gw.close, ...opts });
}

describe("configured Real gateway UI against a loopback fake", () => {
  it("in Real the Real lane's Send is the one primary; the Mock run beside it is a plain button", async () => {
    const gw = await fakeGateway(() => ({ status: 200, body: { choices: [{ message: { content: "Not used." } }] } }));
    await mountReal(gw);
    expect(await screen.findByTestId("real-run")).toHaveClass("primary");
    expect(screen.getByTestId("run")).not.toHaveClass("primary");
    expect(document.querySelectorAll("main button.primary")).toHaveLength(1);
  });

  it("the Limits page names the mode the lab is in: with Real configured it never says Mock is the only mode", async () => {
    const gw = await fakeGateway(() => ({ status: 200, body: { choices: [{ message: { content: "Not used." } }] } }));
    await mountReal(gw, { page: "limits" });
    const card = await screen.findByTestId("limits-real");
    expect(card).not.toHaveTextContent(/Mock is the only mode/);
    expect(card).not.toHaveTextContent(/disabled/);
    expect(card).toHaveTextContent(/Real is configured/);
    expect(gw.seen).toHaveLength(0);
  });

  it("defaults to Real, sends one non-streaming request and displays response evidence, then switches back to Mock", async () => {
    const gw = await fakeGateway(() => ({
      status: 200,
      headers: { "x-llmgw-model-served": "fake-served-model", "x-model-served": "fake-served-model", "x-llmgw-model-fallback": "configured-primary -> configured-fallback" },
      body: { model: "fake-served-model", choices: [{ message: { content: "Observed fake answer." }, finish_reason: "stop" }], usage: { prompt_tokens: 12, completion_tokens: 7 } },
    }));
    const user = await mountReal(gw, { modal: true });
    expect(await screen.findByTestId("mode-modal")).toHaveAttribute("data-mode", "real");
    await user.click(screen.getByTestId("mode-modal-ok"));
    expect(await screen.findByTestId("real-panel")).toBeInTheDocument();
    expect(text("real-model")).toBe("gpt-4o-mini");
    await user.clear(screen.getByTestId("real-prompt"));
    await user.type(screen.getByTestId("real-prompt"), PROMPT);
    await user.click(screen.getByTestId("real-run"));
    await screen.findByTestId("real-verdict");
    expect(text("real-verdict-chip")).toBe("ANSWERED");
    expect(text("real-text")).toBe("Observed fake answer.");
    expect(text("real-served-by")).toBe("fake-served-model");
    expect(text("real-fallback-header")).toBe("configured-primary -> configured-fallback");
    expect(text("gateway-trace-basis")).toMatch(/Response evidence only/);
    await waitFor(() => expect(text("ro-basis")).toMatch(/response/));
    expect(text("obs-note")).toMatch(/response evidence only/);
    expect(screen.queryByText(SENTINEL)).toBeNull();
    expect(gw.seen).toHaveLength(1);
    expect(gw.seen[0].url).toBe("/llm/openai/v1/chat/completions");
    expect(gw.seen[0].body).toEqual({ model: "gpt-4o-mini", max_tokens: 128, stream: false, messages: [{ role: "user", content: PROMPT }] });
    await waitFor(() => expect(text("real-calls")).toMatch(/1 this minute; 1 in 24 hours in this workspace/));
    expect(text("real-process-calls")).toMatch(/1 this minute; 1 in 24 hours; at most one request in flight/);

    await user.click(screen.getByRole("button", { name: "Mock", exact: true }));
    await waitFor(() => expect(text("mode")).toBe("Mock"));
    await screen.findByTestId("result-empty");
    await screen.findByTestId("chain-editor");
    expect(screen.queryByTestId("real-panel")).toBeNull();
    expect(screen.queryByTestId("real-verdict")).toBeNull();
  });

  it("a gateway 429 stays NOT ANSWERED: no Mock answer, no inferred fallback and observable error evidence", async () => {
    const gw = await fakeGateway(() => ({ status: 429, body: { error: { message: "Local fake gateway rate limit." } } }));
    const user = await mountReal(gw);
    await user.click(await screen.findByTestId("real-run"));
    await screen.findByTestId("real-verdict");
    expect(text("real-verdict-chip")).toBe("NOT ANSWERED");
    expect(text("real-error-code")).toBe("rate_limited_observed");
    expect(text("real-result-message")).toContain("does not establish fallback behavior");
    expect(text("real-result-message")).toContain("The AI Gateway answered HTTP 429");
    expect(screen.getByRole("heading", { name: "What the AI Gateway returned (observed)" })).toBeInTheDocument();
    expect(text("real-status")).toBe("429");
    expect(text("real-text")).toBe("none");
    expect(screen.queryByTestId("served-by")).toBeNull();
    expect(screen.queryByTestId("verdict-chip")).toBeNull();
    expect(text("real-panel")).toMatch(/never turns an AI Gateway 429.*into fallback permission/);
    expect(text("gateway-trace-basis")).toMatch(/No internal authentication, policy or fallback decision is inferred/);
    await waitFor(() => expect(text("ro-basis")).toMatch(/response/));
    expect(document.body.textContent).not.toContain("Answer from");
    expect(gw.seen).toHaveLength(1);
  });

  it("a Mock scenario keeps simulated evidence while Real remains selected", async () => {
    const gw = await fakeGateway(() => ({ status: 200, body: { choices: [{ message: { content: "Not used." } }] } }));
    const user = await mountReal(gw);
    await user.click(await screen.findByTestId("scenario-primary-down"));
    await screen.findByTestId("verdict");
    expect(text("served-by")).toBe("provider-a/model-a-small");
    expect(text("mock-fallback-header")).toContain("model-a-large -> model-a-small");
    expect(text("mock-usage")).toContain("provider-a/model-a-large: 0 tokens charged");
    expect(text("mock-usage")).toContain("provider-a/model-a-small: 128 tokens charged");
    await waitFor(() => expect(text("ro-basis")).toMatch(/None of them was read from a product log/));
    expect(screen.getByTestId("mode-real")).toHaveAttribute("aria-pressed", "true");
    expect(document.body).not.toHaveTextContent(/This record was collected in mock mode but the page is in real mode/);
    expect(gw.seen).toHaveLength(0);
  });

  it("in Real, a scenario result and the Scenarios card say they come from the Mock engine, next to the verdict", async () => {
    const gw = await fakeGateway(() => ({ status: 200, body: { choices: [{ message: { content: "Not used." } }] } }));
    const user = await mountReal(gw);
    expect(screen.getByTestId("mode-real")).toHaveAttribute("aria-pressed", "true");
    expect(within(await screen.findByTestId("scenarios")).getByText(/^Scenarios \(Mock engine\)$/)).toBeInTheDocument();
    await user.click(await screen.findByTestId("scenario-both-budgets-exhausted"));
    const verdict = await screen.findByTestId("verdict");
    expect(within(verdict).getByText("Scenario: Both budgets exhausted (Mock engine)")).toBeInTheDocument();
    expect(text("verdict-chip")).toBe("REFUSED");
    expect(gw.seen).toHaveLength(0);
  });

  it("a mode switch waits for a Real run; only its completion in Real can produce evidence", async () => {
    let release;
    const held = new Promise((resolve) => { release = resolve; });
    const gw = await fakeGateway(async () => { await held; return { status: 200, body: { choices: [{ message: { content: "An obsolete Real answer." } }] } }; });
    const user = await mountReal(gw);
    await user.click(await screen.findByTestId("real-run"));
    await waitFor(() => expect(gw.seen).toHaveLength(1));
    await pressRefusedWhileBusy(user);
    release();
    await screen.findByTestId("real-verdict");
    await waitFor(() => expect(screen.queryByTestId("mode-wait")).toBeNull());
    await user.click(screen.getByTestId("mode-mock"));
    await waitFor(() => expect(text("mode")).toBe("Mock"));
    await screen.findByTestId("result-empty");
    expect((await h.lab.json("/api/run-observability")).record).toBeNull();
    expect(screen.queryByText("An obsolete Real answer.")).toBeNull();
    expect(screen.queryByTestId("real-verdict")).toBeNull();
    expect(screen.queryByTestId("real-panel")).toBeNull();
  });

  it("Reset invalidates an in-flight Real response; later Mock evidence cannot be overwritten by it", async () => {
    let release;
    const held = new Promise((resolve) => { release = resolve; });
    const gw = await fakeGateway(async () => { await held; return { status: 200, body: { choices: [{ message: { content: "Obsolete answer after Reset." } }] } }; });
    let settled;
    const realRun = api.postRealRun;
    const spy = vi.spyOn(api, "postRealRun").mockImplementation(async (...args) => { settled = await realRun(...args); return settled; });
    try {
      const user = await mountReal(gw);
      await user.click(await screen.findByTestId("real-run"));
      await waitFor(() => expect(gw.seen).toHaveLength(1));
      await user.click(screen.getByTestId("reset"));
      await waitFor(() => expect(text("reset-note")).toMatch(/^Reset:/));
      await screen.findByTestId("result-empty");
      await act(async () => { release(); await held; });
      await waitFor(() => expect(settled).toMatchObject({ ok: false, status: 409, body: { error: "stale_response" } }));
      expect(screen.queryByText("Obsolete answer after Reset.")).toBeNull();
      await waitFor(() => expect(screen.getByTestId("scenario-primary-down")).toBeEnabled());
      await user.click(screen.getByTestId("scenario-primary-down"));
      await screen.findByTestId("verdict");
      expect(text("served-by")).toBe("provider-a/model-a-small");
      expect(screen.queryByTestId("real-verdict")).toBeNull();
      expect((await h.lab.json("/api/run-observability")).record.source).toBe("mock");
      expect(screen.queryByText("Obsolete answer after Reset.")).toBeNull();
    } finally { release(); spy.mockRestore(); }
  });

  it("a mode switch is blocked while a run's observability read is outstanding, rather than racing evidence replacement", async () => {
    const gw = await fakeGateway(() => ({ status: 200, body: { choices: [{ message: { content: "Real answer before switching." } }] } }));
    let releaseFirst;
    const firstPending = new Promise((resolve) => { releaseFirst = resolve; });
    let intercepted = 0;
    const getObs = api.getObservability;
    const spy = vi.spyOn(api, "getObservability").mockImplementation(async (...args) => {
      const answer = await getObs(...args);
      intercepted += 1;
      if (intercepted === 1) await firstPending;
      return answer;
    });
    try {
      const user = await mountReal(gw);
      await user.click(await screen.findByTestId("real-run"));
      await screen.findByTestId("real-verdict");
      await waitFor(() => expect(intercepted).toBe(1));
      await pressRefusedWhileBusy(user);
      expect(screen.getByTestId("mode")).toHaveTextContent("Real");
      await act(async () => { releaseFirst(); await firstPending; });
      await waitFor(() => expect(screen.queryByTestId("mode-wait")).toBeNull());
      await user.click(screen.getByTestId("mode-mock"));
      await waitFor(() => expect(screen.getByTestId("mode")).toHaveTextContent("Mock"));
      await screen.findByTestId("result-empty");
      expect(screen.queryByText("The configured gateway answered HTTP 200.")).toBeNull();
      await user.click(screen.getByTestId("scenario-primary-down"));
      await screen.findByTestId("verdict");
      await waitFor(() => expect(text("ro-basis")).toMatch(/None of them was read from a product log/));
      expect((await h.lab.json("/api/run-observability")).record.source).toBe("mock");
    } finally { releaseFirst(); spy.mockRestore(); }
  });

  it("a mode switch waits for a Mock run; a later switch to Real still clears that evidence", async () => {
    const gw = await fakeGateway(() => ({ status: 200, body: { choices: [{ message: { content: "Not used." } }] } }));
    let finishRun;
    const runResponse = new Promise((resolve) => { finishRun = resolve; });
    const realRun = api.postRun;
    let run;
    const runSpy = vi.spyOn(api, "postRun").mockImplementation(async (...args) => {
      run = await realRun(...args);
      await runResponse;
      return run;
    });
    try {
      const user = await mountReal(gw);
      await user.click(await screen.findByTestId("run"));
      await waitFor(() => expect(run).toMatchObject({ ok: true }));
      await pressRefusedWhileBusy(user);
      finishRun();
      await screen.findByTestId("verdict");
      await waitFor(() => expect(screen.queryByTestId("mode-wait")).toBeNull());
      await user.click(screen.getByTestId("mode-mock"));
      await waitFor(() => expect(text("mode")).toBe("Mock"));
      await screen.findByTestId("result-empty");
      expect(screen.queryByTestId("result")).toBeNull();
      expect(screen.queryByTestId("verdict")).toBeNull();
      await user.click(screen.getByTestId("mode-real"));
      await screen.findByTestId("real-panel");
      expect(screen.getByTestId("result-empty")).toBeInTheDocument();
      expect(screen.queryByTestId("verdict")).toBeNull();
    } finally { finishRun(); runSpy.mockRestore(); }
  });

  it("switching to Mock does not stop deterministic scenarios, and Real switches back without leaking the old result", async () => {
    const gw = await fakeGateway(() => ({ status: 503, body: { error: { message: "Local fake outage." } } }));
    const user = await mountReal(gw);
    await user.click(await screen.findByTestId("real-run"));
    await screen.findByTestId("real-verdict");
    expect(text("real-error-code")).toBe("gateway_error");
    await user.click(screen.getByRole("button", { name: "Mock", exact: true }));
    await waitFor(() => expect(text("mode")).toBe("Mock"));
    await screen.findByTestId("result-empty");
    await user.click(await screen.findByTestId("scenario-primary-down"));
    await screen.findByTestId("verdict");
    expect(text("served-by")).toBe("provider-a/model-a-small");
    await user.click(screen.getByRole("button", { name: "Real", exact: true }));
    expect(await screen.findByTestId("real-panel")).toBeInTheDocument();
    expect(screen.queryByTestId("verdict")).toBeNull();
    expect(screen.getByTestId("result-empty")).toBeInTheDocument();
    await user.click(screen.getByTestId("real-run"));
    await waitFor(() => expect(text("real-error-code")).toBe("gateway_error"));
    expect(gw.seen).toHaveLength(2);
  });
});

describe("Result observability identity", () => {
  const last = { kind: "real", runId: "current-run", result: { status: 200, latencyMs: 1, servingModel: "fake-model", text: "Current response." }, trace: { exchanges: [] } };
  const record = { runId: "old-run", source: "real", rows: [], coverage: {}, reasons: {} };
  it("requires both returned run identities to match the displayed result", () => {
    const streams = [{ id: "old-stream" }];
    const { rerender } = render(<Result last={last} source="real" obs={{ run: { id: "old-run" }, record, streams }} />);
    expect(screen.getByTestId("real-text")).toHaveTextContent("Current response.");
    expect(screen.getByTestId("ro-empty")).toBeInTheDocument();
    expect(screen.queryByTestId("ro-lanes")).toBeNull();
    rerender(<Result last={last} source="real" obs={{ run: { id: "current-run" }, record, streams }} />);
    expect(screen.getByTestId("ro-empty")).toBeInTheDocument();
    rerender(<Result last={last} source="real" obs={{ run: { id: "old-run" }, record: { ...record, runId: "current-run" }, streams }} />);
    expect(screen.getByTestId("ro-empty")).toBeInTheDocument();
    rerender(<Result last={last} source="real" obs={{ run: { id: "current-run" }, record: { ...record, runId: "current-run" }, streams }} />);
    expect(screen.getByTestId("ro-lanes")).toBeInTheDocument();
    expect(screen.queryByTestId("ro-empty")).toBeNull();
  });
});
