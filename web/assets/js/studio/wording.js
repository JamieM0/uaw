/* Problems in plain words. WorkSpec writes for whoever reads the files. The most common problems also
   get a sentence for whoever does the work, and the original stays on the Problems screen beside it.
   Nothing here decides what is a problem. */
import { listed, show } from './format.js';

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
  'reservation.capacity.exceeded': ({ context }, { thing }) =>
    context.resource && context.capacity !== undefined
      ? `${thing(context.resource)} is needed for more than its capacity of ${context.capacity}`
      : '',
  /* With no tasks there are no moments to test, and WorkSpec reports that as a failure of the rule. */
  'constraint.execution.failed': (_, { idle }) =>
    idle ? 'Rules cannot be tested yet, because there are no tasks to run' : '',
  'reservation.exclusive.conflict': ({ context }, { thing }) =>
    context.resource ? `${thing(context.resource)} is needed by two tasks at once` : ''
};
export function plainly(problem, model) {
  const { taskById, byId, nameOf } = model;
  const task = taskById.get(problem.context?.task_id);
  /* An unfinished task that waits is late for the tasks that end after it starts. */
  const late = [...(task?.all || []), ...(task?.any || [])]
    .map((id) => taskById.get(id))
    .filter((other) => other && !(other.end <= task.start));
  return (
    PLAIN[problem.metric_id]?.(
      { ...problem, context: problem.context || {} },
      {
        task: task && `“${task.name}”`,
        waitsFor: late.map((other) => `“${other.name}”`),
        thing: (id) => nameOf(id),
        exists: (id) => byId.has(id),
        idle: !model.tasks.length
      }
    ) || ''
  );
}
