/* Bringing an older project to WorkSpec 2.2. The package converts WorkSpec 1. From 2.0 and 2.1 the one
   difference is where effects live: 2.2 keeps them in Changes, so each interaction is written there as
   code. Both versions are then run and compared, so nothing is offered that behaves differently. */
import { parseTree, valueOf, rewrite, equal } from './source-tools.js';
import { read } from './model.js';

const SCHEMA = 'https://universalautomation.wiki/workspec/v2.2.schema.json';
const plain = (v) => v && typeof v === 'object' && !Array.isArray(v);
const code = (v) =>
  JSON.stringify(v).replace(/^"((?:[^"\\']|\\[^u])*)"$/, (_, x) => `'${x.replace(/\\"/g, '"')}'`);
const fixed = (v) => !plain(v) || !Object.keys(v).some((k) => /^\$|^(ref|expr|expression)$/.test(k));
const object = (v) =>
  JSON.stringify(v, null, 2)
    .replace(/^(\s*)"([A-Za-z_$][\w$]*)":/gm, '$1$2:')
    .replace(/\n/g, '\n    ');

/* One interaction as calls, or null when it uses something Changes cannot say. */
function calls(x) {
  if (!plain(x) || x.when !== undefined) return null;
  const after = x.temporary === true ? ', { temporary: true }' : '';
  if (x.action === 'create') return plain(x.object) ? [`create(${object(x.object)});`] : null;
  if (typeof x.target_id !== 'string') return null;
  if (x.action === 'delete') return [`remove(${code(x.target_id)});`];
  const out = [];
  for (const [name, c] of Object.entries(x.property_changes || {})) {
    if (!plain(c)) return null;
    const has = (k) => Object.hasOwn(c, k);
    const at = `${code(x.target_id)}, ${code(name)}`;
    if (has('to') || has('set')) {
      const v = has('to') ? c.to : c.set;
      if (!fixed(v)) return null;
      out.push(
        name === 'location' && typeof v === 'string'
          ? `move(${code(x.target_id)}, ${code(v)}${after});`
          : `set(${at}, ${code(v)}${after});`
      );
    } else if (typeof c.delta === 'number') out.push(`change(${at}, ${c.delta}${after});`);
    else if (has('increment')) out.push(`change(${at}, 1${after});`);
    else if (has('decrement')) out.push(`change(${at}, -1${after});`);
    else return null;
  }
  return out;
}
function handler(task) {
  const start = [];
  const end = [];
  for (const x of task.interactions) {
    const c = calls(x);
    if (!c) return null;
    (x.temporary === true || x.at === 'start' ? start : end).push(...c);
  }
  const block = (name, lines) =>
    lines.length ? `  task.${name}(() => {\n${lines.map((l) => `    ${l}`).join('\n')}\n  });\n` : '';
  return start.length + end.length
    ? `WorkSpec.task(${code(task.id)}, (task) => {\n${block('onStart', start)}${block('onComplete', end)}});\n`
    : '';
}
/* What each object's values were over time, as one comparable value. */
function outcome(doc, files) {
  const run = globalThis.WorkSpecRuntime.runProject(doc, files.changes, files.generator, {
    seed: files.seed
  });
  const m = read({ doc, run, result: { problems: [] }, text: files });
  return {
    values: [...m.series.values()]
      .map((s) => [
        s.key,
        s.points.map((p) => [p.t === -Infinity ? 'start' : Math.round(p.t * 1000) / 1000, p.v])
      ])
      .sort((a, b) => (a[0] < b[0] ? -1 : 1)),
    times: m.timed.map((t) => [t.id, t.start, t.end])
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
  for (const t of sim.process?.tasks || []) {
    if (!t?.interactions) continue;
    if (!t.interactions.length) {
      delete t.interactions;
      continue;
    }
    const h = handler(t);
    if (h === null) stuck.push(t.id);
    else {
      if (h) written.push(h);
      delete t.interactions;
    }
  }
  const beyond = ['work_definitions', 'expressions'].filter((k) => sim.process?.[k] || sim[k]);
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
