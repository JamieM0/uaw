/* Moving, copying, lining up and stacking screen elements. */
import { panels } from './panels.js';
import { boundsOf, viewOf, title, current, screenOf } from './display-drawing.js';
import { studio, edit, select as choose } from '../session.js';
import * as edits from '../edit.js';
import { unique, plural } from '../format.js';
import { toast } from '../layers.js';
import * as canvas from '../canvas.js';
import { html } from '../html.js';
import { btn } from '../ui.js';

/* ---------- Editing ---------- */
export function place(display, moves) {
  const byId = new Map(display.rectangles.map((element) => [element.id, element]));
  const moving = new Set(moves.map(([id]) => id));
  for (const [id, box] of moves) {
    const element = byId.get(id);
    const was = boundsOf(element);
    const dx = box.x - was.x;
    const dy = box.y - was.y;
    element.bounds = { ...element.bounds, x: box.x, y: box.y, width: box.width, height: box.height };
    if (box.width === was.width && box.height === was.height) carry(display, id, dx, dy, moving);
  }
}
function carry(display, id, dx, dy, skip) {
  for (const element of display.rectangles)
    if (element.parent_id === id && !skip.has(element.id)) {
      skip.add(element.id);
      element.bounds = { ...element.bounds, x: boundsOf(element).x + dx, y: boundsOf(element).y + dy };
      carry(display, element.id, dx, dy, skip);
    }
}
export const onDisplay = (f, options) => {
  const id = studio.displayId;
  return edit((sim) => f(edits.item(sim, 'display', id), sim), { flash: true, ...options });
};
export const chosenIds = () =>
  studio.selection?.kind === 'element' ? studio.selection.ids || [studio.selection.id] : [];
export let clip = null;
export const copyThese = () => {
  const display = current();
  const ids = new Set(chosenIds());
  clip = structuredClone(display.rectangles.filter((element) => ids.has(element.id)));
  return clip;
};
export function put(items, step = 16) {
  if (!items?.length) return;
  const screen = screenOf(current());
  const made = onDisplay((display) => {
    const viewport = viewOf(display);
    const taken = display.rectangles.map((element) => element.id);
    const names = new Map();
    const top = Math.max(0, ...display.rectangles.map((element) => element.z_index || 0));
    for (const element of items) {
      const id = unique(`${element.id.replace(/_copy(_\d+)?$/, '')}_copy`, taken);
      taken.push(id);
      names.set(element.id, id);
    }
    items.forEach((element, index) => {
      const copy = structuredClone(element);
      const box = boundsOf(element);
      copy.id = names.get(element.id);
      copy.parent_id =
        names.get(element.parent_id) ??
        (display.rectangles.some((other) => other.id === element.parent_id) ? element.parent_id : null);
      copy.z_index = top + 1 + index;
      copy.bounds = {
        ...box,
        x: Math.max(0, Math.min(viewport.width - box.width, box.x + step)),
        y: Math.max(0, Math.min(viewport.height - box.height, box.y + step))
      };
      display.rectangles.push(copy);
      if (screen) {
        const s = display.navigation.screens.find((other) => other.id === screen.id);
        (Array.isArray(s.elements) ? s.elements : (s.elements = [])).push(copy.id);
      }
    });
    return [...names.values()];
  });
  if (made) choose('element', made[0], { ids: made });
}
export const duplicateElements = () => {
  const keep = clip;
  put(copyThese());
  clip = keep;
};
export function removeElements() {
  const ids = chosenIds();
  const undo = panels.undo;
  if (!ids.length) return;
  const name =
    ids.length > 1
      ? plural(ids.length, 'element')
      : title(current().rectangles.find((element) => element.id === ids[0]));
  studio.selection = null;
  onDisplay((d) => edits.removeElements(d, ids));
  toast(`Deleted ${name}.`, { text: 'Undo', run: undo });
}
/* Lines up a group with itself, or one element with the screen. */
export function align(how) {
  const ids = chosenIds();
  const display = current();
  if (!ids.length) return;
  const items = ids.map((id) => [id, boundsOf(display.rectangles.find((element) => element.id === id))]);
  const area =
    items.length > 1 ? canvas.boundsOf(items.map((i) => i[1])) : { x: 0, y: 0, ...viewOf(display) };
  const changes = {
    left: () => ({ x: area.x }),
    center: (b) => ({ x: area.x + (area.width - b.width) / 2 }),
    right: (b) => ({ x: area.x + area.width - b.width }),
    top: () => ({ y: area.y }),
    middle: (b) => ({ y: area.y + (area.height - b.height) / 2 }),
    bottom: (b) => ({ y: area.y + area.height - b.height })
  }[how];
  if (changes)
    return onDisplay((x) =>
      place(
        x,
        items.map(([id, box]) => {
          const to = changes(box);
          for (const key in to) to[key] = Math.round(to[key]);
          return [id, { ...box, ...to }];
        })
      )
    );
  const [position, size] = how === 'across' ? ['x', 'width'] : ['y', 'height'];
  const order = [...items].sort((a, b) => a[1][position] - b[1][position]);
  const free = area[size] - order.reduce((a, i) => a + i[1][size], 0);
  const gap = free / (order.length - 1);
  let at = area[position];
  onDisplay((x) =>
    place(
      x,
      order.map(([id, b]) => {
        const to = [id, { ...b, [position]: Math.round(at) }];
        at += b[size] + gap;
        return to;
      })
    )
  );
}
export const stack = (front) => {
  const ids = new Set(chosenIds());
  onDisplay((display) => {
    const all = [...display.rectangles].sort((a, b) => (a.z_index || 0) - (b.z_index || 0));
    const mine = all.filter((element) => ids.has(element.id));
    const rest = all.filter((element) => !ids.has(element.id));
    (front ? [...rest, ...mine] : [...mine, ...rest]).forEach((element, index) => {
      element.z_index = index + 1;
    });
  });
};
export const ALIGN = [
  ['left', 'Align left', 'left_'],
  ['center', 'Centre across', 'center_'],
  ['right', 'Align right', 'right_'],
  ['top', 'Align top', 'top_'],
  ['middle', 'Centre down', 'middle_'],
  ['bottom', 'Align bottom', 'bottom_']
];
export const aligner = () =>
  html`<div class="aligner" role="group" aria-label="Line up">
    ${ALIGN.map(([id, text, ic]) => btn('align', '', { icon: ic, cls: 'icon', label: text, arg: id }))}
  </div>`;
