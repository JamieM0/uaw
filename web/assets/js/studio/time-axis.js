/* Time as distance. One axis serves the dock, the timeline and every track, so one playhead can cross them all. */
import { DAY } from './calendar.js';

/* ---------- Axes ----------
   One axis serves the dock, the timeline and every track, so one playhead can cross them all. */
export function axis(from, to, width) {
  const span = to - from || 1;
  const step =
    [1, 2, 5, 10, 15, 30, 60, 120, 180, 360, 720, 1440, 2880, 10080].find(
      (s) => (s / span) * width >= (s >= DAY ? 44 : 60)
    ) || 10080;
  const ticks = [];
  for (let t = Math.ceil(from / step - 1e-9) * step; t <= to; t += step) ticks.push(t);
  return { from, to, step, ticks, percentAt: (t) => ((t - from) / span) * 100 };
}
export function domain(model) {
  if (model.multi)
    return [
      Math.floor(model.start / DAY) * DAY,
      Math.max(Math.ceil(model.end / DAY), Math.floor(model.start / DAY) + 1) * DAY
    ];
  const span = model.end - model.start || 60;
  const pad = Math.min(span * 0.012, 12);
  const roundTo = span > 480 ? 10 : 5;
  return [
    Math.floor((model.start - pad) / roundTo) * roundTo,
    Math.ceil((model.start + span + pad) / roundTo) * roundTo
  ];
}
/* One day or one week. Every day shows the same hours, so days can be compared. */
export function dayRange(model, day, period = 'day') {
  const first = Math.floor(model.start / DAY);
  if (period === 'week') {
    const width = first + Math.floor((day - first) / 7) * 7;
    return [width * DAY, (width + 7) * DAY];
  }
  if (period !== 'day') return domain(model);
  const [low, high] = model.hours;
  return [day * DAY + low, day * DAY + high];
}
/* Overlapping tasks go to the first row with room. */
export function pack(tasks) {
  const ends = [];
  const rows = tasks.map((task) => {
    let row = ends.findIndex((end) => end <= task.start + 1e-9);
    if (row < 0) row = ends.length;
    ends[row] = task.end;
    return row;
  });
  return { rows, count: ends.length || 1 };
}
/* The most telling values to show first: the ones that change, names before numbers. `most` is how many,
   given the best ones in order. */
export function defaultTracks(model, most) {
  const who = new Set(model.performers.map((performer) => performer.id));
  const number = (series) => typeof series.points.at(-1).value === 'number';
  const live = [...model.series.values()].filter(
    (series) =>
      series.points.length > 1 &&
      series.points.some((point) => point.time >= model.start) &&
      !(who.has(series.object) && series.property === 'state')
  );
  const score = (series) =>
    (number(series) ? (series.points.length > 8 ? 60 : 4) : 10) +
    Math.min(series.points.length, 12) +
    (series.property === 'state' ? 14 : 0) -
    (/pressure/.test(series.property) ? 50 : 0);
  const ranked = live.sort((a, b) => score(b) - score(a));
  const top = ranked.slice(0, most(ranked));
  const order = [...new Set(top.map((s) => s.object))];
  return top
    .sort((a, b) => order.indexOf(a.object) - order.indexOf(b.object) || number(a) - number(b))
    .map((series) => series.key);
}
export const isNumber = (series) =>
  series.points.some((point) => typeof point.value === 'number') &&
  series.points.every((point) => typeof point.value === 'number' || point.value == null);
