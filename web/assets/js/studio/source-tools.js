/* Reading and rewriting the Starting State as text. Pure functions, no DOM.
   A form edit changes only the characters it has to: comments, spacing, key order and
   fields Studio does not know about all stay as the author left them. */

export class SourceError extends Error {
  constructor(message, offset, text) {
    const before = text.slice(0, offset).split('\n');
    super(message);
    this.offset = offset;
    this.line = before.length;
    this.column = before.at(-1).length + 1;
  }
}

/* A JSON tree with the position of every value. Comments are allowed, as the editor allows them. */
export function parseTree(text) {
  let i = text.charCodeAt(0) === 0xfeff ? 1 : 0;
  const fail = (message, at = i) => {
    throw new SourceError(message, at, text);
  };
  const found = () => (i >= text.length ? 'the file ends' : `found “${text[i]}”`);
  const skip = () => {
    for (;;) {
      while (i < text.length && ' \t\r\n'.includes(text[i])) i++;
      if (text.startsWith('//', i)) {
        const n = text.indexOf('\n', i);
        i = n < 0 ? text.length : n;
        continue;
      }
      if (text.startsWith('/*', i)) {
        const n = text.indexOf('*/', i + 2);
        if (n < 0) fail('This comment is never closed.');
        i = n + 2;
        continue;
      }
      return;
    }
  };
  const string = () => {
    const start = i++;
    while (i < text.length && text[i] !== '"') {
      if (text[i] === '\n') fail('This text is missing its closing quote.', start);
      i += text[i] === '\\' ? 2 : 1;
    }
    if (i >= text.length) fail('This text is missing its closing quote.', start);
    i++;
    try {
      return { type: 'string', start, end: i, value: JSON.parse(text.slice(start, i)) };
    } catch {
      fail('This text contains an invalid character or escape.', start);
    }
  };
  const value = () => {
    skip();
    const start = i;
    const char = text[i];
    if (char === '{') {
      i++;
      const props = [];
      skip();
      if (text[i] === '}') {
        i++;
        return { type: 'object', start, end: i, props };
      }
      for (;;) {
        skip();
        if (text[i] === '}' && props.length) fail('There is an extra comma before this brace.');
        if (text[i] !== '"') fail(`Expected a name in double quotes, but ${found()}.`);
        const key = string();
        skip();
        if (text[i] !== ':') fail(`Expected “:” after “${key.value}”, but ${found()}.`);
        i++;
        const node = value();
        props.push({ key: key.value, start: key.start, node });
        skip();
        if (text[i] === ',') {
          i++;
          continue;
        }
        if (text[i] === '}') {
          i++;
          return { type: 'object', start, end: i, props };
        }
        fail(`Expected “,” or “}” after “${key.value}”, but ${found()}.`);
      }
    }
    if (char === '[') {
      i++;
      const items = [];
      skip();
      if (text[i] === ']') {
        i++;
        return { type: 'array', start, end: i, items };
      }
      for (;;) {
        skip();
        if (text[i] === ']' && items.length) fail('There is an extra comma before this bracket.');
        items.push(value());
        skip();
        if (text[i] === ',') {
          i++;
          continue;
        }
        if (text[i] === ']') {
          i++;
          return { type: 'array', start, end: i, items };
        }
        fail(`Expected “,” or “]” in this list, but ${found()}.`);
      }
    }
    if (char === '"') return string();
    const match = /^(?:-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?|true|false|null)(?![\w.])/.exec(
      text.slice(i, i + 64)
    );
    if (!match) fail(`Expected a value, but ${found()}.`);
    i += match[0].length;
    return { type: 'literal', start, end: i, value: JSON.parse(match[0]) };
  };
  const tree = value();
  skip();
  if (i < text.length) fail(`Expected nothing more, but ${found()}.`);
  return tree;
}
export function valueOf(node) {
  if (node.type === 'object') {
    const object = {};
    for (const member of node.props)
      Object.defineProperty(object, member.key, {
        value: valueOf(member.node),
        enumerable: true,
        configurable: true,
        writable: true
      });
    return object;
  }
  return node.type === 'array' ? node.items.map(valueOf) : node.value;
}
export const parse = (text) => valueOf(parseTree(text));

export const equal = (a, b) =>
  a === b ||
  (a &&
    b &&
    typeof a === 'object' &&
    typeof b === 'object' &&
    Array.isArray(a) === Array.isArray(b) &&
    Object.keys(a).length === Object.keys(b).length &&
    Object.keys(a).every((key) => Object.hasOwn(b, key) && equal(a[key], b[key])));

