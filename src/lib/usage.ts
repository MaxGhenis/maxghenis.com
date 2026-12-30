/**
 * What maxghenis.com/usage shows, worked out from usage.json (MaxGhenis/usage-data).
 *
 * Everything on the page comes from one list, byModelDaily: what each model did on each day. The chart is the sum of
 * the model rows under it, and every period, a calendar year included, is a stretch of the same days. Days are UTC.
 */

/** [day, tokens and dollars of the sessions I started, tokens and dollars of automated work] */
export type ModelDay = [day: string, humanTokens: number, humanCost: number, autoTokens: number, autoCost: number];
export type ModelDays = { client: string; model: string; days: ModelDay[] };
export type UsageData = {
  generatedAt: string;
  byModelDaily: ModelDays[];
  pricing?: { unpriced?: { client: string; model: string; tokens: number }[] };
  leaderboards?: {
    tokscale?: { url: string; asOf?: string | null; users?: number; rank?: { week?: number; month?: number; allTime?: number } };
    straude?: { url: string };
  };
};

export type Origin = "all" | "human" | "automated";
export type Measure = "cost" | "tokens";
export type Amount = { cost: number; tokens: number };
/** The tools, in the order of the chart's layers, from the bottom up. "other" holds any that the data names later. */
export const CLIENTS = ["claude", "codex", "antigravity", "other"] as const;
export type Client = (typeof CLIENTS)[number];
export type Period = { id: string; label: string; from: string; to: string };
/** One bar: a day, or a week that the period may cut short. */
export type Slot = { from: string; to: string };
export type Row = Amount & {
  key: string;
  name: string;
  client: Client;
  first: number;
  last: number;
  /** From the first to the last day of use in this period. */
  days: number;
  slots: Amount[];
};
export type View = {
  period: Period;
  by: "day" | "week";
  slots: Slot[];
  /** The slot that the data ends in and that isn't over yet, so its bar is still growing. */
  growing: number | null;
  /** Models in the order I first used them. */
  rows: Row[];
  total: Amount;
  bySlot: Record<Client, Amount[]>;
  byClient: Record<Client, Amount>;
  byOrigin: { human: Amount; automated: Amount };
  days: number;
  activeDays: number;
  busiest: { day: string; cost: number } | null;
};

const DAY = 86_400_000;
const time = (day: string) => Date.parse(`${day}T00:00:00Z`);
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);
export const addDays = (day: string, n: number) => iso(time(day) + n * DAY);
export const daysBetween = (from: string, to: string) => Math.round((time(to) - time(from)) / DAY) + 1;
const nothing = (): Amount => ({ cost: 0, tokens: 0 });
const add = (into: Amount, tokens: number, cost: number) => {
  into.tokens += tokens;
  into.cost += cost;
};
const clientOf = (name: string): Client => CLIENTS.find((client) => client === name) ?? "other";
const perClient = <T>(make: () => T) => Object.fromEntries(CLIENTS.map((client) => [client, make()])) as Record<Client, T>;

/** Also false for February 30, which Date.parse takes for a day in March. */
const isDay = (text: unknown): text is string =>
  typeof text === "string" && /^\d{4}-\d\d-\d\d$/.test(text) && !Number.isNaN(time(text)) && iso(time(text)) === text;
const isAmount = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n) && n >= 0;
const listOf = (value: unknown): any[] => (Array.isArray(value) ? value.filter((one) => one && typeof one === "object") : []);

/**
 * usage.json as the page uses it, or null if it isn't that file. What is damaged is left out, so one bad entry can't
 * take the page down, and so is a day after the file was made: nothing can have happened there yet.
 */
export function read(raw: any): UsageData | null {
  if (typeof raw?.generatedAt !== "string" || !isDay(raw.generatedAt.slice(0, 10)) || !Array.isArray(raw.byModelDaily)) return null;
  const today = raw.generatedAt.slice(0, 10);
  const board = raw.leaderboards?.tokscale;
  return {
    generatedAt: raw.generatedAt,
    byModelDaily: listOf(raw.byModelDaily)
      .filter((row) => typeof row.client === "string" && typeof row.model === "string")
      .map(({ client, model, days }) => ({
        client, model, days: listOf(days).filter((entry): entry is ModelDay => {
          if (!Array.isArray(entry)) return false;
          const [day, ...amounts] = entry;
          return isDay(day) && day <= today && amounts.length === 4 && amounts.every(isAmount);
        }),
      })),
    pricing: { unpriced: listOf(raw.pricing?.unpriced).filter((one) => typeof one.model === "string") },
    // When the leaderboard doesn't answer, the file holds an old rank with its old date. That one isn't shown.
    leaderboards: typeof board?.url === "string" && board.url.startsWith("https://")
      ? { tokscale: isDay(board.asOf) && board.asOf >= addDays(today, -2) ? board : { url: board.url } }
      : undefined,
  };
}

