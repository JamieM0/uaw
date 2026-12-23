/* Timeline: who does what, when, with the values that change underneath. */
import {
  html,
  btn,
  icon,
  pick,
  attr,
  empty,
  dialog,
  patch,
  $,
  $$,
  field,
  input,
  select,
  toast
} from '../ui.js';
import { studio, edit, render, select as choose, openProblems } from '../session.js';
import { range, setTime, pause, zoom, pan, fit, period, turn } from '../clock.js';
import { DAY, axis, domain, label, dayRange, isNumber, valueAt } from '../model.js';
import { clockAt, dayName, readDuration } from '../calendar.js';
import {
  BAR_HEIGHT,
  lane,
  performerMark,
  performerClass,
  flags,
  track,
  tickText,
  ticksOf,
  token,
  remPixels
} from '../parts.js';
import { addTask, isPerformer, item, moveTask, setDuration, ready } from '../edit.js';
import { clamp, humanise, minutes, parseClock, plural, prop, show, showAs } from '../format.js';

const HEAD = 2.25;
const SNAP = 5;
export function tools(model) {
  const by = studio.period;
  const day = model.multi && Math.floor((studio.timeRange?.[0] ?? studio.time) / DAY);
  const first = Math.floor(model.start / DAY);
  return html`${
    model.multi
      ? html`${/day|week/.test(by) ? html`${btn('turn', '', { icon: 'back', cls: 'icon', label: `Previous ${by}`, arg: -1 })}<b class="opt">${by === 'day' ? dayName(model.frame, day) : model.frame.dated ? `Week of ${dayName(model.frame, day)}` : `Week ${Math.floor((day - first) / 7) + 1}`}</b>${btn('turn', '', { icon: 'fwd', cls: 'icon', label: `Next ${by}`, arg: 1 })}` : ''}${pick(
            'Period',
            [
              ['day', 'Day'],
              ['week', 'Week'],
              ['month', 'Month']
            ],
            by,
            'period'
          )}<span class="rule opt"></span>`
      : ''
  }
  ${by === 'month' && model.multi ? '' : html`<span class="zoomers acts">${btn('zoom', '', { icon: 'minus', cls: 'icon', label: 'Zoom out', arg: -1 })}${btn('zoom', '', { icon: 'plus', cls: 'icon', label: 'Zoom in', arg: 1 })}${btn('zoom', '', { icon: 'fit', cls: 'icon', label: 'Show the whole run', arg: 0 })}</span><span class="rule opt"></span>`}${btn('add-task', 'Add task', { icon: 'plus', cls: 'line' })}`;
}
/* Everyone who works, then anyone the schedule could not place. */
const lanesOf = (model) => {
  const out = model.performers.map((performer) => ({
    performer,
    id: performer.id,
    tasks: performer.tasks
  }));
  const loose = model.timed.filter((task) => !task.performer);
  return loose.length ? [...out, { performer: null, id: '', tasks: loose }] : out;
};

