/* Drawings of time shared by several views: bars, named lanes, the overview strip, state tracks. */
import { icon } from './ui.js';
import { typeIcon } from './icons.js';
import { studio } from './state.js';
import { DAY, SEPARATOR, STATUS_WORDS, label, progress, status, valueAt } from './model.js';
import { clockAt, dayName } from './calendar.js';
import { show, showAs, symbol } from './format.js';
import { html, attr } from './html.js';
import { axis, domain, pack, isNumber } from './time-axis.js';

/* ---------- Performer marks ----------
   Eight validated hues, then the same eight woven. Initials are the third cue. */
export const performerClass = (performer) =>
  performer ? `p${(performer.slot % 8) + 1}${performer.slot > 7 ? ' woven' : ''}` : 'p0';
export const performerMark = (performer) =>
  html`<i class="who ${performerClass(performer)}" aria-hidden="true">${performer?.tag || '?'}</i>`;
export const glyph = (object) =>
  html`<span class="glyph" aria-hidden="true"
    >${symbol(object?.emoji) || typeIcon(object?.type || 'location')}</span
  >`;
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

/* ---------- Text width ---------- */
let ctx;
const widths = new Map();
export function textWidth(text, size = 12, weight = 500) {
  const key = `${size}|${weight}|${text}`;
  if (widths.has(key)) return widths.get(key);
  ctx ||= document.createElement('canvas').getContext('2d');
  ctx.font = `${weight} ${size}px "Clash Grotesk", sans-serif`;
  const width = ctx.measureText(text).width + text.length * 0.07;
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
   One rule. A name sits inside its bar when it fits, or beside the bar when nothing else is there.
   Only then does it fly from a pole planted at the start of the bar, on a line of its own above. Poles
   are staggered so that no name covers another name or its pole. */
const NAME = 0.75;
const MAX_ROWS = 5;
function nameBars(tasks, timeAxis, width, inside) {
  const size = remPixels() * NAME;
  const xOf = (t) => (timeAxis.percentAt(t) / 100) * width;
  const bars = tasks.map((task) => [xOf(task.start), Math.max(xOf(task.end), xOf(task.start) + 3)]);
  const wide = (task) => textWidth(task.name, size) + 12;
  const place = (order) => {
    const out = new Map();
    const flags = [];
    const beside = [];
    const clear = ([from, to]) =>
      from >= 0 && to <= width && [...bars, ...beside].every((other) => to <= other[0] || from >= other[1]);
    const free = (span, x, row) =>
      flags.every(
        (flag) =>
          (flag.row !== row || span[1] <= flag.span[0] || span[0] >= flag.span[1]) &&
          !(flag.row <= row && x > flag.span[0] && x < flag.span[1]) &&
          !(flag.row >= row && flag.x > span[0] && flag.x < span[1])
      );
    for (const task of order) {
      const start = xOf(task.start);
      const x = Math.max(0, start);
      const end = xOf(task.end);
      const room = Math.min(width, end) - x;
      const long = wide(task);
      if (task.emoji && long + size * 1.7 <= room) {
        out.set(task, { at: 'in', text: `${task.emoji} ${task.name}` });
        continue;
      }
      if (long <= room) {
        out.set(task, { at: 'in', text: task.name });
        continue;
      }
      const side = [
        ['right', [end + 0.5, end + long]],
        ['left', [start - long, start - 0.5]]
      ].find(([, span]) => clear(span));
      if (side) {
        beside.push(side[1]);
        out.set(task, { at: side[0], text: task.name });
        continue;
      }
      if (inside || task.start < timeAxis.from) {
        out.set(task, { at: 'none' });
        continue;
      }
      /* Right of its pole, or left of it, or across the top of it when neither side has room. */
      const over = x + long > width;
      const sides = !over
        ? [[x, x + long], x >= long && [x - long, x]]
        : x >= long
          ? [[x - long, x]]
          : [[width - long, width]];
      let found;
      for (const span of sides) {
        if (found || !span || span[0] < 0) continue;
        for (let r = 0; r < MAX_ROWS; r++)
          if (free(span, x, r)) {
            found = { x, span, row: r };
            break;
          }
      }
      if (!found) {
        out.set(task, { at: 'none' });
        continue;
      }
      flags.push(found);
      out.set(task, {
        at: 'flag',
        text: task.name,
        row: found.row,
        left: found.span[1] === x,
        slide: found.span[1] === x ? 0 : x - found.span[0]
      });
    }
    return {
      of: (t) => out.get(t),
      flags: flags.length,
      rows: flags.length ? Math.max(...flags.map((f) => f.row)) + 1 : 0
    };
  };
  /* The order decides who gets the free room, so several are tried. The best one loses no name, then
     needs the fewest lines, then has the fewest names above their bars. */
  const late = [...tasks].sort((a, b) => b.start - a.start);
  const turns = (t) => xOf(t.start) + wide(t) > width;
  const lost = (p) => late.filter((t) => p.of(t).at === 'none').length;
  const cost = (p) => lost(p) * 1e6 + p.rows * 1e3 + p.flags;
  const best = (orders) => {
    let top;
    for (const order of orders) {
      const names = place(order);
      if (!top || cost(names) < cost(top)) top = names;
      if (!cost(top)) break;
    }
    return top;
  };
  const early = late.filter(turns).reverse();
  const rest = late.filter((t) => !turns(t));
  const names = best([late, [...late].reverse(), [...early, ...rest], [...rest, ...early]]);
  /* When there is no room for every name, the picked task keeps its own first, then those under way. */
  const rank = (t) => (picked('task', t.id) ? 0 : status(t, studio.time) === 'active' ? 1 : 2);
  if (!late.some((t) => rank(t) < 2 && names.of(t).at === 'none')) return names;
  const again = place([...late].sort((a, b) => rank(a) - rank(b)));
  return { of: again.of, rows: Math.max(names.rows, again.rows) };
}
const when = (model, task) =>
  `${label(model, task.start)} to ${model.multi && Math.floor(task.end / DAY) !== Math.floor(task.start / DAY) ? label(model, task.end) : clockAt(model.frame, task.end)}`;
export function taskBar(model, task, timeAxis, name, options = {}) {
  const left = timeAxis.percentAt(task.start);
  const length = timeAxis.percentAt(task.end) - left;
  const state = status(task, studio.time);
  const text = name?.at === 'in' ? html`<b>${name.text}</b>` : '';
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
    data-tip="${name?.at === 'none' ? `${task.name}, ` : ''}${when(model, task)}"
    style="left:${left.toFixed(4)}%;width:max(3px, calc(${length.toFixed(4)}% - 2px));top:${options.top || 0}rem;height:${BAR_HEIGHT}rem;--done:${(progress(task, studio.time) * 100).toFixed(2)}"
  >
    <span class="paint" aria-hidden="true"><span>${text}</span><span class="fill">${text}</span></span
    >${
      name?.at === 'flag'
        ? html`<span
            class="flagged ${name.left ? 'left' : ''}"
            aria-hidden="true"
            style="--line:${name.row};--slide:${(name.slide || 0).toFixed(1)}px"
            ><i></i><b>${name.text}</b></span
          >`
        : /left|right/.test(name?.at)
          ? html`<span class="beside ${name.at}" aria-hidden="true"><b>${name.text}</b></span>`
          : ''
    }${options.drag ? html`<i class="grab" data-edge="end" aria-hidden="true"></i>` : ''}
  </button>`;
}
/* In rem: a bar, the line above it for a name that fits nowhere else, and the air around it. */
export const BAR_HEIGHT = 1.5;
const LINE = 1;
const PAD = 0.25;
const GAP = 0.125;
/* One performer's work: overlapping tasks take rows of their own, each with room for its names. */
export function lane(model, tasks, timeAxis, width, options = {}) {
  const { rows, count } = pack(tasks);
  const bars = [];
  const at = new Map();
  let top = PAD;
  for (let row = 0; row < count; row++) {
    const mine = tasks.filter((_, index) => rows[index] === row);
    const names = nameBars(mine, timeAxis, width, options.inside || timeAxis.step >= 360);
    top += (row ? GAP : 0) + names.rows * LINE;
    for (const task of mine) {
      bars.push(
        taskBar(model, task, timeAxis, names.of(task), { top, drag: options.drag, skip: options.skip })
      );
      at.set(task.id, top);
    }
    top += BAR_HEIGHT;
  }
  return { bars, at, height: top + PAD };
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

/* ---------- State over time ---------- */
export function plot(series, timeAxis, time) {
  const all = series.points.filter((point) => typeof point.value === 'number');
  const from = all.findLastIndex((p) => p.time <= timeAxis.from);
  const pts = from > 0 ? all.slice(from) : all;
  const seen = pts.filter((p) => p.time <= timeAxis.to);
  const vals = (seen.length ? seen : pts).map((p) => p.value);
  const low = Math.min(...vals);
  const high = Math.max(...vals);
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
  return html`<div class="plot">
    <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
      <path d="${line(timeAxis.to)}" />
      ${time > timeAxis.from ? html`<path class="past" d="${line(time)}" />` : ''}</svg
    ><span class="lim hi">${showAs(series.property, high)}</span>${
      high === low ? '' : html`<span class="lim lo">${showAs(series.property, low)}</span>`
    }${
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
      ${attr('data-band', on && `${start},${end},${across.toFixed(1)},${fits ? need.toFixed(1) : 0}`)}
      style="--done:${on ? (((time - start) / (end - start)) * 100).toFixed(1) : 0};left:${x.toFixed(3)}%;width:max(2px, calc(${length.toFixed(3)}% - 1px))"
      aria-label="${tip}"
      ${attr('data-tip', !fits && tip)}
    >
      ${
        !fits
          ? ''
          : on
            ? html`<span><b>${words}</b></span
                ><span class="fill" aria-hidden="true"><b>${words}</b></span>`
            : words
      }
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
/* Big clock digits: hours end at the colon and minutes start from it, so nothing shifts as they change. */
export const clockFace = (text) => {
  const [height, min] = text.split(':');
  return min === undefined ? html`${text}` : html`<span>${height}</span><i>:</i><span>${min}</span>`;
};
export { typeIcon };
