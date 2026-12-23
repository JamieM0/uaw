/* One canvas for Physical, Digital and Displays: pan, zoom, select, move, resize, draw and nudge.
   A view describes its boxes in its own units. While something is dragged its box is held here, and
   the project changes once, when the pointer is released. */
import { html, btn, $ } from './ui.js';
import { S, render } from './session.js';
import { clamp } from './format.js';

const cams = new Map();
let cfg = null;
let act = null;
let frame = 0;
export const live = new Map();
/* What the canvas is showing now, so commands know whether zoom means time or space. */
export const here = () => Boolean(cfg && $('.floor') && S.screen === 'model');
export const forget = () => {
  cams.clear();
  live.clear();
  act = null;
  cfg = null;
};
const redraw = () => {
  cancelAnimationFrame(frame);
  frame = requestAnimationFrame(render);
};

/* o: { boxes: Map, grid, least: [w, h], commit(list), resize, lasso, draw(box), pick(ids), carry, max, min, pad } */
export function stage(key, bounds, w, h, o) {
  const cam = cams.get(key) || { auto: true, k: 1, x: 0, y: 0 };
  cams.set(key, cam);
  cfg = { key, bounds, w, h, cam, ...o };
  if (cam.auto && !act) fit();
  else if (!act) reveal(w);
  cam.w = w;
  return cam;
}
/* Something just selected, or the panel opening over it, must not leave it out of sight. */
function reveal(w) {
  const { cam, h, boxes } = cfg;
  const id = S.sel?.ids ? null : S.sel?.id;
  const b = boxes.get(id) || cfg.all?.get(id);
  if (cam.sel === id && cam.w === w) return;
  cam.sel = id;
  if (!b) return;
  const l = b.x * cam.k + cam.x;
  const t = b.y * cam.k + cam.y;
  const W = b.width * cam.k;
  const H = b.height * cam.k;
  const m = 24;
  if (l < m || W > w - 2 * m) cam.x += m - l;
  else if (l + W > w - m) cam.x += w - m - l - W;
  if (t < m || H > h - 2 * m) cam.y += m - t;
  else if (t + H > h - m) cam.y += h - m - t - H;
}
function fit() {
  const { bounds: b, w, h, cam, pad = [40, 40, 56, 40], max = 3, min = 0.05 } = cfg;
  const [top, right, bottom, left] = pad;
  cam.k = clamp(
    Math.min((w - left - right) / (b.width || 1), (h - top - bottom) / (b.height || 1)),
    min,
    max
  );
  cam.x = left + (w - left - right - b.width * cam.k) / 2 - b.x * cam.k;
  cam.y = top + (h - top - bottom - b.height * cam.k) / 2 - b.y * cam.k;
}
function zoomTo(k, px = cfg.w / 2, py = cfg.h / 2) {
  const c = cfg.cam;
  const next = clamp(k, cfg.min ? cfg.min / 4 : 0.05, (cfg.max || 3) * 3);
  const r = next / c.k;
  c.x = px - (px - c.x) * r;
  c.y = py - (py - c.y) * r;
  c.k = next;
  c.auto = false;
  render();
}
export const zoomBy = (f) => zoomTo(cfg.cam.k * f);
export const fitAll = () => {
  cfg.cam.auto = true;
  render();
};
export const zoomer = (cam, o = {}) =>
  html`<div class="zoom">
    ${btn('canvas-zoom', '', { icon: 'minus', cls: 'icon', label: 'Zoom out', arg: -1 })}<output
      aria-live="off"
      >${Math.round((cam.k / (o.unit || 1)) * 100)}%</output
    >${btn('canvas-zoom', '', { icon: 'plus', cls: 'icon', label: 'Zoom in', arg: 1 })}${btn('canvas-zoom', '', { icon: 'fit', cls: 'icon', label: 'Show everything', arg: 0 })}
  </div>`;
export const style = (cam, grid) =>
  `--m:${Math.max(grid * cam.k, 8).toFixed(2)}px;--ox:${cam.x.toFixed(1)}px;--oy:${cam.y.toFixed(1)}px`;
