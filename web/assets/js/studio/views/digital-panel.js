/* The inspector for a digital location, an item or a connection. */
import {
  home,
  nameById,
  wordFor,
  LINKS,
  unitsOf,
  nameOf,
  STORES,
  storeType,
  withOwn,
  itemIcon,
  size,
  ITEMS,
  RIGHTS,
  spaceOf
} from './digital-kinds.js';
import { html } from '../html.js';
import { btn, icon, field, input, select, check } from '../ui.js';
import * as edits from '../edit.js';
import { head, idField, pair, props, section } from './panel-parts.js';
import { plural, humanise } from '../format.js';
import { performerMark } from '../parts.js';
import { label } from '../model.js';

/* ---------- Panels ---------- */
/* Storage is joined by its own connections and by those of what it keeps. */
export const joined = (model, id) => {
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
  return section(
    'digital-links',
    'Connections',
    all.length
      ? html`<ul class="list">
          ${all.map((connection) => {
            const other = connection.out ? connection.to : connection.from;
            return html`<li>
              <button type="button" class="entry" data-act="select-connection" data-arg="${connection.id}">
                ${icon('connect')}<span
                  >${connection.out ? 'To' : 'From'}
                  ${nameById(model, other)}${
                    connection.inner !== id
                      ? html`<small
                          >${connection.out ? 'From' : 'To'} ${nameById(model, connection.inner)}</small
                        >`
                      : ''
                  }</span
                ><span class="t">${wordFor(LINKS, connection.type)}</span>
              </button>
            </li>`;
          })}
        </ul>`
      : html`<p class="soft">Not connected to anything.</p>`,
    btn('connect-to', 'Connect', { cls: 'link', arg: kind, menu: true })
  );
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
  const num = (key, text, pre) =>
    input('box', String(units[key]), { arg: key, number: true, label: text, pre });
  return html`${head(nameOf(location), `${wordFor(STORES, storeType(location))}, ${plural(holds.length, 'item')}`)}
    <div class="side-body">
      ${section(
        'store-about',
        'Properties',
        props(
          field('Name', input('name', location.name || '', { live: 'naming', max: 200 })),
          idField(location.id),
          html` ${field(
            'Type',
            select('storage', withOwn(STORES, storeType(location)), storeType(location))
          )}${field(
            'Capacity',
            input('number-field', location.capacity_gb ?? '', {
              arg: 'capacity_gb',
              number: true,
              unit: 'GB'
            })
          )}
          ${field(
            'Runs on',
            select(
              'plain-field',
              [['', 'Nothing in particular'], ...machines.map((o) => [o.id, o.name || humanise(o.id)])],
              location.physical_object_id || '',
              { arg: 'physical_object_id' }
            ),
            { tip: 'The equipment that holds this data.' }
          )}`,
          pair('Position', num('x', 'From the left', 'X'), num('y', 'From the top', 'Y')),
          pair('Size', num('width', 'Width', 'W'), num('height', 'Height', 'H'))
        )
      )}
      ${section(
        'store-holds',
        'Kept here',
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
                      ><span class="t">${item.properties?.size_mb ? size(item.properties.size_mb) : ''}</span>
                    </button>
                  </li>`
              )}
            </ul>`
          : html`<p class="soft">Nothing is kept here yet.</p>`,
        btn('add-item', 'Add', { cls: 'link', label: 'Add an item here' })
      )}
      ${links(model, location.id, 'digital-location')}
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
      ${section(
        'item-about',
        'Properties',
        props(
          field('Name', input('name', object.name || '', { live: 'naming', max: 200 })),
          idField(object.id),
          html` ${field(
            'Type',
            select('plain-field', withOwn(ITEMS, object.type), object.type, { arg: 'type' })
          )}${field(
            'Size',
            input('number-field', properties.size_mb ?? '', {
              arg: 'properties.size_mb',
              number: true,
              unit: 'MB'
            })
          )}
          ${field(
            'Kept in',
            select(
              'plain-field',
              [
                ['', 'Nowhere yet'],
                ...model.digital.locations.map((location) => [location.id, nameOf(location)])
              ],
              at || '',
              { arg: 'properties.location_id' }
            )
          )}${field(
            'Permission',
            select('plain-field', withOwn(RIGHTS, properties.permissions), properties.permissions || '', {
              arg: 'properties.permissions'
            })
          )}`,
          check('encrypted', 'Encrypted', properties.encrypted === true),
          extra.map(([key, value]) =>
            field(
              humanise(key),
              input(
                'any-field',
                value !== null && typeof value === 'object' ? JSON.stringify(value) : String(value),
                { arg: `properties.${key}` }
              )
            )
          )
        )
      )}${links(model, object.id, 'digital-object')}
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
      ${section(
        'link-about',
        'Properties',
        props(
          html`${field('From', select('plain-field', ends, connection.from, { arg: 'from' }))}${field(
            'To',
            select('plain-field', ends, connection.to, { arg: 'to' })
          )}
          ${field(
            'Type',
            select('plain-field', withOwn(LINKS, connection.type), connection.type, { arg: 'type' })
          )}${field(
            'Protocol',
            input('plain-field', properties.protocol || '', {
              arg: 'properties.protocol',
              placeholder: 'For example HTTPS'
            })
          )}
          ${field(
            'Bandwidth',
            input('number-field', properties.bandwidth_mbps ?? '', {
              arg: 'properties.bandwidth_mbps',
              number: true,
              unit: 'Mbps'
            })
          )}${field(
            'Latency',
            input('number-field', properties.latency_ms ?? '', {
              arg: 'properties.latency_ms',
              number: true,
              unit: 'ms'
            })
          )}`,
          idField(connection.id)
        ),
        btn('turn-round', 'Swap ends', { cls: 'link' })
      )}
      ${section(
        'link-tasks',
        'Used by tasks',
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
                  >${btn('drop-flow', '', {
                    icon: 'x',
                    cls: 'icon',
                    label: `Stop showing data for ${task?.name || flow.id}`,
                    arg: flow.id
                  })}
                </li>`;
              })}
            </ul>`
          : html`<p class="soft">Add a task, and data moves along this line while it runs.</p>`,
        model.tasks.length ? btn('add-flow', 'Add', { cls: 'link', menu: true }) : ''
      )}
    </div>`;
}
