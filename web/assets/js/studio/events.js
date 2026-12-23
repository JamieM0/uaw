/* One listener for the whole page. An element names what it does in data-act or data-set. */
import { stack, closeAll } from './layers.js';
import { $$, $ } from './html.js';
import { clamp } from './format.js';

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
    if (!target) return rowClick(event);
    if (target.disabled) return;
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
/* A whole table row does what the button in its first cell does. Links and controls in the row have
   their own click, and text that was just selected keeps its selection. */
function rowClick(event) {
  const link = event.target.closest?.('.table tr')?.querySelector('.rowlink');
  if (!link || event.target.closest('a, button, input, select, textarea, label')) return;
  if (getSelection()?.toString()) return;
  link.focus({ preventScroll: true });
  link.click();
}
/* Up and down arrows move between the rows of a table, Home and End to its first and last row. */
export function rowKeys(event) {
  if (!event.target.matches?.('.rowlink') || !/^Arrow(Up|Down)$|^Home$|^End$/.test(event.key)) return false;
  const rows = $$('.rowlink', event.target.closest('.table'));
  const index = rows.indexOf(event.target);
  const next = { ArrowUp: index - 1, ArrowDown: index + 1, Home: 0, End: rows.length - 1 }[event.key];
  event.preventDefault();
  rows[clamp(next, 0, rows.length - 1)].focus();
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
