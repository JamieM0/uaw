/* Drawings of time shared by several views: bars, named lanes, the overview strip, state tracks. */
import { icon } from './ui.js';
import { typeIcon } from './icons.js';
import { studio } from './state.js';
import { DAY, SEPARATOR, STATUS_WORDS, between, label, progress, status, valueAt } from './model.js';
import { clockAt, dayName } from './calendar.js';
import { show, showAs, symbol } from './format.js';
import { html, attr, $, $$ } from './html.js';
import { axis, domain, pack, isNumber } from './time-axis.js';

/* ---------- Performer marks ----------
   Eight validated hues, then the same eight woven. Initials are the third cue. */
export const performerClass = (performer) =>
  performer ? `p${(performer.slot % 8) + 1}${performer.slot > 7 ? ' woven' : ''}` : 'p0';
export const performerMark = (performer) =>
  html`<i
    class="who ${performerClass(performer)}${/[MW]{2}/.test(performer?.tag) ? ' wide' : ''}"
    aria-hidden="true"
    >${performer?.tag || '?'}</i
  >`;
export const glyph = (object) =>
  html`<span class="glyph" aria-hidden="true"
    >${symbol(object?.emoji) || typeIcon(object?.type || 'location')}</span
  >`;
/* What stands for something in this view: its row, its bar or its card. Without one, its name in the
   inspector. The keyboard goes here when something new has been made. */
export function shownAs(kind, id) {
  const is = `[data-act="select-${kind}"][data-arg="${CSS.escape(id)}"]`;
  const seen = (node) => node.getClientRects().length > 0 && node.tabIndex >= 0;
  return $$(`#main ${is}`).find(seen) || $('#side [data-set=name]');
}
export function ring(task, time) {
  const state = status(task, time);
  const odd = !/upcoming|active|done/.test(state);
  return html`<span
    class="ring ${state} ${odd ? 'odd' : ''} ${performerClass(task.performer)}"
    data-ring="${task.id}"
    style="--done:${Math.max(8, progress(task, time) * 100).toFixed(1)}"
    role="img"
    aria-label="${STATUS_WORDS[state] || state}"
    >${state === 'done' ? icon('check') : odd ? icon('minus') : ''}</span
  >`;
}
export const picked = (kind, id) =>
  studio.selection?.kind === kind && (studio.selection.id === id || studio.selection.ids?.includes(id));

/* ---------- Text width ----------
   The page measures the words itself, in its own face and letter spacing. A canvas measures them a little
   differently from the page on some systems, and then a name that was given just enough room is cut. */
let ruler;
const widths = new Map();
export function textWidth(text, size = 12, weight = 500) {
  const key = `${size}|${weight}|${text}`;
  if (widths.has(key)) return widths.get(key);
  if (!ruler?.isConnected) {
    ruler = document.createElement('span');
    ruler.className = 'ruler';
    ruler.setAttribute('aria-hidden', 'true');
    document.body.append(ruler);
    /* A face that arrives late changes every width. */
    document.fonts?.addEventListener?.('loadingdone', () => widths.clear());
  }
  ruler.style.fontSize = `${size}px`;
  ruler.style.fontWeight = String(weight);
  ruler.textContent = text;
  const width = text ? ruler.getBoundingClientRect().width + 0.25 : 0;
  if (widths.size > 6000) widths.clear();
  widths.set(key, width);
  return width;
}
export const remPixels = () => parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
export const token = (name) => {
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return value.endsWith('rem') ? parseFloat(value) * remPixels() : parseFloat(value);
};

/* ---------- Naming bars ----------
   One rule, tried in this order. The whole name is inside its bar. If it does not fit there, the whole name
   is after the bar, or before it, on a short lead in the performer's colour. If neither side has room, the
   lane takes one more row of bars. Only when that does not help is a name cut short. The full name is
   always in the tip, in the accessible name and in the panel. */
const NAME = 0.75;
/* In rem: the narrowest bar, and the least room after a bar, for a name that is cut short; the lead to a
   name beside its bar with the air behind it; the padding inside a bar. */
