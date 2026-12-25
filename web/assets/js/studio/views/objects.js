/* Objects: people, equipment, materials and everything else the work touches. */
import { btn, icon, select, empty, field, group, input } from '../ui.js';
import { editable, studio, edit, select as choose } from '../session.js';
import { label, SEPARATOR, value, whereIs } from '../model.js';
import {
  glyph,
  objectRun,
  picked,
  performerMark,
  remPixels,
  shownAs,
  spanHead,
  textWidth,
  token
} from '../parts.js';
import { domain } from '../time-axis.js';
import { TYPE_GROUP, TYPES, addObject, defineType, typesOf } from '../edit.js';
import { humanise, plural, prop, show, showAs } from '../format.js';
import { findBox } from './process.js';
import { html, patch, $ } from '../html.js';
import { dialog } from '../layers.js';
import { thingStarts } from './starting-points.js';
import { idFrom, idLine, watchId, watchLine, withId } from './naming.js';
import { aboutObject, faceField, faceIn } from './emoji-picker.js';

const groupName = (model, type) =>
  TYPE_GROUP[type] || model.sim.type_definitions?.[type]?.name || humanise(type);
/* ---------- What a thing is now ----------
   One column, right beside the name: the amount with its unit, then the state. A thing with neither shows
   the property that changes most, or else its first one, by name. */
const plain = (value) => value !== undefined && value !== null && typeof value !== 'object' && value !== '';
const main = (model, object) => {
  const own = Object.keys(object.properties || {}).filter(
    (key) => key !== 'unit' && plain(object.properties[key])
  );
  const moves = (key) => model.series.get(object.id + SEPARATOR + key)?.points.length || 0;
  return own.sort((a, b) => moves(b) - moves(a))[0];
};
function present(model, object, time) {
  const read = (key) => value(model, object.id, key, time) ?? object.properties?.[key];
  const [amount, state, unit] = [read('quantity'), read('state'), read('unit')];
  const now = {
    amount: plain(amount) ? show(amount) : '',
    unit: plain(amount) && plain(unit) ? show(unit) : '',
    state: plain(state) ? show(state) : ''
  };
  const other = !now.amount && !now.state && main(model, object);
  return other ? { ...now, name: prop(other).name, state: showAs(other, read(other)) } : now;
}
/* The widths of the columns, from everything they will hold during the run. So the values stand right beside
   the names, and nothing moves during playback or when the list is filtered. */
const sizes = new WeakMap();
function sizesOf(model) {
  let out = sizes.get(model);
  if (out) return out;
  const px = remPixels();
  const strong = token('--strong');
  const widest = (texts, weight) =>
    Math.max(
      0,
      ...[...new Set(texts)]
        .sort((a, b) => b.length - a.length)
        .slice(0, 40)
        .map((text) => textWidth(text, 0.8125 * px, weight))
    );
  const over = (object, key) => [
    object.properties?.[key],
    ...(model.series.get(object.id + SEPARATOR + key)?.points || []).map((point) => point.value)
  ];
  const amounts = {};
  const units = {};
  let now = 0;
  for (const type of new Set(model.objects.map((object) => object.type))) {
    const mine = model.objects.filter((object) => object.type === type);
    const all = (key) => mine.flatMap((object) => over(object, key).filter(plain).map(show));
    amounts[type] = Math.ceil(widest(all('quantity'), strong));
    units[type] = amounts[type] && Math.ceil(widest(all('unit')));
    const others = mine.map((object) => present(model, object, studio.time)).filter((one) => one.name);
    now = Math.max(
      now,
      widest(all('state'), strong) +
        (amounts[type] && amounts[type] + px * 0.75) +
        (units[type] && units[type] + px * 0.25),
      widest(others.map((one) => `${one.name} ${one.state}`)) + px * 0.5
    );
  }
  const places = model.locations.map((location) => model.place(location.id));
  const names = model.objects.map((object) => object.name || humanise(object.id));
  out = {
    amounts,
    units,
    /* The icon and the space around it come before the name. */
    name: Math.ceil(widest(names, strong) + px * 3.5),
    now: Math.ceil(Math.max(now, textWidth(`At ${label(model, model.end)}`, 0.8125 * px)) + px * 1.75),
    place: Math.ceil(widest(places) + px * 1.75),
    history: model.objects.some(
      (object) =>
        model.everyone.some((performer) => performer.id === object.id && performer.tasks.length) ||
        ['state', 'quantity'].some((key) => over(object, key).length > 2)
    )
  };
  /* A face that is still on its way has other widths. */
  if (document.fonts?.status !== 'loading') sizes.set(model, out);
  return out;
}
/* The same as text, for a list with less room. */
export function nowText(model, object, time) {
  const { amount, unit, state, name } = present(model, object, time);
  return amount ? `${amount} ${unit}`.trim() : `${name || ''} ${state}`.trim();
}
const nowCell = ({ amount, unit, state, name }) =>
  html`<div class="is-now" title="${[name, amount, unit, state].filter(Boolean).join(' ')}">
    ${amount ? html`<b class="amount">${amount}</b><span class="of">${unit}</span>` : ''}${
      name ? html`<span class="soft">${name}</span>` : ''
    }${state ? (amount ? html`<span class="cut">${state}</span>` : html`<b class="cut">${state}</b>`) : ''}
  </div>`;

