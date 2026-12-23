/* Physical: the places, drawn to scale, with everything in them at the current moment. */
import { html, btn, icon, attr, select, field, group, input, check, empty, menu, toast } from '../ui.js';
import { S, edit, render, select as choose } from '../session.js';
import { exists, label, status, value, whereIs, progress } from '../model.js';
import { glyph, hue, picked, who, textWidth, token, rem } from '../parts.js';
import { artFor } from '../pictures.js';
import * as canvas from '../canvas.js';
import * as E from '../edit.js';
import { humanise, plural, show, showAs, symbol } from '../format.js';
import { head, idField } from './inspector.js';

const PPU = 20;
const ROW = 28;
const ppu = (m) => m.sim.world?.layout?.meta?.pixels_per_unit || PPU;
const nameOf = (l) => l.name || humanise(l.id);
const sized = (l) => l.shape && l.shape.width > 0 && l.shape.height > 0;
const layerOf = (l) => l.layer || 'ground';
const layers = (m) => [...new Set(m.locations.map(layerOf))];
const boxOf = (s) => ({ x: +s.x || 0, y: +s.y || 0, width: +s.width, height: +s.height });

/* Every location gets a box. One without a shape is laid out in a row, dashed, until someone places it. */
function plan(m) {
  const all = m.locations.filter((l) => !S.layer || layerOf(l) === S.layer);
  const boxes = new Map();
  const loose = new Set();
  const u = ppu(m);
  for (const l of all) if (sized(l)) boxes.set(l.id, boxOf(l.shape));
  const rest = all
    .filter((l) => !sized(l))
    .sort(
      (a, b) => (a.position?.y ?? 0) - (b.position?.y ?? 0) || (a.position?.x ?? 0) - (b.position?.x ?? 0)
    );
  if (!rest.length) return { all, boxes, loose };
  const base = boxes.size ? canvas.boundsOf(boxes.values()) : { x: 0, y: 0, width: 0, height: 0 };
  const top = boxes.size ? base.y + base.height + u * 3 : 0;
  const cols = Math.max(2, Math.ceil(Math.sqrt(rest.length * 1.4)));
  const w = u * 11;
  const h = u * 7;
  rest.forEach((l, i) => {
    boxes.set(l.id, {
      x: base.x + (i % cols) * (w + u * 1.5),
      y: top + Math.floor(i / cols) * (h + u * 2.5),
      width: w,
      height: h
    });
    loose.add(l.id);
  });
  return { all, boxes, loose };
}
export const tools = (m) => {
  const floors = layers(m);
  return html`${floors.length > 1 ? select('layer', [['', 'Every floor'], ...floors.map((f) => [f, humanise(f)])], S.layer, { label: 'Floor' }) : ''}${m.locations.length ? html`${btn('snap-toggle', 'Snap', { icon: 'snap', cls: 'opt', pressed: S.snap, title: 'Snap to the grid and to other places. Hold Alt to do the opposite.' })}<span class="rule opt"></span>` : ''}${btn('add-object', 'Add object', { icon: 'plus' })}${btn('add-location', 'Draw location', { icon: 'draw', cls: 'line', pressed: S.tool === 'draw' })}`;
};

