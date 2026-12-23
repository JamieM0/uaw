/* Digital: where data is kept, what is in each place, and what moves between them. */
import { html, raw, btn, icon, attr, select, field, input, check, menu, toast, dialog } from '../ui.js';
import { studio, edit, render, select as choose } from '../session.js';
import { label, status } from '../model.js';
import { performerClass, picked, remPixels, token, performerMark } from '../parts.js';
import * as canvas from '../canvas.js';
import * as edits from '../edit.js';
import { humanise, plural, unique } from '../format.js';
import { head, idField, setField, typed } from './inspector.js';

const STORES = [
  ['file_system', 'File system', 'folder'],
  ['database', 'Database', 'database'],
  ['cloud', 'Cloud storage', 'cloud'],
  ['server', 'Server', 'server'],
  ['cache', 'Cache', 'cache'],
  ['backup', 'Backup', 'disk'],
  ['network', 'Network drive', 'network'],
  ['custom', 'Something else', 'grid']
];
const ITEMS = [
  ['file', 'File'],
  ['folder', 'Folder', 'folder'],
  ['document', 'Document'],
  ['database', 'Database', 'database'],
  ['application', 'Application', 'browser'],
  ['service', 'Service', 'service'],
  ['process', 'Process', 'gear'],
  ['log', 'Log', 'text'],
  ['backup', 'Backup', 'disk'],
  ['image', 'Image', 'image'],
  ['video', 'Video', 'play'],
  ['audio', 'Audio', 'play'],
  ['archive', 'Archive', 'product'],
  ['cache', 'Cache', 'cache']
];
const LINKS = [
  ['data_flow', 'Data flow'],
  ['network', 'Network'],
  ['sync', 'Sync'],
  ['backup', 'Backup']
];
const RIGHTS = [
  ['read', 'Read'],
  ['read_only', 'Read only'],
  ['read_write', 'Read and write'],
  ['admin', 'Full control'],
  ['execute', 'Run']
];
const storeType = (l) => l.storage_type || l.type || 'custom';
const storeIcon = (l) =>
  STORES.find((s) => s[0] === storeType(l))?.[2] || (l.type === 'storage' ? 'cloud' : 'database');
const itemIcon = (o) => ITEMS.find((s) => s[0] === o.type)?.[2] || 'digital_object';
const wordFor = (list, id) => list.find((x) => x[0] === id)?.[1] || humanise(id);
const nameOf = (x) => x?.name || humanise(x?.id);
const withOwn = (list, value) =>
  !value || list.some((x) => x[0] === value)
    ? list.map((x) => x.slice(0, 2))
    : [...list.map((x) => x.slice(0, 2)), [value, humanise(value)]];
const size = (mb) =>
  mb >= 1e6 ? `${+(mb / 1e6).toFixed(1)} TB` : mb >= 1000 ? `${+(mb / 1000).toFixed(1)} GB` : `${mb} MB`;
const home = (o) => o.properties?.location_id ?? o.location_id;
const unitsOf = (l) => ({ x: +l.x || 0, y: +l.y || 0, width: +l.width || 14, height: +l.height || 9 });
let from = null;

