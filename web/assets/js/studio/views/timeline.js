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
import { S, edit, render, select as choose, openProblems } from '../session.js';
import { range, setTime, pause, zoom, pan, fit, period, turn } from '../clock.js';
import { DAY, axis, domain, label, dayRange, isNumber, valueAt } from '../model.js';
import { clockAt, dayName, readDuration } from '../calendar.js';
import { BAR, lane, who, hue, flags, track, tickText, ticksOf, token, rem } from '../parts.js';
import { addTask, isPerformer, item, moveTask, setDuration, ready } from '../edit.js';
import { clamp, humanise, minutes, parseClock, plural, prop, show, showAs } from '../format.js';

const HEAD = 2.25;
const SNAP = 5;
export function tools(m) {
  const by = S.period;
  const day = m.multi && Math.floor((S.range?.[0] ?? S.t) / DAY);
  const first = Math.floor(m.t0 / DAY);
  return html`${
    m.multi
      ? html`${/day|week/.test(by) ? html`${btn('turn', '', { icon: 'back', cls: 'icon', label: `Previous ${by}`, arg: -1 })}<b class="opt">${by === 'day' ? dayName(m.frame, day) : m.frame.dated ? `Week of ${dayName(m.frame, day)}` : `Week ${Math.floor((day - first) / 7) + 1}`}</b>${btn('turn', '', { icon: 'fwd', cls: 'icon', label: `Next ${by}`, arg: 1 })}` : ''}${pick(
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
  ${by === 'month' && m.multi ? '' : html`<span class="zoomers acts">${btn('zoom', '', { icon: 'minus', cls: 'icon', label: 'Zoom out', arg: -1 })}${btn('zoom', '', { icon: 'plus', cls: 'icon', label: 'Zoom in', arg: 1 })}${btn('zoom', '', { icon: 'fit', cls: 'icon', label: 'Show the whole run', arg: 0 })}</span><span class="rule opt"></span>`}${btn('add-task', 'Add task', { icon: 'plus', cls: 'line' })}`;
}
/* Everyone who works, then anyone the schedule could not place. */
const lanesOf = (m) => {
  const out = m.performers.map((p) => ({ p, id: p.id, tasks: p.tasks }));
  const loose = m.timed.filter((t) => !t.who);
  return loose.length ? [...out, { p: null, id: '', tasks: loose }] : out;
};

export function timeline(m, width) {
  if (!m.tasks.length)
    return html`<div class="work">
      ${empty('Nothing to run yet', 'A task says who does something, when it starts and how long it takes. Add the first one and it appears here.', html`${btn('add-task', 'Add task', { icon: 'plus', cls: 'main' })}${btn('view-model', 'Add people and things first', { cls: 'line', arg: 'objects' })}`)}
    </div>`;
  if (m.multi && S.period === 'month') return month(m);
  const W = width - token('--lane') - token('--gutter');
  const [a, b] = range(m);
  const ax = axis(a, b, W);
  const t = S.t;
  const seen = t >= a && t <= b;
  const lanes = lanesOf(m)
    .map((l) => ({
      ...l,
      ...lane(
        m,
        l.tasks.filter((x) => x.end > a && x.start < b),
        ax,
        W,
        { drag: true }
      )
    }))
    .filter((l) => l.bars.length || !m.multi || S.sel?.id === l.id);
  const tracks = S.tracks.map((k) => m.series.get(k)).filter(Boolean);
  const lost = m.tasks.filter((x) => !x.ok);
  const sel = S.sel?.kind === 'task' && m.taskById.get(S.sel.id);
  let last;
  return html`<div class="tl" id="tl" data-axis="${a},${b}">
    <div class="tl-in">
      <div class="tl-over tl-under" aria-hidden="true">
        ${ax.ticks.map((x) => html`<i class="g ${m.multi && x % DAY === 0 ? 'day' : ''}" style="left:${ax.x(x)}%"></i>`)}
      </div>
      <div class="tl-row tl-ruler">
        <div class="tl-label">
          <span
            >${m.multi && S.period === 'day' ? dayName(m.frame, Math.floor(a / DAY), 'long') : 'Performer'}</span
          >
        </div>
        <div class="tl-track" data-scrub="view" data-axis="${a},${b}">
          ${ticksOf(m, ax, 1.5).map((x) => html`<span class="tick" data-tick="${x}" style="left:${ax.x(x)}%">${tickText(m, ax, x)}</span>`)}${flags(m, ax, openProblems())}${seen ? html`<span class="now" data-now>${clockAt(m.frame, t)}</span>` : ''}
        </div>
      </div>
      ${lanes.map(
        ({ p, id, bars, height }) =>
          html`<div
            class="tl-row lane ${S.sel?.kind === 'object' && S.sel.id === id ? 'sel' : ''}"
            data-key="lane-${id}"
            data-lane="${id}"
            style="height:${height}rem"
          >
            ${
              p
                ? html`<button
                    type="button"
                    class="tl-label"
                    data-act="select-object"
                    data-arg="${id}"
                    data-tip="${p.name}: busy ${minutes(p.busy)}, ${Math.round((p.busy / (m.t1 - m.t0 || 1)) * 100)}% of the run"
                  >
                    ${who(p)}<span class="name"
                      ><span class="cut">${p.name}</span
                      ><small class="cut">Busy ${minutes(p.busy)}</small></span
                    >
                  </button>`
                : html`<div class="tl-label">
                    ${who(null)}<span class="name"><span class="cut">No performer</span></span>
                  </div>`
            }
            <div class="tl-track tl-clip" data-scrub="view" data-axis="${a},${b}">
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
      ${tracks.map((s) => {
        const same = last === s.object;
        const o = m.byId.get(s.object);
        const v = valueAt(s, t)?.v;
        const num = isNumber(s) && s.points.length > 6;
        const text = s.property === 'location' ? (x) => (x ? m.place(x) : 'nowhere') : (x) => show(x);
        last = s.object;
        return html`<div
          class="tl-row state ${same ? 'same' : ''} ${num ? 'num' : ''} ${S.sel?.kind === 'object' && S.sel.id === s.object ? 'sel' : ''}"
          data-key="track-${s.object}-${s.property}"
        >
          <button
            type="button"
            class="tl-label"
            data-act="select-object"
            data-arg="${s.object}"
            aria-label="${m.nameOf(s.object)}, ${prop(s.property).name}: ${s.property === 'location' ? text(v) : showAs(s.property, v)}"
          >
            <span class="name"
              >${same ? '' : html`<span class="cut">${o?.name || humanise(s.object)}</span>`}<small
                class="cut"
                >${prop(s.property).name}</small
              ></span
            ><span class="val cut">${s.property === 'location' ? text(v) : showAs(s.property, v)}</span>
          </button>
          <div class="tl-track" data-scrub="view" data-axis="${a},${b}">${track(m, s, ax, t, W, text)}</div>
        </div>`;
      })}
      <div class="tl-rest"><i></i><span></span></div>
      <div class="tl-over" aria-hidden="true">
        ${openProblems()
          .filter((p) => p.time != null && p.time >= a && p.time <= b)
          .slice(0, 40)
          .map(
            (p) => html`<i class="broke" style="left:${ax.x(p.time)}%"></i>`
          )}${sel ? links(m, sel, lanes, ax, W) : ''}${seen ? html`<i class="head-line"></i>` : ''}
      </div>
    </div>
  </div>`;
}
/* The selected task's dependencies, drawn from the end of one bar to the start of the next. */
function links(m, sel, lanes, ax, W) {
  const px = rem();
  const at = new Map();
  let top = HEAD * px;
  for (const l of lanes) {
    for (const [id, y] of l.at) at.set(id, top + y * px);
    top += l.height * px;
  }
  const x = (t) => (ax.x(t) / 100) * W;
  const h = BAR * px;
  const pairs = [
    ...[...sel.all, ...sel.any].map((id) => [m.taskById.get(id), sel]),
    ...m.timed.filter((t) => t.all.includes(sel.id) || t.any.includes(sel.id)).map((t) => [sel, t])
  ];
  return html`<svg class="links">
    ${pairs
      .filter(([p, q]) => p?.ok && q?.ok && at.has(p.id) && at.has(q.id) && at.get(p.id) !== at.get(q.id))
      .map(([p, q]) => {
        const y1 = at.get(p.id);
        const y2 = at.get(q.id);
        const down = y2 > y1;
        const x1 = Math.max(x(p.start) + 4, x(p.end) - 6);
        const x2 = x(q.start) + 7;
        const from = down ? y1 + h : y1;
        const to = down ? y2 : y2 + h;
        const mid = down ? from + 7 : from - 7;
        const s = down ? 1 : -1;
        return html`<path d="M${x1} ${from}V${mid}H${x2}V${to}m-3.5 ${-s * 4}l3.5 ${s * 4}l3.5 ${-s * 4}" />`;
      })}
  </svg>`;
}
/* A long run as a calendar. Each day is drawn over the same hours, so days can be compared at a glance. */
function month(m) {
  const first = Math.floor(m.t0 / DAY);
  const last = Math.max(first, Math.ceil(m.t1 / DAY) - 1);
  const today = Math.floor(S.t / DAY);
  const order = new Map(m.performers.map((p, i) => [p.id, i]));
  const pad = m.frame.dated ? (m.frame.date(first * DAY + 720).getUTCDay() + 6) % 7 : 0;
  const cells = Array.from({ length: last - first + 1 }, (_, i) => {
    const d = first + i;
    const r = dayRange(m, d);
    const tasks = m.timed.filter((t) => Math.floor(t.start / DAY) === d);
    const bad = openProblems().filter((p) => p.time != null && Math.floor(p.time / DAY) === d).length;
    const on = d === today;
    return html`<button
      type="button"
      class="cell ${on ? 'on' : ''}"
      data-act="open-day"
      data-arg="${d}"
      aria-label="${dayName(m.frame, d, 'long')}, ${plural(tasks.length, 'task')}${bad ? `, ${plural(bad, 'problem')}` : ''}"
    >
      <b
        ><span>${dayName(m.frame, d)}</span
        >${bad ? html`<span class="flagcount">${icon('problem')}${bad}</span>` : ''}</b
      ><span class="marks" data-day="${d}" data-axis="${r[0]},${r[1]}"
        >${tasks.map((t) => {
          const x = ((t.start - r[0]) / (r[1] - r[0])) * 100;
          const h = 100 / Math.max(3, m.performers.length);
          return html`<i
            class="${hue(t.who)}"
            data-bar="${t.id}"
            style="left:${x.toFixed(2)}%;width:max(3px, ${(((t.end - t.start) / (r[1] - r[0])) * 100).toFixed(2)}%);top:${((order.get(t.by) ?? 0) * h).toFixed(2)}%;height:calc(${h.toFixed(2)}% - 2px);--done:${S.t >= t.end ? 100 : S.t <= t.start ? 0 : ((S.t - t.start) / (t.end - t.start)) * 100}"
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
const performersOf = (m) => m.objects.filter((o) => isPerformer(m.sim, o.type));
function newTask() {
  const m = S.m;
  if (!m) return;
  const people = performersOf(m);
  const from = S.sel?.kind === 'task' ? m.taskById.get(S.sel.id) : null;
  const person =
    from?.by ||
    (S.sel?.kind === 'object' && people.some((p) => p.id === S.sel.id) ? S.sel.id : people[0]?.id);
  const before = from || m.timed.at(-1);
  const at = clockAt(m.frame, Math.round((m.timed.length ? S.t : 480) / SNAP) * SNAP);
  dialog({
    title: 'New task',
    body: html`${field('What gets done', input(null, '', { name: 'name', focus: true, placeholder: 'For example, Load the oven', max: 120 }))}
      <div class="two">
        ${field('Performer', select(null, [['', 'Nobody yet'], ...people.map((p) => [p.id, p.name || humanise(p.id)])], person, { name: 'performer' }), { hint: people.length ? '' : 'Add an actor in Objects to have someone to choose.' })}${field('Duration', input(null, '30', { name: 'duration', unit: 'min' }))}
      </div>
      <div class="two">
        ${field('Starts', select(null, [...(m.tasks.length ? [['after', 'After another task']] : []), ['at', 'At a time']], m.tasks.length ? 'after' : 'at', { name: 'starts' }))}
        <div data-start>${startField(m, m.tasks.length ? 'after' : 'at', before, at)}</div>
      </div>`,
    foot: html`${btn('dismiss', 'Cancel', { cls: 'line' })}${btn(null, 'Add task', { cls: 'main', type: 'submit' })}`,
    ready: (d) =>
      $('[name=starts]', d.form).addEventListener('change', (e) =>
        patch($('[data-start]', d.form), startField(m, e.target.value, before, at))
      ),
    submit: (data, d) => {
      const name = String(data.get('name')).trim();
      const length = readDuration(data.get('duration'));
      const clock = data.get('at') == null ? null : parseClock(data.get('at'));
      if (!name) {
        d.error('Say what gets done.');
        return false;
      }
      if (!(length > 0)) {
        d.error('Enter how long it takes, such as 30 or 1h 15m.');
        return false;
      }
      if (data.get('starts') === 'at' && clock == null) {
        d.error('Enter a time, such as 09:30.');
        return false;
      }
      const id = edit(
        (sim) =>
          addTask(
            sim,
            m.frame,
            {
              name,
              performer: data.get('performer'),
              duration: length,
              ...(data.get('starts') === 'after'
                ? { after: [data.get('after')] }
                : { start: (m.multi ? Math.floor(S.t / DAY) * DAY : 0) + clock })
            },
            data.get('after') || from?.id
          ),
        { flash: true }
      );
      if (id) {
        const t = S.m.taskById.get(id);
        choose('task', id);
        if (t?.ok && S.screen === 'simulate') setTime(t.start, { force: true });
      }
      return true;
    }
  });
}
const startField = (m, how, before, at) =>
  how === 'after'
    ? field(
        'Which task',
        select(
          null,
          m.tasks.map((t) => [t.id, t.name]),
          before?.id,
          { name: 'after' }
        )
      )
    : field('Time', input(null, at, { name: 'at', placeholder: '09:30' }));

/* ---------- Choosing tracks ---------- */
function tracks() {
  const m = S.m;
  const all = [...m.series.values()].filter((s) => s.points.length > 1 || S.tracks.includes(s.key));
  const quiet = [...m.series.values()].filter((s) => !all.includes(s));
  let q = '';
  const list = () => {
    const hit = (q ? [...all, ...quiet] : all)
      .filter((s) => `${m.nameOf(s.object)} ${prop(s.property).name}`.toLowerCase().includes(q))
      .sort((x, y) => m.nameOf(x.object).localeCompare(m.nameOf(y.object)));
    return html`<label class="search"
        >${icon('search')}<input
          class="input"
          data-live="find"
          placeholder="Search objects and properties"
          aria-label="Search objects and properties"
          value="${q}" /></label
      >${hit.length ? html`<div class="choice scroll tall">${hit.map((s) => html`<label><input type="checkbox" data-set="track" data-arg="${s.key}" ${attr('checked', S.tracks.includes(s.key))} /><span>${m.nameOf(s.object)}</span><span class="soft">${prop(s.property).name}</span><small>${s.points.length > 1 ? `Changes ${plural(s.points.length - 1, 'time')}` : 'Never changes'}</small></label>`)}</div>` : html`<p>${q ? `Nothing matches “${q}”.` : 'Nothing changes during this run yet. Give a task some Changes and its effects can be followed here.'}</p>`}`;
  };
  const d = dialog({
    title: 'State over time',
    body: list(),
    foot: btn('dismiss', 'Done', { cls: 'main' }),
    on: {
      find: (v) => {
        q = v.trim().toLowerCase();
        d.update(list());
      },
      track: (on, el) => {
        const k = el.dataset.arg;
        S.tracks = on ? [...S.tracks, k] : S.tracks.filter((x) => x !== k);
        render();
      }
    }
  });
}

/* ---------- Dragging ---------- */
const xAt = (el, clientX) => {
  const [a, b] = el.dataset.axis.split(',').map(Number);
  const r = el.getBoundingClientRect();
  const pad = el.classList.contains('tl-clip') ? token('--gutter') : 0;
  return a + clamp((clientX - r.left) / (r.width - pad), 0, 1) * (b - a);
};
const follow = (move, up) => {
  const end = (e) => {
    removeEventListener('pointermove', move);
    removeEventListener('pointerup', end);
    removeEventListener('pointercancel', end);
    removeEventListener('keydown', esc, true);
    up?.(e);
  };
  const esc = (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      end({ cancelled: true });
    }
  };
  addEventListener('pointermove', move);
  addEventListener('pointerup', end);
  addEventListener('pointercancel', end);
  addEventListener('keydown', esc, true);
};
export function pointer(e) {
  if (e.button || !e.target.closest) return false;
  const win = e.target.closest('.window');
  if (win) {
    const strip = win.closest('.strip');
    const [a, b] = domain(S.m);
    const w = strip.clientWidth;
    let x = e.clientX;
    follow((v) => {
      pan(((v.clientX - x) / w) * (b - a));
      x = v.clientX;
    });
    return true;
  }
  const task = e.target.closest('[data-drag=task]');
  if (task) return dragTask(e, task);
  const z = e.target.closest('[data-scrub]');
  if (!z || e.target.closest('.flag')) return false;
  const band = e.target.closest('.band');
  const x0 = e.clientX;
  let on = !band;
  pause();
  const m = () => S.m;
  if (on) {
    setTime(xAt(z, x0), { force: true, still: true });
  }
  follow((v) => {
    if (!on && Math.abs(v.clientX - x0) < 4) return;
    on = true;
    if (m()) setTime(xAt(z, v.clientX), { still: true });
  });
  return !band;
}
function dragTask(e, el) {
  const m = S.m;
  const t = m.taskById.get(el.dataset.bar);
  const box = el.closest('.tl-clip');
  const [a, b] = box.dataset.axis.split(',').map(Number);
  const per = (b - a) / (box.clientWidth - token('--gutter'));
  const size = e.target.closest('[data-edge]');
  const x0 = e.clientX;
  const y0 = e.clientY;
  let on = false;
  let start = t.start;
  let end = t.end;
  let to = t.by;
  let note;
  if (t.made) return false;
  const row = el.closest('.tl-row');
  document.addEventListener('click', stop, { capture: true, once: true });
  function stop(ev) {
    if (on) {
      ev.stopPropagation();
      ev.preventDefault();
    }
  }
  follow(
    (v) => {
      const dx = v.clientX - x0;
      const dy = v.clientY - y0;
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
      const at = (x) => Math.round(x / SNAP) * SNAP;
      if (size) {
        end = Math.max(t.start + 1, at(t.end + dx * per));
        el.style.width = `calc(${((end - t.start) / (b - a)) * 100}% - 2px)`;
        note.textContent = `${minutes(end - t.start)}, to ${clockAt(m.frame, end)}`;
      } else {
        start = Math.abs(dx) < 3 ? t.start : Math.max(0, at(t.start + dx * per));
        el.style.left = `${((start - a) / (b - a)) * 100}%`;
        el.style.translate = `0 ${dy}px`;
        const over = document
          .elementsFromPoint(v.clientX, v.clientY)
          .filter((n) => !el.contains(n))
          .map((n) => n.closest?.('[data-lane]'))
          .find(Boolean);
        to = over?.dataset.lane || t.by;
        for (const r of $$('.tl-row.drop')) r.classList.remove('drop');
        if (over && to !== t.by) over.classList.add('drop');
        const from = ready(m, t);
        note.textContent = `${from != null && start <= from ? 'As soon as it can' : clockAt(m.frame, start)}${to !== t.by ? `, ${m.nameOf(to)}` : ''}`;
      }
      note.style.cssText = 'left:0;top:calc(100% + 5px)';
    },
    (v) => {
      setTimeout(() => document.removeEventListener('click', stop, true));
      if (!on) return;
      note.remove();
      el.classList.remove('lifted');
      el.style.translate = '';
      row.style.zIndex = '';
      for (const r of $$('.tl-row.drop')) r.classList.remove('drop');
      if (v.cancelled) return render();
      S.sel = { kind: 'task', id: t.id };
      if (size) resize(t, end - t.start);
      else move(t, start, to);
    }
  );
  return true;
}
const move = (t, start, to) =>
  edit((sim) => moveTask(sim, S.m, t.id, start, to), { flash: true, key: `move-${t.id}` });
const resize = (t, length) =>
  edit((sim) => setDuration(item(sim, 'task', t.id), Math.max(1, length)), {
    flash: true,
    key: `size-${t.id}`
  });
/* The same moves from the keyboard, on a focused bar. */
export function keys(e) {
  const el = e.target.closest?.('[data-drag=task]');
  const t = el && S.m?.taskById.get(el.dataset.bar);
  if (!t || !e.altKey || !/^Arrow/.test(e.key) || t.made) return false;
  e.preventDefault();
  S.sel = { kind: 'task', id: t.id };
  const d = /Right|Down/.test(e.key) ? 1 : -1;
  if (/Left|Right/.test(e.key)) {
    if (e.shiftKey) resize(t, t.end - t.start + d * SNAP);
    else move(t, Math.round(t.start / SNAP) * SNAP + d * SNAP);
  } else {
    const ids = S.m.performers.map((p) => p.id);
    const n = ids[ids.indexOf(t.by) + d];
    if (n) {
      move(t, undefined, n);
      toast(`${t.name} is now done by ${S.m.nameOf(n)}.`);
    }
  }
  $(`.tl [data-bar="${CSS.escape(t.id)}"]`)?.focus();
  return true;
}
export function wheel(e) {
  const el = e.target.closest?.('#tl, .strip');
  if (!el || !S.m || S.screen === 'projects') return;
  const ax = el.matches('#tl') ? $('.tl-ruler .tl-track') : null;
  if (e.ctrlKey || e.metaKey) {
    e.preventDefault();
    zoom(Math.exp(-clamp(e.deltaY, -60, 60) * 0.012), ax ? xAt(ax, e.clientX) : S.t);
  } else if (ax && Math.abs(e.deltaX) > Math.abs(e.deltaY) && S.range) {
    e.preventDefault();
    const [a, b] = S.range;
    pan((e.deltaX / ax.clientWidth) * (b - a));
  }
}
export const acts = {
  'add-task': newTask,
  tracks,
  period,
  turn: (d) => turn(+d),
  zoom: (d) => (+d ? zoom(+d > 0 ? 1.6 : 1 / 1.6) : fit()),
  'open-day': (d) => {
    S.t = clamp(S.m.timed.find((t) => Math.floor(t.start / DAY) === +d)?.start ?? +d * DAY, S.m.t0, S.m.t1);
    period('day');
  }
};
export { newTask, performersOf };
