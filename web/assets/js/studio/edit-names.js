/* What an edit did, in a few words, such as “move Bake bread”. It is read from the text before and after,
   so a form, a drag and a typed line are all named the same way. */
import { parseTree, valueOf } from './source-tools.js';
import { NOUN, itemsOf } from './edit.js';
import { humanise, plural } from './format.js';

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const simulation = (text) => {
  try {
    return valueOf(parseTree(text))?.simulation || null;
  } catch {
    return null;
  }
};
const nameOf = (item) => item.name || humanise(item.id);
const KINDS = Object.keys(NOUN).filter((kind) => kind !== 'element');
const listOf = (sim, kind) => {
  try {
    return (itemsOf(sim, kind) || []).filter((item) => typeof item?.id === 'string');
  } catch {
    return [];
  }
};
/* The fields of one item that differ. */
const fields = (was, now) =>
  [...new Set([...Object.keys(was), ...Object.keys(now)])].filter((key) => !same(was[key], now[key]));

const FILES = {
  start: 'Starting State',
  changes: 'Changes',
  generator: 'the Generator',
  constraints: 'Constraints'
};
const PLACED = /^(?:shape|x|y|width|height|location|start|depends_on)$/;
function verb(kind, keys) {
  if (keys.every((key) => key === 'name')) return 'rename';
  if (keys.every((key) => key === 'emoji')) return 'change the icon of';
  if (keys.every((key) => PLACED.test(key)))
    return kind === 'task' && keys.includes('location') ? 'edit' : 'move';
  if (kind === 'task' && keys.every((key) => key === 'duration')) return 'change the duration of';
  if (kind === 'task' && keys.every((key) => key === 'actor_id')) return 'change the performer of';
  return 'edit';
}

/* files: { start: [before, after], … }, as an undo step keeps them. */
export function nameEdit(files) {
  const parts = Object.keys(files);
  const others = parts.filter((part) => part !== 'start');
  const before = files.start && simulation(files.start[0]);
  const after = files.start && simulation(files.start[1]);
  if (!before || !after) {
    const [part] = parts;
    return parts.length === 1 && FILES[part] ? `edit ${FILES[part]}` : `edit ${parts.length} files`;
  }
  const out = { add: [], delete: [], changed: [] };
  for (const kind of KINDS) {
    const was = new Map(listOf(before, kind).map((item) => [item.id, item]));
    const now = new Map(listOf(after, kind).map((item) => [item.id, item]));
    const gone = [...was.values()].filter((item) => !now.has(item.id));
    const come = [...now.values()].filter((item) => !was.has(item.id));
    /* One that went and one that came with the same contents is one with a new ID. */
    if (
      gone.length === 1 &&
      come.length === 1 &&
      fields(gone[0], come[0]).every((key) => key === 'id' || key === 'name')
    )
      return `rename ${nameOf(come[0])}`;
    out.add.push(...come.map((item) => [kind, item]));
    out.delete.push(...gone.map((item) => [kind, item]));
    for (const [id, item] of now) {
      const keys = was.has(id) ? fields(was.get(id), item) : [];
      if (keys.length) out.changed.push([kind, item, keys]);
    }
  }
  /* What came or went matters most. What only followed from it, such as a dependency, is not named. */
  for (const act of ['add', 'delete'])
    if (out[act].length) {
      const [[kind, first]] = out[act];
      const one = out[act].length === 1 || !out[act].every(([other]) => other === kind);
      const main = one && (out[act].find(([other]) => other === 'task') || out[act][0])[1];
      return one ? `${act} ${nameOf(main)}` : `${act} ${plural(out[act].length, NOUN[kind])}`;
    }
  if (!out.changed.length)
    return others.length ? `edit ${FILES[others[0]] || 'the project'}` : 'edit Starting State';
  const verbs = [...new Set(out.changed.map(([kind, , keys]) => verb(kind, keys)))];
  const what = verbs.length === 1 ? verbs[0] : 'edit';
  if (out.changed.length === 1) return `${what} ${nameOf(out.changed[0][1])}`;
  const kinds = new Set(out.changed.map(([kind]) => kind));
  const many =
    kinds.size === 1 ? plural(out.changed.length, NOUN[[...kinds][0]]) : `${out.changed.length} things`;
  return `${/^(?:move|rename|change the icon of)$/.test(what) ? what : 'edit'} ${many}`;
}
