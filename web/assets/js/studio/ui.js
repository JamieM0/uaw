/* The one component vocabulary: safe markup, in-place updates, buttons, fields, menus, dialogs, toasts. */
import { icon } from './icons.js';
import { clamp } from './format.js';

export class Raw {
  constructor(s) {
    this.s = s;
  }
  toString() {
    return this.s;
  }
}
export const raw = (s) => new Raw(s);
export const esc = (v) =>
  String(v ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]
  );
const put = (v) =>
  v == null || v === false || v === true
    ? ''
    : Array.isArray(v)
      ? v.map(put).join('')
      : v instanceof Raw
        ? v.s
        : esc(v);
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
    const c = markup[i];
    if (inTag) {
      out += c;
      if (c === '"') quoted = !quoted;
      else if (c === '>' && !quoted) inTag = false;
      continue;
    }
    if (!/\s/.test(c)) {
      if (c === '<') inTag = true;
      out += c;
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
export const $ = (q, r = document) => r.querySelector(q);
export const $$ = (q, r = document) => [...r.querySelectorAll(q)];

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
  const t = document.createElement('template');
  t.innerHTML = markup;
  children(root, t.content);
}
function children(a, b) {
  const next = [...b.childNodes];
  const keyed = new Map();
  if (next.some(key)) for (const n of a.childNodes) if (key(n)) keyed.set(key(n), n);
  let o = a.firstChild;
  for (const n of next) {
    const k = key(n);
    const held = k && keyed.get(k);
    if (held && same(held, n)) {
      if (held !== o) a.insertBefore(held, o);
      else o = o.nextSibling;
      keyed.delete(k);
      element(held, n);
      continue;
    }
    if (!o) {
      a.append(n);
      continue;
    }
    const following = o.nextSibling;
    if (k || (key(o) && keyed.has(key(o)) && next.some((x) => key(x) === key(o)))) {
      a.insertBefore(n, o);
      continue;
    }
    if (!same(o, n)) o.replaceWith(n);
    else if (n.nodeType === 3) {
      if (o.data !== n.data) o.data = n.data;
    } else if (n.nodeType === 1) element(o, n);
    o = following;
  }
  while (o) {
    const following = o.nextSibling;
    o.remove();
    o = following;
  }
}
function element(o, n) {
  for (const { name } of [...o.attributes]) if (!n.hasAttribute(name)) o.removeAttribute(name);
  for (const { name, value } of n.attributes) if (o.getAttribute(name) !== value) o.setAttribute(name, value);
  if (o.hasAttribute('data-keep')) return;
  children(o, n);
  if (o === document.activeElement) return;
  if (o.nodeName === 'INPUT') {
    if (/radio|checkbox/.test(o.type)) o.checked = n.hasAttribute('checked');
    else if (o.value !== (n.getAttribute('value') ?? '')) o.value = n.getAttribute('value') ?? '';
  } else if (o.nodeName === 'TEXTAREA') {
    if (o.value !== n.value) o.value = n.value;
  } else if (o.nodeName === 'SELECT') {
    const s = o.querySelector('option[selected]');
    if (s && o.value !== s.value) o.value = s.value;
  }
}

/* ---------- Controls ---------- */
export const btn = (act, text, o = {}) =>
  html`<button
    type="${o.type || 'button'}"
    class="btn${o.cls ? ' ' + o.cls : ''}"
    ${attr('data-act', act)}
    ${attr('data-arg', o.arg)}
    ${attr('aria-pressed', o.pressed == null ? null : String(o.pressed))}
    ${o.label ? html`aria-label="${o.label}" title="${o.title || o.label}"` : attr('title', o.title)}
    ${attr('aria-haspopup', o.menu && 'menu')}
    ${attr('disabled', !!o.disabled)}
    ${attr('data-focus', !!o.focus)}
  >
    ${o.icon ? icon(o.icon) : ''}${text ? html`<span>${text}</span>` : ''}${o.after || ''}
  </button>`;
