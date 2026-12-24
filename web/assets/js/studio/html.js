/* Markup. The html tag escapes every value, and patch() changes the page only where it differs. */

export class Raw {
  constructor(s) {
    this.s = s;
  }
  toString() {
    return this.s;
  }
}
export const raw = (s) => new Raw(s);
export const esc = (value) =>
  String(value ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]
  );
const put = (value) =>
  value == null || value === false || value === true
    ? ''
    : Array.isArray(value)
      ? value.map(put).join('')
      : value instanceof Raw
        ? value.s
        : esc(value);
/* Templates are laid out over many lines so they can be read. This removes the line breaks and
   indentation between tags again, so layout in the source never adds text to the page. A break inside
   running text, or between two values, stays as one space. Strings of one template are cleaned once. */
const VALUE = '\u0001';
const cleaned = new WeakMap();
export function withoutLayout(markup) {
  let out = '';
  let inTag = false;
  let quoted = false;
  for (let i = 0; i < markup.length; i++) {
    const char = markup[i];
    if (inTag) {
      out += char;
      if (char === '"') quoted = !quoted;
      else if (char === '>' && !quoted) inTag = false;
      continue;
    }
    if (!/\s/.test(char)) {
      if (char === '<') inTag = true;
      out += char;
      continue;
    }
    let end = i;
    while (/\s/.test(markup[end] || '')) end++;
    const gap = markup.slice(i, end);
    const before = out.at(-1);
    const after = markup[end];
    i = end - 1;
    if (!gap.includes('\n')) {
      out += gap;
      continue;
    }
    const afterTag = before === '>' || before === undefined;
    const beforeTag = after === '<' || after === undefined;
    const opened = before === '>' && out[out.lastIndexOf('<') + 1] !== '/';
    const closing = after === '<' && markup[end + 1] === '/';
    const layout =
      before === undefined ||
      after === undefined ||
      opened ||
      closing ||
      (afterTag && beforeTag) ||
      (before === VALUE && beforeTag) ||
      (after === VALUE && afterTag);
    if (!layout) out += ' ';
  }
  return out;
}
function partsOf(strings) {
  if (!cleaned.has(strings)) cleaned.set(strings, withoutLayout(strings.join(VALUE)).split(VALUE));
  return cleaned.get(strings);
}
/* Every interpolated value is escaped unless it is itself markup made by html``. */
export const html = (strings, ...values) =>
  new Raw(
    partsOf(strings).reduce((all, part, i) => all + part + (i < values.length ? put(values[i]) : ''), '')
  );
export const attr = (name, value) =>
  value == null || value === false ? '' : value === true ? raw(name) : html`${raw(name)}="${value}"`;
export const $ = (selector, root = document) => root.querySelector(selector);
export const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

/* ---------- In-place update ----------
   Changes only what differs, so a control never disappears under the pointer, focus and scroll
   survive, and playback does not rebuild the page. data-keep hands an element's children to
   someone else (Monaco). data-key moves an element instead of rewriting its neighbour. */
const key = (n) => (n.nodeType === 1 ? n.getAttribute('data-key') : null);
const same = (a, b) =>
  a.nodeType === b.nodeType &&
  a.nodeName === b.nodeName &&
  a.id === b.id &&
  key(a) === key(b) &&
  a.dataset?.act === b.dataset?.act &&
  a.dataset?.arg === b.dataset?.arg;
export function patch(root, markup) {
  const template = document.createElement('template');
  template.innerHTML = markup;
  children(root, template.content);
}
function children(current, wanted) {
  const next = [...wanted.childNodes];
  const keyed = new Map();
  if (next.some(key)) for (const n of current.childNodes) if (key(n)) keyed.set(key(n), n);
  let old = current.firstChild;
  for (const node of next) {
    const nodeKey = key(node);
    const held = nodeKey && keyed.get(nodeKey);
    if (held && same(held, node)) {
      if (held !== old) current.insertBefore(held, old);
      else old = old.nextSibling;
      keyed.delete(nodeKey);
      element(held, node);
      continue;
    }
    if (!old) {
      current.append(node);
      continue;
    }
    const following = old.nextSibling;
    if (nodeKey || (key(old) && keyed.has(key(old)) && next.some((x) => key(x) === key(old)))) {
      current.insertBefore(node, old);
      continue;
    }
    /* One thing went away before this one, as an error does. What follows stays: it may be half-way
       through a click. */
    if (following?.nodeType === 1 && !same(old, node) && same(following, node)) {
      old.replaceWith();
      element(following, node);
      old = following.nextSibling;
      continue;
    }
    if (!same(old, node)) old.replaceWith(node);
    else if (node.nodeType === 3) {
      if (old.data !== node.data) old.data = node.data;
    } else if (node.nodeType === 1) element(old, node);
    old = following;
  }
  while (old) {
    const following = old.nextSibling;
    old.remove();
    old = following;
  }
}
function element(old, next) {
  for (const { name } of [...old.attributes]) if (!next.hasAttribute(name)) old.removeAttribute(name);
  for (const { name, value } of next.attributes)
    if (old.getAttribute(name) !== value) old.setAttribute(name, value);
  if (old.hasAttribute('data-keep')) return;
  children(old, next);
  if (old === document.activeElement) return;
  if (old.nodeName === 'INPUT') {
    if (/radio|checkbox/.test(old.type)) old.checked = next.hasAttribute('checked');
    else if (old.value !== (next.getAttribute('value') ?? '')) old.value = next.getAttribute('value') ?? '';
  } else if (old.nodeName === 'TEXTAREA') {
    if (old.value !== next.value) old.value = next.value;
  } else if (old.nodeName === 'SELECT') {
    const s = old.querySelector('option[selected]');
    if (s && old.value !== s.value) old.value = s.value;
  }
}
