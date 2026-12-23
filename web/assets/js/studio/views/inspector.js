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
import { S, edit, render, select as choose, openProblems } from '../session.js';
import { STATUS_WORDS, label, objectAt, status, whereIs, DAY } from '../model.js';
import { clockAt, readDuration } from '../calendar.js';
import { code, glyph, hue, ring, who } from '../parts.js';
import * as E from '../edit.js';
import { humanise, ID, minutes, parseClock, plural, prop, show, showAs, slug, symbol } from '../format.js';
import { performersOf } from './timeline.js';
import { panels } from './panels.js';

const byName = (l) => [l.id, l.name || humanise(l.id)];
const nowhere = ['', 'Nowhere in particular'];
const word = (m, e) =>
  e.property === 'location' ? (e.to ? m.place(e.to) : 'nowhere') : showAs(e.property, e.to);
const moved = (m, e) =>
  html`${e.from === undefined ? '' : html`${e.property === 'location' ? m.place(e.from) : show(e.from)}${icon('arrow')}`}<b
      >${word(m, e)}</b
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
    ${tabs('Side panel', [['inspector', 'Inspector'], ...(S.screen === 'editor' ? [] : [['source', 'Source']]), ['agent', 'Agent']], S.side, 'side')}${btn('side-close', '', { icon: 'x', cls: 'icon', label: 'Close the panel' })}
  </div>`;

export function side(m) {
  const body =
    S.side === 'source' ? panels.source() : S.side === 'agent' ? panels.agent() : m ? inspector(m) : '';
  return html`<i
      class="split"
      role="separator"
      tabindex="0"
      aria-orientation="${S.dock === 'bottom' && S.side === 'source' ? 'horizontal' : 'vertical'}"
      aria-label="Resize the panel"
      aria-valuenow="${S.sideWidth[S.side]}"
      aria-valuemin="280"
      aria-valuemax="900"
      data-split="side"
    ></i
    >${S.side === 'inspector' ? '' : modes()}${body}`;
}
function inspector(m) {
  const s = S.sel;
  if (!s) return moment(m);
  const f =
    {
      task: () => taskPanel(m, m.taskById.get(s.id)),
      object: () => objectPanel(m, m.byId.get(s.id)),
      location: () =>
        panels.location(
          m,
          m.locations.find((l) => l.id === s.id)
        )
    }[s.kind] || (() => panels[s.kind]?.(m, s));
  return f() || moment(m);
}

/* ---------- The moment ---------- */
const running = (m, x) =>
  html`<button type="button" class="entry ${hue(x.who)}" data-act="select-task" data-arg="${x.id}">
    ${who(x.who)}<b>${x.name}</b><span class="t">to ${clockAt(m.frame, x.end)}</span
    ><span class="d">${x.performer}</span><span class="meter" data-meter="${x.id}"><i></i></span>
  </button>`;
