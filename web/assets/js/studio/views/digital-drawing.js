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
  const at = new Map(stores.map((s) => [s.location.id, s.rect]));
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
export function drawing(space, cam, boxes, model, keys = new Map()) {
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
        html`<span class="top"
            >${icon(storeIcon(location))}${
              keys.has(location.id)
                ? html`<i class="numeral">${keys.get(location.id)}</i>`
                : html`<b class="cut">${nameOf(location)}</b>`
            }</span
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
      ${wires.map(({ connection, path, flow, loose }, index) => {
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
    ${wires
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
