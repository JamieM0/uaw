/* Edits to several tasks or objects at once. Like edit.js, every function changes the copy it is given. */
import { DAY, writeStart } from './calendar.js';
import { dependencies, duplicate, item, itemsOf, setDependencies } from './edit.js';
import { unique } from './format.js';

/* When everything that a task waits for has finished, or null when it waits for nothing. */
const freeAt = (task, ends) => {
  const known = (ids) => ids.map((id) => ends.get(id)).filter(Number.isFinite);
  const all = known(task.all);
  const any = known(task.any);
  return all.length || any.length ? Math.max(...all, any.length ? Math.min(...any) : -Infinity) : null;
};
/* Moves tasks by a number of minutes, all of them all the way. A task that waits for one of the others moves
   with it and needs no time of its own. Returns the IDs of the tasks that now start before what they wait
   for has finished. */
export function shiftTasks(sim, model, ids, by) {
  const chosen = new Set(ids);
  const was = new Map(model.timed.map((task) => [task.id, task.end]));
  const ends = new Map(was);
  const early = [];
  for (const task of [...model.timed].sort((a, b) => a.start - b.start || a.end - b.end)) {
    const raw = item(sim, 'task', task.id);
    const free = freeAt(task, ends);
    let start = task.start;
    if (raw && chosen.has(task.id)) {
      start = task.start + by;
      if (free != null && start < free) early.push(task.id);
      if (start === free) delete raw.start;
      else raw.start = writeStart(model.frame, start, raw.start);
    } else if (free != null) start = task.start > freeAt(task, was) ? Math.max(task.start, free) : free;
    ends.set(task.id, start + task.end - task.start);
  }
  return early;
}
/* Copies of several tasks, as a block of work of its own. The copies wait for each other as the originals
   do, and the block follows the last original. In a run of several days it takes the same hours of the next
   free day. Returns the ID of each copy, by the ID of its original. */
export function duplicateTasks(sim, model, ids) {
  const items = itemsOf(sim, 'task');
  const originals = items.filter((task) => ids.includes(task?.id));
  const timed = originals.map((task) => model.taskById.get(task.id)).filter((task) => task?.scheduled);
  const first = Math.min(...timed.map((task) => task.start));
  const last = Math.max(...timed.map((task) => task.end));
  const by = model.multi ? Math.ceil((last - first) / DAY) * DAY : last - first;
  const copies = new Map();
  for (const { id } of originals)
    copies.set(
      id,
      unique(`${id.replace(/_copy(_\d+)?$/, '')}_copy`, [
        ...items.map((task) => task?.id),
        ...copies.values()
      ])
    );
  const block = originals.map((was) => {
    const copy = structuredClone(was);
    copy.id = copies.get(was.id);
    if (copy.name) copy.name = `${was.name} copy`;
    const waits = dependencies(was);
    const inside = (list) => list.filter((id) => copies.has(id)).map((id) => copies.get(id));
    setDependencies(copy, { all: inside(waits.all), any: inside(waits.any) });
    const start = model.taskById.get(was.id)?.start;
    if (Number.isFinite(start) && (!copy.depends_on || was.start != null))
      copy.start = writeStart(model.frame, start + by, was.start);
    return copy;
  });
  items.splice(items.indexOf(originals.at(-1)) + 1, 0, ...block);
  return copies;
}
export const duplicateSeveral = (sim, model, kind, ids) =>
  kind === 'task'
    ? duplicateTasks(sim, model, ids)
    : new Map(ids.map((id) => [id, duplicate(sim, kind, id, model.frame)]));
