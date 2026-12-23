/* Drawings of time shared by several views: bars, named lanes, the overview strip, state tracks. */
import { html, attr, icon } from './ui.js';
import { typeIcon } from './icons.js';
import { S } from './state.js';
import {
  DAY,
  STATUS_WORDS,
  axis,
  domain,
  label,
  pack,
  progress,
  status,
  valueAt,
  isNumber
} from './model.js';
import { clockAt, dayName } from './calendar.js';
import { show, showAs, symbol } from './format.js';

/* ---------- Performer marks ----------
   Eight validated hues, then the same eight woven. Initials are the third cue. */
export const hue = (p) => (p ? `p${(p.slot % 8) + 1}${p.slot > 7 ? ' woven' : ''}` : 'p0');
export const who = (p) => html`<i class="who ${hue(p)}" aria-hidden="true">${p?.tag || '?'}</i>`;
export const glyph = (o) =>
  html`<span class="glyph" aria-hidden="true">${symbol(o?.emoji) || typeIcon(o?.type || 'location')}</span>`;
export function ring(task, t) {
  const s = status(task, t);
  const odd = !/upcoming|active|done/.test(s);
  return html`<span
    class="ring ${s} ${odd ? 'odd' : ''} ${hue(task.who)}"
    data-ring="${task.id}"
    style="--done:${Math.max(8, progress(task, t) * 100).toFixed(1)}"
    role="img"
    aria-label="${STATUS_WORDS[s] || s}"
    >${s === 'done' ? icon('check') : odd ? icon('minus') : ''}</span
  >`;
}
export const picked = (kind, id) => S.sel?.kind === kind && (S.sel.id === id || S.sel.ids?.includes(id));

/* ---------- Text width ---------- */
let ctx;
const widths = new Map();
export function textWidth(text, size = 13, weight = 500) {
  const k = `${size}|${weight}|${text}`;
  if (widths.has(k)) return widths.get(k);
  ctx ||= document.createElement('canvas').getContext('2d');
  ctx.font = `${weight} ${size}px "Clash Grotesk", sans-serif`;
  const w = ctx.measureText(text).width + text.length * 0.07;
  if (widths.size > 6000) widths.clear();
  widths.set(k, w);
  return w;
}
export const rem = () => parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
export const token = (name) => {
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return v.endsWith('rem') ? parseFloat(v) * rem() : parseFloat(v);
};

/* ---------- Naming bars ----------
   One rule. A name sits inside its bar when it fits. Otherwise it flies from a pole planted at the
   start of the bar, and poles are staggered so that no name covers another name or its pole. */
