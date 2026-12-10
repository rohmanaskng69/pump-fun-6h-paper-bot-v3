# NOTES — Pump.fun 6H Paper Bot v3 (run e919cc81)

## Competition (verified before build, kit CLI status)

- Slug `u-bryanphan-pump-fun-6h-paper-sprint-free-entry-e919cc81`, title
  "Pump.fun 6H Paper Sprint: Free Entry, Top 10 Paid"
- Free entry (`entry_fee: null`), `can_submit: true`, day cap 5 left, 0 entries
  made. Opens 2026-12-10T06:20:58Z, deadline 2026-12-11T18:25:00Z
  (12 Dec 2026 01:25 WIB). $2 USDC, 10 paid places
  (1st $0.62 / 2nd $0.36 / 3rd $0.24 / 4th $0.18 / 5th $0.14 / 6th $0.12 /
  7th $0.10 / 8th $0.09 / 9th $0.08 / 10th $0.07).
- Harness `pumpfun-replay/v2`, template `pumpfun-replay`, dataset
  `pumpfun-forward-6h`, metric `net_pnl`, min 20 distinct mints,
  max drawdown 50%, round trip ≥ 0.01 SOL, 10 SOL paper, max 5 open positions,
  max 1% of real reserve per order, 2-slot latency, 95+30 bps curve fees.
- Dataset sha256 `b661ceee26070f1f07eced009b43dda699e1e96d40a6724c7e72273b1e3715a9`
  — IDENTICAL to the v2 run's dataset, so v2/v3 numbers are directly comparable.
- Skills used: `pump-fun-paper-trading` (primary), `trading-bot-strategy`
  (backtest discipline), `makefun_bounty_entries` (hasil-dulu hard gate),
  `loss-autopsy` (pipeline gate: run the bot in grader conditions and check
  the output the gate reads — here the gate reads the action log / net PnL,
  no entry.txt file is involved for this template).

## Strategy (repo/strategy.ts, own full write — not a copy of v2)

Strict momentum, v2's entry filter kept exactly. 30-slot tape, net inflow
≥ 12 SOL from ≥ 20 distinct buyers, +40–100% rise, accelerating, real SOL
15–80, age ≥ 100 slots, price ≥ 3x create. Stake 0.55 SOL; exit +25% TP /
−15% stop / 17% trailing (arm +5%) / 600-slot hold. Buys+sells at
`max_slippage_bps: 0`. Probes: 0.01 SOL round trips, target 24 coins, no
fills target, sell at any price. Deterministic (no clock/env/random/IO,
insertion-ordered maps only). v3 changes vs v2: stake 0.40→0.55, trail
15%/arm 8%→17%/arm 5%, cooldown 150→45 slots, exposure cap 2→3 SOL.

## Local sim (kit pilot sim.ts, agrees with grade-local to ~0.0004 SOL)

Sweeps in stages (each combo: full 24h + 4× 6h quarters + exTop3). ~70 combos
total across sweep1–sweep7.ts. Full table in the sweep files; headline moves:

| Stage | Best combo | Full | exTop3 | meanQ | Notes |
| --- | --- | --- | --- | --- | --- |
| anchor (= v2 exact) | stake .40, trail 15/8, cool 150 | +1.1019 | +0.4246 | +0.2658 | reproduces v2 in sim |
| 1 scale | stake .50 exp 3 | +1.2357 | +0.4693 | +0.2993 | stake .60 worse (1.0978) — cap noise |
| 2 stake fine | stake .55 exp 3 | +1.2640 | +0.4760 | +0.3063 | .52: 1.2521, .58: 1.0962 (lost a trip) |
| 3 exits | trail 20/arm 5 | +1.3302 | +0.5422 | +0.3229 | TP 20/30/35 all < TP 25; trail 12 worse |
| 4 trail+pyr | trail 18/arm 5 + pyr | +1.4937 | +0.5970 | +0.3638 | pyramid later REJECTED (see below) |
| 5 trail fine | trail 17 + pyr .55 | +1.5955 | +0.6084 | +0.3864 | single-coin artifact (diag.ts) |
| 6 no-pyr | trail 17, cool 60 | +1.6912 | +0.8860 | +0.4132 | cooldown step, not spike |
| 7 cooldown | trail 17, cool 45 | +1.7024 | +0.8860 | +0.4160 | cool 30/45/60 plateau |

## Rejected (measured, not guessed)

