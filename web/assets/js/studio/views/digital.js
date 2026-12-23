/* Digital: where data is kept, what is in each place, and what moves between them. */
import { btn, empty, icon, select, field, input, starter } from '../ui.js';
import { studio, edit, render, select as choose } from '../session.js';
import { label } from '../model.js';
import { picked } from '../parts.js';
import * as canvas from '../canvas.js';
import * as edits from '../edit.js';
import { plural, unique } from '../format.js';
import { html } from '../html.js';
import { menu, toast, dialog } from '../layers.js';
import { setField } from './panel-parts.js';
import { typed } from './object-panel.js';
import { STARTS, still } from './digital-starts.js';
import {
  spaceOf,
  unitsOf,
  home,
  nameOf,
  nameById,
  itemIcon,
  storeIcon,
  ITEMS,
  STORES,
  list
} from './digital-kinds.js';
import { joining, drawing } from './digital-drawing.js';
import { joined } from './digital-panel.js';

export const tools = (model) =>
  html`${
    model.digital.locations.length + model.digital.objects.length > 1
      ? btn('connect', 'Connect', {
          icon: 'connect',
          cls: 'opt',
          pressed: studio.tool === 'connect',
          title: 'Choose two things to join'
        })
      : ''
  }${btn('add-digital', 'Add storage', {
    icon: 'database',
    cls: model.digital.locations.length ? '' : 'line',
    menu: true
  })}${model.digital.locations.length ? btn('add-item', 'Add item', { icon: 'plus', cls: 'line' }) : ''}`;
export function digital(model, width, height) {
  const digitalSpace = model.digital;
  if (!digitalSpace.locations.length && !digitalSpace.objects.length)
    return html`<div class="work">
      ${empty(
        'Where is the data?',
        'Databases, shared drives and services belong here, with the files and records they hold. Tasks can then send data between them, and you see it move as the project runs.',
        btn('add-digital', 'Start with empty storage', { icon: 'plus', cls: 'line', menu: true }),
        STARTS.map(([id, name, text, space]) => starter('start-digital', id, still(space), name, text))
      )}
    </div>`;
  const room = canvas.split(width, height);
  const space = spaceOf(model);
  const boxes = new Map(digitalSpace.locations.map((location) => [location.id, unitsOf(location)]));
  const stray = digitalSpace.objects.filter((object) => !boxes.has(home(object)));
  const cam = canvas.stage(
    'digital',
    boxes.size ? canvas.boundsOf(boxes.values()) : { x: 0, y: 0, width: 40, height: 24 },
    room.width,
    room.height,
    {
      boxes,
      grid: 1,
      fine: 0.1,
      least: [6, 3],
      max: 17,
      min: 2,
      pad: [40, 48, 72, 48],
      hold: (b) => b,
      place: (b) => `${+b.x.toFixed(1)}, ${+b.y.toFixed(1)}`,
      commit: (moves, key) =>
        edit(
          (sim) => {
            for (const [id, box] of moves)
              Object.assign(edits.item(sim, 'digital-location', id), {
                x: box.x,
                y: box.y,
                width: box.width,
                height: box.height
              });
          },
          { flash: true, key: key && `${key}-${moves[0][0]}` }
        ),
      pick: () => {
        joining.from = null;
        choose(null);
      },
      carry: (id, to) => {
        const object = digitalSpace.objects.find((object) => object.id === id);
        if (home(object) === to) return;
        edit((sim) => edits.setAt(edits.item(sim, 'digital-object', id), 'properties.location_id', to), {
          flash: true
        });
        toast(`${nameOf(object)} is now kept in ${nameById(model, to)}.`);
      }
    }
  );
  if (studio.tool !== 'connect') joining.from = null;
  /* The icon and the edges of a box take 40px beside its name. */
  const keys = room.stacked ? canvas.numbered(space.digital_locations, boxes, cam, nameOf, 40) : new Map();
  return html`<div
    class="canvas ${room.stacked ? 'stacked' : ''}"
    ${room.stacked ? html`style="--drawing:${room.height}px"` : ''}
  >
    ${room.list ? outline(model, stray, keys) : ''}
    <div
      class="floor ${studio.tool === 'connect' ? 'drawing' : ''}"
      tabindex="0"
      role="group"
      aria-label="Digital storage and connections at ${label(model, studio.time)}. Tab moves between them. Arrow keys move the one that is selected."
      style="${canvas.style(cam, 2)}"
    >
      <div class="world">
        ${drawing(space, cam, boxes, model, keys)}${canvas.overlay(
          cam,
          studio.selection?.kind === 'digital-location' ? [studio.selection.id] : [],
          (b) => `${+b.width.toFixed(1)} × ${+b.height.toFixed(1)}`
        )}
      </div>
      ${
        studio.tool === 'connect'
          ? html`<div class="hint-bar">
              ${
                joining.from
                  ? `Now choose what ${nameById(model, joining.from.id)} connects to.`
                  : 'Choose where the connection starts.'
              }
              ${btn('tool', 'Cancel', { cls: 'link', arg: 'select' })}
            </div>`
          : stray.length && !room.list
            ? html`<div class="hint-bar">${plural(stray.length, 'item')} not kept anywhere yet.</div>`
            : ''
      }${canvas.zoomer(cam, { unit: 16 })}
    </div>
  </div>`;
}
function outline(model, stray, keys) {
  const space = model.digital;
  const item = (object) =>
    html`<button
      type="button"
      class="thing"
      data-key="o-${object.id}"
      data-act="select-digital-object"
      data-arg="${object.id}"
      ${picked('digital-object', object.id) ? html`aria-current="true"` : ''}
    >
      <span class="glyph">${icon(itemIcon(object))}</span><span class="cut">${nameOf(object)}</span>
    </button>`;
  return html`<nav class="outline" aria-label="Storage, items and connections">
    ${space.locations.map(
      (location) =>
        html`<button
            type="button"
            data-key="l-${location.id}"
            data-act="select-digital-location"
            data-arg="${location.id}"
            ${picked('digital-location', location.id) ? html`aria-current="true"` : ''}
          >
            ${
              keys.has(location.id)
                ? html`<i class="numeral">${keys.get(location.id)}</i>`
                : icon(storeIcon(location))
            }<span class="cut">${nameOf(location)}</span></button
          >${space.objects.filter((object) => home(object) === location.id).map(item)}`
    )}${
      stray.length
        ? html`<p class="nest-head">Not kept anywhere</p>
            ${stray.map(item)}`
        : ''
    }${
      space.connections.length
        ? html`<p class="nest-head">Connections</p>
            ${space.connections.map(
              (connection) =>
                html`<button
                  type="button"
                  class="link-row"
                  data-key="c-${connection.id}"
                  data-act="select-connection"
                  data-arg="${connection.id}"
                  ${picked('connection', connection.id) ? html`aria-current="true"` : ''}
                  title="${nameById(model, connection.from)} to ${nameById(model, connection.to)}"
                >
                  ${icon('connect')}<span
                    ><span class="cut">${nameById(model, connection.from)}</span
                    ><small class="cut">to ${nameById(model, connection.to)}</small></span
                  >
                </button>`
            )}`
        : ''
    }
  </nav>`;
}

