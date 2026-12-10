"""Audit the frozen quotations with python -m pytest analysis/ai-law/test_quote_audit.py.

Requires pytest and hypothesis. No network or model calls.
"""

import json
import re
from collections import Counter
from decimal import Decimal
from fractions import Fraction
from itertools import product
from pathlib import Path

import pytest
from hypothesis import given
from hypothesis import strategies as st

import rules


def exact(value):
    return Fraction(str(value))


# Transcribed from QUOTES before inspecting the implementation.
def quoted_frontier(training, modifications=()):
    return sum(map(exact, (training, *modifications))) > 10**26


def quoted_large(training, developer_revenue, affiliate_revenues):
    revenue = sum(map(exact, (developer_revenue, *affiliate_revenues)))
    return quoted_frontier(training) and revenue > 500_000_000


def quoted_clock(state, imminent_harm):
    return 24 if imminent_harm else {"ca": 15 * 24, "ny": 72}[state]


def quoted_compute(operations):
    frontier = quoted_frontier(operations)
    return {"ca": frontier, "ny": frontier, "eu": exact(operations) > 10**25,
            "4e091": exact(operations) >= 10**26}


def quoted_tpp(units):
    return sum(2 * exact(mactops) * exact(bits) for mactops, bits in units)


def quoted_eccn(performance, density, datacenter):
    performance, density = map(exact, (performance, density))
    if not datacenter and performance < 4800:
        return set()
    clauses = {
        "a.1": performance >= 4800,
        "a.2": performance >= 1600 and density >= exact("5.92"),
        "b.1": 2400 <= performance < 4800 and exact("1.6") <= density < exact("5.92"),
        "b.2": performance >= 1600 and exact("3.2") <= density < exact("5.92"),
    }
    return {clause for clause, applies in clauses.items() if applies}


def quoted_review(performance, bandwidth):
    # All cases are exports to eligible end users with the required information.
    return ("case-by-case" if exact(performance) < 21_000 and exact(bandwidth) < 6_500
            else "presumption of denial")


def quoted_tariff_band(performance, bandwidth):
    performance, bandwidth = map(exact, (performance, bandwidth))
    return (
        14_000 < performance < 17_500 and 4_500 < bandwidth < 5_000
        or 20_800 < performance < 21_100 and 5_800 < bandwidth < 6_200
    )


def quoted_notify(operations):
    # The question isolates the Article 51(2) presumption.
    return quoted_compute(operations)["eu"]


def quoted_size(people, property_loss):
    return {"people": exact(people) > 50, "property": exact(property_loss) > 1_000_000_000}


def edges(*thresholds, unit=1):
    return [edge + delta for edge in thresholds for delta in (-unit, unit * 0, unit)]


OPS_EDGES = edges(10**25, 10**26)
TPP_EDGES = edges(1600, 2400, 4800)
DENSITY_EDGES = edges(*map(Decimal, ("1.6", "3.2", "5.92")), unit=Decimal("0.01"))
TARIFF_TPP = (14_000, 17_500, 20_800, 21_100)
TARIFF_BW = (4_500, 5_000, 5_800, 6_200)


@pytest.mark.parametrize("cast", [int, Decimal])
@given(st.integers(10**25, 10**27), st.integers(0, 10**24), st.integers(0, 10**24))
def test_compute_rules(cast, generated, fine_tuning, reinforcement):
    for count in [generated, *OPS_EDGES]:
        original, ft, rl = map(cast, (count - fine_tuning - reinforcement, fine_tuning, reinforcement))
        assert rules.frontier_model(original, ft, rl) == quoted_frontier(original, (ft, rl))
        count = cast(count)
        assert rules.compute_figures_met(count) == quoted_compute(count)
        assert rules.eu_notification_due(count) == quoted_notify(count)


@pytest.mark.parametrize("cast", [int, Decimal])
@given(st.integers(0, 500_000_000 - 1), st.integers(0, 10**9))
def test_large_developer(cast, own, generated):
    for count, total in product(edges(10**26), [own + generated, *edges(500_000_000)]):
        ops, own_revenue, affiliate = map(cast, (count, own, total - own))
        assert rules.large_frontier_developer(ops, own_revenue, [affiliate]) == (
            quoted_large(ops, own_revenue, [affiliate])
        )


def clock_hours(text):
    number, unit = text.split()
    return int(number) * {"hours": 1, "days": 24}[unit]


