import { useEffect, useId, useMemo, useRef, useState } from "react";
import {
  ARCHETYPE_KEYS,
  ARCHETYPES,
  PARAMS,
  computeAll,
  fmtDollars,
  fmtQalys,
  TIER_LABELS,
  type ComputeOutput,
  type Driver,
  type Overrides,
  type Summary,
} from "../lib/mackenzie-qaly";
import GEO from "../data/mackenzie-qaly-geo.json";
import V10 from "../data/mackenzie-qaly-allocation-v10.json";
import V11 from "../data/mackenzie-qaly-allocation-v11.json";

// Design tokens (mirrors src/styles/global.css :root).
const C = {
  ink: "#0f172a",
  inkSoft: "#334155",
  inkMuted: "#64748b",
  cream: "#fefdf8",
  creamDark: "#faf9f4",
  amber: "#f59e0b",
  amberDark: "#d97706",
  amberGlow: "rgba(245, 158, 11, 0.15)",
  border: "rgba(15, 23, 42, 0.1)",
  borderSoft: "rgba(15, 23, 42, 0.06)",
};

const DEFAULT_SHARES = ARCHETYPES.map((a) => a.allocation_share);
const V10_SHARES = ARCHETYPE_KEYS.map(
  (k) => (V10.allocation_share as Record<string, number>)[k],
);
const V11_SHARES = ARCHETYPE_KEYS.map(
  (k) => (V11.allocation_share as Record<string, number>)[k],
);
// The parameter export supplies the corrected v1.2 allocation.
const VERSIONS = [
  { label: "v1.0", shares: V10_SHARES, note: "published July 13" },
  { label: "v1.1", shares: V11_SHARES, note: "geo-audited July 22" },
  { label: "v1.2", shares: DEFAULT_SHARES, note: "Form 990 corrections November 16 — current" },
];
const SERIF = "'Playfair Display', Georgia, serif";
const MONO = "'JetBrains Mono', monospace";

type Precision = { label: string; n: number };
const PRECISIONS: Precision[] = [
  { label: "Fast", n: 4000 },
  { label: "Standard", n: 10000 },
  { label: "High", n: 30000 },
];

// Defaults come from the exported parameter file, never hardcoded — a future
// params sync changes the UI defaults automatically.
const DEFAULT_GIVING = PARAMS.meta.total_giving_usd;
const DEFAULT_REALIZATION = PARAMS.realization_factor.mode;
const DEFAULT_DISCOUNT = PARAMS.meta.discount_rate;

