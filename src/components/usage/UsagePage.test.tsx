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
  leaderboards: { tokscale: { url: "https://tokscale.ai/u/MaxGhenis", users: 2790, rank: { allTime: 8 }, asOf: "2026-12-28" } },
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

// The reader's clock. Only the clock is held: timers run as usual.
const clock = (now: string) => vi.useFakeTimers({ toFake: ["Date"], now: Date.parse(now) });

beforeEach(() => {
  clock("2026-12-28T10:05:00Z");
  window.history.replaceState(null, "", "/usage");
  box = document.body.appendChild(document.createElement("div"));
  root = createRoot(box);
});
afterEach(() => {
  act(() => root.unmount());
  box.remove();
  vi.unstubAllGlobals();
  vi.useRealTimers();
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

it("names every tool that did something, unknown ones together, and says where a Claude model ran", async () => {
  const more = { ...DATA, byModelDaily: [...DATA.byModelDaily,
    { client: "antigravity", model: "gemini-4-neon", days: [["2026-12-22", 2e10, 50_000, 0, 0]] },
    { client: "antigravity", model: "claude-opus-5-6", days: [["2026-12-23", 1e9, 20, 0, 0]] },
    { client: "something else", model: "x", days: [["2026-12-23", 1e12, 500_000, 0, 0]] }] };
  await show(async () => ({ ok: true, json: async () => more }));
  expect(box.querySelector("h1")!.textContent).toBe("In 2026 so far, Claude Code, Codex, Antigravity, and other tools worked through 6.02 trillion tokens for me.");
  expect([...box.querySelectorAll(".u-key")].map((key) => key.textContent)).toEqual(["Claude Code59%", "Codex15%", "Antigravity2%", "Other tools24%"]);
  await click("7 days");
  await click("2 more models");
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
  expect(slider.getAttribute("aria-valuetext")).toBe("Dec 28 to 31 so far: $500, 1.00 billion tokens. By list price: Claude Code 100%, Codex 0%");
  expect(cells()).toEqual(["$500", "1.0B"]);
  await press("ArrowLeft");
  expect(cells()).toEqual(["$1.2M", "4.0T"]);
  await press("Escape");
  expect(cells()).toEqual(["$1.5M", "5.0T"]);
});

it("draws only the week that isn't over in a lighter color, and says so", async () => {
  await loaded();
  expect(box.querySelectorAll(".u-total .u-growing")).toHaveLength(1);
  expect(box.querySelectorAll(".u-model .u-growing")).toHaveLength(0);
  expect(box.querySelector(".u-note")!.textContent).toBe("This week so far");
  await click("7 days");
  expect(box.querySelector(".u-note")!.textContent).toBe("Mon, Dec 28 so far");
});

it("draws a year that is over in full color", async () => {
  clock("2027-01-04T10:05:00Z");
  await show(async () => ({ ok: true, json: async () => ({ ...DATA, generatedAt: "2027-01-04T10:00:00Z" }) }));
  expect(button("2026").getAttribute("aria-pressed")).toBe("true");
  expect(box.querySelectorAll(".u-growing")).toHaveLength(0);
  expect(box.querySelector(".u-note")).toBeNull();
});

const at = (generatedAt: string, more: object = {}, read = generatedAt) => {
  clock(read);
  return async () => ({ ok: true, json: async () => ({ ...DATA, generatedAt, ...more }) });
};
const slider = () => box.querySelector<HTMLElement>("[role=slider]")!;

it("doesn't take the last evening's numbers for today's, this week's or this year's", async () => {
  const late = { byModelDaily: [...DATA.byModelDaily, { client: "codex", model: "gpt-6.3-astra", days: [["2026-12-31", 1e9, 700, 0, 0]] }] };
  const first = () => box.querySelector("h1")!.textContent!.split(", Claude")[0];
  await show(at("2026-12-31T23:40:00Z", late));
  expect(first()).toBe("In 2026 so far");
  expect(box.querySelector(".u-note")!.textContent).toBe("This week so far");
  act(() => root.render(null));
  await show(at("2026-12-31T23:40:00Z", late, "2027-01-01T00:05:00Z"));
  expect(first()).toBe("In 2026, as of December 31");
  expect(box.querySelector(".u-note")!.textContent).toBe("Dec 28 to 31, incomplete");
  await click("7 days");
  expect(box.querySelector(".u-note")!.textContent).toBe("Thu, Dec 31, incomplete");
  expect(first()).toBe("In the 7 days to December 31");
  expect(box.querySelector(".u-axis > .u-name")!.textContent).toBe("7 days to December 31");
  await act(async () => { slider().dispatchEvent(new KeyboardEvent("keydown", { key: "End", bubbles: true })); });
  expect(slider().getAttribute("aria-valuetext")).toMatch(/^Thu, Dec 31, incomplete: \$700/);
  await click("All time");
  expect(first()).toBe("Since November 30, 2025");
});

it("shows a rank only while it is current", async () => {
  const rank = (asOf: unknown) => ({ leaderboards: { tokscale: { url: "https://tokscale.ai/u/MaxGhenis", users: 252, rank: { allTime: 8 }, asOf } } });
  for (const [asOf, shown, read] of [
    ["2026-12-28", true], ["2026-12-27", true], ["2026-05-31", false], [null, false], ["2026-12-28", false, "2027-01-06T10:00:00Z"],
  ] as const) {
    await show(at("2026-12-28T10:00:00Z", rank(asOf), read));
    expect(text().includes("8th of 252 all-time")).toBe(shown);
    expect(text()).toContain("Tokscale");
    act(() => root.render(null));
  }
});

it("moves one day at a time from the last day with use", async () => {
  await show(at("2026-12-30T10:00:00Z"));
  await click("7 days");
  const press = (key: string) => act(async () => { slider().dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true })); });
  const start = Number(slider().getAttribute("aria-valuenow"));
  await press("ArrowRight");
  expect(Number(slider().getAttribute("aria-valuenow"))).toBe(start + 1);
  await press("Escape");
  await press("ArrowLeft");
  expect(Number(slider().getAttribute("aria-valuenow"))).toBe(start);
});