export const tabs = (name, items, on, act) =>
  html`<div class="tabs" role="tablist" aria-label="${name}">
    ${items.map(([id, text, extra]) => html`<button type="button" class="tab" role="tab" data-act="${act}" data-arg="${id}" aria-selected="${String(id === on)}" tabindex="${id === on ? 0 : -1}"><span class="grow" data-text="${text}">${text}</span>${extra ?? ''}</button>`)}
  </div>`;
export const pick = (name, items, on, act, cls = '') =>
  html`<div class="pick ${cls}" role="group" aria-label="${name}">
    ${items.map(([id, text]) => html`<button type="button" data-act="${act}" data-arg="${id}" aria-pressed="${String(id === on)}">${text}</button>`)}
  </div>`;
export const count = (n, bad) => (n ? html`<span class="count${bad ? ' bad' : ''}">${n}</span>` : '');
export const field = (label, control, o = {}) =>
  html`<label class="field"
    ><span>${label}</span
    >${control}${o.hint ? html`<span class="hint">${o.hint}</span>` : ''}${o.error ? html`<span class="error" role="alert">${o.error}</span>` : ''}</label
  >`;
export const group = (label, control, o = {}) =>
  html`<fieldset class="field">
    <legend>${label}</legend>
    ${control}${o.hint ? html`<span class="hint">${o.hint}</span>` : ''}
  </fieldset>`;
/* set: the name of the setter that receives the value on change. */
export const input = (set, value, o = {}) => {
  const box = html`<input
    class="input${o.mono ? ' mono' : ''}"
    ${attr('type', o.type)}
    ${attr('data-set', set)}
    ${attr('data-arg', o.arg)}
    ${attr('name', o.name)}
    value="${value ?? ''}"
    ${attr('placeholder', o.placeholder)}
    ${attr('aria-label', o.label)}
    ${attr('inputmode', o.number ? 'decimal' : null)}
    ${attr('list', o.list)}
    ${attr('maxlength', o.max)}
    ${attr('required', !!o.required)}
    ${attr('disabled', !!o.disabled)}
    ${attr('data-focus', !!o.focus)}
    autocomplete="off"
    spellcheck="false"
  />`;
  return o.unit ? html`<span class="unit">${box}<i>${o.unit}</i></span>` : box;
};
export const area = (set, value, o = {}) =>
  html`<textarea
    class="input${o.mono ? ' mono' : ''}"
    rows="${o.rows || 3}"
    ${attr('data-set', set)}
    ${attr('data-arg', o.arg)}
    ${attr('name', o.name)}
    ${attr('aria-label', o.label)}
    ${attr('placeholder', o.placeholder)}
    ${attr('required', !!o.required)}
    spellcheck="${String(!o.mono)}"
  >
${value ?? ''}</textarea>`;
export const select = (set, options, on, o = {}) =>
  html`<select
    class="input"
    ${attr('data-set', set)}
    ${attr('data-arg', o.arg)}
    ${attr('name', o.name)}
    ${attr('aria-label', o.label)}
    ${attr('disabled', !!o.disabled)}
  >
    ${options.map(([v, text]) => html`<option value="${v ?? ''}" ${attr('selected', String(v ?? '') === String(on ?? ''))}>${text}</option>`)}
  </select>`;
export const check = (set, text, on, o = {}) =>
  html`<label class="check"
    ><input
      type="checkbox"
      ${attr('data-set', set)}
      ${attr('data-arg', o.arg)}
      ${attr('name', o.name)}
      ${attr('checked', !!on)}
    /><span>${text}${o.hint ? html`<small>${o.hint}</small>` : ''}</span></label
  >`;
export const empty = (title, text, actions) =>
  html`<div class="empty">
    <h2>${title}</h2>
    <p>${text}</p>
    ${actions ? html`<div class="acts">${actions}</div>` : ''}
  </div>`;

