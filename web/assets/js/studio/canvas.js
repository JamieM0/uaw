/* One canvas for Physical, Digital and Displays: pan, zoom, select, move, resize, draw and nudge.
   A view describes its boxes in its own units. While something is dragged its box is held here, and
   the project changes once, when the pointer is released. */
import { btn } from './ui.js';
import { studio, render } from './session.js';
import { clamp } from './format.js';
import { remPixels, textWidth, token } from './parts.js';
import { html, $ } from './html.js';

const cams = new Map();
let cfg = null;
let act = null;
let frame = 0;
export const live = new Map();
/* What the canvas is showing now, so commands know whether zoom means time or space. */
export const here = () => Boolean(cfg && $('.floor') && studio.screen === 'model');
export const forget = () => {
  cams.clear();
  glide = null;
  live.clear();
  act = null;
  cfg = null;
};
const redraw = () => {
  cancelAnimationFrame(frame);
  frame = requestAnimationFrame(render);
};

/* How a view shares its room between the drawing and the list of what is in it. A narrow, tall room, such
   as a phone, has the drawing on top and the list below, and the drawing stays clear of an open panel. */
export function split(width, height) {
  const stacked = width <= 800 && height > width * 0.9;
  if (!stacked) {
    const lane = width > 800 ? token('--lane') : 0;
    return { lane, stacked, list: lane > 0, width: width - lane, height };
  }
  const covered = studio.selection && innerWidth <= 860 ? innerHeight * 0.5 : 0;
  const share = Math.max(200, height * 0.42);
  return {
    lane: 0,
    stacked,
    list: true,
    width,
    height: Math.round(covered ? Math.min(share, Math.max(150, height - covered)) : share)
  };
}
/* In a small drawing a name that does not fit gives way to a number, and the list has the same number. */
export function numbered(items, boxes, cam, nameOf, spare = 0) {
  const size = remPixels() * 0.8125;
  const short = items.some(
    (one) => textWidth(nameOf(one), size) + spare > boxes.get(one.id).width * cam.scale
  );
  return new Map(short ? items.map((one, index) => [one.id, index + 1]) : []);
}

/* options: { boxes: Map, grid, least: [w, h], commit(list), resize, lasso, draw(box), pick(ids), carry, max, min, pad } */
export function stage(key, bounds, width, height, options) {
  const known = cams.has(key);
  const cam = cams.get(key) || { auto: true, scale: 1, x: 0, y: 0 };
  cams.set(key, cam);
  cfg = { key, bounds, w: width, h: height, cam, ...options };
  if (act) return cam;
  const was = { scale: cam.scale, x: cam.x, y: cam.y };
  const resized = cam.w !== width || cam.h !== height;
  const jump = Math.abs((cam.w || width) - width) > 80 || Math.abs((cam.h || height) - height) > 80;
  if (glide?.cam === cam && !resized) return step();
  glide = null;
  const chosen = reveal(resized);
  if (cam.auto) fit();
  cam.w = width;
  cam.h = height;
  const moved = Math.abs(cam.x - was.x) + Math.abs(cam.y - was.y) > 2 || cam.scale !== was.scale;
  if (known && moved && (jump || chosen || cam.smooth) && !still.matches) {
    glide = { cam, from: was, to: { scale: cam.scale, x: cam.x, y: cam.y }, began: performance.now() };
    step();
  }
  cam.smooth = false;
  return cam;
}
/* A change of view the person did not make by hand is shown as a short move, so they keep their place. */
const still = matchMedia('(prefers-reduced-motion: reduce)');
const GLIDE = 220;
let glide = null;
function step() {
  const { cam, from, to, began } = glide;
  const part = clamp((performance.now() - began) / GLIDE, 0, 1);
  const eased = 1 - (1 - part) ** 3;
  for (const key of ['scale', 'x', 'y']) cam[key] = from[key] + (to[key] - from[key]) * eased;
  if (part < 1) redraw();
  else glide = null;
  return cam;
}
const settle = () => {
  if (glide) Object.assign(glide.cam, glide.to);
  glide = null;
};
/* A press or a wheel turn takes hold of the drawing where it is, so what is under the pointer stays there.
   A view that fits itself carries on to its place afterwards. */
