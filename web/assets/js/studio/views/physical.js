/* Physical: the places, drawn to scale, with everything in them at the current moment. */
import { btn, icon, select, empty } from '../ui.js';
import { studio, edit, render, select as choose } from '../session.js';
import { exists, label, ppu, status, whereIs, progress } from '../model.js';
import { glyph, performerClass, picked, performerMark, remPixels } from '../parts.js';
import * as canvas from '../canvas.js';
import * as edits from '../edit.js';
import { humanise, plural, symbol } from '../format.js';
import { html, attr } from '../html.js';
import { toast } from '../layers.js';
import { arrange } from './physical-things.js';
import { placeStarts } from './starting-points.js';

export const nameOf = (l) => l.name || humanise(l.id);
export const sized = (l) => l.shape && l.shape.width > 0 && l.shape.height > 0;
export const layerOf = (l) => l.layer || 'ground';
export const layers = (model) => [...new Set(model.locations.map(layerOf))];
const boxOf = (s) => ({ x: +s.x || 0, y: +s.y || 0, width: +s.width, height: +s.height });

/* Every location gets a box. One without a shape is laid out in a row, dashed, until someone places it. */
export function plan(model) {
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
  return html`${
    floors.length > 1
      ? select('layer', [['', 'Every floor'], ...floors.map((f) => [f, humanise(f)])], studio.layer, {
          label: 'Floor'
        })
      : ''
  }${
    model.locations.length
      ? html`${btn('snap-toggle', 'Snap', {
            icon: 'snap',
            cls: 'opt',
            pressed: studio.snapping,
            title: 'Snap to the grid and to other places. Hold Alt to do the opposite.'
          })}<span class="rule opt"></span>`
      : ''
  }${btn('add-object', 'Add object', { icon: 'plus' })}${btn('add-location', 'Draw location', {
    icon: 'draw',
    cls: 'line',
    pressed: studio.tool === 'draw'
  })}`;
};

export function physical(model, width, height) {
  if (!model.locations.length && studio.tool !== 'draw')
    return html`<div class="work">
      ${empty(
        'Where does it happen?',
        'Rooms, benches and stations go here, drawn to scale. When the project runs, you see who and what is in each one, and watch things move between them.',
        btn('add-location', 'Draw your own', { icon: 'draw', cls: 'line' }),
        placeStarts()
      )}
    </div>`;
  const time = studio.time;
  const room = canvas.split(width, height);
  const { all, boxes, loose } = plan(model);
  const pixels = ppu(model);
  const moving = canvas.live.size > 0;
  const cam = canvas.stage(
    'physical',
    boxes.size ? canvas.boundsOf(boxes.values()) : { x: 0, y: 0, width: pixels * 30, height: pixels * 18 },
    room.width,
    room.height,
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
  const keys = room.stacked
    ? canvas.numbered(all, boxes, cam, (l) => (loose.has(l.id) ? `${nameOf(l)}  not placed` : nameOf(l)))
    : new Map();
  return html`<div
    class="canvas ${room.stacked ? 'stacked' : ''}"
    ${room.stacked ? html`style="--drawing:${room.height}px"` : ''}
  >
    ${room.list ? outline(model, all, inside, slots, keys) : ''}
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
              ${
                keys.has(location.id)
                  ? html`<span class="label numeral">${keys.get(location.id)}</span>`
                  : html`<span class="label cut" style="max-width:${nameRoom(box, rooms, cam).toFixed(0)}px"
                      >${symbol(location.emoji) ? `${symbol(location.emoji)}\u2002` : ''}${nameOf(location)}${
                        loose.has(location.id) ? html` <small>not placed</small>` : ''
                      }</span
                    >`
              }${
                jobs(box, on, cam)
                  ? html`<span class="doings"
                      >${on
                        .slice(0, jobs(box, on, cam))
                        .map(
                          (task, index, a) =>
                            html`<span class="doing"
                              >${performerMark(task.performer)}<span class="cut"
                                >${
                                  index === a.length - 1 && on.length > a.length
                                    ? `${on.length - index} more tasks`
                                    : task.name
                                }</span
                              ></span
                            >`
                        )}</span
                    >`
                  : ''
              }
            </button>`
        )}
        ${rooms.flatMap(({ location: l, box: b, work: on }) =>
          arrange(
            model,
            inside.get(l.id),
            {
              x: b.x * cam.scale,
              y: b.y * cam.scale,
              w: b.width * cam.scale,
              h: b.height * cam.scale - (jobs(b, on, cam) * 1.5 + (on.length ? 0.25 : 0)) * remPixels()
            },
            slots,
            time,
            carried
          )
        )}
        ${canvas.overlay(
          cam,
          studio.selection?.kind === 'location' ? [studio.selection.id] : [],
          (b) => `${num(b.width / pixels)} × ${num(b.height / pixels)} m`
        )}
      </div>
      ${
        studio.tool === 'draw'
          ? html`<div class="hint-bar">
              Drag to draw a place, or click to drop one.
              ${btn('tool', 'Cancel', { cls: 'link', arg: 'select' })}
            </div>`
          : loose.size && !moving
            ? html`<div class="hint-bar">
                ${
                  loose.size === all.length
                    ? 'These places have no size yet. Drag one to place it.'
                    : `${plural(loose.size, 'place')} not placed yet. Drag to place.`
                }
              </div>`
            : ''
      }${scale(cam, pixels)}${canvas.zoomer(cam)}
    </div>
  </div>`;
}
/* How many lines of the room can say what is being done there. */
const jobs = (box, on, cam) =>
  box.width * cam.scale < 90
    ? 0
    : Math.min(on.length, Math.max(0, Math.floor(((box.height * cam.scale) / remPixels() - 2) / 1.5) - 1), 3);
const num = (value) => String(Math.round(value * 10) / 10);
export function setShape(l, b) {
  l.shape = { ...(l.shape || { type: 'rect' }), x: b.x, y: b.y, width: b.width, height: b.height };
}
/* A bar of a round number of metres, so size can be judged at any zoom. */
/* A name may run a little past its room, but never into the name or the walls of the room beside it. */
function nameRoom(box, rooms, cam) {
  const rem = remPixels();
  const top = box.y * cam.scale - 1.25 * rem;
  const beside = rooms
    .map((room) => room.box)
    .filter(
      (other) =>
        other.x >= box.x + box.width / 2 &&
        other.y * cam.scale - 1.25 * rem < box.y * cam.scale &&
        (other.y + other.height) * cam.scale > top
    )
    .map((other) => (other.x - box.x) * cam.scale - 0.5 * rem);
  return Math.max(rem, Math.min(box.width * cam.scale + 1.4 * rem, ...beside));
}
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

function outline(model, all, inside, slots, keys) {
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
        ${
          keys.has(location.id)
            ? html`<i class="numeral">${keys.get(location.id)}</i>`
            : symbol(location.emoji)
              ? html`<span class="glyph">${symbol(location.emoji)}</span>`
              : icon('location')
        }<span class="cut">${nameOf(location)}</span></button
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
export const acts = {
  'add-location': () => {
    studio.screen = 'model';
    studio.view.model = 'physical';
    studio.selection = null;
    studio.tool = studio.tool === 'draw' ? 'select' : 'draw';
    render();
    document.querySelector('.floor')?.focus({ preventScroll: true });
  }
};
export const sets = {
  layer: (value) => {
    studio.layer = value;
    canvas.fitAll();
  }
};
