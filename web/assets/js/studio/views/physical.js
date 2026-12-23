/* Physical: the places, drawn to scale, with everything in them at the current moment. */
import { html, btn, icon, attr, select, field, group, input, check, empty, menu, toast } from '../ui.js';
import { studio, edit, render, select as choose } from '../session.js';
import { exists, label, status, value, whereIs, progress } from '../model.js';
import { glyph, performerClass, picked, performerMark, textWidth, token, remPixels } from '../parts.js';
import { artFor } from '../pictures.js';
import * as canvas from '../canvas.js';
import * as edits from '../edit.js';
import { humanise, plural, show, showAs, symbol } from '../format.js';
import { head, idField } from './inspector.js';

const PPU = 20;
const ROW = 28;
const ppu = (model) => model.sim.world?.layout?.meta?.pixels_per_unit || PPU;
const nameOf = (l) => l.name || humanise(l.id);
const sized = (l) => l.shape && l.shape.width > 0 && l.shape.height > 0;
const layerOf = (l) => l.layer || 'ground';
const layers = (model) => [...new Set(model.locations.map(layerOf))];
const boxOf = (s) => ({ x: +s.x || 0, y: +s.y || 0, width: +s.width, height: +s.height });

/* Every location gets a box. One without a shape is laid out in a row, dashed, until someone places it. */
function plan(model) {
  const all = model.locations.filter((location) => !studio.layer || layerOf(location) === studio.layer);
  const boxes = new Map();
  const loose = new Set();
  const scale = ppu(model);
  for (const l of all) if (sized(l)) boxes.set(l.id, boxOf(l.shape));
  const rest = all
    .filter((l) => !sized(l))
    .sort(
      (a, b) => (a.position?.y ?? 0) - (b.position?.y ?? 0) || (a.position?.x ?? 0) - (b.position?.x ?? 0)
    );
  if (!rest.length) return { all, boxes, loose };
  const base = boxes.size ? canvas.boundsOf(boxes.values()) : { x: 0, y: 0, width: 0, height: 0 };
  const top = boxes.size ? base.y + base.height + scale * 3 : 0;
  const cols = Math.max(2, Math.ceil(Math.sqrt(rest.length * 1.4)));
  const width = scale * 11;
  const height = scale * 7;
  rest.forEach((location, index) => {
    boxes.set(location.id, {
      x: base.x + (index % cols) * (width + scale * 1.5),
      y: top + Math.floor(index / cols) * (height + scale * 2.5),
      width,
      height
    });
    loose.add(location.id);
  });
  return { all, boxes, loose };
}
export const tools = (model) => {
  const floors = layers(model);
  return html`${floors.length > 1 ? select('layer', [['', 'Every floor'], ...floors.map((f) => [f, humanise(f)])], studio.layer, { label: 'Floor' }) : ''}${model.locations.length ? html`${btn('snap-toggle', 'Snap', { icon: 'snap', cls: 'opt', pressed: studio.snapping, title: 'Snap to the grid and to other places. Hold Alt to do the opposite.' })}<span class="rule opt"></span>` : ''}${btn('add-object', 'Add object', { icon: 'plus' })}${btn('add-location', 'Draw location', { icon: 'draw', cls: 'line', pressed: studio.tool === 'draw' })}`;
};

