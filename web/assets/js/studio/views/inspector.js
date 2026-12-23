/* The side panel: the moment, or whatever is selected, with forms that edit the Starting State. */
import {
  html,
  btn,
  icon,
  pick,
  tabs,
  menu,
  toast,
  field,
  group,
  input,
  area,
  select,
  dialog
} from '../ui.js';
import { studio, edit, render, select as choose, openProblems } from '../session.js';
import { STATUS_WORDS, label, objectAt, status, whereIs, DAY } from '../model.js';
import { clockAt, readDuration } from '../calendar.js';
import { code, glyph, performerClass, ring, performerMark } from '../parts.js';
import * as edits from '../edit.js';
import {
  humanise,
  ID_PATTERN,
  minutes,
  parseClock,
  plural,
  prop,
  show,
  showAs,
  slug,
  symbol
} from '../format.js';
import { performersOf } from './timeline.js';
import { panels } from './panels.js';

const byName = (l) => [l.id, l.name || humanise(l.id)];
const nowhere = ['', 'Nowhere in particular'];
const word = (model, change) =>
  change.property === 'location'
    ? change.to
      ? model.place(change.to)
      : 'nowhere'
    : showAs(change.property, change.to);
const moved = (model, change) =>
  html`${change.from === undefined ? '' : html`${change.property === 'location' ? model.place(change.from) : show(change.from)}${icon('arrow')}`}<b
      >${word(model, change)}</b
    >`;
export const head = (title, sub, more = true) =>
  html`<header class="side-head">
    <h2>${title}</h2>
    <span class="btns"
      >${more ? btn('item-menu', '', { icon: 'more', cls: 'icon', label: 'More', menu: true }) : ''}${btn('deselect', '', { icon: 'x', cls: 'icon', label: 'Close' })}</span
    >${sub ? html`<p>${sub}</p>` : ''}
  </header>`;
export const idField = (id, arg = '') =>
  field('ID', input('id', id, { mono: true, arg }), {
    hint: 'Used in the source files. Changing it updates every reference.'
  });
const modes = () =>
  html`<div class="side-modes">
    ${tabs('Side panel', [['inspector', 'Inspector'], ...(studio.screen === 'editor' ? [] : [['source', 'Source']]), ['agent', 'Agent']], studio.sidePanel, 'side')}${btn('side-close', '', { icon: 'x', cls: 'icon', label: 'Close the panel' })}
  </div>`;

export function side(model) {
  const body =
    studio.sidePanel === 'source'
      ? panels.source()
      : studio.sidePanel === 'agent'
        ? panels.agent()
        : model
          ? inspector(model)
          : '';
  return html`<i
      class="split"
      role="separator"
      tabindex="0"
      aria-orientation="${studio.dock === 'bottom' && studio.sidePanel === 'source' ? 'horizontal' : 'vertical'}"
      aria-label="Resize the panel"
      aria-valuenow="${studio.sideWidth[studio.sidePanel]}"
      aria-valuemin="280"
      aria-valuemax="900"
      data-split="side"
    ></i
    >${studio.sidePanel === 'inspector' ? '' : modes()}${body}`;
}
function inspector(model) {
  const selection = studio.selection;
  if (!selection) return moment(model);
  const task =
    {
      task: () => taskPanel(model, model.taskById.get(selection.id)),
      object: () => objectPanel(model, model.byId.get(selection.id)),
      location: () =>
        panels.location(
          model,
          model.locations.find((location) => location.id === selection.id)
        )
    }[selection.kind] || (() => panels[selection.kind]?.(model, selection));
  return task() || moment(model);
}

/* ---------- The moment ---------- */
const running = (model, task) =>
  html`<button
    type="button"
    class="entry ${performerClass(task.performer)}"
    data-act="select-task"
    data-arg="${task.id}"
  >
    ${performerMark(task.performer)}<b>${task.name}</b
    ><span class="t">to ${clockAt(model.frame, task.end)}</span><span class="d">${task.performerName}</span
    ><span class="meter" data-meter="${task.id}"><i></i></span>
  </button>`;
