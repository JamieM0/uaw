/* Where a file of JavaScript cannot be read. The WorkSpec package says that it does not load, and this
   finds the line. It never runs the file. */
import { blank, past } from './js-text.js';

const OPENS = { '(': ')', '[': ']', '{': '}' };
const place = (text, offset) => {
  const before = text.slice(0, offset).split('\n');
  return { offset, line: before.length, column: before.at(-1).length + 1 };
};
/* A slash starts a pattern where a value can start, and divides after one. */
const PATTERN = /(?:^|[(,=:[!&|?{};+\-*%<>~^]|\b(?:return|typeof|case|in|of|do|else))\s*$/;
const pattern = (text, i) =>
  PATTERN.test(text.slice(Math.max(0, i - 40), i))
    ? /^\/(?:\\.|\[(?:\\.|[^\]\\\n])*\]|[^/\\\n[])+\/\w*/.exec(text.slice(i))?.[0].length || 0
    : 0;
/* A bracket or a quote without its partner: the mistake that is reported furthest from its cause. */
function unpaired(text) {
  const open = [];
  for (let i = 0; i < text.length;) {
    const char = text[i];
    const skip = char === '/' && pattern(text, i);
    if (skip) i += skip;
    else if (char === "'" || char === '"' || char === '`' || (char === '/' && /[/*]/.test(text[i + 1]))) {
      const end = past(text, i);
      const inside = text.slice(i, end);
      if (/['"]/.test(char) && /[^\\]\n/.test(inside))
        return { ...place(text, i), message: `The text that starts with ${char} has no closing quote.` };
      if (char === '`' && end > text.length)
        return { ...place(text, i), message: 'The text that starts with ` has no closing quote.' };
      i = end;
    } else {
      if (OPENS[char]) open.push(i);
      else if (/[)\]}]/.test(char)) {
        const from = open.pop();
        if (from === undefined)
          return { ...place(text, i), message: `The bracket “${char}” closes nothing.` };
        if (OPENS[text[from]] !== char) return never(text, from);
      }
      i++;
    }
  }
  return open.length ? never(text, open.at(-1)) : null;
}
const never = (text, i) => ({ ...place(text, i), message: `The bracket “${text[i]}” is never closed.` });

/* The browser's own reading. The sign at the end is not JavaScript, so the text can never run: the first
   mistake is the one that is reported. */
const HEAD = '(function(){"use strict";';
function refused(text) {
  let found = null;
  const listen = (event) => {
    found = event;
    event.preventDefault();
    event.stopImmediatePropagation();
  };
  const script = document.createElement('script');
  script.textContent = `${HEAD}${text}\n}\n)@`;
  addEventListener('error', listen, true);
  try {
    document.head.append(script);
  } finally {
    removeEventListener('error', listen, true);
    script.remove();
  }
  const rows = text.split('\n');
  if (!found?.lineno) return null;
  /* At the closing bracket added here, something is unfinished. After it, the file reads well. */
  if (found.lineno > rows.length + 1) return null;
  if (found.lineno > rows.length)
    return { ...place(text, text.trimEnd().length), message: 'Something is missing at the end.' };
  const row = rows[found.lineno - 1];
  const start = rows.slice(0, found.lineno - 1).join('\n').length + (found.lineno > 1 ? 1 : 0);
  const column = (found.colno || 1) - (found.lineno === 1 ? HEAD.length : 0);
  const message = String(found.message).replace(
    /^(?:Uncaught )?(?:SyntaxError: )?(?:Failed to execute '\w+' on '\w+': )?/,
    ''
  );
  return {
    ...place(text, column > 1 && column <= row.length + 1 ? start + column - 1 : blank(text, start)),
    message: /[.!?]$/.test(message) ? message : `${message}.`
  };
}
/* A name that the file uses and nothing defines. The file reads well, and stops when it loads. */
function unknown(text, said) {
  const name = /(?:^|: )([\w$]+) is not (?:defined|a function)|variable: ([\w$]+)/.exec(said);
  const word = name && (name[1] || name[2]);
  if (!word) return null;
  for (let i = 0; i < text.length;) {
    if (
      text.startsWith(word, i) &&
      !/[\w$.]/.test(text[i - 1] || '') &&
      !/[\w$]/.test(text[i + word.length] || '')
    )
      return { ...place(text, i), message: `Nothing here is called ${word}.` };
    i = /['"`/]/.test(text[i]) ? past(text, i) : i + 1;
  }
  return null;
}
/* { offset, line, column, message }, or null when no line can be named. said: the package's message. */
export function mistakeIn(text, said = '') {
  if (!text) return null;
  try {
    const at = globalThis.document ? refused(text) : null;
    const pair = unpaired(text);
    /* Both can see one mistake. A bracket names the cause, unless the browser stopped before it. */
    if (pair && (!at || pair.line <= at.line)) return pair;
    return at || unknown(text, said);
  } catch {
    return null;
  }
}