const hold = () => {
  if (glide) glide.cam.smooth = true;
  glide = null;
};
/* What is selected stays in sight, with some of what is around it. When everything was in sight before
   a panel opened, everything stays in sight. Returns whether the view had to change for a selection. */
function reveal(resized) {
  const { cam, w: width, h: height, boxes, bounds } = cfg;
  const id = studio.selection?.ids ? null : studio.selection?.id;
  const box = boxes.get(id) || cfg.all?.get(id);
  const picked = cam.sel !== id;
  cam.sel = id;
  if (cam.auto || !cam.w || (!picked && !resized)) return false;
  const seen = (area, margin, w, h) =>
    area.x * cam.scale + cam.x >= margin &&
    area.y * cam.scale + cam.y >= margin &&
    (area.x + area.width) * cam.scale + cam.x <= w - margin &&
    (area.y + area.height) * cam.scale + cam.y <= h - margin;
  if (resized && seen(bounds, 0, cam.w, cam.h)) {
    if (!seen(bounds, 24, width, height)) fit(cam.scale);
    return false;
  }
  if (!box) return false;
  const around = Math.min(96, width * 0.12, height * 0.12);
  if (seen(box, around, width, height)) return false;
  cam.scale = Math.min(
    cam.scale,
    (width - 2 * around) / (box.width || 1),
    (height - 2 * around) / (box.height || 1)
  );
  const into = (offset, start, size, room) => {
    const from = start * cam.scale + offset;
    if (from < around) return offset + around - from;
    const to = from + size * cam.scale;
    return to > room - around ? offset + room - around - to : offset;
  };
  cam.x = into(cam.x, box.x, box.width, width);
  cam.y = into(cam.y, box.y, box.height, height);
  return picked;
}
/* Below this height a drawing shows no buttons over itself. */
const SHORT = 200;
function fit(most = Infinity) {
  const { bounds, w: width, h: height, cam, pad = [40, 40, 56, 40], max = 3, min = 0.05 } = cfg;
  /* A small drawing keeps a narrow edge, and room below for its zoom buttons when it is tall enough. */
  const [top, right, bottom, left] = width < 560 ? [36, 20, height < SHORT ? 16 : 56, 20] : pad;
  cam.scale = Math.min(
    most,
    clamp(
      Math.min((width - left - right) / (bounds.width || 1), (height - top - bottom) / (bounds.height || 1)),
      min,
      max
    )
  );
  cam.x = left + (width - left - right - bounds.width * cam.scale) / 2 - bounds.x * cam.scale;
  cam.y = top + (height - top - bottom - bounds.height * cam.scale) / 2 - bounds.y * cam.scale;
}
function zoomTo(scale, aroundX = cfg.w / 2, aroundY = cfg.h / 2) {
  settle();
  const camera = cfg.cam;
  const next = clamp(scale, cfg.min ? cfg.min / 4 : 0.05, (cfg.max || 3) * 3);
  const r = next / camera.scale;
  camera.x = aroundX - (aroundX - camera.x) * r;
  camera.y = aroundY - (aroundY - camera.y) * r;
  camera.scale = next;
  camera.auto = false;
  render();
}
export const zoomBy = (f) => zoomTo(cfg.cam.scale * f);
export const fitAll = () => {
  cfg.cam.auto = true;
  cfg.cam.smooth = true;
  render();
};
export const zoomer = (cam, options = {}) =>
  cfg.h < SHORT
    ? ''
    : html`<div class="zoom">
        ${btn('canvas-zoom', '', { icon: 'minus', cls: 'icon', label: 'Zoom out', arg: -1 })}<output
          aria-live="off"
          >${Math.round((cam.scale / (options.unit || 1)) * 100)}%</output
        >${btn('canvas-zoom', '', { icon: 'plus', cls: 'icon', label: 'Zoom in', arg: 1 })}${btn(
          'canvas-zoom',
          '',
          { icon: 'fit', cls: 'icon', label: 'Show everything', arg: 0 }
        )}
      </div>`;