/* ---------- The drawing, also used at rest for the starting points ---------- */
const HEAD = 2.25;
const ROW = 1.75;
function layout(space, cam, boxes) {
  const px = remPixels();
  const stores = space.digital_locations.map((location) => {
    const box = canvas.boxOf(location.id, boxes.get(location.id));
    return {
      location,
      box,
      rect: {
        x: box.x * cam.scale,
        y: box.y * cam.scale,
        w: box.width * cam.scale,
        h: box.height * cam.scale
      },
      all: space.digital_objects.filter((o) => home(o) === location.id)
    };
  });
  const at = new Map(stores.map((s) => [s.location.id, s.rect]));
  const items = [];
  for (const store of stores) {
    const { rect, location } = store;
    const cap = location.capacity_gb > 0 && rect.h > 118 ? 32 : 8;
    const tall = rect.h > 44;
    const rows = Math.max(0, Math.floor((rect.h - (tall ? HEAD * px : 0) - cap) / (ROW * px)));
    const fits = store.all.length <= rows ? store.all.length : Math.max(0, rows - 1);
    store.cap = cap > 8;
    store.tall = tall;
    store.more = store.all.slice(fits);
    store.all.forEach((item, index) => {
      if (index >= fits)
        return at.set(item.id, { x: rect.x + 8, y: rect.y + rect.h - 20, w: rect.w - 16, h: 8 });
      const b = { x: rect.x + 6, y: rect.y + HEAD * px + 4 + index * ROW * px, w: rect.w - 12, h: ROW * px };
      at.set(item.id, { x: rect.x, y: b.y, w: rect.w, h: b.h });
      items.push({ item, box: b });
    });
    store.rest = { x: rect.x + 6, y: rect.y + HEAD * px + 4 + fits * ROW * px };
  }
  return { stores, items, at };
}
/* A line leaves from the side that faces what it goes to, and arrives square on. */
function curve(fromBox, toBox, item, item2, others = []) {
  const mid = (r) => [r.x + r.w / 2, r.y + r.h / 2];
  const [startX, startY] = mid(fromBox);
  const [endX, endY] = mid(toBox);
  const apart = toBox.x > fromBox.x + fromBox.w ? 1 : fromBox.x > toBox.x + toBox.w ? -1 : 0;
  if (!apart && item && item2) {
    const right = Math.max(fromBox.x + fromBox.w, toBox.x + toBox.w) + 6;
    const bend = Math.min(44, 18 + Math.abs(endY - startY) / 3);
    return {
      d: `M${fixed(fromBox.x + fromBox.w)} ${fixed(startY)}C${fixed(right + bend)} ${fixed(startY)} ${fixed(right + bend)} ${fixed(endY)} ${fixed(toBox.x + toBox.w + 5)} ${fixed(endY)}`,
      x: right + bend * 0.7,
      y: (startY + endY) / 2
    };
  }
  const side = (rect, cx, cy, toX, toY, fixed) =>
    fixed || apart
      ? { x: toX >= cx ? rect.x + rect.w : rect.x, y: cy, nx: toX >= cx ? 1 : -1, ny: 0 }
      : { x: cx, y: toY >= cy ? rect.y + rect.h : rect.y, nx: 0, ny: toY >= cy ? 1 : -1 };
  const exit = side(fromBox, startX, startY, endX, endY, item);
  const entry = side(toBox, endX, endY, exit.x, startY, item2);
  const reach = Math.max(28, Math.min(140, Math.hypot(entry.x - exit.x, entry.y - exit.y) * 0.45));
  const tipX = entry.x + entry.nx * 5;
  const tipY = entry.y + entry.ny * 5;
  const exitControl = [exit.x + exit.nx * reach, exit.y + exit.ny * reach];
  const entryControl = [tipX + entry.nx * reach, tipY + entry.ny * reach];
  /* A box in the way is passed above or below, whichever is nearer. */
  const [left, right] = [Math.min(exit.x, tipX), Math.max(exit.x, tipX)];
  const [top, bottom] = [Math.min(exit.y, tipY), Math.max(exit.y, tipY)];
  const block = apart
    ? others.filter(
        (other) =>
          other.x < right - 4 &&
          other.x + other.w > left + 4 &&
          other.y < bottom + 2 &&
          other.y + other.h > top - 2 &&
          other.x > left - 4 &&
          other.x + other.w < right + 4
      )
    : [];
  if (block.length) {
    const up = Math.min(...block.map((o) => o.y)) - 16;
    const down = Math.max(...block.map((o) => o.y + o.h)) + 16;
    const y = (exit.y + tipY) / 2 - up < down - (exit.y + tipY) / 2 ? up : down;
    const nearX = apart > 0 ? Math.min(...block.map((o) => o.x)) : Math.max(...block.map((o) => o.x + o.w));
    const farX = apart > 0 ? Math.max(...block.map((o) => o.x + o.w)) : Math.min(...block.map((o) => o.x));
    const firstReach = (nearX - exit.x) / 2;
    const secondReach = (tipX - farX) / 2;
    return {
      d: `M${fixed(exit.x)} ${fixed(exit.y)}C${fixed(exit.x + firstReach)} ${fixed(exit.y)} ${fixed(exit.x + firstReach)} ${fixed(y)} ${fixed(nearX)} ${fixed(y)}H${fixed(farX)}C${fixed(farX + secondReach)} ${fixed(y)} ${fixed(farX + secondReach)} ${fixed(tipY)} ${fixed(tipX)} ${fixed(tipY)}`,
      x: (nearX + farX) / 2,
      y
    };
  }
  return {
    d: `M${fixed(exit.x)} ${fixed(exit.y)}C${fixed(exitControl[0])} ${fixed(exitControl[1])} ${fixed(entryControl[0])} ${fixed(entryControl[1])} ${fixed(tipX)} ${fixed(tipY)}`,
    x: (exit.x + 3 * exitControl[0] + 3 * entryControl[0] + tipX) / 8,
    y: (exit.y + 3 * exitControl[1] + 3 * entryControl[1] + tipY) / 8
  };
}
const fixed = (value) => value.toFixed(1);
const tip = (id, cls) =>
  html`<marker
    id="${id}"
    class="${cls}"
    viewBox="0 0 8 8"
    refX="5"
    refY="4"
    markerWidth="8"
    markerHeight="8"
    markerUnits="userSpaceOnUse"
    orient="auto-start-reverse"
    ><path d="M0 .8 6.5 4 0 7.2z"
  /></marker>`;
