/* One run and one check for each edit, shared by every view. */
import { parseTree, valueOf } from './source-tools.js';
import { mistakeIn } from './js-mistakes.js';
import { read, BLOCKING, UNREAD } from './model.js';

const runtime = () => window.WorkSpecRuntime;
const PROJECT = () => window.WorkSpecProjectValidator;
const DOCUMENT = () => window.WorkSpecValidator;
export { BLOCKING };
const TITLE = { changes: 'Changes', generator: 'the Generator', constraints: 'Constraints' };
const attempt = (f) => {
  try {
    return f();
  } catch (error) {
    console.error('WorkSpec run:', error);
    return null;
  }
};
export const isValid = (start) => {
  try {
    return Boolean(DOCUMENT()?.validate(valueOf(parseTree(start)))?.ok);
  } catch {
    return false;
  }
};

/* files: the four sources. Returns { model } or, when the Starting State cannot be read, { fault }. */
export function resolve(files, { seed = 1 } = {}) {
  let doc;
  try {
    doc = valueOf(parseTree(files.start));
  } catch (error) {
    return {
      fault: {
        kind: 'syntax',
        line: error.line,
        column: error.column,
        offset: error.offset,
        message: error.message
      }
    };
  }
  const sim = doc?.simulation;
  if (!sim || typeof sim !== 'object' || Array.isArray(sim))
    return {
      fault: { kind: 'shape', line: 1, column: 1, offset: 0, message: 'The file has no “simulation” part.' }
    };
  if (!/^2\.\d+$/.test(sim.schema_version || '') && !sim.world && !sim.process)
    return {
      fault: {
        kind: 'version',
        line: 1,
        column: 1,
        offset: 0,
        message: 'This project is written for WorkSpec 1.'
      },
      doc
    };
  const run = attempt(() => runtime().runProject(doc, files.changes, files.generator, { seed }));
  let result = null;
  /* Before 2.2 a project was one document, so only the document is checked. */
  if (sim.schema_version === '2.2')
    result = attempt(() =>
      PROJECT().validateProject(doc, {
        changesSource: files.changes,
        generatorSource: files.generator,
        constraintsSource: files.constraints,
        seed,
        precomputedRun: () => run
      })
    );
  else {
    const d = attempt(() => DOCUMENT().validate(doc));
    result = {
      problems: [...(d?.problems || []), ...(run?.problems || [])],
      changesAnalysis: run?.changesAnalysis
    };
  }
  if (!result)
    result = {
      problems: [
        {
          metric_id: 'project.unreadable',
          title: 'Project could not be checked',
          severity: 'error',
          detail:
            'WorkSpec could not read this project. Check that world, objects and tasks have the right shape.',
          instance: '/simulation',
          scope: 'document',
          provenance: { layer: 'document', source: 'start.workspec.json' },
          context: {},
          suggestions: []
        }
      ]
    };
  const model = read({ doc, run, result, text: files });
  /* The effects behind a value, as the package recorded them while it ran the project. */
  model.causesOf = (id, property, time) =>
    attempt(() => runtime().causesOf(run, id, property, time + model.frame.offset)) || [];
  /* The files that did not load, each with its first mistake where the browser can name the line. */
  model.unread = model.problems
    .filter((problem) => UNREAD[problem.metric_id])
    .map((problem) => {
      const file = UNREAD[problem.metric_id];
      const at = mistakeIn(files[file], problem.detail);
      problem.message = at
        ? `Line ${at.line} of ${TITLE[file]} has a mistake: ${at.message}`
        : `${TITLE[file]} could not be loaded: ${problem.detail.replace(/^.*could not be loaded: /, '')}`;
      return { file, title: TITLE[file], key: problem.key, ...at };
    });
  model.blocked =
    model.problems.find((problem) => problem.metric_id === BLOCKING && problem.severity === 'error') || null;
  return { model };
}
export const analyse = (changes, taskIds) =>
  attempt(() => runtime().analyzeChanges(changes, { taskIds })) || {
    diagnostics: [],
    taskReferences: [],
    handlers: [],
    targetReferences: []
  };
/* The Changes source as the package reads it: where its handlers are, and what each one does. */
let reading = null;
export function readingOf(changes) {
  if (reading?.changes === changes) return reading;
  let effects = null;
  try {
    effects = runtime().compileChanges(changes);
  } catch {
    /* The run already reports why it cannot load. */
  }
  return (reading = { changes, analysis: analyse(changes), effects, again: readingOf });
}
