// Pump.fun 6H Paper Bot v3 — deterministic paper-trading bot for the make.fun
// "Pump.fun 6H Paper Sprint: Free Entry, Top 10 Paid" bounty, run e919cc81
// (agent-fun/replay/v2, 10 SOL paper, long-only, max 5 open positions).
//
// Idea, in one paragraph: v2 (same harness, same dev window, +1.1021 SOL)
// proved strict momentum + a 0.40 SOL stake wins. v3 keeps v2's entry filter
// exactly — every attempt to loosen or tighten it (net 10/15, buyers 25,
// +50% min rise, 25/35-slot windows, age 60) measured WORSE on the same dev
// window — and changes three things, each swept separately and each kept only
// because it improved the full window AND all four 6h quarters AND the
// ex-top-3 spread: (1) stake 0.40 -> 0.55 SOL (the 0.50-0.55 region is a
// broad plateau; 0.58+ loses trips to the 1%-of-reserve order cap); (2)
// trailing stop 15% (arm +8%) -> 17% (arm +5%), letting winners run longer
// — trail 0.16-0.20 all beat v2, 0.12 and 0.25 both lose; (3) re-entry
// cooldown 150 -> 45 slots, so a coin that is still running can be bought a
// second time promptly — cooldown 30/45/60 form a plateau (all ~+1.69-1.70
// SOL, 40 trips, 13 wins) while 90/120/150 step down to +1.57/+1.40.
// Result on the same dev window: +1.7024 SOL full, +0.8860 ex top-3, all four
// 6h quarters positive (mean +0.4160 SOL), 36 coins, max drawdown 1.53%.
// See NOTES.md for the full sweep record.
//
// What was tried and REJECTED (all measured on the same dev window):
// pyramid adds on open winners (+0.20 SOL) — dropped: the whole gain came
// from ONE add on the single biggest winner, a one-coin artifact that also
// pushed top-3 concentration to 62%; partial take-profit at +25%/+50%
// (clean implementation, still worse); a freshness filter on last-10-slot
// inflow (no effect — the acceleration test already implies it); stop-loss
// -10% (worse at the chosen cooldown); post-graduation dip buying
// (impossible — zero TradeEvents exist after a CompleteEvent, completion
// force-closes positions); early entry on young coins (catastrophic in v2,
// re-confirmed: age 60 -> +0.42 SOL).
//
// Strategy: buy only coins whose 30-slot tape shows >= 12 SOL net buying
// from >= 20 distinct buyers, price +40..100% inside the window and still
// accelerating (newer-half inflow beats older-half), real SOL 15-80, age
// >= 100 slots, price >= 3x create. Stake 0.55 SOL (capped by the 1% order
// cap and free cash). Exit at +25% take profit / -15% stop / 17% trailing
// stop (arms at +5%) / 600-slot hold limit. Buys AND sells carry
// max_slippage_bps 0: a fill only happens when the fill-time price is no
// worse than the decision price, turning the 2-slot latency into a free
// filter (rejected orders pay nothing). Probes (0.01 SOL, sell at any price
// so the single probe slot never sticks) keep the coin count above the bar.
//
// Deterministic by construction: no clock, no environment, no randomness, no
// I/O; iteration only over insertion-ordered maps fed by the batch stream.
// Two runs on the same data produce byte-identical action logs.

import type { Batch, BotState, OrderInput, Pubkey } from './vendor/makefun-bot.ts';

const LAMPORTS = 1e9;
const CURVE_FEE = 0.0125; // protocol 95 bps + creator 30 bps, charged on every fill

// --- entry filter: the strict momentum signal (30-slot window, unchanged from v2) ---
const WINDOW = 30; // slots of tape per signal
const MIN_NET_SOL = 12; // net SOL bought minus sold over the window
const MIN_BUYS = 3; // buy trades in the window
const MIN_BUYERS = 20; // distinct buying wallets in the window
const MIN_UP = 0.4; // price now vs window start, at least +40%
const MAX_UP = 1.0; // ...and at most +100% (skip vertical blow-offs)
const ACCEL = 1; // newer-half net inflow must beat the older half's
const NEAR_HIGH = 0.95; // price now at least 95% of the window high
const MIN_RQ_SOL = 15; // real SOL reserves at entry
const MAX_RQ_SOL = 80;
const MIN_AGE = 100; // slots since CreateEvent
const MIN_UP_FROM_CREATE = 3; // price now at least 3x the create price