/** The first and the last day with any use. */
export function span(data: UsageData): { first: string; last: string } | null {
  let first = "";
  let last = "";
  for (const { days } of data.byModelDaily) {
    for (const [day] of days) {
      if (!first || day < first) first = day;
      if (day > last) last = day;
    }
  }
  return first ? { first, last } : null;
}

/**
 * Calendar years, newest first, then stretches that end today, then everything.
 * A year appears once the log covers it from its first week, so a year known only from its last days doesn't pass for a whole one.
 */
export function periods(data: UsageData): Period[] {
  const known = span(data);
  if (!known) return [];
  const end = data.generatedAt.slice(0, 10);
  const years: Period[] = [];
  for (let year = Number(end.slice(0, 4)); known.first <= `${year}-01-07`; year--) {
    years.push({ id: String(year), label: String(year), from: `${year}-01-01`, to: `${year}-12-31` });
  }
  const recent = [90, 30, 7].map((n) => ({ id: `${n}d`, label: `${n} days`, from: addDays(end, 1 - n), to: end }));
  return [...years, ...recent, { id: "all", label: "All time", from: known.first, to: end }];
}

/** The period in the address if it is one of these, else the current year; until March that is the year before, if there is one. */
export function startingPeriod(all: Period[], wanted: string | null, today: string): string {
  if (all.some((period) => period.id === wanted)) return wanted as string;
  const years = all.filter((period) => /^\d{4}$/.test(period.id));
  const current = years.find((period) => period.id === today.slice(0, 4));
  const before = years.find((period) => period.id < today.slice(0, 4));
  if (current && before && today < `${current.id}-03-01`) return before.id;
  return (current ?? years[0])?.id ?? "all";
}

/** Bars for a period: days up to a hundred of them, weeks from Monday to Sunday beyond. */
export function slotsOf(from: string, to: string): { by: "day" | "week"; slots: Slot[] } {
  const n = daysBetween(from, to);
  if (n <= 100) {
    return { by: "day", slots: Array.from({ length: n }, (_, i) => ({ from: addDays(from, i), to: addDays(from, i) })) };
  }
  const slots: Slot[] = [];
  for (let start = from; start <= to; ) {
    const weekday = (new Date(time(start)).getUTCDay() + 6) % 7;
    const sunday = addDays(start, 6 - weekday);
    slots.push({ from: start, to: sunday < to ? sunday : to });
    start = addDays(sunday, 1);
  }
  return { by: "week", slots };
}

const FAMILIES: Record<string, string> = { mini: "mini", nano: "nano", fast: "fast" };
const capital = (word: string) => FAMILIES[word] ?? word.charAt(0).toUpperCase() + word.slice(1);

/** "claude-opus-4-5-20251101" is Opus 4.5, "gpt-5.6-sol" is GPT-5.6 Sol, "gemini-4-neon" is Gemini 4 Neon. */
export function modelName(id: string): string {
  const parts = id.replace(/-\d{8}$/, "").split("-");
  if (parts[0] === "claude" && parts.length > 2) {
    const version = parts.slice(2).filter((part) => /^\d+$/.test(part)).join(".");
    const rest = parts.slice(2).filter((part) => !/^\d+$/.test(part)).map(capital);
    return [capital(parts[1]), version, ...rest].filter(Boolean).join(" ");
  }
  if (parts[0] === "gpt" && parts.length > 1) return [`GPT-${parts[1]}`, ...parts.slice(2).map(capital)].join(" ");
  if (parts[0] === "gemini") return parts.map(capital).join(" ");
  return id === "(unknown)" ? "Model not recorded" : id;
}

