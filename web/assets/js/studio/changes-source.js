/* What a task changes, as sentences someone can edit. The source stays the truth: the WorkSpec package
   says where each handler is and what it does, and this module only finds a plain call in the text, or
   writes one. A handler that does anything else is shown as code. */

/* ---------- Moving through source text ---------- */
const CLOSES = { '(': ')', '[': ']', '{': '}' };
/* The end of what starts at i: a comment, a string, a group in brackets, or one character. */
function past(text, i) {
  const char = text[i];
  if (char === '/' && text[i + 1] === '/') {
    const end = text.indexOf('\n', i);
    return end < 0 ? text.length : end;
  }
  if (char === '/' && text[i + 1] === '*') {
    const end = text.indexOf('*/', i + 2);
    return end < 0 ? text.length : end + 2;
  }
  if (char === "'" || char === '"' || char === '`') {
    for (i++; i < text.length && text[i] !== char; i++) if (text[i] === '\\') i++;
    return i + 1;
  }
  if (CLOSES[char]) {
    for (i++; i < text.length && text[i] !== CLOSES[char];) i = past(text, i);
    return i + 1;
  }
  return i + 1;
}
const blank = (text, i) => i + text.slice(i).match(/^\s*/)[0].length;
/* The next thing that is neither space nor a comment. */
function code(text, i) {
  for (;;) {
    i = blank(text, i);
    if (text[i] !== '/' || !/[/*]/.test(text[i + 1] || '')) return i;
    i = past(text, i);
  }
}

/* ---------- Plain values ---------- */
/* A value that is written out in full: { value, end }, or null for anything that has to be run. */
function plain(text, at) {
  const i = code(text, at);
  const word = /^(?:-?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?|true|false|null)(?![\w$.])/i.exec(text.slice(i));
  if (word)
    return {
      value: JSON.parse(word[0].replace(/^(-?)\./, '$10.').replace(/\.$/, '')),
      end: i + word[0].length
    };
  const char = text[i];
  if (char === "'" || char === '"') {
    const end = past(text, i);
    const inner = text.slice(i + 1, end - 1);
    if (inner.includes('\n') || /\\[^\\'"nt]/.test(inner)) return null;
    return { value: inner.replace(/\\(.)/g, (_, x) => ({ n: '\n', t: '\t' })[x] || x), end };
  }
  if (char !== '[' && char !== '{') return null;
  const all = char === '[' ? [] : {};
  for (let j = code(text, i + 1); ;) {
    if (text[j] === CLOSES[char]) return { value: all, end: j + 1 };
    let key = null;
    if (char === '{') {
      const name = /^[A-Za-z_$][\w$]*/.exec(text.slice(j));
      const quoted = name ? null : plain(text, j);
      if (!name && typeof quoted?.value !== 'string') return null;
      key = name ? name[0] : quoted.value;
      j = code(text, name ? j + name[0].length : quoted.end);
      if (text[j] !== ':' || key === '__proto__') return null;
      j++;
    }
    const item = plain(text, j);
    if (!item) return null;
    if (key === null) all.push(item.value);
    else all[key] = item.value;
    j = code(text, item.end);
    if (text[j] === ',') j = code(text, j + 1);
    else if (text[j] !== CLOSES[char]) return null;
  }
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/* ---------- Reading ---------- */
/* The function that starts at i: { name, open, close, block }. name: what it calls its argument. */
function callback(text, at) {
  const i = code(text, at);
  const head =
    /^(?:\(\s*([\w$]*)\s*\)|([\w$]+))\s*=>\s*/.exec(text.slice(i)) ||
    /^function\b\s*[\w$]*\s*\(\s*([\w$]*)\s*\)\s*(?=\{)/.exec(text.slice(i));
  if (!head) return null;
  const open = i + head[0].length;
  const name = head[1] || head[2] || '';
  if (text[open] === '{') return { name, open: open + 1, close: past(text, open) - 1, block: true };
  let close = open;
  while (close < text.length && !/[),]/.test(text[close])) close = past(text, close);
  return { name, open, close, block: false };
}
/* A plain set, change or move that starts at i, as { kind, target, property, value, held, start, end }. */
function call(text, i, name) {
  const head = /^(?:([\w$]+)\s*\.\s*)?(set|change|move)\s*\(/.exec(text.slice(i));
  if (!head || (head[1] && head[1] !== name)) return null;
  const end = past(text, i + head[0].length - 1);
  const values = plain(`[${text.slice(i + head[0].length, end - 1)}]`, 0)?.value;
  if (!values) return null;
  const kind = head[2];
  const count = kind === 'move' ? 2 : 3;
  const options = values[count] ?? {};
  if (values.length < count || values.length > count + 1) return null;
  if (typeof options !== 'object' || Object.keys(options).some((key) => key !== 'temporary')) return null;
  const [target, property, value] = kind === 'move' ? [values[0], 'location', values[1]] : values;
  if (typeof target !== 'string' || typeof property !== 'string') return null;
  if (kind === 'change' && typeof value !== 'number') return null;
  const moves = property === 'location' && kind !== 'change';
  return {
    kind: moves ? 'move' : kind,
    target,
    property,
    value,
    held: Boolean(options.temporary),
    start: i,
    end
  };
}
/* The statements of a handler, in order: plain calls, and everything between them as code. */
function statements(text, body) {
  const out = [];
  const custom = (start, end) => {
    const last = out.at(-1);
    if (last?.custom) last.end = end;
    else out.push({ custom: true, start, end });
  };
  let i = body.open;
  while ((i = blank(text, i)) < body.close) {
    if (text[i] === ';') {
      i++;
      continue;
    }
    const at = code(text, i);
    const found = at < body.close && call(text, at, body.name);
    const after = found && blank(text, found.end);
    if (
      found &&
      (after >= body.close ||
        text[after] === ';' ||
        /\n/.test(text.slice(found.end, after)) ||
        /^\/[/*]/.test(text.slice(after)))
    ) {
      out.push(found);
      i = text[after] === ';' ? after + 1 : found.end;
      continue;
    }
    if (at >= body.close) break;
    /* To the end of the statement: a semicolon, or a block with nothing that carries on after it. */
    let end = at;
    while (end < body.close && text[end] !== ';') {
      const wasBlock = text[end] === '{';
      end = past(text, end);
      if (wasBlock && !/^\s*(?:else\b|catch\b|finally\b|while\b|[.,)(;?:&|=+*/-])/.test(text.slice(end)))
        break;
    }
    if (text[end] === ';') end++;
    custom(i, Math.min(end, body.close));
    i = end;
  }
  return out;
}
/* The effect that a plain call has, in the package's own words. */
const effectOf = (phase, item) => ({
  target_id: item.target,
  property_changes: { [item.property]: item.kind === 'change' ? { delta: item.value } : { set: item.value } },
  ...(phase === 'start' ? { at: 'start' } : {}),
  ...(item.held ? { temporary: true } : {})
});
/* Everything a task changes. analysis: from the package's analyzeChanges. effects: from its
   compileChanges, or null when the source does not compile. Each item is a sentence only when the
   package says that the call has exactly that effect. */
export function readChanges(text, { analysis, effects }, taskId) {
  const items = [];
  let elsewhere = 0;
  for (const phase of ['start', 'completion']) {
    const real = [...(effects?.get(`${taskId}:${phase}`) || [])];
    let known = 0;
    for (const handler of analysis.handlers.filter((h) => h.taskId === taskId && h.phase === phase)) {
      const body = callback(text, code(text, handler.endOffset) + 1);
      if (!body) {
        items.push({
          custom: true,
          phase,
          handler,
          start: handler.offset,
          end: past(text, code(text, handler.endOffset))
        });
        known = Infinity;
        continue;
      }
      for (const item of statements(text, body)) {
        if (item.custom) known = Infinity;
        else {
          /* Code before this call may have effects of its own, so look for the next one that matches. */
          const at = real.findIndex((effect) => same(effect, effectOf(phase, item)));
          if (at < 0 || (at > 0 && known !== Infinity) || (item.held && phase !== 'start'))
            item.custom = true;
          else real.splice(0, at + 1);
        }
        items.push({ ...item, phase, handler });
      }
    }
    if (known !== Infinity) elsewhere += real.length;
  }
  for (const item of items) item.text = tidy(text, item.start, item.end);
  return { items, elsewhere };
}
/* A piece of source at the left margin. */
function tidy(text, start, end) {
  const lead = text.slice(text.lastIndexOf('\n', start - 1) + 1, start);
  const lines = ((/^\s*$/.test(lead) ? lead : '') + text.slice(start, end)).split('\n');
  const least = Math.min(...lines.filter((line) => line.trim()).map((line) => line.match(/^\s*/)[0].length));
  return lines
    .map((line) => line.slice(least))
    .join('\n')
    .trim();
}

/* ---------- Writing ---------- */
const indentAt = (text, i) => text.slice(text.lastIndexOf('\n', i - 1) + 1).match(/^[ \t]*/)[0];
const styleOf = (text) => ({
  quote: /WorkSpec\.task\(\s*'/.test(text) || !/WorkSpec\.task\(\s*"/.test(text) ? "'" : '"',
  step: /\n(\t| {2,4})\S/.exec(text)?.[1] || '  '
});
/* A value as source, with the quotes the file already uses. */
function spell(value, quote) {
  if (typeof value !== 'string') return JSON.stringify(value);
  const inner = JSON.stringify(value).slice(1, -1);
  return quote === '"' ? `"${inner}"` : `'${inner.replace(/\\"/g, '"').replace(/'/g, "\\'")}'`;
}
export function sayInCode({ kind, target, property, value, held }, quote = "'") {
  const values = kind === 'move' ? [target, value] : [target, property, value];
  return `${kind}(${values.map((v) => spell(v, quote)).join(', ')}${held ? ', { temporary: true }' : ''})`;
}
const splice = (text, start, end, next) => text.slice(0, start) + next + text.slice(end);

/* The source with one more call for this task. */
export function addChange(text, { analysis }, taskId, change) {
  const { quote, step } = styleOf(text);
  const phase = change.phase;
  const line = `${sayInCode(change, quote)};`;
  const method = phase === 'start' ? 'onStart' : 'onComplete';
  const bodies = analysis.handlers
    .filter((h) => h.taskId === taskId && h.phase === phase)
    .map((h) => callback(text, code(text, h.endOffset) + 1))
    .filter(Boolean);
  const body = bodies.at(-1);
  if (body) {
    const base = indentAt(text, body.open);
    const inside = text.slice(body.open, body.close);
    const rows = inside.trim()
      ? inside.includes('\n') && body.block
        ? inside.replace(/^[ \t]*\n/, '').trimEnd()
        : `${base}${step}${inside.trim().replace(/;?$/, ';')}`
      : '';
    const indent = rows.match(/^[ \t]*/)[0] || base + step;
    const next = `\n${rows ? `${rows}\n` : ''}${indent}${line}\n${base}`;
    return splice(text, body.open, body.close, body.block ? next : `{${next}}`);
  }
  const group = analysis.taskReferences.find((r) => r.taskId === taskId && r.form === 'grouped');
  const inner = group && callback(text, code(text, group.endOffset) + 1);
  if (inner?.block && inner.name) {
    const base = indentAt(text, inner.open);
    const piece = `${base}${step}${inner.name}.${method}(() => {\n${base}${step}${step}${line}\n${base}${step}});`;
    const inside = text
      .slice(inner.open, inner.close)
      .replace(/^[ \t]*\n/, '')
      .trimEnd();
    const rows = !inside ? piece : phase === 'start' ? `${piece}\n${inside}` : `${inside}\n${piece}`;
    return splice(text, inner.open, inner.close, `\n${rows}\n${base}`);
  }
  const was = text.trimEnd();
  return `${was}${was ? '\n\n' : ''}WorkSpec.task(${spell(taskId, quote)}).${method}(() => {\n${step}${line}\n});\n`;
}
/* The source without this call. A handler or a task that then says nothing goes too. */
export function dropChange(text, { analysis }, item) {
  let { start, end } = item;
  if (text[blank(text, end)] === ';') end = blank(text, end) + 1;
  const { handler } = item;
  const body = callback(text, code(text, handler.endOffset) + 1);
  const rest = body && text.slice(body.open, start) + text.slice(end, body.close);
  if (rest == null || rest.trim()) return withoutLine(text, start, end);
  /* The handler: from the dot before its name to its closing bracket. */
  const dot = text.lastIndexOf('.', handler.offset);
  const shut = past(text, code(text, handler.endOffset));
  const before = text.slice(0, dot).trimEnd();
  const own = /(?:^|[\s{;])(WorkSpec\s*\.\s*task\s*\(\s*(?:'[^'\n]*'|"[^"\n]*")\s*\)|[\w$]+)$/.exec(before);
  if (!own || text[blank(text, shut)] === '.') return splice(text, before.length, shut, '');
  const from = before.length - own[1].length;
  const to = text[blank(text, shut)] === ';' ? blank(text, shut) + 1 : shut;
  const group = analysis.taskReferences.find(
    (r) => r.taskId === handler.taskId && r.form === 'grouped' && r.offset < from
  );
  const inner = group && callback(text, code(text, group.endOffset) + 1);
  if (
    inner?.block &&
    inner.close > from &&
    !(text.slice(inner.open, from) + text.slice(to, inner.close)).trim()
  ) {
    const open = text.lastIndexOf('WorkSpec', group.offset);
    const close = past(text, text.indexOf('(', open));
    return withoutLine(text, open, text[close] === ';' ? close + 1 : close);
  }
  return withoutLine(text, from, to);
}
/* Takes out a piece, and the line it had to itself. */
function withoutLine(text, start, end) {
  const from = text.lastIndexOf('\n', start - 1) + 1;
  const stop = text.indexOf('\n', end);
  const to = stop < 0 ? text.length : stop + 1;
  if (text.slice(from, start).trim() || text.slice(end, to).trim()) return splice(text, start, end, '');
  const next = splice(text, from, to, '');
  /* Two blank lines in a row become one. */
  return /\n\s*\n$/.test(text.slice(0, from)) || !text.slice(0, from).trim()
    ? next.slice(0, from) + next.slice(from).replace(/^[ \t]*\n/, '')
    : next;
}
export function putChange(text, reading, item, change) {
  if (item.phase !== change.phase) {
    const next = dropChange(text, reading, item);
    return addChange(next, reading.again(next), item.handler.taskId, change);
  }
  const lead = /^[\w$]+\s*\.\s*(?=set|change|move)/.exec(text.slice(item.start, item.end))?.[0] || '';
  return splice(text, item.start, item.end, lead + sayInCode(change, quoteIn(text, item)));
}
const quoteIn = (text, item) => /['"]/.exec(text.slice(item.start, item.end))?.[0] || styleOf(text).quote;

/* True when only this task's effects differ, so an edit can never disturb another task. */
export function onlyTask(before, after, taskId) {
  if (!after) return false;
  const others = (effects) =>
    [...(effects || [])].filter(([key]) => key !== `${taskId}:start` && key !== `${taskId}:completion`);
  return !before || same(others(before), others(after));
}
