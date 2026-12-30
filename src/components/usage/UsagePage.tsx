import { useEffect, useMemo, useRef, useState } from "react";
import type { KeyboardEvent, PointerEvent } from "react";
import {
  addDays, axisOf, byMonth, CLIENTS, count, fold, longDate, longDay, money, monthName, periods, read, share, short, slotName, span,
  stackOf, startingPeriod, ticks, toolsOf, view as viewOf,
} from "../../lib/usage";
import type { Amount, Client, Measure, Origin, Period, Row, UsageData, View } from "../../lib/usage";
import "./usage.css";

// raw.githubusercontent.com shows a push within seconds; the page asks past the browser's own cache.
const DATA_URL =
  (import.meta.env.DEV && import.meta.env.PUBLIC_USAGE_URL) ||
  "https://raw.githubusercontent.com/MaxGhenis/usage-data/main/usage.json";
const REFRESH_MS = 5 * 60_000;

const CLIENT_NAMES: Record<Client, string> = { claude: "Claude Code", codex: "Codex", antigravity: "Antigravity", other: "Other tools" };
/** The same in the middle of a sentence. */
const inText = (client: Client) => (client === "other" ? "other tools" : CLIENT_NAMES[client]);
const listed = new Intl.ListFormat("en-US", { style: "long", type: "conjunction" });
const MEASURES: [Measure, string][] = [["cost", "List price"], ["tokens", "Tokens"]];
const ORIGINS: [Origin, string][] = [["all", "Everything"], ["human", "Sessions I started"], ["automated", "Automated"]];

function Choice<T extends string>({ label, options, value, onChange }: {
  label: string;
  options: [T, string][];
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <div className="u-choice" role="group" aria-label={label}>
      {options.map(([id, name]) => (
        <button key={id} type="button" aria-pressed={value === id} onClick={() => onChange(id)}>
          {name}
        </button>
      ))}
    </div>
  );
}

const ago = (iso: string, now: number) => {
  const minutes = Math.max(0, Math.floor((now - Date.parse(iso)) / 60_000));
  if (minutes < 60) return minutes < 2 ? "just now" : `${minutes} minutes ago`;
  const hours = Math.floor(minutes / 60);
  return hours < 48 ? `${hours} hour${hours === 1 ? "" : "s"} ago` : `${Math.floor(hours / 24)} days ago`;
};

const monthDay = (day: string) => longDate(day).replace(/, \d+$/, "");

// In what follows, `today` is the day of the numbers and `clock` the reader's day. Just after midnight, or while the
// numbers don't load, the numbers end on an earlier day. Then "the last 7 days" gets its date.
const periodName = (period: Period, clock: string) =>
  !/ days$/.test(period.label) ? period.label : clock <= period.to ? `Last ${period.label}` : `${period.label} to ${monthDay(period.to)}`;

/** "In 2026 so far", "In the last 30 days", "Since November 30, 2025" */
function when(period: Period, today: string, clock: string): string {
  if (period.id === "all") return `Since ${longDate(period.from)}`;
  if (/^\d{4}$/.test(period.id)) {
    if (today > period.to) return `In ${period.id}`;
    return clock <= period.to ? `In ${period.id} so far` : `In ${period.id}, as of ${monthDay(today)}`;
  }
  return clock <= period.to ? `In the last ${period.label}` : `In the ${period.label} to ${monthDay(period.to)}`;
}

function Headline({ view, origin, today, clock }: { view: View; origin: Origin; today: string; clock: string }) {
  const tools = listed.format(toolsOf(view).map(inText));
  const who = {
    all: `${tools || "my agents"} worked through`,
    human: tools ? `the ${tools} sessions I started worked through` : "the sessions I started worked through",
    automated: tools ? `my automated ${tools} jobs worked through` : "my automated jobs worked through",
  }[origin];
  return (
    <header className="u-head">
      <h1>
        {when(view.period, today, clock)}, {who} {count(view.total.tokens)} tokens{origin === "all" ? " for me" : ""}.
      </h1>
      {view.total.cost > 0 && (
        <p>At list prices that comes to {money(view.total.cost)}. I pay a fraction of that, mostly for flat subscriptions.</p>
      )}
    </header>
  );
}

const pct = (part: number, whole: number) => `${(100 * part) / whole}%`;