export const at = (cam, b) =>
  `left:${(b.x * cam.k).toFixed(1)}px;top:${(b.y * cam.k).toFixed(1)}px;width:${(b.width * cam.k).toFixed(1)}px;height:${(b.height * cam.k).toFixed(1)}px`;
/* A box as it is now: where it is being dragged, or where the project has it. */
export const boxOf = (id, given) => live.get(id) || given;
export const boundsOf = (boxes, extra = 0) => {
  const l = [...boxes];
  if (!l.length) return { x: 0, y: 0, width: 400, height: 260 };
  const x = Math.min(...l.map((b) => b.x));
  const y = Math.min(...l.map((b) => b.y));
  return {
    x: x - extra,
    y: y - extra,
    width: Math.max(...l.map((b) => b.x + b.width)) - x + extra * 2,
    height: Math.max(...l.map((b) => b.y + b.height)) - y + extra * 2
  };
};

/* ---------- What is drawn over the boxes ---------- */
const HANDLES = [
  ['nw', 0, 0, 'nwse'],
  ['n', 50, 0, 'ns'],
  ['ne', 100, 0, 'nesw'],
  ['e', 100, 50, 'ew'],
  ['se', 100, 100, 'nwse'],
  ['s', 50, 100, 'ns'],
  ['sw', 0, 100, 'nesw'],
  ['w', 0, 50, 'ew']
];
export function overlay(cam, ids, size = (b) => `${Math.round(b.width)} × ${Math.round(b.height)}`) {
  const shown = ids.filter((id) => cfg.boxes.has(id));
  const one = shown.length === 1 && cfg.resize !== false;
  const R = act?.rect;
  return html`${shown.map((id) => {
    const b = boxOf(id, cfg.boxes.get(id));
    const w = b.width * cam.k;
    const h = b.height * cam.k;
    return html`<div class="frame-on ${one ? '' : 'also'}" data-key="on-${id}" style="${at(cam, b)}">
        ${one ? HANDLES.filter(([d]) => d.length > 1 || (/[ns]/.test(d) ? w : h) > 44).map(([d, x, y, c]) => html`<i class="handle ${c}" data-handle="${d}" data-id="${id}" style="left:${x}%;top:${y}%"></i>`) : ''}
      </div>
      ${live.has(id) && shown.length === 1 ? html`<span class="dim" style="left:${(b.x * cam.k).toFixed(1)}px;top:${((b.y + b.height) * cam.k + 8).toFixed(1)}px">${act?.kind === 'move' ? act.place?.(b) || `${Math.round(b.x)}, ${Math.round(b.y)}` : size(b)}</span>` : ''}`;
  })}
  ${(act?.lines || []).map((l) => html`<i class="guide" style="${l.v ? `left:${(l.at * cam.k).toFixed(1)}px;top:${(l.a * cam.k).toFixed(1)}px;height:${((l.b - l.a) * cam.k).toFixed(1)}px;width:0` : `top:${(l.at * cam.k).toFixed(1)}px;left:${(l.a * cam.k).toFixed(1)}px;width:${((l.b - l.a) * cam.k).toFixed(1)}px;height:0`}"></i>`)}
  ${
    R
      ? html`<div class="lasso" style="${at(cam, R)}"></div>
          ${act.kind === 'draw' && R.width * cam.k > 4 ? html`<span class="dim" style="left:${(R.x * cam.k).toFixed(1)}px;top:${((R.y + R.height) * cam.k + 8).toFixed(1)}px">${size(R)}</span>` : ''}`
      : ''
  }`;
}
export const carrying = () => (act?.kind === 'carry' && act.moved ? act : null);