export function physical(m, width, height) {
  if (!m.locations.length && S.tool !== 'draw')
    return html`<div class="work">
      ${empty('Where does it happen?', 'Draw the rooms, benches or stations. When the project runs, you see who and what is in each one, and watch things move between them.', html`${btn('add-location', 'Draw location', { icon: 'draw', cls: 'main' })}`)}
    </div>`;
  const t = S.t;
  const lane = width > 800 ? token('--lane') : 0;
  const W = width - lane;
  const H = height;
  const { all, boxes, loose } = plan(m);
  const u = ppu(m);
  const moving = canvas.live.size > 0;
  const cam = canvas.stage(
    'physical',
    boxes.size ? canvas.boundsOf(boxes.values()) : { x: 0, y: 0, width: u * 30, height: u * 18 },
    W,
    H,
    {
      boxes,
      grid: u / 2,
      fine: u / 10,
      least: [u, u],
      max: 3.2,
      pad: [52, 40, 64, 40],
      hold: (b) => b,
      place: (b) => `${num(b.x / u)}, ${num(b.y / u)} m`,
      resize: !loose.has(S.sel?.id),
      commit: (list, key) =>
        edit(
          (sim) => {
            for (const [id, b] of list) setShape(E.item(sim, 'location', id), b);
          },
          { flash: true, key: key && `${key}-${list[0][0]}` }
        ),
      draw: (b, p) => {
        S.tool = 'select';
        const w = u * 6;
        const h = u * 4;
        const box = b || { x: Math.round(p.x / u) * u, y: Math.round(p.y / u) * u, width: w, height: h };
        const id = edit(
          (sim) => E.addLocation(sim, { name: `Location ${m.locations.length + 1}`, shape: box }),
          {
            flash: true
          }
        );
        if (id) choose('location', id);
        requestAnimationFrame(() => {
          const n = document.querySelector('#side [data-set="name"]');
          n?.focus();
          n?.select();
        });
      },
      pick: () => choose(null),
      carry: (id, to) => {
        const o = m.byId.get(id);
        if (!o || o.location === to) return;
        edit((sim) => E.put(E.item(sim, 'object', id), 'location', to), { flash: true });
        toast(`${m.nameOf(id)} now starts in ${m.place(to)}.`);
      }
    }
  );
  const inside = new Map(all.map((l) => [l.id, []]));
  for (const o of [...m.objects, ...m.made]) {
    if (!exists(m, o.id, t)) continue;
    const at = whereIs(m, o.id, t);
    if (inside.has(at)) inside.get(at).push(o);
  }
  const busy = new Map(
    all.map((l) => [l.id, m.timed.filter((x) => x.location === l.id && status(x, t) === 'active')])
  );
  const slots = new Map(m.performers.map((p) => [p.id, p]));
  const rooms = all.map((l) => ({ l, b: canvas.boxOf(l.id, boxes.get(l.id)), on: busy.get(l.id) }));
  const carried = canvas.carrying();
  return html`<div class="canvas">
    ${lane ? outline(m, all, inside, slots) : ''}
    <div
      class="floor ${S.tool === 'draw' ? 'drawing' : ''}"
      tabindex="0"
      role="group"
      aria-label="Plan of ${plural(all.length, 'location')} at ${label(m, t)}. Tab moves between locations. Arrow keys move the one that is selected, and Shift with an arrow key resizes it."
      style="${canvas.style(cam, u)}"
    >
      <div class="world">
        ${links(rooms, cam)}${rooms.map(
          ({ l, b, on }) =>
            html`<button
              type="button"
              class="room ${on.length ? `busy ${hue(on[0].who)}` : ''} ${loose.has(l.id) ? 'loose' : ''} ${carried?.over === l.id ? 'drop' : ''}"
              data-key="room-${l.id}"
              data-box="${l.id}"
              data-act="select-location"
              data-arg="${l.id}"
              aria-pressed="${String(picked('location', l.id))}"
              ${attr('data-fill', on[0]?.id)}
              style="${canvas.at(cam, b)};--done:${on.length ? (progress(on[0], t) * 100).toFixed(1) : 0}"
              aria-label="${nameOf(l)}, ${
                inside.get(l.id).length
                  ? inside
                      .get(l.id)
                      .map((o) => m.nameOf(o.id))
                      .slice(0, 12)
                      .join(', ')
                  : 'empty'
              }${on.length ? `. ${on.map((x) => x.name).join(', ')}` : ''}"
            >
              <span class="label cut"
                >${symbol(l.emoji) ? `${symbol(l.emoji)}\u2002` : ''}${nameOf(l)}${loose.has(l.id) ? html` <small>not placed</small>` : ''}</span
              >${jobs(b, on, cam) ? html`<span class="doings">${on.slice(0, jobs(b, on, cam)).map((x, i, a) => html`<span class="doing">${who(x.who)}<span class="cut">${i === a.length - 1 && on.length > a.length ? `${on.length - i} more tasks` : x.name}</span></span>`)}</span>` : ''}
            </button>`
        )}
        ${rooms.flatMap(({ l, b, on }) => arrange(m, inside.get(l.id), { x: b.x * cam.k, y: b.y * cam.k, w: b.width * cam.k, h: b.height * cam.k - (jobs(b, on, cam) * 1.5 + (on.length ? 0.25 : 0)) * rem() }, slots, t, carried))}
        ${canvas.overlay(cam, S.sel?.kind === 'location' ? [S.sel.id] : [], (b) => `${num(b.width / u)} × ${num(b.height / u)} m`)}
      </div>
      ${S.tool === 'draw' ? html`<div class="hint-bar">Drag to draw a place, or click to drop one. ${btn('tool', 'Cancel', { cls: 'link', arg: 'select' })}</div>` : loose.size && !moving ? html`<div class="hint-bar">${loose.size === all.length ? 'These places have no size yet. Drag one to place it.' : `${plural(loose.size, 'place')} not placed yet. Drag to place.`}</div>` : ''}${scale(cam, u)}${canvas.zoomer(cam)}
    </div>
  </div>`;
}
/* How many lines of the room can say what is being done there. */
const jobs = (b, on, cam) =>
  b.width * cam.k < 90
    ? 0
    : Math.min(on.length, Math.max(0, Math.floor(((b.height * cam.k) / rem() - 2) / 1.5) - 1), 3);