export function timeline(model, width) {
  if (!model.tasks.length)
    return html`<div class="work">
      ${empty('Nothing to run yet', 'A task says who does something, when it starts and how long it takes. Add the first one and it appears here.', html`${btn('add-task', 'Add task', { icon: 'plus', cls: 'main' })}${btn('view-model', 'Add people and things first', { cls: 'line', arg: 'objects' })}`)}
    </div>`;
  if (model.multi && studio.period === 'month') return month(model);
  const trackWidth = width - token('--lane') - token('--gutter');
  const [from, to] = range(model);
  const timeAxis = axis(from, to, trackWidth);
  const time = studio.time;
  const seen = time >= from && time <= to;
  const lanes = lanesOf(model)
    .map((row) => ({
      ...row,
      ...lane(
        model,
        row.tasks.filter((task) => task.end > from && task.start < to),
        timeAxis,
        trackWidth,
        { drag: true }
      )
    }))
    .filter((l) => l.bars.length || !model.multi || studio.selection?.id === l.id);
  const tracks = studio.tracks.map((key) => model.series.get(key)).filter(Boolean);
  const lost = model.tasks.filter((task) => !task.scheduled);
  const sel = studio.selection?.kind === 'task' && model.taskById.get(studio.selection.id);
  let last;
  return html`<div class="tl" id="tl" data-axis="${from},${to}">
    <div class="tl-in">
      <div class="tl-over tl-under" aria-hidden="true">
        ${timeAxis.ticks.map((tick) => html`<i class="g ${model.multi && tick % DAY === 0 ? 'day' : ''}" style="left:${timeAxis.percentAt(tick)}%"></i>`)}
      </div>
      <div class="tl-row tl-ruler">
        <div class="tl-label">
          <span
            >${model.multi && studio.period === 'day' ? dayName(model.frame, Math.floor(from / DAY), 'long') : 'Performer'}</span
          >
        </div>
        <div class="tl-track" data-scrub="view" data-axis="${from},${to}">
          ${ticksOf(model, timeAxis, 1.5).map((x) => html`<span class="tick" data-tick="${x}" style="left:${timeAxis.percentAt(x)}%">${tickText(model, timeAxis, x)}</span>`)}${flags(model, timeAxis, openProblems())}${seen ? html`<span class="now" data-now>${clockAt(model.frame, time)}</span>` : ''}
        </div>
      </div>
      ${lanes.map(
        ({ performer, id, bars, height }) =>
          html`<div
            class="tl-row lane ${studio.selection?.kind === 'object' && studio.selection.id === id ? 'sel' : ''}"
            data-key="lane-${id}"
            data-lane="${id}"
            style="height:${height}rem"
          >
            ${
              performer
                ? html`<button
                    type="button"
                    class="tl-label"
                    data-act="select-object"
                    data-arg="${id}"
                    data-tip="${performer.name}: busy ${minutes(performer.busy)}, ${Math.round((performer.busy / (model.end - model.start || 1)) * 100)}% of the run"
                  >
                    ${performerMark(performer)}<span class="name"
                      ><span class="cut">${performer.name}</span
                      ><small class="cut">Busy ${minutes(performer.busy)}</small></span
                    >
                  </button>`
                : html`<div class="tl-label">
                    ${performerMark(null)}<span class="name"><span class="cut">No performer</span></span>
                  </div>`
            }
            <div class="tl-track tl-clip" data-scrub="view" data-axis="${from},${to}">
              <div class="tl-track">${bars}</div>
            </div>
          </div>`
      )}
      ${
        lost.length
          ? html`<div class="tl-row">
              <div class="tl-label"><i class="glyph">${icon('problem')}</i><span>Not scheduled</span></div>
              <div class="acts lost">
                ${lost.map((x) => btn('select-task', x.name, { cls: 'line', arg: x.id }))}
              </div>
            </div>`
          : ''
      }
      <div class="tl-row tl-head">
        <div class="tl-label"><span>State over time</span>${btn('tracks', 'Choose', { icon: 'tracks' })}</div>
        <div></div>
      </div>
      ${tracks.map((series) => {
        const same = last === series.object;
        const object = model.byId.get(series.object);
        const value = valueAt(series, time)?.value;
        const num = isNumber(series) && series.points.length > 6;
        const text =
          series.property === 'location' ? (x) => (x ? model.place(x) : 'nowhere') : (x) => show(x);
        last = series.object;
        return html`<div
          class="tl-row state ${same ? 'same' : ''} ${num ? 'num' : ''} ${studio.selection?.kind === 'object' && studio.selection.id === series.object ? 'sel' : ''}"
          data-key="track-${series.object}-${series.property}"
        >
          <button
            type="button"
            class="tl-label"
            data-act="select-object"
            data-arg="${series.object}"
            aria-label="${model.nameOf(series.object)}, ${prop(series.property).name}: ${series.property === 'location' ? text(value) : showAs(series.property, value)}"
          >
            <span class="name"
              >${same ? '' : html`<span class="cut">${object?.name || humanise(series.object)}</span>`}<small
                class="cut"
                >${prop(series.property).name}</small
              ></span
            ><span class="val cut"
              >${series.property === 'location' ? text(value) : showAs(series.property, value)}</span
            >
          </button>
          <div class="tl-track" data-scrub="view" data-axis="${from},${to}">
            ${track(model, series, timeAxis, time, trackWidth, text)}
          </div>
        </div>`;
      })}
      <div class="tl-rest"><i></i><span></span></div>
      <div class="tl-over" aria-hidden="true">
        ${openProblems()
          .filter((problem) => problem.time != null && problem.time >= from && problem.time <= to)
          .slice(0, 40)
          .map(
            (problem) => html`<i class="broke" style="left:${timeAxis.percentAt(problem.time)}%"></i>`
          )}${sel ? links(model, sel, lanes, timeAxis, trackWidth) : ''}${seen ? html`<i class="head-line"></i>` : ''}
      </div>
    </div>
  </div>`;
}
/* The selected task's dependencies, drawn from the end of one bar to the start of the next. */
function links(model, sel, lanes, timeAxis, trackWidth) {
  const px = remPixels();
  const at = new Map();
  let top = HEAD * px;
  for (const l of lanes) {
    for (const [id, y] of l.at) at.set(id, top + y * px);
    top += l.height * px;
  }
  const xOf = (t) => (timeAxis.percentAt(t) / 100) * trackWidth;
  const barHeight = BAR_HEIGHT * px;
  const pairs = [
    ...[...sel.all, ...sel.any].map((id) => [model.taskById.get(id), sel]),
    ...model.timed
      .filter((task) => task.all.includes(sel.id) || task.any.includes(sel.id))
      .map((task) => [sel, task])
  ];
  return html`<svg class="links">
    ${pairs
      .filter(
        ([earlier, later]) =>
          earlier?.scheduled &&
          later?.scheduled &&
          at.has(earlier.id) &&
          at.has(later.id) &&
          at.get(earlier.id) !== at.get(later.id)
      )
      .map(([earlier, later]) => {
        const fromY = at.get(earlier.id);
        const toY = at.get(later.id);
        const down = toY > fromY;
        const fromX = Math.max(xOf(earlier.start) + 4, xOf(earlier.end) - 6);
        const toX = xOf(later.start) + 7;
        const from = down ? fromY + barHeight : fromY;
        const to = down ? toY : toY + barHeight;
        const mid = down ? from + 7 : from - 7;
        const s = down ? 1 : -1;
        return html`<path
          d="M${fromX} ${from}V${mid}H${toX}V${to}m-3.5 ${-s * 4}l3.5 ${s * 4}l3.5 ${-s * 4}"
        />`;
      })}
  </svg>`;
}
/* A long run as a calendar. Each day is drawn over the same hours, so days can be compared at a glance. */
function month(model) {
  const first = Math.floor(model.start / DAY);
  const last = Math.max(first, Math.ceil(model.end / DAY) - 1);
  const today = Math.floor(studio.time / DAY);
  const order = new Map(model.performers.map((performer, index) => [performer.id, index]));
  const pad = model.frame.dated ? (model.frame.date(first * DAY + 720).getUTCDay() + 6) % 7 : 0;
  const cells = Array.from({ length: last - first + 1 }, (_, i) => {
    const day = first + i;
    const hours = dayRange(model, day);
    const tasks = model.timed.filter((task) => Math.floor(task.start / DAY) === day);
    const bad = openProblems().filter(
      (problem) => problem.time != null && Math.floor(problem.time / DAY) === day
    ).length;
    const on = day === today;
    return html`<button
      type="button"
      class="cell ${on ? 'on' : ''}"
      data-act="open-day"
      data-arg="${day}"
      aria-label="${dayName(model.frame, day, 'long')}, ${plural(tasks.length, 'task')}${bad ? `, ${plural(bad, 'problem')}` : ''}"
    >
      <b
        ><span>${dayName(model.frame, day)}</span
        >${bad ? html`<span class="flagcount">${icon('problem')}${bad}</span>` : ''}</b
      ><span class="marks" data-day="${day}" data-axis="${hours[0]},${hours[1]}"
        >${tasks.map((task) => {
          const left = ((task.start - hours[0]) / (hours[1] - hours[0])) * 100;
          const barHeight = 100 / Math.max(3, model.performers.length);
          return html`<i
            class="${performerClass(task.performer)}"
            data-bar="${task.id}"
            style="left:${left.toFixed(2)}%;width:max(3px, ${(((task.end - task.start) / (hours[1] - hours[0])) * 100).toFixed(2)}%);top:${((order.get(task.performerId) ?? 0) * barHeight).toFixed(2)}%;height:calc(${barHeight.toFixed(2)}% - 2px);--done:${studio.time >= task.end ? 100 : studio.time <= task.start ? 0 : ((studio.time - task.start) / (task.end - task.start)) * 100}"
          ></i>`;
        })}${on ? html`<i class="day-line" data-dayline></i>` : ''}</span
      ><small
        >${tasks.length ? `${plural(tasks.length, 'task')}, ${minutes(tasks.reduce((n, t) => n + t.end - t.start, 0))}` : 'No work'}</small
      >
    </button>`;
  });
  return html`<div class="work">
    <div class="month">${Array.from({ length: pad }, () => html`<div class="cell"></div>`)}${cells}</div>
  </div>`;
}

