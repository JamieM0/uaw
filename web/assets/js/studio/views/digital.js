/* Digital: where data is kept, what is in each place, and what moves between them. */
import { html, raw, btn, icon, attr, select, field, input, check, menu, toast, dialog } from '../ui.js';
import { S, edit, render, select as choose } from '../session.js';
import { label, status } from '../model.js';
import { hue, picked, rem, token, who } from '../parts.js';
import * as canvas from '../canvas.js';
import * as E from '../edit.js';
import { humanise, plural, unique } from '../format.js';
import { head, idField, set, typed } from './inspector.js';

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
const withOwn = (list, v) =>
  !v || list.some((x) => x[0] === v)
    ? list.map((x) => x.slice(0, 2))
    : [...list.map((x) => x.slice(0, 2)), [v, humanise(v)]];
const size = (mb) =>
  mb >= 1e6 ? `${+(mb / 1e6).toFixed(1)} TB` : mb >= 1000 ? `${+(mb / 1000).toFixed(1)} GB` : `${mb} MB`;
const home = (o) => o.properties?.location_id ?? o.location_id;
const unitsOf = (l) => ({ x: +l.x || 0, y: +l.y || 0, width: +l.width || 14, height: +l.height || 9 });
let from = null;

/* ---------- The drawing, also used at rest for the starting points ---------- */
const HEAD = 2.25;
const ROW = 1.75;
function layout(space, cam, boxes) {
  const px = rem();
  const stores = space.digital_locations.map((l) => {
    const b = canvas.boxOf(l.id, boxes.get(l.id));
    return {
      l,
      b,
      r: { x: b.x * cam.k, y: b.y * cam.k, w: b.width * cam.k, h: b.height * cam.k },
      all: space.digital_objects.filter((o) => home(o) === l.id)
    };
  });
  const at = new Map(stores.map((s) => [s.l.id, s.r]));
  const items = [];
  for (const s of stores) {
    const { r, l } = s;
    const cap = l.capacity_gb > 0 && r.h > 118 ? 32 : 8;
    const tall = r.h > 44;
    const rows = Math.max(0, Math.floor((r.h - (tall ? HEAD * px : 0) - cap) / (ROW * px)));
    const fits = s.all.length <= rows ? s.all.length : Math.max(0, rows - 1);
    s.cap = cap > 8;
    s.tall = tall;
    s.more = s.all.slice(fits);
    s.all.forEach((o, i) => {
      if (i >= fits) return at.set(o.id, { x: r.x + 8, y: r.y + r.h - 20, w: r.w - 16, h: 8 });
      const b = { x: r.x + 6, y: r.y + HEAD * px + 4 + i * ROW * px, w: r.w - 12, h: ROW * px };
      at.set(o.id, { x: r.x, y: b.y, w: r.w, h: b.h });
      items.push({ o, b });
    });
    s.rest = { x: r.x + 6, y: r.y + HEAD * px + 4 + fits * ROW * px };
  }
  return { stores, items, at };
}
/* A line leaves from the side that faces what it goes to, and arrives square on. */
function curve(a, b, item, item2, others = []) {
  const mid = (r) => [r.x + r.w / 2, r.y + r.h / 2];
  const [ax, ay] = mid(a);
  const [bx, by] = mid(b);
  const apart = b.x > a.x + a.w ? 1 : a.x > b.x + b.w ? -1 : 0;
  if (!apart && item && item2) {
    const right = Math.max(a.x + a.w, b.x + b.w) + 6;
    const bend = Math.min(44, 18 + Math.abs(by - ay) / 3);
    return {
      d: `M${n(a.x + a.w)} ${n(ay)}C${n(right + bend)} ${n(ay)} ${n(right + bend)} ${n(by)} ${n(b.x + b.w + 5)} ${n(by)}`,
      x: right + bend * 0.7,
      y: (ay + by) / 2
    };
  }
  const side = (r, cx, cy, toX, toY, fixed) =>
    fixed || apart
      ? { x: toX >= cx ? r.x + r.w : r.x, y: cy, nx: toX >= cx ? 1 : -1, ny: 0 }
      : { x: cx, y: toY >= cy ? r.y + r.h : r.y, nx: 0, ny: toY >= cy ? 1 : -1 };
  const p = side(a, ax, ay, bx, by, item);
  const q = side(b, bx, by, p.x, ay, item2);
  const reach = Math.max(28, Math.min(140, Math.hypot(q.x - p.x, q.y - p.y) * 0.45));
  const ex = q.x + q.nx * 5;
  const ey = q.y + q.ny * 5;
  const c1 = [p.x + p.nx * reach, p.y + p.ny * reach];
  const c2 = [ex + q.nx * reach, ey + q.ny * reach];
  /* A box in the way is passed above or below, whichever is nearer. */
  const [l, r] = [Math.min(p.x, ex), Math.max(p.x, ex)];
  const [lo, hi] = [Math.min(p.y, ey), Math.max(p.y, ey)];
  const block = apart
    ? others.filter(
        (o) =>
          o.x < r - 4 &&
          o.x + o.w > l + 4 &&
          o.y < hi + 2 &&
          o.y + o.h > lo - 2 &&
          o.x > l - 4 &&
          o.x + o.w < r + 4
      )
    : [];
  if (block.length) {
    const up = Math.min(...block.map((o) => o.y)) - 16;
    const down = Math.max(...block.map((o) => o.y + o.h)) + 16;
    const y = (p.y + ey) / 2 - up < down - (p.y + ey) / 2 ? up : down;
    const x1 = apart > 0 ? Math.min(...block.map((o) => o.x)) : Math.max(...block.map((o) => o.x + o.w));
    const x2 = apart > 0 ? Math.max(...block.map((o) => o.x + o.w)) : Math.min(...block.map((o) => o.x));
    const g1 = (x1 - p.x) / 2;
    const g2 = (ex - x2) / 2;
    return {
      d: `M${n(p.x)} ${n(p.y)}C${n(p.x + g1)} ${n(p.y)} ${n(p.x + g1)} ${n(y)} ${n(x1)} ${n(y)}H${n(x2)}C${n(x2 + g2)} ${n(y)} ${n(x2 + g2)} ${n(ey)} ${n(ex)} ${n(ey)}`,
      x: (x1 + x2) / 2,
      y
    };
  }
  return {
    d: `M${n(p.x)} ${n(p.y)}C${n(c1[0])} ${n(c1[1])} ${n(c2[0])} ${n(c2[1])} ${n(ex)} ${n(ey)}`,
    x: (p.x + 3 * c1[0] + 3 * c2[0] + ex) / 8,
    y: (p.y + 3 * c1[1] + 3 * c2[1] + ey) / 8
  };
}
const n = (v) => v.toFixed(1);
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
function drawing(space, cam, boxes, m) {
  const { stores, items, at } = layout(space, cam, boxes);
  const t = S.t;
  const live = m
    ? list(space.data_flows)
        .map((f) => ({ ...f, task: m.taskById.get(f.task_id) }))
        .filter((f) => f.task && status(f.task, t) === 'active')
    : [];
  const inItem = (id) => space.digital_objects.some((o) => o.id === id);
  const rects = (from, to) =>
    stores
      .filter((s) => ![from, to].some((id) => id === s.l.id || s.all.some((o) => o.id === id)))
      .map((s) => s.r);
  const carried = m && canvas.carrying();
  const tag = m ? 'button' : 'span';
  const on = (kind, id) =>
    m
      ? html`type="button" data-act="select-${kind}" data-arg="${id}"
        aria-pressed="${String(picked(kind, id))}"`
      : '';
  const flow = (c) => live.find((f) => f.source === c.from && f.destination === c.to);
  const wires = space.connections
    .filter((c) => at.has(c.from) && at.has(c.to))
    .map((c) => ({
      c,
      p: curve(at.get(c.from), at.get(c.to), inItem(c.from), inItem(c.to), rects(c.from, c.to)),
      f: flow(c)
    }));
  for (const f of live)
    if (!wires.some((w) => w.f === f) && at.has(f.source) && at.has(f.destination))
      wires.push({
        c: { id: f.id, type: 'data_flow' },
        p: curve(
          at.get(f.source),
          at.get(f.destination),
          inItem(f.source),
          inItem(f.destination),
          rects(f.source, f.destination)
        ),
        f,
        loose: true
      });
  const busy = new Map(
    wires.filter((w) => w.f).flatMap((w) => [w.f.source, w.f.destination].map((id) => [id, w.f.task.who]))
  );
  const T = (inside, attrs) => html`${raw(`<${tag} `)}${attrs}>${inside}${raw(`</${tag}>`)}`;
  const key = m ? 'm' : stores[0].l.id;
  return html`${stores.map(({ l, b, r, all, cap, tall }) => {
      const used = all.reduce((a, o) => a + (+o.properties?.size_mb || 0), 0);
      return T(
        html`<span class="top">${icon(storeIcon(l))}<b class="cut">${nameOf(l)}</b></span
          >${cap ? html`<span class="cap"><span>${used ? `${size(used)} of ${size(l.capacity_gb * 1000)}` : `${size(l.capacity_gb * 1000)}, empty`}</span><i style="--full:${Math.min(100, used / (l.capacity_gb * 10)).toFixed(1)}"></i></span>` : ''}`,
        html`class="store ${tall ? '' : 'low'} ${carried?.over === l.id ? 'drop' : ''}
        ${from?.id === l.id ? 'from' : ''}" data-key="store-${l.id}" ${attr('data-box', m && l.id)}
        ${on('digital-location', l.id)} style="${canvas.at(cam, b)}"
        ${m ? html`aria-label="${nameOf(l)}, ${wordFor(STORES, storeType(l)).toLowerCase()}, ${plural(all.length, 'item')}"` : ''}`
      );
    })}
    <svg class="wires" ${m ? '' : html`aria-hidden="true"`}>
      <defs>${['', 'ink'].map((k) => tip(`tip-${key}${k}`, k))}</defs>
      ${wires.map(({ c, p, f, loose }, i) => {
        const sel = m && picked('connection', c.id);
        const k = f ? `f${i}` : sel ? 'ink' : '';
        return html`<g data-key="w-${c.id}" class="${f ? hue(f.task.who) : ''}"
          >${f ? tip(`tip-${key}f${i}`, 'who-tip') : ''}<path
            class="${c.type === 'network' ? 'dashed' : c.type === 'backup' ? 'dotted' : ''} ${sel ? 'on' : ''} ${f ? 'flow' : ''}"
            d="${p.d}"
            marker-end="url(#tip-${key}${k})"
            ${c.type === 'sync' ? html`marker-start="url(#tip-${key}${k})"` : ''}
          />${m && !loose ? html`<path class="hit" d="${p.d}" data-act="select-connection" data-arg="${c.id}" data-tip="${wordFor(LINKS, c.type)}, ${nameById(m, c.from)} to ${nameById(m, c.to)}" />` : ''}</g
        >`;
      })}
    </svg>
    ${items.map(({ o, b }) => {
      const held = carried?.id === o.id;
      return T(
        html`<span class="glyph">${icon(itemIcon(o))}</span
          ><span class="cut">${nameOf(o)}</span
          >${b.w > 230 && o.properties?.size_mb ? html`<span class="st">${size(o.properties.size_mb)}</span>` : ''}`,
        html`class="thing-in ${held ? 'held' : ''} ${busy.has(o.id) ? `sending ${hue(busy.get(o.id))}` : ''}
        ${from?.id === o.id ? 'from' : ''}" data-key="item-${o.id}" ${attr('data-carry', m && o.id)}
        ${on('digital-object', o.id)}
        style="--x:${n(held ? carried.px - cam.x : b.x)}px;--y:${n(held ? carried.py - cam.y : b.y)}px;width:${n(b.w)}px"
        ${attr('data-tip', m && b.w < 170 ? nameOf(o) : null)}`
      );
    })}
    ${stores.filter((s) => s.more.length && s.tall && s.rest.y + 28 <= s.r.y + s.r.h).map((s) => html`<span class="rest" data-key="more-${s.l.id}" style="--x:${n(s.rest.x)}px;--y:${n(s.rest.y)}px" data-tip="${s.more.map(nameOf).join(', ')}">${s.more.length === s.all.length ? plural(s.more.length, 'item') : `and ${s.more.length} more`}</span>`)}
    ${wires.filter((w) => w.f).map(({ p, f }) => html`<span class="carry" data-key="f-${f.id}" style="left:${n(p.x)}px;top:${n(p.y)}px" data-tip="${f.task.name}">${who(f.task.who)}</span>`)}`;
}
const list = (v) => (Array.isArray(v) ? v : []);
const spaceOf = (m) => ({
  digital_locations: m.digital.locations,
  digital_objects: m.digital.objects,
  connections: m.digital.connections,
  data_flows: list(m.sim.digital_space?.data_flows)
});
const nameById = (m, id) =>
  nameOf([...m.digital.locations, ...m.digital.objects].find((x) => x.id === id) || { id });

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
  const b = canvas.boundsOf(boxes.values());
  const px = rem();
  const k = 0.53 * px;
  return html`<span
    class="world"
    style="left:calc(50% - ${n((b.x + b.width / 2) * k)}px);top:calc(50% - ${n((b.y + b.height / 2) * k)}px)"
    >${drawing(space, { k, x: 0, y: 0 }, boxes)}</span
  >`;
}

