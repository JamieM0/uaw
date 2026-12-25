/* Draws digital locations, the items in them and the connections between them. */
import { remPixels, picked, performerClass, performerMark } from '../parts.js';
import * as canvas from '../canvas.js';
import {
  home,
  list,
  storeIcon,
  nameOf,
  size,
  wordFor,
  STORES,
  storeType,
  LINKS,
  nameById,
  itemIcon
} from './digital-kinds.js';
import { html, raw, attr } from '../html.js';
import { studio } from '../session.js';
import { status } from '../model.js';
import { icon } from '../ui.js';
import { plural } from '../format.js';
import { wires } from '../wires.js';

/* The end chosen first, while two things are being joined. */
export const joining = { from: null };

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
  const at = new Map(stores.map((s) => [s.location.id, { card: s.rect }]));
  const items = [];
  for (const store of stores) {
    const { rect, location } = store;
    const cap = location.capacity_gb > 0 && rect.h > 118 ? 32 : 8;
    const tall = rect.h > 44;
    const rows = tall ? Math.max(0, Math.floor((rect.h - HEAD * px - cap) / (ROW * px))) : 0;
    const fits = store.all.length <= rows ? store.all.length : Math.max(0, rows - 1);
    store.cap = cap > 8;
    store.tall = tall;
    store.more = store.all.slice(fits);
    store.all.forEach((item, index) => {
      if (index >= fits) return at.set(item.id, { card: rect, row: { y: rect.y + rect.h - 26, h: 20 } });
      const b = { x: rect.x + 6, y: rect.y + HEAD * px + 4 + index * ROW * px, w: rect.w - 12, h: ROW * px };
      at.set(item.id, { card: rect, row: { y: b.y, h: b.h } });
      items.push({ item, box: b });
    });
    store.rest = { x: rect.x + 6, y: rect.y + HEAD * px + 4 + fits * ROW * px };
  }
  return { stores, items, at };
}
export const fixed = (value) => value.toFixed(1);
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
export function drawing(space, cam, boxes, model) {
  const { stores, items, at } = layout(space, cam, boxes);
  const time = studio.time;
  const live = model
    ? list(space.data_flows)
        .map((f) => ({ ...f, task: model.taskById.get(f.task_id) }))
        .filter((f) => f.task && status(f.task, time) === 'active')
    : [];
  const carried = model && canvas.carrying();
  const tag = model ? 'button' : 'span';
  const on = (kind, id) =>
    model
      ? html`type="button" data-act="select-${kind}" data-arg="${id}"
        aria-pressed="${String(picked(kind, id))}"`
      : '';
  const flow = (c) => live.find((f) => f.source === c.from && f.destination === c.to);
  const lines = space.connections
    .filter((connection) => at.has(connection.from) && at.has(connection.to))
    .map((connection) => ({ connection, flow: flow(connection), from: connection.from, to: connection.to }));
  for (const flow of live)
    if (!lines.some((line) => line.flow === flow) && at.has(flow.source) && at.has(flow.destination))
      lines.push({
        connection: { id: flow.id, type: 'data_flow' },
        flow,
        from: flow.source,
        to: flow.destination,
        loose: true
      });
  const routes = wires(
    stores.map((store) => store.rect),
    lines.map(({ connection, from, to }) => ({
      id: connection.id,
      from: at.get(from),
      to: at.get(to),
      both: connection.type === 'sync'
    }))
  );
  for (const line of lines) line.path = routes.get(line.connection.id);
  const busy = new Map(
    lines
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
          >${
            cap
              ? html`<span class="cap"
                  ><span
                    >${
                      used
                        ? `${size(used)} of ${size(location.capacity_gb * 1000)}`
                        : `${size(location.capacity_gb * 1000)}, empty`
                    }</span
                  ><i style="--full:${Math.min(100, used / (location.capacity_gb * 10)).toFixed(1)}"></i
                ></span>`
              : ''
          }`,
        html`class="store ${tall ? '' : 'low'} ${carried?.over === location.id ? 'drop' : ''}
        ${joining.from?.id === location.id ? 'from' : ''}" data-key="store-${location.id}"
        ${attr('data-box', model && location.id)} ${on('digital-location', location.id)}
        style="${canvas.placeStyle(cam, box)}"
        ${
          model
            ? html`aria-label="${nameOf(location)}, ${wordFor(STORES, storeType(location)).toLowerCase()},
              ${plural(all.length, 'item')}"`
            : ''
        }`
      );
    })}
    <svg class="wires" ${model ? '' : html`aria-hidden="true"`}>
      <defs>${['', 'ink'].map((marker) => tip(`tip-${key}${marker}`, marker))}</defs>
      ${lines.map(({ connection, path, flow, loose }, index) => {
        const sel = model && picked('connection', connection.id);
        const marker = flow ? `f${index}` : sel ? 'ink' : '';
        return html`<g
          data-key="w-${connection.id}"
          class="${flow ? performerClass(flow.task.performer) : ''}"
          >${flow ? tip(`tip-${key}f${index}`, 'who-tip') : ''}<path
            class="${
              connection.type === 'network' ? 'dashed' : connection.type === 'backup' ? 'dotted' : ''
            } ${sel ? 'on' : ''} ${flow ? 'flow' : ''}"
            d="${path.d}"
            marker-end="url(#tip-${key}${marker})"
            ${connection.type === 'sync' ? html`marker-start="url(#tip-${key}${marker})"` : ''}
          />${
            model && !loose
              ? html`<path
                  class="hit"
                  d="${path.d}"
                  data-act="select-connection"
                  data-arg="${connection.id}"
                  data-tip="${wordFor(LINKS, connection.type)}, ${nameById(model, connection.from)} to ${nameById(model, connection.to)}"
                />`
              : ''
          }</g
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
        ${joining.from?.id === item.id ? 'from' : ''}" data-key="item-${item.id}"
        ${attr('data-carry', model && item.id)} ${on('digital-object', item.id)}
        style="--x:${fixed(held ? carried.px - cam.x : box.x)}px;--y:${fixed(held ? carried.py - cam.y : box.y)}px;width:${fixed(box.w)}px"
        ${attr('data-tip', model && box.w < 170 ? nameOf(item) : null)}`
      );
    })}
    ${stores
      .filter((s) => s.more.length && s.tall && s.rest.y + 28 <= s.rect.y + s.rect.h)
      .map(
        (store) =>
          html`<span
            class="rest"
            data-key="more-${store.location.id}"
            style="--x:${fixed(store.rest.x)}px;--y:${fixed(store.rest.y)}px"
            data-tip="${store.more.map(nameOf).join(', ')}"
            >${
              store.more.length === store.all.length
                ? plural(store.more.length, 'item')
                : `and ${store.more.length} more`
            }</span
          >`
      )}
    ${lines
      .filter((wire) => wire.flow)
      .map(
        ({ path: p, flow: f }) =>
          html`<span
            class="carry"
            data-key="f-${f.id}"
            style="left:${fixed(p.x)}px;top:${fixed(p.y)}px"
            data-tip="${f.task.name}"
            >${performerMark(f.task.performer)}</span
          >`
      )}`;
}