/* ---------- Adding a task ---------- */
const performersOf = (model) => model.objects.filter((object) => isPerformer(model.sim, object.type));
function newTask() {
  const model = studio.model;
  if (!model) return;
  const people = performersOf(model);
  const from = studio.selection?.kind === 'task' ? model.taskById.get(studio.selection.id) : null;
  const person =
    from?.performerId ||
    (studio.selection?.kind === 'object' && people.some((p) => p.id === studio.selection.id)
      ? studio.selection.id
      : people[0]?.id);
  const before = from || model.timed.at(-1);
  const at = clockAt(model.frame, Math.round((model.timed.length ? studio.time : 480) / SNAP) * SNAP);
  dialog({
    title: 'New task',
    body: html`${field('What gets done', input(null, '', { name: 'name', focus: true, placeholder: 'For example, Load the oven', max: 120 }))}
      <div class="two">
        ${field('Performer', select(null, [['', 'Nobody yet'], ...people.map((p) => [p.id, p.name || humanise(p.id)])], person, { name: 'performer' }), { hint: people.length ? '' : 'Add an actor in Objects to have someone to choose.' })}${field('Duration', input(null, '30', { name: 'duration', unit: 'min' }))}
      </div>
      <div class="two">
        ${field('Starts', select(null, [...(model.tasks.length ? [['after', 'After another task']] : []), ['at', 'At a time']], model.tasks.length ? 'after' : 'at', { name: 'starts' }))}
        <div data-start>${startField(model, model.tasks.length ? 'after' : 'at', before, at)}</div>
      </div>`,
    foot: html`${btn('dismiss', 'Cancel', { cls: 'line' })}${btn(null, 'Add task', { cls: 'main', type: 'submit' })}`,
    ready: (d) =>
      $('[name=starts]', d.form).addEventListener('change', (event) =>
        patch($('[data-start]', d.form), startField(model, event.target.value, before, at))
      ),
    submit: (data, handle) => {
      const name = String(data.get('name')).trim();
      const length = readDuration(data.get('duration'));
      const clock = data.get('at') == null ? null : parseClock(data.get('at'));
      if (!name) {
        handle.error('Say what gets done.');
        return false;
      }
      if (!(length > 0)) {
        handle.error('Enter how long it takes, such as 30 or 1h 15m.');
        return false;
      }
      if (data.get('starts') === 'at' && clock == null) {
        handle.error('Enter a time, such as 09:30.');
        return false;
      }
      const id = edit(
        (sim) =>
          addTask(
            sim,
            model.frame,
            {
              name,
              performer: data.get('performer'),
              duration: length,
              ...(data.get('starts') === 'after'
                ? { after: [data.get('after')] }
                : { start: (model.multi ? Math.floor(studio.time / DAY) * DAY : 0) + clock })
            },
            data.get('after') || from?.id
          ),
        { flash: true }
      );
      if (id) {
        const task = studio.model.taskById.get(id);
        choose('task', id);
        if (task?.scheduled && studio.screen === 'simulate') setTime(task.start, { force: true });
      }
      return true;
    }
  });
}
const startField = (model, how, before, at) =>
  how === 'after'
    ? field(
        'Which task',
        select(
          null,
          model.tasks.map((task) => [task.id, task.name]),
          before?.id,
          { name: 'after' }
        )
      )
    : field('Time', input(null, at, { name: 'at', placeholder: '09:30' }));