const MAX_ROWS = 5;
function nameBars(tasks, ax, width, o = {}) {
  const place = (order) => {
    const size = rem() * 0.8125;
    const X = (t) => (ax.x(t) / 100) * width;
    const out = new Map();
    const flags = [];
    const free = (span, x, r) =>
      flags.every(
        (f) =>
          (f.r !== r || span[1] <= f.span[0] || span[0] >= f.span[1]) &&
          !(f.r <= r && x > f.span[0] && x < f.span[1]) &&
          !(f.r >= r && f.x > span[0] && f.x < span[1])
      );
    for (const t of order) {
      const x = Math.max(0, X(t.start));
      const w = Math.min(width, X(t.end)) - x;
      const bare = textWidth(t.name, size);
      const long = t.emoji ? bare + size * 1.7 : bare;
      if (long + 18 <= w) {
        out.set(t, { at: 'in', text: t.emoji ? `${t.emoji} ${t.name}` : t.name });
        continue;
      }
      if (bare + 18 <= w) {
        out.set(t, { at: 'in', text: t.name });
        continue;
      }
      if (o.inside || t.start < ax.a) {
        out.set(t, { at: 'none' });
        continue;
      }
      /* Right of its pole, or left of it, or across the top of it when neither side has room. */
      const n = bare + 14;
      const over = x + n > width;
      const sides = !over ? [[x, x + n], x >= n && [x - n, x]] : x >= n ? [[x - n, x]] : [[width - n, width]];
      let found;
      for (const span of sides) {
        if (found || !span || span[0] < 0) continue;
        for (let r = 0; r < MAX_ROWS; r++)
          if (free(span, x, r)) {
            found = { x, span, r };
            break;
          }
      }
      if (!found) {
        out.set(t, { at: 'none' });
        continue;
      }
      flags.push(found);
      out.set(t, {
        at: 'flag',
        text: t.name,
        r: found.r,
        left: found.span[1] === x,
        slide: found.span[1] === x ? 0 : x - found.span[0]
      });
    }
    return { of: (t) => out.get(t), rows: flags.length ? Math.max(...flags.map((f) => f.r)) + 1 : 0 };
  };
  /* Names near the right edge fly to the left, so those poles read best in the opposite order. */
  const late = [...tasks].sort((a, b) => b.start - a.start);
  const turns = (t) => (ax.x(t.start) / 100) * width + textWidth(t.name, rem() * 0.8125) + 14 > width;
  const lost = (p) => late.filter((t) => p.of(t).at === 'none').length;
  const best = (orders) => {
    let top;
    for (const o of orders) {
      const p = place(o);
      const n = lost(p);
      if (!top || n < top.n || (n === top.n && p.rows < top.p.rows)) top = { p, n };
      if (!n) break;
    }
    return top.p;
  };
  const early = late.filter(turns).reverse();
  const rest = late.filter((t) => !turns(t));
  const names = best([late, [...early, ...rest], [...rest, ...early]]);
  /* When there is no room for every name, the picked task keeps its own first, then those under way. */
  const rank = (t) => (picked('task', t.id) ? 0 : status(t, S.t) === 'active' ? 1 : 2);
  if (!late.some((t) => rank(t) < 2 && names.of(t).at === 'none')) return names;
  const again = place([...late].sort((a, b) => rank(a) - rank(b)));
  return { of: again.of, rows: Math.max(names.rows, again.rows) };
}
const when = (m, t) =>
  `${label(m, t.start)} to ${m.multi && Math.floor(t.end / DAY) !== Math.floor(t.start / DAY) ? label(m, t.end) : clockAt(m.frame, t.end)}`;
export function bar(m, t, ax, name, o = {}) {
  const left = ax.x(t.start);
  const w = ax.x(t.end) - left;
  const s = status(t, S.t);
  const text = name?.at === 'in' ? html`<b>${name.text}</b>` : '';
  return html`<button
    type="button"
    class="task ${s} ${hue(t.who)}"
    data-key="${t.id}"
    data-act="select-task"
    data-arg="${t.id}"
    data-bar="${t.id}"
    ${attr('data-drag', o.drag && 'task')}
    aria-pressed="${String(picked('task', t.id))}"
    aria-label="${t.name}, ${t.performer}, ${when(m, t)}, ${(STATUS_WORDS[s] || s).toLowerCase()}"
    data-tip="${t.name}, ${when(m, t)}"
    style="left:${left.toFixed(4)}%;width:max(3px, calc(${w.toFixed(4)}% - 2px));top:${o.top || 0}rem;height:${o.height || BAR}rem;--done:${(progress(t, S.t) * 100).toFixed(2)}"
  >
    <span class="paint" aria-hidden="true"><span>${text}</span><span class="fill">${text}</span></span
    >${name?.at === 'flag' ? html`<span class="flagged ${name.left ? 'left' : ''}" aria-hidden="true" style="--row:${name.r};--slide:${(name.slide || 0).toFixed(1)}px"><i></i><b>${name.text}</b></span>` : ''}${o.drag ? html`<i class="grab" data-edge="end" aria-hidden="true"></i>` : ''}
  </button>`;
}
export const BAR = 1.75;
const LINE = 1.25;
const PAD = 0.5;
/* One performer's work: overlapping tasks take rows of their own, each with room for its names. */
export function lane(m, tasks, ax, width, o = {}) {
  const { rows, count } = pack(tasks);
  const bars = [];
  const at = new Map();
  let top = PAD;
  for (let r = 0; r < count; r++) {
    const mine = tasks.filter((_, i) => rows[i] === r);
    const names = nameBars(mine, ax, width, { inside: o.inside || ax.step >= 360 });
    top += names.rows * LINE;
    for (const t of mine) {
      bars.push(bar(m, t, ax, names.of(t), { top, drag: o.drag }));
      at.set(t.id, top);
    }
    top += BAR + (r < count - 1 ? 0.25 : PAD);
  }
  return { bars, at, height: Math.max(top, 2.75) };
}
export const ticksOf = (m, ax, edge = 1) =>
  ax.ticks.filter((t) => ax.x(t) > edge && ax.x(t) < 100 - edge / 2);
