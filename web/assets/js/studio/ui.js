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

/* ---------- Controls ---------- */
export const btn = (act, text, options = {}) =>
  html`<button
    type="${options.type || 'button'}"
    class="btn${options.cls ? ' ' + options.cls : ''}"
    ${attr('data-act', act)}
    ${attr('data-arg', options.arg)}
    ${attr('aria-pressed', options.pressed == null ? null : String(options.pressed))}
    ${options.label ? html`aria-label="${options.label}" title="${options.title || options.label}"` : attr('title', options.title)}
    ${attr('aria-haspopup', options.menu && 'menu')}
    ${attr('disabled', !!options.disabled)}
    ${attr('data-focus', !!options.focus)}
  >
    ${options.icon ? icon(options.icon) : ''}${text ? html`<span>${text}</span>` : ''}${options.after || ''}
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
export const field = (label, control, options = {}) =>
  html`<label class="field"
    ><span>${label}</span
    >${control}${options.hint ? html`<span class="hint">${options.hint}</span>` : ''}${options.error ? html`<span class="error" role="alert">${options.error}</span>` : ''}</label
  >`;
export const group = (label, control, options = {}) =>
  html`<fieldset class="field">
    <legend>${label}</legend>
    ${control}${options.hint ? html`<span class="hint">${options.hint}</span>` : ''}
  </fieldset>`;
/* set: the name of the setter that receives the value on change. */
export const input = (set, value, options = {}) => {
  const box = html`<input
    class="input${options.mono ? ' mono' : ''}"
    ${attr('type', options.type)}
    ${attr('data-set', set)}
    ${attr('data-arg', options.arg)}
    ${attr('name', options.name)}
    value="${value ?? ''}"
    ${attr('placeholder', options.placeholder)}
    ${attr('aria-label', options.label)}
    ${attr('inputmode', options.number ? 'decimal' : null)}
    ${attr('list', options.list)}
    ${attr('maxlength', options.max)}
    ${attr('required', !!options.required)}
    ${attr('disabled', !!options.disabled)}
    ${attr('data-focus', !!options.focus)}
    autocomplete="off"
    spellcheck="false"
  />`;
  return options.unit ? html`<span class="unit">${box}<i>${options.unit}</i></span>` : box;
};
export const area = (set, value, options = {}) =>
  html`<textarea
    class="input${options.mono ? ' mono' : ''}"
    rows="${options.rows || 3}"
    ${attr('data-set', set)}
    ${attr('data-arg', options.arg)}
    ${attr('name', options.name)}
    ${attr('aria-label', options.label)}
    ${attr('placeholder', options.placeholder)}
    ${attr('required', !!options.required)}
    spellcheck="${String(!options.mono)}"
  >
