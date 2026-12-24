import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import UsageDashboard, { axisTicks } from "./UsageDashboard";

const MAXIMUMS = [0, 1, 2, 3, 4, 5, 1000];

describe("axisTicks", () => {
  it.each(MAXIMUMS)("covers a maximum of %d in whole steps", (max) => {
    const ticks = axisTicks(max);
    expect(ticks[0]).toBe(0);
    expect(ticks.at(-1)).toBeGreaterThanOrEqual(Math.max(max, 1));
    expect(ticks.every(Number.isInteger)).toBe(true);
    expect(new Set(ticks).size).toBe(ticks.length);
  });

  it("keeps the ticks of charts with a maximum of 5 or more", () => {
    expect(axisTicks(5)).toEqual([0, 1, 2, 3, 4, 5]);
    expect(axisTicks(7)).toEqual([0, 2, 4, 6, 8]);
    expect(axisTicks(1000)).toEqual([0, 200, 400, 600, 800, 1000]);
  });
});

describe("chart axis labels", () => {
  let container: HTMLElement;
  let root: Root;

  beforeEach(() => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    container = document.body.appendChild(document.createElement("div"));
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  });

  it.each(MAXIMUMS)("differ from their neighbours at a maximum of %d", async (max) => {
    const bucket = (n: number) => ({ tokens: n, cost: n, msgs: n, prompts: n });
    const set = (n: number) => ({
      claude: bucket(n),
      codex: bucket(0),
      other: bucket(0),
    });
    const window = { ...set(max), total: bucket(max) };
    const windows = { human: window, automated: window, all: window };
    const data = {
      generatedAt: "2026-01-01T00:00:00Z",
      dateRange: { start: "2026-01-01", end: "2026-01-01" },
      daily: [{ date: "2026-01-01", human: set(max), automated: set(0) }],
      summary: { week: windows, month: windows, lifetime: windows },
      byModel: [],
      leaderboards: {},
    };
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, json: async () => data })));
    await act(async () => root.render(<UsageDashboard />));

    const labels = [
      ...container.querySelectorAll('.chart-container svg text[text-anchor="end"]'),
    ].map((el) => el.textContent);
    expect(labels.length).toBeGreaterThan(1);
    labels.slice(1).forEach((label, i) => expect(label).not.toBe(labels[i]));
  });
});