/* ---------- Choosing tracks ---------- */
function tracks() {
  const model = studio.model;
  const all = [...model.series.values()].filter(
    (series) => series.points.length > 1 || studio.tracks.includes(series.key)
  );
  const quiet = [...model.series.values()].filter((series) => !all.includes(series));
  let chosen = '';
  const list = () => {
    const hit = (chosen ? [...all, ...quiet] : all)
      .filter((series) =>
        `${model.nameOf(series.object)} ${prop(series.property).name}`.toLowerCase().includes(chosen)
      )
      .sort((x, y) => model.nameOf(x.object).localeCompare(model.nameOf(y.object)));
    return html`<label class="search"
        >${icon('search')}<input
          class="input"
          data-live="find"
          placeholder="Search objects and properties"
          aria-label="Search objects and properties"
          value="${chosen}" /></label
      >${hit.length ? html`<div class="choice scroll tall">${hit.map((series) => html`<label><input type="checkbox" data-set="track" data-arg="${series.key}" ${attr('checked', studio.tracks.includes(series.key))} /><span>${model.nameOf(series.object)}</span><span class="soft">${prop(series.property).name}</span><small>${series.points.length > 1 ? `Changes ${plural(series.points.length - 1, 'time')}` : 'Never changes'}</small></label>`)}</div>` : html`<p>${chosen ? `Nothing matches “${chosen}”.` : 'Nothing changes during this run yet. Give a task some Changes and its effects can be followed here.'}</p>`}`;
  };
  const handle = dialog({
    title: 'State over time',
    body: list(),
    foot: btn('dismiss', 'Done', { cls: 'main' }),
    on: {
      find: (value) => {
        chosen = value.trim().toLowerCase();
        handle.update(list());
      },
      track: (on, el) => {
        const key = el.dataset.arg;
        studio.tracks = on ? [...studio.tracks, key] : studio.tracks.filter((other) => other !== key);
        render();
      }
    }
  });
}