const num = (v) => String(Math.round(v * 10) / 10);
function setShape(l, b) {
  l.shape = { ...(l.shape || { type: 'rect' }), x: b.x, y: b.y, width: b.width, height: b.height };
}
/* A bar of a round number of metres, so size can be judged at any zoom. */
function scale(cam, u) {
  const m = [1, 2, 5, 10, 20, 50, 100].find((n) => n * u * cam.k >= 64) || 100;
  return html`<div class="scale" style="width:${(m * u * cam.k).toFixed(0)}px"><span>${m} m</span></div>`;
}
function links(rooms, cam) {
  const at = new Map(rooms.map((r) => [r.l.id, r.b]));
  const mid = (b) => [(b.x + b.width / 2) * cam.k, (b.y + b.height / 2) * cam.k];
  const seen = new Set();
  const out = [];
  for (const { l, b } of rooms)
    for (const id of Array.isArray(l.connectedLocations) ? l.connectedLocations : []) {
      const k = [l.id, id].sort().join('|');
      if (!at.has(id) || seen.has(k)) continue;
      seen.add(k);
      const [x1, y1] = mid(b);
      const [x2, y2] = mid(at.get(id));
      out.push(
        html`<path
          class="${picked('location', l.id) || picked('location', id) ? 'on' : ''}"
          d="M${x1.toFixed(1)} ${y1.toFixed(1)}L${x2.toFixed(1)} ${y2.toFixed(1)}"
        />`
      );
    }
  return out.length ? html`<svg class="wires" aria-hidden="true">${out}</svg>` : '';
}

/* ---------- Things in a place ----------
   Pictures from State Libraries come first and largest. The rest get a name each while there is a line for it, then a mark. */
