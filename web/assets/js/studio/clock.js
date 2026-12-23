/* One clock for the whole of Studio: playing, scrubbing, stepping and the window of time in view. */
import { S } from './state.js';
import { hooks, render } from './session.js';
import { clamp } from './format.js';
import { beat, dayRange, domain, DAY } from './model.js';

const RATE = 5;
const LONG_RATE = 12; /* Minutes of the run per second, and the extra speed for runs of many days. */
let raf = 0;
let stamp = 0;
let drawn = -1;
/* The first screen plays a sample that is not open. Everything here works on whichever run is on show. */
export const showing = () => (S.screen === 'projects' ? S.demo : S.m);
export const range = (m) => (S.screen === 'projects' ? domain(m) : S.range || domain(m));

export function setTime(t, o = {}) {
  const m = showing();
  if (!m) return;
  S.t = clamp(t, m.t0, m.t1);
  const [a, b] = range(m);
  let paged = false;
  if (S.screen !== 'projects' && S.range && (S.t < a || (S.t >= b && S.t < domain(m)[1])) && !o.still) {
    S.range = follow(m, a, b);
    paged = true;
  }
  const now = beat(m, S.t);
  if (now !== drawn || paged || o.force) {
    drawn = now;
    render();
  } else hooks.place();
}
export const drew = () => {
  const m = showing();
  drawn = m ? beat(m, S.t) : -1;
};
/* The playhead left the window: turn the page rather than let it run off the edge. */
function follow(m, a, b) {
  if (m.multi && S.period !== 'free' && S.period !== 'month')
    return dayRange(m, Math.floor(S.t / DAY), S.period);
  const [lo, hi] = domain(m);
  const w = b - a;
  const at = clamp(S.t - w * 0.08, lo, Math.max(lo, hi - w));
  return [at, at + w];
}
function tick(now) {
  if (!S.playing) return;
  const m = showing();
  const dt = Math.min(0.1, (now - stamp) / 1000);
  stamp = now;
  let next = S.t + dt * RATE * S.speed * (m.multi ? LONG_RATE : 1);
  /* Nights and closed days pass quickly: nothing happens in them. */
  if (m.multi) {
    const i = beat(m, S.t);
    const on = m.timed.some((t) => t.start <= S.t && t.end > S.t);
    const to = m.beats[i];
    if (!on && to - S.t > 90) next = Math.min(to - 30, S.t + dt * (to - S.t + 240));
  }
  if (next >= m.t1) {
    S.playing = false;
    setTime(m.t1, { force: true });
    return;
  }
  setTime(next);
  raf = requestAnimationFrame(tick);
}
export function play(on = !S.playing) {
  const m = showing();
  if (!m || m.blocked || !m.timed.length) return;
  if (on && S.t >= m.t1) {
    S.t = m.t0;
    setTime(m.t0);
  }
  S.playing = on;
  stamp = performance.now();
  cancelAnimationFrame(raf);
  if (on) raf = requestAnimationFrame(tick);
  render();
}
export const pause = () => {
  if (S.playing) play(false);
};
/* To the next moment when something starts, ends or changes state. */
export function step(d) {
  const m = showing();
  if (!m) return;
  pause();
  const M = m.moments;
  setTime(d > 0 ? (M.find((x) => x > S.t + 0.01) ?? m.t1) : (M.findLast((x) => x < S.t - 0.01) ?? m.t0), {
    force: true
  });
}

/* ---------- The window of time ---------- */
export function zoom(factor, about = S.t) {
  const m = S.m;
  if (!m) return;
  const [lo, hi] = domain(m);
  const [a, b] = range(m);
  const w = clamp((b - a) / factor, 8, hi - lo);
  about = clamp(about, a, b);
  const start = clamp(about - ((about - a) / (b - a)) * w, lo, hi - w);
  S.range = w >= hi - lo - 1e-6 ? null : [start, start + w];
  if (m.multi) S.period = 'free';
  render();
}
export function pan(by) {
  const m = S.m;
  const [lo, hi] = domain(m);
  const [a, b] = range(m);
  const at = clamp(a + by, lo, hi - (b - a));
  if (at === a) return;
  S.range = [at, at + b - a];
  if (m.multi) S.period = 'free';
  render();
}
export function fit() {
  S.range = null;
  if (S.m.multi) S.period = 'free';
  render();
}
export function period(name) {
  S.period = name;
  S.range = name === 'month' ? null : dayRange(S.m, Math.floor(S.t / DAY), name);
  render();
}
/* The previous or next day or week that has work in it. */
export function turn(d) {
  const m = S.m;
  const size = S.period === 'week' ? 7 : 1;
  const first = Math.floor(m.t0 / DAY);
  const last = Math.floor((m.t1 - 1) / DAY);
  const day = Math.floor((S.range?.[0] ?? S.t) / DAY);
  const to = clamp(day + d * size, first, last);
  S.range = dayRange(m, to, S.period);
  const [a, b] = S.range;
  S.t = clamp(m.timed.find((t) => t.start >= a && t.start < b)?.start ?? a, m.t0, m.t1);
  render();
}
