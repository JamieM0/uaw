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
    const c = text[i];
    if (c === '{') {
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
        const k = string();
        skip();
        if (text[i] !== ':') fail(`Expected “:” after “${k.value}”, but ${found()}.`);
        i++;
        const node = value();
        props.push({ key: k.value, start: k.start, node });
        skip();
        if (text[i] === ',') {
          i++;
          continue;
        }
        if (text[i] === '}') {
          i++;
          return { type: 'object', start, end: i, props };
        }
        fail(`Expected “,” or “}” after “${k.value}”, but ${found()}.`);
      }
    }
    if (c === '[') {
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
    if (c === '"') return string();
    const m = /^(?:-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?|true|false|null)(?![\w.])/.exec(
      text.slice(i, i + 64)
    );
    if (!m) fail(`Expected a value, but ${found()}.`);
    i += m[0].length;
    return { type: 'literal', start, end: i, value: JSON.parse(m[0]) };
  };
  const tree = value();
  skip();
  if (i < text.length) fail(`Expected nothing more, but ${found()}.`);
  return tree;
}
export function valueOf(node) {
  if (node.type === 'object') {
    const o = {};
    for (const p of node.props)
      Object.defineProperty(o, p.key, {
        value: valueOf(p.node),
        enumerable: true,
        configurable: true,
        writable: true
      });
    return o;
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
    Object.keys(a).every((k) => Object.hasOwn(b, k) && equal(a[k], b[k])));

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
  const fresh = (v, indent) => (JSON.stringify(v, null, unit) ?? 'null').replace(/\n/g, '\n' + indent);
  const idOf = (v) => (v && typeof v === 'object' && typeof v.id === 'string' ? v.id : null);

  const print = (node, v) => {
    if (equal(valueOf(node), v)) return text.slice(node.start, node.end);
    if (node.type === 'object' && v && typeof v === 'object' && !Array.isArray(v) && node.props.length) {
      const had = new Map(node.props.map((p) => [p.key, p]));
      return members(
        node,
        node.props.map((p) => ({ start: p.start, end: p.node.end, key: p.key })),
        Object.keys(v)
          .filter((k) => v[k] !== undefined)
          .map((k) => ({
            from: had.has(k) ? node.props.indexOf(had.get(k)) : -1,
            text: had.has(k)
              ? text.slice(had.get(k).start, had.get(k).node.start) + print(had.get(k).node, v[k])
              : null,
            make: (indent, inline) =>
              JSON.stringify(k) + ': ' + (inline ? JSON.stringify(v[k]) : fresh(v[k], indent))
          }))
      );
    }
    if (node.type === 'array' && Array.isArray(v) && node.items.length) {
      const old = node.items.map(valueOf);
      const taken = new Set();
      /* Follow items by id, then by value, so moving or removing one does not rewrite the rest. */
      const match = v.map((x) => {
        const id = idOf(x);
        const j = old.findIndex((o, n) => !taken.has(n) && (id ? idOf(o) === id : equal(o, x)));
        if (j >= 0) taken.add(j);
        return j;
      });
      if (v.length === old.length)
        match.forEach((j, n) => {
          if (j < 0 && !taken.has(n)) {
            match[n] = n;
            taken.add(n);
          }
        });
      return members(
        node,
        node.items,
        v.map((x, n) => ({
          from: match[n],
          text: match[n] >= 0 ? print(node.items[match[n]], x) : null,
          make: (indent, inline) => (inline ? JSON.stringify(x) : fresh(x, indent))
        }))
      );
    }
    const line = indentAt(node.start);
    const own = text.slice(node.start, node.end);
    const flat = !own.includes('\n') && node.type !== 'literal' && node.type !== 'string' && own.length > 2;
    return flat ? spaced(v) : fresh(v, line);
  };
  const spaced = (v) =>
    JSON.stringify(v, null, 1)
      .replace(/\n\s*/g, ' ')
      .replace(/^([[{]) /, '$1')
      .replace(/ ([\]}])$/, '$1');
  /* Rebuild a list of members. Each kept member carries the text before it, so comments travel with it. */
  const members = (node, old, next) => {
    if (!next.length) return text[node.start] + text[node.end - 1];
    const lead = (n) => {
      const from = n ? old[n - 1].end : node.start + 1;
      const gap = text.slice(from, old[n].start);
      return n ? gap.slice(comma(gap) + 1) : gap;
    };
    const inline = !text.slice(node.start, node.end).includes('\n');
    const first = lead(0);
    const indent = inline ? '' : indentAt(old[0].start);
    const gap = inline ? (old.length > 1 ? lead(1) : ' ') : '\n' + indent;
    const after = (n) => {
      const to = n + 1 < old.length ? old[n + 1].start : node.end - 1;
      const g = text.slice(old[n].end, to);
      return n + 1 < old.length ? g.slice(0, comma(g)) : '';
    };
    const tail = text.slice(old.at(-1).end, node.end - 1);
    let out = text[node.start];
    next.forEach((m, n) => {
      const kept = m.from >= 0;
      out += kept
        ? n && m.from === 0
          ? inline
            ? gap
            : first
          : !n && m.from
            ? inline
              ? first
              : lead(m.from)
            : lead(m.from)
        : n || !inline
          ? gap
          : first;
      out += kept ? m.text : m.make(indent, inline);
      if (n < next.length - 1) out += (kept ? after(m.from) : '') + ',';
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
  for (const k of path) {
    node =
      node?.type === 'object'
        ? node.props.find((p) => p.key === k)?.node
        : node?.type === 'array'
          ? node.items[k]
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
    const list = path.reduce((v, k) => v?.[k], doc);
    const i = Array.isArray(list) ? list.findIndex((x) => x?.id === id) : -1;
    if (i < 0) continue;
    if (inner) {
      const n = (list[i].rectangles || []).findIndex((x) => x?.id === inner);
      if (n >= 0) return [...path, i, 'rectangles', n];
    }
    return [...path, i];
  }
  return null;
}
/* What the cursor is inside, as { kind, id } or null. */
export function thingAt(tree, offset) {
  for (const [kind, places] of Object.entries(PLACES))
    for (const place of places) {
      const list = nodeAt(tree, ['simulation', ...place]);
      if (list?.type !== 'array') continue;
      const item = list.items.find((n) => offset >= n.start && offset <= n.end);
      const id = item?.type === 'object' && item.props.find((p) => p.key === 'id')?.node.value;
      if (id) return { kind, id };
    }
  return null;
}
/* Paths whose value differs, outermost first where one side is missing. */
export function diffPaths(a, b, path = [], out = [], limit = 12) {
  if (out.length >= limit || equal(a, b)) return out;
  if (a && b && typeof a === 'object' && typeof b === 'object' && Array.isArray(a) === Array.isArray(b)) {
    const ids =
      Array.isArray(b) &&
      b.every((x) => typeof x?.id === 'string') &&
      a.every((x) => typeof x?.id === 'string');
    if (ids)
      b.forEach((x, i) => {
        const was = a.find((y) => y.id === x.id);
        if (!was) out.push([...path, i]);
        else diffPaths(was, x, [...path, i], out, limit);
      });
    else
      for (const k of Object.keys(b))
        if (!Object.hasOwn(a, k)) out.push([...path, Array.isArray(b) ? +k : k]);
        else diffPaths(a[k], b[k], [...path, Array.isArray(b) ? +k : k], out, limit);
    return out;
  }
  out.push(path);
  return out;
}
/* The smallest edit that turns one text into another. */
export function smallest(a, b) {
  let s = 0;
  const max = Math.min(a.length, b.length);
  while (s < max && a[s] === b[s]) s++;
  let e = 0;
  while (e < max - s && a[a.length - 1 - e] === b[b.length - 1 - e]) e++;
  return { start: s, end: a.length - e, text: b.slice(s, b.length - e) };
}