export const tools = (m) =>
  html`${m.digital.locations.length + m.digital.objects.length > 1 ? btn('connect', 'Connect', { icon: 'connect', cls: 'opt', pressed: S.tool === 'connect', title: 'Choose two things to join' }) : ''}${btn('add-digital', 'Add storage', { icon: 'database', cls: m.digital.locations.length ? '' : 'line', menu: true })}${m.digital.locations.length ? btn('add-item', 'Add item', { icon: 'plus', cls: 'line' }) : ''}`;
export function digital(m, width, height) {
  const d = m.digital;
  if (!d.locations.length && !d.objects.length)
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
  const space = spaceOf(m);
  const boxes = new Map(d.locations.map((l) => [l.id, unitsOf(l)]));
  const stray = d.objects.filter((o) => !boxes.has(home(o)));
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
      commit: (l, key) =>
        edit(
          (sim) => {
            for (const [id, b] of l)
              Object.assign(E.item(sim, 'digital-location', id), {
                x: b.x,
                y: b.y,
                width: b.width,
                height: b.height
              });
          },
          { flash: true, key: key && `${key}-${l[0][0]}` }
        ),
      pick: () => {
        from = null;
        choose(null);
      },
      carry: (id, to) => {
        const o = d.objects.find((x) => x.id === id);
        if (home(o) === to) return;
        edit((sim) => E.put(E.item(sim, 'digital-object', id), 'properties.location_id', to), {
          flash: true
        });
        toast(`${nameOf(o)} is now kept in ${nameById(m, to)}.`);
      }
    }
  );
  if (S.tool !== 'connect') from = null;
  return html`<div class="canvas">
    ${lane ? outline(m, stray) : ''}
    <div
      class="floor ${S.tool === 'connect' ? 'drawing' : ''}"
      tabindex="0"
      role="group"
      aria-label="Digital storage and connections at ${label(m, S.t)}. Tab moves between them. Arrow keys move the one that is selected."
      style="${canvas.style(cam, 2)}"
    >
      <div class="world">
        ${drawing(space, cam, boxes, m)}${canvas.overlay(cam, S.sel?.kind === 'digital-location' ? [S.sel.id] : [], (b) => `${+b.width.toFixed(1)} × ${+b.height.toFixed(1)}`)}
      </div>
      ${S.tool === 'connect' ? html`<div class="hint-bar">${from ? `Now choose what ${nameById(m, from.id)} connects to.` : 'Choose where the connection starts.'} ${btn('tool', 'Cancel', { cls: 'link', arg: 'select' })}</div>` : stray.length && !lane ? html`<div class="hint-bar">${plural(stray.length, 'item')} not kept anywhere yet.</div>` : ''}${canvas.zoomer(cam, { unit: 16 })}
    </div>
  </div>`;
}
function outline(m, stray) {
  const d = m.digital;
  const item = (o) =>
    html`<button
      type="button"
      class="thing"
      data-key="o-${o.id}"
      data-act="select-digital-object"
      data-arg="${o.id}"
      ${picked('digital-object', o.id) ? html`aria-current="true"` : ''}
    >
      <span class="glyph">${icon(itemIcon(o))}</span><span class="cut">${nameOf(o)}</span>
    </button>`;
  return html`<nav class="outline" aria-label="Storage, items and connections">
    ${d.locations.map((l) => html`<button type="button" data-key="l-${l.id}" data-act="select-digital-location" data-arg="${l.id}" ${picked('digital-location', l.id) ? html`aria-current="true"` : ''}>${icon(storeIcon(l))}<span class="cut">${nameOf(l)}</span></button>${d.objects.filter((o) => home(o) === l.id).map(item)}`)}${
      stray.length
        ? html`<p class="nest-head">Not kept anywhere</p>
            ${stray.map(item)}`
        : ''
    }${
      d.connections.length
        ? html`<p class="nest-head">Connections</p>
            ${d.connections.map(
              (c) =>
                html`<button
                  type="button"
                  class="link-row"
                  data-key="c-${c.id}"
                  data-act="select-connection"
                  data-arg="${c.id}"
                  ${picked('connection', c.id) ? html`aria-current="true"` : ''}
                  title="${nameById(m, c.from)} to ${nameById(m, c.to)}"
                >
                  ${icon('connect')}<span
                    ><span class="cut">${nameById(m, c.from)}</span
                    ><small class="cut">to ${nameById(m, c.to)}</small></span
                  >
                </button>`
            )}`
        : ''
    }
  </nav>`;
}

