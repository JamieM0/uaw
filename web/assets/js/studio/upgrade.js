/* Bringing an older project to WorkSpec 2.2. The package converts WorkSpec 1. From 2.0 and 2.1 the one
   difference is where effects live: 2.2 keeps them in Changes, so each interaction is written there as
   code. Both versions are then run and compared, so nothing is offered that behaves differently. */
import { parseTree, valueOf, rewrite, equal } from './source-tools.js';
import { read } from './model.js';

const SCHEMA = 'https://universalautomation.wiki/workspec/v2.2.schema.json';
const plain = (value) => value && typeof value === 'object' && !Array.isArray(value);
const code = (value) =>
  JSON.stringify(value).replace(/^"((?:[^"\\']|\\[^u])*)"$/, (_, x) => `'${x.replace(/\\"/g, '"')}'`);
const fixed = (value) =>
  !plain(value) || !Object.keys(value).some((key) => /^\$|^(ref|expr|expression)$/.test(key));
const object = (value) =>
  JSON.stringify(value, null, 2)
    .replace(/^(\s*)"([A-Za-z_$][\w$]*)":/gm, '$1$2:')
    .replace(/\n/g, '\n    ');

/* One interaction as calls, or null when it uses something Changes cannot say. */
function calls(interaction) {
  if (!plain(interaction) || interaction.when !== undefined) return null;
  const after = interaction.temporary === true ? ', { temporary: true }' : '';
  if (interaction.action === 'create')
    return plain(interaction.object) ? [`create(${object(interaction.object)});`] : null;
  if (typeof interaction.target_id !== 'string') return null;
  if (interaction.action === 'delete') return [`remove(${code(interaction.target_id)});`];
  const out = [];
  for (const [name, change] of Object.entries(interaction.property_changes || {})) {
    if (!plain(change)) return null;
    const has = (key) => Object.hasOwn(change, key);
    const at = `${code(interaction.target_id)}, ${code(name)}`;
    if (has('to') || has('set')) {
      const value = has('to') ? change.to : change.set;
      if (!fixed(value)) return null;
      out.push(
        name === 'location' && typeof value === 'string'
          ? `move(${code(interaction.target_id)}, ${code(value)}${after});`
          : `set(${at}, ${code(value)}${after});`
      );
    } else if (typeof change.delta === 'number') out.push(`change(${at}, ${change.delta}${after});`);
    else if (has('increment')) out.push(`change(${at}, 1${after});`);
    else if (has('decrement')) out.push(`change(${at}, -1${after});`);
    else return null;
  }
  return out;
}
function handler(task) {
  const start = [];
  const end = [];
  for (const interaction of task.interactions) {
    const c = calls(interaction);
    if (!c) return null;
    (interaction.temporary === true || interaction.at === 'start' ? start : end).push(...c);
  }
  const block = (name, lines) =>
    lines.length ? `  task.${name}(() => {\n${lines.map((line) => `    ${line}`).join('\n')}\n  });\n` : '';
  return start.length + end.length
    ? `WorkSpec.task(${code(task.id)}, (task) => {\n${block('onStart', start)}${block('onComplete', end)}});\n`
    : '';
}
/* What each object's values were over time, as one comparable value. */
function outcome(doc, files) {
  const run = globalThis.WorkSpecRuntime.runProject(doc, files.changes, files.generator, {
    seed: files.seed
  });
  const model = read({ doc, run, result: { problems: [] }, text: files });
  return {
    values: [...model.series.values()]
      .map((series) => [
        series.key,
        series.points.map((point) => [
          point.time === -Infinity ? 'start' : Math.round(point.time * 1000) / 1000,
          point.value
        ])
      ])
      .sort((a, b) => (a[0] < b[0] ? -1 : 1)),
    times: model.timed.map((task) => [task.id, task.start, task.end])
  };
}
/* Returns { start, changes, notes, stuck }. stuck lists tasks whose effects need a person to rewrite them. */
export function upgrade(files, seed = 1) {
  let doc = valueOf(parseTree(files.start));
  let start = files.start;
  const notes = [];
  const first = !/^2\./.test(doc.simulation?.schema_version || '');
  if (first) {
    doc = globalThis.WorkSpecMigration.migrate(doc, {
      addSchema: true,
      defaultCurrency: 'USD',
      defaultLocale: 'en-US',
      defaultTimezone: 'UTC'
    });
    start = JSON.stringify(doc, null, 2);
    notes.push(
      'WorkSpec 1 becomes WorkSpec 2: objects and locations move into “world”, tasks into “process”.'
    );
  }
  const next = structuredClone(doc);
  const sim = next.simulation;
  const stuck = [];
  const written = [];
  for (const task of sim.process?.tasks || []) {
    if (!task?.interactions) continue;
    if (!task.interactions.length) {
      delete task.interactions;
      continue;
    }
    const lines = handler(task);
    if (lines === null) stuck.push(task.id);
    else {
      if (lines) written.push(lines);
      delete task.interactions;
    }
  }
  const beyond = ['work_definitions', 'expressions'].filter((key) => sim.process?.[key] || sim[key]);
  if (stuck.length || beyond.length)
    return {
      start,
      changes: files.changes,
      notes,
      stuck,
      to: doc.simulation.schema_version,
      same: first ? null : true
    };
  sim.schema_version = '2.2';
  if (next.$schema || first) next.$schema = SCHEMA;
  notes.push('The version becomes 2.2.');
  if (written.length)
    notes.push(
      `The effects of ${written.length === 1 ? '1 task move' : `${written.length} tasks move`} from “interactions” into Changes.`
    );
  const changes = written.length
    ? `${files.changes.trim() ? `${files.changes.replace(/\s*$/, '')}\n\n` : ''}${written.join('\n')}`
    : files.changes;
  let same = false;
  try {
    same = equal(outcome(doc, { ...files, seed }), outcome(next, { ...files, changes, seed }));
  } catch {
    /* Then it cannot be promised. */
  }
  return { start: rewrite(start, next), changes, notes, stuck, to: '2.2', same };
}