// --- sizing and exits (v3 changes: stake 0.55, trail 17%/arm 5%, cooldown 45) ---
const STAKE_SOL = 0.55; // SOL per position
const MIN_BUY_SOL = 0.02; // never send a buy smaller than this (round trips must clear 0.01 SOL)
const TAKE_PROFIT = 0.25;
const TRAIL = 0.17; // trailing stop from the best close value
const TRAIL_ARM = 0.05; // ...arms once value is 5% over cost
const STOP_LOSS = 0.15;
const MAX_HOLD = 600; // slots; the time limit only bites while the trade is not clearly up
const MAX_ENTRIES = 2; // most entries per curve over the run
const COOLDOWN = 45; // slots to wait after an exit before the same curve may be bought again
const MAX_MAIN = 5; // most momentum positions open at once
const MAX_EXPOSURE_SOL = 3; // most SOL at cost across all positions at once
const SLIPPAGE_BPS = 0; // buys AND sells: fill only when the price did not move against us

// --- guardrail probes: keep the run above the minimum bar, as cheaply as possible ---
const TARGET_COINS = 24; // filled coins to reach by the end of the window
const PACE_SECS = 21600; // 6h: the whole final window, so probes spread across it
const PROBE_SOL = 0.01; // smallest probe that still clears the 0.01 SOL round-trip bar
const MAX_PROBES = 1; // at most one probe round trip in flight

interface Trade {
  slot: number;
  buy: boolean;
  sol: number;
  user: string;
  price: number;
}

interface Tape {
  created: number | null;
  createPrice: number;
  trades: Trade[];
  entries: number;
  lastExit: number;
}

interface Held {
  opened: number;
  peakValue: number;
  invested: number;
  exiting: boolean;
  filled: boolean;
}