/* ---------- Layers: menus and dialogs ---------- */
const stack = [];
export const layerOpen = () => stack.length > 0;
const root = () => $('#layer');
function open(markup, o) {
  const node = document.createElement('div');
  node.innerHTML = markup;
  const layer = {
    node,
    on: o.on || {},
    modal: o.modal,
    from: o.from || document.activeElement,
    dismiss: o.dismiss !== false,
    value: undefined
  };
  layer.done = new Promise((ok) => {
    layer.finish = ok;
  });
  layer.close = (value) => {
    const i = stack.indexOf(layer);
    if (i < 0) return;
    stack.splice(i, 1);
    node.remove();
    $('#app').inert = stack.some((l) => l.modal);
    if (stack.at(-1)?.node) stack.at(-1).node.inert = false;
    if (layer.from?.isConnected) layer.from.focus({ preventScroll: true });
    else if (!stack.length) $('#main')?.focus({ preventScroll: true });
    layer.finish(value);
  };
  if (o.modal) {
    if (stack.at(-1)) stack.at(-1).node.inert = true;
    $('#app').inert = true;
  }
  root().append(node);
  stack.push(layer);
  return layer;
}
function closeMenus() {
  for (const l of [...stack]) if (!l.modal) l.close();
}
export const closeAll = () => {
  for (const l of [...stack].reverse()) l.close();
};

/* items: [text, icon, act, arg, shortcut] | '-' | {text, icon, run, key, disabled} */
export function menu(anchor, items, o = {}) {
  closeMenus();
  const runs = [];
  const on = { run: (i) => runs[+i]() };
  const row = (i) =>
    i === '-'
      ? raw('<hr>')
      : html`<button
          type="button"
          role="${i.checked == null ? 'menuitem' : 'menuitemradio'}"
          ${attr('aria-checked', i.checked == null ? null : String(i.checked))}
          data-act="run"
          data-arg="${runs.push(i.run) - 1}"
          ${attr('disabled', !!i.disabled)}
        >
          ${icon(i.checked ? 'check' : i.icon || 'blank')}<span>${i.text}</span>${i.key ? html`<kbd>${i.key}</kbd>` : ''}
        </button>`;
  const at =
    anchor instanceof Element
      ? anchor.getBoundingClientRect()
      : { left: anchor.x, right: anchor.x, top: anchor.y, bottom: anchor.y };
  const l = open(
    html`<div class="menu" role="menu" aria-label="${o.label || 'Menu'}">
      ${items.filter(Boolean).map(row)}
    </div>`,
    { on, from: anchor instanceof Element ? anchor : undefined }
  );
  const n = $('.menu', l.node);
  const below = at.bottom + 6;
  n.style.left = clamp(at.left, 8, Math.max(8, innerWidth - n.offsetWidth - 8)) + 'px';
  n.style.top =
    clamp(
      below + n.offsetHeight > innerHeight - 8 ? at.top - n.offsetHeight - 6 : below,
      8,
      Math.max(8, innerHeight - n.offsetHeight - 8)
    ) + 'px';
  $('button:not(:disabled)', n)?.focus();
  return l;
}

