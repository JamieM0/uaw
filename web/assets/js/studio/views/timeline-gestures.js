/* Dragging, scrolling and keys on the timeline. */
import { token } from '../parts.js';
import { clamp, minutes } from '../format.js';
import { domain } from '../time-axis.js';
import { chosen, studio, render, edit } from '../session.js';
import { label } from '../model.js';
import { pan, pause, setTime, zoom } from '../clock.js';
import { DAY, clockAt } from '../calendar.js';
import { html, $$, $ } from '../html.js';
import { earliest, isPerformer, ready, moveTask, setDuration, item } from '../edit.js';
import { toast } from '../layers.js';
import { typeIcon } from '../icons.js';
import { shiftChosen } from './several.js';

export const SNAP = 5;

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
/* Equipment and services that do no task have no lane. They wait along the bottom while a task is dragged. */
function shelf(model) {
  const spare = model.objects.filter(
    (object) =>
      isPerformer(model.sim, object.type) && !model.everyone.some((performer) => performer.id === object.id)
  );
  const node = document.createElement('div');
  node.className = 'shelf';
  node.hidden = !spare.length;
  node.innerHTML = html`<span>Or give it to</span>${spare.map(
      (object) =>
        html`<span class="spare" data-lane="${object.id}"
          >${typeIcon(object.type)}${model.nameOf(object.id)}</span
        >`
    )}`;
  $('#main').append(node);
  return node;
}
/* What a drop here will do, in the words of the Problem that it makes, if it makes one. */
function landing(model, task, start, to, all) {
  const from = ready(model, task);
  const at =
    Math.floor(start / DAY) === Math.floor(task.start / DAY)
      ? clockAt(model.frame, start)
      : label({ ...model, multi: true }, start);
  const end = start + task.end - task.start;
  const late =
    all.length < 2 &&
    from > start &&
    [...task.all, ...task.any]
      .map((id) => model.taskById.get(id))
      .filter((other) => other?.end > start)
      .sort((a, b) => b.end - a.end)[0];
  const busy =
    to &&
    all.length < 2 &&
    model.timed.find(
      (other) => other.id !== task.id && other.performerId === to && other.start < end && other.end > start
    );
  const given = to === task.performerId ? '' : `, ${to ? model.nameOf(to) : 'no performer'}`;
  return `${all.length < 2 && start === from ? `As soon as it can, ${at}` : at}${given}${
    late ? `, before “${late.name}” finishes` : busy ? `, at the same time as “${busy.name}”` : ''
  }`;
}
function dragTask(event, el) {
  const model = studio.model;
  const task = model.taskById.get(el.dataset.bar);
  const box = el.closest('.tl-clip');
  const [axisStart, axisEnd] = box.dataset.axis.split(',').map(Number);
  const per = (axisEnd - axisStart) / (box.clientWidth - token('--gutter'));
  const size = event.target.closest('[data-edge]');
  /* One of several selected bars takes the others with it, unless it is being made longer or shorter. */
  const all = !size && chosen('task').includes(task.id) ? chosen('task') : [task.id];
  const others = all
    .filter((id) => id !== task.id)
    .map((id) => [model.taskById.get(id), $(`.tl [data-bar="${CSS.escape(id)}"]`)])
    .filter(([, bar]) => bar);
  const bars = [el, ...others.map(([, bar]) => bar)];
  const first = Math.min(...all.map((id) => model.taskById.get(id).start ?? Infinity));
  const startX = event.clientX;
  const startY = event.clientY;
  let on = false;
  let start = task.start;
  let end = task.end;
  let to = task.performerId;
  let note;
  let spare;
  if (task.made) return false;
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
        for (const bar of bars) bar.classList.add('lifted');
        for (const bar of bars) bar.closest('.tl-row').style.zIndex = 7;
        /* The bar under the pointer says where they are going, so its lane is above the others. */
        el.closest('.tl-row').style.zIndex = 8;
        note = document.createElement('span');
        note.className = 'dim';
        el.append(note);
        if (!size) spare = shelf(model);
      }
      const snapped = (x) => Math.round(x / SNAP) * SNAP;
      /* The moment when what it waits for has finished pulls a little, because it is rarely on the grid. */
      const from = all.length < 2 ? ready(model, task) : null;
      const pulled = (x) =>
        from != null && Math.abs(x - from) <= Math.max(SNAP / 2, 4 * per) ? from : snapped(x);
      if (size) {
        end = Math.max(task.start + 1, snapped(task.end + dx * per));
        el.style.width = `calc(${((end - task.start) / (axisEnd - axisStart)) * 100}% - 2px)`;
        note.textContent = `${minutes(end - task.start)}, to ${clockAt(model.frame, end)}`;
      } else {
        start =
          Math.abs(dx) < 3
            ? task.start
            : Math.max(earliest(model.frame) + task.start - first, pulled(task.start + dx * per));
        for (const [one, bar] of [[task, el], ...others]) {
          bar.style.left = `${((one.start + start - task.start - axisStart) / (axisEnd - axisStart)) * 100}%`;
          bar.style.translate = `0 ${dy}px`;
        }
        const over = document
          .elementsFromPoint(event.clientX, event.clientY)
          .filter((n) => !bars.some((bar) => bar.contains(n)))
          .map((n) => n.closest?.('[data-lane]'))
          .find(Boolean);
        /* The lane of the tasks that nobody does is a place to drop one too. */
        to = over ? over.dataset.lane : task.performerId;
        for (const r of $$('[data-lane].drop')) r.classList.remove('drop');
        if (over && to !== task.performerId) over.classList.add('drop');
        note.textContent = landing(model, task, start, to, all);
      }
      note.style.cssText = 'left:0;top:calc(100% + 5px)';
    },
    (event) => {
      setTimeout(() => document.removeEventListener('click', stop, true));
      if (!on) return;
      note.remove();
      spare?.remove();
      for (const bar of bars) {
        bar.classList.remove('lifted');
        bar.style.translate = '';
        bar.closest('.tl-row').style.zIndex = '';
      }
      for (const r of $$('[data-lane].drop')) r.classList.remove('drop');
      if (event.cancelled) return render();
      if (all.length > 1)
        return shiftChosen(start - task.start, { to: to === task.performerId ? undefined : to });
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
  edit((sim) => setDuration(item(sim, 'task', task.id), Math.max(1, length), sim), {
    flash: true,
    key: `size-${task.id}`
  });
/* One step along the grid, with a stop at the moment when what it waits for has finished. */
function step(task, direction) {
  const { model } = studio;
  const from = ready(model, task);
  const next = Math.round(task.start / SNAP) * SNAP + direction * SNAP;
  const passes = from != null && (task.start - from) * (next - from) < 0;
  return Math.max(earliest(model.frame), passes ? from : next);
}
/* The same moves from the keyboard, on a focused bar. */
export function keys(event) {
  const el = event.target.closest?.('[data-drag=task]');
  const task = el && studio.model?.taskById.get(el.dataset.bar);
  if (!task || !event.altKey || !/^Arrow/.test(event.key) || task.made) return false;
  event.preventDefault();
  const direction = /Right|Down/.test(event.key) ? 1 : -1;
  const several = !event.shiftKey && chosen('task').length > 1 && chosen('task').includes(task.id);
  if (!several) studio.selection = { kind: 'task', id: task.id };
  if (/Left|Right/.test(event.key)) {
    if (event.shiftKey) resize(task, task.end - task.start + direction * SNAP);
    else if (several) shiftChosen(direction * SNAP, { key: 'move-several' });
    else move(task, step(task, direction));
  } else {
    const ids = studio.model.everyone.map((performer) => performer.id);
    const next = ids[ids.indexOf(task.performerId) + direction];
    if (next && several) shiftChosen(0, { to: next, key: 'give-several' });
    else if (next) {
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