export const style = (cam, grid) =>
  `--m:${Math.max(grid * cam.scale, 8).toFixed(2)}px;--ox:${cam.x.toFixed(1)}px;--oy:${cam.y.toFixed(1)}px`;
export const placeStyle = (cam, box) =>
  `left:${(box.x * cam.scale).toFixed(1)}px;top:${(box.y * cam.scale).toFixed(1)}px;width:${(box.width * cam.scale).toFixed(1)}px;height:${(box.height * cam.scale).toFixed(1)}px`;
/* A box as it is now: where it is being dragged, or where the project has it. */
export const boxOf = (id, given) => live.get(id) || given;
export const boundsOf = (boxes, extra = 0) => {
  const list = [...boxes];
  if (!list.length) return { x: 0, y: 0, width: 400, height: 260 };
  const x = Math.min(...list.map((box) => box.x));
  const y = Math.min(...list.map((box) => box.y));
  return {
    x: x - extra,
    y: y - extra,
    width: Math.max(...list.map((box) => box.x + box.width)) - x + extra * 2,
    height: Math.max(...list.map((box) => box.y + box.height)) - y + extra * 2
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
/* The middle handles need a long enough side, and a box deep enough that they do not cover all of it. */
const handy = (direction, width, height) => {
  if (direction.length > 1) return true;
  const [side, depth] = /[ns]/.test(direction) ? [width, height] : [height, width];
  return side > 44 && depth > 28;
};
export function overlay(cam, ids, size = (box) => `${Math.round(box.width)} × ${Math.round(box.height)}`) {
  const shown = ids.filter((id) => cfg.boxes.has(id));
  const one = shown.length === 1 && cfg.resize !== false;
  const drawn = act?.rect;
  return html`${shown.map((id) => {
    const box = boxOf(id, cfg.boxes.get(id));
    const width = box.width * cam.scale;
    const height = box.height * cam.scale;
    return html`<div
        class="frame-on ${one ? '' : 'also'}"
        data-key="on-${id}"
        style="${placeStyle(cam, box)}"
      >
        ${
          one
            ? HANDLES.filter(([d]) => handy(d, width, height)).map(
                ([d, x, y, c]) =>
                  html`<i
                    class="handle ${c}"
                    data-handle="${d}"
                    data-id="${id}"
                    style="left:${x}%;top:${y}%"
                  ></i>`
              )
            : ''
        }
      </div>
      ${
        live.has(id) && shown.length === 1
          ? html`<span
              class="dim"
              style="left:${(box.x * cam.scale).toFixed(1)}px;top:${((box.y + box.height) * cam.scale + 8).toFixed(1)}px"
              >${
                act?.kind === 'move'
                  ? act.place?.(box) || `${Math.round(box.x)}, ${Math.round(box.y)}`
                  : size(box)
              }</span
            >`
          : ''
      }`;
  })}
  ${(act?.lines || []).map(
    (line) =>
      html`<i
        class="guide"
        style="${
          line.vertical
            ? `left:${(line.at * cam.scale).toFixed(1)}px;top:${(line.from * cam.scale).toFixed(1)}px;height:${((line.to - line.from) * cam.scale).toFixed(1)}px;width:0`
            : `top:${(line.at * cam.scale).toFixed(1)}px;left:${(line.from * cam.scale).toFixed(1)}px;width:${((line.to - line.from) * cam.scale).toFixed(1)}px;height:0`
        }"
      ></i>`
  )}
  ${
    drawn
      ? html`<div class="lasso" style="${placeStyle(cam, drawn)}"></div>
          ${
            act.kind === 'draw' && drawn.width * cam.scale > 4
              ? html`<span
                  class="dim"
                  style="left:${(drawn.x * cam.scale).toFixed(1)}px;top:${((drawn.y + drawn.height) * cam.scale + 8).toFixed(1)}px"
                  >${size(drawn)}</span
                >`
              : ''
          }`
      : ''
  }`;
}
export const carrying = () => (act?.kind === 'carry' && act.moved ? act : null);

/* ---------- The pointer ---------- */
const spot = (event) => {
  const box = $('.floor').getBoundingClientRect();
  return {
    px: event.clientX - box.left,
    py: event.clientY - box.top,
    x: (event.clientX - box.left - cfg.cam.x) / cfg.cam.scale,
    y: (event.clientY - box.top - cfg.cam.y) / cfg.cam.scale
  };
};
const grid = (event) => (studio.snapping !== event.altKey ? cfg.grid || 1 : cfg.fine || cfg.grid / 10 || 1);
const round = (value, g) => Math.round(value / g) * g;
const tidy = (value) => Math.round(value * 1000) / 1000;
/* Line up with the edges and centres of the other boxes. */
function align(box, ids, edges) {
  const near = 6 / cfg.cam.scale;
  const out = { dx: 0, dy: 0, lines: [] };
  const others = [...cfg.boxes].filter(([id]) => !ids.includes(id)).map(([, options]) => options);
  if (cfg.frame) others.push(cfg.frame);
  for (const [axis, position, size, lines, extent] of [
    ['dx', 'x', 'width', 'y', 'height'],
    ['dy', 'y', 'height', 'x', 'width']
  ]) {
    let best = null;
    for (const other of others)
      for (const anchor of edges[axis])
        for (const part of [0, 0.5, 1]) {
          const d = other[position] + other[size] * part - (box[position] + box[size] * anchor);
          if (Math.abs(d) < near && (!best || Math.abs(d) < Math.abs(best.offset)))
            best = {
              offset: d,
              at: other[position] + other[size] * part,
              from: Math.min(other[lines], box[lines]),
              to: Math.max(other[lines] + other[extent], box[lines] + box[extent])
            };
        }
    if (best) {
      out[axis] = best.offset;
      out.lines.push({ vertical: axis === 'dx', at: best.at, from: best.from, to: best.to });
    }
  }
  return out;
}
export function pointer(event) {
  const floor = event.target.closest?.('.floor');
  if (!floor || !cfg || event.target.closest('.zoom, .hint-bar, .empty')) return false;
  if (event.button === 2) return true;
  hold();
  const point = spot(event);
  const handle = event.target.closest('[data-handle]');
  const box = event.target.closest('[data-box]');
  const thing = event.target.closest('[data-carry]');
  const id = handle?.dataset.id || box?.dataset.box;
  const inFrame =
    cfg.frame && point.x >= 0 && point.y >= 0 && point.x <= cfg.frame.width && point.y <= cfg.frame.height;
  if (event.button === 1 || studio.tool === 'hand')
    act = { kind: 'pan', from: point, x: cfg.cam.x, y: cfg.cam.y };
  else if (studio.tool === 'draw' && cfg.draw) act = { kind: 'draw', from: point };
  else if (thing && cfg.carry)
    act = { kind: 'carry', from: point, id: thing.dataset.carry, px: point.px, py: point.py };
  else if (handle)
    act = { kind: 'size', from: point, dir: handle.dataset.handle, ids: [id], was: { ...cfg.boxes.get(id) } };
  else if (box && cfg.commit && cfg.boxes.has(id)) {
    const all = studio.selection?.ids?.includes(id) ? studio.selection.ids : [id];
    act = {
      kind: 'move',
      from: point,
      ids: all,
      was: new Map(all.map((key) => [key, { ...cfg.boxes.get(key) }])),
      place: cfg.place
    };
  } else if (cfg.lasso && inFrame && event.pointerType !== 'touch')
    act = {
      kind: 'lasso',
      from: point,
      add: event.shiftKey ? studio.selection?.ids || (studio.selection ? [studio.selection.id] : []) : []
    };
  else act = { kind: 'pan', from: point, x: cfg.cam.x, y: cfg.cam.y, bare: !box && !thing };
  act.floor = floor;
  if (handle || act.kind === 'draw' || act.kind === 'lasso') event.preventDefault();
  floor.focus({ preventScroll: true });
  const done = (value) => {
    removeEventListener('pointermove', move);
    removeEventListener('pointerup', done);
    removeEventListener('pointercancel', drop);
    finish(value);
  };
  const drop = () => {
    act = null;
    live.clear();
    done(event);
  };
  addEventListener('pointermove', move);
  addEventListener('pointerup', done);
  addEventListener('pointercancel', drop);
  return true;
}
function move(event) {
  if (!act || !cfg) return;
  const point = spot(event);
  const dx = point.x - act.from.x;
  const dy = point.y - act.from.y;
  if (!act.moved && Math.hypot(point.px - act.from.px, point.py - act.from.py) < 4) return;
  act.moved = true;
  if (act.kind === 'pan') {
    cfg.cam.x = act.x + point.px - act.from.px;
    cfg.cam.y = act.y + point.py - act.from.py;
    cfg.cam.auto = false;
    act.floor.classList.add('panning');
    act.floor.style.setProperty('--ox', `${cfg.cam.x.toFixed(1)}px`);
    act.floor.style.setProperty('--oy', `${cfg.cam.y.toFixed(1)}px`);
    return;
  }
  const gridSize = grid(event);
  act.lines = [];
  if (act.kind === 'draw') {
    const start = [round(act.from.x, gridSize), round(act.from.y, gridSize)];
    const corner = [round(point.x, gridSize), round(point.y, gridSize)];
    act.rect = {
      x: Math.min(start[0], corner[0]),
      y: Math.min(start[1], corner[1]),
      width: Math.abs(start[0] - corner[0]),
      height: Math.abs(start[1] - corner[1])
    };
  }
  if (act.kind === 'lasso') {
    act.rect = {
      x: Math.min(act.from.x, point.x),
      y: Math.min(act.from.y, point.y),
      width: Math.abs(dx),
      height: Math.abs(dy)
    };
    const rect = act.rect;
    act.ids = [...cfg.boxes]
      .filter(
        ([, box]) =>
          box.x < rect.x + rect.width &&
          box.x + box.width > rect.x &&
          box.y < rect.y + rect.height &&
          box.y + box.height > rect.y
      )
      .map(([id]) => id);
  }
  if (act.kind === 'carry') {
    act.px = point.px;
    act.py = point.py;
    act.x = point.x;
    act.y = point.y;
    act.over = [...cfg.boxes].findLast(
      ([, box]) =>
        point.x >= box.x && point.x <= box.x + box.width && point.y >= box.y && point.y <= box.y + box.height
    )?.[0];
  }
  if (act.kind === 'move') {
    const first = act.was.get(act.ids[0]);
    let nextX = round(first.x + dx, gridSize);
    let nextY = round(first.y + dy, gridSize);
    const free = { ...first, x: first.x + dx, y: first.y + dy };
    if (studio.snapping !== event.altKey) {
      const aligned = align(free, act.ids, { dx: [0, 0.5, 1], dy: [0, 0.5, 1] });
      if (aligned.dx || aligned.lines.some((line) => line.vertical)) nextX = free.x + aligned.dx;
      if (aligned.dy || aligned.lines.some((line) => !line.vertical)) nextY = free.y + aligned.dy;
      act.lines = aligned.lines;
    }
    const moveX = nextX - first.x;
    const moveY = nextY - first.y;
    for (const id of act.ids) {
      const before = act.was.get(id);
      live.set(id, cfg.hold({ ...before, x: tidy(before.x + moveX), y: tidy(before.y + moveY) }));
    }
  }
  if (act.kind === 'size') {
    const was = act.was;
    const direction = act.dir;
    const [leastWidth, leastHeight] = cfg.least || [1, 1];
    let left = was.x;
    let top = was.y;
    let right = was.x + was.width;
    let bottom = was.y + was.height;
    if (direction.includes('w')) left = Math.min(round(left + dx, gridSize), right - leastWidth);
    if (direction.includes('e')) right = Math.max(round(right + dx, gridSize), left + leastWidth);
    if (direction.includes('n')) top = Math.min(round(top + dy, gridSize), bottom - leastHeight);
    if (direction.includes('s')) bottom = Math.max(round(bottom + dy, gridSize), top + leastHeight);
    if (event.shiftKey && direction.length > 1) {
      const ratio = Math.max((right - left) / was.width, (bottom - top) / was.height);
      const newWidth = was.width * ratio;
      const newHeight = was.height * ratio;
      if (direction.includes('w')) left = right - newWidth;
      else right = left + newWidth;
      if (direction.includes('n')) top = bottom - newHeight;
      else bottom = top + newHeight;
    }
    live.set(
      act.ids[0],
      cfg.hold({ x: tidy(left), y: tidy(top), width: tidy(right - left), height: tidy(bottom - top) }, true)
    );
  }
  act.floor.classList.add('dragging');
  redraw();
}
function finish(event) {
  const action = act;
  act = null;
  action?.floor.classList.remove('dragging', 'panning');
  if (!action || !cfg) return render();
  if (!action.moved) {
    if (action.bare || action.kind === 'lasso') {
      if (studio.selection) cfg.pick([]);
    } else if (action.kind === 'draw') {
      cfg.cam.auto = false;
      cfg.draw(null, spot(event));
    }
    return;
  }
  /* A drag ends in a click on whatever is under it. That click must not select. */
  if (action.kind !== 'pan') {
    const stop = (event) => {
      event.stopPropagation();
      event.preventDefault();
    };
    addEventListener('click', stop, { capture: true, once: true });
    setTimeout(() => removeEventListener('click', stop, { capture: true }));
  }
  if (action.kind === 'pan') return;
  cfg.cam.auto = false;
  if (action.kind === 'draw')
    return cfg.draw(
      action.rect.width * cfg.cam.scale > 8 && action.rect.height * cfg.cam.scale > 8 ? action.rect : null,
      action.from
    );
  if (action.kind === 'lasso') return cfg.pick([...new Set([...action.add, ...action.ids])]);
  if (action.kind === 'carry') {
    if (action.over) cfg.carry(action.id, action.over);
    return render();
  }
  const list = [...live];
  live.clear();
  if (list.length) cfg.commit(list);
  else render();
}
export function wheel(event) {
  if (!event.target.closest?.('.floor') || !cfg) return false;
  event.preventDefault();
  hold();
  const p = spot(event);
  const camera = cfg.cam;
  if (event.ctrlKey || event.metaKey)
    zoomTo(camera.scale * Math.exp(-clamp(event.deltaY, -60, 60) * 0.008), p.px, p.py);
  else {
    camera.x -= event.shiftKey ? event.deltaY : event.deltaX;
    camera.y -= event.shiftKey ? 0 : event.deltaY;
    camera.auto = false;
    const f = $('.floor').style;
    f.setProperty('--ox', `${camera.x.toFixed(1)}px`);
    f.setProperty('--oy', `${camera.y.toFixed(1)}px`);
  }
  return true;
}
/* Arrows move what is selected, with Shift they resize it. With nothing selected they move the view. */
export function keys(event) {
  if (!event.target.closest?.('.floor') || !cfg) return false;
  if (event.key === 'Escape' && (act || studio.tool !== 'select')) {
    act = null;
    live.clear();
    studio.tool = 'select';
    render();
    return true;
  }
  const direction = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[
    event.key
  ];
  if (!direction || event.metaKey || event.ctrlKey) return false;
  event.preventDefault();
  const ids = (studio.selection?.ids || (studio.selection ? [studio.selection.id] : [])).filter((id) =>
    cfg.boxes.has(id)
  );
  if (!ids.length || !cfg.commit) {
    cfg.cam.x -= direction[0] * 60;
    cfg.cam.y -= direction[1] * 60;
    cfg.cam.auto = false;
    render();
    return true;
  }
  const gridSize = grid(event);
  const [leastWidth, leastHeight] = cfg.least || [1, 1];
  cfg.cam.auto = false;
  cfg.commit(
    ids.map((id) => {
      const box = cfg.boxes.get(id);
      return [
        id,
        cfg.hold(
          event.shiftKey
            ? {
                ...box,
                width: Math.max(leastWidth, tidy(box.width + direction[0] * gridSize)),
                height: Math.max(leastHeight, tidy(box.height + direction[1] * gridSize))
              }
            : { ...box, x: tidy(box.x + direction[0] * gridSize), y: tidy(box.y + direction[1] * gridSize) },
          event.shiftKey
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
    studio.tool = studio.tool === id ? 'select' : id;
    render();
    $('.floor')?.focus({ preventScroll: true });
  },
  'snap-toggle': () => {
    studio.snapping = !studio.snapping;
    render();
  }
};