/**
 * Bars on the shared time axis. Heights are parts of one; levels stand on top of each other, and `use` underlines the
 * time between a model's first and last use. The bar of a slot that isn't over yet is lighter.
 */
function Strip({ levels, height, use, growing }: {
  levels: { kind: Client; heights: number[] }[];
  height: number;
  use?: { first: number; last: number };
  growing?: number | null;
}) {
  const n = levels[0].heights.length;
  const gap = n > 60 ? 0.12 : n > 10 ? 0.18 : 0.5;
  return (
    <svg className="u-strip" height={height} width="100%" aria-hidden="true" focusable="false">
      {use && (
        <line
          className={`u-use u-${levels[0].kind}`}
          x1={pct(use.first, n)} x2={pct(use.last + 1, n)} y1={height - 0.5} y2={height - 0.5}
        />
      )}
      {Array.from({ length: n }, (_, i) => {
        let top = height;
        return levels.map(({ kind, heights }, level) => {
          if (heights[i] <= 0) return null;
          const full = heights[i] * (height - 1);
          const seam = level > 0 && top < height ? 1.5 : 0;
          const h = Math.max(full - seam, 0.75);
          top -= full;
          return (
            <rect
              key={`${kind}${i}`} className={`u-${kind}${i === growing ? " u-growing" : ""}`} rx={h > 3 ? 1.5 : 0}
              x={pct(i + gap / 2, n)} width={pct(1 - gap, n)} y={top} height={h}
            />
          );
        });
      })}
    </svg>
  );
}

