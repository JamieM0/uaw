/* Finds its way through JavaScript text without running it: strings, comments, brackets, and values that
   are written out in full. */

/* ---------- Moving through source text ---------- */
const CLOSES = { '(': ')', '[': ']', '{': '}' };
/* The end of what starts at i: a comment, a string, a group in brackets, or one character. */
export function past(text, i) {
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
export const blank = (text, i) => i + text.slice(i).match(/^\s*/)[0].length;
/* The next thing that is neither space nor a comment. */
export function code(text, i) {
  for (;;) {
    i = blank(text, i);
    if (text[i] !== '/' || !/[/*]/.test(text[i + 1] || '')) return i;
    i = past(text, i);
  }
}

/* What a position is inside: 'quotes', 'comment' or nothing. Quotes that stay open end with their line, so
   one odd line does not change the answer for the rest of the file. */
export function proseAt(text, at) {
  for (let i = 0; i < at;) {
    const comment = text[i] === '/' && /[/*]/.test(text[i + 1] || '');
    if (!comment && !/['"`]/.test(text[i])) {
      i++;
      continue;
    }
    let end = past(text, i);
    const line = text.indexOf('\n', i);
    if (/['"]/.test(text[i]) && line >= 0 && line < end) end = line + 1;
    if (!comment && at < end) return 'quotes';
    if (comment && at > i + 1 && (at < end || (at === end && text[i + 1] === '/'))) return 'comment';
    i = Math.max(end, i + 1);
  }
  return '';
}

/* ---------- Plain values ---------- */
/* A value that is written out in full: { value, end }, or null for anything that has to be run. */
export function plain(text, at) {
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
/* The function that starts at i: { name, open, close, block }. name: what it calls its argument. */
export function callback(text, at) {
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
/* A value as source, with the quotes the file already uses. */
export function spell(value, quote) {
  if (typeof value !== 'string') return JSON.stringify(value);
  const inner = JSON.stringify(value).slice(1, -1);
  return quote === '"' ? `"${inner}"` : `'${inner.replace(/\\"/g, '"').replace(/'/g, "\\'")}'`;
}
