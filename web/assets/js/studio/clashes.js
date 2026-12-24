/* Tasks that need the same thing at the same time. The package says which tasks and when. This reads its
   report, and finds the two ways out that a person would choose. */
import { dependents } from './edit.js';

export const clashIds = ({ context }) =>
  context?.conflicting_tasks?.length ? [context.task_id, ...context.conflicting_tasks] : [];
/* Two tasks that start together are reported once for each of them. The clash is the same. */
export const clashKey = (problem) => {
  const ids = clashIds(problem);
  return ids.length
    ? [problem.metric_id, problem.context.resource, problem.context.time, ...ids.sort()].join('|')
    : '';
};
/* The package can report several clashes over one thing as one Problem. Each is put right on its own, so
   each is listed on its own. */
export function eachClash(problem) {
  const { clashes, ...context } = problem.context || {};
  if (!clashes) return [problem];
  const out = new Map();
  for (const clash of clashes) {
    const one = { ...problem, context: { ...context, overlap: undefined, ...clash } };
    if (!out.has(clashKey(one))) out.set(clashKey(one), one);
  }
  return [...out.values()];
}
/* The task that a copy of this one can follow, so that whoever does it is free for the whole of it. */
export function followFor(task) {
  const length = task.end - task.start;
  const last = (task.performer?.tasks || []).reduce(
    (last, next) => (next.end > last.end && next.start < last.end + length ? next : last),
    task
  );
  return last.made ? task : last;
}
/* The task that came second can wait for the others, or go to someone else. Null where it cannot. */
export function waysOut(model, problem) {
  const ids = clashIds(problem);
  const tasks = ids.map((id) => model.taskById.get(id));
  if (tasks.length < 2 || !tasks.every((task) => task?.scheduled && !task.made)) return null;
  /* Of tasks that start together, the package names the one that would be first in the list first. */
  const later = tasks.reduce((last, task) => (task.start >= last.start ? task : last));
  const first = tasks
    .filter((task) => task !== later)
    .reduce((last, task) => (task.end > last.end ? task : last));
  if (dependents(model.sim, later.id).has(first.id)) return null;
  return { later, first, shared: problem.context.resource === later.performerId };
}
