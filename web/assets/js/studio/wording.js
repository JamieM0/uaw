/* Problems in plain words. WorkSpec writes for whoever reads the files. The most common problems also
   get a sentence for whoever does the work, and the original stays on the Problems screen beside it.
   Nothing here decides what is a problem. */
import { listed, lower, prop, show, showAs } from './format.js';

/* Each takes the problem and names for things, and returns a sentence, or '' to keep WorkSpec's own. */
const PLAIN = {
  'task.reference.invalid_actor': ({ context }, { task, thing, exists }) =>
    !task
      ? ''
      : !context.actor_id
        ? `${task} has no performer`
        : exists(context.actor_id)
          ? `${task} needs ${thing(context.actor_id)}, who cannot work then`
          : `${task} is given to “${context.actor_id}”, who is not in Objects`,
  'task.reference.invalid_dependency': ({ context }, { task }) =>
    task && context.dependency_id ? `${task} waits for “${context.dependency_id}”, which does not exist` : '',
  'task.integrity.invalid_duration': ({ context }, { task }) => {
    const given = context.duration ?? context.value;
    if (!task) return '';
    return given === undefined
      ? `${task} does not say how long it takes`
      : `${task} takes “${show(given)}”, which is not a length of time`;
  },
  'temporal.scheduling.dependency_violation': (_, { task, waitsFor }) =>
    task
      ? `${task} starts before ${waitsFor.length ? listed(waitsFor) : 'what it waits for'} has finished`
      : '',
  'timing.resolution.dependency_unresolved': (_, { task }) =>
    task ? `${task} cannot start, because something it waits for never finishes` : '',
  'task.integrity.invalid_start_time': (_, { task }) =>
    task ? `${task} has a start time that WorkSpec cannot read` : '',
  'reservation.capacity.exceeded': ({ context }, { thing, clash }) =>
    context.resource && context.capacity !== undefined
      ? `${thing(context.resource)} has a capacity of ${context.capacity}, but ${clash ? `${clash.tasks} need ${context.used} ${clash.when}` : 'more is needed'}`
      : '',
  /* With no tasks there are no moments to test, and WorkSpec reports that as a failure of the rule. */
  'constraint.execution.failed': (_, { idle }) =>
    idle ? 'Rules cannot be tested yet, because there are no tasks to run' : '',
  'reservation.exclusive.conflict': ({ context }, { thing, clash }) =>
    context.resource
      ? `${thing(context.resource)} is needed by ${clash ? `${clash.tasks} ${clash.when}` : 'two tasks at once'}`
      : '',
  'timing.not_overlap.violation': (_, { clash }) =>
    clash ? `${clash.tasks} may not overlap, but do ${clash.when}` : ''
};
/* Who clashes, the one that started first named first, and for how long. */
const NAMED = 4;
function clashIn({ context }, { taskById, span }) {
  if (!context?.conflicting_tasks?.length) return null;
  const all = [context.task_id, ...context.conflicting_tasks]
    .map((id) => taskById.get(id) || { name: id, start: 0 })
    .sort((a, b) => a.start - b.start)
    .map((task) => `“${task.name}”`);
  const names = all.length > NAMED ? [...all.slice(0, NAMED - 1), `${all.length - NAMED + 1} more`] : all;
  const { start, end } = context.overlap || {};
  return { tasks: listed(names), when: end > start ? `from ${span(start, end)}` : 'at once' };
}
/* What broke a rule: the value that the rule itself reports, and how it got there. Only for a rule about
   one value. Any other keeps the words its author gave it. */
const BOUND = /^(?:min|max|not)$/;
function broke({ violation, objects, time }, { byId, nameOf, valueOf, placeOf, end }) {
  const { property, observed, expected } = violation || {};
  if (!property || observed === null || !/^(?:number|string|boolean)$/.test(typeof observed)) return '';
  const keys = expected && typeof expected === 'object' ? Object.keys(expected) : null;
  if (keys ? keys.length !== 1 || !BOUND.test(keys[0]) : typeof expected !== typeof observed) return '';
  const about = objects.filter((id) => byId.has(id) && valueOf(id, property, time ?? Infinity) === observed);
  if (about.length !== 1) return '';
  const [id] = about;
  if (property === 'location') return `${nameOf(id)} was at ${placeOf(observed)}`;
  const own = property === 'quantity' ? byId.get(id).properties?.unit : '';
  const said = (value) => `${showAs(property, value)}${own && typeof value === 'number' ? ` ${own}` : ''}`;
  const what = `${nameOf(id)} ${lower(prop(property).name)}`;
  if (!keys)
    return `${what} ${time == null || time >= end ? 'ended as' : 'was'} ${said(observed)}, not ${said(expected)}`;
  const was = time == null ? undefined : valueOf(id, property, time - 1e-6);
  if (typeof observed !== 'number' || typeof was !== 'number')
    return `${what} ${was === undefined || was === observed ? 'was' : 'became'} ${said(observed)}`;
  return `${what} ${observed < was ? 'fell to' : observed > was ? 'rose to' : 'was'} ${said(observed)}`;
}
export function plainly(problem, model) {
  const { taskById, byId, nameOf } = model;
  const task = taskById.get(problem.context?.task_id);
  /* An unfinished task that waits is late for the tasks that end after it starts. */
  const late = [...(task?.all || []), ...(task?.any || [])]
    .map((id) => taskById.get(id))
    .filter((other) => other && !(other.end <= task.start));
  return (
    broke(problem, model) ||
    PLAIN[problem.metric_id]?.(
      { ...problem, context: problem.context || {} },
      {
        task: task && `“${task.name}”`,
        waitsFor: late.map((other) => `“${other.name}”`),
        thing: (id) => nameOf(id),
        exists: (id) => byId.has(id),
        idle: !taskById.size,
        clash: clashIn(problem, model)
      }
    ) ||
    ''
  );
}