export default function QalyExplorer() {
  const [credulity, setCredulity] = useState(0.5);
  const [realization, setRealization] = useState(DEFAULT_REALIZATION);
  const givingB = DEFAULT_GIVING / 1e9; // round the display, never the simulation input
  const [discount, setDiscount] = useState(DEFAULT_DISCOUNT);
  const [shares, setShares] = useState<number[]>(DEFAULT_SHARES);
  const [precision, setPrecision] = useState(1);
  const [version, setVersion] = useState(2);
  const [computed, setComputed] = useState<ComputeOutput | null>(null);
  const [busy, setBusy] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const overrides = useMemo<Overrides>(
    () => ({
      credulity,
      realizationMode: realization,
      totalGiving: DEFAULT_GIVING,
      discountRate: discount,
      shares,
      n: PRECISIONS[precision].n,
      seed: 0,
    }),
    [credulity, realization, discount, shares, precision],
  );

  // Recompute on any change. Debounced so it fires after you pause dragging —
  // the slider thumb itself never waits on the Monte Carlo.
  useEffect(() => {
    setBusy(true);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      setComputed(computeAll(overrides));
      setBusy(false);
    }, 90);
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, [overrides]);

  function reset() {
    setCredulity(0.5);
    setRealization(DEFAULT_REALIZATION);
    setDiscount(DEFAULT_DISCOUNT);
    setShares(VERSIONS[version].shares);
  }

  const s = computed?.summary;
  // Mirror the model's zero-sum fallback so the displayed percentages always
  // match what is actually simulated (all-zero sliders -> file defaults).
  const normShares = useMemo(() => {
    const effective = shares.some((v) => v > 0) ? shares : DEFAULT_SHARES;
    const sum = effective.reduce((a, b) => a + Math.max(b, 0), 0);
    return effective.map((v) => Math.max(v, 0) / sum);
  }, [shares]);

  return (
    <div className="qaly-explorer" style={{ fontFamily: "'Source Sans 3', sans-serif", color: C.ink }}>
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "minmax(0, 320px) minmax(0, 1fr)",
          gap: "1.5rem",
          alignItems: "start",
        }}
        className="qaly-grid"
      >
        {/* ---- Controls ---- */}
        <div
          style={{
            background: C.creamDark,
            border: `1px solid ${C.border}`,
            borderRadius: 12,
            padding: "1.25rem",
            position: "sticky",
            top: "1rem",
          }}
        >
          <div
            style={{
              fontFamily: SERIF,
              fontSize: "1.05rem",
              fontWeight: 600,
              marginBottom: "0.25rem",
            }}
          >
            Controls
          </div>
          <p style={{ fontSize: "0.8rem", color: C.inkMuted, margin: "0 0 1rem" }}>
            Drag to see the estimate move. The model reruns in your browser.
          </p>

          <div style={{ fontSize: "0.72rem", fontWeight: 700, color: C.inkMuted, margin: "1.1rem 0 0.15rem" }}>Judgment</div>
          <p style={{ fontSize: "0.68rem", color: C.inkMuted, margin: "0 0 0.6rem", lineHeight: 1.4 }}>The model&apos;s priors — drag to disagree in either direction.</p>
          <Slider
            label="Evidence stance"
            value={credulity}
            min={0}
            max={1}
            step={0.01}
            onChange={setCredulity}
            display={
              credulity < 0.04
                ? "near-RCT-only"
                : Math.abs(credulity - 0.5) < 0.04
                  ? "best guess"
                  : credulity > 0.96
                    ? "near face value"
                    : credulity < 0.5
                      ? `${Math.round((0.5 - credulity) * 200)}% toward the near-RCT-only setting`
                      : `${Math.round((credulity - 0.5) * 200)}% toward the near-face-value setting`
            }
            help="The default weights each effect by how well its study identifies causation. At the left endpoint, randomized studies keep their usual weight and other tiers receive 1% mean weight. At the right endpoint, all tiers receive 99.9% mean weight."
            accent
          />
          <Slider
            label="Realization (mode)"
            value={realization}
            min={0.55}
            max={1.1}
            step={0.01}
            onChange={setRealization}
            display={`mode ${realization.toFixed(2)}`}
            help="Central value (mode) of a 0.55–1.10 triangular draw for the share of the studied effect a marginal unrestricted grant delivers — the whole distribution is sampled, not this number alone."
          />

          <div style={{ fontSize: "0.72rem", fontWeight: 700, color: C.inkMuted, margin: "1.1rem 0 0.15rem" }}>Convention</div>
          <Slider
            label="Discount rate"
            value={discount}
            min={0}
            max={0.07}
            step={0.005}
            onChange={setDiscount}
            display={`${(discount * 100).toFixed(1)}%`}
            help="Annual discount on future life-years."
          />


          <div style={{ fontSize: "0.72rem", fontWeight: 700, color: C.inkMuted, margin: "1.1rem 0 0.15rem" }}>Data</div>
          <p style={{ fontSize: "0.68rem", color: C.inkMuted, margin: "0 0 0.6rem", lineHeight: 1.4 }}>From her gift records — measured or derived, not assumed.</p>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginBottom: 2 }}>
            <span style={{ fontSize: "0.85rem", fontWeight: 600, color: C.inkSoft }}>Total giving (2026 $)</span>
            <span style={{ fontSize: "0.85rem", fontFamily: MONO, color: C.ink }}>${givingB.toFixed(1)}B</span>
          </div>
          <p style={{ fontSize: "0.68rem", color: C.inkMuted, margin: "0 0 0.75rem", lineHeight: 1.4 }}>
            Her disclosed tranches: $26.39B nominal (2020&ndash;2025), inflated to
            2026 dollars with CPI-U.
          </p>

          <div
            style={{
              display: "flex",
              alignItems: "baseline",
              justifyContent: "space-between",
              gap: "0.5rem",
              marginBottom: "0.35rem",
            }}
          >
            <span style={{ fontSize: "0.85rem", fontWeight: 600, color: C.inkSoft }}>
              Allocation version
            </span>
            <div style={{ display: "flex", gap: 4 }}>
              {VERSIONS.map((v, i) => (
                <button
                  key={v.label}
                  aria-pressed={i === version}
                  onClick={() => {
                    setVersion(i);
                    setShares(v.shares);
                  }}
                  style={{
                    fontSize: "0.7rem",
                    padding: "0.25rem 0.5rem",
                    borderRadius: 6,
                    border: `1px solid ${i === version ? C.amberDark : C.border}`,
                    background: i === version ? C.amberGlow : "transparent",
                    color: i === version ? C.amberDark : C.inkMuted,
                    cursor: "pointer",
                  }}
                  title={v.note}
                >
                  {v.label}
                </button>
              ))}
            </div>
          </div>
          <p style={{ fontSize: "0.68rem", color: C.inkMuted, margin: "0 0 1rem", lineHeight: 1.4 }}>
            v1.2 uses corrected{" "}
            <a
              href="https://github.com/MaxGhenis/mackenzie-scott-qaly/blob/main/data/yieldgiving/match_audit.jsonl"
              target="_blank"
              rel="noopener"
              style={{ color: C.inkMuted }}
            >
              Form 990 matches
            </a>{" "}
            and distinct recipient keys. v1.0 and v1.1 retain the July 13
            and July 22 allocations for comparison.
          </p>
          <details style={{ marginTop: "0.75rem" }}>
            <summary
              style={{
                cursor: "pointer",
                fontSize: "0.85rem",
                fontWeight: 600,
                color: C.inkSoft,
              }}
            >
              Allocation across causes
            </summary>
            <p style={{ fontSize: "0.68rem", color: C.inkMuted, margin: "0.4rem 0 0.6rem", lineHeight: 1.4 }}>
              Derived from her gift database (disclosed amounts, focus areas,
              audited geographic routing). Drag to explore counterfactual
              portfolios; Reset returns to the derived shares.
            </p>
            <div style={{ marginTop: "0.75rem" }}>
              {ARCHETYPES.map((a, j) => (
                <Slider
                  key={a.label}
                  label={a.label}
                  value={shares[j]}
                  min={0}
                  max={0.3}
                  step={0.005}
                  small
                  onChange={(v) =>
                    setShares((prev) => prev.map((x, i) => (i === j ? v : x)))
                  }
                  display={`${(normShares[j] * 100).toFixed(0)}%`}
                />
              ))}
            </div>
          </details>

          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              marginTop: "1rem",
              gap: "0.5rem",
            }}
          >
            <div style={{ display: "flex", gap: 4 }}>
              {PRECISIONS.map((pr, i) => (
                <button
                  key={pr.label}
                  aria-pressed={i === precision}
                  onClick={() => setPrecision(i)}
                  style={{
                    fontSize: "0.7rem",
                    padding: "0.25rem 0.5rem",
                    borderRadius: 6,
                    border: `1px solid ${i === precision ? C.amberDark : C.border}`,
                    background: i === precision ? C.amberGlow : "transparent",
                    color: i === precision ? C.amberDark : C.inkMuted,
                    cursor: "pointer",
                  }}
                  title={`${pr.n.toLocaleString("en-US")} Monte Carlo draws`}
                >
                  {pr.label}
                </button>
              ))}
            </div>
            <button
              onClick={reset}
              style={{
                fontSize: "0.75rem",
                padding: "0.3rem 0.7rem",
                borderRadius: 6,
                border: `1px solid ${C.border}`,
                background: "transparent",
                color: C.inkSoft,
                cursor: "pointer",
              }}
            >
              Reset
            </button>
          </div>
        </div>

        {/* ---- Results ---- */}
        <div style={{ opacity: busy && computed ? 0.55 : 1, transition: "opacity 150ms" }}>
          {s ? (
            <>
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fit, minmax(130px, 1fr))",
                  gap: "0.75rem",
                  marginBottom: "1.5rem",
                }}
              >
                <Metric
                  hero
                  label="Median QALYs"
                  value={fmtQalys(s.median)}
                  sub={`90%: ${fmtQalys(s.p05)}–${fmtQalys(s.p95)} · mean ${fmtQalys(s.mean)}`}
                />
                <Metric
                  label="Blended $/QALY"
                  value={fmtDollars(s.blendedMedian)}
                  sub={`90%: ${fmtDollars(s.blendedP05)}–${fmtDollars(s.blendedP95)} · ${fmtDollars(DEFAULT_GIVING)} (2026 $) ÷ QALYs`}
                />
                <Metric
                  label="Benefit / cost"
                  value={`${s.bcMedian.toFixed(1)}×`}
                  sub={`${fmtDollars(s.valueMedian)} of health at HHS's value/QALY ÷ ${fmtDollars(DEFAULT_GIVING)} given`}
                />
              </div>

              <ChartCard title="Distribution of total QALYs">
                <Histogram hist={computed!.hist} domain={computed!.histDomain} medianLog={computed!.medianLog} median={s.median} mean={s.mean} />
              </ChartCard>

              <ChartCard title="Where it goes">
                <BreakdownTable summary={s} inputShares={normShares} />
              </ChartCard>

              <ChartCard title="What drives the spread">
                <Tornado drivers={computed!.drivers} />
                <p style={{ fontSize: "0.68rem", color: C.inkMuted, margin: "0.5rem 0 0", lineHeight: 1.4 }}>
                  Allocation shares are compositional (they sum to 1), so a
                  share's correlation is relative to the buckets it displaces.
                </p>
              </ChartCard>
            </>
          ) : (
            <div style={{ padding: "4rem", textAlign: "center", color: C.inkMuted }}>
              Running Monte Carlo…
            </div>
          )}
        </div>
      </div>

      <style>{`
        .qaly-grid > div { min-width: 0; }
        @media (max-width: 760px) {
          .qaly-grid { grid-template-columns: minmax(0, 1fr) !important; }
          .qaly-grid > div:first-child { position: static !important; }
        }
        .qaly-slider { -webkit-appearance: none; appearance: none; width: 100%; height: 4px;
          border-radius: 9999px; background: ${C.border}; outline: none; }
        .qaly-slider::-webkit-slider-thumb { -webkit-appearance: none; appearance: none;
          width: 16px; height: 16px; border-radius: 50%; background: ${C.amber};
          border: 2px solid ${C.cream}; box-shadow: 0 1px 2px rgba(15,23,42,0.2); cursor: pointer; }
        .qaly-slider::-moz-range-thumb { width: 16px; height: 16px; border-radius: 50%;
          background: ${C.amber}; border: 2px solid ${C.cream}; cursor: pointer; }
        .qaly-slider.accent { background: ${C.amberGlow}; height: 6px; }
        .qaly-explorer button:focus-visible, .qaly-slider:focus-visible {
          outline: 2px solid ${C.amberDark}; outline-offset: 4px;
        }
      `}</style>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Sub-components
