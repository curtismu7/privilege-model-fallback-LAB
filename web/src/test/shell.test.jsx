import { describe, expect, it } from "vitest";
import { fireEvent } from "@testing-library/react";
import { MODE_LINES } from "../App.jsx";
import { AIRLINE } from "../../../server/src/brand/airlineBrand.js";
import { jsonResponse } from "./harness.js";
import { nav, screen, text, useLabHarness, waitFor, within } from "./util.jsx";

const h = useLabHarness();
const PAGES = ["Fallback", "Diagram", "Stories and talk track", "Limits (UNVERIFIED)"];

describe("shell: mode modal, mode toggle, presenter, talk track, reset", () => {
  it("opens on the Mock modal with the lab's own words, and no simulation banner is left on any page", async () => {
    const user = await h.mount({ modal: true });
    const modal = screen.getByTestId("mode-modal");
    expect(modal).toHaveAttribute("data-mode", "mock");
    expect(modal.textContent).toContain(MODE_LINES.mock);
    expect(modal.textContent).toMatch(/UNVERIFIED/);
    expect(modal.textContent).toMatch(/2026-11-21/);
    await user.click(screen.getByTestId("mode-modal-ok"));
    for (const p of PAGES) {
      await nav(user, p);
      expect(screen.queryByTestId("banner"), p).toBeNull();
      expect(document.querySelector("main > p.banner"), p).toBeNull();
      expect(screen.queryByTestId("mode-modal"), p).toBeNull();
    }
  });

  it("shows the mode in the header and a Mock / Real toggle: Mock pressed, Real DISABLED with the plain reason from the server", async () => {
    await h.mount();
    expect(text("mode")).toBe("Mock");
    expect(screen.getByTestId("mode-mock")).toHaveAttribute("aria-pressed", "true");
    const real = screen.getByTestId("mode-real");
    expect(real).toHaveAttribute("aria-disabled", "true");
    const info = await h.lab.json("/api/info");
    expect(real).toHaveAttribute("title", info.realReason);
    // The reason is the locked Real control's own description (the shared control's title), not a loose sr-only line.
    expect(real).toHaveAccessibleDescription(info.realReason);
    expect(screen.queryByTestId("real-reason")).toBeNull();
    expect(info.realReason).toMatch(/PMF_LLM_GATEWAY_URL/);
    expect(info.realReason).toMatch(/PMF_LLM_VIRTUAL_KEY/);
  });

  it("the server's 409 for Real is shown as the server worded it (a stale page that still asks)", async () => {
    // a page that was told Real is available (the server still refuses it)
    const user = await h.mount({ overrides: { "/api/info": async (_init, _u, go) => { const r = await go(); return jsonResponse(200, { ...(await r.json()), realAvailable: true }); } } });
    const real = screen.getByTestId("mode-real");
    expect(real).toHaveAttribute("aria-disabled", "false");
    await user.click(real);
    const info = await h.lab.json("/api/info");
    await waitFor(() => expect(screen.getByTestId("mode-error-banner")).toHaveTextContent(info.realReason));
    expect(text("mode")).toBe("Mock");
    const posts = h.lab.calls.filter((c) => c.path === "/api/mode" && c.method === "POST");
    expect(posts.map((c) => c.body)).toEqual([{ source: "real" }]);
  });

  it("names a server that is down instead of a blank page, and offers a retry", async () => {
    await h.mount({ modal: true, overrides: { "/api/info": () => jsonResponse(502, { error: "bad_gateway", message: "The lab server did not answer." }) } }).catch(() => {});
    expect(await screen.findByTestId("load-error")).toHaveTextContent(/Could not load the lab/);
    expect(screen.getByTestId("retry")).toBeInTheDocument();
    expect(screen.queryByTestId("mode-modal")).toBeNull(); // the mode is not known (the load failed): no MOCK or REAL label is claimed
  });

  it("presenter mode shows the talk-track line for the page; P toggles and Escape leaves", async () => {
    const user = await h.mount();
    await user.click(screen.getByTestId("presenter"));
    expect(screen.getByTestId("presenter-say")).toHaveTextContent(/only claim taken from the 2026-11-21 release notes/);
    fireEvent.keyDown(window, { key: "Escape" });
    await waitFor(() => expect(screen.getByTestId("presenter")).toHaveAttribute("aria-pressed", "false"));
    fireEvent.keyDown(window, { key: "p" });
    expect(screen.getByTestId("presenter")).toHaveAttribute("aria-pressed", "true");
    await nav(user, "Diagram");
    expect(screen.getByTestId("presenter-say")).toHaveTextContent(/deterministic scenarios are simulated/);
  });

  it("the talk track dialog opens with every section, filled for the vertical", async () => {
    const user = await h.mount();
    await user.click(screen.getByTestId("talk-track-toggle"));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getAllByText((_, el) => el.tagName === "P" && el.textContent.includes(AIRLINE.name)).length).toBeGreaterThan(0);
    expect(dialog.textContent).toMatch(/The primary is down and the second model answers/);
    expect(dialog.textContent).not.toMatch(/\{\{/);
  });

  it("Reset clears the last run and says what it did", async () => {
    const user = await h.mount();
    await user.click(await screen.findByTestId("scenario-primary-down"));
    await screen.findByTestId("verdict");
    await user.click(screen.getByTestId("reset"));
    await waitFor(() => expect(screen.getByTestId("reset-note")).toHaveTextContent(/Reset: the key is back/));
    await screen.findByTestId("result-empty");
    expect(h.lab.calls.some((c) => c.path === "/api/reset" && c.method === "POST")).toBe(true);
  });

  it("every page has a first-level heading and the page's own intro line", async () => {
    const user = await h.mount();
    for (const p of PAGES) { await nav(user, p); expect(screen.getByTestId("head-intro").textContent.length, p).toBeGreaterThan(30); }
    expect(document.querySelectorAll("h1")).toHaveLength(1);
  });

});

// Final UI header (standard section 5): the shared TopMenu, one View menu for theme and text size, the tabs again in the phone sheet.
describe("final-UI header", () => {
  it("has no theme or text-size select of its own: the View menu holds both, and they work", async () => {
    const user = await h.mount();
    const header = document.querySelector("header");
    for (const id of ["mode-select", "theme-select", "font-select", "font-stepper"]) expect(screen.queryByTestId(id), id).toBeNull();
    // The only selects are the Vertical picker and its copy for the phone sheet.
    expect([...header.querySelectorAll("select")].map((e) => e.dataset.testid).sort()).toEqual(["sheet-vertical-select", "vertical-select"]);
    expect(screen.getByTestId("mode-seg")).toBeInTheDocument();
    expect(screen.queryByTestId("view-pop")).toBeNull();
    await user.click(screen.getByTestId("view-menu"));
    await user.click(screen.getByTestId("view-theme-dark"));
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(window.localStorage.getItem("pmf.theme")).toBe("dark");
    await user.click(screen.getByTestId("view-font-L"));
    expect(document.documentElement.style.getPropertyValue("--fs")).toBe("18px");
    await user.click(screen.getByTestId("view-theme-auto"));
    expect(document.documentElement.dataset.theme).toBeUndefined();
    await user.click(screen.getByTestId("view-font-M"));
  });

  it("names the presenter control Present", async () => {
    await h.mount();
    expect(screen.getByTestId("presenter")).toHaveTextContent("Present");
    expect(screen.getByTestId("presenter")).not.toHaveTextContent("Presenter");
  });

  it("the phone menu sheet carries every tab and the Vertical picker; picking a tab opens it and closes the sheet", async () => {
    const user = await h.mount();
    await user.click(screen.getByTestId("menu-button"));
    const sheet = screen.getByTestId("menu-sheet");
    for (const p of PAGES) expect(within(sheet).getByRole("link", { name: p })).toBeInTheDocument();
    const sections = within(sheet).getByRole("navigation", { name: "Menu sections" });
    for (const p of PAGES) expect(within(sections).getByRole("link", { name: p })).toBeInTheDocument();
    await user.selectOptions(within(sheet).getByTestId("sheet-vertical-select"), "finance");
    await waitFor(() => expect(screen.getByTestId("vertical-select")).toHaveValue("finance"));
    await user.click(within(screen.getByTestId("menu-sheet")).getByRole("link", { name: "Limits (UNVERIFIED)" }));
    expect(screen.queryByTestId("menu-sheet")).toBeNull();
    expect(window.location.hash).toBe("#limits");
    expect(await screen.findByTestId("limits-sourced")).toBeInTheDocument();
  });

  it("messages are shared notices: an error is the only alert, a reset note is a status (final UI standard 3.3)", async () => {
    const user = await h.mount({ overrides: { "/api/info": async (_init, _u, go) => { const r = await go(); return jsonResponse(200, { ...(await r.json()), realAvailable: true }); } } });
    await user.click(screen.getByTestId("mode-real"));
    const err = await screen.findByTestId("mode-error-banner");
    expect(err).toHaveClass("notice");
    expect(err).toHaveAttribute("data-tone", "error");
    expect(err).toHaveAttribute("role", "alert");
    await user.click(screen.getByTestId("reset"));
    await waitFor(() => expect(screen.getByTestId("reset-note")).toHaveTextContent(/Reset: the key is back/));
    const note = screen.getByTestId("reset-note");
    expect(note).toHaveClass("notice");
    expect(note).toHaveAttribute("data-tone", "info");
    expect(note).toHaveAttribute("role", "status");
    for (const a of document.querySelectorAll("main [role='alert']")) if (a.classList.contains("notice")) expect(a).toHaveAttribute("data-tone", "error");
  });
});