export const tickText = (m, ax, t) =>
  ax.step >= DAY || (m.multi && t % DAY === 0)
    ? m.frame.dated
      ? dayName(m.frame, Math.floor(t / DAY))
      : ax.step >= DAY && ax.dense
        ? String(Math.floor(t / DAY) + 1)
        : `Day ${Math.floor(t / DAY) + 1}`
    : clockAt(m.frame, t);

/* ---------- Problems on the time axis ---------- */
export function flags(m, ax, list) {
  const at = new Map();
  for (const p of list)
    if (p.time != null && p.severity !== 'info' && ax.x(p.time) >= 0 && ax.x(p.time) <= 100) {
      if (!at.has(p.time)) at.set(p.time, []);
      at.get(p.time).push(p);
    }
  return [...at].map(
    ([t, ps]) =>
      html`<button
        type="button"
        class="flag"
        data-act="problem"
        data-arg="${ps[0].key}"
        data-t="${t}"
        style="left:${ax.x(t).toFixed(3)}%"
        aria-label="${ps.length > 1 ? `${ps.length} problems` : 'Problem'} at ${label(m, t)}: ${ps[0].said}"
        data-tip="${label(m, t)}: ${ps.length > 1 ? `${ps.length} problems. ` : ''}${ps[0].said}"
      >
        ${icon('problem')}
      </button>`
  );
}

/* ---------- The whole run as thin marks ----------
   The same picture everywhere: the dock, the project list, the month view and pickers. */
const depth = (lanes) => {
  const h = 100 / Math.max(lanes, 3);
  return { h, off: (100 - h * lanes) / 2 };
};
export function strip(m) {
  const [a, b] = domain(m);
  const ax = axis(a, b, 1000);
  const order = new Map(m.performers.map((p, i) => [p.id, i]));
  const { h, off } = depth(m.performers.length || 1);
  return html`<div class="marks" aria-hidden="true">
    ${m.timed.map((t) => html`<i class="${hue(t.who)}" data-bar="${t.id}" style="left:${ax.x(t.start).toFixed(3)}%;width:max(2px, calc(${(ax.x(t.end) - ax.x(t.start)).toFixed(3)}% - 1px));top:${(off + (order.get(t.by) ?? 0) * h).toFixed(2)}%;height:calc(${h.toFixed(2)}% - 1.5px);--done:${(progress(t, S.t) * 100).toFixed(2)}"></i>`)}
  </div>`;
}
export function fingerprint(s, range) {
  if (!s?.marks?.length) return html`<div class="print none" aria-hidden="true"></div>`;
  const [a, b] = range || s.range;
  const { h, off } = depth(s.performers || 1);
  return html`<div class="print" aria-hidden="true">
    ${s.marks.filter((x) => x[1] > a && x[0] < b).map(([from, to, n, slot = n]) => html`<i class="${hue(slot < 0 ? null : { slot })}" style="left:${(((from - a) / (b - a)) * 100).toFixed(2)}%;width:max(2px, calc(${(((to - from) / (b - a)) * 100).toFixed(2)}% - 1px));top:${(off + Math.max(n, 0) * h).toFixed(2)}%;height:calc(${h.toFixed(2)}% - 1.5px)"></i>`)}
  </div>`;
}