export const tools = (model) => {
  const types = [...new Set(model.objects.map((object) => object.type))];
  return html`${findBox('objects', 'an object')}${
    types.length > 1
      ? select(
          'filter',
          [['', 'All types'], ...types.map((t) => [t, groupName(model, t)])],
          studio.typeFilter.objects,
          { arg: 'objects', label: 'Type' }
        )
      : ''
  }${btn('add-object', 'Add object', { icon: 'plus', cls: 'line' })}`;
};
export function objects(model) {
  if (!model.objects.length)
    return html`<div class="work">
      ${empty(
        'Who and what is involved?',
        'The people who do the work, the equipment they use, and the materials that go in and come out. Each keeps a state or a quantity that tasks can change.',
        btn('add-object', 'Add something else', { icon: 'plus', cls: 'line' }),
        thingStarts()
      )}
    </div>`;
  const query = studio.search.objects.trim().toLowerCase();
  const list = model.objects.filter(
    (object) =>
      (!query ||
        `${object.name} ${object.id} ${object.type} ${model.place(object.location || '')}`
          .toLowerCase()
          .includes(query)) &&
      (!studio.typeFilter.objects || object.type === studio.typeFilter.objects)
  );
  const time = studio.time;
  if (!list.length)
    return html`<div class="work">
      ${empty(
        'No objects match',
        `Nothing here is called “${studio.search.objects.trim()}”.`,
        btn('clear-find', 'Show all objects', { cls: 'line', arg: 'objects' })
      )}
    </div>`;
  const quoted = new Map(
    model.objects.map((object) => [
      object.id,
      new RegExp(`['"\`]${object.id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}['"\`]`)
    ])
  );
  const used = (object) =>
    model.tasks.filter(
      (task) =>
        task.performerId === object.id ||
        task.reservations.some((reservation) => reservation.resource === object.id) ||
        (task.source && quoted.get(object.id).test(task.source.text))
    ).length;
  const order = Object.keys(TYPE_GROUP);
  const rank = (type) => (order.indexOf(type) + 99) % 99;
  const groups = [...new Set(list.map((o) => o.type))].sort((a, b) => rank(a) - rank(b));
  const changes = new Map();
  for (const event of model.events) changes.set(event.object, (changes.get(event.object) || 0) + 1);
  const slot = new Map(model.everyone.map((performer) => [performer.id, performer]));
  const size = sizesOf(model);
  return html`<div class="work">
    <table
      class="table things"
      data-axis="${domain(model).join()}"
      style="--name:${size.name}px;--is:${size.now}px;--place:${size.place}px"
    >
      <caption class="sr">
        Objects, with what each one is at ${label(model, time)}
      </caption>
      <colgroup>
        <col class="c-name" />
        <col class="c-now" />
        ${size.history ? html`<col />` : ''}
        <col class="c-place d3" />
        <col class="c-short d2" />
        <col ${size.history ? html`class="c-short"` : ''} />
      </colgroup>
      <thead>
        <tr>
          <th scope="col">Object</th>
          <th scope="col">At ${label(model, time)}</th>
          ${size.history ? html`<th scope="col">${spanHead(model, 'Over the run')}</th>` : ''}
          <th scope="col" class="d3">Location</th>
          <th scope="col" class="d2">Changes</th>
          <th scope="col">Used by</th>
        </tr>
      </thead>
      ${groups.map((group) => {
        const mine = list.filter((o) => o.type === group);
        return html`<tbody
          data-key="${group}"
          style="--amount:${size.amounts[group]}px;--of:${size.units[group]}px"
        >
          <tr class="group">
            <th scope="rowgroup" colspan="${size.history ? 3 : 2}">
              ${groupName(model, group)} <span>${mine.length}</span>
            </th>
            <td class="d3"></td>
            <td class="d2"></td>
            <td></td>
          </tr>
          ${mine.map((object) => {
            const at = whereIs(model, object.id, time);
            const jobs = used(object);
            const performer = slot.get(object.id);
            return html`<tr data-key="${object.id}" aria-selected="${String(picked('object', object.id))}">
              <td>
                <button type="button" class="rowlink" data-act="select-object" data-arg="${object.id}">
                  ${performer ? performerMark(performer) : glyph(object)}<span
                    class="cut"
                    title="${object.name || object.id}"
                    >${object.name || humanise(object.id)}</span
                  >
                </button>
              </td>
              <td>${nowCell(present(model, object, time))}</td>
              ${size.history ? html`<td class="tight">${objectRun(model, object, performer)}</td>` : ''}
              <td class="d3 soft">${at ? model.place(at) : ''}</td>
              <td class="d2 soft">${changes.get(object.id) || ''}</td>
              <td class="soft">${jobs ? plural(jobs, 'task') : ''}</td>
            </tr>`;
          })}
        </tbody>`;
      })}
    </table>
    <button type="button" class="addrow" data-act="add-object">${icon('plus')}Add object</button>
  </div>`;
}
function newObject(type, at) {
  const model = studio.model;
  if (!model || !editable()) return;
  const types = typesOf(model.sim, studio.project.settings);
  const handle = dialog({
    title: 'New object',
    body: html`${withId(
      group(
        'Name',
        faceField(
          input(null, '', {
            name: 'name',
            focus: true,
            label: 'Name',
            placeholder:
              type === 'actor'
                ? 'For example, Baker'
                : type
                  ? 'For example, Oven'
                  : 'For example, Baker or Oven',
            max: 120
          })
        )
      )
    )}${group('Type', typeList(types, type))}${field(
      'Location',
      select(
        null,
        [
          ['', 'Nowhere in particular'],
          ...model.locations.map((location) => [location.id, location.name || humanise(location.id)])
        ],
        at || (studio.selection?.kind === 'location' && studio.selection.id) || '',
        { name: 'location' }
      )
    )}`,
    foot: html`<span class="start">${btn('define', 'Define a type')}</span
      >${btn('dismiss', 'Cancel', { cls: 'line' })}${btn(null, 'Add object', { cls: 'main', type: 'submit' })}`,
    on: { define: () => newType(handle) },
    ready: (layer) => {
      watchId(layer.form, 'object');
      faceIn(layer, ({ elements }) =>
        aboutObject(studio.model.sim, {
          name: elements.name.value,
          type: elements.type.value,
          place: elements.location.value && elements.location.selectedOptions[0].text
        })
      );
    },
    submit: (data, handle) => {
      const name = String(data.get('name')).trim();
      if (!name) return handle.wrong('name', 'Give the object a name.');
      const { id: own, error } = idFrom(data, 'object');
      if (error) return handle.wrong('own-id', error);
      if (!data.get('type')) return handle.wrong('type', `Choose what ${name} is.`);
      const id = edit(
        (sim) =>
          addObject(
            sim,
            {
              id: own,
              name,
              type: data.get('type'),
              location: data.get('location'),
              emoji: data.get('emoji')
            },
            studio.project.settings
          ),
        { flash: true }
      );
      if (id) {
        choose('object', id, {
          inspect: 'start',
          stay: studio.screen === 'model' && studio.view.model === 'physical'
        });
        handle.from = shownAs('object', id);
      }
      return true;
    }
  });
}
const typeList = (types, on) =>
  html`<div class="choice lines" data-types>
    ${types.map(
      ([id, name, hint]) =>
        html`<label
          ><input type="radio" name="type" value="${id}" ${id === on ? html`checked` : ''} /><span
            >${name}</span
          ><small class="cut" title="${hint}">${hint}</small></label
        >`
    )}
  </div>`;
