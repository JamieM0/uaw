/* Finds Constraints and task handlers in the text of a project, without running it. */

/* The constraint functions as written: id, the comment above, and where to find it. */
export function constraints(source, problems = []) {
  const out = [];
  const re =
    /^[ \t]*(?:WorkSpec\.constraint\(\s*)?(['"])([\w.:-]+)\1\s*[:,]\s*(?:async\s*)?(?:\(|function\b|[A-Za-z_$][\w$]*\s*=>)/gm;
  for (const match of String(source || '').matchAll(re)) {
    const before = source.slice(0, match.index).split('\n').slice(0, -1);
    const notes = [];
    while (before.length && /^\s*\/\//.test(before.at(-1)))
      notes.unshift(before.pop().replace(/^\s*\/\/\s?/, ''));
    out.push({
      id: match[2],
      note: notes
        .join(' ')
        .replace(/^Intent:\s*/, '')
        .trim(),
      at: match.index + match[0].indexOf(match[1]),
      problem: problems.find((problem) => problem.metric_id === match[2])
    });
  }
  return out;
}
/* Each place where a task's handlers are written, as text and a line number. */
export const taskSources = (changes, refs, id) =>
  changes ? refs.filter((ref) => ref.taskId === id).map((ref) => statementAt(changes, ref)) : [];
function statementAt(changes, r) {
  const start = Math.max(0, changes.lastIndexOf('WorkSpec.', r.offset));
  const open = changes.indexOf('(', start);
  let i = open;
  let depth = 0;
  let quote = '';
  for (; i < changes.length && open >= 0; i++) {
    const char = changes[i];
    if (quote) {
      if (char === '\\') i++;
      else if (char === quote) quote = '';
      continue;
    }
    if (char === '/' && changes[i + 1] === '/') {
      i = changes.indexOf('\n', i);
      if (i < 0) i = changes.length;
      continue;
    }
    if (char === '/' && changes[i + 1] === '*') {
      i = changes.indexOf('*/', i) + 1;
      if (!i) i = changes.length;
      continue;
    }
    if (char === "'" || char === '"' || char === '`') quote = char;
    else if (char === '(') depth++;
    else if (char === ')' && !--depth) {
      if (/^\s*\.\s*on(?:Start|Complete)\s*\(/.test(changes.slice(i + 1))) continue;
      i++;
      break;
    }
  }
  if (changes[i] === ';') i++;
  return {
    text: changes.slice(start, i).trim(),
    at: start,
    end: i,
    line: changes.slice(0, start).split('\n').length
  };
}