const HOLDS = 2;
const AFTER = 2.75;
const LEAD = 1;
const INSET = 0.75;
/* The bars of one row in pixels. inside: the whole name fits. need: the room for the whole name beside it. */
const measure = (tasks, timeAxis, width) => {
  const px = remPixels();
  const xOf = (t) => (timeAxis.percentAt(t) / 100) * width;
  return tasks.map((task) => {
    const start = xOf(task.start);
    const end = Math.max(xOf(task.end), start + 3);
    const from = Math.max(0, start);
    const to = Math.min(width, end);
    const words = textWidth(task.name, px * NAME);
    const room = to - from;
    return {
      ...{ task, start, end, from, to, room, words },
      inside: words + INSET * px <= room,
      need: words + LEAD * px
    };
  });
};
const WAYS = 120;
/* Shares the bars of one lane between `count` rows, and says for each whether its name is in the bar, after
   it, before it or cut, so that the fewest names are cut. What matters about the bars already placed is
   only the last one in each row, and whether its name follows it. */
function arrange(bars, count, edge) {
  let states = new Map([['', { cost: 0, last: Array(count).fill(null), way: null }]]);
  for (const bar of bars) {
    const next = new Map();
    for (const state of states.values())
      for (let row = 0; row < count; row++) {
        const before = state.last[row];
        const taken = before ? before.end : 0;
        if (before && taken > before.bar.end && taken > bar.start) continue;
        const places = bar.inside
          ? [['in', 0]]
          : [
              bar.end > 0 && bar.end + bar.need <= edge && ['after', 0],
              bar.start - bar.need >= taken && ['before', 1],
              ['cut', 1000 + 100 * Math.max(0, 1 - bar.room / bar.words)]
            ];
        for (const [at, price] of places.filter(Boolean)) {
          const end = at === 'after' ? bar.end + bar.need : bar.end;
          const last = state.last.map((old, i) => (i === row ? { bar, end } : old));
          const cost = state.cost + price + row * 0.01;
          const key = last.map((x) => (x ? `${x.bar.task.id}${x.end > x.bar.end ? '+' : ''}` : '')).join('|');
          if (!next.has(key) || next.get(key).cost > cost)
            next.set(key, { cost, last, way: { bar, row, at, then: state.way } });
        }
        if (!before) break;
      }
    /* A long lane has too many arrangements to follow them all: the most promising ones are enough. */
    states =
      next.size > WAYS ? new Map([...next].sort((a, b) => a[1].cost - b[1].cost).slice(0, WAYS)) : next;
  }
  const best = [...states.values()].reduce((least, state) => (state.cost < least.cost ? state : least));
  const rows = Array.from({ length: count }, () => []);
  for (let way = best.way; way; way = way.then) rows[way.row].unshift(way);
  return rows.filter((row) => row.length);
}
const cuts = (rows) => rows.flat().filter((way) => way.at === 'cut').length;
/* What is drawn for a name in its place. A cut one goes where more of it can be read. */
function nameOf({ bar, at }, next, edge, single) {
  const px = remPixels();
  const { task, words, room, need } = bar;
  if (at === 'after' || at === 'before') return { at, text: task.name, room: need + 1 };
  const picture = task.emoji && words + (INSET + 1.3) * px <= room;
  const inside = {
    at: 'in',
    text: picture ? `${task.emoji} ${task.name}` : task.name,
    cut: at === 'cut',
    before: bar.from - bar.start,
    after: bar.end - bar.to
  };
  if (at === 'in') return inside;
  const limit = next ? next.bar.start - (next.at === 'before' ? next.bar.need : 0) : edge;
  const free = bar.end > 0 ? limit - bar.end : 0;
  if (!single && free >= AFTER * px && (room < HOLDS * px || free - LEAD * px > room - INSET * px))
    return { at: 'after', text: task.name, cut: true, room: Math.min(free, need + 1) };
  return room >= HOLDS * px ? inside : { at: 'none', cut: true };
}
const MOST_ROWS = 4;
const MANY = 40;
/* The rows for bars that do not overlap, each bar with its name. Working this out is the slowest part of a
   redraw, and playback asks again for the same bars, so the last answers are kept. */
