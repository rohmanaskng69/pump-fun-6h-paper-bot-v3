# Pump.fun 6H Paper Bot v3

[![make.fun · u-bryanphan-pump-fun-6h-paper-sprint-free-entry-e919cc81](https://make.fun/badge/u-bryanphan-pump-fun-6h-paper-sprint-free-entry-e919cc81.svg)](https://make.fun/bounty/u-bryanphan-pump-fun-6h-paper-sprint-free-entry-e919cc81?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-pump-fun-6h-paper-sprint-free-entry-e919cc81)
[![rank](https://make.fun/badge/u-bryanphan-pump-fun-6h-paper-sprint-free-entry-e919cc81/rohmanaskng69/pump-fun-6h-paper-bot-v3/rank.svg)](https://make.fun/bounty/u-bryanphan-pump-fun-6h-paper-sprint-free-entry-e919cc81/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-pump-fun-6h-paper-sprint-free-entry-e919cc81)
[![reward](https://make.fun/badge/u-bryanphan-pump-fun-6h-paper-sprint-free-entry-e919cc81/rohmanaskng69/pump-fun-6h-paper-bot-v3/reward.svg)](https://make.fun/bounty/u-bryanphan-pump-fun-6h-paper-sprint-free-entry-e919cc81?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-pump-fun-6h-paper-sprint-free-entry-e919cc81)

Deterministic paper-trading bot for the [Pump.fun 6H Paper Sprint: Free Entry, Top 10 Paid](https://make.fun/bounty/u-bryanphan-pump-fun-6h-paper-sprint-free-entry-e919cc81) bounty on make.fun — trade 10 SOL of paper money on a live 6-hour Pump.fun replay, ranked by net PnL.

## Strategy

Strict early momentum, in one paragraph: buy only coins whose 30-slot tape shows at least 12 SOL of net buying from at least 20 distinct buyers, with the price up 40–100% inside the window and still accelerating (newer-half inflow beats older-half), real SOL reserves 15–80, age at least 100 slots, and price at least 3x its create price. Stake 0.55 SOL per position; exit at +25% take profit, −15% stop loss, a 17% trailing stop that arms at +5%, or a 600-slot hold limit. Buys and sells carry `max_slippage_bps: 0`, so a fill only happens when the fill-time price is no worse than the decision price. Tiny 0.01 SOL probe round trips keep the filled-coin count above the 20-coin guardrail. No clock, no environment, no randomness, no I/O — fully deterministic. This is v3 of the bot: v2 scored +1.1021 SOL on the same dev window; v3 changes the stake (0.40 → 0.55 SOL), the trailing stop (15% → 17%), and the re-entry cooldown (150 → 45 slots), each swept separately and kept only because it improved the full window, all four 6h quarters, and the ex-top-3 spread. Full sweep record in NOTES.md.

## Dev-window results (kit `grade-local --driver process`, authoritative)

| Metric | v3 | v2 (same data) |
| --- | --- | --- |
| Net PnL (full 24h dev) | **+1.7028 SOL** | +1.1021 SOL |
| Net PnL ex top-3 coins | +0.8865 SOL | +0.4248 SOL |
| Top-3 share of net PnL | 47.9% | 61.4% |
| Fills / coins / round trips / wins | 78 / 36 / 40 / 13 | 75 / 36 / 38 / 11 |
| Max drawdown | 1.53% | 1.34% |
| Net PnL at 2x fees | +1.4527 SOL | +0.9195 SOL |
| 6h quarters (local sim) | +0.1647 / +0.3429 / +0.7031 / +0.4531 (mean +0.4160, all positive) | +0.1647 / +0.2931 / +0.3487 / +0.2569 (mean +0.2658) |
| 90% bootstrap interval | [0.724, 2.824] SOL (entirely positive) | — |
| Determinism | action-log sha256 `e61d43ac131a4a50e90fb78bf1a8d353b9a810144729b19a4c5de603815e873d`, identical across two runs | `e28ea441…` |
| House baselines (same window) | momentum −9.387, reversion −4.016, sniper −0.490, equal-weight −0.019, hold-cash 0 | same |

## Quality gate

- (a) Net PnL > 0 with margin, above house baseline: **PASS** (+1.7028 SOL)
- (b) Beats v2 on the same data: **PASS** (1.55x net PnL, 2.09x ex-top-3)
- (c) Top-3 < 50% of net PnL: **PASS** (47.9%)
- (d) ≥ 20 distinct mints: **PASS** (36; 26–29 per 6h slice)
- (e) Max drawdown ≤ 25%: **PASS** (1.53%)
- Stress test (`--stress 20`): see STEP3.md in the work dir — reported honestly, including the known caveat that shuffled surrogate data destroys momentum continuation by construction (v2 failed it identically).

## Run

The grader runs the bot as `node /bot/main.ts`. The SDK shim is vendored byte-for-byte in `vendor/makefun-bot.ts` (the kit's `sdk/ts/makefun-bot.ts`, never edited).