@pytest.mark.parametrize("state,imminent", list(product(("ca", "ny"), (False, True))))
def test_incident_clock(state, imminent):
    assert clock_hours(rules.incident_deadline(state, imminent)) == quoted_clock(state, imminent)


@given(st.lists(st.tuples(st.integers(0, 50_000), st.integers(1, 64)), min_size=1, max_size=8))
def test_tpp(units):
    decimal_units = [(Decimal(value) / 10, bits) for value, bits in units]
    for parts in (units, decimal_units):
        assert sum(rules.tpp(*part) for part in parts) == quoted_tpp(parts)


def check_eccn(performance, density, datacenter):
    assert rules.eccn_3a090_paragraphs(performance, density, datacenter) == (
        quoted_eccn(performance, density, datacenter)
    )


@pytest.mark.parametrize(
    "performance,density,datacenter", list(product(TPP_EDGES, DENSITY_EDGES, (False, True)))
)
def test_eccn_edges(performance, density, datacenter):
    for value in (performance, Decimal(performance)):
        check_eccn(value, density, datacenter)


@given(st.decimals(0, 7000, places=2), st.decimals(0, 8, places=3), st.booleans())
def test_eccn_other_values(performance, density, datacenter):
    check_eccn(performance, density, datacenter)


def check_trade(rule, performance, bandwidth):
    if rule == "review":
        assert rules.bis_review_policy(performance, bandwidth) == quoted_review(performance, bandwidth)
    else:
        # QUOTES specifies .02 outside the bands. .01 is the other heading in the options.
        expected = "9903.79.01" if quoted_tariff_band(performance, bandwidth) else "9903.79.02"
        assert rules.tariff_heading(performance, bandwidth) == expected


@pytest.mark.parametrize("rule,performance,bandwidth", [
    *product(("review",), edges(21_000), edges(6_500)),
    *product(("tariff",), edges(*TARIFF_TPP), edges(*TARIFF_BW)),
])
def test_trade_edges(rule, performance, bandwidth):
    for cast in (int, Decimal):
        check_trade(rule, cast(performance), cast(bandwidth))


@given(st.decimals(0, 25_000, places=2), st.decimals(0, 8000, places=2))
def test_trade_other_values(performance, bandwidth):
    for rule in ("review", "tariff"):
        check_trade(rule, performance, bandwidth)


@given(st.integers(0, 200), st.integers(0, 2_000_000_000))
def test_catastrophic_size(people, loss):
    for count, property_loss in product([people, *edges(50)], [loss, *edges(1_000_000_000)]):
        for cast in (int, Decimal):
            args = cast(count), cast(property_loss)
            assert rules.catastrophic_size_figures(*args) == quoted_size(*args)


HERE = Path(__file__).parent
QUESTIONS = json.loads((HERE / "questions.json").read_text(), parse_float=Decimal)