${value ?? ''}</textarea>`;
export const select = (set, options, on, extra = {}) =>
  html`<select
    class="input"
    ${attr('data-set', set)}
    ${attr('data-arg', extra.arg)}
    ${attr('name', extra.name)}
    ${attr('aria-label', extra.label)}
    ${attr('disabled', !!extra.disabled)}
  >
    ${options.map(([value, text]) => html`<option value="${value ?? ''}" ${attr('selected', String(value ?? '') === String(on ?? ''))}>${text}</option>`)}
  </select>`;
export const check = (set, text, on, options = {}) =>
  html`<label class="check"
    ><input
      type="checkbox"
      ${attr('data-set', set)}
      ${attr('data-arg', options.arg)}
      ${attr('name', options.name)}
      ${attr('checked', !!on)}
    /><span>${text}${options.hint ? html`<small>${options.hint}</small>` : ''}</span></label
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
function open(markup, options) {
  const node = document.createElement('div');
  node.innerHTML = markup;
  const layer = {
    node,
    on: options.on || {},
    modal: options.modal,
    from: options.from || document.activeElement,
    dismiss: options.dismiss !== false,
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
  if (options.modal) {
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
export function menu(anchor, items, options = {}) {
  closeMenus();
  const runs = [];
  const on = { run: (i) => runs[+i]() };
  const row = (event) =>
    event === '-'
      ? raw('<hr>')
      : html`<button
          type="button"
          role="${event.checked == null ? 'menuitem' : 'menuitemradio'}"
          ${attr('aria-checked', event.checked == null ? null : String(event.checked))}
          data-act="run"
          data-arg="${runs.push(event.run) - 1}"
          ${attr('disabled', !!event.disabled)}
        >
          ${icon(event.checked ? 'check' : event.icon || 'blank')}<span>${event.text}</span>${event.key ? html`<kbd>${event.key}</kbd>` : ''}
        </button>`;
  const at =
    anchor instanceof Element
      ? anchor.getBoundingClientRect()
      : { left: anchor.x, right: anchor.x, top: anchor.y, bottom: anchor.y };
  const layer = open(
    html`<div class="menu" role="menu" aria-label="${options.label || 'Menu'}">
      ${items.filter(Boolean).map(row)}
    </div>`,
    { on, from: anchor instanceof Element ? anchor : undefined }
  );
  const menuNode = $('.menu', layer.node);
  const below = at.bottom + 6;
  menuNode.style.left = clamp(at.left, 8, Math.max(8, innerWidth - menuNode.offsetWidth - 8)) + 'px';
  menuNode.style.top =
    clamp(
      below + menuNode.offsetHeight > innerHeight - 8 ? at.top - menuNode.offsetHeight - 6 : below,
      8,
      Math.max(8, innerHeight - menuNode.offsetHeight - 8)
    ) + 'px';
  $('button:not(:disabled)', menuNode)?.focus();
  return layer;
}

let ids = 0;
/* body: markup. foot: markup. submit(data, dialog): return false to stay open, or a value to close with. */
export function dialog(options) {
  $('#toast').replaceChildren();
  const id = 'd' + ++ids;
  const layer = open(
    html`<div class="scrim">
      <form
        class="dialog ${options.cls || ''}"
        role="${options.alert ? 'alertdialog' : 'dialog'}"
        aria-modal="true"
        aria-labelledby="${id}"
        novalidate
      >
        <header>
          <h2 id="${id}">${options.title}</h2>
          ${btn('dismiss', '', { icon: 'x', cls: 'icon', label: 'Close' })}
        </header>
        <div class="body">${options.body}</div>
        ${options.foot ? html`<footer>${options.foot}</footer>` : ''}
      </form>
    </div>`,
    {
      modal: true,
      on: { dismiss: () => layer.close(), ...options.on },
      from: options.from,
      dismiss: options.dismiss
    }
  );
  layer.form = $('form', layer.node);
  layer.body = $('.body', layer.node);
  layer.update = (body) => patch(layer.body, body);
  layer.error = (text) => {
    let message = $('.dialog-error', layer.form);
    if (!message) {
      message = document.createElement('p');
      message.className = 'dialog-error';
      message.setAttribute('role', 'alert');
      layer.body.prepend(message);
    }
    message.textContent = text;
    layer.body.scrollTop = 0;
  };
  let busy = false;
  layer.form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (busy) return;
    busy = true;
    try {
      const value = await options.submit?.(
        new FormData(layer.form, event.submitter),
        layer,
        event.submitter?.value
      );
      if (value !== false) layer.close(value ?? true);
    } catch (error) {
      layer.error(error.message || String(error));
    } finally {
      busy = false;
    }
  });
  const first =
    $('[data-focus]', layer.form) ||
    $('input:not([type=radio]), select, textarea', layer.body) ||
    $('footer .btn', layer.form) ||
    $('button', layer.form);
  first?.focus();
  if (first?.select) first.select();
  options.ready?.(layer);
  return layer;
}
/* A modal layer that is not a form: the search box. */
export function sheet(markup, on) {
  const l = open(markup, { modal: true, on });
  $('input, button', l.node)?.focus();
  return l;
}
export const confirm = (options) =>
  dialog({
    alert: true,
    title: options.title,
    body: html`<p>${options.text}</p>
      ${options.more || ''}`,
    foot: html`${btn('dismiss', options.no || 'Cancel', { cls: 'line', focus: options.danger !== false })}${btn(null, options.yes, { cls: options.danger === false ? 'main' : 'danger', type: 'submit', focus: options.danger === false })}`,
    from: options.from,
    submit: () => true
  }).done.then(Boolean);
export const ask = (options) =>
  dialog({
    title: options.title,
    body: html`${field(options.label, input(null, options.value, { name: 'value', focus: true, max: options.max || 200 }), { hint: options.hint })}`,
    foot: html`${btn('dismiss', 'Cancel', { cls: 'line' })}${btn(null, options.yes || 'Save', { cls: 'main', type: 'submit' })}`,
    from: options.from,
    submit: (data, handle) => {
      const value = String(data.get('value')).trim();
      const wrong = !value ? 'Enter a name.' : options.check?.(value);
      if (wrong) {
        handle.error(wrong);
        return false;
      }
      return value;
    }
  }).done;

let timer;
export function toast(text, action) {
  const node = $('#toast');
  if (!node) return;
  clearTimeout(timer);
  node.innerHTML = html`<span>${text}</span
    >${action ? html`<button type="button">${action.text}</button>` : ''}`;
  if (action)
    $('button', node).addEventListener('click', () => {
      node.textContent = '';
      action.run();
    });
  timer = setTimeout(
    () => {
      node.textContent = '';
    },
    action ? 7000 : 3600
  );
}

/* ---------- Events ----------
   data-act runs on click. data-set runs on change, data-live on every keystroke. A dialog's own handlers win. */
export function listen(acts, setters) {
  const run = (kind, name, arg, el, event) => {
    const layer = stack.find((x) => x.node.contains(el));
    const own = layer?.on[name];
    if (own) return own(arg, el, event);
    const handler = (kind === 'act' ? acts : setters)[name];
    if (!handler) throw new Error(`No handler for ${kind} “${name}”`);
    if (layer && kind === 'act') closeAll();
    return handler(arg, el, event);
  };
  document.addEventListener('click', (event) => {
    const target = event.target.closest?.('[data-act]');
    const top = stack.at(-1);
    if (top && !top.modal && !top.node.contains(event.target)) {
      const reopening = target && target === top.from;
      top.close();
      if (reopening) return;
    }
    if (top?.modal && event.target.matches?.('.scrim') && top.dismiss) return top.close();
    if (!target || target.disabled) return;
    const layer = stack.find((n) => n.node.contains(target));
    if (layer && !layer.modal) {
      const f = layer.on[target.dataset.act];
      layer.close();
      return f?.(target.dataset.arg, target, event);
    }
    run('act', target.dataset.act, target.dataset.arg, target, event);
  });
  document.addEventListener('change', (event) => {
    const x = event.target;
    if (x.dataset?.set) run('set', x.dataset.set, x.type === 'checkbox' ? x.checked : x.value, x, event);
  });
  document.addEventListener('input', (event) => {
    const x = event.target;
    if (x.dataset?.live) run('set', x.dataset.live, x.value, x, event);
  });
}
/* Keys that belong to an open layer. Returns true when it used the event. */
export function layerKeys(event) {
  const layer = stack.at(-1);
  if (!layer) return false;
  if (event.key === 'Escape') {
    event.preventDefault();
    if (layer.dismiss) layer.close();
    return true;
  }
  const focusable = $$(
    'button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), a[href], [tabindex="0"]',
    layer.node
  ).filter((x) => x.offsetParent !== null || x.getClientRects().length);
  const index = focusable.indexOf(document.activeElement);
  if (!layer.modal) {
    if (/^Arrow(Up|Down)$/.test(event.key)) {
      event.preventDefault();
      focusable[
        (index + (event.key === 'ArrowDown' ? 1 : -1) + focusable.length) % focusable.length
      ]?.focus();
    } else if (event.key === 'Home' || event.key === 'End') {
      event.preventDefault();
      focusable.at(event.key === 'Home' ? 0 : -1)?.focus();
    } else if (event.key === 'Tab') layer.close();
    else if (/^[a-z]$/i.test(event.key))
      focusable.find((x) => x.textContent.trim().toLowerCase().startsWith(event.key.toLowerCase()))?.focus();
    return true;
  }
  if (event.key === 'Tab' && focusable.length && !document.activeElement?.closest('.monaco-editor')) {
    if (event.shiftKey && index <= 0) {
      event.preventDefault();
      focusable.at(-1).focus();
    } else if (!event.shiftKey && index === focusable.length - 1) {
      event.preventDefault();
      focusable[0].focus();
    }
  }
  return true;
}
/* Arrow keys move along a tab list. */
export function tabKeys(event) {
  if (!event.target.matches?.('[role=tab]') || !/^Arrow(Left|Right)$|^Home$|^End$/.test(event.key))
    return false;
  const tabs = $$('[role=tab]', event.target.closest('[role=tablist]'));
  const index = tabs.indexOf(event.target);
  const next =
    event.key === 'Home'
      ? tabs[0]
      : event.key === 'End'
        ? tabs.at(-1)
        : tabs[(index + (event.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length];
  event.preventDefault();
  const { act, arg } = next.dataset;
  next.focus();
  next.click();
  $(`[role=tab][data-act="${act}"][data-arg="${CSS.escape(arg)}"]`)?.focus();
  return true;
}
/* One tooltip for anything with data-tip, on hover and on keyboard focus. */
export function tips() {
  const tip = $('#tip');
  let from;
  let wait;
  const hide = () => {
    clearTimeout(wait);
    from = null;
    tip.hidden = true;
  };
  const showFor = (target) => {
    from = target;
    tip.textContent = target.dataset.tip;
    tip.hidden = false;
    const box = target.getBoundingClientRect();
    const left = Math.max(box.left, 0);
    const right = Math.min(box.right, innerWidth);
    const width = tip.offsetWidth;
    const height = tip.offsetHeight;
    tip.style.left = `${clamp((left + right) / 2 - width / 2, 8, Math.max(8, innerWidth - width - 8))}px`;
    tip.style.top = `${box.top - height - 8 < 8 ? box.bottom + 8 : box.top - height - 8}px`;
  };
  document.addEventListener('pointerover', (event) => {
    if (event.pointerType === 'touch' || event.buttons) return hide();
    const target = event.target.closest?.('[data-tip]');
    if (target === from) return;
    hide();
    if (target) {
      from = target;
      wait = setTimeout(() => target.isConnected && showFor(target), 280);
    }
  });
  document.addEventListener('focusin', (event) => {
    const target = event.target.closest?.('[data-tip]');
    if (target?.matches(':focus-visible')) {
      clearTimeout(wait);
      showFor(target);
    } else hide();
  });
  for (const key of ['pointerdown', 'keydown', 'wheel'])
    document.addEventListener(key, hide, { passive: true });
}
export function download(data, name, type = 'application/octet-stream') {
  const url = URL.createObjectURL(data instanceof Blob ? data : new Blob([data], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
export { icon };