- Pyramid adds on open winners: +0.20 SOL, but diag.ts proves the whole gain
  came from ONE add on the single biggest winner (6W1cSeNG, +0.1991 SOL) and
  top-3 share rose to 61.9%. Dropped — a one-coin artifact, not a strategy.
- Partial take-profit (clean implementation, sell 50% at +25% or +50%):
  +1.2550 / +1.2945 vs +1.3302 without. Confirms v2's rejection.
- Freshness filter (last-10-slot net inflow > 0): zero effect — the
  acceleration test already implies it. Dropped.
- Entry loosen/tighten: net 10 (+1.2098), net 15 (+0.6868), buyers 25
  (+1.0706), minUp 50% (+0.8857), maxUp 150% (+1.2444), window 25 (+0.3505),
  window 35 (+1.1577), age 60 (+0.4199) — all worse. Entry filter untouched.
- Stop −10%: worse at chosen cooldown (+1.5135 vs +1.6912). Post-graduation
  dip: impossible — 0 TradeEvents after CompleteEvent (35 completes, all
  force-close). Early entry: catastrophic (v2 + re-confirmed).
- Stake 0.58/0.60/0.65/0.80/1.00: no clean plateau above 0.55; differences are
  1–2 trips flipping on the 1% order cap. 0.55 chosen as the top of the
  0.50–0.55 plateau, not a spike pick.

## Grade-local (authoritative, --driver process)

- Net PnL **+1.702835555 SOL** (return +17.03%), Sharpe 0.467, Sortino 10.53,
  max DD 1.53%, win rate 32.5%, 40 round trips, 78 fills, 36 distinct mints.
- 2x fees: **+1.452652852 SOL**. 90% bootstrap interval [0.724, 2.824] SOL —
  entirely positive. Valid: true.
- Determinism: action-log sha256
  `e61d43ac131a4a50e90fb78bf1a8d353b9a810144729b19a4c5de603815e873d`,
  identical across two runs; net PnL identical to the lamport.
- Concentration (from per_token): top-3 = 0.8164 SOL = 47.9% of net,
  ex-top-3 = +0.8865 SOL. Passes the skill's literal <50% rule (v2: 61.4%).
- Baselines on the same window (v2's numbers, same dataset): momentum
  −9.387, reversion −4.016, sniper −0.490, equal-weight −0.019, hold-cash 0.
- Stress test (`--stress 20`): **FAILS the skill's stress rule** — median
  −0.7927 SOL, p10 −1.5677, p90 −0.1626, 18/20 copies lost money, dev score
  above 20/20 copies, both grader warnings ("dev score above 90% of copies",
  "half or more of copies lost money"). **Context (measured): v2 fails the
  identical test the same way** (median −0.5658, 19/20 losing) — shuffled data
  destroys momentum continuation by construction, and stress losses scale
  linearly with stake (v2 median × 1.375 stake ratio ≈ v3 median −0.78 vs
  actual −0.79). It is a property of the momentum family on this window, not
  a v3-specific defect. It does NOT change gate (a)–(e), which all pass — but
  the parent must weigh it: if the final window regime differs from dev, the
  0.55 SOL stake loses ~1.4x v2's stake on a bad window. Honest final-window
  expectation is the 6h quarter mean +0.4160 SOL (all four quarters positive),
  not the +1.7028 full-window sum.

## Hard gate verdict (hasil-dulu, metric)

- (a) net_pnl > 0 with margin, above house baseline: PASS (+1.7028 SOL)
- (b) better than v2 on same data: PASS (1.55x net, +0.60 SOL; ex-top-3
  2.09x; quarter mean 1.56x)
- (c) top-3 < 50% of net PnL: PASS (47.9%; ex-top-3 +0.8865 SOL)
- (d) ≥ 20 distinct mints: PASS (36 full; 26–29 per 6h slice)
- (e) max DD ≤ 25%: PASS (1.53%)
- Stress: reported honestly in STEP3.md (same caveat as v2 if it fails —
  shuffled data destroys momentum continuation by construction).

## Files

- `repo/` — main.ts, strategy.ts, README.md, NOTES.md, LICENSE (MIT),
  vendor/makefun-bot.ts (kit SDK byte-for-byte), .makefun/owner.json
- Research scaffolding (not submitted): cand3.ts, sweep.ts, sweep1–7.ts,
  diag.ts, verify-final.ts, tools/sim.ts (kit pilot tool), vendor/
- Kit: `u-bryanphan-pump-fun-6h-paper-sprint-free-entry-e919cc81-kit/`