function Figure({ view, measure, clock }: { view: View; measure: Measure; clock: string }) {
  const [at, setAt] = useState<number | null>(null);
  const [open, setOpen] = useState(false);
  const plot = useRef<HTMLDivElement>(null);
  const n = view.slots.length;
  useEffect(() => setAt(null), [view.period.id, n]);

  const { shown, others } = useMemo(() => fold(view, measure), [view, measure]);
  const rows: Row[] = open ? view.rows : shown;
  const rest = useMemo(() => {
    const slots = view.slots.map(() => ({ cost: 0, tokens: 0 }));
    const sum = { cost: 0, tokens: 0 };
    for (const row of others) {
      row.slots.forEach((amount, i) => { slots[i].cost += amount.cost; slots[i].tokens += amount.tokens; });
      sum.cost += row.cost;
      sum.tokens += row.tokens;
    }
    return { ...sum, slots };
  }, [others, view]);

  const stacked = view.slots.map((_, i) => stackOf(view, i)[measure]);
  const marks = ticks(Math.max(...stacked, 0));
  const top = marks[marks.length - 1];
  const shares = (slots: Amount[]) => slots.map((slot, i) => (stacked[i] > 0 ? slot[measure] / stacked[i] : 0));
  const index = at !== null && at < n ? at : null;
  const amounts = (total: Amount, slots: (i: number) => Amount) => {
    const amount = index === null ? total : slots(index);
    return (
      <>
        <span className="u-num">{amount.tokens > 0 ? short(amount.cost, "cost") : <i aria-label="none">–</i>}</span>
        <span className="u-num">{amount.tokens > 0 ? short(amount.tokens, "tokens") : <i aria-label="none">–</i>}</span>
      </>
    );
  };

  // What comes after the slot that is still growing hasn't happened yet, so nothing there can be picked.
  const end = view.growing ?? n - 1;
  const under = (event: PointerEvent) => {
    const box = plot.current?.getBoundingClientRect();
    const i = box?.width ? Math.floor(((event.clientX - box.left) / box.width) * n) : -1;
    return i >= 0 && i <= end ? i : null;
  };
  // A mouse shows the slot it is over. A finger picks one by a tap, which stays until the next tap on it: a scroll that
  // begins here ends in pointercancel or moves too far, and a tap on a button is for the button.
  const touch = useRef<{ id: number; x: number; y: number } | null>(null);
  const move = (event: PointerEvent) => { if (event.pointerType === "mouse") setAt(under(event)); };
  const down = (event: PointerEvent) => {
    const tap = event.pointerType !== "mouse" && event.isPrimary && !(event.target as Element).closest("button");
    touch.current = tap ? { id: event.pointerId, x: event.clientX, y: event.clientY } : null;
  };
  const up = (event: PointerEvent) => {
    const from = touch.current;
    touch.current = null;
    if (!from || from.id !== event.pointerId || Math.hypot(event.clientX - from.x, event.clientY - from.y) > 10) return;
    const i = under(event);
    setAt((now) => (now === i ? null : i));
  };
  const lastUsed = Math.max(...view.rows.map((row) => row.last), 0);
  const press = (event: KeyboardEvent) => {
    const to = { ArrowLeft: index === null ? lastUsed : index - 1, ArrowRight: (index ?? lastUsed) + 1, Home: 0, End: end }[event.key];
    if (event.key === "Escape") setAt(null);
    if (to === undefined) return;
    event.preventDefault();
    setAt(Math.min(end, Math.max(0, to)));
  };
  const slot = index === null ? null : view.slots[index];
  // The numbers can be older than the last midnight. Then their last slot is over, but they don't cover all of it.
  const last = view.growing === null ? null : view.slots[view.growing];
  const soFar = last && clock <= last.to ? " so far" : ", incomplete";
  const named = slot && slotName(slot) + (index === view.growing ? soFar : "");
  const axis = axisOf(view.slots);
  const whole = index === null ? view.total : stackOf(view, index);
  const part = (client: Client) => share((index === null ? view.byClient[client] : view.bySlot[client][index])[measure], whole[measure]);
  const parts = toolsOf(view).map((client) => `${CLIENT_NAMES[client]} ${part(client)}`).join(", ");
  const spoken = `${named ?? "The whole period"}: ${money(whole.cost)}, ${count(whole.tokens)} tokens`
    + (whole.tokens > 0 ? `. By ${measure === "cost" ? "list price" : "tokens"}: ${parts}` : "");

  return (
    <div
      className="u-figure" onPointerMove={move} onPointerDown={down} onPointerUp={up}
      onPointerCancel={() => { touch.current = null; }}
      onPointerLeave={(event) => event.pointerType === "mouse" && setAt(null)}
    >
      <div className="u-band" aria-hidden="true">
        <div ref={plot}>
          {index !== null && <span style={{ left: pct(index, n), width: pct(1, n) }} />}
        </div>
      </div>

      <div className="u-row u-axis">
        <span className="u-name">{named ?? periodName(view.period, clock)}</span>
        <div className="u-months" aria-hidden="true">
          {axis.map(({ slot: i, label }, m) => {
            const next = axis[m + 1]?.slot ?? n;
            return (next - i) / n < 0.035 ? null : (
              <span key={i} style={{ left: pct(n > 10 ? i : i + 0.25, n) }} className={n > 10 && axis.length > 6 ? "u-tight" : undefined}>{label}</span>
            );
          })}
        </div>
        <span className="u-num">List price</span>
        <span className="u-num">Tokens</span>
      </div>

      <div
        className="u-row u-total" role="slider" tabIndex={0} aria-label={`Usage by ${view.by}`}
        aria-valuemin={0} aria-valuemax={end} aria-valuenow={index ?? lastUsed} aria-valuetext={spoken}
        onKeyDown={press} onBlur={() => setAt(null)}
      >
        <div className="u-name">
          <strong>All models</strong>
          {toolsOf(view).map((client) => (
            <span key={client} className="u-key">
              <i className={`u-dot u-${client}`} />
              {CLIENT_NAMES[client]}
              <b>{part(client).replace("under ", "<")}</b>
            </span>
          ))}
        </div>
        <div className="u-plot">
          {marks.slice(1).map((mark) => (
            <span key={mark} className="u-mark" style={{ bottom: pct(mark, top) }} aria-hidden="true">
              <b>{short(mark, measure)}</b>
            </span>
          ))}
          <Strip
            levels={CLIENTS.map((client) => ({ kind: client, heights: view.bySlot[client].map((slot) => slot[measure] / top) }))}
            height={236} growing={view.growing}
          />
        </div>
        {amounts(view.total, (i) => stackOf(view, i))}
      </div>

      <div className="u-row u-axis u-share" aria-hidden="true">
        <span className="u-name">Each model</span>
        <span>Share of the {view.by}</span>
        {last && stacked[view.growing!] > 0 && (
          <span className="u-note"><i />{view.by === "week" && soFar === " so far" ? "This week" : slotName(last)}{soFar}</span>
        )}
      </div>
      <div role="list" aria-label="Models, in the order I first used them">
        {rows.map((row) => (
          <div key={row.key} role="listitem" className={`u-row u-model${index !== null && row.slots[index].tokens <= 0 ? " u-quiet" : ""}`}>
            <span className="u-name"><i className={`u-dot u-${row.client}`} />{row.name}</span>
            <Strip levels={[{ kind: row.client, heights: shares(row.slots) }]} height={32} use={row} />
            {amounts(row, (i) => row.slots[i])}
          </div>
        ))}
        {others.length > 0 && (
          <div key="rest" role="listitem" className={`u-row u-model u-rest${open ? " u-open" : ""}`}>
            <button type="button" className="u-name" aria-expanded={open} onClick={() => setOpen(!open)}>
              {open ? "Show fewer models" : `${others.length} more models`}
            </button>
            {!open && <Strip levels={[{ kind: "other", heights: shares(rest.slots) }]} height={32} />}
            {!open && amounts(rest, (i) => rest.slots[i])}
          </div>
        )}
      </div>
    </div>
  );
}