let ids = 0;
/* body: markup. foot: markup. submit(data, dialog): return false to stay open, or a value to close with. */
export function dialog(o) {
  $('#toast').replaceChildren();
  const id = 'd' + ++ids;
  const l = open(
    html`<div class="scrim">
      <form
        class="dialog ${o.cls || ''}"
        role="${o.alert ? 'alertdialog' : 'dialog'}"
        aria-modal="true"
        aria-labelledby="${id}"
        novalidate
      >
        <header>
          <h2 id="${id}">${o.title}</h2>
          ${btn('dismiss', '', { icon: 'x', cls: 'icon', label: 'Close' })}
        </header>
        <div class="body">${o.body}</div>
        ${o.foot ? html`<footer>${o.foot}</footer>` : ''}
      </form>
    </div>`,
    { modal: true, on: { dismiss: () => l.close(), ...o.on }, from: o.from, dismiss: o.dismiss }
  );
  l.form = $('form', l.node);
  l.body = $('.body', l.node);
  l.update = (body) => patch(l.body, body);
  l.error = (text) => {
    let e = $('.dialog-error', l.form);
    if (!e) {
      e = document.createElement('p');
      e.className = 'dialog-error';
      e.setAttribute('role', 'alert');
      l.body.prepend(e);
    }
    e.textContent = text;
    l.body.scrollTop = 0;
  };
  let busy = false;
  l.form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (busy) return;
    busy = true;
    try {
      const value = await o.submit?.(new FormData(l.form, e.submitter), l, e.submitter?.value);
      if (value !== false) l.close(value ?? true);
    } catch (error) {
      l.error(error.message || String(error));
    } finally {
      busy = false;
    }
  });
  const first =
    $('[data-focus]', l.form) ||
    $('input:not([type=radio]), select, textarea', l.body) ||
    $('footer .btn', l.form) ||
    $('button', l.form);
  first?.focus();
  if (first?.select) first.select();
  o.ready?.(l);
  return l;
}
/* A modal layer that is not a form: the search box. */
export function sheet(markup, on) {
  const l = open(markup, { modal: true, on });
  $('input, button', l.node)?.focus();
  return l;
}
export const confirm = (o) =>
  dialog({
    alert: true,
    title: o.title,
    body: html`<p>${o.text}</p>
      ${o.more || ''}`,
    foot: html`${btn('dismiss', o.no || 'Cancel', { cls: 'line', focus: o.danger !== false })}${btn(null, o.yes, { cls: o.danger === false ? 'main' : 'danger', type: 'submit', focus: o.danger === false })}`,
    from: o.from,
    submit: () => true
  }).done.then(Boolean);
export const ask = (o) =>
  dialog({
    title: o.title,
    body: html`${field(o.label, input(null, o.value, { name: 'value', focus: true, max: o.max || 200 }), { hint: o.hint })}`,
    foot: html`${btn('dismiss', 'Cancel', { cls: 'line' })}${btn(null, o.yes || 'Save', { cls: 'main', type: 'submit' })}`,
    from: o.from,
    submit: (data, d) => {
      const v = String(data.get('value')).trim();
      const wrong = !v ? 'Enter a name.' : o.check?.(v);
      if (wrong) {
        d.error(wrong);
        return false;
      }
      return v;
    }
  }).done;

let timer;
export function toast(text, action) {
  const n = $('#toast');
  if (!n) return;
  clearTimeout(timer);
  n.innerHTML = html`<span>${text}</span
    >${action ? html`<button type="button">${action.text}</button>` : ''}`;
  if (action)
    $('button', n).addEventListener('click', () => {
      n.textContent = '';
      action.run();
    });
  timer = setTimeout(
    () => {
      n.textContent = '';
    },
    action ? 7000 : 3600
  );
}

/* ---------- Events ----------
   data-act runs on click. data-set runs on change, data-live on every keystroke. A dialog's own handlers win. */