export function physical(model, width, height) {
  if (!model.locations.length && studio.tool !== 'draw')
    return html`<div class="work">
      ${empty('Where does it happen?', 'Draw the rooms, benches or stations. When the project runs, you see who and what is in each one, and watch things move between them.', html`${btn('add-location', 'Draw location', { icon: 'draw', cls: 'main' })}`)}
    </div>`;
  const time = studio.time;
  const lane = width > 800 ? token('--lane') : 0;
  const planWidth = width - lane;
  const planHeight = height;
  const { all, boxes, loose } = plan(model);
  const pixels = ppu(model);
  const moving = canvas.live.size > 0;
  const cam = canvas.stage(
    'physical',
    boxes.size ? canvas.boundsOf(boxes.values()) : { x: 0, y: 0, width: pixels * 30, height: pixels * 18 },
    planWidth,
    planHeight,
    {
      boxes,
      grid: pixels / 2,
      fine: pixels / 10,
      least: [pixels, pixels],
      max: 3.2,
      pad: [52, 40, 64, 40],
      hold: (b) => b,
      place: (b) => `${num(b.x / pixels)}, ${num(b.y / pixels)} m`,
      resize: !loose.has(studio.selection?.id),
      commit: (list, key) =>
        edit(
          (sim) => {
            for (const [id, b] of list) setShape(edits.item(sim, 'location', id), b);
          },
          { flash: true, key: key && `${key}-${list[0][0]}` }
        ),
      draw: (drawn, place) => {
        studio.tool = 'select';
        const width = pixels * 6;
        const height = pixels * 4;
        const box = drawn || {
          x: Math.round(place.x / pixels) * pixels,
          y: Math.round(place.y / pixels) * pixels,
          width,
          height
        };
        const id = edit(
          (sim) => edits.addLocation(sim, { name: `Location ${model.locations.length + 1}`, shape: box }),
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
        const object = model.byId.get(id);
        if (!object || object.location === to) return;
        edit((sim) => edits.setAt(edits.item(sim, 'object', id), 'location', to), { flash: true });
        toast(`${model.nameOf(id)} now starts in ${model.place(to)}.`);
      }
    }
  );
  const inside = new Map(all.map((l) => [l.id, []]));
  for (const object of [...model.objects, ...model.made]) {
    if (!exists(model, object.id, time)) continue;
    const at = whereIs(model, object.id, time);
    if (inside.has(at)) inside.get(at).push(object);
  }
  const busy = new Map(
    all.map((l) => [
      l.id,
      model.timed.filter((task) => task.location === l.id && status(task, time) === 'active')
    ])
  );
  const slots = new Map(model.performers.map((performer) => [performer.id, performer]));
  const rooms = all.map((l) => ({
    location: l,
    box: canvas.boxOf(l.id, boxes.get(l.id)),
    work: busy.get(l.id)
  }));
  const carried = canvas.carrying();
  return html`<div class="canvas">
    ${lane ? outline(model, all, inside, slots) : ''}
    <div
      class="floor ${studio.tool === 'draw' ? 'drawing' : ''}"
      tabindex="0"
      role="group"
      aria-label="Plan of ${plural(all.length, 'location')} at ${label(model, time)}. Tab moves between locations. Arrow keys move the one that is selected, and Shift with an arrow key resizes it."
      style="${canvas.style(cam, pixels)}"
    >
      <div class="world">
        ${links(rooms, cam)}${rooms.map(
          ({ location, box, work: on }) =>
            html`<button
              type="button"
              class="room ${on.length ? `busy ${performerClass(on[0].performer)}` : ''} ${loose.has(location.id) ? 'loose' : ''} ${carried?.over === location.id ? 'drop' : ''}"
              data-key="room-${location.id}"
              data-box="${location.id}"
              data-act="select-location"
              data-arg="${location.id}"
              aria-pressed="${String(picked('location', location.id))}"
              ${attr('data-fill', on[0]?.id)}
              style="${canvas.placeStyle(cam, box)};--done:${on.length ? (progress(on[0], time) * 100).toFixed(1) : 0}"
              aria-label="${nameOf(location)}, ${
                inside.get(location.id).length
                  ? inside
                      .get(location.id)
                      .map((o) => model.nameOf(o.id))
                      .slice(0, 12)
                      .join(', ')
                  : 'empty'
              }${on.length ? `. ${on.map((x) => x.name).join(', ')}` : ''}"
            >
              <span class="label cut"
                >${symbol(location.emoji) ? `${symbol(location.emoji)}\u2002` : ''}${nameOf(location)}${loose.has(location.id) ? html` <small>not placed</small>` : ''}</span
              >${jobs(box, on, cam) ? html`<span class="doings">${on.slice(0, jobs(box, on, cam)).map((task, index, a) => html`<span class="doing">${performerMark(task.performer)}<span class="cut">${index === a.length - 1 && on.length > a.length ? `${on.length - index} more tasks` : task.name}</span></span>`)}</span>` : ''}
            </button>`
        )}
        ${rooms.flatMap(({ location: l, box: b, work: on }) => arrange(model, inside.get(l.id), { x: b.x * cam.scale, y: b.y * cam.scale, w: b.width * cam.scale, h: b.height * cam.scale - (jobs(b, on, cam) * 1.5 + (on.length ? 0.25 : 0)) * remPixels() }, slots, time, carried))}
        ${canvas.overlay(cam, studio.selection?.kind === 'location' ? [studio.selection.id] : [], (b) => `${num(b.width / pixels)} × ${num(b.height / pixels)} m`)}
      </div>
      ${studio.tool === 'draw' ? html`<div class="hint-bar">Drag to draw a place, or click to drop one. ${btn('tool', 'Cancel', { cls: 'link', arg: 'select' })}</div>` : loose.size && !moving ? html`<div class="hint-bar">${loose.size === all.length ? 'These places have no size yet. Drag one to place it.' : `${plural(loose.size, 'place')} not placed yet. Drag to place.`}</div>` : ''}${scale(cam, pixels)}${canvas.zoomer(cam)}
    </div>
  </div>`;
}
/* How many lines of the room can say what is being done there. */
const jobs = (box, on, cam) =>
  box.width * cam.scale < 90
    ? 0
    : Math.min(on.length, Math.max(0, Math.floor(((box.height * cam.scale) / remPixels() - 2) / 1.5) - 1), 3);