/* ---------- Actions ---------- */
function join(from, to) {
  if (from === to) return;
  const model = studio.model;
  if (model.digital.connections.some((connection) => connection.from === from && connection.to === to))
    return toast('Those two are already connected.');
  const id = edit((sim) => edits.addConnection(sim, { from, to }), { flash: true });
  if (id) choose('connection', id);
}
const pickEnd = (kind) => (id) => {
  if (studio.tool !== 'connect') return choose(kind, id);
  if (!joining.from) {
    joining.from = { kind, id };
    return render();
  }
  const fromId = joining.from.id;
  joining.from = null;
  studio.tool = 'select';
  if (fromId === id) return render();
  join(fromId, id);
};
const add = (type, name) => {
  studio.screen = 'model';
  studio.view.model = 'digital';
  const id = edit((sim) => edits.addDigitalLocation(sim, { name, storage: type }), { flash: true });
  if (id) {
    choose('digital-location', id);
    if (canvas.here()) canvas.fitAll();
    focusName();
  }
};
export const focusName = () =>
  requestAnimationFrame(() => {
    const f = document.querySelector('#side [data-set="name"]');
    f?.focus();
    f?.select();
  });
function newItem() {
  const model = studio.model;
  const at =
    studio.selection?.kind === 'digital-location'
      ? studio.selection.id
      : (studio.selection?.kind === 'digital-object' &&
          home(model.digital.objects.find((object) => object.id === studio.selection.id))) ||
        model.digital.locations[0]?.id;
  dialog({
    title: 'New item',
    body: html`${field(
        'Name',
        input(null, '', { name: 'name', focus: true, max: 120, placeholder: 'For example, Order sheet' })
      )}
      <div class="two">
        ${field(
          'Type',
          select(
            null,
            ITEMS.map((x) => x.slice(0, 2)),
            'file',
            { name: 'type' }
          )
        )}${field(
          'Kept in',
          select(
            null,
            model.digital.locations.map((location) => [location.id, nameOf(location)]),
            at,
            { name: 'location' }
          )
        )}
      </div>`,
    foot: html`${btn('dismiss', 'Cancel', { cls: 'line' })}${btn(null, 'Add item', { cls: 'main', type: 'submit' })}`,
    submit: (data, handle) => {
      const name = String(data.get('name')).trim();
      if (!name) {
        handle.error('Give the item a name.');
        return false;
      }
      const id = edit(
        (sim) =>
          edits.addDigitalObject(sim, { name, type: data.get('type'), location: data.get('location') }),
        { flash: true }
      );
      if (id) choose('digital-object', id);
      return true;
    }
  });
}
export const acts = {
  'select-digital-location': pickEnd('digital-location'),
  'select-digital-object': pickEnd('digital-object'),
  'select-connection': (id) => choose('connection', id),
  'add-item': newItem,
  connect: () => {
    joining.from = null;
    studio.tool = studio.tool === 'connect' ? 'select' : 'connect';
    render();
  },
  'add-digital': (_, el) => {
    const anchor = el?.isConnected && el !== document.body ? el : { x: innerWidth / 2 - 110, y: 90 };
    menu(
      anchor,
      STORES.map(([id, text, ic]) => ({
        text,
        icon: ic,
        run: () => add(id, id === 'custom' ? 'Storage' : text)
      })),
      { label: 'Type of storage' }
    );
  },
  'start-digital': (id) => {
    const space = STARTS.find((s) => s[0] === id)[3];
    edit(
      (sim) => {
        const have = (sim.digital_space ||= {});
        for (const key in space) have[key] = [...list(have[key]), ...structuredClone(space[key])];
      },
      { flash: true }
    );
    choose('digital-location', space.digital_locations[0].id);
  },
  'connect-to': (_, el) => {
    const model = studio.model;
    const id = studio.selection.id;
    const have = joined(model, id).map((c) => (c.from === id ? c.to : c.from));
    menu(
      el,
      [
        ...model.digital.locations.map((location) => [location, storeIcon(location)]),
        ...model.digital.objects.map((object) => [object, itemIcon(object)])
      ]
        .filter(([x]) => x.id !== id && !have.includes(x.id))
        .map(([x, ic]) => ({ text: nameOf(x), icon: ic, run: () => join(id, x.id) })),
      { label: 'Connect to' }
    );
  },
  'turn-round': () =>
    edit(
      (sim) => {
        const c = edits.item(sim, 'connection', studio.selection.id);
        [c.from, c.to] = [c.to, c.from];
      },
      { flash: true }
    ),
  'add-flow': (_, el) => {
    const model = studio.model;
    const connection = model.digital.connections.find((connection) => connection.id === studio.selection.id);
    menu(
      el,
      model.tasks
        .filter((task) => !task.made)
        .map((task) => ({
          text: task.name,
          icon: 'task',
          key: task.scheduled ? label(model, task.start) : '',
          run: () =>
            edit(
              (sim) => {
                const flows = edits.digitalOf(sim, 'data_flows');
                flows.push({
                  id: unique(
                    `${task.id}_data`,
                    flows.map((x) => x?.id)
                  ),
                  source: connection.from,
                  destination: connection.to,
                  task_id: task.id
                });
              },
              { flash: true }
            )
        }))
    );
  },
  'drop-flow': (id) =>
    edit(
      (sim) => {
        const l = edits.digitalOf(sim, 'data_flows');
        const i = l.findIndex((x) => x?.id === id);
        if (i >= 0) l.splice(i, 1);
      },
      { flash: true }
    )
};
const refuse = (text) => {
  toast(text);
  render();
};
export const sets = {
  storage: (value) =>
    edit(
      (sim) => {
        const l = edits.item(sim, 'digital-location', studio.selection.id);
        l.storage_type = value;
        if (!l.type || STORES.some((s) => s[0] === l.type)) l.type = value;
      },
      { flash: true }
    ),
  'plain-field': (value, el) => setField(el.dataset.arg, value.trim()),
  'any-field': (value, el) => setField(el.dataset.arg, typed(value)),
  encrypted: (yes) => setField('properties.encrypted', yes || undefined),
  'number-field': (value, el) => {
    if (value.trim() !== '' && !(Number(value) >= 0)) return refuse('Enter a number, 0 or more.');
    setField(el.dataset.arg, value.trim() === '' ? undefined : +value);
  },
  box: (value, el) => {
    const side = el.dataset.arg;
    const number = Number(value);
    if (value.trim() === '' || !Number.isFinite(number) || (/width|height/.test(side) && number <= 0))
      return refuse(/width|height/.test(side) ? 'Enter a size above 0.' : 'Enter a number.');
    edit(
      (sim) => {
        const l = edits.item(sim, 'digital-location', studio.selection.id);
        Object.assign(l, unitsOf(l), { [side]: number });
      },
      { flash: true }
    );
  }
};