/* ---------- Dragging ---------- */
const xAt = (el, clientX) => {
  const [from, to] = el.dataset.axis.split(',').map(Number);
  const box = el.getBoundingClientRect();
  const pad = el.classList.contains('tl-clip') ? token('--gutter') : 0;
  return from + clamp((clientX - box.left) / (box.width - pad), 0, 1) * (to - from);
};
const follow = (move, up) => {
  const end = (event) => {
    removeEventListener('pointermove', move);
    removeEventListener('pointerup', end);
    removeEventListener('pointercancel', end);
    removeEventListener('keydown', esc, true);
    up?.(event);
  };
  const esc = (event) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      end({ cancelled: true });
    }
  };
  addEventListener('pointermove', move);
  addEventListener('pointerup', end);
  addEventListener('pointercancel', end);
  addEventListener('keydown', esc, true);
};
export function pointer(event) {
  if (event.button || !event.target.closest) return false;
  const win = event.target.closest('.window');
  if (win) {
    const strip = win.closest('.strip');
    const [from, to] = domain(studio.model);
    const width = strip.clientWidth;
    let pointerX = event.clientX;
    follow((event) => {
      pan(((event.clientX - pointerX) / width) * (to - from));
      pointerX = event.clientX;
    });
    return true;
  }
  const task = event.target.closest('[data-drag=task]');
  if (task) return dragTask(event, task);
  const zone = event.target.closest('[data-scrub]');
  if (!zone || event.target.closest('.flag')) return false;
  const band = event.target.closest('.band');
  const startX = event.clientX;
  let on = !band;
  pause();
  const model = () => studio.model;
  if (on) {
    setTime(xAt(zone, startX), { force: true, still: true });
  }
  follow((event) => {
    if (!on && Math.abs(event.clientX - startX) < 4) return;
    on = true;
    if (model()) setTime(xAt(zone, event.clientX), { still: true });
  });
  return !band;
}
function dragTask(event, el) {
  const model = studio.model;
  const task = model.taskById.get(el.dataset.bar);
  const box = el.closest('.tl-clip');
  const [axisStart, axisEnd] = box.dataset.axis.split(',').map(Number);
  const per = (axisEnd - axisStart) / (box.clientWidth - token('--gutter'));
  const size = event.target.closest('[data-edge]');
  const startX = event.clientX;
  const startY = event.clientY;
  let on = false;
  let start = task.start;
  let end = task.end;
  let to = task.performerId;
  let note;
  if (task.made) return false;
  const row = el.closest('.tl-row');
  document.addEventListener('click', stop, { capture: true, once: true });
  function stop(event) {
    if (on) {
      event.stopPropagation();
      event.preventDefault();
    }
  }
  follow(
    (event) => {
      const dx = event.clientX - startX;
      const dy = event.clientY - startY;
      if (!on && Math.hypot(dx, dy) < 4) return;
      if (!on) {
        on = true;
        pause();
        el.classList.add('lifted');
        row.style.zIndex = 7;
        note = document.createElement('span');
        note.className = 'dim';
        el.append(note);
      }
      const snapped = (x) => Math.round(x / SNAP) * SNAP;
      if (size) {
        end = Math.max(task.start + 1, snapped(task.end + dx * per));
        el.style.width = `calc(${((end - task.start) / (axisEnd - axisStart)) * 100}% - 2px)`;
        note.textContent = `${minutes(end - task.start)}, to ${clockAt(model.frame, end)}`;
      } else {
        start = Math.abs(dx) < 3 ? task.start : Math.max(0, snapped(task.start + dx * per));
        el.style.left = `${((start - axisStart) / (axisEnd - axisStart)) * 100}%`;
        el.style.translate = `0 ${dy}px`;
        const over = document
          .elementsFromPoint(event.clientX, event.clientY)
          .filter((n) => !el.contains(n))
          .map((n) => n.closest?.('[data-lane]'))
          .find(Boolean);
        to = over?.dataset.lane || task.performerId;
        for (const r of $$('.tl-row.drop')) r.classList.remove('drop');
        if (over && to !== task.performerId) over.classList.add('drop');
        const from = ready(model, task);
        note.textContent = `${from != null && start <= from ? 'As soon as it can' : clockAt(model.frame, start)}${to !== task.performerId ? `, ${model.nameOf(to)}` : ''}`;
      }
      note.style.cssText = 'left:0;top:calc(100% + 5px)';
    },
    (event) => {
      setTimeout(() => document.removeEventListener('click', stop, true));
      if (!on) return;
      note.remove();
      el.classList.remove('lifted');
      el.style.translate = '';
      row.style.zIndex = '';
      for (const r of $$('.tl-row.drop')) r.classList.remove('drop');
      if (event.cancelled) return render();
      studio.selection = { kind: 'task', id: task.id };
      if (size) resize(task, end - task.start);
      else move(task, start, to);
    }
  );
  return true;
}
const move = (task, start, to) =>
  edit((sim) => moveTask(sim, studio.model, task.id, start, to), { flash: true, key: `move-${task.id}` });