const kept = new Map();
function named(tasks, timeAxis, width, single) {
  const key = `${width}|${timeAxis.from}|${timeAxis.to}|${single}|${tasks
    .map((task) => `${task.id},${task.start},${task.end},${task.name}`)
    .join('|')}`;
  let rows = kept.get(key);
  if (!rows) {
    const bars = measure(tasks, timeAxis, width);
    /* The name of the last bar may run into the margin at the end of the track. */
    const edge = width + 0.875 * remPixels();
    let best = arrange(bars, 1, edge);
    if (!single && bars.length <= MANY)
      for (let count = 2; count <= MOST_ROWS && cuts(best); count++) {
        const more = arrange(bars, count, edge);
        if (cuts(more) < cuts(best)) best = more;
      }
    rows = best.map((row) => row.map((way, i) => [way.bar.task.id, nameOf(way, row[i + 1], edge, single)]));
    if (kept.size > 400) kept.clear();
    kept.set(key, rows);
  }
  const byId = new Map(tasks.map((task) => [task.id, task]));
  return rows.map((row) => row.map(([id, name]) => [byId.get(id), name]));
}
const when = (model, task) => between(model, task.start, task.end);
export function taskBar(model, task, timeAxis, name, options = {}) {
  const left = timeAxis.percentAt(task.start);
  const length = timeAxis.percentAt(task.end) - left;
  const state = status(task, studio.time);
  const text = name?.at === 'in' ? html`<b>${name.text}</b>` : '';
  /* For the playhead, which fades the letters it crosses: a time, pixels for each minute, where in the
     name that time is, and how long the name is. */
  const rate = (timeAxis.percentAt(task.start + 1) - timeAxis.percentAt(task.start)) * (options.width / 100);
  const cross =
    name?.at === 'after'
      ? [task.end, rate, 2, name.room]
      : name?.at === 'before'
        ? [task.start, rate, name.room, name.room]
        : [];
  return html`<button
    type="button"
    class="task ${state} ${performerClass(task.performer)}${left < 0.2 ? ' edge' : ''}"
    data-key="${task.id}"
    data-act="select-task"
    data-arg="${task.id}"
    data-bar="${task.id}"
    ${attr('data-drag', options.drag && 'task')}
    ${attr('tabindex', options.skip && '-1')}
    aria-pressed="${String(picked('task', task.id))}"
    aria-label="${task.name}, ${task.performerName}, ${when(model, task)}, ${(STATUS_WORDS[state] || state).toLowerCase()}"
    data-tip="${name?.cut ? `${task.name}, ` : ''}${when(model, task)}"
    style="left:${left.toFixed(4)}%;width:max(3px, calc(${length.toFixed(4)}% - 2px));top:${options.top || 0}rem;height:${BAR_HEIGHT}rem;--done:${(progress(task, studio.time) * 100).toFixed(2)}${
      name?.before || name?.after
        ? `;--before:${name.before.toFixed(1)}px;--after:${name.after.toFixed(1)}px`
        : ''
    }"
  >
    <span class="paint" aria-hidden="true"><span>${text}</span><span class="fill">${text}</span></span
    >${
      name?.at === 'after' || name?.at === 'before'
        ? html`<span
            class="beside ${name.at}"
            aria-hidden="true"
            data-cross="${cross.map((n) => +n.toFixed(3)).join()}"
            style="width:${name.room.toFixed(1)}px"
            ><b>${name.text}</b></span
          >`
        : ''
    }${options.drag ? html`<i class="grab" data-edge="end" aria-hidden="true"></i>` : ''}
  </button>`;
}
/* In rem: a bar, the air above and below a lane, and the air between its rows. */
export const BAR_HEIGHT = 1.5;
const PAD = 0.25;
const GAP = 0.125;
/* One performer's work. Overlapping tasks take rows of their own, and so do bars whose names need room. */
export function lane(model, tasks, timeAxis, width, options = {}) {
  /* A week or a month has too many bars to give each lane more rows. */
  const single = timeAxis.step >= 360;
  const { rows, count } = pack(tasks);
  const together = Array.from({ length: count }, (_, row) => tasks.filter((_, index) => rows[index] === row));
  const lines = together.flatMap((mine) => named(mine, timeAxis, width, single));
  const bars = [];
  const at = new Map();
  let top = PAD;
  lines.forEach((line, index) => {
    if (index) top += GAP;
    for (const [task, name] of line) {
      bars.push(taskBar(model, task, timeAxis, name, { top, width, drag: options.drag, skip: options.skip }));
      at.set(task.id, top);
    }
    top += BAR_HEIGHT;
  });
  /* A lane without a task is as tall as a lane with one. */
  return { bars, at, height: Math.max(top, PAD + BAR_HEIGHT) + PAD };
}
export const ticksOf = (m, timeAxis, edge = 1) =>
  timeAxis.ticks.filter(
    (tick) => timeAxis.percentAt(tick) > edge && timeAxis.percentAt(tick) < 100 - edge / 2
  );