// ---------------------------------------------------------------------------
function Slider(props: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (v: number) => void;
  display: string;
  help?: string;
  accent?: boolean;
  small?: boolean;
}) {
  const id = useId();
  const helpId = `${id}-help`;
  return (
    <div style={{ marginBottom: props.small ? "0.5rem" : "0.85rem" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
        <label
          htmlFor={id}
          style={{
            fontSize: props.small ? "0.72rem" : "0.8rem",
            fontWeight: 600,
            color: props.accent ? C.amberDark : C.inkSoft,
          }}
        >
          {props.label}
        </label>
        <span style={{ fontSize: "0.75rem", fontFamily: MONO, color: C.ink }}>
          {props.display}
        </span>
      </div>
      <input
        id={id}
        type="range"
        aria-valuetext={props.display}
        aria-describedby={props.help ? helpId : undefined}
        className={`qaly-slider${props.accent ? " accent" : ""}`}
        value={props.value}
        min={props.min}
        max={props.max}
        step={props.step}
        onChange={(e) => props.onChange(parseFloat(e.target.value))}
        style={{ marginTop: 4 }}
      />
      {props.help && (
        <p id={helpId} style={{ fontSize: "0.68rem", color: C.inkMuted, margin: "0.25rem 0 0", lineHeight: 1.4 }}>
          {props.help}
        </p>
      )}
    </div>
  );
}

function Metric(props: { label: string; value: string; sub?: string; hero?: boolean }) {
  return (
    <div
      style={{
        background: props.hero ? C.amberGlow : C.creamDark,
        borderRadius: 10,
        padding: "0.75rem 0.9rem",
        border: `1px solid ${props.hero ? "rgba(217,119,6,0.25)" : C.borderSoft}`,
      }}
    >
      <div style={{ fontSize: "0.7rem", color: C.inkMuted, marginBottom: 2 }}>{props.label}</div>
      <div
        style={{
          fontFamily: SERIF,
          fontSize: props.hero ? "1.9rem" : "1.3rem",
          fontWeight: 700,
          color: props.hero ? C.amberDark : C.ink,
          lineHeight: 1.1,
        }}
      >
        {props.value}
      </div>
      {props.sub && <div style={{ fontSize: "0.65rem", color: C.inkMuted, marginTop: 2 }}>{props.sub}</div>}
    </div>
  );
}

function ChartCard(props: { title: string; children: React.ReactNode }) {
  return (
    <div
      style={{
        background: C.cream,
        border: `1px solid ${C.border}`,
        borderRadius: 12,
        padding: "1rem 1.1rem",
        marginBottom: "1rem",
      }}
    >
      <div style={{ fontSize: "0.8rem", fontWeight: 600, color: C.inkSoft, marginBottom: "0.75rem" }}>
        {props.title}
      </div>
      {props.children}
    </div>
  );
}

function Histogram(props: { hist: { x: number; count: number }[]; domain: [number, number]; medianLog: number; median: number; mean: number }) {
  const W = 640;
  const H = 200;
  const pad = { l: 8, r: 8, t: 10, b: 28 };
  const maxC = Math.max(...props.hist.map((h) => h.count), 1);
  const [lo, hi] = props.domain;
  const xOf = (lg: number) => pad.l + ((lg - lo) / (hi - lo)) * (W - pad.l - pad.r);
  const bw = (W - pad.l - pad.r) / props.hist.length;
  const ticks = Array.from({ length: 6 }, (_, i) => lo + (i * (hi - lo)) / 5);
  const labelX = (log: number) => xOf(log) + (xOf(log) > W / 2 ? -5 : 5);
  const labelAnchor = (log: number) => xOf(log) > W / 2 ? "end" : "start";
  return (
    <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label={`Distribution of estimated QALYs, median ${fmtQalys(props.median)}`}>
      {props.hist.map((h, i) => {
        const barH = (h.count / maxC) * (H - pad.t - pad.b);
        return (
          <rect
            key={i}
            x={xOf(h.x) - bw / 2 + 0.5}
            y={H - pad.b - barH}
            width={Math.max(bw - 1, 0.5)}
            height={barH}
            fill={C.amber}
            opacity={0.85}
          />
        );
      })}
      <line
        x1={xOf(props.medianLog)}
        x2={xOf(props.medianLog)}
        y1={pad.t}
        y2={H - pad.b}
        stroke={C.amberDark}
        strokeWidth={2}
      />
      <text
        x={labelX(props.medianLog)}
        textAnchor={labelAnchor(props.medianLog)}
        y={pad.t + 12}
        fontSize={12}
        fill={C.amberDark}
        fontFamily={MONO}
      >
        median {fmtQalys(props.median)}
      </text>
      <line
        x1={xOf(Math.log10(props.mean))}
        x2={xOf(Math.log10(props.mean))}
        y1={pad.t}
        y2={H - pad.b}
        stroke={C.inkMuted}
        strokeWidth={1.5}
        strokeDasharray="4 3"
      />
      <text
        x={labelX(Math.log10(props.mean))}
        textAnchor={labelAnchor(Math.log10(props.mean))}
        y={pad.t + 28}
        fontSize={12}
        fill={C.inkMuted}
        fontFamily={MONO}
      >
        mean {fmtQalys(props.mean)}
      </text>
      {ticks.map((t, i) => (
        <text
          key={t}
          x={xOf(t)}
          y={H - 8}
          fontSize={11}
          fill={C.inkMuted}
          textAnchor={i === 0 ? "start" : i === ticks.length - 1 ? "end" : "middle"}
        >
          {fmtQalys(Math.min(Math.pow(10, t), Number.MAX_VALUE))}
        </text>
      ))}
    </svg>
  );
}

// Concise display names (the model labels are long; drop prefixes/parentheticals).
const SHORT_LABELS: Record<string, string> = {
  health_mental: "Mental & behavioral health",
  health_coverage: "Health insurance & access",
  health_chc: "Community health centers",
  econ_cash: "Cash & financial security",
  econ_food: "Food security",
  econ_housing: "Housing & homelessness",
  econ_workforce: "Workforce & mobility",
  education: "Education",
  equity_justice: "Equity & justice",
  civic_democracy: "Civic / democracy",
  arts_culture: "Arts & culture",
  environment: "Environment / climate",
  other_community: "Other / general community",
};

// Map full model labels -> short labels, for shortening sensitivity-driver names.
const LABEL_TO_SHORT: Record<string, string> = Object.fromEntries(
  ARCHETYPE_KEYS.map((k, i) => [ARCHETYPES[i].label, SHORT_LABELS[k] ?? ARCHETYPES[i].label]),
);

function shortenDriver(name: string): string {
  let out = name;
  for (const [full, short] of Object.entries(LABEL_TO_SHORT)) out = out.replace(full, short);
  return out;
}

function BreakdownTable(props: { summary: Summary; inputShares: number[] }) {
  const [by, setBy] = useState<"cause" | "geo">("cause");
  const [sort, setSort] = useState<{ col: string; dir: 1 | -1 }>({ col: "qalys", dir: -1 });
  const s = props.summary;
  const meanTotal = Math.max(s.mean, 1);
  const givingUsd = DEFAULT_GIVING;
  const pct = (x: number) => (x >= 0.005 ? `${Math.round(x * 100)}%` : "<1%");
  const exactD = (x: number) => "$" + Math.round(x).toLocaleString("en-US");
  const exactQ = (x: number) => Math.round(x).toLocaleString("en-US") + " QALYs";
  const exactPct = (x: number) => (100 * x).toFixed(2) + "%";
  const noteStyle = { fontSize: "0.68rem", color: C.inkMuted, margin: "0.6rem 0 0", lineHeight: 1.4 } as const;

  const tdNum = { textAlign: "right", fontFamily: MONO, fontSize: "0.78rem", color: C.ink, padding: "0.32rem 0 0.32rem 0.9rem", whiteSpace: "nowrap" } as const;
  const tdLabel = { textAlign: "left", fontSize: "0.8rem", color: C.ink, padding: "0.32rem 0" } as const;
  const rowBorder = { borderBottom: `1px solid ${C.borderSoft}` } as const;

  const switchMode = (k: "cause" | "geo") => {
    setBy(k);
    setSort(k === "cause" ? { col: "qalys", dir: -1 } : { col: "usd", dir: -1 });
  };

  const th = (col: string, label: string, align: "left" | "right" = "right") => {
    const active = sort.col === col;
    return (
      <th
        key={label}
        aria-sort={active ? (sort.dir === 1 ? "ascending" : "descending") : "none"}
        style={{
          textAlign: align,
          fontSize: "0.68rem",
          fontWeight: 600,
          color: active ? C.amberDark : C.inkMuted,
          padding: "0 0 0.4rem" + (align === "right" ? " 0.9rem" : ""),
          borderBottom: `1px solid ${C.border}`,
          whiteSpace: "nowrap",
          cursor: "pointer",
          userSelect: "none",
        }}
      >
        <button
          type="button"
          aria-label={`Sort by ${label}`}
          onClick={() =>
            setSort(active ? { col, dir: (sort.dir * -1) as 1 | -1 } : { col, dir: align === "left" ? 1 : -1 })
          }
          style={{
            border: 0, padding: 0, background: "transparent", color: "inherit",
            font: "inherit", textAlign: "inherit", cursor: "pointer",
          }}
        >
          {label}
          {active ? (sort.dir === 1 ? " ▲" : " ▼") : ""}
        </button>
      </th>
    );
  };

  const pills = (
    <div style={{ display: "flex", gap: 4, marginBottom: "0.85rem" }}>
      {(["cause", "geo"] as const).map((k) => (
        <button
          key={k}
          aria-pressed={by === k}
          onClick={() => switchMode(k)}
          style={{
            fontSize: "0.7rem",
            padding: "0.25rem 0.5rem",
            borderRadius: 6,
            border: `1px solid ${by === k ? C.amberDark : C.border}`,
            background: by === k ? C.amberGlow : "transparent",
            color: by === k ? C.amberDark : C.inkMuted,
            cursor: "pointer",
          }}
        >
          {k === "cause" ? "By cause" : "By geography"}
        </button>
      ))}
    </div>
  );

  const shareByKeyG = new Map(ARCHETYPE_KEYS.map((k, j) => [k, props.inputShares[j]]));

  if (by === "geo") {
    // Decompose the current run by delivery geography: each archetype's
    // dollars and mean QALYs spread over regions by its data-derived
    // regional dollar shares. Within an archetype the model prices all
    // regions identically, so QALYs follow dollars by construction.
    const M = GEO.archetype_region_matrix.matrix as Record<string, Record<string, number>>;
    const regionMeta = GEO.archetype_region_matrix.regions as { key: string; label: string; unspecified: boolean }[];
    const acc = new Map<string, { usd: number; q: number }>();
    for (const r of s.perArchetype) {
      const dollars = (shareByKeyG.get(r.key) ?? 0) * givingUsd;
      const w = M[r.key] ?? {};
      for (const [region, share] of Object.entries(w)) {
        const cur = acc.get(region) ?? { usd: 0, q: 0 };
        cur.usd += dollars * share;
        cur.q += r.meanQalys * share;
        acc.set(region, cur);
      }
    }
    const totalD = [...acc.values()].reduce((a, v) => a + v.usd, 0);
    const totalQ = [...acc.values()].reduce((a, v) => a + v.q, 0);
    const keyFns: Record<string, (r: { label: string; usd: number; q: number }) => number | string> = {
      label: (r) => r.label.toLowerCase(),
      usd: (r) => r.usd,
      qalys: (r) => r.q,
      cpq: (r) => (r.q > 0 ? r.usd / r.q : Infinity),
    };
    const keyFn = keyFns[sort.col] ?? keyFns.usd;
    const rows = regionMeta
      .filter((m) => acc.has(m.key))
      .map((m) => ({ ...m, usd: acc.get(m.key)!.usd, q: acc.get(m.key)!.q }))
      .sort((a, b) => {
        const va = keyFn(a), vb = keyFn(b);
        return (va < vb ? -1 : va > vb ? 1 : 0) * sort.dir;
      });
    return (
      <div>
        {pills}
        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse" }}>
            <thead>
              <tr>
                {[
                  th("label", "Region", "left"),
                  th("usd", "Dollars"),
                  th("usd", "% of $"),
                  th("qalys", "QALYs"),
                  th("qalys", "% of QALYs"),
                  th("cpq", "$/QALY"),
                ]}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.key} style={rowBorder}>
                  <td style={{ ...tdLabel, color: r.unspecified ? C.inkMuted : C.ink, fontStyle: r.unspecified ? "italic" : "normal" }}>
                    {r.label}
                  </td>
                  <td style={{ ...tdNum, color: r.unspecified ? C.inkMuted : C.ink }} title={exactD(r.usd)}>{fmtDollars(r.usd)}</td>
                  <td style={{ ...tdNum, color: r.unspecified ? C.inkMuted : C.ink }} title={exactPct(r.usd / totalD)}>{pct(r.usd / totalD)}</td>
                  <td style={{ ...tdNum, color: r.unspecified ? C.inkMuted : C.ink }} title={exactQ(r.q)}>{fmtQalys(r.q)}</td>
                  <td style={{ ...tdNum, color: r.unspecified ? C.inkMuted : C.ink }} title={exactPct(r.q / totalQ)}>{pct(r.q / totalQ)}</td>
                  <td style={{ ...tdNum, color: r.unspecified ? C.inkMuted : C.ink }} title={r.q > 0 ? exactD(r.usd / r.q) + " per QALY" : ""}>
                    {r.q > 0 ? fmtDollars(r.usd / r.q) : "—"}
                  </td>
                </tr>
              ))}
              <tr>
                <td style={{ ...tdLabel, fontWeight: 600 }}>Total</td>
                <td style={{ ...tdNum, fontWeight: 600 }} title={exactD(totalD)}>{fmtDollars(totalD)}</td>
                <td style={{ ...tdNum, fontWeight: 600 }}>100%</td>
                <td style={{ ...tdNum, fontWeight: 600 }} title={exactQ(totalQ)}>{fmtQalys(totalQ)}</td>
                <td style={{ ...tdNum, fontWeight: 600 }}>100%</td>
                <td style={{ ...tdNum, fontWeight: 600 }} title={exactD(totalD / Math.max(totalQ, 1)) + " per QALY"}>{fmtDollars(totalD / Math.max(totalQ, 1))}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <p style={noteStyle}>
          A by-construction decomposition, not evidence of regional
          differences: within each cause the model prices every delivery
          location identically — the health-&amp;-development routing to
          global anchors is its only geographic pricing — so a cause&apos;s
          QALYs follow its dollars across regions. Geography comes from each
          organization&apos;s reported service locations (equal split; audited
          for the 50 largest &ldquo;global&rdquo;-listed organizations). Italic
          rows are reporting granularity, not places. Click a column to sort;
          hover any figure for its unrounded value.
        </p>
      </div>
    );
  }

  const shareByKey = new Map(ARCHETYPE_KEYS.map((k, j) => [k, props.inputShares[j]]));
  type Row = Summary["perArchetype"][number];
  const dollarsOf = (r: Row) => (shareByKey.get(r.key) ?? 0) * givingUsd;
  const cpqOf = (r: Row) => (r.meanQalys > 0 ? dollarsOf(r) / r.meanQalys : Infinity);
  const keyFns: Record<string, (r: Row) => number | string> = {
    label: (r) => (SHORT_LABELS[r.key] ?? r.label).toLowerCase(),
    usd: dollarsOf,
    qalys: (r) => r.meanQalys,
    cpq: cpqOf,
    evidence: (r) => r.medianCredibility,
  };
  const keyFn = keyFns[sort.col] ?? keyFns.qalys;
  const rows = [...s.perArchetype].sort((a, b) => {
    const va = keyFn(a), vb = keyFn(b);
    return (va < vb ? -1 : va > vb ? 1 : 0) * sort.dir;
  });
  const sumD = s.perArchetype.reduce((a, r) => a + dollarsOf(r), 0);
  return (
    <div>
      {pills}
      <div style={{ overflowX: "auto" }}>
        <table style={{ width: "100%", borderCollapse: "collapse" }}>
          <thead>
            <tr>
              {[
                th("label", "Cause", "left"),
                th("usd", "Dollars"),
                th("usd", "% of $"),
                th("qalys", "QALYs"),
                th("qalys", "% of QALYs"),
                th("cpq", "$/QALY"),
                th("evidence", "Evidence"),
              ]}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.key} style={rowBorder}>
                <td style={tdLabel}>{SHORT_LABELS[r.key] ?? r.label}</td>
                <td style={tdNum} title={exactD(dollarsOf(r))}>{fmtDollars(dollarsOf(r))}</td>
                <td style={tdNum} title={exactPct(dollarsOf(r) / givingUsd)}>{pct(dollarsOf(r) / givingUsd)}</td>
                <td style={tdNum} title={exactQ(r.meanQalys)}>{fmtQalys(r.meanQalys)}</td>
                <td style={tdNum} title={exactPct(r.meanQalys / meanTotal)}>{pct(r.meanQalys / meanTotal)}</td>
                <td style={tdNum} title={r.meanQalys > 0 ? exactD(cpqOf(r)) + " per QALY" : ""}>{r.meanQalys > 0 ? fmtDollars(cpqOf(r)) : "—"}</td>
                <td style={{ ...tdNum, fontFamily: "inherit", fontSize: "0.7rem", color: C.inkMuted }}>
                  {TIER_LABELS[r.tier] ?? r.tier}
                </td>
              </tr>
            ))}
            <tr>
              <td style={{ ...tdLabel, fontWeight: 600 }}>Total</td>
              <td style={{ ...tdNum, fontWeight: 600 }} title={exactD(sumD)}>{fmtDollars(sumD)}</td>
              <td style={{ ...tdNum, fontWeight: 600 }}>100%</td>
              <td style={{ ...tdNum, fontWeight: 600 }} title={exactQ(meanTotal)}>{fmtQalys(meanTotal)}</td>
              <td style={{ ...tdNum, fontWeight: 600 }}>100%</td>
              <td style={{ ...tdNum, fontWeight: 600 }} title={exactD(sumD / meanTotal) + " per QALY"}>{fmtDollars(sumD / meanTotal)}</td>
              <td style={tdNum}></td>
            </tr>
          </tbody>
        </table>
      </div>
      <p style={noteStyle}>
        Dollars: allocation share (the Dirichlet center — the mean) of the{" "}
        {fmtDollars(givingUsd)} total (2026 $). QALYs: mean contribution —
        shares are of the {fmtQalys(s.mean)} mean; the {fmtQalys(s.median)}{" "}
        headline is the median, and only means add. $/QALY: the row&apos;s
        dollars ÷ its QALYs, after the credibility and realization discounts —
        not the raw study anchor. The Total row&apos;s $/QALY is the ratio of
        means; the headline card&apos;s blended figure is the median across
        draws, so they differ slightly. Click a column to sort; Evidence sorts
        by credibility. Hover any figure for its unrounded value.
      </p>
    </div>
  );
}

