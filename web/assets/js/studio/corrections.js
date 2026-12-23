/* Turns a suggestion from the package into new text for the Starting State. */
import { BLOCKING } from './run.js';
import { valueOf, parseTree, rewrite } from './source-tools.js';
import { studio } from './session.js';
import { item } from './edit.js';

/* The package suggests when a task that starts too early could start. */
export function correct(problem) {
  const value = problem?.context?.suggested_start;
  if (value === undefined || problem.metric_id !== BLOCKING) return null;
  let doc;
  try {
    doc = valueOf(parseTree(studio.project.files.start));
  } catch {
    return null;
  }
  const task = item(doc.simulation, 'task', problem.context.task_id);
  if (!task) return null;
  task.start = value;
  return rewrite(studio.project.files.start, doc);
}