export const tickText = (model, timeAxis, time) =>
  timeAxis.step >= DAY || (model.multi && time % DAY === 0)
    ? model.frame.dated
      ? dayName(model.frame, Math.floor(time / DAY))
      : timeAxis.step >= DAY && timeAxis.dense
        ? String(Math.floor(time / DAY) + 1)
        : `Day ${Math.floor(time / DAY) + 1}`
    : clockAt(model.frame, time);

/* ---------- Problems on the time axis ---------- */
export function flags(model, timeAxis, list) {
  const at = new Map();
  for (const problem of list)
    if (
      problem.time != null &&
      problem.severity !== 'info' &&
      timeAxis.percentAt(problem.time) >= 0 &&
      timeAxis.percentAt(problem.time) <= 100
    ) {
      if (!at.has(problem.time)) at.set(problem.time, []);
      at.get(problem.time).push(problem);
    }
  return [...at].map(
    ([time, together]) =>
      html`<button
        type="button"
        class="flag"
        data-act="problem"
        data-arg="${together[0].key}"
        data-t="${time}"
        style="left:${timeAxis.percentAt(time).toFixed(3)}%"
        aria-label="${
          together.length > 1 ? `${together.length} problems` : 'Problem'
        } at ${label(model, time)}: ${together[0].message}"
        data-tip="${label(model, time)}: ${together.length > 1 ? `${together.length} problems. ` : ''}${together[0].message}"
      >
        ${icon('problem')}
      </button>`
  );
}

/* ---------- The whole run as thin marks ----------
   The same picture everywhere: the dock, the project list, the month view and pickers. */
const depth = (lanes) => {
  const height = 100 / Math.max(lanes, 3);
  return { h: height, off: (100 - height * lanes) / 2 };
};
export function strip(model) {
  const [a, b] = domain(model);
  const timeAxis = axis(a, b, 1000);
  const order = new Map(model.performers.map((performer, index) => [performer.id, index]));
  const { h: height, off } = depth(model.performers.length || 1);
  return html`<div class="marks" aria-hidden="true">
    ${model.timed.map(
      (task) =>
        html`<i
          class="${performerClass(task.performer)}"
          data-bar="${task.id}"
          style="left:${timeAxis.percentAt(task.start).toFixed(3)}%;width:max(2px, calc(${(
            timeAxis.percentAt(task.end) - timeAxis.percentAt(task.start)
          ).toFixed(3)}% - 1px));top:${(off + (order.get(task.performerId) ?? 0) * height).toFixed(
            2
          )}%;height:calc(${height.toFixed(2)}% - 0.5px);--done:${(progress(task, studio.time) * 100).toFixed(2)}"
        ></i>`
    )}
  </div>`;
}
/* The same axis in a column of a table: its heading says where the run starts and ends, and a row holds
   the work of one task. The table carries data-axis, so the playhead crosses every row. */
