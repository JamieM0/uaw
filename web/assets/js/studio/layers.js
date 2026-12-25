/* What opens above the page: menus, dialogs, sheets and toasts, and where focus goes when they close. */
import { $, raw, html, attr, patch, $$ } from './html.js';
import { icon } from './icons.js';
import { clamp } from './format.js';
import { btn, field, input } from './ui.js';

/* ---------- Layers: menus and dialogs ---------- */
export const stack = [];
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

/* items: '-' | {note} | {text, icon, run, key, checked, disabled} */
export function menu(anchor, items, options = {}) {
  const runs = [];
  const on = { run: (i) => runs[+i]() };
  const row = (item) =>
    item === '-'
      ? raw('<hr>')
      : item.note
        ? html`<p class="menu-note">${item.note}</p>`
        : html`<button
            type="button"
            role="${item.checked == null ? 'menuitem' : 'menuitemradio'}"
            ${attr('aria-checked', item.checked == null ? null : String(item.checked))}
            data-act="run"
            data-arg="${runs.push(item.run) - 1}"
            ${attr('disabled', !!item.disabled)}
          >
            ${icon(item.checked ? 'check' : item.icon || 'blank')}<span>${item.text}</span>${item.key ? html`<kbd>${item.key}</kbd>` : ''}
          </button>`;
  const layer = popover(
    anchor,
    html`<div
      class="menu ${options.narrow ? 'narrow' : ''}"
      role="menu"
      aria-label="${options.label || 'Menu'}"
    >
      ${items.filter(Boolean).map(row)}
    </div>`,
    on
  );
  $('button:not(:disabled)', layer.node)?.focus();
  return layer;
}
/* A small layer beside what opened it, where there is room: below it, or else above. The anchor is an
   element, a point, or a box. from: what gets the focus back, when that is not the anchor. */
export function popover(anchor, markup, on, { from } = {}) {
  closeMenus();
  const at =
    anchor instanceof Element
      ? anchor.getBoundingClientRect()
      : { left: anchor.x, right: anchor.x, top: anchor.y, bottom: anchor.bottom ?? anchor.y };
  const layer = open(markup, { on, from: from || (anchor instanceof Element ? anchor : undefined) });
  const menuNode = $('.menu', layer.node);
  const below = at.bottom + 6;
  /* A list that scrolls becomes shorter to stay under its button, as long as it shows a few rows. */
  const room = Math.floor(innerHeight - 8 - below);
  if (menuNode.matches('.finder') && room >= 200) menuNode.style.maxHeight = `${room}px`;
  /* The emoji picker stays clear of the words it was opened from, on the side with more room. */
  if (menuNode.matches('.emojis')) menuNode.style.maxHeight = `${Math.max(room, Math.floor(at.top - 14))}px`;
  menuNode.style.left = clamp(at.left, 8, Math.max(8, innerWidth - menuNode.offsetWidth - 8)) + 'px';
  menuNode.style.top =
    clamp(
      below + menuNode.offsetHeight > innerHeight - 8 ? at.top - menuNode.offsetHeight - 6 : below,
      8,
      Math.max(8, innerHeight - menuNode.offsetHeight - 8)
    ) + 'px';
  return layer;
}

let ids = 0;
/* True while a dialog does what its main button says. An error then stays in the dialog. */
let submits = 0;
export const submitting = () => submits > 0;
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
  /* A field that cannot be used says so itself, and gets the cursor. Returns false, so submit can return it. */
  layer.wrong = (name, text) => {
    const control = $(`[name="${name}"]`, layer.form);
    const error = document.createElement('span');
    error.className = 'error';
    error.id = `${id}-error`;
    error.setAttribute('role', 'alert');
    error.textContent = text;
    control.closest('.field').append(error);
    control.setAttribute('aria-invalid', 'true');
    control.setAttribute('aria-describedby', error.id);
    control.focus();
    return false;
  };
  const right = () => {
    $('.error', layer.form)?.remove();
    const control = $('[aria-invalid]', layer.form);
    control?.removeAttribute('aria-invalid');
    control?.removeAttribute('aria-describedby');
  };
  layer.form.addEventListener('input', right);
  let busy = false;
  layer.form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (busy) return;
    busy = true;
    submits += 1;
    right();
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
      submits -= 1;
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
    foot: html`${btn('dismiss', options.no || 'Cancel', {
      cls: 'line',
      focus: options.danger !== false
    })}${btn(null, options.yes, {
      cls: options.danger === false ? 'main' : 'danger',
      type: 'submit',
      focus: options.danger === false
    })}`,
    from: options.from,
    submit: () => true
  }).done.then(Boolean);
export const ask = (options) =>
  dialog({
    title: options.title,
    body: html`${field(
      options.label,
      input(null, options.value, {
        name: 'value',
        focus: true,
        max: options.max || 200,
        placeholder: options.placeholder
      }),
      { hint: options.hint }
    )}${options.idOf ? html`<p class="as-id">ID <code></code></p>` : ''}`,
    foot: html`${btn('dismiss', 'Cancel', { cls: 'line' })}${btn(null, options.yes || 'Save', {
      cls: 'main',
      type: 'submit'
    })}`,
    from: options.from,
    /* idOf: the ID that a name gives, shown while the name is typed. */
    ready: ({ form }) =>
      options.idOf &&
      form.addEventListener('input', (event) => {
        $('.as-id code', form).textContent = event.target.value.trim() && options.idOf(event.target.value);
      }),
    submit: (data, handle) => {
      const value = String(data.get('value')).trim();
      const wrong = !value ? 'Enter a name.' : options.check?.(value);
      if (wrong) return handle.wrong('value', wrong);
      return value;
    }
  }).done;

let timer;
export const hush = () => {
  const node = $('#toast');
  if (node) node.textContent = '';
};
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