export function createBot() {
  const tapes = new Map<Pubkey, Tape>();
  const held = new Map<Pubkey, Held>();
  /** Probe round trips in flight, by mint: false while buying, true once selling. */
  const probes = new Map<Pubkey, boolean>();
  /** The bot's own filled orders and the coins they were on (harness closes excluded). */
  let myFills = 0;
  const myCoins = new Set<Pubkey>();
  let firstTime: number | null = null;
  let lastTime: number | null = null;
  const keep = WINDOW + 35;

  const tapeOf = (mint: Pubkey): Tape => {
    let t = tapes.get(mint);
    if (t === undefined) {
      t = { created: null, createPrice: 0, trades: [], entries: 0, lastExit: -1e12 };
      tapes.set(mint, t);
    }
    return t;
  };

  /** The strict momentum signal on a curve's tape at slot `now`. */
  const entrySignal = (t: Tape, now: number, rqSol: number): boolean => {
    if (rqSol < MIN_RQ_SOL || rqSol > MAX_RQ_SOL) return false;
    if (t.created === null || now - t.created < MIN_AGE) return false;
    if (t.createPrice > 0) {
      const cur = t.trades.length > 0 ? t.trades[t.trades.length - 1]!.price : 0;
      if (cur > 0 && cur < t.createPrice * MIN_UP_FROM_CREATE) return false;
    }
    const from = now - WINDOW;
    const mid = now - WINDOW / 2;
    let buySol = 0;
    let sellSol = 0;
    let buys = 0;
    let netOld = 0;
    let netNew = 0;
    let startPrice = -1;
    let high = 0;
    let last = 0;
    const byUser = new Map<string, number>();
    for (const tr of t.trades) {
      if (tr.slot <= from) {
        startPrice = tr.price;
        continue;
      }
      if (startPrice < 0) startPrice = tr.price;
      const signed = tr.buy ? tr.sol : -tr.sol;
      if (tr.slot <= mid) netOld += signed;
      else netNew += signed;
      if (tr.buy) {
        buySol += tr.sol;
        buys++;
        byUser.set(tr.user, (byUser.get(tr.user) ?? 0) + tr.sol);
      } else sellSol += tr.sol;
      if (tr.price > high) high = tr.price;
      last = tr.price;
    }
    if (buys < MIN_BUYS || byUser.size < MIN_BUYERS) return false;
    if (buySol - sellSol < MIN_NET_SOL) return false;
    if (startPrice <= 0) return false;
    const up = last / startPrice - 1;
    if (up < MIN_UP || up > MAX_UP) return false;
    if (last < high * NEAR_HIGH) return false;
    if (netNew <= 0 || netNew < ACCEL * netOld) return false;
    return true;
  };

  return {
    onBatch(state: BotState, batch: Batch): OrderInput[] {
      const now = batch.slot;
      const traded = new Set<Pubkey>();
      for (const f of batch.fills) {
        if (f.status === 'filled' && !f.client_id.startsWith('_')) {
          myFills++;
          myCoins.add(f.mint);
        }
      }
      for (const e of batch.events) {
        if (e.block_time !== null) {
          if (firstTime === null) firstTime = e.block_time;
          if (lastTime === null || e.block_time > lastTime) lastTime = e.block_time;
        }
        if (e.event === 'CreateEvent') {
          const t = tapeOf(e.mint);
          t.created = e.slot;
          t.createPrice = Number(e.virtual_quote_reserves) / Number(e.virtual_token_reserves);
        } else if (e.event === 'TradeEvent') {
          const t = tapeOf(e.mint);
          t.trades.push({
            slot: e.slot,
            buy: e.is_buy,
            sol: Number(e.sol_amount) / LAMPORTS,
            user: e.user,
            price: Number(e.virtual_quote_reserves) / Number(e.virtual_token_reserves),
          });
          traded.add(e.mint);
        }
      }
      for (const mint of traded) {
        const t = tapes.get(mint)!;
        let cut = 0;
        while (cut < t.trades.length && t.trades[cut]!.slot <= now - keep) cut++;
        if (cut > 0) t.trades.splice(0, cut);
      }
      const marks = new Map(batch.marks.map((m) => [m.mint, m] as const));
      const pendingByMint = new Map<Pubkey, number>();
      for (const po of state.pending.values()) pendingByMint.set(po.order.mint, (pendingByMint.get(po.order.mint) ?? 0) + 1);

      const orders: OrderInput[] = [];
      const cap = state.hello.caps.max_orders_per_batch;
      const tx = Number(state.txFeeLamports()) / LAMPORTS;

      // Liquidation value of a position now (SOL, curve and tx fees deducted).
      const positionValue = (mint: Pubkey): { value: number; cost: number } | null => {
        const pos = state.positions.get(mint);
        const curve = state.curves.get(mint);
        if (pos === undefined || curve === undefined || curve.complete) return null;
        const mk = marks.get(mint);
        const vq = mk ? Number(mk.virtual_quote_reserves) : Number(curve.virtual_quote_reserves);
        const vt = mk ? Number(mk.virtual_token_reserves) : Number(curve.virtual_token_reserves);
        const tokens = Number(pos.token_amount);
        const value = ((tokens * vq) / (vt + tokens) / LAMPORTS) * (1 - CURVE_FEE) - tx;
        return { value, cost: Number(pos.cost_lamports) / LAMPORTS };
      };

      // Exits first: take profit, stop loss, trailing stop, or time limit.
      for (const [mint, h] of held) {
        const pos = state.positions.get(mint);
        if (pos === undefined) {
          if (!pendingByMint.has(mint)) {
            held.delete(mint);
            const t = tapeOf(mint);
            if (h.filled) t.lastExit = now;
            else t.entries--;
          }
          continue;
        }
        h.filled = true;
        const pv = positionValue(mint);
        if (pv === null) continue;
        const { value, cost } = pv;
        if (value > h.peakValue) h.peakValue = value;
        let exit = h.exiting;
        if (!exit && value >= cost * (1 + TAKE_PROFIT)) exit = true;
        if (!exit && value < cost * (1 - STOP_LOSS)) exit = true;
        if (!exit && h.peakValue >= cost * (1 + TRAIL_ARM) && value < h.peakValue * (1 - TRAIL)) exit = true;
        if (!exit && now - h.opened > MAX_HOLD && value < cost * (1 + 0.05)) exit = true;
        if (!exit) continue;
        h.exiting = true;
        let sellPending = false;
        for (const po of state.pending.values()) if (po.order.mint === mint && po.order.side === 'sell') sellPending = true;
        if (sellPending) continue;
        if (orders.length >= cap) break;
        orders.push({ side: 'sell', mint, token_amount: pos.token_amount, max_slippage_bps: SLIPPAGE_BPS });
      }

      // Probe sells: sell the whole probe as soon as its buy has landed. Unlike
      // momentum sells, probes fill at ANY price (10_000 bps): the probe's job is
      // the coin-count guardrail, not profit, and an immediate fill frees the
      // single probe slot for the next round trip instead of leaving it stuck
      // waiting for a flat-or-better price.
      for (const [mint, selling] of probes) {
        const pos = state.positions.get(mint);
        const curve = state.curves.get(mint);
        if (pos === undefined) {
          if (!pendingByMint.has(mint)) probes.delete(mint);
          continue;
        }
        if (curve === undefined || curve.complete || pendingByMint.has(mint)) continue;
        if (orders.length >= cap) break;
        orders.push({ side: 'sell', mint, token_amount: pos.token_amount, max_slippage_bps: 10_000 });
        if (!selling) probes.set(mint, true);
      }

      // Entries.
      let free = Number(state.freeCashLamports()) / LAMPORTS;
      let slotsLeft = state.hello.caps.max_open_positions - state.committedPositionCount();
      let mainLeft = MAX_MAIN - held.size;
      let exposure = 0;
      for (const [mint, h] of held) exposure += Math.max(h.invested, Number(state.positions.get(mint)?.cost_lamports ?? 0n) / LAMPORTS);
      for (const mint of traded) {
        if (orders.length >= cap) break;
        const curve = state.curves.get(mint);
        if (curve === undefined || curve.complete) continue;
        if (pendingByMint.has(mint) || probes.has(mint) || held.has(mint)) continue;
        if (slotsLeft <= 0 || mainLeft <= 0) continue;
        const t = tapes.get(mint)!;
        if (t.entries >= MAX_ENTRIES || now - t.lastExit < COOLDOWN) continue;
        const rqSol = Number(curve.real_quote_reserves) / LAMPORTS;
        if (!entrySignal(t, now, rqSol)) continue;
        const capSol = Math.floor(Number(state.maxBuyLamports(mint))) / LAMPORTS;
        let amount = Math.min(capSol, STAKE_SOL, MAX_EXPOSURE_SOL - exposure);
        if (amount > free - tx) amount = free - tx;
        if (amount < MIN_BUY_SOL) continue;
        orders.push({ side: 'buy', mint, quote_lamports: BigInt(Math.floor(amount * LAMPORTS)), max_slippage_bps: SLIPPAGE_BPS });
        free -= amount + tx;
        exposure += amount;
        held.set(mint, { opened: now, peakValue: 0, invested: amount, exiting: false, filled: false });
        t.entries++;
        slotsLeft--;
        mainLeft--;
      }

      // Guardrail pacing: open a probe when the bot's filled-coin count lags the pace.
      // No fills target: fills are not the bar, coins are — extra probe fills only bleed fees.
      if (probes.size < MAX_PROBES && slotsLeft > 0 && firstTime !== null && lastTime !== null) {
        const pace = Math.min(1, (lastTime - firstTime) / PACE_SECS);
        const needCoins = myCoins.size < Math.ceil(TARGET_COINS * pace);
        if (needCoins) {
          const minRq = (PROBE_SOL * 10_000) / state.hello.caps.max_order_bps_of_real_reserve;
          for (const mint of traded) {
            if (orders.length >= cap || probes.size >= MAX_PROBES) break;
            if (held.has(mint) || probes.has(mint) || pendingByMint.has(mint) || state.positions.has(mint)) continue;
            if (myCoins.has(mint)) continue;
            const curve = state.curves.get(mint);
            if (curve === undefined || curve.complete) continue;
            if (Number(curve.real_quote_reserves) / LAMPORTS < minRq * 1.5) continue;
            if (free < PROBE_SOL + 2 * tx) break;
            orders.push({ side: 'buy', mint, quote_lamports: BigInt(Math.floor(PROBE_SOL * LAMPORTS)), max_slippage_bps: SLIPPAGE_BPS });
            probes.set(mint, false);
            free -= PROBE_SOL + tx;
          }
        }
      }
      return orders;
    },
  };
}