/* The text for `next`, keeping every untouched character of `text`. */
export function rewrite(text, next) {
  let tree;
  try {
    tree = parseTree(text);
  } catch {
    return JSON.stringify(next, null, 2);
  }
  const unit = text.match(/\n([ \t]+)\S/)?.[1] || '  ';
  const indentAt = (at) => text.slice(text.lastIndexOf('\n', at - 1) + 1, at).match(/^[ \t]*/)[0];
  const fresh = (value, indent) =>
    (JSON.stringify(value, null, unit) ?? 'null').replace(/\n/g, '\n' + indent);
  const idOf = (value) =>
    value && typeof value === 'object' && typeof value.id === 'string' ? value.id : null;

  const print = (node, value) => {
    if (equal(valueOf(node), value)) return text.slice(node.start, node.end);
    if (
      node.type === 'object' &&
      value &&
      typeof value === 'object' &&
      !Array.isArray(value) &&
      node.props.length
    ) {
      const had = new Map(node.props.map((event) => [event.key, event]));
      return members(
        node,
        node.props.map((element) => ({ start: element.start, end: element.node.end, key: element.key })),
        Object.keys(value)
          .filter((key) => value[key] !== undefined)
          .map((key) => ({
            from: had.has(key) ? node.props.indexOf(had.get(key)) : -1,
            text: had.has(key)
              ? text.slice(had.get(key).start, had.get(key).node.start) + print(had.get(key).node, value[key])
              : null,
            make: (indent, inline) =>
              JSON.stringify(key) + ': ' + (inline ? JSON.stringify(value[key]) : fresh(value[key], indent))
          }))
      );
    }
    if (node.type === 'array' && Array.isArray(value) && node.items.length) {
      const old = node.items.map(valueOf);
      const taken = new Set();
      /* Follow items by id, then by value, so moving or removing one does not rewrite the rest. */
      const match = value.map((x) => {
        const id = idOf(x);
        const j = old.findIndex((o, index) => !taken.has(index) && (id ? idOf(o) === id : equal(o, x)));
        if (j >= 0) taken.add(j);
        return j;
      });
      if (value.length === old.length)
        match.forEach((j, index) => {
          if (j < 0 && !taken.has(index)) {
            match[index] = index;
            taken.add(index);
          }
        });
      return members(
        node,
        node.items,
        value.map((item, index) => ({
          from: match[index],
          text: match[index] >= 0 ? print(node.items[match[index]], item) : null,
          make: (indent, inline) => (inline ? JSON.stringify(item) : fresh(item, indent))
        }))
      );
    }
    const line = indentAt(node.start);
    const own = text.slice(node.start, node.end);
    const flat = !own.includes('\n') && node.type !== 'literal' && node.type !== 'string' && own.length > 2;
    return flat ? spaced(value) : fresh(value, line);
  };
  const spaced = (value) =>
    JSON.stringify(value, null, 1)
      .replace(/\n\s*/g, ' ')
      .replace(/^([[{]) /, '$1')
      .replace(/ ([\]}])$/, '$1');
  /* Rebuild a list of members. Each kept member carries the text before it, so comments travel with it. */
  const members = (node, old, next) => {
    if (!next.length) return text[node.start] + text[node.end - 1];
    const lead = (item) => {
      const from = item ? old[item - 1].end : node.start + 1;
      const gap = text.slice(from, old[item].start);
      return item ? gap.slice(comma(gap) + 1) : gap;
    };
    const inline = !text.slice(node.start, node.end).includes('\n');
    const first = lead(0);
    const indent = inline ? '' : indentAt(old[0].start);
    const gap = inline ? (old.length > 1 ? lead(1) : ' ') : '\n' + indent;
    const after = (item) => {
      const to = item + 1 < old.length ? old[item + 1].start : node.end - 1;
      const g = text.slice(old[item].end, to);
      return item + 1 < old.length ? g.slice(0, comma(g)) : '';
    };
    const tail = text.slice(old.at(-1).end, node.end - 1);
    let out = text[node.start];
    next.forEach((member, index) => {
      const kept = member.from >= 0;
      out += kept
        ? index && member.from === 0
          ? inline
            ? gap
            : first
          : !index && member.from
            ? inline
              ? first
              : lead(member.from)
            : lead(member.from)
        : index || !inline
          ? gap
          : first;
      out += kept ? member.text : member.make(indent, inline);
      if (index < next.length - 1) out += (kept ? after(member.from) : '') + ',';
    });
    return out + tail + text[node.end - 1];
  };
  /* The separating comma in a gap, skipping commas inside comments. */
  const comma = (gap) => {
    let i = 0;
    while (i < gap.length) {
      if (gap.startsWith('//', i)) {
        const n = gap.indexOf('\n', i);
        i = n < 0 ? gap.length : n;
      } else if (gap.startsWith('/*', i)) i = gap.indexOf('*/', i) + 2;
      else if (gap[i] === ',') return i;
      else i++;
    }
    return -1;
  };
  return text.slice(0, tree.start) + print(tree, next) + text.slice(tree.end);
}