function arrange(m, list, r, slots, t, carried) {
  if (!list.length || r.w < 30 || r.h < 26) return [];
  const px = rem() / 16;
  const look = new Map(list.map((o) => [o.id, artFor(o, value(m, o.id, 'state', t) ?? o.properties?.state)]));
  const rank = (o) =>
    look.get(o.id)
      ? -1
      : slots.has(o.id)
        ? 0
        : o.state_library
          ? 1
          : value(m, o.id, 'quantity', t) === 0
            ? 3
            : 2;
  const sorted = [...list].sort((a, b) => rank(a) - rank(b));
  const pad = 6;
  const W = r.w - pad * 2;
  const H0 = r.h - pad * 2;
  const arty = sorted.filter((o) => look.get(o.id));
  const side = Math.min(76 * px, H0 - (list.length > 1 ? 30 * px : 0));
  const text = Math.max(0, ...arty.map((o) => textWidth(m.nameOf(o.id), 13 * px))) + 20 * px;
  const cell = W >= side + 84 * px ? Math.min(side + text, W) : side + 6;
  const big = side >= 40 * px ? arty.slice(0, Math.floor(W / Math.min(cell, W))) : [];
  const top = big.length ? side + 6 * px : 0;
  const H = H0 - top;
  const order = sorted.filter((o) => !big.includes(o));
  const tight = Math.ceil(order.length) * ROW * px > H;
  const row = (tight ? 24 : ROW) * px;
  const words = (o) => {
    const n = value(m, o.id, 'quantity', t) ?? o.properties?.quantity;
    const s = value(m, o.id, 'state', t) ?? o.properties?.state;
    return typeof n === 'number'
      ? `${show(n)}${o.properties?.unit ? ` ${o.properties.unit}` : ''}`
      : s === undefined
        ? ''
        : show(s);
  };
  const long = Math.max(0, ...order.map((o) => textWidth(m.nameOf(o.id), 13 * px))) + 44 * px;
  const cols = Math.max(1, Math.floor(W / Math.max(long, 118 * px)));
  const lines = Math.max(0, Math.floor(H / row));
  const named = W >= 96 * px && Math.ceil(order.length / cols) <= lines;
  const cw = W / cols;
  const state = cw >= long + 62 * px;
  const out = [];
  const put = (o, x, y, w, kind, h) => {
    const st = words(o);
    const art = look.get(o.id);
    const p = slots.get(o.id);
    const n = m.nameOf(o.id);
    const first = m.series.get(`${o.id}\u0000state`)?.points[0]?.v;
    const changed =
      m.run && st && value(m, o.id, 'state', t) !== undefined && value(m, o.id, 'state', t) !== first;
    const held = carried?.id === o.id;
    out.push(
      html`<button
        type="button"
        class="thing-in ${kind} ${/^0( |$)/.test(st) ? 'none' : ''} ${held ? 'held' : ''}"
        data-key="thing-${o.id}"
        data-act="select-object"
        data-arg="${o.id}"
        ${attr('data-carry', o.made ? null : o.id)}
        aria-pressed="${String(picked('object', o.id))}"
        style="--x:${(held ? carried.px - r0().x : r.x + x).toFixed(1)}px;--y:${(held ? carried.py - r0().y : r.y + y).toFixed(1)}px;width:${w.toFixed(1)}px${h ? `;height:${h.toFixed(1)}px` : ''}"
        aria-label="${n}${st ? `, ${st}` : ''}"
        ${attr('data-tip', kind === 'tiny' || kind === 'big bare' || (!state && !h) ? `${n}${st ? `, ${st}` : ''}` : null)}
      >
        ${art ? html`<span class="glyph"><img src="${art}" alt="" /></span>` : p ? who(p) : glyph(o)}${kind === 'tiny' || kind === 'big bare' ? '' : html`<span class="cut">${n}${h && st ? html`<small class="cut">${st}</small>` : ''}</span>${state && st && !h ? html`<span class="st cut ${changed ? 'changed' : ''}">${st}</span>` : ''}`}
      </button>`
    );
  };
  big.forEach((o, i) =>
    put(o, pad + i * cell, pad, Math.min(cell - 6, W), cell > side + 6 ? 'big' : 'big bare', side)
  );
  if (named) {
    order.forEach((o, i) =>
      put(o, pad + (i % cols) * cw, pad + top + Math.floor(i / cols) * row, cw - (cols > 1 ? 6 : 0), '')
    );
    return out;
  }
  /* Too many for a line each: name the first ones and mark the rest on the last line. */
  const across = Math.max(1, Math.floor(W / (ROW * px)));
  const top0 = pad + top;
  let i = 0;
  let line = 0;
  if (W >= 96 * px)
    while (line < lines - 1 && order.length - i > 0) {
      for (let c = 0; c < cols && i < order.length; c++)
        put(order[i++], pad + c * cw, top0 + line * row, cw - (cols > 1 ? 6 : 0), '');
      line++;
    }
  const left = order.slice(i);
  const down = Math.max(1, lines - line);
  const room = across * down;
  const fits = left.length <= room ? left.length : Math.max(0, room - 1);
  left
    .slice(0, fits)
    .forEach((o, k) =>
      put(o, pad + (k % across) * ROW * px, top0 + (line + Math.floor(k / across)) * row, ROW * px, 'tiny')
    );
  if (fits < left.length) {
    const rest = left.slice(fits);
    out.push(
      html`<span
        class="rest"
        data-key="rest-${r.x.toFixed(0)}-${r.y.toFixed(0)}"
        style="--x:${(r.x + pad + (fits % across) * ROW * px).toFixed(1)}px;--y:${(r.y + top0 + (line + Math.floor(fits / across)) * row).toFixed(1)}px"
        data-tip="${rest.map((o) => m.nameOf(o.id)).join(', ')}"
        >+${rest.length}</span
      >`
    );
  }
  return out;
}
const r0 = () => {
  const f = document.querySelector('.floor');
  return {
    x: parseFloat(f?.style.getPropertyValue('--ox')) || 0,
    y: parseFloat(f?.style.getPropertyValue('--oy')) || 0
  };
};

