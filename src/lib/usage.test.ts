import { describe, expect, it } from "vitest";
import fc from "fast-check";
import {
  addDays, byMonth, count, daysBetween, fold, modelName, money, monthsOf, periods, read, share, short, slotName, slotsOf, startingPeriod,
  CLIENTS, stackOf, ticks, toolsOf, view,
} from "./usage";
import type { Amount, ModelDay, Origin, Period, UsageData } from "./usage";

const day = fc.integer({ min: 0, max: 800 }).map((n) => addDays("2025-11-30", n));
const amount = fc.integer({ min: 0, max: 5_000_000 });
const days = fc.uniqueArray(fc.tuple(day, amount, amount, amount, amount), { selector: (entry) => entry[0], maxLength: 25 })
  .map((all) => all.map(([d, ...rest]) => [d, ...rest] as ModelDay));
const MODELS = [["claude", "claude-opus-5-5"], ["claude", "claude-fable-5"], ["codex", "gpt-5.5"], ["codex", "gpt-6.3-astra"], ["antigravity", "gemini-4-neon"], ["new tool", "new-1"]];
const usage = fc.tuple(fc.tuple(days, days, days, days, days, days), day).map(([lists, today]): UsageData => ({
  generatedAt: `${today}T12:00:00Z`,
  byModelDaily: MODELS.map(([client, model], i) => ({ client, model, days: lists[i] })),
}));
const stretch = fc.tuple(day, fc.integer({ min: 0, max: 400 })).map(([from, n]): Period => ({ id: "x", label: "x", from, to: addDays(from, n) }));
const ORIGINS: Origin[] = ["all", "human", "automated"];
const sum = (amounts: Amount[]) => amounts.reduce((a, b) => ({ cost: a.cost + b.cost, tokens: a.tokens + b.tokens }), { cost: 0, tokens: 0 });

describe("the slots of a period", () => {
  it("hold every day once, in order, and only week slots begin on a Monday", () => {
    fc.assert(fc.property(stretch, ({ from, to }) => {
      const { by, slots } = slotsOf(from, to);
      expect(slots[0].from).toBe(from);
      expect(slots[slots.length - 1].to).toBe(to);
      slots.forEach((slot, i) => {
        if (i) expect(slot.from).toBe(addDays(slots[i - 1].to, 1));
        if (i && by === "week") expect(new Date(slot.from).getUTCDay()).toBe(1);
        expect(daysBetween(slot.from, slot.to)).toBeLessThanOrEqual(by === "week" ? 7 : 1);
      });
    }));
  });
  it("name every month of the axis once", () => {
    fc.assert(fc.property(stretch, ({ from, to }) => {
      const names = monthsOf(slotsOf(from, to).slots).map((one) => one.month);
      expect(names).toEqual([...new Set(names)].sort());
      expect(names[names.length - 1]).toBe(to.slice(0, 7));
    }));
  });
});

describe("the figure", () => {
  it("is the sum of its model rows, in every slot and in all", () => {
    fc.assert(fc.property(usage, stretch, fc.constantFrom(...ORIGINS), (data, period, origin) => {
      const shown = view(data, period, origin);
      shown.slots.forEach((_, i) => {
        expect(sum(shown.rows.map((row) => row.slots[i]))).toEqual(stackOf(shown, i));
      });
      for (const row of shown.rows) {
        expect(sum(row.slots)).toEqual({ cost: row.cost, tokens: row.tokens });
        expect(row.slots[row.first].tokens).toBeGreaterThan(0);
        expect(row.slots[row.last].tokens).toBeGreaterThan(0);
        expect(row.days).toBeLessThanOrEqual(daysBetween(shown.slots[row.first].from, shown.slots[row.last].to));
      }
      expect(sum(shown.rows)).toEqual(shown.total);
      expect(sum(Object.values(shown.byClient))).toEqual(shown.total);
      expect(toolsOf(shown)).toEqual(CLIENTS.filter((client) => shown.rows.some((row) => row.client === client)));
      for (const month of byMonth(data, period, origin)) expect(sum(Object.values(month.byClient))).toEqual(month.total);
      expect(sum(byMonth(data, period, origin).map((month) => month.total)).tokens).toBe(shown.total.tokens);
    }));
  });
  it("splits into the sessions I started and the automated ones", () => {
    fc.assert(fc.property(usage, stretch, (data, period) => {
      const [all, human, automated] = ORIGINS.map((origin) => view(data, period, origin));
      expect(human.total.tokens + automated.total.tokens).toBe(all.total.tokens);
      expect(all.byOrigin.human.tokens).toBe(human.total.tokens);
      expect(all.byOrigin.automated.tokens).toBe(automated.total.tokens);
    }));
  });
  it("counts each day in exactly one of two neighboring periods", () => {
    fc.assert(fc.property(usage, stretch, fc.integer({ min: 0, max: 400 }), (data, period, n) => {
      const cut = addDays(period.from, Math.min(n, daysBetween(period.from, period.to) - 1));
      const parts = [{ ...period, to: cut }, { ...period, from: addDays(cut, 1) }].filter((part) => part.from <= part.to);
      expect(sum(parts.map((part) => view(data, part, "all").total)).tokens).toBe(view(data, period, "all").total.tokens);
    }));
  });
  it("keeps every model in the shown rows or among the others", () => {
    fc.assert(fc.property(usage, stretch, (data, period) => {
      const shown = view(data, period, "all");
      const { shown: large, others } = fold(shown, "tokens");
      expect([...large, ...others].map((row) => row.key).sort()).toEqual(shown.rows.map((row) => row.key).sort());
      expect(others.length).not.toBe(1);
    }));
  });
});