/* ---------- Finding things ---------- */
export function nodeAt(tree, path) {
  let node = tree;
  for (const key of path) {
    node =
      node?.type === 'object'
        ? node.props.find((event) => event.key === key)?.node
        : node?.type === 'array'
          ? node.items[key]
          : null;
    if (!node) return null;
  }
  return node;
}
const PLACES = {
  task: [['process', 'tasks']],
  object: [['world', 'objects']],
  location: [
    ['world', 'layout', 'locations'],
    ['world', 'locations']
  ],
  digital: [
    ['digital_space', 'digital_locations'],
    ['digital_space', 'digital_objects']
  ],
  connection: [['digital_space', 'connections']],
  display: [['displays'], ['world', 'displays']]
};
/* The path to one task, object, location and so on, inside the document. */
export function findPath(doc, kind, id, inner) {
  for (const place of PLACES[kind] || []) {
    const path = ['simulation', ...place];
    const list = path.reduce((value, key) => value?.[key], doc);
    const index = Array.isArray(list) ? list.findIndex((x) => x?.id === id) : -1;
    if (index < 0) continue;
    if (inner) {
      const n = (list[index].rectangles || []).findIndex((element) => element?.id === inner);
      if (n >= 0) return [...path, index, 'rectangles', n];
    }
    return [...path, index];
  }
  return null;
}
/* The place the cursor is inside, as { kind, id, path, node } or null. */
export function placeAt(tree, offset) {
  for (const [kind, places] of Object.entries(PLACES))
    for (const place of places) {
      const list = nodeAt(tree, ['simulation', ...place]);
      if (list?.type !== 'array') continue;
      const index = list.items.findIndex((n) => offset >= n.start && offset <= n.end);
      const node = list.items[index];
      const id = node?.type === 'object' && node.props.find((event) => event.key === 'id')?.node.value;
      if (id) return { kind, id, path: ['simulation', ...place, index], node };
    }
  return null;
}
/* What the cursor is inside, as { kind, id } or null. */
export function thingAt(tree, offset) {
  const place = placeAt(tree, offset);
  return place && { kind: place.kind, id: place.id };
}
/* The name of the field whose text the cursor is in, or null when it is in no text. */
export function fieldAt(node, offset, name = '') {
  if (offset <= node.start || offset >= node.end) return null;
  if (node.type === 'string') return name;
  const inside =
    node.type === 'object'
      ? node.props.map((member) => [member.node, member.key])
      : (node.items || []).map((item) => [item, name]);
  for (const [child, key] of inside) {
    const found = fieldAt(child, offset, key);
    if (found !== null) return found;
  }
  return null;
}
/* Paths whose value differs, outermost first where one side is missing. */
export function diffPaths(before, after, path = [], out = [], limit = 12) {
  if (out.length >= limit || equal(before, after)) return out;
  if (
    before &&
    after &&
    typeof before === 'object' &&
    typeof after === 'object' &&
    Array.isArray(before) === Array.isArray(after)
  ) {
    const ids =
      Array.isArray(after) &&
      after.every((x) => typeof x?.id === 'string') &&
      before.every((x) => typeof x?.id === 'string');
    if (ids)
      after.forEach((item, index) => {
        const was = before.find((y) => y.id === item.id);
        if (!was) out.push([...path, index]);
        else diffPaths(was, item, [...path, index], out, limit);
      });
    else
      for (const key of Object.keys(after))
        if (!Object.hasOwn(before, key)) out.push([...path, Array.isArray(after) ? +key : key]);
        else diffPaths(before[key], after[key], [...path, Array.isArray(after) ? +key : key], out, limit);
    return out;
  }
  out.push(path);
  return out;
}
/* The smallest edit that turns one text into another. */
export function smallest(before, after) {
  let start = 0;
  const max = Math.min(before.length, after.length);
  while (start < max && before[start] === after[start]) start++;
  let same = 0;
  while (same < max - start && before[before.length - 1 - same] === after[after.length - 1 - same]) same++;
  return { start, end: before.length - same, text: after.slice(start, after.length - same) };
}