function outline(m, all, inside, slots) {
  const kids = (id) =>
    all.filter(
      (l) => (l.parentId || '') === id || (!id && l.parentId && !all.some((x) => x.id === l.parentId))
    );
  const t = S.t;
  const nowhere = [...m.objects, ...m.made].filter(
    (o) => exists(m, o.id, t) && !all.some((l) => l.id === whereIs(m, o.id, t)) && !S.layer
  );
  const thing = (o, deep) =>
    html`<button
      type="button"
      class="thing"
      data-key="o-${o.id}"
      style="--deep:${deep}"
      data-act="select-object"
      data-arg="${o.id}"
      ${picked('object', o.id) ? html`aria-current="true"` : ''}
    >
      ${slots.has(o.id) ? who(slots.get(o.id)) : glyph(o)}<span class="cut">${m.nameOf(o.id)}</span>
    </button>`;
  const branch = (l, deep) =>
    html`<button
        type="button"
        class="nest"
        data-key="l-${l.id}"
        style="--deep:${deep}"
        data-act="select-location"
        data-arg="${l.id}"
        ${picked('location', l.id) ? html`aria-current="true"` : ''}
      >
        ${symbol(l.emoji) ? html`<span class="glyph">${symbol(l.emoji)}</span>` : icon('location')}<span
          class="cut"
          >${nameOf(l)}</span
        ></button
      >${inside.get(l.id).map((o) => thing(o, deep))}${kids(l.id).map((x) => branch(x, deep + 1))}`;
  return html`<nav class="outline" aria-label="Locations and what is in them">
    ${kids('').map((l) => branch(l, 0))}${
      nowhere.length
        ? html`<p class="nest-head">Nowhere in particular</p>
            ${nowhere.map((o) => thing(o, 0))}`
        : ''
    }
  </nav>`;
}