it("can't pick a week that hasn't come yet", async () => {
  await show(at("2026-12-10T10:00:00Z"));
  const last = slider().getAttribute("aria-valuemax");
  for (const key of ["End", "ArrowRight", "ArrowRight"]) {
    await act(async () => { slider().dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true })); });
  }
  expect(slider().getAttribute("aria-valuenow")).toBe(last);
  expect(slider().getAttribute("aria-valuetext")).toMatch(/^Dec 7 to 13 so far/);
});

it("picks a week by a tap, but not by a scroll or by the button for the other models", async () => {
  const models = [1, 2, 3].map((n) => ({ client: "codex", model: `gpt-5.${n}`, days: [["2026-02-02", 1, 0.01, 0, 0]] }));
  await show(at("2026-12-28T10:00:00Z", { byModelDaily: [...DATA.byModelDaily, ...models] }));
  const plot = box.querySelector<HTMLElement>(".u-band > div")!;
  plot.getBoundingClientRect = () => ({ left: 0, width: 530 }) as DOMRect;   // 53 weeks, ten pixels each
  const point = (target: Element, type: string, x: number, y = 0) => act(async () => {
    target.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 1, isPrimary: true, pointerType: "touch", clientX: x, clientY: y }));
  });
  const shown = () => box.querySelector(".u-axis > .u-name")!.textContent;
  const row = box.querySelector(".u-model")!;
  await point(row, "pointerdown", 515); await point(row, "pointerup", 515, 80);
  expect(shown()).toBe("2026");
  await point(row, "pointerdown", 515); await point(row, "pointercancel", 515); await point(row, "pointerup", 515);
  expect(shown()).toBe("2026");
  const more = box.querySelector<HTMLButtonElement>(".u-rest button")!;
  await point(more, "pointerdown", 515); await point(more, "pointerup", 515);
  expect(shown()).toBe("2026");
  await point(row, "pointerdown", 515); await point(row, "pointerup", 517, 3);
  expect(shown()).toBe("Dec 21 to 27");
  await point(row, "pointerdown", 515); await point(row, "pointerup", 515);
  expect(shown()).toBe("2026");
});

it("keeps the focus on the button that shows and hides the other models", async () => {
  const models = [1, 2, 3].map((n) => ({ client: "codex", model: `gpt-5.${n}`, days: [["2026-02-02", 1, 0.01, 0, 0]] }));
  await show(at("2026-12-28T10:00:00Z", { byModelDaily: [...DATA.byModelDaily, ...models] }));
  button("3 more models").focus();
  await click("3 more models");
  expect(document.activeElement).toBe(button("Show fewer models"));
  expect(document.activeElement!.getAttribute("aria-expanded")).toBe("true");
  await click("Show fewer models");
  expect(document.activeElement).toBe(button("3 more models"));
});

it("compares with what I pay only if there is a price", async () => {
  await show(at("2027-01-01T10:00:00Z"));
  await click("2027");
  expect(text()).toContain("No usage in this period.");
  expect(text()).not.toContain("a fraction of");
  await click("2026");
  expect(text()).toContain("I pay a fraction of that");
});

it("goes on counting the minutes while the numbers don't load", async () => {
  vi.useFakeTimers({ now: Date.parse("2026-12-28T10:05:00Z") });
  try {
    await loaded();
    expect(text()).toContain("Updated 5 minutes ago");
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("offline"); }));
    await act(async () => { await vi.advanceTimersByTimeAsync(20 * 60_000); });
    expect(text()).toContain("Updated 25 minutes ago");
  } finally {
    vi.useRealTimers();
  }
});

it("survives a file with damaged or missing parts", async () => {
  for (const unpriced of ["codex-auto-review", [null, 1, "x"], {}]) {
    await show(at("2026-12-28T10:00:00Z", { pricing: { unpriced }, leaderboards: { tokscale: "x" } }));
    expect(box.querySelector("h1")!.textContent).toContain("5.00 trillion");
    act(() => root.render(null));
  }
  await show(at("2026-12-28T10:00:00Z", { byModelDaily: [] }));
  expect(text()).toBe("No usage yet.");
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