/* ---------- The pointer ---------- */
const spot = (e) => {
  const r = $('.floor').getBoundingClientRect();
  return {
    px: e.clientX - r.left,
    py: e.clientY - r.top,
    x: (e.clientX - r.left - cfg.cam.x) / cfg.cam.k,
    y: (e.clientY - r.top - cfg.cam.y) / cfg.cam.k
  };
};
const grid = (e) => (S.snap !== e.altKey ? cfg.grid || 1 : cfg.fine || cfg.grid / 10 || 1);
const round = (v, g) => Math.round(v / g) * g;
const tidy = (v) => Math.round(v * 1000) / 1000;
/* Line up with the edges and centres of the other boxes. */
function align(b, ids, edges) {
  const near = 6 / cfg.cam.k;
  const out = { dx: 0, dy: 0, lines: [] };
  const others = [...cfg.boxes].filter(([id]) => !ids.includes(id)).map(([, o]) => o);
  if (cfg.frame) others.push(cfg.frame);
  for (const [axis, p, s, q, z] of [
    ['dx', 'x', 'width', 'y', 'height'],
    ['dy', 'y', 'height', 'x', 'width']
  ]) {
    let best = null;
    for (const o of others)
      for (const m of edges[axis])
        for (const n of [0, 0.5, 1]) {
          const d = o[p] + o[s] * n - (b[p] + b[s] * m);
          if (Math.abs(d) < near && (!best || Math.abs(d) < Math.abs(best.d)))
            best = { d, at: o[p] + o[s] * n, a: Math.min(o[q], b[q]), b: Math.max(o[q] + o[z], b[q] + b[z]) };
        }
    if (best) {
      out[axis] = best.d;
      out.lines.push({ v: axis === 'dx', at: best.at, a: best.a, b: best.b });
    }
  }
  return out;
}
export function pointer(e) {
  const floor = e.target.closest?.('.floor');
  if (!floor || !cfg || e.target.closest('.zoom, .hint-bar, .empty')) return false;
  if (e.button === 2) return true;
  const p = spot(e);
  const handle = e.target.closest('[data-handle]');
  const box = e.target.closest('[data-box]');
  const thing = e.target.closest('[data-carry]');
  const id = handle?.dataset.id || box?.dataset.box;
  const inFrame = cfg.frame && p.x >= 0 && p.y >= 0 && p.x <= cfg.frame.width && p.y <= cfg.frame.height;
  if (e.button === 1 || S.tool === 'hand') act = { kind: 'pan', from: p, x: cfg.cam.x, y: cfg.cam.y };
  else if (S.tool === 'draw' && cfg.draw) act = { kind: 'draw', from: p };
  else if (thing && cfg.carry) act = { kind: 'carry', from: p, id: thing.dataset.carry, px: p.px, py: p.py };
  else if (handle)
    act = { kind: 'size', from: p, dir: handle.dataset.handle, ids: [id], was: { ...cfg.boxes.get(id) } };
  else if (box && cfg.commit && cfg.boxes.has(id)) {
    const all = S.sel?.ids?.includes(id) ? S.sel.ids : [id];
    act = {
      kind: 'move',
      from: p,
      ids: all,
      was: new Map(all.map((k) => [k, { ...cfg.boxes.get(k) }])),
      place: cfg.place
    };
  } else if (cfg.lasso && inFrame && e.pointerType !== 'touch')
    act = { kind: 'lasso', from: p, add: e.shiftKey ? S.sel?.ids || (S.sel ? [S.sel.id] : []) : [] };
  else act = { kind: 'pan', from: p, x: cfg.cam.x, y: cfg.cam.y, bare: !box && !thing };
  act.floor = floor;
  if (act.kind !== 'pan' || !act.bare) {
    /* The click that follows does the selecting. */
  }
  if (handle || act.kind === 'draw' || act.kind === 'lasso') e.preventDefault();
  floor.focus({ preventScroll: true });
  const done = (v) => {
    removeEventListener('pointermove', move);
    removeEventListener('pointerup', done);
    removeEventListener('pointercancel', drop);
    finish(v);
  };
  const drop = () => {
    act = null;
    live.clear();
    done(e);
  };
  addEventListener('pointermove', move);
  addEventListener('pointerup', done);
  addEventListener('pointercancel', drop);
  return true;
}
function move(e) {
  if (!act || !cfg) return;
  const p = spot(e);
  const dx = p.x - act.from.x;
  const dy = p.y - act.from.y;
  if (!act.moved && Math.hypot(p.px - act.from.px, p.py - act.from.py) < 4) return;
  act.moved = true;
  if (act.kind === 'pan') {
    cfg.cam.x = act.x + p.px - act.from.px;
    cfg.cam.y = act.y + p.py - act.from.py;
    cfg.cam.auto = false;
    act.floor.classList.add('panning');
    act.floor.style.setProperty('--ox', `${cfg.cam.x.toFixed(1)}px`);
    act.floor.style.setProperty('--oy', `${cfg.cam.y.toFixed(1)}px`);
    return;
  }
  const g = grid(e);
  act.lines = [];
  if (act.kind === 'draw') {
    const a = [round(act.from.x, g), round(act.from.y, g)];
    const b = [round(p.x, g), round(p.y, g)];
    act.rect = {
      x: Math.min(a[0], b[0]),
      y: Math.min(a[1], b[1]),
      width: Math.abs(a[0] - b[0]),
      height: Math.abs(a[1] - b[1])
    };
  }
  if (act.kind === 'lasso') {
    act.rect = {
      x: Math.min(act.from.x, p.x),
      y: Math.min(act.from.y, p.y),
      width: Math.abs(dx),
      height: Math.abs(dy)
    };
    const r = act.rect;
    act.ids = [...cfg.boxes]
      .filter(
        ([, b]) => b.x < r.x + r.width && b.x + b.width > r.x && b.y < r.y + r.height && b.y + b.height > r.y
      )
      .map(([id]) => id);
  }
  if (act.kind === 'carry') {
    act.px = p.px;
    act.py = p.py;
    act.x = p.x;
    act.y = p.y;
    act.over = [...cfg.boxes].findLast(
      ([, b]) => p.x >= b.x && p.x <= b.x + b.width && p.y >= b.y && p.y <= b.y + b.height
    )?.[0];
  }
  if (act.kind === 'move') {
    const first = act.was.get(act.ids[0]);
    let nx = round(first.x + dx, g);
    let ny = round(first.y + dy, g);
    const free = { ...first, x: first.x + dx, y: first.y + dy };
    if (S.snap !== e.altKey) {
      const a = align(free, act.ids, { dx: [0, 0.5, 1], dy: [0, 0.5, 1] });
      if (a.dx || a.lines.some((l) => l.v)) nx = free.x + a.dx;
      if (a.dy || a.lines.some((l) => !l.v)) ny = free.y + a.dy;
      act.lines = a.lines;
    }
    const mx = nx - first.x;
    const my = ny - first.y;
    for (const id of act.ids) {
      const w = act.was.get(id);
      live.set(id, cfg.hold({ ...w, x: tidy(w.x + mx), y: tidy(w.y + my) }));
    }
  }
  if (act.kind === 'size') {
    const w = act.was;
    const d = act.dir;
    const [lw, lh] = cfg.least || [1, 1];
    let l = w.x;
    let t = w.y;
    let r = w.x + w.width;
    let b = w.y + w.height;
    if (d.includes('w')) l = Math.min(round(l + dx, g), r - lw);
    if (d.includes('e')) r = Math.max(round(r + dx, g), l + lw);
    if (d.includes('n')) t = Math.min(round(t + dy, g), b - lh);
    if (d.includes('s')) b = Math.max(round(b + dy, g), t + lh);
    if (e.shiftKey && d.length > 1) {
      const k = Math.max((r - l) / w.width, (b - t) / w.height);
      const W = w.width * k;
      const H = w.height * k;
      if (d.includes('w')) l = r - W;
      else r = l + W;
      if (d.includes('n')) t = b - H;
      else b = t + H;
    }
    live.set(act.ids[0], cfg.hold({ x: tidy(l), y: tidy(t), width: tidy(r - l), height: tidy(b - t) }, true));
  }
  act.floor.classList.add('dragging');
  redraw();
}
function finish(e) {
  const a = act;
  act = null;
  a?.floor.classList.remove('dragging', 'panning');
  if (!a || !cfg) return render();
  if (!a.moved) {
    if (a.bare || a.kind === 'lasso') {
      if (S.sel) cfg.pick([]);
    } else if (a.kind === 'draw') cfg.draw(null, spot(e));
    return;
  }
  /* A drag ends in a click on whatever is under it. That click must not select. */
  if (a.kind !== 'pan') {
    const stop = (v) => {
      v.stopPropagation();
      v.preventDefault();
    };
    addEventListener('click', stop, { capture: true, once: true });
    setTimeout(() => removeEventListener('click', stop, { capture: true }));
  }
  if (a.kind === 'pan') return;
  cfg.cam.auto = false;
  if (a.kind === 'draw')
    return cfg.draw(a.rect.width * cfg.cam.k > 8 && a.rect.height * cfg.cam.k > 8 ? a.rect : null, a.from);
  if (a.kind === 'lasso') return cfg.pick([...new Set([...a.add, ...a.ids])]);
  if (a.kind === 'carry') {
    if (a.over) cfg.carry(a.id, a.over);
    return render();
  }
  const list = [...live];
  live.clear();
  if (list.length) cfg.commit(list);
  else render();
}
export function wheel(e) {
  if (!e.target.closest?.('.floor') || !cfg) return false;
  e.preventDefault();
  const p = spot(e);
  const c = cfg.cam;
  if (e.ctrlKey || e.metaKey) zoomTo(c.k * Math.exp(-clamp(e.deltaY, -60, 60) * 0.008), p.px, p.py);
  else {
    c.x -= e.shiftKey ? e.deltaY : e.deltaX;
    c.y -= e.shiftKey ? 0 : e.deltaY;
    c.auto = false;
    const f = $('.floor').style;
    f.setProperty('--ox', `${c.x.toFixed(1)}px`);
    f.setProperty('--oy', `${c.y.toFixed(1)}px`);
  }
  return true;
}
/* Arrows move what is selected, with Shift they resize it. With nothing selected they move the view. */
export function keys(e) {
  if (!e.target.closest?.('.floor') || !cfg) return false;
  if (e.key === 'Escape' && (act || S.tool !== 'select')) {
    act = null;
    live.clear();
    S.tool = 'select';
    render();
    return true;
  }
  const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
  if (!d || e.metaKey || e.ctrlKey) return false;
  e.preventDefault();
  const ids = (S.sel?.ids || (S.sel ? [S.sel.id] : [])).filter((id) => cfg.boxes.has(id));
  if (!ids.length || !cfg.commit) {
    cfg.cam.x -= d[0] * 60;
    cfg.cam.y -= d[1] * 60;
    cfg.cam.auto = false;
    render();
    return true;
  }
  const g = grid(e);
  const [lw, lh] = cfg.least || [1, 1];
  cfg.cam.auto = false;
  cfg.commit(
    ids.map((id) => {
      const b = cfg.boxes.get(id);
      return [
        id,
        cfg.hold(
          e.shiftKey
            ? {
                ...b,
                width: Math.max(lw, tidy(b.width + d[0] * g)),
                height: Math.max(lh, tidy(b.height + d[1] * g))
              }
            : { ...b, x: tidy(b.x + d[0] * g), y: tidy(b.y + d[1] * g) },
          e.shiftKey
        )
      ];
    }),
    'nudge'
  );
  return true;
}
export const acts = {
  'canvas-zoom': (d) => (+d ? zoomBy(+d > 0 ? 1.25 : 0.8) : fitAll()),
  tool: (id) => {
    S.tool = S.tool === id ? 'select' : id;
    render();
    $('.floor')?.focus({ preventScroll: true });
  },
  'snap-toggle': () => {
    S.snap = !S.snap;
    render();
  }
};