/* m is left out when this is a picture of a starting point rather than the project. */
function drawing(space, cam, boxes, model) {
  const { stores, items, at } = layout(space, cam, boxes);
  const time = studio.time;
  const live = model
    ? list(space.data_flows)
        .map((f) => ({ ...f, task: model.taskById.get(f.task_id) }))
        .filter((f) => f.task && status(f.task, time) === 'active')
    : [];
  const inItem = (id) => space.digital_objects.some((o) => o.id === id);
  const rects = (from, to) =>
    stores
      .filter(
        (store) => ![from, to].some((id) => id === store.location.id || store.all.some((o) => o.id === id))
      )
      .map((s) => s.rect);
  const carried = model && canvas.carrying();
  const tag = model ? 'button' : 'span';
  const on = (kind, id) =>
    model
      ? html`type="button" data-act="select-${kind}" data-arg="${id}"
        aria-pressed="${String(picked(kind, id))}"`
      : '';
  const flow = (c) => live.find((f) => f.source === c.from && f.destination === c.to);
  const wires = space.connections
    .filter((connection) => at.has(connection.from) && at.has(connection.to))
    .map((connection) => ({
      connection,
      path: curve(
        at.get(connection.from),
        at.get(connection.to),
        inItem(connection.from),
        inItem(connection.to),
        rects(connection.from, connection.to)
      ),
      flow: flow(connection)
    }));
  for (const flow of live)
    if (!wires.some((wire) => wire.flow === flow) && at.has(flow.source) && at.has(flow.destination))
      wires.push({
        connection: { id: flow.id, type: 'data_flow' },
        path: curve(
          at.get(flow.source),
          at.get(flow.destination),
          inItem(flow.source),
          inItem(flow.destination),
          rects(flow.source, flow.destination)
        ),
        flow,
        loose: true
      });
  const busy = new Map(
    wires
      .filter((wire) => wire.flow)
      .flatMap((wire) =>
        [wire.flow.source, wire.flow.destination].map((id) => [id, wire.flow.task.performer])
      )
  );
  const wrap = (inside, attrs) => html`${raw(`<${tag} `)}${attrs}>${inside}${raw(`</${tag}>`)}`;
  const key = model ? 'm' : stores[0].location.id;
  return html`${stores.map(({ location, box, rect, all, cap, tall }) => {
      const used = all.reduce((a, o) => a + (+o.properties?.size_mb || 0), 0);
      return wrap(
        html`<span class="top">${icon(storeIcon(location))}<b class="cut">${nameOf(location)}</b></span
          >${cap ? html`<span class="cap"><span>${used ? `${size(used)} of ${size(location.capacity_gb * 1000)}` : `${size(location.capacity_gb * 1000)}, empty`}</span><i style="--full:${Math.min(100, used / (location.capacity_gb * 10)).toFixed(1)}"></i></span>` : ''}`,
        html`class="store ${tall ? '' : 'low'} ${carried?.over === location.id ? 'drop' : ''}
        ${from?.id === location.id ? 'from' : ''}" data-key="store-${location.id}"
        ${attr('data-box', model && location.id)} ${on('digital-location', location.id)}
        style="${canvas.placeStyle(cam, box)}"
        ${model ? html`aria-label="${nameOf(location)}, ${wordFor(STORES, storeType(location)).toLowerCase()}, ${plural(all.length, 'item')}"` : ''}`
      );
    })}
    <svg class="wires" ${model ? '' : html`aria-hidden="true"`}>
      <defs>${['', 'ink'].map((marker) => tip(`tip-${key}${marker}`, marker))}</defs>
      ${wires.map(({ connection, path, flow, loose }, index) => {
        const sel = model && picked('connection', connection.id);
        const marker = flow ? `f${index}` : sel ? 'ink' : '';
        return html`<g
          data-key="w-${connection.id}"
          class="${flow ? performerClass(flow.task.performer) : ''}"
          >${flow ? tip(`tip-${key}f${index}`, 'who-tip') : ''}<path
            class="${connection.type === 'network' ? 'dashed' : connection.type === 'backup' ? 'dotted' : ''} ${sel ? 'on' : ''} ${flow ? 'flow' : ''}"
            d="${path.d}"
            marker-end="url(#tip-${key}${marker})"
            ${connection.type === 'sync' ? html`marker-start="url(#tip-${key}${marker})"` : ''}
          />${model && !loose ? html`<path class="hit" d="${path.d}" data-act="select-connection" data-arg="${connection.id}" data-tip="${wordFor(LINKS, connection.type)}, ${nameById(model, connection.from)} to ${nameById(model, connection.to)}" />` : ''}</g
        >`;
      })}
    </svg>
    ${items.map(({ item, box }) => {
      const held = carried?.id === item.id;
      return wrap(
        html`<span class="glyph">${icon(itemIcon(item))}</span
          ><span class="cut">${nameOf(item)}</span
          >${box.w > 230 && item.properties?.size_mb ? html`<span class="st">${size(item.properties.size_mb)}</span>` : ''}`,
        html`class="thing-in ${held ? 'held' : ''}
        ${busy.has(item.id) ? `sending ${performerClass(busy.get(item.id))}` : ''}
        ${from?.id === item.id ? 'from' : ''}" data-key="item-${item.id}"
        ${attr('data-carry', model && item.id)} ${on('digital-object', item.id)}
        style="--x:${fixed(held ? carried.px - cam.x : box.x)}px;--y:${fixed(held ? carried.py - cam.y : box.y)}px;width:${fixed(box.w)}px"
        ${attr('data-tip', model && box.w < 170 ? nameOf(item) : null)}`
      );
    })}
    ${stores.filter((s) => s.more.length && s.tall && s.rest.y + 28 <= s.rect.y + s.rect.h).map((store) => html`<span class="rest" data-key="more-${store.location.id}" style="--x:${fixed(store.rest.x)}px;--y:${fixed(store.rest.y)}px" data-tip="${store.more.map(nameOf).join(', ')}">${store.more.length === store.all.length ? plural(store.more.length, 'item') : `and ${store.more.length} more`}</span>`)}
    ${wires.filter((wire) => wire.flow).map(({ path: p, flow: f }) => html`<span class="carry" data-key="f-${f.id}" style="left:${fixed(p.x)}px;top:${fixed(p.y)}px" data-tip="${f.task.name}">${performerMark(f.task.performer)}</span>`)}`;
}
const list = (value) => (Array.isArray(value) ? value : []);
const spaceOf = (model) => ({
  digital_locations: model.digital.locations,
  digital_objects: model.digital.objects,
  connections: model.digital.connections,
  data_flows: list(model.sim.digital_space?.data_flows)
});
const nameById = (model, id) =>
  nameOf(
    [...model.digital.locations, ...model.digital.objects].find((location) => location.id === id) || { id }
  );