function newType(parent) {
  const line = (index) =>
    html`<div class="two">
      ${input(null, '', {
        name: `p${index}`,
        label: `Property ${index + 1}`,
        placeholder: 'Property, such as Temperature'
      })}${select(
        null,
        [
          ['number', 'Number'],
          ['string', 'Text'],
          ['boolean', 'Yes or no']
        ],
        'number',
        { name: `t${index}`, label: `Type of property ${index + 1}` }
      )}
    </div>`;
  dialog({
    title: 'Define a type',
    body: html`<p>
        A type of your own behaves like the one it is based on, and can carry extra properties. It is saved in
        this project.
      </p>
      <div class="two">
        ${field('Name', input(null, '', { name: 'name', focus: true, placeholder: 'For example, Autoclave' }))}${field(
          'Based on',
          select(
            null,
            TYPES.map((t) => [t[0], t[1]]),
            'equipment',
            { name: 'base' }
          )
        )}
      </div>
      ${idLine('name')}
      ${group('Properties, if it needs any', html`<div class="form">${[0, 1, 2].map(line)}</div>`)}`,
    ready: ({ form }) =>
      watchLine(form, 'name', (name) => defineType(structuredClone(studio.model.sim), { name: name.trim() })),
    foot: html`${btn('dismiss', 'Cancel', { cls: 'line' })}${btn(null, 'Define type', { cls: 'main', type: 'submit' })}`,
    submit: (data, handle) => {
      const name = String(data.get('name')).trim();
      if (!name) return handle.wrong('name', 'Give the type a name.');
      const id = edit(
        (sim) =>
          defineType(sim, {
            name,
            base: data.get('base'),
            properties: [0, 1, 2]
              .map((i) => ({ name: data.get(`p${i}`), type: data.get(`t${i}`) }))
              .filter((p) => p.name?.trim())
          }),
        { flash: true }
      );
      if (!id) return false;
      patch(
        $('[data-types]', parent.form),
        typeList(typesOf(studio.model.sim, studio.project.settings), id).s.replace(
          /^<div[^>]*>|<\/div>$/g,
          ''
        )
      );
      const box = $(`[name=type][value="${id}"]`, parent.form);
      if (box) box.checked = true;
      return true;
    }
  });
}
export const acts = { 'add-object': (type) => newObject(type) };