const num = (value) => String(Math.round(value * 10) / 10);
function setShape(l, b) {
  l.shape = { ...(l.shape || { type: 'rect' }), x: b.x, y: b.y, width: b.width, height: b.height };
}
/* A bar of a round number of metres, so size can be judged at any zoom. */
function scale(cam, pixels) {
  const metres = [1, 2, 5, 10, 20, 50, 100].find((n) => n * pixels * cam.scale >= 64) || 100;
  return html`<div class="scale" style="width:${(metres * pixels * cam.scale).toFixed(0)}px">
    <span>${metres} m</span>
  </div>`;
}
function links(rooms, cam) {
  const at = new Map(rooms.map((r) => [r.location.id, r.box]));
  const mid = (b) => [(b.x + b.width / 2) * cam.scale, (b.y + b.height / 2) * cam.scale];
  const seen = new Set();
  const out = [];
  for (const { location, box } of rooms)
    for (const id of Array.isArray(location.connectedLocations) ? location.connectedLocations : []) {
      const key = [location.id, id].sort().join('|');
      if (!at.has(id) || seen.has(key)) continue;
      seen.add(key);
      const [fromX, fromY] = mid(box);
      const [toX, toY] = mid(at.get(id));
      out.push(
        html`<path
          class="${picked('location', location.id) || picked('location', id) ? 'on' : ''}"
          d="M${fromX.toFixed(1)} ${fromY.toFixed(1)}L${toX.toFixed(1)} ${toY.toFixed(1)}"
        />`
      );
    }
  return out.length ? html`<svg class="wires" aria-hidden="true">${out}</svg>` : '';
}

/* ---------- Things in a place ----------
   Pictures from State Libraries come first and largest. The rest get a name each while there is a line for it, then a mark. */