const known = (first: string, now: string): UsageData => ({
  generatedAt: `${now}T10:00:00Z`,
  byModelDaily: [{ client: "claude", model: "claude-opus-5-6", days: [[first, 1, 1, 0, 0], [now, 1, 1, 0, 0]] }],
});

it("leaves out what is damaged or hasn't happened yet, and nothing else", () => {
  fc.assert(fc.property(usage, (data) => {
    const today = data.generatedAt.slice(0, 10);
    const bad = ["x", null, [1, 2], ["2026-13-45", 1, 1, 1, 1], {}, ["2026-02-29", 1, 1, 1, 1], ["2026-01-01", 1, 1, 1], ["2026-01-01", -5, 1, 1, 1], ["2026-01-01", NaN, 1, 1, 1]];
    const damaged = [...data.byModelDaily.map((row) => ({ ...row, days: [...row.days, ...bad] })), null, "x", { client: "codex", model: "none" }];
    const clean = read({ ...data, byModelDaily: damaged })!;
    expect(clean.byModelDaily.filter((row) => row.model !== "none")).toEqual(
      data.byModelDaily.map((row) => ({ ...row, days: row.days.filter(([day]) => day <= today) })));
    for (const period of periods(clean)) expect(daysBetween(period.from, period.to)).toBeGreaterThan(0);
  }));
  for (const wrong of [null, "x", [], {}, { generatedAt: "yesterday", byModelDaily: [] }, { generatedAt: "2026-12-28T10:00:00Z" }]) expect(read(wrong)).toBeNull();
});

it("knows the one bar that is still growing: the slot that today falls in", () => {
  fc.assert(fc.property(usage, stretch, fc.constantFrom(...ORIGINS), (data, period, origin) => {
    const today = data.generatedAt.slice(0, 10);
    const { slots, growing } = view(data, period, origin);
    slots.forEach((slot, i) => expect(slot.from <= today && today <= slot.to).toBe(i === growing));
    expect(growing === null).toBe(today < period.from || today > period.to);
  }));
});

describe("the periods", () => {
  it("offer the whole calendar year, and no year that the log only knows the end of", () => {
    const all = periods(known("2025-11-30", "2026-12-28"));
    expect(all.map((period) => period.label)).toEqual(["2026", "90 days", "30 days", "7 days", "All time"]);
    expect(all[0]).toMatchObject({ from: "2026-01-01", to: "2026-12-31" });
    expect(all[3]).toMatchObject({ from: "2026-12-22", to: "2026-12-28" });
    expect(all[4]).toMatchObject({ from: "2025-11-30", to: "2026-12-28" });
  });
  it("keep 2026 when 2027 begins, and open with it until March", () => {
    const january = periods(known("2025-11-30", "2027-01-04"));
    expect(january.map((period) => period.id).slice(0, 2)).toEqual(["2027", "2026"]);
    expect(startingPeriod(january, null, "2027-01-04")).toBe("2026");
    expect(startingPeriod(january, "2027", "2027-01-04")).toBe("2027");
    expect(startingPeriod(january, "1999", "2027-01-04")).toBe("2026");
    expect(startingPeriod(january, null, "2027-03-01")).toBe("2027");
  });
  it("open with everything if no year is complete", () => {
    const all = periods(known("2026-05-09", "2026-12-28"));
    expect(startingPeriod(all, null, "2026-12-28")).toBe("all");
  });
});

it("names models as their makers do", () => {
  expect([
    "claude-opus-4-5-20251101", "claude-fable-5", "claude-opus-5-6", "claude-opus-5-5-fast", "gpt-5.6-sol", "gpt-5.4-mini",
    "gpt-5.1-codex-max", "gpt-5", "codex-auto-review", "(unknown)", "gemini-4-neon",
  ].map(modelName)).toEqual([
    "Opus 4.5", "Fable 5", "Opus 5.6", "Opus 5.5 fast", "GPT-5.6 Sol", "GPT-5.4 mini", "GPT-5.1 Codex Max", "GPT-5",
    "codex-auto-review", "Model not recorded", "Gemini 4 Neon",
  ]);
});

it("writes numbers that don't jump at a boundary", () => {
  expect([999_499, 999_500, 1_234_567, 68_953.4, 0.4, 0].map(money)).toEqual(["$999,499", "$1.00 million", "$1.23 million", "$68,953", "under $1", "$0"]);
  expect([2.0701e12, 9.996e11, 105.4e9, 45.23e9, 999, 0].map(count)).toEqual(["2.07 trillion", "1.00 trillion", "105 billion", "45.2 billion", "999", "0"]);
  expect([1_269_567, 99_960, 9_960, 999.6, 54, 0.2].map((n) => short(n, "cost"))).toEqual(["$1.3M", "$100K", "$10K", "$1.0K", "$54", "<$1"]);
  expect([share(1, 3), share(1, 1000), share(0, 0)]).toEqual(["33%", "under 1%", "0%"]);
});

it("names slots by day or by week", () => {
  expect(slotName({ from: "2026-12-19", to: "2026-12-19" })).toBe("Sat, Dec 19");
  expect(slotName({ from: "2026-12-14", to: "2026-12-20" })).toBe("Dec 14 to 20");
  expect(slotName({ from: "2026-11-30", to: "2026-12-06" })).toBe("Nov 30 to Dec 6");
});

it("puts the axis at or above every bar, with a few round marks", () => {
  fc.assert(fc.property(fc.double({ min: 0.01, max: 1e13, noNaN: true }), (max) => {
    const marks = ticks(max);
    expect(marks[0]).toBe(0);
    expect(marks[marks.length - 1]).toBeGreaterThanOrEqual(max * (1 - 1e-6));
    expect(marks.length).toBeLessThanOrEqual(5);
  }));
});
