/* One clock for the whole of Studio: playing, scrubbing, stepping and the window of time in view. */
import { studio } from './state.js';
import { hooks, render } from './session.js';
import { clamp } from './format.js';
import { beatAt, DAY } from './model.js';
import { dayRange, domain } from './time-axis.js';

const RATE = 5;
const LONG_RATE = 12; /* Minutes of the run per second, and the extra speed for runs of many days. */
let raf = 0;
let stamp = 0;
let drawn = -1;
/* The first screen plays a sample that is not open. Everything here works on whichever run is on show. */
export const showing = () => (studio.screen === 'projects' ? studio.demo : studio.model);
export const range = (model) =>
  studio.screen === 'projects' ? domain(model) : studio.timeRange || domain(model);

export function setTime(time, options = {}) {
  const model = showing();
  if (!model) return;
  studio.time = clamp(time, model.start, model.end);
  const [from, to] = range(model);
  let paged = false;
  if (
    studio.screen !== 'projects' &&
    studio.timeRange &&
    (studio.time < from || (studio.time >= to && studio.time < domain(model)[1])) &&
    !options.still
  ) {
    studio.timeRange = follow(model, from, to);
    paged = true;
  }
  const now = beatAt(model, studio.time);
  if (now !== drawn || paged || options.force) {
    drawn = now;
    render();
  } else hooks.place();
}
export const drew = () => {
  const model = showing();
  drawn = model ? beatAt(model, studio.time) : -1;
};
/* The playhead left the window: turn the page rather than let it run off the edge. */
function follow(model, from, to) {
  if (model.multi && studio.period !== 'free' && studio.period !== 'month')
    return dayRange(model, Math.floor(studio.time / DAY), studio.period);
  const [low, high] = domain(model);
  const length = to - from;
  const at = clamp(studio.time - length * 0.08, low, Math.max(low, high - length));
  return [at, at + length];
}
function tick(now) {
  if (!studio.playing) return;
  const model = showing();
  const elapsed = Math.min(0.1, (now - stamp) / 1000);
  stamp = now;
  let next = studio.time + elapsed * RATE * studio.speed * (model.multi ? LONG_RATE : 1);
  /* Nights and closed days pass quickly: nothing happens in them. */
  if (model.multi) {
    const i = beatAt(model, studio.time);
    const on = model.timed.some((task) => task.start <= studio.time && task.end > studio.time);
    const to = model.beats[i];
    if (!on && to - studio.time > 90)
      next = Math.min(to - 30, studio.time + elapsed * (to - studio.time + 240));
  }
  if (next >= model.end) {
    studio.playing = false;
    setTime(model.end, { force: true });
    return;
  }
  setTime(next);
  raf = requestAnimationFrame(tick);
}
export function play(on = !studio.playing) {
  const model = showing();
  if (!model || model.blocked || !model.timed.length) return;
  if (on && studio.time >= model.end) {
    studio.time = model.start;
    setTime(model.start);
  }
  studio.playing = on;
  stamp = performance.now();
  cancelAnimationFrame(raf);
  if (on) raf = requestAnimationFrame(tick);
  render();
}
export const pause = () => {
  if (studio.playing) play(false);
};
/* To the next moment when something starts, ends or changes state. */
export function step(direction) {
  const model = showing();
  if (!model) return;
  pause();
  const moments = model.moments;
  setTime(
    direction > 0
      ? (moments.find((x) => x > studio.time + 0.01) ?? model.end)
      : (moments.findLast((x) => x < studio.time - 0.01) ?? model.start),
    {
      force: true
    }
  );
}

/* ---------- The window of time ---------- */
export function zoom(factor, about = studio.time) {
  const model = studio.model;
  if (!model) return;
  const [low, high] = domain(model);
  const [from, to] = range(model);
  const length = clamp((to - from) / factor, 8, high - low);
  about = clamp(about, from, to);
  const start = clamp(about - ((about - from) / (to - from)) * length, low, high - length);
  studio.timeRange = length >= high - low - 1e-6 ? null : [start, start + length];
  if (model.multi) studio.period = 'free';
  render();
}
export function pan(by) {
  const model = studio.model;
  const [low, high] = domain(model);
  const [from, to] = range(model);
  const at = clamp(from + by, low, high - (to - from));
  if (at === from) return;
  studio.timeRange = [at, at + to - from];
  if (model.multi) studio.period = 'free';
  render();
}
export function fit() {
  studio.timeRange = null;
  if (studio.model.multi) studio.period = 'free';
  render();
}
export function period(name) {
  studio.period = name;
  studio.timeRange = name === 'month' ? null : dayRange(studio.model, Math.floor(studio.time / DAY), name);
  render();
}
/* The previous or next day or week that has work in it. */
export function turn(direction) {
  const model = studio.model;
  const size = studio.period === 'week' ? 7 : 1;
  const first = Math.floor(model.start / DAY);
  const last = Math.floor((model.end - 1) / DAY);
  const day = Math.floor((studio.timeRange?.[0] ?? studio.time) / DAY);
  const to = clamp(day + direction * size, first, last);
  studio.timeRange = dayRange(model, to, studio.period);
  const [from, until] = studio.timeRange;
  studio.time = clamp(
    model.timed.find((task) => task.start >= from && task.start < until)?.start ?? from,
    model.start,
    model.end
  );
  render();
}