function arrange(model, list, space, slots, time, carried) {
  if (!list.length || space.w < 30 || space.h < 26) return [];
  const px = remPixels() / 16;
  const look = new Map(
    list.map((o) => [o.id, artFor(o, value(model, o.id, 'state', time) ?? o.properties?.state)])
  );
  const rank = (object) =>
    look.get(object.id)
      ? -1
      : slots.has(object.id)
        ? 0
        : object.state_library
          ? 1
          : value(model, object.id, 'quantity', time) === 0
            ? 3
            : 2;
  const sorted = [...list].sort((a, b) => rank(a) - rank(b));
  const pad = 6;
  const innerWidth = space.w - pad * 2;
  const fullHeight = space.h - pad * 2;
  const arty = sorted.filter((o) => look.get(o.id));
  const side = Math.min(76 * px, fullHeight - (list.length > 1 ? 30 * px : 0));
  const text = Math.max(0, ...arty.map((o) => textWidth(model.nameOf(o.id), 13 * px))) + 20 * px;
  const cell = innerWidth >= side + 84 * px ? Math.min(side + text, innerWidth) : side + 6;
  const big = side >= 40 * px ? arty.slice(0, Math.floor(innerWidth / Math.min(cell, innerWidth))) : [];
  const top = big.length ? side + 6 * px : 0;
  const innerHeight = fullHeight - top;
  const order = sorted.filter((o) => !big.includes(o));
  const tight = Math.ceil(order.length) * ROW * px > innerHeight;
  const row = (tight ? 24 : ROW) * px;
  const words = (object) => {
    const quantity = value(model, object.id, 'quantity', time) ?? object.properties?.quantity;
    const state = value(model, object.id, 'state', time) ?? object.properties?.state;
    return typeof quantity === 'number'
      ? `${show(quantity)}${object.properties?.unit ? ` ${object.properties.unit}` : ''}`
      : state === undefined
        ? ''
        : show(state);
  };
  const long = Math.max(0, ...order.map((o) => textWidth(model.nameOf(o.id), 13 * px))) + 44 * px;
  const cols = Math.max(1, Math.floor(innerWidth / Math.max(long, 118 * px)));
  const lines = Math.max(0, Math.floor(innerHeight / row));
  const named = innerWidth >= 96 * px && Math.ceil(order.length / cols) <= lines;
  const cellWidth = innerWidth / cols;
  const state = cellWidth >= long + 62 * px;
  const out = [];
  const put = (object, x, y, width, kind, height) => {
    const now = words(object);
    const art = look.get(object.id);
    const performer = slots.get(object.id);
    const name = model.nameOf(object.id);
    const first = model.series.get(`${object.id}\u0000state`)?.points[0]?.value;
    const changed =
      model.run &&
      now &&
      value(model, object.id, 'state', time) !== undefined &&
      value(model, object.id, 'state', time) !== first;
    const held = carried?.id === object.id;
    out.push(
      html`<button
        type="button"
        class="thing-in ${kind} ${/^0( |$)/.test(now) ? 'none' : ''} ${held ? 'held' : ''}"
        data-key="thing-${object.id}"
        data-act="select-object"
        data-arg="${object.id}"
        ${attr('data-carry', object.made ? null : object.id)}
        aria-pressed="${String(picked('object', object.id))}"
        style="--x:${(held ? carried.px - r0().x : space.x + x).toFixed(1)}px;--y:${(held ? carried.py - r0().y : space.y + y).toFixed(1)}px;width:${width.toFixed(1)}px${height ? `;height:${height.toFixed(1)}px` : ''}"
        aria-label="${name}${now ? `, ${now}` : ''}"
        ${attr('data-tip', kind === 'tiny' || kind === 'big bare' || (!state && !height) ? `${name}${now ? `, ${now}` : ''}` : null)}
      >
        ${art ? html`<span class="glyph"><img src="${art}" alt="" /></span>` : performer ? performerMark(performer) : glyph(object)}${kind === 'tiny' || kind === 'big bare' ? '' : html`<span class="cut">${name}${height && now ? html`<small class="cut">${now}</small>` : ''}</span>${state && now && !height ? html`<span class="st cut ${changed ? 'changed' : ''}">${now}</span>` : ''}`}
      </button>`
    );
  };
  big.forEach((object, index) =>
    put(
      object,
      pad + index * cell,
      pad,
      Math.min(cell - 6, innerWidth),
      cell > side + 6 ? 'big' : 'big bare',
      side
    )
  );
  if (named) {
    order.forEach((object, index) =>
      put(
        object,
        pad + (index % cols) * cellWidth,
        pad + top + Math.floor(index / cols) * row,
        cellWidth - (cols > 1 ? 6 : 0),
        ''
      )
    );
    return out;
  }
  /* Too many for a line each: name the first ones and mark the rest on the last line. */
  const across = Math.max(1, Math.floor(innerWidth / (ROW * px)));
  const top0 = pad + top;
  let i = 0;
  let line = 0;
  if (innerWidth >= 96 * px)
    while (line < lines - 1 && order.length - i > 0) {
      for (let c = 0; c < cols && i < order.length; c++)
        put(order[i++], pad + c * cellWidth, top0 + line * row, cellWidth - (cols > 1 ? 6 : 0), '');
      line++;
    }
  const left = order.slice(i);
  const down = Math.max(1, lines - line);
  const room = across * down;
  const fits = left.length <= room ? left.length : Math.max(0, room - 1);
  left
    .slice(0, fits)
    .forEach((object, index) =>
      put(
        object,
        pad + (index % across) * ROW * px,
        top0 + (line + Math.floor(index / across)) * row,
        ROW * px,
        'tiny'
      )
    );
  if (fits < left.length) {
    const rest = left.slice(fits);
    out.push(
      html`<span
        class="rest"
        data-key="rest-${space.x.toFixed(0)}-${space.y.toFixed(0)}"
        style="--x:${(space.x + pad + (fits % across) * ROW * px).toFixed(1)}px;--y:${(space.y + top0 + (line + Math.floor(fits / across)) * row).toFixed(1)}px"
        data-tip="${rest.map((o) => model.nameOf(o.id)).join(', ')}"
        >+${rest.length}</span
      >`
    );
  }
  return out;
}
const r0 = () => {
  const floor = document.querySelector('.floor');
  return {
    x: parseFloat(floor?.style.getPropertyValue('--ox')) || 0,
    y: parseFloat(floor?.style.getPropertyValue('--oy')) || 0
  };
};