/* ---------- Panels ---------- */
/* Storage is joined by its own connections and by those of what it keeps. */
const joined = (m, id) => {
  const own = new Set([id, ...m.digital.objects.filter((o) => home(o) === id).map((o) => o.id)]);
  return m.digital.connections
    .filter((c) => own.has(c.from) !== own.has(c.to) || c.from === id || c.to === id)
    .map((c) => ({ ...c, out: own.has(c.from), inner: own.has(c.from) ? c.from : c.to }));
};
const links = (m, id, kind) => {
  const all = joined(m, id);
  return html`<div class="sec">
    <h3>Connections${btn('connect-to', 'Connect', { cls: 'link', arg: kind, menu: true })}</h3>
    ${
      all.length
        ? html`<ul class="list">
            ${all.map((c) => {
              const other = c.out ? c.to : c.from;
              return html`<li>
                <button type="button" class="entry" data-act="select-connection" data-arg="${c.id}">
                  ${icon('connect')}<span
                    >${c.out ? 'To' : 'From'}
                    ${nameById(m, other)}${c.inner !== id ? html`<small>${c.out ? 'From' : 'To'} ${nameById(m, c.inner)}</small>` : ''}</span
                  ><span class="t">${wordFor(LINKS, c.type)}</span>
                </button>
              </li>`;
            })}
          </ul>`
        : html`<p class="soft">Not connected to anything.</p>`
    }
  </div>`;
};
export function location(m, s) {
  const l = m.digital.locations.find((x) => x.id === s.id);
  if (!l) return null;
  const holds = m.digital.objects.filter((o) => home(o) === l.id);
  const b = unitsOf(l);
  const machines = m.objects.filter(
    (o) => /equipment|service/.test(E.baseType(m.sim, o.type)) || o.id === l.physical_object_id
  );
  const num = (k, text) => field(text, input('box', String(b[k]), { arg: k, number: true }));
  return html`${head(nameOf(l), `${wordFor(STORES, storeType(l))}, ${plural(holds.length, 'item')}`)}
    <div class="side-body">
      <div class="sec form">
        ${field('Name', input('name', l.name || '', { max: 200 }))}
        <div class="two">
          ${field('Type', select('storage', withOwn(STORES, storeType(l)), storeType(l)))}${field('Capacity', input('number-field', l.capacity_gb ?? '', { arg: 'capacity_gb', number: true, unit: 'GB' }))}
        </div>
        ${field('Runs on', select('plain-field', [['', 'Nothing in particular'], ...machines.map((o) => [o.id, o.name || humanise(o.id)])], l.physical_object_id || '', { arg: 'physical_object_id' }), { hint: 'The equipment that holds this data.' })}
      </div>
      <div class="sec">
        <h3>Kept here${btn('add-item', 'Add', { cls: 'link' })}</h3>
        ${
          holds.length
            ? html`<ul class="list">
                ${holds.map(
                  (o) =>
                    html`<li>
                      <button type="button" class="entry" data-act="select-digital-object" data-arg="${o.id}">
                        <span class="glyph">${icon(itemIcon(o))}</span><span>${nameOf(o)}</span
                        ><span class="t">${o.properties?.size_mb ? size(o.properties.size_mb) : ''}</span>
                      </button>
                    </li>`
                )}
              </ul>`
            : html`<p class="soft">Nothing is kept here yet.</p>`
        }
      </div>
      ${links(m, l.id, 'digital-location')}
      <div class="sec form">
        <div class="four">
          ${num('x', 'Left')}${num('y', 'Top')}${num('width', 'Width')}${num('height', 'Height')}
        </div>
        ${idField(l.id)}
      </div>
    </div>`;
}
export function object(m, s) {
  const o = m.digital.objects.find((x) => x.id === s.id);
  if (!o) return null;
  const p = o.properties || {};
  const at = home(o);
  const known = new Set(['location_id', 'size_mb', 'permissions', 'encrypted']);
  const extra = Object.entries(p).filter(([k]) => !known.has(k));
  return html`${head(nameOf(o), `${wordFor(ITEMS, o.type)}${at ? ` in ${nameById(m, at)}` : ''}`)}
    <div class="side-body">
      <div class="sec form">
        ${field('Name', input('name', o.name || '', { max: 200 }))}
        <div class="two">
          ${field('Type', select('plain-field', withOwn(ITEMS, o.type), o.type, { arg: 'type' }))}${field('Size', input('number-field', p.size_mb ?? '', { arg: 'properties.size_mb', number: true, unit: 'MB' }))}
        </div>
        ${field('Kept in', select('plain-field', [['', 'Nowhere yet'], ...m.digital.locations.map((l) => [l.id, nameOf(l)])], at || '', { arg: 'properties.location_id' }))}${field('Permission', select('plain-field', withOwn(RIGHTS, p.permissions), p.permissions || '', { arg: 'properties.permissions' }))}${check('encrypted', 'Encrypted', p.encrypted === true)}
      </div>
      ${extra.length ? html`<div class="sec form">${extra.map(([k, v]) => field(humanise(k), input('any-field', v !== null && typeof v === 'object' ? JSON.stringify(v) : String(v), { arg: `properties.${k}` })))}</div>` : ''}${links(m, o.id, 'digital-object')}
      <div class="sec form">${idField(o.id)}</div>
    </div>`;
}
export function connection(m, s) {
  const c = m.digital.connections.find((x) => x.id === s.id);
  if (!c) return null;
  const p = c.properties || {};
  const ends = [
    ...m.digital.locations.map((l) => [l.id, nameOf(l)]),
    ...m.digital.objects.map((o) => [o.id, nameOf(o)])
  ];
  const flows = spaceOf(m).data_flows.filter((f) => f.source === c.from && f.destination === c.to);
  return html`${head('Connection', `${nameById(m, c.from)} to ${nameById(m, c.to)}`)}
    <div class="side-body">
      <div class="sec form">
        ${field('From', select('plain-field', ends, c.from, { arg: 'from' }))}${field('To', select('plain-field', ends, c.to, { arg: 'to' }))}
        <div class="acts">${btn('turn-round', 'Swap direction', { icon: 'refresh', cls: 'line' })}</div>
        <div class="two">
          ${field('Type', select('plain-field', withOwn(LINKS, c.type), c.type, { arg: 'type' }))}${field('Protocol', input('plain-field', p.protocol || '', { arg: 'properties.protocol', placeholder: 'For example HTTPS' }))}
        </div>
        <div class="two">
          ${field('Bandwidth', input('number-field', p.bandwidth_mbps ?? '', { arg: 'properties.bandwidth_mbps', number: true, unit: 'Mbps' }))}${field('Latency', input('number-field', p.latency_ms ?? '', { arg: 'properties.latency_ms', number: true, unit: 'ms' }))}
        </div>
      </div>
      <div class="sec">
        <h3>Used by tasks${m.tasks.length ? btn('add-flow', 'Add', { cls: 'link', menu: true }) : ''}</h3>
        ${
          flows.length
            ? html`<ul class="list">
                ${flows.map((f) => {
                  const t = m.taskById.get(f.task_id);
                  return html`<li class="with-end">
                    <button
                      type="button"
                      class="entry"
                      data-act="select-task"
                      data-arg="${f.task_id}"
                      ${t ? '' : html`disabled`}
                    >
                      ${who(t?.who)}<span>${t?.name || humanise(f.task_id || f.id)}</span
                      ><span class="t">${t?.ok ? label(m, t.start) : ''}</span></button
                    >${btn('drop-flow', '', { icon: 'x', cls: 'icon', label: `Stop showing data for ${t?.name || f.id}`, arg: f.id })}
                  </li>`;
                })}
              </ul>`
            : html`<p class="soft">Add a task, and data moves along this line while it runs.</p>`
        }
      </div>
      <div class="sec form">${idField(c.id)}</div>
    </div>`;
}

