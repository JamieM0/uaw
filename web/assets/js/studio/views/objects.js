/* Objects: people, equipment, materials and everything else the work touches. */
import { html, btn, icon, select, empty, dialog, field, group, input, patch, $ } from '../ui.js';
import { S, edit, select as choose } from '../session.js';
import { label, value, whereIs } from '../model.js';
import { glyph, picked, who } from '../parts.js';
import { TYPE_GROUP, TYPES, addObject, defineType, typesOf } from '../edit.js';
import { humanise, plural, show } from '../format.js';
import { findBox } from './process.js';

const groupName = (m, type) => TYPE_GROUP[type] || m.sim.type_definitions?.[type]?.name || humanise(type);
export const tools = (m) => {
  const types = [...new Set(m.objects.map((o) => o.type))];
  return html`${findBox('objects', 'an object')}${types.length > 1 ? select('filter', [['', 'All types'], ...types.map((t) => [t, groupName(m, t)])], S.types.objects, { arg: 'objects', label: 'Type' }) : ''}${btn('add-object', 'Add object', { icon: 'plus', cls: 'line' })}`;
};
export function objects(m) {
  if (!m.objects.length)
    return html`<div class="work">
      ${empty('Who and what is involved?', 'Add the people who do the work, the equipment they use, and the materials that go in and come out. Each keeps a state that tasks can change.', html`${btn('add-object', 'Add a person', { icon: 'actor', cls: 'main', arg: 'actor' })}${btn('add-object', 'Add equipment', { icon: 'equipment', cls: 'line', arg: 'equipment' })}${btn('add-object', 'Add a resource', { icon: 'resource', cls: 'line', arg: 'resource' })}`)}
    </div>`;
  const q = S.find.objects.trim().toLowerCase(),
    list = m.objects.filter(
      (o) =>
        (!q || `${o.name} ${o.id} ${o.type} ${m.place(o.location || '')}`.toLowerCase().includes(q)) &&
        (!S.types.objects || o.type === S.types.objects)
    ),
    t = S.t;
  if (!list.length)
    return html`<div class="work">
      ${empty('No objects match', `Nothing here is called “${S.find.objects.trim()}”.`, btn('clear-find', 'Show all objects', { cls: 'line', arg: 'objects' }))}
    </div>`;
  const quoted = new Map(
      m.objects.map((o) => [o.id, new RegExp(`['"\`]${o.id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}['"\`]`)])
    ),
    used = (o) =>
      m.tasks.filter(
        (x) =>
          x.by === o.id ||
          x.reservations.some((r) => r.resource === o.id) ||
          (x.source && quoted.get(o.id).test(x.source.text))
      ).length;
  const order = Object.keys(TYPE_GROUP),
    rank = (type) => (order.indexOf(type) + 99) % 99,
    groups = [...new Set(list.map((o) => o.type))].sort((a, b) => rank(a) - rank(b)),
    slot = new Map(m.performers.map((p) => [p.id, p]));
  return html`<div class="work">
    <table class="table">
      <caption class="sr">
        Objects, with their state at ${label(m, t)}
      </caption>
      <colgroup>
        <col />
        <col class="c-mid" />
        <col class="c-mid" />
        <col class="c-when opt fold" />
        <col class="c-short opt" />
      </colgroup>
      <thead>
        <tr>
          <th scope="col">Object</th>
          <th scope="col">Location</th>
          <th scope="col">State at ${label(m, t)}</th>
          <th scope="col" class="opt fold">Quantity</th>
          <th scope="col" class="opt">Used by</th>
        </tr>
      </thead>
      ${groups.map((g) => {
        const mine = list.filter((o) => o.type === g);
        return html`<tbody data-key="${g}">
          <tr class="group">
            <th scope="rowgroup">${groupName(m, g)} <span>${mine.length}</span></th>
            <td></td>
            <td></td>
            <td class="opt fold"></td>
            <td class="opt"></td>
          </tr>
          ${mine.map((o) => {
            const n = value(m, o.id, 'quantity', t) ?? o.properties?.quantity,
              st = value(m, o.id, 'state', t) ?? o.properties?.state,
              first = m.series.get(`${o.id}\u0000state`)?.points[0]?.v,
              at = whereIs(m, o.id, t),
              jobs = used(o),
              p = slot.get(o.id);
            return html`<tr data-key="${o.id}" aria-selected="${String(picked('object', o.id))}">
              <td>
                <button type="button" class="rowlink" data-act="select-object" data-arg="${o.id}">
                  ${p ? who(p) : glyph(o)}<span class="cut" title="${o.name || o.id}"
                    >${o.name || humanise(o.id)}</span
                  >
                </button>
              </td>
              <td class="soft">${at ? m.place(at) : html`<span class="faint">None</span>`}</td>
              <td class="${m.run && st !== first ? 'changed' : ''}">
                ${st === undefined ? html`<span class="faint">No state</span>` : show(st)}
              </td>
              <td class="opt fold">
                ${typeof n === 'number' ? `${show(n)} ${o.properties?.unit || ''}` : ''}
              </td>
              <td class="opt soft">
                ${jobs ? plural(jobs, 'task') : html`<span class="faint">Nothing</span>`}
              </td>
            </tr>`;
          })}
        </tbody>`;
      })}
    </table>
    <button type="button" class="addrow" data-act="add-object">${icon('plus')}Add object</button>
  </div>`;
}
function newObject(type, at) {
  const m = S.m;
  if (!m) return;
  const types = typesOf(m.sim, S.project.settings),
    d = dialog({
      title: 'New object',
      body: html`${field('Name', input(null, '', { name: 'name', focus: true, placeholder: type === 'actor' ? 'For example, Baker' : 'For example, Oven', max: 120 }))}${group('Type', typeList(types, type || 'actor'))}${field('Location', select(null, [['', 'Nowhere in particular'], ...m.locations.map((l) => [l.id, l.name || humanise(l.id)])], at || (S.sel?.kind === 'location' && S.sel.id) || '', { name: 'location' }))}`,
      foot: html`<span class="start">${btn('define', 'Define a type')}</span
        >${btn('dismiss', 'Cancel', { cls: 'line' })}${btn(null, 'Add object', { cls: 'main', type: 'submit' })}`,
      on: { define: () => newType(d) },
      submit: (data, x) => {
        const name = String(data.get('name')).trim();
        if (!name) {
          x.error('Give the object a name.');
          return false;
        }
        const id = edit(
          (sim) =>
            addObject(
              sim,
              { name, type: data.get('type'), location: data.get('location') },
              S.project.settings
            ),
          { flash: true }
        );
        if (id)
          choose('object', id, {
            inspect: 'start',
            stay: S.screen === 'model' && S.view.model === 'physical'
          });
        return true;
      }
    });
}
const typeList = (types, on) =>
  html`<div class="choice scroll" data-types>
    ${types.map(([id, name, hint]) => html`<label><input type="radio" name="type" value="${id}" ${id === on ? html`checked` : ''} /><span>${name}</span><small>${hint}</small></label>`)}
  </div>`;
function newType(parent) {
  const line = (i) =>
    html`<div class="two">
      ${input(null, '', { name: `p${i}`, label: `Property ${i + 1}`, placeholder: 'Property, such as Temperature' })}${select(
        null,
        [
          ['number', 'Number'],
          ['string', 'Text'],
          ['boolean', 'Yes or no']
        ],
        'number',
        { name: `t${i}`, label: `Type of property ${i + 1}` }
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
    submit: (data, d) => {
      const name = String(data.get('name')).trim();
      if (!name) {
        d.error('Give the type a name.');
        return false;
      }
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
        typeList(typesOf(S.m.sim, S.project.settings), id).s.replace(/^<div[^>]*>|<\/div>$/g, '')
      );
      const box = $(`[name=type][value="${id}"]`, parent.form);
      if (box) box.checked = true;
      return true;
    }
  });
}
export const acts = { 'add-object': (type) => newObject(type) };
