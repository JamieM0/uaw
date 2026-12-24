/* Constraints as the New rule form writes them, and back. A rule opens in the form for as long as its
   code is still what the form would write; anything else is code that only its author can change. */
import { blank, code, past, plain, spell } from './js-text.js';

const quoted = (value) => spell(String(value).replace(/\n/g, ' '), "'");
const literal = (value) => (typeof value === 'string' ? quoted(value) : JSON.stringify(value));

/* ---------- Writing ---------- */
/* The check as code, in the form its file already uses. */
export function checkFor(rule) {
  const at = `${quoted(rule.object)}, ${quoted(rule.property)}`;
  const expected =
    rule.kind === 'limit'
      ? `{ ${rule.limit}: ${literal(rule.value)} }`
      : rule.kind === 'end'
        ? literal(rule.value)
        : `{ not: ${literal(rule.value)} }`;
  const tail = `objects: [${quoted(rule.object)}], property: ${quoted(rule.property)}, observed: value, expected: ${expected}, message: ${quoted(`${rule.message}.`)}${rule.severity === 'error' ? '' : `, severity: ${quoted(rule.severity)}`} }`;
  if (rule.kind === 'write')
    return `(ctx) => {\n    // Return null while the rule holds, or an object that says what broke.\n    // For example: ctx.getAt(time, 'object_id', 'quantity') for each time in ctx.times().\n    return null;\n  }`;
  if (rule.kind === 'end')
    return `(ctx) => {\n    const value = ctx.get(${at});\n    return value === ${literal(rule.value)} ? null : { ${tail};\n  }`;
  const holds =
    rule.kind === 'limit'
      ? `typeof value !== 'number' || value ${rule.limit === 'min' ? '>=' : '<='} ${literal(rule.value)}`
      : `value !== ${literal(rule.value)}`;
  return `(ctx) => {\n    for (const time of ctx.times()) {\n      const value = ctx.getAt(time, ${at});\n      if (${holds}) continue;\n      return { time, ${tail};\n    }\n    return null;\n  }`;
}
const commentOf = (note) => `// ${String(note).replace(/\s*\n\s*/g, ' ')}`;
/* Adds a Constraint. Returns the source, and where its check starts. */
export function addRule(source, id, note, check) {
  const comment = commentOf(note);
  const opening = /module\.exports\s*=\s*\{/.exec(source);
  if (opening) {
    const at = opening.index + opening[0].length;
    const lead = source.slice(at).match(/^\s*?\n([ \t]+)/)?.[1] || '  ';
    const text = `\n${lead}${comment}\n${lead}${quoted(id)}: ${check.replace(/\n/g, `\n${lead.slice(2)}`)},`;
    return {
      text: source.slice(0, at) + text + source.slice(at).replace(/^(?!\s*\n)/, '\n'),
      at: at + text.lastIndexOf(check.slice(0, 12))
    };
  }
  const was = source.replace(/\s*$/, '');
  const text = `${was ? '\n\n' : ''}${comment}\nWorkSpec.constraint(${quoted(id)}, ${check.replace(/\n {2}/g, '\n')});\n`;
  return { text: was + text, at: was.length + text.indexOf(check.slice(0, 12)) };
}

/* ---------- Reading ---------- */
/* Where a Constraint is, from the place of its ID: its check, and all of it with the comment above. */
export function placeOf(source, at) {
  const colon = code(source, past(source, at));
  const from = code(source, colon + 1);
  let to = from;
  while (to < source.length && !/[,)}]/.test(source[to])) to = past(source, to);
  to = from + source.slice(from, to).trimEnd().length;
  const call = /WorkSpec\s*\.\s*constraint\s*\(\s*$/.exec(source.slice(0, at));
  let start = call ? call.index : at;
  let end = code(source, to);
  if (call) {
    end = blank(source, end + 1);
    end = source[end] === ';' ? end + 1 : code(source, to) + 1;
  } else end = source[end] === ',' ? end + 1 : to;
  const lines = source.slice(0, source.lastIndexOf('\n', start - 1) + 1).split('\n');
  const own = !source.slice(source.lastIndexOf('\n', start - 1) + 1, start).trim();
  let note = null;
  if (own) {
    start = source.lastIndexOf('\n', start - 1) + 1;
    for (lines.pop(); lines.length && /^\s*\/\//.test(lines.at(-1));) {
      const line = lines.pop();
      note ??= {
        start: start - line.length - 1,
        end: start - 1,
        text: line.replace(/^\s*\/\/\s?/, '').trim()
      };
      start -= line.length + 1;
    }
  }
  return { start, end, from, to, note };
}
const squeeze = (text) => text.replace(/\s+/g, ' ').trim();
/* The rule a check was made from, or null when it is not, or no longer, what the form writes. */
export function ruleFrom(check) {
  const read = (pattern) => {
    const match = pattern.exec(check);
    return match ? plain(check, match.index + match[0].length)?.value : undefined;
  };
  const end = /return\s+value\s*===\s*/.test(check);
  const min = />=\s*/.test(check);
  const limit = /typeof\s+value\s*!==\s*['"]number['"]/.test(check);
  const message = read(/\bmessage\s*:\s*/);
  const target = read(/\bobjects\s*:\s*/);
  const rule = {
    kind: end ? 'end' : limit ? 'limit' : 'never',
    object: Array.isArray(target) ? target[0] : undefined,
    property: read(/\bproperty\s*:\s*/),
    limit: min ? 'min' : 'max',
    value: read(end ? /return\s+value\s*===\s*/ : limit ? /\bvalue\s*[<>]=\s*/ : /\bvalue\s*!==\s*/),
    message: typeof message === 'string' ? message.replace(/\.$/, '') : undefined,
    severity: read(/\bseverity\s*:\s*/) ?? 'error'
  };
  if (Object.values(rule).includes(undefined)) return null;
  /* Whether quotes are single or double says nothing. */
  const quotes = (text) =>
    squeeze(text)
      .replace(/"((?:[^"\\']|\\.)*)"/g, "'$1'")
      .replace(/; ?\}/g, '; }');
  return quotes(checkFor(rule)) === quotes(check) ? rule : null;
}

/* ---------- Editing ---------- */
const lead = (source, at) => source.slice(source.lastIndexOf('\n', at - 1) + 1).match(/^[ \t]*/)[0];
/* The same Constraint with another check. Its comment follows the name while it still says the name. */
export function putRule(source, at, check, name, was) {
  const place = placeOf(source, at);
  const indent = lead(source, at);
  const text = check.replace(/\n {2}/g, `\n${indent}`);
  const next = source.slice(0, place.from) + text + source.slice(place.to);
  return place.note && place.note.text === was
    ? next.slice(0, place.note.start) +
        lead(source, place.note.start + 1) +
        commentOf(name) +
        next.slice(place.note.end)
    : next;
}
export function dropRule(source, at) {
  const { start, end } = placeOf(source, at);
  const before = source.slice(0, start);
  const after = source.slice(end).replace(/^[ \t]*(?:\/\/[^\n]*)?\n/, '');
  /* Two blank lines in a row become one. */
  return (
    before + (!before.trim() || /\n[ \t]*\n$/.test(before) ? after.replace(/^(?:[ \t]*\n)+/, '') : after)
  );
}