const resize = (task, length) =>
  edit((sim) => setDuration(item(sim, 'task', task.id), Math.max(1, length)), {
    flash: true,
    key: `size-${task.id}`
  });
/* The same moves from the keyboard, on a focused bar. */
export function keys(event) {
  const el = event.target.closest?.('[data-drag=task]');
  const task = el && studio.model?.taskById.get(el.dataset.bar);
  if (!task || !event.altKey || !/^Arrow/.test(event.key) || task.made) return false;
  event.preventDefault();
  studio.selection = { kind: 'task', id: task.id };
  const direction = /Right|Down/.test(event.key) ? 1 : -1;
  if (/Left|Right/.test(event.key)) {
    if (event.shiftKey) resize(task, task.end - task.start + direction * SNAP);
    else move(task, Math.round(task.start / SNAP) * SNAP + direction * SNAP);
  } else {
    const ids = studio.model.performers.map((performer) => performer.id);
    const next = ids[ids.indexOf(task.performerId) + direction];
    if (next) {
      move(task, undefined, next);
      toast(`${task.name} is now done by ${studio.model.nameOf(next)}.`);
    }
  }
  $(`.tl [data-bar="${CSS.escape(task.id)}"]`)?.focus();
  return true;
}
export function wheel(event) {
  const el = event.target.closest?.('#tl, .strip');
  if (!el || !studio.model || studio.screen === 'projects') return;
  const timeAxis = el.matches('#tl') ? $('.tl-ruler .tl-track') : null;
  if (event.ctrlKey || event.metaKey) {
    event.preventDefault();
    zoom(
      Math.exp(-clamp(event.deltaY, -60, 60) * 0.012),
      timeAxis ? xAt(timeAxis, event.clientX) : studio.time
    );
  } else if (timeAxis && Math.abs(event.deltaX) > Math.abs(event.deltaY) && studio.timeRange) {
    event.preventDefault();
    const [a, b] = studio.timeRange;
    pan((event.deltaX / timeAxis.clientWidth) * (b - a));
  }
}
export const acts = {
  'add-task': newTask,
  tracks,
  period,
  turn: (d) => turn(+d),
  zoom: (d) => (+d ? zoom(+d > 0 ? 1.6 : 1 / 1.6) : fit()),
  'open-day': (d) => {
    studio.time = clamp(
      studio.model.timed.find((task) => Math.floor(task.start / DAY) === +d)?.start ?? +d * DAY,
      studio.model.start,
      studio.model.end
    );
    period('day');
  }
};
export { newTask, performersOf };