/* ---------- The panel for a location ---------- */
export function panel(m, l) {
  if (!l) return null;
  const u = ppu(m);
  const s = l.shape || {};
  const t = S.t;
  const here = [...m.objects, ...m.made].filter((o) => exists(m, o.id, t) && whereIs(m, o.id, t) === l.id);
  const deep = kin(m, l.id);
  const others = m.locations.filter((x) => !deep.has(x.id));
  const linked = Array.isArray(l.connectedLocations) ? l.connectedLocations : [];
  const floors = layers(m);
  const size = (k, text) =>
    field(text, input('shape', s[k] == null ? '' : num2(s[k] / u), { arg: k, number: true, unit: 'm' }));
  const work = m.tasks.filter((x) => x.location === l.id);
  return html`${head(html`${symbol(l.emoji) ? `${symbol(l.emoji)}\u2002` : ''}${nameOf(l)}`, `Location, ${plural(here.length, 'object')} at ${label(m, t)}`)}
    <div class="side-body">
      <div class="sec form">
        <div class="with-start">
          ${field('Icon', input('emoji', l.emoji || '', { max: 8, label: 'Icon, one emoji' }))}${field('Name', input('name', l.name || '', { max: 200 }))}
        </div>
        <div class="two">${size('x', 'From the left')}${size('y', 'From the top')}</div>
        <div class="two">${size('width', 'Width')}${size('height', 'Depth')}</div>
        <div class="two">
          ${field('Inside', select('inside', [['', 'Nothing'], ...others.map((x) => [x.id, nameOf(x)])], l.parentId || ''))}${field('Floor', input('floor', layerOf(l) === 'ground' && !l.layer ? '' : layerOf(l), { placeholder: 'Ground', list: 'floors' }))}
        </div>
        <datalist id="floors">${floors.map((f) => html`<option value="${f}"></option>`)}</datalist>
        ${group('Connected to', html`<div class="tokens">${linked.map((id) => html`<span class="token"><span class="cut">${m.place(id)}</span><button type="button" data-act="unjoin" data-arg="${id}" aria-label="Disconnect ${m.place(id)}">${icon('x')}</button></span>`)}${m.locations.length > 1 ? btn('join-place', linked.length ? '' : 'Connect a place', { icon: 'plus', cls: linked.length ? 'icon' : 'line', label: linked.length ? 'Connect another place' : null, menu: true }) : ''}</div>`, { hint: linked.length ? '' : 'A door or a path people use.' })}
      </div>
      <div class="sec">
        <h3>Here at ${label(m, t)}${btn('add-object', 'Add', { cls: 'link' })}</h3>
        ${
          here.length
            ? html`<ul class="list">
                ${here.map(
                  (o) =>
                    html`<li>
                      <button type="button" class="entry" data-act="select-object" data-arg="${o.id}">
                        ${m.performers.some((p) => p.id === o.id) ? who(m.performers.find((p) => p.id === o.id)) : glyph(o)}<span
                          >${m.nameOf(o.id)}</span
                        ><span class="t"
                          >${showAs('state', value(m, o.id, 'state', t) ?? o.properties?.state ?? '')}</span
                        >
                      </button>
                    </li>`
                )}
              </ul>`
            : html`<p class="soft">Nothing is here at this moment.</p>`
        }
      </div>
      ${
        work.length
          ? html`<div class="sec">
              <h3>Work done here</h3>
              <ul class="list">
                ${work.slice(0, 40).map(
                  (x) =>
                    html`<li>
                      <button type="button" class="entry" data-act="select-task" data-arg="${x.id}">
                        ${who(x.who)}<span>${x.name}</span
                        ><span class="t">${x.ok ? label(m, x.start) : ''}</span>
                      </button>
                    </li>`
                )}
              </ul>
            </div>`
          : ''
      }
      <div class="sec form">
        <div class="two">${size('depth', 'Height')}${size('elevation', 'Above the floor')}</div>
        ${check('stairs', 'A way between floors', l.isTransition === true, { hint: 'Stairs, a lift or a ramp.' })}${l.isTransition ? field('Floors it joins', input('joins', (l.transitionLayers || []).join(', '), { placeholder: 'ground, first' })) : ''}${idField(l.id)}
      </div>
    </div>`;
}
const num2 = (v) => String(Math.round(v * 100) / 100);
/* A location and everything inside it: none of these can contain it. */
const kin = (m, id) => {
  const out = new Set([id]);
  for (let grew = true; grew;) {
    grew = false;
    for (const l of m.locations)
      if (out.has(l.parentId) && !out.has(l.id)) {
        out.add(l.id);
        grew = true;
      }
  }
  return out;
};
const on = (f) => edit((sim) => f(E.item(sim, 'location', S.sel.id), sim), { flash: true });
const both = (sim, a, b, f) => {
  for (const [x, y] of [
    [a, b],
    [b, a]
  ]) {
    const l = E.item(sim, 'location', x);
    if (l) f(l, y);
  }
};
export const acts = {
  'add-location': () => {
    S.screen = 'model';
    S.view.model = 'physical';
    S.sel = null;
    S.tool = S.tool === 'draw' ? 'select' : 'draw';
    render();
    document.querySelector('.floor')?.focus({ preventScroll: true });
  },
  'join-place': (_, e) => {
    const m = S.m;
    const id = S.sel.id;
    const have = m.locations.find((l) => l.id === id).connectedLocations || [];
    menu(
      e,
      m.locations
        .filter((l) => l.id !== id && !have.includes(l.id))
        .map((l) => ({
          text: nameOf(l),
          icon: 'location',
          run: () =>
            edit(
              (sim) =>
                both(sim, id, l.id, (x, y) => {
                  x.connectedLocations = [...new Set([...(x.connectedLocations || []), y])];
                }),
              { flash: true }
            )
        }))
    );
  },
  unjoin: (other) =>
    edit(
      (sim) =>
        both(sim, S.sel.id, other, (x, y) => {
          if (!Array.isArray(x.connectedLocations)) return;
          x.connectedLocations = x.connectedLocations.filter((k) => k !== y);
          if (!x.connectedLocations.length) delete x.connectedLocations;
        }),
      { flash: true }
    )
};
export const sets = {
  layer: (v) => {
    S.layer = v;
    canvas.fitAll();
  },
  inside: (v) => on((l) => E.put(l, 'parentId', v)),
  floor: (v) => on((l) => E.put(l, 'layer', v.trim().toLowerCase())),
  stairs: (yes) => on((l) => E.put(l, 'isTransition', yes || undefined)),
  joins: (v) =>
    on((l) => {
      const list = v
        .split(',')
        .map((x) => x.trim())
        .filter(Boolean);
      E.put(l, 'transitionLayers', list.length ? list : undefined);
    }),
  shape: (v, el) => {
    const k = el.dataset.arg;
    const m = S.m;
    const u = ppu(m);
    const n = Number(v);
    const box = plan(m).boxes.get(S.sel.id);
    if ((v.trim() !== '' && !Number.isFinite(n)) || (/width|height/.test(k) && !(n > 0))) {
      toast(/width|height/.test(k) ? 'Enter a size above 0, in metres.' : 'Enter a number, in metres.');
      return render();
    }
    on((l) => {
      if (!sized(l)) setShape(l, box);
      E.put(l, ['shape', k], v.trim() === '' ? undefined : Math.round(n * u * 1000) / 1000);
    });
  }
};