/* ---------- Actions ---------- */
function join(a, b) {
  if (a === b) return;
  const m = S.m;
  if (m.digital.connections.some((c) => c.from === a && c.to === b))
    return toast('Those two are already connected.');
  const id = edit((sim) => E.addConnection(sim, { from: a, to: b }), { flash: true });
  if (id) choose('connection', id);
}
const pickEnd = (kind) => (id) => {
  if (S.tool !== 'connect') return choose(kind, id);
  if (!from) {
    from = { kind, id };
    return render();
  }
  const a = from.id;
  from = null;
  S.tool = 'select';
  if (a === id) return render();
  join(a, id);
};
const add = (type, name) => {
  S.screen = 'model';
  S.view.model = 'digital';
  const id = edit((sim) => E.addDigitalLocation(sim, { name, storage: type }), { flash: true });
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
  const m = S.m;
  const at =
    S.sel?.kind === 'digital-location'
      ? S.sel.id
      : (S.sel?.kind === 'digital-object' && home(m.digital.objects.find((o) => o.id === S.sel.id))) ||
        m.digital.locations[0]?.id;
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
            m.digital.locations.map((l) => [l.id, nameOf(l)]),
            at,
            { name: 'location' }
          )
        )}
      </div>`,
    foot: html`${btn('dismiss', 'Cancel', { cls: 'line' })}${btn(null, 'Add item', { cls: 'main', type: 'submit' })}`,
    submit: (data, d) => {
      const name = String(data.get('name')).trim();
      if (!name) {
        d.error('Give the item a name.');
        return false;
      }
      const id = edit(
        (sim) => E.addDigitalObject(sim, { name, type: data.get('type'), location: data.get('location') }),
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
    S.tool = S.tool === 'connect' ? 'select' : 'connect';
    render();
  },
  'add-digital': (_, e) => {
    const anchor = e?.isConnected && e !== document.body ? e : { x: innerWidth / 2 - 110, y: 90 };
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
        for (const k in space) have[k] = [...list(have[k]), ...structuredClone(space[k])];
      },
      { flash: true }
    );
    choose('digital-location', space.digital_locations[0].id);
  },
  'connect-to': (_, e) => {
    const m = S.m;
    const id = S.sel.id;
    const have = joined(m, id).map((c) => (c.from === id ? c.to : c.from));
    menu(
      e,
      [
        ...m.digital.locations.map((x) => [x, storeIcon(x)]),
        ...m.digital.objects.map((x) => [x, itemIcon(x)])
      ]
        .filter(([x]) => x.id !== id && !have.includes(x.id))
        .map(([x, ic]) => ({ text: nameOf(x), icon: ic, run: () => join(id, x.id) })),
      { label: 'Connect to' }
    );
  },
  'turn-round': () =>
    edit(
      (sim) => {
        const c = E.item(sim, 'connection', S.sel.id);
        [c.from, c.to] = [c.to, c.from];
      },
      { flash: true }
    ),
  'add-flow': (_, e) => {
    const m = S.m;
    const c = m.digital.connections.find((x) => x.id === S.sel.id);
    menu(
      e,
      m.tasks
        .filter((t) => !t.made)
        .map((t) => ({
          text: t.name,
          icon: 'task',
          key: t.ok ? label(m, t.start) : '',
          run: () =>
            edit(
              (sim) => {
                const l = E.digitalOf(sim, 'data_flows');
                l.push({
                  id: unique(
                    `${t.id}_data`,
                    l.map((x) => x?.id)
                  ),
                  source: c.from,
                  destination: c.to,
                  task_id: t.id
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
        const l = E.digitalOf(sim, 'data_flows');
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
  storage: (v) =>
    edit(
      (sim) => {
        const l = E.item(sim, 'digital-location', S.sel.id);
        l.storage_type = v;
        if (!l.type || STORES.some((s) => s[0] === l.type)) l.type = v;
      },
      { flash: true }
    ),
  'plain-field': (v, el) => set(el.dataset.arg, v.trim()),
  'any-field': (v, el) => set(el.dataset.arg, typed(v)),
  encrypted: (yes) => set('properties.encrypted', yes || undefined),
  'number-field': (v, el) => {
    if (v.trim() !== '' && !(Number(v) >= 0)) return refuse('Enter a number, 0 or more.');
    set(el.dataset.arg, v.trim() === '' ? undefined : +v);
  },
  box: (v, el) => {
    const k = el.dataset.arg;
    const x = Number(v);
    if (v.trim() === '' || !Number.isFinite(x) || (/width|height/.test(k) && x <= 0))
      return refuse(/width|height/.test(k) ? 'Enter a size above 0.' : 'Enter a number.');
    edit(
      (sim) => {
        const l = E.item(sim, 'digital-location', S.sel.id);
        Object.assign(l, unitsOf(l), { [k]: x });
      },
      { flash: true }
    );
  }
};