function moment(model) {
  const time = studio.time;
  const on = model.timed.filter((task) => status(task, time) === 'active');
  const next = model.timed.filter((task) => task.start > time).slice(0, on.length ? 2 : 3);
  const plain =
    model.events.findLast((event) => event.time <= time && typeof event.to !== 'number') ||
    model.events.findLast((event) => event.time <= time);
  const at = plain?.time;
  const last = model.events.filter((event) => event.time === at);
  const broke = openProblems().filter(
    (problem) => problem.time != null && Math.abs(problem.time - time) < 0.5
  );
  return html`<header class="side-head">
      <h2>At <span data-moment>${label(model, time)}</span></h2>
    </header>
    <div class="side-body">
      ${broke.map(
        (problem) =>
          html`<div class="sec">
            <button type="button" class="entry bad" data-act="problem" data-arg="${problem.key}">
              ${icon('problem')}<b>A problem starts here</b><span></span
              ><span class="d">${problem.message}</span>
            </button>
          </div>`
      )}
      <div class="sec">
        <h3>Happening now</h3>
        ${on.length ? on.map((x) => running(model, x)) : html`<p class="soft">${!model.timed.length ? 'There are no tasks yet.' : time >= model.end ? 'The run has finished.' : 'No task is active.'}</p>`}
      </div>
      ${
        last.length
          ? html`<div class="sec">
              <h3>Last change<span>${label(model, at)}</span></h3>
              <ul class="list">
                ${last.slice(0, 8).map(
                  (series) =>
                    html`<li>
                      <button
                        type="button"
                        class="entry"
                        data-act="select-object"
                        data-arg="${series.object}"
                      >
                        ${glyph(model.byId.get(series.object))}<span>${model.nameOf(series.object)}</span
                        ><span></span
                        ><span class="d">${prop(series.property).name}: ${moved(model, series)}</span>
                      </button>
                    </li>`
                )}
              </ul>
              ${last.length > 8 ? html`<p class="soft">and ${last.length - 8} more</p>` : ''}
            </div>`
          : ''
      }
      ${
        next.length
          ? html`<div class="sec">
              <h3>Next</h3>
              ${next.map((task) => html`<button type="button" class="entry" data-act="go-time" data-arg="${task.start}" data-tip="Go to ${label(model, task.start)}">${performerMark(task.performer)}<span>${task.name}</span><span class="t">${label(model, task.start)}</span><span class="d">${task.performerName}</span></button>`)}
            </div>`
          : ''
      }
    </div>`;
}