export function view(data: UsageData, period: Period, origin: Origin): View {
  const { by, slots } = slotsOf(period.from, period.to);
  const slotOf = new Map<string, number>();
  slots.forEach((slot, i) => {
    for (let day = slot.from; day <= slot.to; day = addDays(day, 1)) slotOf.set(day, i);
  });
  const empty = () => slots.map(nothing);
  const bySlot = perClient(empty);
  const byClient = perClient(nothing);
  const byOrigin = { human: nothing(), automated: nothing() };
  const total = nothing();
  const perDay = new Map<string, number>();
  const active = new Set<string>();
  const rows: (Row & { since: string })[] = [];

  for (const { client: tool, model, days } of data.byModelDaily) {
    const client = clientOf(tool);
    const row = {
      // Antigravity runs Claude models too. Those rows say where, because Claude Code has the same names.
      key: `${tool}/${model}`, name: modelName(model) + (client === "antigravity" && model.startsWith("claude-") ? " in Antigravity" : ""), client,
      ...nothing(), first: -1, last: -1, days: 0, slots: empty(), since: "",
    };
    let from = "";
    let to = "";
    for (const [day, humanTokens, humanCost, autoTokens, autoCost] of days) {
      if (humanTokens + autoTokens > 0 && (!row.since || day < row.since)) row.since = day;
      const i = slotOf.get(day);
      if (i === undefined) continue;
      add(byOrigin.human, humanTokens, humanCost);
      add(byOrigin.automated, autoTokens, autoCost);
      const tokens = (origin === "automated" ? 0 : humanTokens) + (origin === "human" ? 0 : autoTokens);
      const cost = (origin === "automated" ? 0 : humanCost) + (origin === "human" ? 0 : autoCost);
      if (tokens <= 0) continue;
      for (const amount of [row, row.slots[i], bySlot[row.client][i], byClient[row.client], total]) add(amount, tokens, cost);
      if (row.first < 0 || i < row.first) row.first = i;
      if (i > row.last) row.last = i;
      if (!from || day < from) from = day;
      if (day > to) to = day;
      active.add(day);
      perDay.set(day, (perDay.get(day) ?? 0) + cost);
    }
    if (row.tokens > 0) rows.push({ ...row, days: daysBetween(from, to) });
  }
  rows.sort((a, b) => (a.since < b.since ? -1 : a.since > b.since ? 1 : b.cost - a.cost));

  let busiest: View["busiest"] = null;
  for (const [day, cost] of perDay) if (cost > 0 && (!busiest || cost > busiest.cost)) busiest = { day, cost };
  const today = data.generatedAt.slice(0, 10);
  const until = today < period.to ? today : period.to;
  const growing = slots.findIndex((slot) => slot.from <= today && today <= slot.to);
  return {
    period, by, slots, growing: growing < 0 ? null : growing, rows: rows.map(({ since: _, ...row }) => row), total, bySlot, byClient, byOrigin,
    days: Math.max(daysBetween(period.from, until), active.size), activeDays: active.size, busiest,
  };
}

/** All tools together in one slot. */
export function stackOf(view: View, i: number): Amount {
  const sum = nothing();
  for (const client of CLIENTS) add(sum, view.bySlot[client][i].tokens, view.bySlot[client][i].cost);
  return sum;
}

/** The tools that did something in this view. */
export const toolsOf = (view: View): Client[] => CLIENTS.filter((client) => view.byClient[client].tokens > 0);

/**
 * The rows to show at first, and the others for one common row. A model shows with one percent of the period, or if it
 * did more than half of the work in two or more slots, as the models of quiet early weeks did.
 */
export function fold(view: View, measure: Measure): { shown: Row[]; others: Row[] } {
  const led = (row: Row) => row.slots.filter((slot, i) => slot[measure] > stackOf(view, i)[measure] / 2).length;
  const large = (row: Row) => row[measure] >= view.total[measure] / 100 || led(row) >= 2;
  const others = view.rows.filter((row) => !large(row));
  return others.length < 2 ? { shown: view.rows, others: [] } : { shown: view.rows.filter(large), others };
}

/** Months for an axis: the first slot that begins in each month, or holds its first day. */
export function monthsOf(slots: Slot[]): { slot: number; month: string }[] {
  const out: { slot: number; month: string }[] = [];
  slots.forEach((slot, i) => {
    const month = slot.to.slice(0, 7);
    if (out[out.length - 1]?.month !== month) out.push({ slot: i, month });
  });
  return out;
}