/* ---------- Starting points ---------- */
const STARTS = [
  [
    'drive',
    'Shared drive',
    'Files that people open and update.',
    {
      digital_locations: [
        {
          id: 'shared_drive',
          name: 'Shared drive',
          type: 'file_system',
          storage_type: 'file_system',
          x: 4,
          y: 4,
          width: 18,
          height: 15.5
        }
      ],
      digital_objects: [
        ['rota', 'Rota', 'file'],
        ['order_sheet', 'Order sheet', 'file'],
        ['checklists', 'Checklists', 'folder']
      ].map(([id, name, type]) => ({
        id,
        name,
        type,
        properties: { location_id: 'shared_drive', permissions: 'read_write' }
      })),
      connections: []
    }
  ],
  [
    'database',
    'Database with a backup',
    'Records that are copied somewhere safe.',
    {
      digital_locations: [
        {
          id: 'main_database',
          name: 'Database',
          type: 'database',
          storage_type: 'database',
          x: 4,
          y: 4,
          width: 13.5,
          height: 9
        },
        {
          id: 'backup_store',
          name: 'Backup',
          type: 'backup',
          storage_type: 'backup',
          x: 22.5,
          y: 4,
          width: 13.5,
          height: 9
        }
      ],
      digital_objects: [
        {
          id: 'records',
          name: 'Records',
          type: 'database',
          properties: { location_id: 'main_database', permissions: 'read_write' }
        }
      ],
      connections: [
        { id: 'records_to_backup_store', from: 'records', to: 'backup_store', type: 'backup', properties: {} }
      ]
    }
  ],
  [
    'service',
    'Service and database',
    'An application that reads and writes data.',
    {
      digital_locations: [
        {
          id: 'app_server',
          name: 'Server',
          type: 'server',
          storage_type: 'server',
          x: 4,
          y: 4,
          width: 13.5,
          height: 9
        },
        {
          id: 'app_database',
          name: 'Database',
          type: 'database',
          storage_type: 'database',
          x: 22.5,
          y: 4,
          width: 13.5,
          height: 9
        }
      ],
      digital_objects: [
        {
          id: 'website',
          name: 'Website',
          type: 'service',
          properties: { location_id: 'app_server', permissions: 'execute' }
        },
        {
          id: 'bookings',
          name: 'Bookings',
          type: 'database',
          properties: { location_id: 'app_database', permissions: 'read_write' }
        }
      ],
      connections: [
        { id: 'website_to_bookings', from: 'website', to: 'bookings', type: 'data_flow', properties: {} }
      ]
    }
  ]
];
function still(space) {
  const boxes = new Map(space.digital_locations.map((l) => [l.id, unitsOf(l)]));
  const bounds = canvas.boundsOf(boxes.values());
  const px = remPixels();
  const scale = 0.53 * px;
  return html`<span
    class="world"
    style="left:calc(50% - ${fixed((bounds.x + bounds.width / 2) * scale)}px);top:calc(50% - ${fixed((bounds.y + bounds.height / 2) * scale)}px)"
    >${drawing(space, { scale, x: 0, y: 0 }, boxes)}</span
  >`;
}