function outline(model, all, inside, slots) {
  const kids = (id) =>
    all.filter(
      (l) => (l.parentId || '') === id || (!id && l.parentId && !all.some((x) => x.id === l.parentId))
    );
  const time = studio.time;
  const nowhere = [...model.objects, ...model.made].filter(
    (object) =>
      exists(model, object.id, time) &&
      !all.some((l) => l.id === whereIs(model, object.id, time)) &&
      !studio.layer
  );
  const thing = (object, deep) =>
    html`<button
      type="button"
      class="thing"
      data-key="o-${object.id}"
      style="--deep:${deep}"
      data-act="select-object"
      data-arg="${object.id}"
      ${picked('object', object.id) ? html`aria-current="true"` : ''}
    >
      ${slots.has(object.id) ? performerMark(slots.get(object.id)) : glyph(object)}<span class="cut"
        >${model.nameOf(object.id)}</span
      >
    </button>`;
  const branch = (location, deep) =>
    html`<button
        type="button"
        class="nest"
        data-key="l-${location.id}"
        style="--deep:${deep}"
        data-act="select-location"
        data-arg="${location.id}"
        ${picked('location', location.id) ? html`aria-current="true"` : ''}
      >
        ${symbol(location.emoji) ? html`<span class="glyph">${symbol(location.emoji)}</span>` : icon('location')}<span
          class="cut"
          >${nameOf(location)}</span
        ></button
      >${inside.get(location.id).map((o) => thing(o, deep))}${kids(location.id).map((x) => branch(x, deep + 1))}`;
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
export function panel(model, location) {
  if (!location) return null;
  const scale = ppu(model);
  const shape = location.shape || {};
  const time = studio.time;
  const here = [...model.objects, ...model.made].filter(
    (object) => exists(model, object.id, time) && whereIs(model, object.id, time) === location.id
  );
  const deep = kin(model, location.id);
  const others = model.locations.filter((location) => !deep.has(location.id));
  const linked = Array.isArray(location.connectedLocations) ? location.connectedLocations : [];
  const floors = layers(model);
  const size = (key, text) =>
    field(
      text,
      input('shape', shape[key] == null ? '' : num2(shape[key] / scale), {
        arg: key,
        number: true,
        unit: 'm'
      })
    );
  const work = model.tasks.filter((task) => task.location === location.id);
  return html`${head(html`${symbol(location.emoji) ? `${symbol(location.emoji)}\u2002` : ''}${nameOf(location)}`, `Location, ${plural(here.length, 'object')} at ${label(model, time)}`)}
    <div class="side-body">
      <div class="sec form">
        <div class="with-start">
          ${field('Icon', input('emoji', location.emoji || '', { max: 8, label: 'Icon, one emoji' }))}${field('Name', input('name', location.name || '', { max: 200 }))}
        </div>
        <div class="two">${size('x', 'From the left')}${size('y', 'From the top')}</div>
        <div class="two">${size('width', 'Width')}${size('height', 'Depth')}</div>
        <div class="two">
          ${field('Inside', select('inside', [['', 'Nothing'], ...others.map((x) => [x.id, nameOf(x)])], location.parentId || ''))}${field('Floor', input('floor', layerOf(location) === 'ground' && !location.layer ? '' : layerOf(location), { placeholder: 'Ground', list: 'floors' }))}
        </div>
        <datalist id="floors">${floors.map((f) => html`<option value="${f}"></option>`)}</datalist>
        ${group('Connected to', html`<div class="tokens">${linked.map((id) => html`<span class="token"><span class="cut">${model.place(id)}</span><button type="button" data-act="unjoin" data-arg="${id}" aria-label="Disconnect ${model.place(id)}">${icon('x')}</button></span>`)}${model.locations.length > 1 ? btn('join-place', linked.length ? '' : 'Connect a place', { icon: 'plus', cls: linked.length ? 'icon' : 'line', label: linked.length ? 'Connect another place' : null, menu: true }) : ''}</div>`, { hint: linked.length ? '' : 'A door or a path people use.' })}
      </div>
      <div class="sec">
        <h3>Here at ${label(model, time)}${btn('add-object', 'Add', { cls: 'link' })}</h3>
        ${
          here.length
            ? html`<ul class="list">
                ${here.map(
                  (object) =>
                    html`<li>
                      <button type="button" class="entry" data-act="select-object" data-arg="${object.id}">
                        ${model.performers.some((performer) => performer.id === object.id) ? performerMark(model.performers.find((performer) => performer.id === object.id)) : glyph(object)}<span
                          >${model.nameOf(object.id)}</span
                        ><span class="t"
                          >${showAs('state', value(model, object.id, 'state', time) ?? object.properties?.state ?? '')}</span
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
                  (task) =>
                    html`<li>
                      <button type="button" class="entry" data-act="select-task" data-arg="${task.id}">
                        ${performerMark(task.performer)}<span>${task.name}</span
                        ><span class="t">${task.scheduled ? label(model, task.start) : ''}</span>
                      </button>
                    </li>`
                )}
              </ul>
            </div>`
          : ''
      }
      <div class="sec form">
        <div class="two">${size('depth', 'Height')}${size('elevation', 'Above the floor')}</div>
        ${check('stairs', 'A way between floors', location.isTransition === true, { hint: 'Stairs, a lift or a ramp.' })}${location.isTransition ? field('Floors it joins', input('joins', (location.transitionLayers || []).join(', '), { placeholder: 'ground, first' })) : ''}${idField(location.id)}
      </div>
    </div>`;
}
const num2 = (value) => String(Math.round(value * 100) / 100);
/* A location and everything inside it: none of these can contain it. */
const kin = (model, id) => {
  const out = new Set([id]);
  for (let grew = true; grew;) {
    grew = false;
    for (const location of model.locations)
      if (out.has(location.parentId) && !out.has(location.id)) {
        out.add(location.id);
        grew = true;
      }
  }
  return out;
};
const on = (f) => edit((sim) => f(edits.item(sim, 'location', studio.selection.id), sim), { flash: true });
const both = (sim, firstId, secondId, change) => {
  for (const [near, far] of [
    [firstId, secondId],
    [secondId, firstId]
  ]) {
    const l = edits.item(sim, 'location', near);
    if (l) change(l, far);
  }
};
export const acts = {
  'add-location': () => {
    studio.screen = 'model';
    studio.view.model = 'physical';
    studio.selection = null;
    studio.tool = studio.tool === 'draw' ? 'select' : 'draw';
    render();
    document.querySelector('.floor')?.focus({ preventScroll: true });
  },
  'join-place': (_, event) => {
    const model = studio.model;
    const id = studio.selection.id;
    const have = model.locations.find((location) => location.id === id).connectedLocations || [];
    menu(
      event,
      model.locations
        .filter((location) => location.id !== id && !have.includes(location.id))
        .map((location) => ({
          text: nameOf(location),
          icon: 'location',
          run: () =>
            edit(
              (sim) =>
                both(sim, id, location.id, (x, y) => {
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
        both(sim, studio.selection.id, other, (near, far) => {
          if (!Array.isArray(near.connectedLocations)) return;
          near.connectedLocations = near.connectedLocations.filter((key) => key !== far);
          if (!near.connectedLocations.length) delete near.connectedLocations;
        }),
      { flash: true }
    )
};
export const sets = {
  layer: (value) => {
    studio.layer = value;
    canvas.fitAll();
  },
  inside: (value) => on((l) => edits.setAt(l, 'parentId', value)),
  floor: (value) => on((l) => edits.setAt(l, 'layer', value.trim().toLowerCase())),
  stairs: (yes) => on((l) => edits.setAt(l, 'isTransition', yes || undefined)),
  joins: (value) =>
    on((location) => {
      const list = value
        .split(',')
        .map((x) => x.trim())
        .filter(Boolean);
      edits.setAt(location, 'transitionLayers', list.length ? list : undefined);
    }),
  shape: (value, el) => {
    const side = el.dataset.arg;
    const model = studio.model;
    const scale = ppu(model);
    const number = Number(value);
    const box = plan(model).boxes.get(studio.selection.id);
    if ((value.trim() !== '' && !Number.isFinite(number)) || (/width|height/.test(side) && !(number > 0))) {
      toast(/width|height/.test(side) ? 'Enter a size above 0, in metres.' : 'Enter a number, in metres.');
      return render();
    }
    on((l) => {
      if (!sized(l)) setShape(l, box);
      edits.setAt(
        l,
        ['shape', side],
        value.trim() === '' ? undefined : Math.round(number * scale * 1000) / 1000
      );
    });
  }
};
