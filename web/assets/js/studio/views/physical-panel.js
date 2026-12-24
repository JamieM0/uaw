/* The inspector for a location. */
import { layers, nameOf, layerOf, plan, sized, setShape } from './physical.js';
import { studio, edit } from '../session.js';
import { exists, whereIs, label, value, ppu } from '../model.js';
import { field, input, select, group, icon, btn, check } from '../ui.js';
import { html } from '../html.js';
import { head, idField, nameField, pair, props, refuse, section } from './panel-parts.js';
import { symbol, plural, showAs } from '../format.js';
import { performerMark, glyph } from '../parts.js';
import * as edits from '../edit.js';
import { menu } from '../layers.js';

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
  const size = (key, text, pre) =>
    input('shape', shape[key] == null ? '' : num2(shape[key] / scale), {
      arg: key,
      number: true,
      unit: 'm',
      pre,
      label: text
    });
  const work = model.tasks.filter((task) => task.location === location.id);
  const joining = group(
    'Connected to',
    html`<div class="tokens">
      ${linked.map(
        (id) =>
          html`<span class="token"
            ><span class="cut">${model.place(id)}</span
            ><button
              type="button"
              data-act="unjoin"
              data-arg="${id}"
              aria-label="Disconnect ${model.place(id)}"
            >
              ${icon('x')}
            </button></span
          >`
      )}${
        model.locations.length > 1
          ? btn('join-place', linked.length ? '' : 'Connect a place', {
              icon: 'plus',
              cls: linked.length ? 'icon' : 'quiet',
              label: linked.length ? 'Connect another place' : null,
              menu: true
            })
          : ''
      }
    </div>`,
    { tip: 'A door or a path people use.' }
  );
  return html`${head(
      html`${symbol(location.emoji) ? `${symbol(location.emoji)}\u2002` : ''}${nameOf(location)}`,
      `Location, ${plural(here.length, 'object')} at ${label(model, time)}`
    )}
    <div class="side-body">
      ${section(
        'place-about',
        'Properties',
        html`${props(
            nameField(location.emoji, location.name),
            idField(location.id),
            pair('Position', size('x', 'From the left', 'X'), size('y', 'From the top', 'Y')),
            pair('Size', size('width', 'Width', 'W'), size('height', 'Depth', 'D')),
            pair('Height', size('depth', 'Height', 'H'), size('elevation', 'Above the floor', 'Up')),
            field(
              'Inside',
              select(
                'inside',
                [['', 'Nothing'], ...others.map((x) => [x.id, nameOf(x)])],
                location.parentId || ''
              )
            ),
            field(
              'Floor',
              input('floor', layerOf(location) === 'ground' && !location.layer ? '' : layerOf(location), {
                placeholder: 'Ground',
                list: 'floors'
              })
            ),
            joining,
            check('stairs', 'A way between floors', location.isTransition === true, {
              tip: 'Stairs, a lift or a ramp.'
            }),
            location.isTransition
              ? field(
                  'Joins',
                  input('joins', (location.transitionLayers || []).join(', '), {
                    placeholder: 'ground, first'
                  }),
                  { tip: 'The floors it joins.' }
                )
              : ''
          )} <datalist id="floors">${floors.map((f) => html`<option value="${f}"></option>`)}</datalist>`
      )}
      ${section(
        'place-here',
        `Here at ${label(model, time)}`,
        here.length
          ? html`<ul class="list">
              ${here.map(
                (object) =>
                  html`<li>
                    <button type="button" class="entry" data-act="select-object" data-arg="${object.id}">
                      ${
                        model.performers.some((performer) => performer.id === object.id)
                          ? performerMark(model.performers.find((performer) => performer.id === object.id))
                          : glyph(object)
                      }<span class="cut">${model.nameOf(object.id)}</span
                      ><span class="t"
                        >${showAs('state', value(model, object.id, 'state', time) ?? object.properties?.state ?? '')}</span
                      >
                    </button>
                  </li>`
              )}
            </ul>`
          : html`<p class="soft">Nothing is here at this moment.</p>`,
        btn('add-object', 'Add', { cls: 'link', label: 'Add an object here' })
      )}
      ${
        work.length
          ? section(
              'place-work',
              'Work done here',
              html`<ul class="list">
                ${work.slice(0, 40).map(
                  (task) =>
                    html`<li>
                      <button type="button" class="entry" data-act="select-task" data-arg="${task.id}">
                        ${performerMark(task.performer)}<span class="cut">${task.name}</span
                        ><span class="t">${task.scheduled ? label(model, task.start) : ''}</span>
                      </button>
                    </li>`
                )}
              </ul>`,
              html`<span>${plural(work.length, 'task')}</span>`
            )
          : ''
      }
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
  'join-place': (_, el) => {
    const model = studio.model;
    const id = studio.selection.id;
    const have = model.locations.find((location) => location.id === id).connectedLocations || [];
    menu(
      el,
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
    const empty = value.trim() === '';
    /* A height is optional. The two sides of the floor are not. */
    if (side === 'elevation' || /^[xy]$/.test(side)) {
      if (!Number.isFinite(number)) return refuse('Enter a number, in metres.');
    } else if (!(number > 0) && !(empty && side === 'depth'))
      return refuse('Enter a size above 0, in metres.');
    on((l) => {
      if (!sized(l)) setShape(l, box);
      edits.setAt(l, ['shape', side], empty ? undefined : Math.round(number * scale * 1000) / 1000);
    });
  }
};