export function listen(acts, setters) {
  const run = (kind, name, arg, el, e) => {
    const l = stack.find((x) => x.node.contains(el));
    const own = l?.on[name];
    if (own) return own(arg, el, e);
    const f = (kind === 'act' ? acts : setters)[name];
    if (!f) throw new Error(`No handler for ${kind} “${name}”`);
    if (l && kind === 'act') closeAll();
    return f(arg, el, e);
  };
  document.addEventListener('click', (e) => {
    const x = e.target.closest?.('[data-act]');
    const top = stack.at(-1);
    if (top && !top.modal && !top.node.contains(e.target)) {
      const reopening = x && x === top.from;
      top.close();
      if (reopening) return;
    }
    if (top?.modal && e.target.matches?.('.scrim') && top.dismiss) return top.close();
    if (!x || x.disabled) return;
    const l = stack.find((n) => n.node.contains(x));
    if (l && !l.modal) {
      const f = l.on[x.dataset.act];
      l.close();
      return f?.(x.dataset.arg, x, e);
    }
    run('act', x.dataset.act, x.dataset.arg, x, e);
  });
  document.addEventListener('change', (e) => {
    const x = e.target;
    if (x.dataset?.set) run('set', x.dataset.set, x.type === 'checkbox' ? x.checked : x.value, x, e);
  });
  document.addEventListener('input', (e) => {
    const x = e.target;
    if (x.dataset?.live) run('set', x.dataset.live, x.value, x, e);
  });
}
/* Keys that belong to an open layer. Returns true when it used the event. */
export function layerKeys(e) {
  const l = stack.at(-1);
  if (!l) return false;
  if (e.key === 'Escape') {
    e.preventDefault();
    if (l.dismiss) l.close();
    return true;
  }
  const f = $$(
    'button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), a[href], [tabindex="0"]',
    l.node
  ).filter((x) => x.offsetParent !== null || x.getClientRects().length);
  const i = f.indexOf(document.activeElement);
  if (!l.modal) {
    if (/^Arrow(Up|Down)$/.test(e.key)) {
      e.preventDefault();
      f[(i + (e.key === 'ArrowDown' ? 1 : -1) + f.length) % f.length]?.focus();
    } else if (e.key === 'Home' || e.key === 'End') {
      e.preventDefault();
      f.at(e.key === 'Home' ? 0 : -1)?.focus();
    } else if (e.key === 'Tab') l.close();
    else if (/^[a-z]$/i.test(e.key))
      f.find((x) => x.textContent.trim().toLowerCase().startsWith(e.key.toLowerCase()))?.focus();
    return true;
  }
  if (e.key === 'Tab' && f.length && !document.activeElement?.closest('.monaco-editor')) {
    if (e.shiftKey && i <= 0) {
      e.preventDefault();
      f.at(-1).focus();
    } else if (!e.shiftKey && i === f.length - 1) {
      e.preventDefault();
      f[0].focus();
    }
  }
  return true;
}
/* Arrow keys move along a tab list. */
export function tabKeys(e) {
  if (!e.target.matches?.('[role=tab]') || !/^Arrow(Left|Right)$|^Home$|^End$/.test(e.key)) return false;
  const f = $$('[role=tab]', e.target.closest('[role=tablist]'));
  const i = f.indexOf(e.target);
  const n =
    e.key === 'Home'
      ? f[0]
      : e.key === 'End'
        ? f.at(-1)
        : f[(i + (e.key === 'ArrowRight' ? 1 : -1) + f.length) % f.length];
  e.preventDefault();
  const { act, arg } = n.dataset;
  n.focus();
  n.click();
  $(`[role=tab][data-act="${act}"][data-arg="${CSS.escape(arg)}"]`)?.focus();
  return true;
}
/* One tooltip for anything with data-tip, on hover and on keyboard focus. */
export function tips() {
  const n = $('#tip');
  let from;
  let wait;
  const hide = () => {
    clearTimeout(wait);
    from = null;
    n.hidden = true;
  };
  const showFor = (x) => {
    from = x;
    n.textContent = x.dataset.tip;
    n.hidden = false;
    const r = x.getBoundingClientRect();
    const left = Math.max(r.left, 0);
    const right = Math.min(r.right, innerWidth);
    const w = n.offsetWidth;
    const h = n.offsetHeight;
    n.style.left = `${clamp((left + right) / 2 - w / 2, 8, Math.max(8, innerWidth - w - 8))}px`;
    n.style.top = `${r.top - h - 8 < 8 ? r.bottom + 8 : r.top - h - 8}px`;
  };
  document.addEventListener('pointerover', (e) => {
    if (e.pointerType === 'touch' || e.buttons) return hide();
    const x = e.target.closest?.('[data-tip]');
    if (x === from) return;
    hide();
    if (x) {
      from = x;
      wait = setTimeout(() => x.isConnected && showFor(x), 280);
    }
  });
  document.addEventListener('focusin', (e) => {
    const x = e.target.closest?.('[data-tip]');
    if (x?.matches(':focus-visible')) {
      clearTimeout(wait);
      showFor(x);
    } else hide();
  });
  for (const k of ['pointerdown', 'keydown', 'wheel']) document.addEventListener(k, hide, { passive: true });
}
export function download(data, name, type = 'application/octet-stream') {
  const url = URL.createObjectURL(data instanceof Blob ? data : new Blob([data], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
export { icon };