/* ---------- A task ---------- */
function taskPanel(model, task) {
  if (!task) return null;
  const raw = task.raw;
  const people = performersOf(model);
  const state = STATUS_WORDS[status(task, studio.time)] || '';
  const known = !task.performerId || people.some((p) => p.id === task.performerId);
  const waits = [...task.all, ...task.any].length > 0;
  const blocked = edits.dependents(model.sim, task.id);
  const free = model.tasks.filter(
    (other) =>
      !blocked.has(other.id) && !task.all.includes(other.id) && !task.any.includes(other.id) && !other.made
  );
  const day = Math.floor((task.start ?? 0) / DAY);
  const problems = openProblems().filter(
    (problem) => problem.context?.task_id === task.id || problem.violation?.tasks?.includes?.(task.id)
  );
  const sub = task.scheduled
    ? `${label(model, task.start)} to ${model.multi && Math.floor(task.end / DAY) !== day ? label(model, task.end) : clockAt(model.frame, task.end)}, ${state.toLowerCase()}`
    : 'Not scheduled';
  if (task.made)
    return html`${head(task.name, sub, false)}
      <div class="side-body">
        <div class="sec">
          <p class="soft">
            This task was created while the project ran, so it has no fields to edit here. Change what creates
            it in the source files.
          </p>
        </div>
      </div>`;
  const token = (id) =>
    html`<span class="token"
      ><span class="cut">${model.taskById.get(id)?.name || humanise(id)}</span
      ><button
        type="button"
        data-act="unlink"
        data-arg="${id}"
        aria-label="Stop waiting for ${model.taskById.get(id)?.name || humanise(id)}"
      >
        ${icon('x')}
      </button></span
    >`;
  return html`${head(html`${task.emoji ? `${task.emoji} ` : ''}${task.name}`, sub)}
    <div class="side-body">
      ${problems.map(
        (problem) =>
          html`<div class="sec">
            <button type="button" class="entry bad" data-act="problem" data-arg="${problem.key}">
              ${icon('problem')}<b>${problem.message}</b>
            </button>
          </div>`
      )}
      <div class="sec form">
        <div class="with-start">
          ${field('Icon', input('emoji', raw.emoji || '', { max: 8, label: 'Icon, one emoji' }))}${field('Name', input('name', task.name, { max: 200 }))}
        </div>
        ${group('Performer', html`<div class="with-start tagged">${performerMark(task.performer)}${task.chosen ? html`<span class="soft">Chosen at run time. Edit the rule in the source.</span>` : select('performer', [['', 'Nobody yet'], ...(known ? [] : [[task.performerId, `${task.performerId} (missing)`]]), ...people.map(byName)], task.performerId, { label: 'Performer' })}</div>`)}
        <div class="two">
          ${field('Duration', input('duration', task.scheduled ? minutes(task.end - task.start) : String(raw.duration ?? ''), {}))}${field('Ends', input('ends', task.scheduled ? clockAt(model.frame, task.end) : '', { disabled: !task.scheduled }))}
        </div>
        ${group(
          'Starts',
          html`<div class="form snug">
            ${pick(
              'Starts',
              [
                ['at', 'At a time'],
                ['after', 'After other tasks']
              ],
              waits ? 'after' : 'at',
              'starts',
              'wide'
            )}
            ${
              waits
                ? html`<div class="tokens">
                      ${task.all.map((id) => token(id))}${task.any.map((id) => token(id))}${free.length ? btn('link', '', { icon: 'plus', cls: 'icon', label: 'Wait for another task', menu: true }) : ''}
                    </div>
                    ${
                      task.all.length + task.any.length > 1
                        ? select(
                            'join',
                            [
                              ['all', 'When all of them finish'],
                              ['any', 'When any one finishes']
                            ],
                            task.any.length && !task.all.length ? 'any' : 'all',
                            { label: 'How many must finish' }
                          )
                        : ''
                    }${raw.start != null ? html`<div class="with-end">${input('start', task.scheduled ? clockAt(model.frame, task.start) : '', { label: 'Not before' })}${btn('start-asap', 'As soon as it can', { cls: 'line' })}</div>` : ''}`
                : html`<div class="${model.multi || model.frame.dated ? 'two' : ''}">
                    ${model.frame.dated ? input('date', task.scheduled ? new Date(model.frame.date(day * DAY + 720)).toISOString().slice(0, 10) : '', { type: 'date', label: 'Date' }) : model.multi ? input('day', day + 1, { label: 'Day', unit: 'day' }) : ''}${input('start', task.scheduled ? clockAt(model.frame, task.start) : '', { label: 'Start time', placeholder: '09:30' })}
                  </div>`
            }
          </div>`
        )}
        ${field('Location', select('location', [nowhere, ...model.locations.map(byName)], task.location || ''))}
        ${group('Reserves', html`<div class="tokens">${task.reservations.map((reservation, index) => html`<span class="token"><span class="cut">${model.nameOf(reservation.resource)}${reservation.mode === 'capacity' ? `, ${reservation.amount ?? '?'}` : ''}</span><button type="button" data-act="unreserve" data-arg="${index}" aria-label="Stop reserving ${model.nameOf(reservation.resource)}">${icon('x')}</button></span>`)}${btn('reserve', task.reservations.length ? '' : 'Reserve something', { icon: 'plus', cls: task.reservations.length ? 'icon' : 'line', label: task.reservations.length ? 'Reserve something else' : null })}</div>`, { hint: task.reservations.length ? '' : 'Equipment or a place that no other task can use meanwhile.' })}
        ${field('Description', area('description', raw.description || '', { rows: 3 }))}
      </div>
      <div class="sec">
        <h3>Changes${btn('edit-changes', task.source ? 'Edit' : 'Write', { cls: 'link', arg: task.id })}</h3>
        ${task.source ? code(trim(task.source.text)) : html`<p class="soft">This task changes nothing yet. Write what is different when it starts or finishes.</p>`}
      </div>
      <div class="sec form">${idField(task.id)}</div>
    </div>`;
}
/* The body of the handler, without its wrapper, at a readable indent. */
const trim = (text) => {
  const lines = text.split('\n');
  const body = lines.length > 2 ? lines.slice(1, -1) : lines;
  const least = Math.min(...body.filter((l) => l.trim()).map((l) => l.match(/^\s*/)[0].length));
  return body.map((l) => l.slice(least).replace(/ {4}/g, '  ')).join('\n');
};

