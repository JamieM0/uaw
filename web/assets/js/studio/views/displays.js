/* Displays: the screens people read and press, drawn as they would see them. */
import { btn, empty, icon, starter } from '../ui.js';
import { editable, studio, edit, render, select as choose } from '../session.js';
import * as canvas from '../canvas.js';
import * as edits from '../edit.js';
import { humanise, slug, unique } from '../format.js';
import { focusName } from './digital.js';
import { html } from '../html.js';
import { menu, toast, ask } from '../layers.js';
import {
  list,
  viewOf,
  boundsOf,
  nameOf,
  fixed,
  hidden,
  element,
  title,
  current,
  screenOf,
  screensOf
} from './display-drawing.js';
import { STARTS, still } from './display-starts.js';
import {
  place,
  onDisplay,
  copyThese,
  clip,
  put,
  stack,
  removeElements,
  chosenIds,
  ALIGN,
  align
} from './display-arrange.js';

const shownOn = (display, screen) =>
  list(display.rectangles)
    .filter((element) => element?.id && (!screen || list(screen.elements).includes(element.id)))
    .sort((a, b) => (a.z_index || 0) - (b.z_index || 0));

/* ---------- The view ---------- */
const COMMON = ['button', 'label', 'textbox', 'image', 'panel', 'card', 'table', 'progressbar'];
const ICON = {
  button: 'pointer',
  label: 'text',
  textbox: 'text',
  image: 'image',
  table: 'grid',
  progressbar: 'tracks',
  panel: 'panel',
  card: 'panel'
};
export const TYPES = Object.keys(edits.ELEMENT_SIZE);
export const tools = (m) => {
  const d = current();
  if (!d) return btn('add-display', 'Add display', { icon: 'plus', cls: 'line', menu: true });
  const many = studio.selection?.kind === 'element';
  return html`${btn('try-display', 'Try it', {
      icon: 'play',
      cls: 'opt',
      pressed: studio.tool === 'try',
      title: 'Press the buttons as someone would'
    })}${btn('snap-toggle', 'Snap', {
      icon: 'snap',
      cls: 'opt',
      pressed: studio.snapping,
      title: 'Snap to the grid and to other elements. Hold Alt to do the opposite.'
    })}${btn('arrange', 'Arrange', { icon: 'left_', cls: 'opt', menu: true, disabled: !many })}<span
      class="rule opt"
    ></span
    >${btn('add-display', 'Add display', { icon: 'display', cls: 'opt', menu: true })}${btn(
      'add-element',
      'Add element',
      { icon: 'plus', cls: 'line', menu: true }
    )}`;
};
export function displays(model, width, height) {
  if (!model.displays.length)
    return html`<div class="work">
      ${empty(
        'What do people see on screen?',
        'Lay out the screens your work depends on: the board everyone checks, the panel beside a machine, the page a customer uses. Press the buttons to check how it moves from one screen to the next.',
        null,
        STARTS.map(([id, name, text, d]) => starter('start-display', id, still(d), name, text))
      )}
    </div>`;
  const display = current();
  const view = viewOf(display);
  const screen = screenOf(display);
  const shown = shownOn(display, screen);
  const room = canvas.split(width, height);
  const trying = studio.tool === 'try';
  const boxes = new Map(shown.map((element) => [element.id, boundsOf(element)]));
  const byId = new Map(list(display.rectangles).map((element) => [element.id, element]));
  studio.displayId = display.id;
  const hold = (b, sizing) => {
    let { x, y, width: boxWidth, height: boxHeight } = b;
    if (sizing) {
      const left = Math.max(0, x);
      const top = Math.max(0, y);
      return {
        x: left,
        y: top,
        width: Math.max(8, Math.min(view.width, x + boxWidth) - left),
        height: Math.max(8, Math.min(view.height, y + boxHeight) - top)
      };
    }
    boxWidth = Math.min(boxWidth, view.width);
    boxHeight = Math.min(boxHeight, view.height);
    return {
      x: Math.min(view.width - boxWidth, Math.max(0, x)),
      y: Math.min(view.height - boxHeight, Math.max(0, y)),
      width: boxWidth,
      height: boxHeight
    };
  };
  const cam = canvas.stage(`display-${display.id}`, { x: 0, y: 0, ...view }, room.width, room.height, {
    boxes: trying ? new Map() : boxes,
    grid: 8,
    fine: 1,
    least: [8, 8],
    max: 1.5,
    pad: [48, 40, 60, 40],
    frame: view,
    hold,
    lasso: !trying,
    commit: trying
      ? null
      : (moves, key) =>
          edit((sim) => place(edits.item(sim, 'display', display.id), moves), {
            flash: true,
            key: key && `${key}-${moves[0][0]}`
          }),
    pick: (ids) =>
      ids.length
        ? choose('element', ids[0], { ids })
        : studio.selection?.kind === 'element'
          ? choose('display', display.id)
          : choose(null)
  });
  /* What is inside a dragged panel travels with it. */
  const along = (element) => {
    const own = canvas.live.get(element.id);
    if (own) return own;
    const box = boundsOf(element);
    const seen = new Set();
    for (
      let object = byId.get(element.parent_id);
      object && !seen.has(object.id);
      object = byId.get(object.parent_id)
    ) {
      seen.add(object.id);
      const live = canvas.live.get(object.id);
      const was = boundsOf(object);
      if (live && live.width === was.width && live.height === was.height)
        return { ...box, x: box.x + live.x - was.x, y: box.y + live.y - was.y };
    }
    return box;
  };
  return html`<div class="canvas">
    ${room.list ? outline(model, display, screen) : ''}
    <div
      class="floor plain"
      tabindex="0"
      role="group"
      aria-label="${nameOf(display)}${screen ? `, ${screen.name || humanise(screen.id)}` : ''}. Tab moves between elements. Arrow keys move the one that is selected, and Shift with an arrow key resizes it."
      style="${canvas.style(cam, 8)}"
    >
      <div class="world">
        <button type="button" class="screen-name" data-act="select-display" data-arg="${display.id}">
          ${nameOf(display)}${
            screen && screensOf(display).length > 1
              ? html` <small>${screen.name || humanise(screen.id)}</small>`
              : ''
          }
        </button>
        <div
          class="screen ${studio.selection?.kind === 'display' ? 'on' : ''}"
          style="width:${fixed(view.width * cam.scale)}px;height:${fixed(view.height * cam.scale)}px;--k:${cam.scale.toFixed(4)}"
        >
          ${shown
            .filter((item) => !trying || !hidden(item))
            .map((item) => element(item, cam.scale, along(item), { trying }))}
        </div>
        ${
          trying
            ? ''
            : canvas.overlay(
                cam,
                studio.selection?.kind === 'element' ? studio.selection.ids || [studio.selection.id] : []
              )
        }
      </div>
      ${
        trying
          ? html`<div class="hint-bar">
              Press a button that leads to another screen.
              ${btn('try-display', 'Stop trying', { cls: 'link' })}
            </div>`
          : !shown.length
            ? html`<div class="hint-bar">
                ${screen ? 'This screen is empty.' : 'Nothing on it yet.'}
                ${btn('add-element', 'Add an element', { cls: 'link', menu: true })}
              </div>`
            : ''
      }${canvas.zoomer(cam)}
    </div>
  </div>`;
}
function outline(model, display, screen) {
  const el = (element, deep) =>
    html`<button
      type="button"
      class="thing"
      data-key="e-${element.id}"
      style="--deep:${deep}"
      data-act="select-element"
      data-arg="${element.id}"
      ${
        studio.selection?.kind === 'element' &&
        (studio.selection.ids || [studio.selection.id]).includes(element.id)
          ? html`aria-current="true"`
          : ''
      }
    >
      <span class="cut">${title(element)}</span><small>${humanise(element.type)}</small>
    </button>`;
  const all = [...shownOn(display, screen)].reverse();
  const ids = new Set(all.map((element) => element.id));
  const tree = (parent, deep, seen = new Set()) =>
    all
      .filter(
        (element) =>
          (ids.has(element.parent_id) ? element.parent_id : null) === parent && !seen.has(element.id)
      )
      .flatMap((element) => {
        seen.add(element.id);
        return [el(element, deep), ...tree(element.id, deep + 1, seen)];
      });
  return html`<nav class="outline" aria-label="Displays, their screens and elements">
    ${model.displays.map(
      (other) =>
        html`<button
            type="button"
            data-key="d-${other.id}"
            data-act="select-display"
            data-arg="${other.id}"
            ${studio.selection?.kind === 'display' && studio.selection.id === other.id ? html`aria-current="true"` : ''}
          >
            ${icon('display')}<span class="cut">${nameOf(other)}</span></button
          >${
            other.id !== display.id
              ? ''
              : screensOf(other).length
                ? html`<div class="screens">
                      ${screensOf(other).map(
                        (s) =>
                          html`<button
                            type="button"
                            data-key="s-${s.id}"
                            data-act="display-screen"
                            data-arg="${s.id}"
                            ${s === screen ? html`aria-current="page"` : ''}
                          >
                            <span class="cut">${s.name || humanise(s.id)}</span>
                          </button>`
                      )}<button
                        type="button"
                        data-key="s-all"
                        data-act="display-screen"
                        data-arg="*"
                        ${screen ? '' : html`aria-current="page"`}
                      >
                        <span class="cut">Every element</span>
                      </button>
                    </div>
                    ${tree(null, 0)}`
                : tree(null, 0)
          }`
    )}
  </nav>`;
}
function addOne(type) {
  studio.tool = 'select';
  const screen = screenOf(current());
  const display = current();
  const viewport = viewOf(display);
  const taken = (list(display.rectangles).length % 6) * 24;
  const [width, height] = edits.ELEMENT_SIZE[type];
  const id = onDisplay((display) => {
    const made = edits.addElement(display, type, {
      x: type === 'navbar' || type === 'sidebar' ? 0 : (viewport.width - width) / 2 + taken,
      y: type === 'navbar' || type === 'sidebar' ? 0 : (viewport.height - height) / 2 + taken
    });
    if (screen) {
      const s = display.navigation.screens.find((other) => other.id === screen.id);
      (Array.isArray(s.elements) ? s.elements : (s.elements = [])).push(made);
    }
    return made;
  });
  if (id) choose('element', id);
}
export const elementMenu = () => [
  { text: 'Copy', icon: 'copy', key: '⌘C', run: copyThese },
  { text: 'Paste', icon: 'blank', key: '⌘V', disabled: !clip, run: () => put(clip) },
  { text: 'Bring to front', icon: 'up', run: () => stack(true) },
  { text: 'Send to back', icon: 'down', run: () => stack(false) }
];
/* The clipboard is Studio's own: an element is not text. */
export function keys(event) {
  if (
    !(event.metaKey || event.ctrlKey) ||
    event.shiftKey ||
    event.altKey ||
    !event.target.closest?.('.canvas') ||
    studio.view.model !== 'displays' ||
    studio.screen !== 'model'
  )
    return false;
  const key = event.key.toLowerCase();
  if (key === 'v' && clip) {
    event.preventDefault();
    put(clip);
    return true;
  }
  if (key === 'a') {
    event.preventDefault();
    const ids = shownOn(current(), screenOf(current())).map((x) => x.id);
    if (ids.length) choose('element', ids[0], { ids });
    return true;
  }
  if (!/^[cx]$/.test(key) || studio.selection?.kind !== 'element') return false;
  event.preventDefault();
  copyThese();
  if (key === 'x') removeElements();
  return true;
}
const beside = (anchor) =>
  anchor?.isConnected && anchor !== document.body && !anchor.closest?.('.palette')
    ? anchor
    : { x: innerWidth / 2 - 110, y: 90 };