function moment(m) {
  const t = S.t;
  const on = m.timed.filter((x) => status(x, t) === 'active');
  const next = m.timed.filter((x) => x.start > t).slice(0, on.length ? 2 : 3);
  const plain =
    m.events.findLast((e) => e.t <= t && typeof e.to !== 'number') || m.events.findLast((e) => e.t <= t);
  const at = plain?.t;
  const last = m.events.filter((e) => e.t === at);
  const broke = openProblems().filter((p) => p.time != null && Math.abs(p.time - t) < 0.5);
  return html`<header class="side-head">
      <h2>At <span data-moment>${label(m, t)}</span></h2>
    </header>
    <div class="side-body">
      ${broke.map(
        (p) =>
          html`<div class="sec">
            <button type="button" class="entry bad" data-act="problem" data-arg="${p.key}">
              ${icon('problem')}<b>A problem starts here</b><span></span><span class="d">${p.said}</span>
            </button>
          </div>`
      )}
      <div class="sec">
        <h3>Happening now</h3>
        ${on.length ? on.map((x) => running(m, x)) : html`<p class="soft">${!m.timed.length ? 'There are no tasks yet.' : t >= m.t1 ? 'The run has finished.' : 'No task is active.'}</p>`}
      </div>
      ${
        last.length
          ? html`<div class="sec">
              <h3>Last change<span>${label(m, at)}</span></h3>
              <ul class="list">
                ${last.slice(0, 8).map(
                  (e) =>
                    html`<li>
                      <button type="button" class="entry" data-act="select-object" data-arg="${e.object}">
                        ${glyph(m.byId.get(e.object))}<span>${m.nameOf(e.object)}</span><span></span
                        ><span class="d">${prop(e.property).name}: ${moved(m, e)}</span>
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
              ${next.map((x) => html`<button type="button" class="entry" data-act="go-time" data-arg="${x.start}" data-tip="Go to ${label(m, x.start)}">${who(x.who)}<span>${x.name}</span><span class="t">${label(m, x.start)}</span><span class="d">${x.performer}</span></button>`)}
            </div>`
          : ''
      }
    </div>`;
}

/* ---------- A task ---------- */
function taskPanel(m, t) {
  if (!t) return null;
  const raw = t.raw;
  const people = performersOf(m);
  const state = STATUS_WORDS[status(t, S.t)] || '';
  const known = !t.by || people.some((p) => p.id === t.by);
  const waits = [...t.all, ...t.any].length > 0;
  const blocked = E.dependents(m.sim, t.id);
  const free = m.tasks.filter(
    (x) => !blocked.has(x.id) && !t.all.includes(x.id) && !t.any.includes(x.id) && !x.made
  );
  const day = Math.floor((t.start ?? 0) / DAY);
  const problems = openProblems().filter(
    (p) => p.context?.task_id === t.id || p.violation?.tasks?.includes?.(t.id)
  );
  const sub = t.ok
    ? `${label(m, t.start)} to ${m.multi && Math.floor(t.end / DAY) !== day ? label(m, t.end) : clockAt(m.frame, t.end)}, ${state.toLowerCase()}`
    : 'Not scheduled';
  if (t.made)
    return html`${head(t.name, sub, false)}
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
      ><span class="cut">${m.taskById.get(id)?.name || humanise(id)}</span
      ><button
        type="button"
        data-act="unlink"
        data-arg="${id}"
        aria-label="Stop waiting for ${m.taskById.get(id)?.name || humanise(id)}"
      >
        ${icon('x')}
      </button></span
    >`;
  return html`${head(html`${t.emoji ? `${t.emoji} ` : ''}${t.name}`, sub)}
    <div class="side-body">
      ${problems.map(
        (p) =>
          html`<div class="sec">
            <button type="button" class="entry bad" data-act="problem" data-arg="${p.key}">
              ${icon('problem')}<b>${p.said}</b>
            </button>
          </div>`
      )}
      <div class="sec form">
        <div class="with-start">
          ${field('Icon', input('emoji', raw.emoji || '', { max: 8, label: 'Icon, one emoji' }))}${field('Name', input('name', t.name, { max: 200 }))}
        </div>
        ${group('Performer', html`<div class="with-start tagged">${who(t.who)}${t.chosen ? html`<span class="soft">Chosen at run time. Edit the rule in the source.</span>` : select('performer', [['', 'Nobody yet'], ...(known ? [] : [[t.by, `${t.by} (missing)`]]), ...people.map(byName)], t.by, { label: 'Performer' })}</div>`)}
        <div class="two">
          ${field('Duration', input('duration', t.ok ? minutes(t.end - t.start) : String(raw.duration ?? ''), {}))}${field('Ends', input('ends', t.ok ? clockAt(m.frame, t.end) : '', { disabled: !t.ok }))}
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
                      ${t.all.map((id) => token(id))}${t.any.map((id) => token(id))}${free.length ? btn('link', '', { icon: 'plus', cls: 'icon', label: 'Wait for another task', menu: true }) : ''}
                    </div>
                    ${
                      t.all.length + t.any.length > 1
                        ? select(
                            'join',
                            [
                              ['all', 'When all of them finish'],
                              ['any', 'When any one finishes']
                            ],
                            t.any.length && !t.all.length ? 'any' : 'all',
                            { label: 'How many must finish' }
                          )
                        : ''
                    }${raw.start != null ? html`<div class="with-end">${input('start', t.ok ? clockAt(m.frame, t.start) : '', { label: 'Not before' })}${btn('start-asap', 'As soon as it can', { cls: 'line' })}</div>` : ''}`
                : html`<div class="${m.multi || m.frame.dated ? 'two' : ''}">
                    ${m.frame.dated ? input('date', t.ok ? new Date(m.frame.date(day * DAY + 720)).toISOString().slice(0, 10) : '', { type: 'date', label: 'Date' }) : m.multi ? input('day', day + 1, { label: 'Day', unit: 'day' }) : ''}${input('start', t.ok ? clockAt(m.frame, t.start) : '', { label: 'Start time', placeholder: '09:30' })}
                  </div>`
            }
          </div>`
        )}
        ${field('Location', select('location', [nowhere, ...m.locations.map(byName)], t.location || ''))}
        ${group('Reserves', html`<div class="tokens">${t.reservations.map((r, i) => html`<span class="token"><span class="cut">${m.nameOf(r.resource)}${r.mode === 'capacity' ? `, ${r.amount ?? '?'}` : ''}</span><button type="button" data-act="unreserve" data-arg="${i}" aria-label="Stop reserving ${m.nameOf(r.resource)}">${icon('x')}</button></span>`)}${btn('reserve', t.reservations.length ? '' : 'Reserve something', { icon: 'plus', cls: t.reservations.length ? 'icon' : 'line', label: t.reservations.length ? 'Reserve something else' : null })}</div>`, { hint: t.reservations.length ? '' : 'Equipment or a place that no other task can use meanwhile.' })}
        ${field('Description', area('description', raw.description || '', { rows: 3 }))}
      </div>
      <div class="sec">
        <h3>Changes${btn('edit-changes', t.source ? 'Edit' : 'Write', { cls: 'link', arg: t.id })}</h3>
        ${t.source ? code(trim(t.source.text)) : html`<p class="soft">This task changes nothing yet. Write what is different when it starts or finishes.</p>`}
      </div>
      <div class="sec form">${idField(t.id)}</div>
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
function objectPanel(m, o) {
  if (!o) return null;
  const t = S.t;
  const own = !o.made;
  const at = whereIs(m, o.id, t);
  const person = m.performers.find((p) => p.id === o.id);
  const kind = S.inspect === 'start' && !own ? 'now' : S.inspect;
  return html`${head(html`${symbol(o.emoji) ? `${symbol(o.emoji)} ` : ''}${o.name || humanise(o.id)}`, `${humanise(o.type)}${at ? ` in ${m.place(at)}` : ''}${own ? '' : ', created during the run'}`, own)}
    <div class="side-tabs">
      ${pick('Show', [['now', `At ${m.multi ? clockAt(m.frame, t) : label(m, t)}`], ...(own ? [['start', 'Starting State']] : []), ['log', 'History']], kind, 'inspect', 'wide')}
    </div>
    <div class="side-body">
      ${kind === 'now' ? objectNow(m, o, person) : kind === 'log' ? objectLog(m, o) : objectForm(m, o)}
    </div>`;
}
function objectNow(m, o, person) {
  const t = S.t;
  const live = objectAt(m, o.id, t);
  const order = (s) => (s.property === 'state' ? 0 : s.points.length > 1 ? 1 : 2);
  const on = m.timed.filter(
    (x) => status(x, t) === 'active' && (x.by === o.id || x.reservations.some((r) => r.resource === o.id))
  );
  const still = m.run ? [] : Object.entries(o.properties || {});
  return html`${on.length ? html`<div class="sec">${on.map((x) => running(m, x))}</div>` : ''}
    <div class="sec">
      <dl class="facts">
        ${live
          .sort((a, b) => order(a) - order(b))
          .filter((s) => s.now.v !== undefined)
          .map((s) => {
            const since = s.now.t !== -Infinity && s.now.t >= m.t0;
            return html`<dt>${prop(s.property).name}</dt>
              <dd class="${since ? 'live' : ''}">
                ${s.property === 'location' ? m.place(s.now.v) : showAs(s.property, s.now.v)}${since ? html`<small>since ${label(m, s.now.t)}</small>` : ''}
              </dd>`;
          })}${still.map(
          ([k, v]) =>
            html`<dt>${prop(k).name}</dt>
              <dd>${showAs(k, v)}</dd>`
        )}
      </dl>
    </div>
    ${
      person
        ? html`<div class="sec">
            <h3>Work<span>${minutes(person.busy)}</span></h3>
            ${person.tasks.slice(0, 30).map((x) => html`<button type="button" class="entry" data-act="select-task" data-arg="${x.id}">${ring(x, t)}<span>${x.name}</span><span class="t">${label(m, x.start)}</span></button>`)}
          </div>`
        : ''
    }`;
}
function objectLog(m, o) {
  const t = S.t;
  const log = compress(m.events.filter((e) => e.object === o.id));
  if (!log.length)
    return html`<div class="sec"><p class="soft">Nothing changes this object during the run.</p></div>`;
  return html`<div class="sec">
    <ul class="list">
      ${log.slice(0, 200).map(
        (e) =>
          html`<li>
            <button type="button" class="entry" data-act="go-time" data-arg="${e.t}">
              ${icon('clock', e.t > t ? 'faint' : '')}<span>${prop(e.property).name}</span
              ><span class="t">${label(m, e.t)}</span
              ><span class="d"
                >${e.many ? html`between <b>${showAs(e.property, e.lo)}</b> and <b>${showAs(e.property, e.hi)}</b> until ${label(m, e.last)}` : moved(m, e)}</span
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
  for (const e of log) {
    const p = out.find(
      (x) => x.property === e.property && typeof e.to === 'number' && Math.abs(x.last - e.t + 1) < 1e-6
    );
    if (p) {
      p.last = e.t;
      p.lo = Math.min(p.lo, e.to);
      p.hi = Math.max(p.hi, e.to);
      p.many = true;
    } else
      out.push({ ...e, last: e.t, lo: Math.min(e.from ?? e.to, e.to), hi: Math.max(e.from ?? e.to, e.to) });
  }
  return out;
}
function objectForm(m, o) {
  const sim = m.sim;
  const raw = E.item(sim, 'object', o.id);
  if (!raw) return '';
  const props = raw.properties || {};
  const known = E.fieldsOf(sim, raw.type);
  const types = E.typesOf(sim, S.project.settings);
  const libs = E.librariesOf(sim);
  const lib = libs[raw.state_library];
  const used = new Set(['state', ...known.map((f) => f[0])]);
  const control = ([k, , kind, unit]) =>
    kind === 'display'
      ? select('prop', [['', 'None'], ...m.displays.map(byName)], props[k] ?? '', { arg: k })
      : kind === 'boolean'
        ? select(
            'prop',
            [
              ['true', 'Yes'],
              ['false', 'No']
            ],
            String(props[k] ?? false),
            { arg: k }
          )
        : input(
            'prop',
            props[k] !== null && typeof props[k] === 'object' ? JSON.stringify(props[k]) : (props[k] ?? ''),
            { arg: k, number: kind === 'number', unit, placeholder: kind === 'number' ? '' : undefined }
          );
  const extra = Object.entries(props).filter(([k]) => !used.has(k));
  const states = lib?.states || [];
  return html`<div class="sec form">
      <div class="with-start">
        ${field('Icon', input('emoji', raw.emoji || '', { max: 8, label: 'Icon, one emoji' }))}${field('Name', input('name', raw.name || '', { max: 200 }))}
      </div>
      <div class="two">
        ${field('Type', select('type', [...types.map((x) => [x[0], x[1]]), ...(types.some((x) => x[0] === raw.type) ? [] : [[raw.type, `${raw.type} (unknown)`]])], raw.type))}${field('Location', select('location', [nowhere, ...m.locations.map(byName)], raw.location || ''))}
      </div>
      ${field('State when the run starts', lib ? select('prop', [...(states.includes(props.state) ? [] : [[props.state ?? '', show(props.state ?? 'Not set')]]), ...states.map((s) => [s, show(s)])], props.state, { arg: 'state' }) : input('prop', props.state ?? '', { arg: 'state' }))}
      ${pairs(known).map((row) => html`<div class="${row.length > 1 ? 'two' : ''}">${row.map((f) => field(f[1], control(f), { hint: f[4] }))}</div>`)}
    </div>
    <div class="sec form">
      ${extra.map(([k, v]) => group(prop(k).name, html`<div class="with-end">${input('prop', v !== null && typeof v === 'object' ? JSON.stringify(v) : String(v), { arg: k, label: prop(k).name, unit: prop(k).unit })}${btn('drop-prop', '', { icon: 'x', cls: 'icon', label: `Remove ${prop(k).name}`, arg: k })}</div>`))}${btn('add-prop', 'Add a property', { icon: 'plus', cls: 'line' })}
    </div>
    <div class="sec form">
      ${field('State Library', select('library', [['', 'None'], ...Object.keys(libs).map((k) => [k, humanise(k)])], raw.state_library || ''), { hint: Object.keys(libs).length ? 'The states this object can be in, and a picture for each.' : 'Create one in Assets to give each state a picture.' })}${lib && Object.keys(lib.appearances || {}).length ? field('Appearance', select('appearance', [['', 'None'], ...Object.keys(lib.appearances).map((k) => [k, humanise(k)])], raw.appearance || '')) : ''}${idField(raw.id)}
    </div>`;
}
const pairs = (l) => l.reduce((a, x, i) => (i % 2 ? a.at(-1).push(x) : a.push([x]), a), []);
/* Text in a property box, as the value it most plainly means. */
export function typed(text, was) {
  const s = String(text).trim();
  if (typeof was === 'string' && !/^[[{]/.test(s)) return s;
  if (s === '') return undefined;
  if (s === 'true' || s === 'yes') return true;
  if (s === 'false' || s === 'no') return false;
  if (/^-?\d+(\.\d+)?$/.test(s)) return +s;
  if (/^[[{]/.test(s)) {
    try {
      return JSON.parse(s);
    } catch {
      /* Plain text after all. */
    }
  }
  return s;
}

/* ---------- What the fields do ---------- */
const now = () => E.item(S.m.sim, S.sel.kind, S.sel.id);
export const set = (path, value, o = {}) =>
  edit((sim) => E.put(E.item(sim, S.sel.kind, S.sel.id), path, value), { flash: true, ...o });
const onTask = (f) =>
  edit((sim) => f(E.item(sim, 'task', S.sel.id), S.m.taskById.get(S.sel.id), sim), { flash: true });
const refuse = (text) => {
  toast(text);
  render();
};
function renameId(next) {
  const { kind, id } = S.sel;
  const to = String(next).trim();
  if (to === id) return;
  if (!ID.test(to))
    return refuse('An ID uses small letters, numbers and underscores, and starts with a letter.');
  if (kind !== 'element' && E.itemsOf(structuredClone(S.m.sim), kind).some((x) => x?.id === to))
    return refuse(`Another ${E.NOUN[kind]} already has the ID ${to}.`);
  let r;
  const { start, ...sources } = S.project.files;
  if (kind === 'element') {
    if (S.m.displays.find((d) => d.id === S.display)?.rectangles.some((x) => x.id === to))
      return refuse(`Another element already has the ID ${to}.`);
    S.sel = { kind, id: to };
    edit((sim) => E.renameElement(E.item(sim, 'display', S.display), id, to), { flash: true });
    return;
  }
  S.sel = { kind, id: to };
  if (S.display === id) S.display = to;
  edit(
    (sim) => {
      r = E.rename(sim, sources, kind, id, to);
    },
    { flash: true, sources: () => r.sources }
  );
  toast(r.count ? `Renamed, and updated ${plural(r.count, 'reference')}.` : 'Renamed.');
}
function removeSelected() {
  const s = S.sel;
  if (!s || !S.m) return;
  if (s.kind === 'element') return panels.removeElements?.();
  const it = now();
  if (!it) return;
  const name = s.kind === 'task' ? S.m.taskById.get(s.id).name : it.name || humanise(it.id);
  const { undo } = panels;
  S.sel = null;
  edit((sim) => E.remove(sim, s.kind, s.id, S.m), { flash: true });
  toast(`Deleted ${name}.`, { text: 'Undo', run: undo });
}
function duplicateSelected() {
  const s = S.sel;
  if (!s || !S.m) return;
  if (s.kind === 'element') return panels.duplicateElements?.();
  const id = edit((sim) => E.duplicate(sim, s.kind, s.id, S.m.frame), { flash: true });
  if (id) choose(s.kind, id);
}
export function itemMenu(_, e) {
  const k = S.sel.kind;
  menu(
    e,
    [
      { text: 'Show in source', icon: 'code', run: () => panels.reveal() },
      k !== 'connection' && { text: 'Duplicate', icon: 'copy', key: '⌘D', run: duplicateSelected },
      k === 'task' && {
        text: 'Go to its start',
        icon: 'clock',
        run: () => panels.goto(S.m.taskById.get(S.sel.id).start)
      },
      ...panels.extras(k),
      '-',
      { text: 'Delete', icon: 'trash', key: '⌫', run: removeSelected }
    ].filter(Boolean)
  );
}
function reserve() {
  const m = S.m;
  const list = m.objects.filter((o) => /equipment|resource|service/.test(E.baseType(m.sim, o.type)));
  const all = [...list, ...m.objects.filter((o) => !list.includes(o) && o.type !== 'actor')];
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
    submit: (d) => {
      onTask((t) => {
        (Array.isArray(t.reservations) ? t.reservations : (t.reservations = [])).push({
          resource: d.get('resource'),
          mode: d.get('mode'),
          ...(d.get('mode') === 'capacity' ? { amount: +d.get('amount') || 1 } : {})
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
    submit: (data, d) => {
      const k = slug(data.get('name'));
      if (!k) {
        d.error('Give the property a name.');
        return false;
      }
      if (now().properties?.[k] !== undefined) {
        d.error('This object already has that property.');
        return false;
      }
      set(['properties', k], typed(data.get('value')) ?? '');
      return true;
    }
  });

export const acts = {
  side: (id) => {
    S.side = id;
    render();
  },
  'side-close': () => {
    S.side = 'inspector';
    render();
  },
  source: () => {
    S.side = S.side === 'source' ? 'inspector' : 'source';
    S.file = S.sel && S.sel.kind !== 'task' ? 'start' : S.file;
    render();
  },
  agent: () => {
    S.side = S.side === 'agent' ? 'inspector' : 'agent';
    render();
  },
  inspect: (id) => {
    S.inspect = id;
    render();
  },
  'item-menu': itemMenu,
  delete: removeSelected,
  'duplicate-item': duplicateSelected,
  link: (_, e) => {
    const m = S.m;
    const t = m.taskById.get(S.sel.id);
    const blocked = E.dependents(m.sim, t.id);
    menu(
      e,
      m.tasks
        .filter((x) => !blocked.has(x.id) && !t.all.includes(x.id) && !t.any.includes(x.id) && !x.made)
        .map((x) => ({
          text: x.name,
          icon: 'task',
          key: x.ok ? label(m, x.start) : '',
          run: () =>
            onTask((raw) => {
              const d = E.dependencies(raw);
              if (d.any.length && !d.all.length) d.any.push(x.id);
              else d.all.push(x.id);
              E.setDependencies(raw, d);
            })
        }))
    );
  },
  unlink: (id) =>
    onTask((raw, t) => {
      const d = E.dependencies(raw);
      E.setDependencies(raw, { all: d.all.filter((x) => x !== id), any: d.any.filter((x) => x !== id) });
      if (!raw.depends_on && raw.start == null) E.setStart(raw, S.m.frame, t.start ?? 480);
    }),
  starts: (how) => {
    const m = S.m;
    const t = m.taskById.get(S.sel.id);
    const waits = t.all.length + t.any.length > 0;
    if (how === (waits ? 'after' : 'at')) return;
    if (how === 'at')
      return onTask((raw) => {
        E.setDependencies(raw, {});
        E.setStart(raw, m.frame, t.start ?? 480);
      });
    const blocked = E.dependents(m.sim, t.id);
    const prev =
      m.timed
        .filter((x) => !blocked.has(x.id) && !x.made && x.end <= (t.start ?? Infinity))
        .sort((a, b) => b.end - a.end)[0] || m.tasks.find((x) => !blocked.has(x.id));
    if (!prev) return refuse('There is no other task to wait for.');
    onTask((raw) => {
      E.setDependencies(raw, { all: [prev.id] });
      if (prev.end >= t.start) delete raw.start;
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
  'drop-prop': (k) =>
    edit(
      (sim) => {
        delete E.item(sim, 'object', S.sel.id).properties[k];
      },
      { flash: true }
    ),
  'edit-changes': (id) => panels.editChanges(id)
};
export const sets = {
  id: renameId,
  name: (v) => {
    const s = v.trim();
    if (S.sel.kind === 'task') return set('name', s && s !== humanise(S.sel.id) ? s : undefined);
    if (!s) return refuse('It needs a name.');
    set('name', s);
  },
  emoji: (v) => set('emoji', v.trim()),
  description: (v) => set('description', v.trim()),
  location: (v) => set('location', v),
  performer: (v) => set('actor_id', v),
  library: (v) =>
    edit(
      (sim) => {
        const o = E.item(sim, 'object', S.sel.id);
        E.put(o, 'state_library', v);
        const lib = E.librariesOf(sim)[v];
        if (!lib) delete o.appearance;
        else {
          const looks = Object.keys(lib.appearances || {});
          if (!looks.includes(o.appearance)) E.put(o, 'appearance', looks[0]);
          if (lib.states?.length && !lib.states.includes(o.properties?.state))
            E.put(o, 'properties.state', lib.states[0]);
        }
      },
      { flash: true }
    ),
  appearance: (v) => set('appearance', v),
  type: (v) =>
    edit(
      (sim) => {
        const o = E.item(sim, 'object', S.sel.id);
        const extra = (S.project.settings.customObjectTypes || []).find((x) => x?.id === v);
        if (extra && !sim.type_definitions?.[v])
          (sim.type_definitions ||= {})[v] = { extends: extra.baseType || 'resource', name: extra.label };
        o.type = v;
        for (const [k, d] of Object.entries(E.requiredProperties(sim, v)))
          if (o.properties?.[k] === undefined) E.put(o, ['properties', k], d);
      },
      { flash: true }
    ),
  prop: (v, el) => {
    const k = el.dataset.arg;
    const was = now().properties?.[k];
    const f = E.fieldsOf(S.m.sim, now().type).find((x) => x[0] === k);
    const next =
      f?.[2] === 'boolean'
        ? v === 'true'
        : f?.[2] === 'number' && v.trim() !== '' && Number.isFinite(+v)
          ? +v
          : f?.[2] === 'number' && v.trim() !== ''
            ? null
            : typed(v, f?.[2] === 'text' ? (was ?? '') : was);
    if (next === null) return refuse(`${f[1]} needs a number.`);
    set(['properties', k], next === '' && was === undefined ? undefined : next);
  },
  duration: (v) => {
    const n = readDuration(v);
    if (!(n > 0)) return refuse('Enter a length of time, such as 30 or 1h 15m.');
    onTask((raw) => E.setDuration(raw, n));
  },
  ends: (v) => {
    const c = parseClock(v);
    const t = S.m.taskById.get(S.sel.id);
    if (c == null) return refuse('Enter a time, such as 14:30.');
    let end = Math.floor(t.start / DAY) * DAY + c;
    while (end <= t.start) end += DAY;
    onTask((raw) => E.setDuration(raw, end - t.start));
  },
  start: (v) => {
    const c = parseClock(v);
    const t = S.m.taskById.get(S.sel.id);
    if (c == null) return refuse('Enter a time, such as 09:30.');
    onTask((raw) => E.setStart(raw, S.m.frame, Math.floor((t.start ?? 0) / DAY) * DAY + c));
  },
  day: (v) => {
    const n = Math.round(+v);
    const t = S.m.taskById.get(S.sel.id);
    if (!(n >= 1)) return refuse('Days count from 1.');
    onTask((raw) => E.setStart(raw, S.m.frame, (n - 1) * DAY + ((((t.start ?? 0) % DAY) + DAY) % DAY)));
  },
  date: (v) => {
    const t = S.m.taskById.get(S.sel.id);
    const days = Math.round(
      (Date.parse(`${v}T12:00:00Z`) -
        Date.parse(`${S.m.frame.date(720).toISOString().slice(0, 10)}T12:00:00Z`)) /
        86400000
    );
    if (!Number.isFinite(days)) return refuse('Choose a date.');
    onTask((raw) => E.setStart(raw, S.m.frame, days * DAY + ((((t.start ?? 0) % DAY) + DAY) % DAY)));
  },
  join: (how) =>
    onTask((raw) => {
      const d = E.dependencies(raw);
      const ids = [...d.all, ...d.any];
      E.setDependencies(raw, how === 'any' ? { any: ids } : { all: ids });
    })
};