export const spanHead = (model, name) => {
  const [from, to] = domain(model);
  const at = (time) =>
    model.multi ? dayName(model.frame, Math.floor(time / DAY)) : clockAt(model.frame, time);
  return html`<span class="span-head" title="${name}"
    ><span class="sr">${name}, </span><span>${at(from)}</span
    ><span>${at(to - (model.multi ? 1 : 0))}</span></span
  >`;
};
export function inRun(model, task) {
  if (!task.scheduled) return '';
  const [from, to] = domain(model);
  const timeAxis = axis(from, to, 1000);
  const left = timeAxis.percentAt(task.start);
  return html`<div class="in-run ${performerClass(task.performer)}" aria-hidden="true">
    <i
      data-bar="${task.id}"
      style="left:${left.toFixed(2)}%;width:max(3px, ${(timeAxis.percentAt(task.end) - left).toFixed(2)}%);--done:${(progress(task, studio.time) * 100).toFixed(2)}"
    ></i>
  </div>`;
}
/* Everything that happens to an object in the run: its work when it is a performer, otherwise a segment for
   each value of its state, or of its quantity when it has no state that changes. */
export function objectRun(model, object, performer) {
  const [from, to] = domain(model);
  const timeAxis = axis(from, to, 1000);
  const piece = (start, end, rest) => {
    const left = Math.max(0, timeAxis.percentAt(start));
    return html`<i
      ${rest}
      style="left:${left.toFixed(2)}%;width:max(2px, ${(timeAxis.percentAt(Math.min(end, to)) - left).toFixed(2)}%)"
    ></i>`;
  };
  if (performer)
    return html`<div class="in-run ${performerClass(performer)}" aria-hidden="true">
      ${performer.tasks.map((task) => piece(task.start, task.end, html`data-bar="${task.id}"`))}
    </div>`;
  const moves = (property) => {
    const series = model.series.get(object.id + SEPARATOR + property);
    return series?.points.length > 1 ? series.points : null;
  };
  const points = moves('state') || moves('quantity');
  if (!points) return html`<div class="in-run"></div>`;
  const time = studio.time;
  return html`<div class="in-run" aria-hidden="true">
    ${points.slice(0, 200).map(({ time: start }, index) => {
      const end = points[index + 1]?.time ?? to;
      return end <= from
        ? ''
        : piece(start, end, html`class="st ${time >= start && time < end ? 'on' : ''}"`);
    })}
  </div>`;
}
export function fingerprint(summary, range) {
  if (!summary?.marks?.length) return html`<div class="print none" aria-hidden="true"></div>`;
  const [rangeStart, rangeEnd] = range || summary.range;
  const { h: height, off } = depth(summary.performers || 1);
  return html`<div class="print" aria-hidden="true">
    ${summary.marks
      .filter((mark) => mark[1] > rangeStart && mark[0] < rangeEnd)
      .map(
        ([from, to, n, slot = n]) =>
          html`<i
            class="${performerClass(slot < 0 ? null : { slot })}"
            style="left:${(((from - rangeStart) / (rangeEnd - rangeStart)) * 100).toFixed(
              2
            )}%;width:max(2px, calc(${(((to - from) / (rangeEnd - rangeStart)) * 100).toFixed(2)}% - 1px));top:${(off + Math.max(n, 0) * height).toFixed(2)}%;height:calc(${height.toFixed(2)}% - 0.5px)"
          ></i>`
      )}
  </div>`;
}

/* ---------- State over time ----------
   limits: { value, text }, each a line across the chart that the scale makes room for. */
