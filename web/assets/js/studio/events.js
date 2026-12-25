/* One listener for the whole page. An element names what it does in data-act or data-set. */
import { stack, closeAll } from './layers.js';
import { $$, $ } from './html.js';
import { clamp } from './format.js';
import { setting } from './field-errors.js';
import { render } from './session.js';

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
  /* Shift and a click choose rows and bars. The browser would select the text between them as well. */
  document.addEventListener('mousedown', (event) => {
    if (event.shiftKey && event.target.closest?.('.table tr, [data-drag]')) event.preventDefault();
  });
  document.addEventListener('change', (event) => {
    const x = event.target;
    if (!x.dataset?.set) return;
    const value = x.type === 'checkbox' ? x.checked : x.value;
    if (setting(x, () => run('set', x.dataset.set, value, x, event))) render();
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
  clickLike(link, event);
}
/* A click on an element that carries the modifier keys of another event. */
export const clickLike = (el, { shiftKey, metaKey, ctrlKey }) =>
  el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, shiftKey, metaKey, ctrlKey }));
/* Up and down arrows move between the rows of a table, Home and End to its first and last row. With Shift
   they select every row on the way. */
export function rowKeys(event) {
  if (!event.target.matches?.('.rowlink') || !/^Arrow(Up|Down)$|^Home$|^End$/.test(event.key)) return false;
  const rows = $$('.rowlink', event.target.closest('.table'));
  const index = rows.indexOf(event.target);
  const next = { ArrowUp: index - 1, ArrowDown: index + 1, Home: 0, End: rows.length - 1 }[event.key];
  event.preventDefault();
  const to = rows[clamp(next, 0, rows.length - 1)];
  if (event.shiftKey && /^select-/.test(to.dataset.act)) {
    if (!event.target.closest('[aria-selected=true]')) event.target.click();
    clickLike(to, event);
  }
  to.focus();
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
/* ---------- Tooltips ---------- */
/* Words a tooltip must not cover: names on bars, state values, and the names beside the lanes. */
const WORDS = '.task .paint b, .beside b, .band, .tl-label .name, .plot .lim, .tl-ruler .tick, .now';
const GAP = 6;
/* The nearest place above or below that covers neither the thing itself nor any words. */
function clearOf(target, tip) {
  const box = target.getBoundingClientRect();
  const width = tip.offsetWidth;
  const height = tip.offsetHeight;
  const middle = (Math.max(box.left, 0) + Math.min(box.right, innerWidth)) / 2;
  const left = clamp(middle - width / 2, 8, Math.max(8, innerWidth - width - 8));
  const above = box.top - height - GAP;
  const below = box.bottom + GAP;
  const fits = (top) => top >= 8 && top + height <= innerHeight - 8;
  const plain = { left, top: fits(above) ? above : below };
  const timeline = target.closest('.tl-in');
  if (!timeline) return plain;
  const words = $$(WORDS, timeline)
    .map((word) => word.getBoundingClientRect())
    .filter((word) => word.width && word.right > left - 4 && word.left < left + width + 4);
  const clear = (top) => fits(top) && words.every((word) => word.bottom <= top || word.top >= top + height);
  for (let step = 0; step < 300; step += 4)
    for (const top of [above - step, below + step]) if (clear(top)) return { left, top };
  return plain;
}
/* One tooltip for anything with data-tip, on hover and on keyboard focus. A press, a key, an edit or a
   scroll puts it away, and after a press it stays away until the pointer has been somewhere else. */
export function tips() {
  const tip = $('#tip');
  let from;
  let wait;
  let pressed;
  const hide = () => {
    clearTimeout(wait);
    from = null;
    tip.hidden = true;
  };
  const showFor = (target) => {
    from = target;
    tip.textContent = target.dataset.tip;
    tip.hidden = false;
    const { left, top } = clearOf(target, tip);
    tip.style.left = `${left}px`;
    tip.style.top = `${top}px`;
  };
  /* A redraw can replace what is under the pointer, so what was pressed is known by its action. */
  const idOf = (target) => target && `${target.dataset.act} ${target.dataset.arg}`;
  document.addEventListener('pointerover', (event) => {
    if (event.pointerType === 'touch' || event.buttons) return hide();
    const target = event.target.closest?.('[data-tip]');
    if (target === from) return;
    hide();
    if (pressed && idOf(target) === pressed) return;
    pressed = null;
    if (target) {
      from = target;
      wait = setTimeout(() => target.isConnected && showFor(target), 280);
    }
  });
  document.addEventListener('focusin', (event) => {
    const target = event.target.closest?.('[data-tip]');
    if (!target?.matches(':focus-visible') || pressed) return hide();
    clearTimeout(wait);
    showFor(target);
  });
  document.addEventListener('pointerdown', (event) => {
    pressed = idOf(event.target.closest?.('[data-tip]'));
    hide();
  });
  document.addEventListener('keydown', () => {
    pressed = null;
    hide();
  });
  for (const name of ['focusout', 'input', 'change', 'wheel', 'blur'])
    addEventListener(name, hide, { passive: true, capture: true });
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
