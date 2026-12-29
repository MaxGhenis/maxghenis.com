import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import UsagePage from "./UsagePage";
import type { UsageData } from "../../lib/usage";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// Made-up usage: a little in 2025, two models in 2026, one of them partly automated.
const DATA: UsageData = {
  generatedAt: "2026-12-28T10:00:00Z",
  byModelDaily: [
    { client: "claude", model: "claude-opus-5-6", days: [["2026-12-21", 3e12, 900_000, 1e12, 300_000], ["2026-12-28", 1e9, 500, 0, 0]] },
    { client: "codex", model: "gpt-5.5", days: [["2025-11-30", 5e9, 1000, 0, 0], ["2026-05-04", 1e12, 300_000, 0, 0]] },
  ],
  pricing: { unpriced: [{ client: "codex", model: "codex-auto-review", tokens: 5 }] },
  leaderboards: { tokscale: { url: "https://tokscale.ai/u/MaxGhenis", users: 2790, rank: { allTime: 8 } } },
};

let root: Root;
let box: HTMLDivElement;
const text = () => box.textContent ?? "";
const button = (name: string) => [...box.querySelectorAll("button")].find((one) => one.textContent === name)!;
const click = (name: string) => act(async () => button(name).click());
const show = async (answer: () => Promise<unknown>) => {
  vi.stubGlobal("fetch", vi.fn(answer));
  await act(async () => root.render(createElement(UsagePage)));
};
const loaded = () => show(async () => ({ ok: true, json: async () => DATA }));

beforeEach(() => {
  window.history.replaceState(null, "", "/usage");
  box = document.body.appendChild(document.createElement("div"));
  root = createRoot(box);
});
afterEach(() => {
  act(() => root.unmount());
  box.remove();
  vi.unstubAllGlobals();
});

it("opens with the calendar year, without the days before it", async () => {
  await loaded();
  expect(box.querySelector("h1")!.textContent).toBe("In 2026 so far, Claude Code and Codex worked through 5.00 trillion tokens for me.");
  expect(text()).toContain("At list prices that comes to $1.50 million.");
  expect(button("2026").getAttribute("aria-pressed")).toBe("true");
});

it("lets one choice of period change the sentence, the figure and the address", async () => {
  await loaded();
  await click("7 days");
  expect(box.querySelector("h1")!.textContent).toBe("In the last 7 days, Claude Code worked through 1.00 billion tokens for me.");
  expect(box.querySelectorAll(".u-model")).toHaveLength(1);
  expect(window.location.search).toBe("?period=7d");
  await click("All time");
  expect(box.querySelector("h1")!.textContent).toMatch(/^Since November 30, 2025, /);
});

it("opens the period that the address names", async () => {
  window.history.replaceState(null, "", "/usage?period=30d");
  await loaded();
  expect(button("30 days").getAttribute("aria-pressed")).toBe("true");
});

it("says whose work the numbers are when the sessions are narrowed down", async () => {
  await loaded();
  await click("Automated");
  expect(box.querySelector("h1")!.textContent).toBe("In 2026 so far, my automated Claude Code jobs worked through 1.00 trillion tokens.");
  expect(text()).toContain("$300,000");
  expect(text()).not.toContain("GPT-5.5");
});

it("names Antigravity once it did something, and says where a Claude model ran", async () => {
  const more = { ...DATA, byModelDaily: [...DATA.byModelDaily,
    { client: "antigravity", model: "gemini-4-neon", days: [["2026-12-22", 2e10, 5000, 0, 0]] },
    { client: "antigravity", model: "claude-opus-5-6", days: [["2026-12-23", 1e9, 20, 0, 0]] },
    { client: "something else", model: "x", days: [["2026-12-23", 9e15, 9e9, 0, 0]] }] };
  await show(async () => ({ ok: true, json: async () => more }));
  expect(box.querySelector("h1")!.textContent).toBe("In 2026 so far, Claude Code, Codex, and Antigravity worked through 5.02 trillion tokens for me.");
  expect([...box.querySelectorAll(".u-key")].map((key) => key.textContent)).toEqual(["Claude Code80%", "Codex20%", "Antigravity<1%"]);
  await click("7 days");
  expect([...box.querySelectorAll(".u-model .u-name")].map((name) => name.textContent)).toContain("Gemini 4 Neon");
  expect([...box.querySelectorAll(".u-model .u-name")].map((name) => name.textContent)).toContain("Opus 5.6 in Antigravity");
});

it("lists the models in the order of their first use", async () => {
  await loaded();
  expect([...box.querySelectorAll(".u-model .u-name")].map((name) => name.textContent)).toEqual(["GPT-5.5", "Opus 5.6"]);
});

it("shows one week with the arrow keys, and the whole period again after Escape", async () => {
  await loaded();
  const slider = box.querySelector<HTMLElement>("[role=slider]")!;
  const press = (key: string) => act(async () => { slider.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true })); });
  const cells = () => [...box.querySelectorAll(".u-total > .u-num")].map((cell) => cell.textContent);
  expect(cells()).toEqual(["$1.5M", "5.0T"]);
  await press("ArrowLeft");
  expect(slider.getAttribute("aria-valuetext")).toBe("Dec 28 to 31: $500, 1.00 billion tokens");
  expect(cells()).toEqual(["$500", "1.0B"]);
  await press("ArrowLeft");
  expect(cells()).toEqual(["$1.2M", "4.0T"]);
  await press("Escape");
  expect(cells()).toEqual(["$1.5M", "5.0T"]);
});

it("says so when the numbers don't load", async () => {
  await show(async () => ({ ok: false, status: 404 }));
  expect(text()).toContain("didn't load");
});

it("keeps the last numbers when a later refresh fails", async () => {
  vi.useFakeTimers();
  try {
    await loaded();
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("offline"); }));
    await act(async () => { await vi.advanceTimersByTimeAsync(6 * 60_000); });
    expect(fetch).toHaveBeenCalled();
    expect(text()).toContain("5.00 trillion");
  } finally {
    vi.useRealTimers();
  }
});