/* ---------- An object ---------- */
function objectPanel(model, object) {
  if (!object) return null;
  const time = studio.time;
  const own = !object.made;
  const at = whereIs(model, object.id, time);
  const person = model.performers.find((performer) => performer.id === object.id);
  const kind = studio.inspect === 'start' && !own ? 'now' : studio.inspect;
  return html`${head(html`${symbol(object.emoji) ? `${symbol(object.emoji)} ` : ''}${object.name || humanise(object.id)}`, `${humanise(object.type)}${at ? ` in ${model.place(at)}` : ''}${own ? '' : ', created during the run'}`, own)}
    <div class="side-tabs">
      ${pick('Show', [['now', `At ${model.multi ? clockAt(model.frame, time) : label(model, time)}`], ...(own ? [['start', 'Starting State']] : []), ['log', 'History']], kind, 'inspect', 'wide')}
    </div>
    <div class="side-body">
      ${kind === 'now' ? objectNow(model, object, person) : kind === 'log' ? objectLog(model, object) : objectForm(model, object)}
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
  const still = model.run ? [] : Object.entries(object.properties || {});
  return html`${on.length ? html`<div class="sec">${on.map((x) => running(model, x))}</div>` : ''}
    <div class="sec">
      <dl class="facts">
        ${live
          .sort((a, b) => order(a) - order(b))
          .filter((s) => s.now.value !== undefined)
          .map((series) => {
            const since = series.now.time !== -Infinity && series.now.time >= model.start;
            return html`<dt>${prop(series.property).name}</dt>
              <dd class="${since ? 'live' : ''}">
                ${series.property === 'location' ? model.place(series.now.value) : showAs(series.property, series.now.value)}${since ? html`<small>since ${label(model, series.now.time)}</small>` : ''}
              </dd>`;
          })}${still.map(
          ([key, value]) =>
            html`<dt>${prop(key).name}</dt>
              <dd>${showAs(key, value)}</dd>`
        )}
      </dl>
    </div>
    ${
      person
        ? html`<div class="sec">
            <h3>Work<span>${minutes(person.busy)}</span></h3>
            ${person.tasks.slice(0, 30).map((task) => html`<button type="button" class="entry" data-act="select-task" data-arg="${task.id}">${ring(task, time)}<span>${task.name}</span><span class="t">${label(model, task.start)}</span></button>`)}
          </div>`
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
          html`<li>
            <button type="button" class="entry" data-act="go-time" data-arg="${entry.time}">
              ${icon('clock', entry.time > time ? 'faint' : '')}<span>${prop(entry.property).name}</span
              ><span class="t">${label(model, entry.time)}</span
              ><span class="d"
                >${entry.many ? html`between <b>${showAs(entry.property, entry.lowest)}</b> and <b>${showAs(entry.property, entry.highest)}</b> until ${label(model, entry.last)}` : moved(model, entry)}</span
              >
            </button>
          </li>`
      )}
    </ul>
  </div>`;
}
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
      property.lowest = Math.min(property.lowest, change.to);
      property.highest = Math.max(property.highest, change.to);
      property.many = true;
    } else
      out.push({
        ...change,
        last: change.time,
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
  const props = raw.properties || {};
  const known = edits.fieldsOf(sim, raw.type);
  const types = edits.typesOf(sim, studio.project.settings);
  const libs = edits.librariesOf(sim);
  const lib = libs[raw.state_library];
  const used = new Set(['state', ...known.map((f) => f[0])]);
  const control = ([property, , kind, unit]) =>
    kind === 'display'
      ? select('prop', [['', 'None'], ...model.displays.map(byName)], props[property] ?? '', {
          arg: property
        })
      : kind === 'boolean'
        ? select(
            'prop',
            [
              ['true', 'Yes'],
              ['false', 'No']
            ],
            String(props[property] ?? false),
            { arg: property }
          )
        : input(
            'prop',
            props[property] !== null && typeof props[property] === 'object'
              ? JSON.stringify(props[property])
              : (props[property] ?? ''),
            {
              arg: property,
              number: kind === 'number',
              unit,
              placeholder: kind === 'number' ? '' : undefined
            }
          );
  const extra = Object.entries(props).filter(([key]) => !used.has(key));
  const states = lib?.states || [];
  return html`<div class="sec form">
      <div class="with-start">
        ${field('Icon', input('emoji', raw.emoji || '', { max: 8, label: 'Icon, one emoji' }))}${field('Name', input('name', raw.name || '', { max: 200 }))}
      </div>
      <div class="two">
        ${field('Type', select('type', [...types.map((x) => [x[0], x[1]]), ...(types.some((x) => x[0] === raw.type) ? [] : [[raw.type, `${raw.type} (unknown)`]])], raw.type))}${field('Location', select('location', [nowhere, ...model.locations.map(byName)], raw.location || ''))}
      </div>
      ${field('State when the run starts', lib ? select('prop', [...(states.includes(props.state) ? [] : [[props.state ?? '', show(props.state ?? 'Not set')]]), ...states.map((s) => [s, show(s)])], props.state, { arg: 'state' }) : input('prop', props.state ?? '', { arg: 'state' }))}
      ${pairs(known).map((row) => html`<div class="${row.length > 1 ? 'two' : ''}">${row.map((f) => field(f[1], control(f), { hint: f[4] }))}</div>`)}
    </div>
    <div class="sec form">
      ${extra.map(([key, value]) => group(prop(key).name, html`<div class="with-end">${input('prop', value !== null && typeof value === 'object' ? JSON.stringify(value) : String(value), { arg: key, label: prop(key).name, unit: prop(key).unit })}${btn('drop-prop', '', { icon: 'x', cls: 'icon', label: `Remove ${prop(key).name}`, arg: key })}</div>`))}${btn('add-prop', 'Add a property', { icon: 'plus', cls: 'line' })}
    </div>
    <div class="sec form">
      ${field('State Library', select('library', [['', 'None'], ...Object.keys(libs).map((key) => [key, humanise(key)])], raw.state_library || ''), { hint: Object.keys(libs).length ? 'The states this object can be in, and a picture for each.' : 'Create one in Assets to give each state a picture.' })}${lib && Object.keys(lib.appearances || {}).length ? field('Appearance', select('appearance', [['', 'None'], ...Object.keys(lib.appearances).map((key) => [key, humanise(key)])], raw.appearance || '')) : ''}${idField(raw.id)}
    </div>`;
}
const pairs = (l) => l.reduce((a, x, i) => (i % 2 ? a.at(-1).push(x) : a.push([x]), a), []);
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

/* ---------- What the fields do ---------- */
const now = () => edits.item(studio.model.sim, studio.selection.kind, studio.selection.id);
export const setField = (path, value, options = {}) =>
  edit((sim) => edits.setAt(edits.item(sim, studio.selection.kind, studio.selection.id), path, value), {
    flash: true,
    ...options
  });
const onTask = (f) =>
  edit(
    (sim) =>
      f(edits.item(sim, 'task', studio.selection.id), studio.model.taskById.get(studio.selection.id), sim),
    {
      flash: true
    }
  );
const refuse = (text) => {
  toast(text);
  render();
};
function renameId(next) {
  const { kind, id } = studio.selection;
  const to = String(next).trim();
  if (to === id) return;
  if (!ID_PATTERN.test(to))
    return refuse('An ID uses small letters, numbers and underscores, and starts with a letter.');
  if (kind !== 'element' && edits.itemsOf(structuredClone(studio.model.sim), kind).some((x) => x?.id === to))
    return refuse(`Another ${edits.NOUN[kind]} already has the ID ${to}.`);
  let result;
  const { start, ...sources } = studio.project.files;
  if (kind === 'element') {
    if (
      studio.model.displays
        .find((display) => display.id === studio.displayId)
        ?.rectangles.some((x) => x.id === to)
    )
      return refuse(`Another element already has the ID ${to}.`);
    studio.selection = { kind, id: to };
    edit((sim) => edits.renameElement(edits.item(sim, 'display', studio.displayId), id, to), { flash: true });
    return;
  }
  studio.selection = { kind, id: to };
  if (studio.displayId === id) studio.displayId = to;
  edit(
    (sim) => {
      result = edits.rename(sim, sources, kind, id, to);
    },
    { flash: true, sources: () => result.sources }
  );
  toast(result.count ? `Renamed, and updated ${plural(result.count, 'reference')}.` : 'Renamed.');
}
function removeSelected() {
  const selection = studio.selection;
  if (!selection || !studio.model) return;
  if (selection.kind === 'element') return panels.removeElements?.();
  const it = now();
  if (!it) return;
  const name =
    selection.kind === 'task' ? studio.model.taskById.get(selection.id).name : it.name || humanise(it.id);
  const { undo } = panels;
  studio.selection = null;
  edit((sim) => edits.remove(sim, selection.kind, selection.id, studio.model), { flash: true });
  toast(`Deleted ${name}.`, { text: 'Undo', run: undo });
}
function duplicateSelected() {
  const selection = studio.selection;
  if (!selection || !studio.model) return;
  if (selection.kind === 'element') return panels.duplicateElements?.();
  const id = edit((sim) => edits.duplicate(sim, selection.kind, selection.id, studio.model.frame), {
    flash: true
  });
  if (id) choose(selection.kind, id);
}
export function itemMenu(_, event) {
  const kind = studio.selection.kind;
  menu(
    event,
    [
      { text: 'Show in source', icon: 'code', run: () => panels.reveal() },
      kind !== 'connection' && { text: 'Duplicate', icon: 'copy', key: '⌘D', run: duplicateSelected },
      kind === 'task' && {
        text: 'Go to its start',
        icon: 'clock',
        run: () => panels.goto(studio.model.taskById.get(studio.selection.id).start)
      },
      ...panels.extras(kind),
      '-',
      { text: 'Delete', icon: 'trash', key: '⌫', run: removeSelected }
    ].filter(Boolean)
  );
}
function reserve() {
  const model = studio.model;
  const list = model.objects.filter((object) =>
    /equipment|resource|service/.test(edits.baseType(model.sim, object.type))
  );
  const all = [
    ...list,
    ...model.objects.filter((object) => !list.includes(object) && object.type !== 'actor')
  ];
  if (!all.length) return toast('Add equipment or a resource first.');
  dialog({
    title: 'Reserve something',
    body: html`${field('What', select(null, all.map(byName), all[0].id, { name: 'resource' }))}${group(
      'How much',
      html`<div class="choice">
        <label
          ><input type="radio" name="mode" value="exclusive" checked /><span>All of it</span
          ><small>No other task can use it until this one finishes.</small></label
        ><label><input type="radio" name="mode" value="capacity" /><span>Part of its capacity</span></label>
      </div>`
    )}${field('Amount, for part of its capacity', input(null, '1', { name: 'amount', number: true }))}`,
    foot: html`${btn('dismiss', 'Cancel', { cls: 'line' })}${btn(null, 'Reserve', { cls: 'main', type: 'submit' })}`,
    submit: (form) => {
      onTask((task) => {
        (Array.isArray(task.reservations) ? task.reservations : (task.reservations = [])).push({
          resource: form.get('resource'),
          mode: form.get('mode'),
          ...(form.get('mode') === 'capacity' ? { amount: +form.get('amount') || 1 } : {})
        });
      });
      return true;
    }
  });
}
const addProperty = () =>
  dialog({
    title: 'Add a property',
    body: html`<div class="two">
      ${field('Name', input(null, '', { name: 'name', focus: true, placeholder: 'For example, Temperature' }))}${field('Value', input(null, '', { name: 'value' }))}
    </div>`,
    foot: html`${btn('dismiss', 'Cancel', { cls: 'line' })}${btn(null, 'Add', { cls: 'main', type: 'submit' })}`,
    submit: (data, handle) => {
      const property = slug(data.get('name'));
      if (!property) {
        handle.error('Give the property a name.');
        return false;
      }
      if (now().properties?.[property] !== undefined) {
        handle.error('This object already has that property.');
        return false;
      }
      setField(['properties', property], typed(data.get('value')) ?? '');
      return true;
    }
  });

export const acts = {
  side: (id) => {
    studio.sidePanel = id;
    render();
  },
  'side-close': () => {
    studio.sidePanel = 'inspector';
    render();
  },
  source: () => {
    studio.sidePanel = studio.sidePanel === 'source' ? 'inspector' : 'source';
    studio.file = studio.selection && studio.selection.kind !== 'task' ? 'start' : studio.file;
    render();
  },
  agent: () => {
    studio.sidePanel = studio.sidePanel === 'agent' ? 'inspector' : 'agent';
    render();
  },
  inspect: (id) => {
    studio.inspect = id;
    render();
  },
  'item-menu': itemMenu,
  delete: removeSelected,
  'duplicate-item': duplicateSelected,
  link: (_, event) => {
    const model = studio.model;
    const task = model.taskById.get(studio.selection.id);
    const blocked = edits.dependents(model.sim, task.id);
    menu(
      event,
      model.tasks
        .filter(
          (other) =>
            !blocked.has(other.id) &&
            !task.all.includes(other.id) &&
            !task.any.includes(other.id) &&
            !other.made
        )
        .map((other) => ({
          text: other.name,
          icon: 'task',
          key: other.scheduled ? label(model, other.start) : '',
          run: () =>
            onTask((raw) => {
              const waits = edits.dependencies(raw);
              if (waits.any.length && !waits.all.length) waits.any.push(other.id);
              else waits.all.push(other.id);
              edits.setDependencies(raw, waits);
            })
        }))
    );
  },
  unlink: (id) =>
    onTask((raw, task) => {
      const waits = edits.dependencies(raw);
      edits.setDependencies(raw, {
        all: waits.all.filter((x) => x !== id),
        any: waits.any.filter((x) => x !== id)
      });
      if (!raw.depends_on && raw.start == null) edits.setStart(raw, studio.model.frame, task.start ?? 480);
    }),
  starts: (how) => {
    const model = studio.model;
    const task = model.taskById.get(studio.selection.id);
    const waits = task.all.length + task.any.length > 0;
    if (how === (waits ? 'after' : 'at')) return;
    if (how === 'at')
      return onTask((raw) => {
        edits.setDependencies(raw, {});
        edits.setStart(raw, model.frame, task.start ?? 480);
      });
    const blocked = edits.dependents(model.sim, task.id);
    const prev =
      model.timed
        .filter((other) => !blocked.has(other.id) && !other.made && other.end <= (task.start ?? Infinity))
        .sort((a, b) => b.end - a.end)[0] || model.tasks.find((task) => !blocked.has(task.id));
    if (!prev) return refuse('There is no other task to wait for.');
    onTask((raw) => {
      edits.setDependencies(raw, { all: [prev.id] });
      if (prev.end >= task.start) delete raw.start;
    });
  },
  'start-asap': () =>
    onTask((raw) => {
      delete raw.start;
    }),
  reserve,
  unreserve: (i) =>
    onTask((raw) => {
      raw.reservations.splice(+i, 1);
      if (!raw.reservations.length) delete raw.reservations;
    }),
  'add-prop': addProperty,
  'drop-prop': (property) =>
    edit(
      (sim) => {
        delete edits.item(sim, 'object', studio.selection.id).properties[property];
      },
      { flash: true }
    ),
  'edit-changes': (id) => panels.editChanges(id)
};
export const sets = {
  id: renameId,
  name: (value) => {
    const trimmed = value.trim();
    if (studio.selection.kind === 'task')
      return setField('name', trimmed && trimmed !== humanise(studio.selection.id) ? trimmed : undefined);
    if (!trimmed) return refuse('It needs a name.');
    setField('name', trimmed);
  },
  emoji: (value) => setField('emoji', value.trim()),
  description: (value) => setField('description', value.trim()),
  location: (value) => setField('location', value),
  performer: (value) => setField('actor_id', value),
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
    if (next === null) return refuse(`${field[1]} needs a number.`);
    setField(['properties', property], next === '' && was === undefined ? undefined : next);
  },
  duration: (value) => {
    const n = readDuration(value);
    if (!(n > 0)) return refuse('Enter a length of time, such as 30 or 1h 15m.');
    onTask((raw) => edits.setDuration(raw, n));
  },
  ends: (value) => {
    const clock = parseClock(value);
    const task = studio.model.taskById.get(studio.selection.id);
    if (clock == null) return refuse('Enter a time, such as 14:30.');
    let end = Math.floor(task.start / DAY) * DAY + clock;
    while (end <= task.start) end += DAY;
    onTask((raw) => edits.setDuration(raw, end - task.start));
  },
  start: (value) => {
    const clock = parseClock(value);
    const task = studio.model.taskById.get(studio.selection.id);
    if (clock == null) return refuse('Enter a time, such as 09:30.');
    onTask((raw) =>
      edits.setStart(raw, studio.model.frame, Math.floor((task.start ?? 0) / DAY) * DAY + clock)
    );
  },
  day: (value) => {
    const length = Math.round(+value);
    const task = studio.model.taskById.get(studio.selection.id);
    if (!(length >= 1)) return refuse('Days count from 1.');
    onTask((raw) =>
      edits.setStart(raw, studio.model.frame, (length - 1) * DAY + ((((task.start ?? 0) % DAY) + DAY) % DAY))
    );
  },
  date: (value) => {
    const task = studio.model.taskById.get(studio.selection.id);
    const days = Math.round(
      (Date.parse(`${value}T12:00:00Z`) -
        Date.parse(`${studio.model.frame.date(720).toISOString().slice(0, 10)}T12:00:00Z`)) /
        86400000
    );
    if (!Number.isFinite(days)) return refuse('Choose a date.');
    onTask((raw) =>
      edits.setStart(raw, studio.model.frame, days * DAY + ((((task.start ?? 0) % DAY) + DAY) % DAY))
    );
  },
  join: (how) =>
    onTask((raw) => {
      const task = edits.dependencies(raw);
      const ids = [...task.all, ...task.any];
      edits.setDependencies(raw, how === 'any' ? { any: ids } : { all: ids });
    })
};