/** What the axis says and where: every day of a short stretch by name, else the months. */
export function axisOf(slots: Slot[]): { slot: number; label: string }[] {
  if (slots.length <= 10) return slots.map((slot, i) => ({ slot: i, label: `${date(slot.from, { weekday: "short" })} ${Number(slot.from.slice(8))}` }));
  return monthsOf(slots).map(({ slot, month }) => ({ slot, label: monthName(month) }));
}

export type MonthRow = { month: string; byClient: Record<Client, Amount>; total: Amount };

/** The period month by month, newest last. */
export function byMonth(data: UsageData, period: Period, origin: Origin): MonthRow[] {
  const months = new Map<string, MonthRow>();
  for (const { client: tool, days } of data.byModelDaily) {
    const client = clientOf(tool);
    for (const [day, humanTokens, humanCost, autoTokens, autoCost] of days) {
      if (day < period.from || day > period.to) continue;
      const month = day.slice(0, 7);
      const row = months.get(month) ?? { month, byClient: perClient(nothing), total: nothing() };
      months.set(month, row);
      const tokens = (origin === "automated" ? 0 : humanTokens) + (origin === "human" ? 0 : autoTokens);
      const cost = (origin === "automated" ? 0 : humanCost) + (origin === "human" ? 0 : autoCost);
      add(row.byClient[client], tokens, cost);
      add(row.total, tokens, cost);
    }
  }
  return [...months.values()].filter((row) => row.total.tokens > 0).sort((a, b) => (a.month < b.month ? -1 : 1));
}

/** Round numbers from 0 to at least the maximum. */
export function ticks(max: number): number[] {
  if (!(max > 0)) return [0, 1];
  const raw = max / 3;
  const power = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((n) => n * power).find((n) => n >= raw) ?? 10 * power;
  return Array.from({ length: Math.ceil(max / step - 1e-9) + 1 }, (_, i) => i * step);
}

const number = (n: number, digits = 0) => n.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });

/** For sentences: $1.23 million, $68,953. */
export function money(n: number): string {
  if (n >= 999_500) return `$${number(n / 1e6, 2)} million`;
  return n > 0 && n < 1 ? "under $1" : `$${number(n)}`;
}

/** For sentences: 2.64 trillion, 105 billion. */
export function count(n: number): string {
  for (const [size, word] of [[1e12, "trillion"], [1e9, "billion"], [1e6, "million"]] as const) {
    if (n >= size * 0.9995) return `${number(n / size, n / size < 10 ? 2 : n / size < 100 ? 1 : 0)} ${word}`;
  }
  return number(n);
}

/** For columns and axes: $1.2M, $68.9K, 105B. */
export function short(n: number, measure: Measure): string {
  const sign = measure === "cost" ? "$" : "";
  for (const [size, letter] of [[1e12, "T"], [1e9, "B"], [1e6, "M"], [1e3, "K"]] as const) {
    if (n >= size * 0.9995) return `${sign}${number(n / size, n / size < 9.95 ? 1 : 0)}${letter}`;
  }
  return n > 0 && n < 1 ? `<${sign}1` : `${sign}${number(n)}`;
}

export const share = (part: number, whole: number) => {
  const percent = whole > 0 ? (100 * part) / whole : 0;
  return percent > 0 && percent < 1 ? "under 1%" : `${Math.round(percent)}%`;
};

const date = (day: string, options: Intl.DateTimeFormatOptions) =>
  new Date(time(day)).toLocaleDateString("en-US", { timeZone: "UTC", ...options });
export const longDay = (day: string) => date(day, { weekday: "long", month: "long", day: "numeric" });
export const longDate = (day: string) => date(day, { month: "long", day: "numeric", year: "numeric" });
export const monthName = (month: string, style: "short" | "long" = "short") => date(`${month}-01`, { month: style });

/** "Dec 14 to 20", "Nov 30 to Dec 6", "Sat, Dec 19". */
export function slotName(slot: Slot): string {
  if (slot.from === slot.to) return date(slot.from, { weekday: "short", month: "short", day: "numeric" });
  const from = date(slot.from, { month: "short", day: "numeric" });
  const sameMonth = slot.from.slice(0, 7) === slot.to.slice(0, 7);
  return `${from} to ${date(slot.to, sameMonth ? { day: "numeric" } : { month: "short", day: "numeric" })}`;
}