export function plot(series, timeAxis, time, limits = []) {
  const all = series.points.filter((point) => typeof point.value === 'number');
  const from = all.findLastIndex((p) => p.time <= timeAxis.from);
  const pts = from > 0 ? all.slice(from) : all;
  const seen = pts.filter((p) => p.time <= timeAxis.to);
  const vals = (seen.length ? seen : pts).map((p) => p.value);
  const edges = limits.map((limit) => limit.value);
  const low = Math.min(...vals, ...edges);
  const high = Math.max(...vals, ...edges);
  const yOf = (value) => 100 - ((value - low) / (high - low || 1)) * 100;
  const line = (upto) => {
    let path = '';
    let last = null;
    for (const point of pts) {
      if (point.time > upto) break;
      const x = Math.max(point.time === -Infinity ? 0 : timeAxis.percentAt(point.time), 0);
      path += last === null ? `M${x} ${yOf(point.value)}` : `L${x} ${yOf(last)}L${x} ${yOf(point.value)}`;
      last = point.value;
    }
    return last === null
      ? ''
      : path + `L${timeAxis.percentAt(Math.max(timeAxis.from, Math.min(upto, timeAxis.to)))} ${yOf(last)}`;
  };
  const now = valueAt(series, time)?.value;
  const [least, most] = [Math.min(...vals), Math.max(...vals)];
  const mark = (value, cls) =>
    html`<span class="lim ${cls}" ${attr('style', edges.length && `top:${yOf(value).toFixed(1)}%`)}
      >${showAs(series.property, value)}</span
    >`;
  return html`<div class="plot ${edges.length ? 'bounded' : ''}">
    <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
      <path d="${line(timeAxis.to)}" />
      ${time > timeAxis.from ? html`<path class="past" d="${line(time)}" />` : ''}</svg
    >${limits.map(
      ({ value, text }) => html`<i class="bound" style="top:${yOf(value).toFixed(1)}%"><b>${text}</b></i>`
    )}${mark(most, 'hi')}${most === least ? '' : mark(least, 'lo')}${
      time >= timeAxis.from && time <= timeAxis.to && typeof now === 'number'
        ? html`<i class="pt" style="top:${yOf(now).toFixed(1)}%"></i>`
        : ''
    }
  </div>`;
}
/* A value that cannot be read in the room it has is not shown. It is there on hover, focus and in History. */
function bands(model, series, timeAxis, time, width, text = show) {
  const size = remPixels() * NAME;
  const all = series.points
    .map((point, index) => ({
      value: point.value,
      from: point.time,
      start: Math.max(point.time, timeAxis.from),
      end: Math.min(series.points[index + 1]?.time ?? timeAxis.to, timeAxis.to)
    }))
    .filter((band) => band.end > band.start);
  const few = all.length < 13;
  return all.map(({ value, from, start, end }) => {
    const x = timeAxis.percentAt(start);
    const length = timeAxis.percentAt(end) - x;
    const on = time >= start && time < end;
    const words = text(value);
    const across = (length / 100) * width;
    const need = textWidth(words, size) + 14;
    const fits = need <= across;
    const tip = `${words}, from ${from === -Infinity ? 'the start' : label(model, from)}`;
    return html`<button
      type="button"
      class="band ${on ? 'on' : end <= time ? 'past' : ''}"
      data-act="go-time"
      data-arg="${Math.max(start, model.start)}"
      tabindex="${fits || !few ? -1 : 0}"
      ${attr('data-band', on && `${start},${end},${across.toFixed(1)},${need.toFixed(1)}`)}
      style="--done:${on ? (((time - start) / (end - start)) * 100).toFixed(1) : 0};left:${x.toFixed(3)}%;width:max(2px, calc(${length.toFixed(3)}% - 1px))"
      aria-label="${tip}"
      ${attr('data-tip', !fits && tip)}
    >
      ${!fits ? '' : on ? html`<b>${words}</b>` : words}
    </button>`;
  });
}
export const track = (model, series, timeAxis, time, width, text) =>
  isNumber(series) && series.points.length > 6
    ? plot(series, timeAxis, time)
    : bands(model, series, timeAxis, time, width, text);

/* A small highlighter for read-only extracts. The editor itself is Monaco. */
export function code(text) {
  const out = [];
  let last = 0;
  const re =
    /(\/\/.*|\/\*[\s\S]*?\*\/)|('(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"|`[^`]*`)|\b(const|let|return|if|else|for|of|true|false|null|function|continue)\b|\b(\d+(?:\.\d+)?)\b/g;
  for (const match of text.matchAll(re)) {
    out.push(
      text.slice(last, match.index),
      html`<span class="${match[1] ? 'o' : match[2] ? 's' : match[3] ? 'k' : 'm'}">${match[0]}</span>`
    );
    last = match.index + match[0].length;
  }
  out.push(text.slice(last));
  return html`<pre class="snip"><code>${out}</code></pre>`;
}
export { typeIcon };