function Tornado(props: { drivers: Driver[] }) {
  const W = 640;
  const rowH = 26;
  const H = props.drivers.length * rowH + 16;
  const cx = W * 0.62;
  const scale = (W * 0.36) / 1;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label="Sensitivity tornado of input drivers">
      <line x1={cx} x2={cx} y1={4} y2={H - 12} stroke={C.border} />
      {props.drivers.map((d, i) => {
        const y = 8 + i * rowH;
        const w = Math.abs(d.rho) * scale;
        const x = d.rho >= 0 ? cx : cx - w;
        return (
          <g key={d.name}>
            <rect x={x} y={y} width={w} height={rowH - 10} rx={2} fill={d.rho >= 0 ? C.amber : C.inkSoft} opacity={0.85} />
            <text
              x={d.rho >= 0 ? cx - 6 : cx + 6}
              y={y + (rowH - 10) / 2 + 4}
              fontSize={11}
              fill={C.inkSoft}
              textAnchor={d.rho >= 0 ? "end" : "start"}
            >
              {(() => {
                const n = shortenDriver(d.name);
                return n.length > 42 ? n.slice(0, 41) + "…" : n;
              })()}
            </text>
            <text x={x + (d.rho >= 0 ? w + 4 : -4)} y={y + (rowH - 10) / 2 + 4} fontSize={10} fontFamily={MONO} fill={C.inkMuted} textAnchor={d.rho >= 0 ? "start" : "end"}>
              {d.rho >= 0 ? "+" : ""}
              {d.rho.toFixed(2)}
            </text>
          </g>
        );
      })}
    </svg>
  );
}