/** The period in a few sentences. */
function Told({ view, origin }: { view: View; origin: Origin }) {
  const top = [...view.rows].sort((a, b) => b.cost - a.cost)[0];
  if (!top || !view.busiest) return null;
  const started = view.byOrigin.human.cost;
  const automated = view.byOrigin.automated.cost;
  const long = view.days > 45;
  const weeks = Math.max(1, Math.round(top.days / 7));
  return (
    <p className="u-told">
      {view.rows.length > 1 && (
        <>
          {top.name} did the most, {share(top.cost, view.total.cost)} of the total at list prices
          {long && <>, over {weeks} week{weeks === 1 ? "" : "s"}</>}.{" "}
        </>
      )}
      The busiest day was {longDay(view.busiest.day)}, at {money(view.busiest.cost)}.{" "}
      {origin === "all" && automated > 0 && (
        <>
          The sessions I started or delegated made up {share(started, started + automated)} of the list price; pipelines,
          evals and background agents made up the other {share(automated, started + automated)}.
        </>
      )}
    </p>
  );
}

function Months({ data, period, origin }: { data: UsageData; period: Period; origin: Origin }) {
  const rows = byMonth(data, period, origin);
  if (rows.length < 2) return null;
  const years = new Set(rows.map((row) => row.month.slice(0, 4))).size > 1;
  const tools = CLIENTS.filter((client) => rows.some((row) => row.byClient[client].tokens > 0));
  return (
    <details className="u-months-table">
      <summary>Month by month</summary>
      <div>
        <table>
          <thead>
            <tr>
              <th scope="col">Month</th>
              {tools.map((client) => <th key={client} scope="col">{CLIENT_NAMES[client]}</th>)}
              <th scope="col">List price</th><th scope="col">Tokens</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.month}>
                <th scope="row">{monthName(row.month, "long")}{years ? ` ${row.month.slice(0, 4)}` : ""}</th>
                {tools.map((client) => <td key={client}>{short(row.byClient[client].cost, "cost")}</td>)}
                <td>{short(row.total.cost, "cost")}</td>
                <td>{short(row.total.tokens, "tokens")}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}

function About({ data, clock }: { data: UsageData; clock: string }) {
  const first = span(data)?.first;
  const board = data.leaderboards?.tokscale;
  // When the leaderboard doesn't answer, usage.json holds an old rank with its old date. That one isn't shown.
  const rank = (board?.asOf ?? "") >= addDays(clock, -2) ? board?.rank?.allTime : undefined;
  const unpriced = data.pricing?.unpriced ?? [];
  return (
    <div className="u-about">
      <section>
        <h2>How I count</h2>
        <p>
          A script reads the session logs on my Mac every half hour and publishes daily totals per model, with no
          prompts, file names or project names. The{" "}
          <a href="https://github.com/MaxGhenis/usage-data">code and the numbers</a> are public. For Codex sessions whose
          logs are gone, the totals come from Codex&apos;s own index.
        </p>
        <p>
          Tokens are everything the models read and wrote. More than nine in ten are earlier context that a model reads
          again at each step. Days begin at midnight UTC. Dollars are what the same tokens would cost at each model&apos;s{" "}
          <a href="https://github.com/MaxGhenis/usage-data/blob/main/extract.py">public API price</a> on that day.
          {unpriced.length > 0 && (
            <> The script has no price for {listed.format(unpriced.map((model) => model.model))}, so {unpriced.length === 1 ? "it counts" : "they count"} as $0.</>
          )}
        </p>
        {first && (
          <p>
            The log begins on {longDate(first)}. Most Claude Code sessions from before May 9, 2026 were deleted before I
            started keeping them, so the months until then show less than I used.
          </p>
        )}
      </section>
      <section>
        <h2>Leaderboards</h2>
        <p>The same logs feed public leaderboards, which count and price them in their own ways.</p>
        <ul>
          {board && (
            <li>
              <a href={board.url}>Tokscale</a>
              {rank && <span>{ordinal(rank)}{board.users ? ` of ${board.users.toLocaleString("en-US")}` : ""} all-time</span>}
            </li>
          )}
          <li><a href="https://straude.com/u/maxghenis">Straude</a></li>
          <li><a href="https://tokenmaxxing.sh/maxghenis">tokenmaxxing.sh</a></li>
          <li><a href="https://www.viberank.app/profile/MaxGhenis">Viberank</a></li>
        </ul>
      </section>
    </div>
  );
}

