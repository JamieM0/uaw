/* The inspector for an object: its values now, its history, and what it starts with. */
import { editable, studio, edit } from '../session.js';
import { busyShare, whereIs, label, objectAt, status } from '../model.js';
import { html } from '../html.js';
import {
  byName,
  head,
  idField,
  moved,
  named,
  nameField,
  now,
  nowhere,
  props,
  refuse,
  running,
  section,
  setField
} from './panel-parts.js';
import { symbol, humanise, prop, showAs, minutes, show, slug } from '../format.js';
import { pick, icon, select, input, field, group, btn } from '../ui.js';
import { clockAt } from '../calendar.js';
import { causeLinks, causesOf } from './causes.js';
import { ring } from '../parts.js';
import { describe } from './emoji-picker.js';
import * as edits from '../edit.js';
import { dialog } from '../layers.js';
import { idLine, watchLine } from './naming.js';

/* ---------- An object ---------- */
export function objectPanel(model, object) {
  if (!object) return null;
  const time = studio.time;
  const own = !object.made;
  const at = whereIs(model, object.id, time);
  const person = model.performers.find((performer) => performer.id === object.id);
  const kind = studio.inspect === 'start' && !own ? 'now' : studio.inspect;
  return html`${head(
      html`${symbol(object.emoji) ? `${symbol(object.emoji)} ` : ''}${object.name || humanise(object.id)}`,
      `${humanise(object.type)}${at ? ` in ${model.place(at)}` : ''}${own ? '' : ', created during the run'}`,
      own
    )}
    <div class="side-tabs">
      ${pick(
        'Show',
        [
          ['now', `At ${model.multi ? clockAt(model.frame, time) : label(model, time)}`],
          ...(own ? [['start', 'Starting State']] : []),
          ['log', 'History']
        ],
        kind,
        'inspect',
        'wide'
      )}
    </div>
    <div class="side-body">
      ${
        kind === 'now'
          ? objectNow(model, object, person)
          : kind === 'log'
            ? objectLog(model, object)
            : objectForm(model, object)
      }
    </div>`;
}
function objectNow(model, object, person) {
  const time = studio.time;
  const live = objectAt(model, object.id, time);
  const order = (series) => (series.property === 'state' ? 0 : series.points.length > 1 ? 1 : 2);
  const on = model.timed.filter(
    (task) =>
      status(task, time) === 'active' &&
      (task.performerId === object.id ||
        task.reservations.some((reservation) => reservation.resource === object.id))
  );
  /* Before the first moment of the run, nothing is recorded yet: the object is as it was written. */
  const still = live.length || object.made ? [] : Object.entries(object.properties || {});
  return html`${on.length ? html`<div class="sec">${on.map((x) => running(model, x))}</div>` : ''}
  ${section(
    'object-now',
    'Values',
    html`<dl class="facts">
      ${live
        .sort((a, b) => order(a) - order(b))
        .filter((s) => s.now.value !== undefined)
        .map((series) => {
          const since = series.now.time !== -Infinity && series.now.time >= model.start;
          return html`<dt>${prop(series.property).name}</dt>
            <dd class="${since ? 'live' : ''}">
              ${
                series.property === 'location'
                  ? model.place(series.now.value)
                  : showAs(series.property, series.now.value)
              }${
                since
                  ? html`<small
                      >since ${label(model, series.now.time)}
                      ${causeLinks(model, causesOf(model, object.id, series.property, series.now.time))}</small
                    >`
                  : ''
              }
            </dd>`;
        })}${still.map(
        ([key, value]) =>
          html`<dt>${prop(key).name}</dt>
            <dd>${showAs(key, value)}</dd>`
      )}
    </dl>`
  )}
  ${
    person
      ? section(
          'object-work',
          'Work',
          html`${person.tasks
            .slice(0, 30)
            .map(
              (task) =>
                html`<button type="button" class="entry" data-act="select-task" data-arg="${task.id}">
                  ${ring(task, time)}<span class="cut">${task.name}</span
                  ><span class="t">${label(model, task.start)}</span>
                </button>`
            )}`,
          html`<span>${minutes(person.busy)}, ${busyShare(model, person)}% of the run</span>`
        )
      : ''
  }`;
}
function objectLog(model, object) {
  const time = studio.time;
  const log = compress(model.events.filter((event) => event.object === object.id));
  if (!log.length)
    return html`<div class="sec"><p class="soft">Nothing changes this object during the run.</p></div>`;
  return html`<div class="sec">
    <ul class="list">
      ${log.slice(0, 200).map(
        (entry) =>
          html`<li class="entry event">
            ${icon('clock', entry.time > time ? 'faint' : '')}<span>${prop(entry.property).name}</span
            ><button type="button" class="t" data-act="go-time" data-arg="${entry.time}">
              ${label(model, entry.time)}</button
            ><span class="d"
              ><span
                >${
                  entry.many
                    ? html`between <b>${showAs(entry.property, entry.lowest)}</b> and
                        <b>${showAs(entry.property, entry.highest)}</b> until ${label(model, entry.last)}`
                    : moved(model, entry)
                }</span
              >${causeLinks(model, causesBehind(model, entry), { most: 2 })}</span
            >
          </li>`
      )}
    </ul>
  </div>`;
}
/* A row that stands for many changes can have several causes. Each is named once. */
const causesBehind = (model, entry) => [
  ...new Map(
    entry.times
      .flatMap((time) => causesOf(model, entry.object, entry.property, time))
      .map((cause) => [entry.many ? cause.text : cause.key, cause])
  ).values()
];
/* A number written every minute reads as one line, not thirty. */
function compress(log) {
  const out = [];
  for (const change of log) {
    const property = out.find(
      (earlier) =>
        earlier.property === change.property &&
        typeof change.to === 'number' &&
        Math.abs(earlier.last - change.time + 1) < 1e-6
    );
    if (property) {
      property.last = change.time;
      property.times.push(change.time);
      property.lowest = Math.min(property.lowest, change.to);
      property.highest = Math.max(property.highest, change.to);
      property.many = true;
    } else
      out.push({
        ...change,
        last: change.time,
        times: [change.time],
        lowest: Math.min(change.from ?? change.to, change.to),
        highest: Math.max(change.from ?? change.to, change.to)
      });
  }
  return out;
}
function objectForm(model, object) {
  const sim = model.sim;
  const raw = edits.item(sim, 'object', object.id);
  if (!raw) return '';
  const values = raw.properties || {};
  const known = edits.fieldsOf(sim, raw.type);
  const types = edits.typesOf(sim, studio.project.settings);
  const libs = edits.librariesOf(sim);
  const lib = libs[raw.state_library];
  const used = new Set(['state', ...known.map((f) => f[0])]);
  const control = ([property, , kind, unit]) =>
    kind === 'display'
      ? select('prop', [['', 'None'], ...model.displays.map(byName)], values[property] ?? '', {
          arg: property
        })
      : kind === 'boolean'
        ? select(
            'prop',
            [
              ['true', 'Yes'],
              ['false', 'No']
            ],
            String(values[property] ?? false),
            { arg: property }
          )
        : input(
            'prop',
            values[property] !== null && typeof values[property] === 'object'
              ? JSON.stringify(values[property])
              : (values[property] ?? ''),
            {
              arg: property,
              number: kind === 'number',
              unit,
              placeholder: kind === 'number' ? '' : undefined
            }
          );
  const extra = Object.entries(values).filter(([key]) => !used.has(key));
  const states = lib?.states || [];
  /* Short names leave more room for the values. */
  const rows = [...known.map((one) => one[1]), ...extra.map(([key]) => prop(key).name)].some(
    (name) => name.length > 10
  )
    ? named
    : props;
  /* The tab says that this is the Starting State, so everything the object starts with is one list. */
  return html`${section(
    'object-about',
    'Properties',
    rows(
      nameField(raw.emoji, raw.name, describe('object', raw.id)),
      idField(raw.id),
      field(
        'Type',
        select(
          'type',
          [
            ...types.map((x) => [x[0], x[1]]),
            ...(types.some((x) => x[0] === raw.type) ? [] : [[raw.type, `${raw.type} (unknown)`]])
          ],
          raw.type
        )
      ),
      field('Location', select('location', [nowhere, ...model.locations.map(byName)], raw.location || '')),
      field(
        'State',
        lib
          ? select(
              'prop',
              [
                ...(states.includes(values.state)
                  ? []
                  : [[values.state ?? '', show(values.state ?? 'Not set')]]),
                ...states.map((s) => [s, show(s)])
              ],
              values.state,
              { arg: 'state' }
            )
          : input('prop', values.state ?? '', { arg: 'state' })
      ),
      known.map((one) => field(one[1], control(one), { tip: one[4] })),
      extra.map(([key, value]) =>
        group(
          prop(key).name,
          html`<div class="with-end">
            ${input(
              'prop',
              value !== null && typeof value === 'object' ? JSON.stringify(value) : String(value),
              { arg: key, label: prop(key).name, unit: prop(key).unit }
            )}${btn('drop-prop', '', { icon: 'x', cls: 'icon', label: `Remove ${prop(key).name}`, arg: key })}
          </div>`
        )
      )
    ),
    btn('add-prop', 'Add', { cls: 'link', label: 'Add a property' })
  )}${section(
    'object-looks',
    'Pictures',
    rows(
      field(
        'Library',
        select(
          'library',
          [['', 'None'], ...Object.keys(libs).map((key) => [key, humanise(key)])],
          raw.state_library || ''
        ),
        {
          tip: 'A State Library holds the states this object can be in, and a picture for each.',
          hint: Object.keys(libs).length
            ? ''
            : 'Create a State Library in Assets to give each state a picture.'
        }
      ),
      lib && Object.keys(lib.appearances || {}).length
        ? field(
            'Appearance',
            select(
              'appearance',
              [['', 'None'], ...Object.keys(lib.appearances).map((key) => [key, humanise(key)])],
              raw.appearance || ''
            )
          )
        : ''
    )
  )}`;
}
/* Text in a property box, as the value it most plainly means. */
export function typed(text, was) {
  const trimmed = String(text).trim();
  if (typeof was === 'string' && !/^[[{]/.test(trimmed)) return trimmed;
  if (trimmed === '') return undefined;
  if (trimmed === 'true' || trimmed === 'yes') return true;
  if (trimmed === 'false' || trimmed === 'no') return false;
  if (/^-?\d+(\.\d+)?$/.test(trimmed)) return +trimmed;
  if (/^[[{]/.test(trimmed)) {
    try {
      return JSON.parse(trimmed);
    } catch {
      /* Plain text after all. */
    }
  }
  return trimmed;
}
const addProperty = () =>
  editable() &&
  dialog({
    title: 'Add a property',
    body: html`<div class="two">
        ${field(
          'Name',
          input(null, '', { name: 'name', focus: true, placeholder: 'For example, Temperature' })
        )}${field('Value', input(null, '', { name: 'value' }))}
      </div>
      ${idLine('name')}`,
    ready: ({ form }) => watchLine(form, 'name', slug),
    foot: html`${btn('dismiss', 'Cancel', { cls: 'line' })}${btn(null, 'Add', { cls: 'main', type: 'submit' })}`,
    submit: (data, handle) => {
      const property = slug(data.get('name'));
      if (!property) return handle.wrong('name', 'Give the property a name.');
      if (now().properties?.[property] !== undefined)
        return handle.wrong('name', 'This object already has that property.');
      setField(['properties', property], typed(data.get('value')) ?? '');
      return true;
    }
  });
export const acts = {
  'add-prop': addProperty,
  'drop-prop': (property) =>
    edit(
      (sim) => {
        delete edits.item(sim, 'object', studio.selection.id).properties[property];
      },
      { flash: true }
    )
};
/* An amount that cannot be less than nothing. */
const NOT_BELOW_0 = new Set(['capacity', 'cost_per_hour', 'quantity']);
export const sets = {
  library: (value) =>
    edit(
      (sim) => {
        const object = edits.item(sim, 'object', studio.selection.id);
        edits.setAt(object, 'state_library', value);
        const lib = edits.librariesOf(sim)[value];
        if (!lib) delete object.appearance;
        else {
          const looks = Object.keys(lib.appearances || {});
          if (!looks.includes(object.appearance)) edits.setAt(object, 'appearance', looks[0]);
          if (lib.states?.length && !lib.states.includes(object.properties?.state))
            edits.setAt(object, 'properties.state', lib.states[0]);
        }
      },
      { flash: true }
    ),
  appearance: (value) => setField('appearance', value),
  type: (value) =>
    edit(
      (sim) => {
        const object = edits.item(sim, 'object', studio.selection.id);
        const extra = (studio.project.settings.customObjectTypes || []).find((x) => x?.id === value);
        if (extra && !sim.type_definitions?.[value])
          (sim.type_definitions ||= {})[value] = { extends: extra.baseType || 'resource', name: extra.label };
        object.type = value;
        for (const [key, d] of Object.entries(edits.requiredProperties(sim, value)))
          if (object.properties?.[key] === undefined) edits.setAt(object, ['properties', key], d);
      },
      { flash: true }
    ),
  prop: (value, el) => {
    const property = el.dataset.arg;
    const was = now().properties?.[property];
    const field = edits.fieldsOf(studio.model.sim, now().type).find((x) => x[0] === property);
    const next =
      field?.[2] === 'boolean'
        ? value === 'true'
        : field?.[2] === 'number' && value.trim() !== '' && Number.isFinite(+value)
          ? +value
          : field?.[2] === 'number' && value.trim() !== ''
            ? null
            : typed(value, field?.[2] === 'text' ? (was ?? '') : was);
    if (next === null || (typeof was === 'number' && value.trim() !== '' && typeof next !== 'number'))
      return refuse(`${field?.[1] || prop(property).name} needs a number.`);
    if (next < 0 && NOT_BELOW_0.has(property)) return refuse(`${field[1]} is 0 or more.`);
    setField(['properties', property], next === '' && was === undefined ? undefined : next);
  }
};
