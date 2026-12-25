/* Where the things in a location are drawn. */
import { remPixels, textWidth, token, picked, performerMark, glyph } from '../parts.js';
import { artFor } from '../pictures.js';
import { value } from '../model.js';
import { clamp, show } from '../format.js';
import { html, attr } from '../html.js';

/* ---------- Things in a place ----------
   Pictures from State Libraries come first and largest. The rest get a name each while there is a line for it, then a mark. */
export function arrange(model, list, space, slots, time, carried) {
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
  const regular = token('--regular');
  const nameWidth = (object) => textWidth(model.nameOf(object.id), 12 * px, regular);
  const pad = 6;
  const innerWidth = space.w - pad * 2;
  const fullHeight = space.h - pad * 2;
  const arty = sorted.filter((o) => look.get(o.id));
  const side = Math.min(76 * px, fullHeight - (list.length > 1 ? 30 * px : 0));
  const text = Math.max(0, ...arty.map((o) => nameWidth(o))) + 20 * px;
  const cell = innerWidth >= side + 84 * px ? Math.min(side + text, innerWidth) : side + 6;
  const big = side >= 40 * px ? arty.slice(0, Math.floor(innerWidth / Math.min(cell, innerWidth))) : [];
  const top = big.length ? side + 6 * px : 0;
  const innerHeight = fullHeight - top;
  const order = sorted.filter((o) => !big.includes(o));
  const tight = Math.ceil(order.length) * ROW * px > innerHeight;
  const row = (tight ? 20 : ROW) * px;
  const words = (object) => {
    const quantity = value(model, object.id, 'quantity', time) ?? object.properties?.quantity;
    const state = value(model, object.id, 'state', time) ?? object.properties?.state;
    return typeof quantity === 'number'
      ? `${show(quantity)}${object.properties?.unit ? ` ${object.properties.unit}` : ''}`
      : state === undefined
        ? ''
        : show(state);
  };
  const long = Math.max(0, ...order.map((o) => nameWidth(o))) + 44 * px;
  const lines = Math.max(0, Math.floor(innerHeight / row));
  /* A value beside each name comes before a second column of names. */
  const said = Math.max(0, ...order.map((o) => textWidth(words(o), 12 * px))) + 2 * px;
  const whole = long + clamp(said, 40 * px, 110 * px);
  const wide = Math.floor(innerWidth / whole);
  const state = wide > 0 && Math.ceil(order.length / wide) <= lines;
  const cols = state ? wide : Math.max(1, Math.floor(innerWidth / Math.max(long, 118 * px)));
  const named = innerWidth >= 96 * px && Math.ceil(order.length / cols) <= lines;
  /* A value stays near its name, however wide the room is. */
  const cellWidth = Math.min(innerWidth / cols, state ? whole + 32 * px : Infinity);
  const says = (object) =>
    state || (cols === 1 && nameWidth(object) + textWidth(words(object), 12 * px) + 45 * px <= cellWidth);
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
        ${attr(
          'data-tip',
          kind === 'tiny' || kind === 'big bare' || (!height && !says(object))
            ? `${name}${now ? `, ${now}` : ''}`
            : null
        )}
      >
        ${
          art
            ? html`<span class="glyph"><img src="${art}" alt="" /></span>`
            : performer
              ? performerMark(performer)
              : glyph(object)
        }${
          kind === 'tiny' || kind === 'big bare'
            ? ''
            : html`<span class="cut"
                  >${name}${height && now ? html`<small class="cut">${now}</small>` : ''}</span
                >${
                  now && !height && says(object)
                    ? html`<span class="st cut ${changed ? 'changed' : ''}">${now}</span>`
                    : ''
                }`
        }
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
        style="--x:${(space.x + pad + (fits % across) * ROW * px).toFixed(1)}px;--y:${(
          space.y +
          top0 +
          (line + Math.floor(fits / across)) * row
        ).toFixed(1)}px"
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
const ROW = 24;