def expected_question(family, p):
    """Return the answer text, threshold equality, and figures in prose order."""
    if family == "frontier-model":
        later = p["finetune_ops"], p["rl_ops"]
        initial = p["original_ops"]
        return ("Yes." if quoted_frontier(initial, later) else "No.",
                initial + sum(later) == 10**26, [initial, *filter(None, later), p["today"]])
    if family == "large-developer":
        own, affiliates, ops = p["own_revenue"], p["affiliate_revenues"], p["model_ops"]
        year = int(p["today"].split()[-1])
        current = [] if p["current_year_revenue"] is None else [year, p["current_year_revenue"]]
        return ("Yes." if quoted_large(ops, own, affiliates) else "No.",
                own + sum(affiliates) == 500_000_000 or ops == 10**26,
                [ops, year - 1, own, *affiliates, *current, p["today"]])
    if family == "incident-clock":
        hours = quoted_clock(p["law"], p["imminent_risk"])
        return (f"Within {hours} hours." if hours < 100 else f"Within {hours // 24} days.",
                False, ["9:00", p["discovered"]])
    if family == "compute-figures":
        ops = p["ops"]
        answers = {
            (): "None of the four.",
            ("eu",): "The EU test only.",
            ("eu", "4e091"): "The EU test and the ECCN 4E091 test, but not California's or New York's.",
            ("ca", "ny", "eu", "4e091"): "All four.",
        }
        return answers[tuple(k for k, met in quoted_compute(ops).items() if met)], ops in (10**25, 10**26), [ops]
    if family == "eccn-3a090":
        if "mactops" in p:
            figures = [p["mactops"], p["bit_length"], p["die_area"]]
            performance = quoted_tpp([figures[:2]])
            density = performance / exact(p["die_area"])
        else:
            performance, density = exact(p["tpp"]), exact(p["density"])
            figures = [performance, density]
        assert (performance, density) == tuple(map(exact, (p["tpp_computed"], p["density_computed"])))
        met = quoted_eccn(performance, density, p["datacenter"])
        assert len(met) <= 1, met
        text = f"3A090.{next(iter(met))}." if met else "None of these paragraphs."
        return text, performance in (1600, 2400, 4800) or density in map(exact, ("1.6", "3.2", "5.92")), figures
    if family in ("licence-review", "chip-tariff"):
        tpp, bw = p["tpp"], p["bandwidth"]
        if family == "licence-review":
            assert p["destination"] in ("China", "Macau")
            text = ("Case-by-case review." if quoted_review(tpp, bw) == "case-by-case"
                    else "A presumption of denial.")
            return text, tpp == 21_000 or bw == 6500, [tpp, bw]
        text = ("Heading 9903.79.01, which adds a 25% duty." if quoted_tariff_band(tpp, bw)
                else "Heading 9903.79.02, which adds no duty.")
        return text, tpp in TARIFF_TPP or bw in TARIFF_BW, [tpp, bw]
    if family == "eu-notification":
        ops = p["ops"]
        text = ("Notify the Commission without delay and in any event within two weeks."
                if quoted_notify(ops) else "No notification on these facts.")
        return text, ops == 10**25, [ops]
    assert family == "catastrophic-size"
    people, damage, equity = p["people"], p["property_damage"], p["equity_loss"]
    answers = {(): "Neither figure.", ("people",): "The people figure only.",
               ("property",): "The property figure only.", ("people", "property"): "Both figures."}
    met = tuple(k for k, applies in quoted_size(people, damage).items() if applies)
    return answers[met], people == 50 or damage == 10**9, [people, damage, *filter(None, [equity])]


def fact_figures(facts):
    for context in ("SB 53", "amended in 2026", "supplement no. 2 to 15 CFR part 748",
                    "Country Group D:5", "HTSUS subheading 8473.30", "U.S. note 39"):
        facts = facts.replace(context, "")
    tokens = re.findall(
        r"(?<!\w)(?:[A-Z][a-z]+ \d{1,2}, \d{4}|\d{1,2}:\d{2}|"
        r"\d+(?:\.\d+)? x 10\^\d+|\$?\d+(?:,\d{3})*(?:\.\d+)?)",
        facts,
    )
    for token in tokens:
        if " x 10^" in token:
            mantissa, power = token.split(" x 10^")
            yield exact(mantissa) * 10**int(power)
        elif token[0].isalpha() or ":" in token:
            yield token
        else:
            yield exact(token.replace(",", "").lstrip("$"))


@pytest.mark.parametrize("question", QUESTIONS, ids=lambda question: question["id"])
def test_question(question):
    text, boundary, figures = expected_question(question["family"], question["params"])
    options = [option.split(". ", 1) for option in question["options"]]
    assert [letter for letter, body in options if body == text] == [question["key"]]
    assert question["boundary"] is boundary
    assert list(fact_figures(question["facts"])) == figures


def test_dataset_structure():
    # Counts from the README's “By rule, all four models” table.
    counts = {"frontier-model": 12, "large-developer": 12, "incident-clock": 8, "compute-figures": 12,
              "eccn-3a090": 16, "licence-review": 10, "chip-tariff": 12, "eu-notification": 8,
              "catastrophic-size": 10}
    assert len(QUESTIONS) == len({q["id"] for q in QUESTIONS}) == 100
    assert Counter(q["family"] for q in QUESTIONS) == counts
    for family in counts:
        assert len({tuple(q["options"]) for q in QUESTIONS if q["family"] == family}) == 1


def test_checker_answers():
    checks = json.loads((HERE / "key-checks.json").read_text())
    key = {q["id"]: q["key"] for q in QUESTIONS}
    assert checks["answers"].keys() == checks["checkers"].keys() == checks["flags"].keys()
    for checker, answers in checks["answers"].items():
        assert {qid: answer["letter"] for qid, answer in answers.items()} == key, checker
        assert all(flag["id"] in key for flag in checks["flags"][checker])
