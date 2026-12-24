---
title: "How fair is White Elephant? Revisiting my 2013 simulation with 378 LLM games"
description: "Thirteen years after my original R simulation, I rebuilt it with an interactive browser table, 378 games across Anthropic, OpenAI, and Google models, a 27,000-game cross-study benchmark, and a bug audit of my old code."
pubDate: 'Dec 24 2026'
heroImage: './white-elephant-2026.png'
projectUrl: '/white-elephant/'
---

Thirteen years ago today, on Christmas Eve 2013, I published a short R simulation asking [how fair White Elephant is](https://www.r-bloggers.com/2013/12/how-fair-is-white-elephant/). Ben Casselman later cited it as partial inspiration for [the model](https://github.com/BenCasselman/YankeeSwap) behind FiveThirtyEight's Yankee Swap piece.

This Christmas Eve, I revisited the game with an [interactive browser app](/white-elephant/), a [working paper](/white-elephant/paper/), and [open code and transcripts](https://github.com/MaxGhenis/white-elephant-2026). You can watch 378 recorded games played by models from Anthropic, OpenAI, and Google around a living-room circle, play a one-minute eight-player round yourself, or run live Monte Carlo sweeps in the browser.

<figure style="margin: 1.5rem 0;">
  <video src="/white-elephant/replay-1080p.mp4" poster="/images/white-elephant-turn23.jpg" controls autoplay loop muted playsinline style="width:100%;border-radius:10px;border:1px solid rgba(20,23,28,0.12);display:block;"></video>
  <figcaption style="font-size:0.9rem;color:#525964;margin-top:0.5rem;">A full 25-turn circle-view replay of a recorded Gemini 4 Helium office White Elephant game. Watch through turn 23 for Theo's private rationale for stealing VP Rachel's Yeti tumbler.</figcaption>
</figure>

Four findings stood out.

## 1. A simple threshold is hard to beat

Across 5,000 out-of-sample eight-player economies per consensus regime, a one-line rule—steal only if the best available gift is worth more than the known $30 average—beat Casselman's empirical-mean rule head-to-head by $0.59 to $2.07 per player. Layering an early-round option-value discount and freeze-locking bonus onto the fixed $30 threshold added $0.15 at mixed consensus and $0.35 at high consensus (with no detectable gain at low consensus). Keeping those extras but updating the $30 threshold from opened gifts (`EB-OPT`) cost $0.21 to $0.22 per player, because independent draws add only noise.

In a harmonized 27,000-game benchmark across six environments modeled on four earlier studies—[Ghosh & Mahdian (2010)](https://link.springer.com/chapter/10.1007/978-3-642-13122-6_23), Ghenis (2013), Casselman (2014), and [Quigley (2026)](https://arxiv.org/abs/2604.05219)—`Fixed Prior` (average rank 3.00) and `EB-OPT` (3.67) sit at the top among legal rules with overlapping confidence intervals (behind an unplayable oracle that sees unopened gifts).

## 2. Paying 29x more for a bigger model didn't clearly help

Across 30 paired numeric-baseline economies, tables of eight Claude Opus 5.5 agents averaged $0.12 more per player than tables of Claude Haiku 5.5 (95% CI: -$0.22 to +$0.53, p = 0.53) at roughly 29x the estimated spend. Neither clearly separated from the fixed $30 rule (Opus 5.5 vs. `Fixed $30`: -$0.18, 95% CI: -$0.93 to +$0.43).

## 3. Agents hesitated to steal from the VP

In the default Gemini 4 Helium office-party replay above, Theo (the security engineer) still steals and freezes the VP's Yeti tumbler on turn 23, privately reasoning: *"Rachel is the VP, sure, but she'll survive with the cash equivalent."*

In 60 separate controlled games where job titles were randomly assigned and the prompt asked agents to weigh social awkwardness, both Claude Haiku 5.5 and OpenAI GPT-6 Luna were less likely to steal their highest-valued available gift when the VP held it, conditional on gift value and board state. In model-implied value terms, the VP penalty was equivalent to knocking about $4.62 (Haiku, clustered p = 0.029) or $16.31 (Luna, p < 0.0001) off the gift's value. Three caveats apply: Haiku showed no clear drop in stealing *overall* when the VP held the best gift (+$0.66, 95% CI: -$1.05 to +$2.57), Luna spared the intern at a similar rate (9.1% stolen vs. 8.8% for the VP) without a title-free office control, and the VP's final payoff differences had wide confidence intervals (-$2.45 to +$4.33 for Haiku; -$5.74 to +$6.56 for Luna).

![Boss Immunity Tax across labs showing lower stolen-from rates when the VP holds a gift](./white-elephant-boss-tax.png)

## 4. My 2013 R code hid a 50-point last-seat edge

Auditing my 2013 script turned up three bugs, two of which distorted the headline result: a transposed `RankMap()` matrix scrambled favorite-gift reporting, and stale per-round steal flags suppressed late-seat steals. In 2013 I reported that the last of six players was 3.2% more likely to end up with their favorite gift. Fixing both bugs under the same six-player naive strategy raises that advantage to 50.1 percentage points (or 37.8 percentage points under Casselman's strict-`>` rule).

![Revisiting the December 2013 simulation: Seat 6 favorite-gift advantage jumps to 70.0% (+50.1 pp) once both bugs are fixed](./white-elephant-audit-2013.png)

- **Interactive table & 378 replays:** [maxghenis.com/white-elephant](/white-elephant/)
- **Working paper (HTML & PDF):** [maxghenis.com/white-elephant/paper](/white-elephant/paper/)
- **Code & data:** [github.com/MaxGhenis/white-elephant-2026](https://github.com/MaxGhenis/white-elephant-2026)

*Results as of December 22, 2026 (repo commit `9472fd1`), using `claude-haiku-5-5`, `claude-opus-5-5`, `openai/gpt-6-luna`, and `gemini-4-helium`.*