export const tools = (model) =>
  html`${model.digital.locations.length + model.digital.objects.length > 1 ? btn('connect', 'Connect', { icon: 'connect', cls: 'opt', pressed: studio.tool === 'connect', title: 'Choose two things to join' }) : ''}${btn('add-digital', 'Add storage', { icon: 'database', cls: model.digital.locations.length ? '' : 'line', menu: true })}${model.digital.locations.length ? btn('add-item', 'Add item', { icon: 'plus', cls: 'line' }) : ''}`;
export function digital(model, width, height) {
  const digitalSpace = model.digital;
  if (!digitalSpace.locations.length && !digitalSpace.objects.length)
    return html`<div class="work">
      <div class="begin">
        <h2>Where is the data?</h2>
        <p>
          Databases, shared drives and services belong here, with the files and records they hold. Tasks can
          then send data between them, and you see it move as the project runs.
        </p>
        <div class="starters">
          ${STARTS.map(([id, name, text, space]) => html`<button type="button" data-act="start-digital" data-arg="${id}"><span class="pic">${still(space)}</span><b>${name}</b><small>${text}</small></button>`)}
        </div>
        <div class="acts">
          ${btn('add-digital', 'Start with empty storage', { icon: 'plus', cls: 'line', menu: true })}
        </div>
      </div>
    </div>`;
  const lane = width > 800 ? token('--lane') : 0;
  const space = spaceOf(model);
  const boxes = new Map(digitalSpace.locations.map((location) => [location.id, unitsOf(location)]));
  const stray = digitalSpace.objects.filter((object) => !boxes.has(home(object)));
  const cam = canvas.stage(
    'digital',
    boxes.size ? canvas.boundsOf(boxes.values()) : { x: 0, y: 0, width: 40, height: 24 },
    width - lane,
    height,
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
        from = null;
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
  if (studio.tool !== 'connect') from = null;
  return html`<div class="canvas">
    ${lane ? outline(model, stray) : ''}
    <div
      class="floor ${studio.tool === 'connect' ? 'drawing' : ''}"
      tabindex="0"
      role="group"
      aria-label="Digital storage and connections at ${label(model, studio.time)}. Tab moves between them. Arrow keys move the one that is selected."
      style="${canvas.style(cam, 2)}"
    >
      <div class="world">
        ${drawing(space, cam, boxes, model)}${canvas.overlay(cam, studio.selection?.kind === 'digital-location' ? [studio.selection.id] : [], (b) => `${+b.width.toFixed(1)} × ${+b.height.toFixed(1)}`)}
      </div>
      ${studio.tool === 'connect' ? html`<div class="hint-bar">${from ? `Now choose what ${nameById(model, from.id)} connects to.` : 'Choose where the connection starts.'} ${btn('tool', 'Cancel', { cls: 'link', arg: 'select' })}</div>` : stray.length && !lane ? html`<div class="hint-bar">${plural(stray.length, 'item')} not kept anywhere yet.</div>` : ''}${canvas.zoomer(cam, { unit: 16 })}
    </div>
  </div>`;
}
function outline(model, stray) {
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
    ${space.locations.map((location) => html`<button type="button" data-key="l-${location.id}" data-act="select-digital-location" data-arg="${location.id}" ${picked('digital-location', location.id) ? html`aria-current="true"` : ''}>${icon(storeIcon(location))}<span class="cut">${nameOf(location)}</span></button>${space.objects.filter((object) => home(object) === location.id).map(item)}`)}${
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

/* ---------- Panels ---------- */
/* Storage is joined by its own connections and by those of what it keeps. */
const joined = (model, id) => {
  const own = new Set([
    id,
    ...model.digital.objects.filter((object) => home(object) === id).map((object) => object.id)
  ]);
  return model.digital.connections
    .filter(
      (connection) =>
        own.has(connection.from) !== own.has(connection.to) || connection.from === id || connection.to === id
    )
    .map((connection) => ({
      ...connection,
      out: own.has(connection.from),
      inner: own.has(connection.from) ? connection.from : connection.to
    }));
};
const links = (model, id, kind) => {
  const all = joined(model, id);
  return html`<div class="sec">
    <h3>Connections${btn('connect-to', 'Connect', { cls: 'link', arg: kind, menu: true })}</h3>
    ${
      all.length
        ? html`<ul class="list">
            ${all.map((connection) => {
              const other = connection.out ? connection.to : connection.from;
              return html`<li>
                <button type="button" class="entry" data-act="select-connection" data-arg="${connection.id}">
                  ${icon('connect')}<span
                    >${connection.out ? 'To' : 'From'}
                    ${nameById(model, other)}${connection.inner !== id ? html`<small>${connection.out ? 'From' : 'To'} ${nameById(model, connection.inner)}</small>` : ''}</span
                  ><span class="t">${wordFor(LINKS, connection.type)}</span>
                </button>
              </li>`;
            })}
          </ul>`
        : html`<p class="soft">Not connected to anything.</p>`
    }
  </div>`;
};
export function location(model, s) {
  const location = model.digital.locations.find((location) => location.id === s.id);
  if (!location) return null;
  const holds = model.digital.objects.filter((object) => home(object) === location.id);
  const units = unitsOf(location);
  const machines = model.objects.filter(
    (object) =>
      /equipment|service/.test(edits.baseType(model.sim, object.type)) ||
      object.id === location.physical_object_id
  );
  const num = (key, text) => field(text, input('box', String(units[key]), { arg: key, number: true }));
  return html`${head(nameOf(location), `${wordFor(STORES, storeType(location))}, ${plural(holds.length, 'item')}`)}
    <div class="side-body">
      <div class="sec form">
        ${field('Name', input('name', location.name || '', { max: 200 }))}
        <div class="two">
          ${field('Type', select('storage', withOwn(STORES, storeType(location)), storeType(location)))}${field('Capacity', input('number-field', location.capacity_gb ?? '', { arg: 'capacity_gb', number: true, unit: 'GB' }))}
        </div>
        ${field('Runs on', select('plain-field', [['', 'Nothing in particular'], ...machines.map((o) => [o.id, o.name || humanise(o.id)])], location.physical_object_id || '', { arg: 'physical_object_id' }), { hint: 'The equipment that holds this data.' })}
      </div>
      <div class="sec">
        <h3>Kept here${btn('add-item', 'Add', { cls: 'link' })}</h3>
        ${
          holds.length
            ? html`<ul class="list">
                ${holds.map(
                  (item) =>
                    html`<li>
                      <button
                        type="button"
                        class="entry"
                        data-act="select-digital-object"
                        data-arg="${item.id}"
                      >
                        <span class="glyph">${icon(itemIcon(item))}</span><span>${nameOf(item)}</span
                        ><span class="t"
                          >${item.properties?.size_mb ? size(item.properties.size_mb) : ''}</span
                        >
                      </button>
                    </li>`
                )}
              </ul>`
            : html`<p class="soft">Nothing is kept here yet.</p>`
        }
      </div>
      ${links(model, location.id, 'digital-location')}
      <div class="sec form">
        <div class="four">
          ${num('x', 'Left')}${num('y', 'Top')}${num('width', 'Width')}${num('height', 'Height')}
        </div>
        ${idField(location.id)}
      </div>
    </div>`;
}
export function object(model, s) {
  const object = model.digital.objects.find((object) => object.id === s.id);
  if (!object) return null;
  const properties = object.properties || {};
  const at = home(object);
  const known = new Set(['location_id', 'size_mb', 'permissions', 'encrypted']);
  const extra = Object.entries(properties).filter(([key]) => !known.has(key));
  return html`${head(nameOf(object), `${wordFor(ITEMS, object.type)}${at ? ` in ${nameById(model, at)}` : ''}`)}
    <div class="side-body">
      <div class="sec form">
        ${field('Name', input('name', object.name || '', { max: 200 }))}
        <div class="two">
          ${field('Type', select('plain-field', withOwn(ITEMS, object.type), object.type, { arg: 'type' }))}${field('Size', input('number-field', properties.size_mb ?? '', { arg: 'properties.size_mb', number: true, unit: 'MB' }))}
        </div>
        ${field('Kept in', select('plain-field', [['', 'Nowhere yet'], ...model.digital.locations.map((location) => [location.id, nameOf(location)])], at || '', { arg: 'properties.location_id' }))}${field('Permission', select('plain-field', withOwn(RIGHTS, properties.permissions), properties.permissions || '', { arg: 'properties.permissions' }))}${check('encrypted', 'Encrypted', properties.encrypted === true)}
      </div>
      ${extra.length ? html`<div class="sec form">${extra.map(([key, value]) => field(humanise(key), input('any-field', value !== null && typeof value === 'object' ? JSON.stringify(value) : String(value), { arg: `properties.${key}` })))}</div>` : ''}${links(model, object.id, 'digital-object')}
      <div class="sec form">${idField(object.id)}</div>
    </div>`;
}
export function connection(model, s) {
  const connection = model.digital.connections.find((connection) => connection.id === s.id);
  if (!connection) return null;
  const properties = connection.properties || {};
  const ends = [
    ...model.digital.locations.map((location) => [location.id, nameOf(location)]),
    ...model.digital.objects.map((object) => [object.id, nameOf(object)])
  ];
  const flows = spaceOf(model).data_flows.filter(
    (f) => f.source === connection.from && f.destination === connection.to
  );
  return html`${head('Connection', `${nameById(model, connection.from)} to ${nameById(model, connection.to)}`)}
    <div class="side-body">
      <div class="sec form">
        ${field('From', select('plain-field', ends, connection.from, { arg: 'from' }))}${field('To', select('plain-field', ends, connection.to, { arg: 'to' }))}
        <div class="acts">${btn('turn-round', 'Swap direction', { icon: 'refresh', cls: 'line' })}</div>
        <div class="two">
          ${field('Type', select('plain-field', withOwn(LINKS, connection.type), connection.type, { arg: 'type' }))}${field('Protocol', input('plain-field', properties.protocol || '', { arg: 'properties.protocol', placeholder: 'For example HTTPS' }))}
        </div>
        <div class="two">
          ${field('Bandwidth', input('number-field', properties.bandwidth_mbps ?? '', { arg: 'properties.bandwidth_mbps', number: true, unit: 'Mbps' }))}${field('Latency', input('number-field', properties.latency_ms ?? '', { arg: 'properties.latency_ms', number: true, unit: 'ms' }))}
        </div>
      </div>
      <div class="sec">
        <h3>Used by tasks${model.tasks.length ? btn('add-flow', 'Add', { cls: 'link', menu: true }) : ''}</h3>
        ${
          flows.length
            ? html`<ul class="list">
                ${flows.map((flow) => {
                  const task = model.taskById.get(flow.task_id);
                  return html`<li class="with-end">
                    <button
                      type="button"
                      class="entry"
                      data-act="select-task"
                      data-arg="${flow.task_id}"
                      ${task ? '' : html`disabled`}
                    >
                      ${performerMark(task?.performer)}<span
                        >${task?.name || humanise(flow.task_id || flow.id)}</span
                      ><span class="t">${task?.scheduled ? label(model, task.start) : ''}</span></button
                    >${btn('drop-flow', '', { icon: 'x', cls: 'icon', label: `Stop showing data for ${task?.name || flow.id}`, arg: flow.id })}
                  </li>`;
                })}
              </ul>`
            : html`<p class="soft">Add a task, and data moves along this line while it runs.</p>`
        }
      </div>
      <div class="sec form">${idField(connection.id)}</div>
    </div>`;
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
  if (!from) {
    from = { kind, id };
    return render();
  }
  const fromId = from.id;
  from = null;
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
    body: html`${field('Name', input(null, '', { name: 'name', focus: true, max: 120, placeholder: 'For example, Order sheet' }))}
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
    from = null;
    studio.tool = studio.tool === 'connect' ? 'select' : 'connect';
    render();
  },
  'add-digital': (_, event) => {
    const anchor = event?.isConnected && event !== document.body ? event : { x: innerWidth / 2 - 110, y: 90 };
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
  'connect-to': (_, event) => {
    const model = studio.model;
    const id = studio.selection.id;
    const have = joined(model, id).map((c) => (c.from === id ? c.to : c.from));
    menu(
      event,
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
  'add-flow': (_, event) => {
    const model = studio.model;
    const connection = model.digital.connections.find((connection) => connection.id === studio.selection.id);
    menu(
      event,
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