function ordinal(n: number) {
  const end = n % 100 > 10 && n % 100 < 14 ? "th" : ({ 1: "st", 2: "nd", 3: "rd" } as Record<number, string>)[n % 10] ?? "th";
  return `${n}${end}`;
}

export default function UsagePage() {
  const [data, setData] = useState<UsageData | null>(null);
  const [failed, setFailed] = useState(false);
  const [chosen, setChosen] = useState<string | null>(null);
  const [measure, setMeasure] = useState<Measure>("cost");
  const [origin, setOrigin] = useState<Origin>("all");
  // The clock goes on, also while the numbers don't load.
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    let gone = false;
    const load = () =>
      fetch(`${DATA_URL}?t=${Date.now()}`, { cache: "no-store" })
        .then((answer) => {
          if (!answer.ok) throw new Error(`HTTP ${answer.status}`);
          return answer.json();
        })
        .then((answer: unknown) => {
          const fresh = read(answer);
          if (!fresh) throw new Error("not usage.json");
          if (gone) return;
          // An answer that was long on its way doesn't replace a newer one.
          setData((now) => (now && now.generatedAt > fresh.generatedAt ? now : fresh));
          setFailed(false);
        })
        .catch(() => { if (!gone) setFailed(true); });
    load();
    const timer = setInterval(load, REFRESH_MS);
    return () => { gone = true; clearInterval(timer); };
  }, []);

  const all = useMemo(() => (data ? periods(data) : []), [data]);
  const today = data?.generatedAt.slice(0, 10) ?? "";
  const clock = new Date(now).toISOString().slice(0, 10);
  const id = chosen ?? (all.length ? startingPeriod(all, new URLSearchParams(window.location.search).get("period"), today) : "");
  const period = all.find((one) => one.id === id) ?? all[0];
  const view = useMemo(() => (data && period ? viewOf(data, period, origin) : null), [data, period, origin]);

  if (!data || !period || !view) {
    return (
      <div className="u-page u-wait" role="status">
        {data
          ? <p>No usage yet.</p>
          : failed
          ? <p>The usage numbers didn&apos;t load. They live in <a href="https://github.com/MaxGhenis/usage-data">usage-data on GitHub</a>; this page tries again every five minutes.</p>
          : <p>Loading the usage numbers…</p>}
      </div>
    );
  }
  const choose = (next: string) => {
    setChosen(next);
    const url = new URL(window.location.href);
    url.searchParams.set("period", next);
    window.history.replaceState(null, "", url);
  };
  return (
    <div className="u-page">
      <div className="u-top">
        <Choice label="Period" options={all.map((one) => [one.id, one.label])} value={period.id} onChange={choose} />
        <span className="u-fresh">Updated {ago(data.generatedAt, now)}</span>
      </div>
      <Headline view={view} origin={origin} today={today} clock={clock} />
      <div className="u-filters">
        <Choice label="Which sessions" options={ORIGINS} value={origin} onChange={setOrigin} />
        <Choice label="Height of the bars" options={MEASURES} value={measure} onChange={setMeasure} />
      </div>
      {view.rows.length ? <Figure view={view} measure={measure} clock={clock} /> : <p className="u-none">No usage in this period.</p>}
      <Told view={view} origin={origin} />
      <Months data={data} period={period} origin={origin} />
      <About data={data} clock={clock} />
    </div>
  );
}
