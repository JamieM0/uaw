/* Objects: people, equipment, materials and everything else the work touches. */
import { btn, icon, select, empty, field, group, input } from '../ui.js';
import { editable, studio, edit, select as choose } from '../session.js';
import { label, value, whereIs } from '../model.js';
import { glyph, objectRun, picked, performerMark, shownAs, spanHead } from '../parts.js';
import { domain } from '../time-axis.js';
import { TYPE_GROUP, TYPES, addObject, defineType, typesOf } from '../edit.js';
import { humanise, plural, show } from '../format.js';
import { findBox } from './process.js';
import { html, patch, $ } from '../html.js';
import { dialog } from '../layers.js';
import { thingStarts } from './starting-points.js';

const groupName = (model, type) =>
  TYPE_GROUP[type] || model.sim.type_definitions?.[type]?.name || humanise(type);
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
  return html`<div class="work">
    <table class="table things" data-axis="${domain(model).join()}">
      <caption class="sr">
        Objects, with their state at ${label(model, time)}
      </caption>
      <colgroup>
        <col class="c-lead" />
        <col class="c-perf" />
        <col class="c-num" />
        <col class="c-wide" />
        <col class="c-mid d3" />
        <col class="c-short d2" />
        <col class="c-short" />
      </colgroup>
      <thead>
        <tr>
          <th scope="col">Object</th>
          <th scope="col">State at ${label(model, time)}</th>
          <th scope="col">Quantity</th>
          <th scope="col">${spanHead(model, 'Over the run')}</th>
          <th scope="col" class="d3">Location</th>
          <th scope="col" class="d2">Changes</th>
          <th scope="col">Used by</th>
        </tr>
      </thead>
      ${groups.map((group) => {
        const mine = list.filter((o) => o.type === group);
        return html`<tbody data-key="${group}">
          <tr class="group">
            <th scope="rowgroup" colspan="4">${groupName(model, group)} <span>${mine.length}</span></th>
            <td class="d3"></td>
            <td class="d2"></td>
            <td></td>
          </tr>
          ${mine.map((object) => {
            const quantity = value(model, object.id, 'quantity', time) ?? object.properties?.quantity;
            const state = value(model, object.id, 'state', time) ?? object.properties?.state;
            const first = model.series.get(`${object.id}\u0000state`)?.points[0]?.value;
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
              <td class="${model.run && state !== first ? 'changed' : ''}">
                ${state === undefined ? '' : show(state)}
              </td>
              <td>
                ${typeof quantity === 'number' ? `${show(quantity)} ${object.properties?.unit || ''}` : ''}
              </td>
              <td class="tight">${objectRun(model, object, performer)}</td>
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
    body: html`${field(
      'Name',
      input(null, '', {
        name: 'name',
        focus: true,
        placeholder:
          type === 'actor' ? 'For example, Baker' : type ? 'For example, Oven' : 'For example, Baker or Oven',
        max: 120
      })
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
    submit: (data, handle) => {
      const name = String(data.get('name')).trim();
      if (!name) return handle.wrong('name', 'Give the object a name.');
      if (!data.get('type')) return handle.wrong('type', `Choose what ${name} is.`);
      const id = edit(
        (sim) =>
          addObject(
            sim,
            { name, type: data.get('type'), location: data.get('location') },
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
      ${group('Properties, if it needs any', html`<div class="form">${[0, 1, 2].map(line)}</div>`)}`,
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
