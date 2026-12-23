/* The inspector for a location. */
import { layers, nameOf, layerOf, plan, sized, setShape } from './physical.js';
import { studio, edit, render } from '../session.js';
import { exists, whereIs, label, value, ppu } from '../model.js';
import { field, input, select, group, icon, btn, check } from '../ui.js';
import { html } from '../html.js';
import { head, idField } from './panel-parts.js';
import { symbol, plural, showAs } from '../format.js';
import { performerMark, glyph } from '../parts.js';
import * as edits from '../edit.js';
import { menu, toast } from '../layers.js';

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
  return html`${head(
      html`${symbol(location.emoji) ? `${symbol(location.emoji)}\u2002` : ''}${nameOf(location)}`,
      `Location, ${plural(here.length, 'object')} at ${label(model, time)}`
    )}
    <div class="side-body">
      <div class="sec form">
        <div class="with-start">
          ${field('Icon', input('emoji', location.emoji || '', { max: 8, label: 'Icon, one emoji' }))}${field(
            'Name',
            input('name', location.name || '', { max: 200 })
          )}
        </div>
        <div class="two">${size('x', 'From the left')}${size('y', 'From the top')}</div>
        <div class="two">${size('width', 'Width')}${size('height', 'Depth')}</div>
        <div class="two">
          ${field(
            'Inside',
            select(
              'inside',
              [['', 'Nothing'], ...others.map((x) => [x.id, nameOf(x)])],
              location.parentId || ''
            )
          )}${field(
            'Floor',
            input('floor', layerOf(location) === 'ground' && !location.layer ? '' : layerOf(location), {
              placeholder: 'Ground',
              list: 'floors'
            })
          )}
        </div>
        <datalist id="floors">${floors.map((f) => html`<option value="${f}"></option>`)}</datalist>
        ${group(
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
                    cls: linked.length ? 'icon' : 'line',
                    label: linked.length ? 'Connect another place' : null,
                    menu: true
                  })
                : ''
            }
          </div>`,
          { hint: linked.length ? '' : 'A door or a path people use.' }
        )}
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
                        ${
                          model.performers.some((performer) => performer.id === object.id)
                            ? performerMark(model.performers.find((performer) => performer.id === object.id))
                            : glyph(object)
                        }<span>${model.nameOf(object.id)}</span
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
        ${check('stairs', 'A way between floors', location.isTransition === true, {
          hint: 'Stairs, a lift or a ramp.'
        })}${
          location.isTransition
            ? field(
                'Floors it joins',
                input('joins', (location.transitionLayers || []).join(', '), { placeholder: 'ground, first' })
              )
            : ''
        }${idField(location.id)}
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