/* The ID of a new screen. The first one that is added puts what is there already on a screen called main. */
const screenId = (name, display) => {
  const all = display.navigation?.screens;
  const used = Array.isArray(all) && all.length ? all.map((s) => s.id) : ['main'];
  return unique(slug(name) || 'screen', used);
};
const newScreen = async () => {
  if (!editable()) return;
  const name = await ask({
    title: 'New screen',
    label: 'Name',
    value: '',
    yes: 'Add screen',
    idOf: (name) => screenId(name, current())
  });
  if (!name) return;
  const id = onDisplay((display) => {
    const nav = (display.navigation ||= {});
    const all = Array.isArray(nav.screens) ? nav.screens : (nav.screens = []);
    if (!all.length && display.rectangles.length)
      all.push({ id: 'main', name: 'Main', elements: display.rectangles.map((element) => element.id) });
    const next = screenId(name, display);
    all.push({ id: next, name, elements: [] });
    nav.initial_screen ||= all[0].id;
    if (!Array.isArray(nav.transitions)) nav.transitions = [];
    return next;
  });
  if (id) {
    studio.displayScreen = id;
    studio.selection = { kind: 'display', id: studio.displayId };
    render();
  }
};
export const acts = {
  'select-display': (id) => choose('display', id),
  'display-screen': (id) => {
    studio.displayScreen = id;
    if (studio.selection?.kind === 'element') studio.selection = null;
    render();
  },
  'select-element': (id, el, event) => {
    if (studio.tool === 'try') {
      const display = current();
      const here = screenOf(display);
      const element = display.rectangles.find((element) => element.id === id);
      const transition = list(display.navigation?.transitions).find(
        (x) => x.trigger_element === id && (!here || x.from === here.id)
      );
      const to =
        transition?.to ||
        list(element.interactions).find(
          (i) => /navigate/.test(i.action) && screensOf(display).some((s) => s.id === i.target)
        )?.target;
      if (to) {
        studio.displayScreen = to;
        return render();
      }
      return toast(
        element.properties?.clickable
          ? `${title(element)} does not lead anywhere yet.`
          : `${title(element)} cannot be pressed.`
      );
    }
    const have = chosenIds();
    if (event?.shiftKey && have.length) {
      const ids = have.includes(id) ? have.filter((x) => x !== id) : [...have, id];
      return ids.length ? choose('element', ids[0], ids.length > 1 ? { ids } : {}) : choose(null);
    }
    choose('element', id);
  },
  'try-display': () => {
    studio.tool = studio.tool === 'try' ? 'select' : 'try';
    if (studio.tool === 'try') {
      studio.selection = null;
      studio.displayScreen = '';
    }
    render();
  },
  'start-display': (id) => {
    const { name, ...d } = STARTS.find((s) => s[0] === id)[3];
    const made = edit((sim) => edits.addDisplay(sim, { name, ...d }), { flash: true });
    if (made) {
      studio.screen = 'model';
      studio.view.model = 'displays';
      choose('display', made);
      focusName();
    }
  },
  'add-display': (_, el) => {
    studio.screen = 'model';
    studio.view.model = 'displays';
    menu(
      beside(el),
      STARTS.map(([id, text]) => ({ text, icon: 'display', run: () => acts['start-display'](id) })),
      { label: 'Start from' }
    );
  },
  'add-element': (_, el) =>
    menu(
      beside(el),
      [
        ...COMMON.map((t) => ({ text: humanise(t), icon: ICON[t], run: () => addOne(t) })),
        '-',
        ...TYPES.filter((type) => !COMMON.includes(type)).map((type) => ({
          text: humanise(type),
          icon: 'blank',
          run: () => addOne(type)
        }))
      ],
      { label: 'Type of element' }
    ),
  arrange: (_, el) =>
    menu(
      el,
      [
        ...ALIGN.map(([id, text, ic]) => ({ text, icon: ic, run: () => align(id) })),
        ...(chosenIds().length > 2
          ? [
              '-',
              { text: 'Space out across', icon: 'blank', run: () => align('across') },
              { text: 'Space out down', icon: 'blank', run: () => align('down') }
            ]
          : []),
        '-',
        ...elementMenu()
      ],
      { label: 'Arrange' }
    ),
  align,
  'add-screen': newScreen
};