/* ---------- State over time ---------- */
export function plot(s, ax, t) {
  const all = s.points.filter((p) => typeof p.v === 'number');
  const from = all.findLastIndex((p) => p.t <= ax.a);
  const pts = from > 0 ? all.slice(from) : all;
  const seen = pts.filter((p) => p.t <= ax.b);
  const vals = (seen.length ? seen : pts).map((p) => p.v);
  const lo = Math.min(...vals);
  const hi = Math.max(...vals);
  const y = (v) => 100 - ((v - lo) / (hi - lo || 1)) * 100;
  const line = (upto) => {
    let d = '';
    let last = null;
    for (const p of pts) {
      if (p.t > upto) break;
      const x = Math.max(p.t === -Infinity ? 0 : ax.x(p.t), 0);
      d += last === null ? `M${x} ${y(p.v)}` : `L${x} ${y(last)}L${x} ${y(p.v)}`;
      last = p.v;
    }
    return last === null ? '' : d + `L${ax.x(Math.max(ax.a, Math.min(upto, ax.b)))} ${y(last)}`;
  };
  const now = valueAt(s, t)?.v;
  return html`<div class="plot">
    <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
      <path d="${line(ax.b)}" />
      ${t > ax.a ? html`<path class="past" d="${line(t)}" />` : ''}</svg
    ><span class="lim hi">${showAs(s.property, hi)}</span
    >${hi === lo ? '' : html`<span class="lim lo">${showAs(s.property, lo)}</span>`}${t >= ax.a && t <= ax.b && typeof now === 'number' ? html`<i class="pt" style="top:${y(now).toFixed(1)}%"></i>` : ''}
  </div>`;
}
/* A value that cannot be read in the room it has is not shown. It is there on hover, focus and in History. */
function bands(m, s, ax, t, width, text = show) {
  const size = rem() * 0.8125;
  const all = s.points
    .map((p, i) => ({
      v: p.v,
      from: p.t,
      a: Math.max(p.t, ax.a),
      e: Math.min(s.points[i + 1]?.t ?? ax.b, ax.b)
    }))
    .filter((p) => p.e > p.a);
  const few = all.length < 13;
  return all.map(({ v, from, a, e }) => {
    const x = ax.x(a);
    const w = ax.x(e) - x;
    const on = t >= a && t < e;
    const words = text(v);
    const fits = textWidth(words, size) + 16 <= (w / 100) * width;
    const tip = `${words}, from ${from === -Infinity ? 'the start' : label(m, from)}`;
    return html`<button
      type="button"
      class="band ${on ? 'on' : e <= t ? 'past' : ''}"
      data-act="go-time"
      data-arg="${Math.max(a, m.t0)}"
      tabindex="${fits || !few ? -1 : 0}"
      ${attr('data-band', on && `${a},${e}`)}
      style="--done:${on ? (((t - a) / (e - a)) * 100).toFixed(1) : 0};left:${x.toFixed(3)}%;width:max(2px, calc(${w.toFixed(3)}% - 1px))"
      aria-label="${tip}"
      data-tip="${tip}"
    >
      ${fits ? words : ''}
    </button>`;
  });
}
export const track = (m, s, ax, t, width, text) =>
  isNumber(s) && s.points.length > 6 ? plot(s, ax, t) : bands(m, s, ax, t, width, text);

/* A small highlighter for read-only extracts. The editor itself is Monaco. */
export function code(text) {
  const out = [];
  let last = 0;
  const re =
    /(\/\/.*|\/\*[\s\S]*?\*\/)|('(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"|`[^`]*`)|\b(const|let|return|if|else|for|of|true|false|null|function|continue)\b|\b(\d+(?:\.\d+)?)\b/g;
  for (const x of text.matchAll(re)) {
    out.push(
      text.slice(last, x.index),
      html`<span class="${x[1] ? 'o' : x[2] ? 's' : x[3] ? 'k' : 'm'}">${x[0]}</span>`
    );
    last = x.index + x[0].length;
  }
  out.push(text.slice(last));
  return html`<pre class="snip"><code>${out}</code></pre>`;
}
/* Big clock digits: hours end at the colon and minutes start from it, so nothing shifts as they change. */
export const clockFace = (text) => {
  const [h, min] = text.split(':');
  return min === undefined ? html`${text}` : html`<span>${h}</span><i>:</i><span>${min}</span>`;
};
export { typeIcon };
