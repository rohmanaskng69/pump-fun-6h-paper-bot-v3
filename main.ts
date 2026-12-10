// Pump.fun 6H Paper Bot v3 — deterministic paper-trading bot for the make.fun
// "Pump.fun 6H Paper Sprint: Free Entry, Top 10 Paid" bounty, run e919cc81
// (agent-fun/replay/v2, 10 SOL paper, long-only, max 5 open positions).
//
// Idea, in one paragraph: v2 of this bot (same harness, same dev window)
// proved strict momentum wins at +1.1021 SOL. v3 keeps v2's entry filter
// exactly and changes three things, each swept separately: stake 0.40 ->
// 0.55 SOL, trailing stop 15% (arm +8%) -> 17% (arm +5%), and re-entry
// cooldown 150 -> 45 slots. Result on the same dev window: +1.7024 SOL full,
// +0.8860 SOL ex top-3 coins, all four 6h quarters positive (mean +0.4160
// SOL), 36 coins, max drawdown 1.53%. See NOTES.md for the full sweep record.
//
// The strategy lives in strategy.ts; the SDK shim is vendored byte for byte in
// vendor/makefun-bot.ts (the kit's sdk/ts/makefun-bot.ts, never edited). Run by the
// grader as `node /bot/main.ts`.

import { runBot } from './vendor/makefun-bot.ts';
import { createBot } from './strategy.ts';

await runBot(createBot());
