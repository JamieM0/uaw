/* Displays: the screens people read and press, drawn as they would see them. */
import { html, btn, icon, attr, menu, toast, ask } from '../ui.js';
import { studio, edit, render, select as choose } from '../session.js';
import { remPixels, token } from '../parts.js';
import { picture } from '../pictures.js';
import * as canvas from '../canvas.js';
import * as edits from '../edit.js';
import { humanise, plural, unique } from '../format.js';
import { focusName } from './digital.js';

const list = (value) => (Array.isArray(value) ? value : []);
const fixed = (value) => value.toFixed(1);
export const nameOf = (d) => d.name || humanise(d.id);
export const viewOf = (d) => ({ width: +d.viewport?.width || 1280, height: +d.viewport?.height || 800 });
export const textOf = (element) => String(element.content?.value ?? '');
export const title = (element) =>
  textOf(element).startsWith('asset:') || !textOf(element).trim()
    ? humanise(element.type)
    : textOf(element).split('\n')[0];
export const boundsOf = (element) => ({
  x: +element.bounds?.x || 0,
  y: +element.bounds?.y || 0,
  width: +element.bounds?.width || 100,
  height: +element.bounds?.height || 40
});
export const screensOf = (d) => list(d.navigation?.screens);
export const current = () =>
  studio.model?.displays.find((d) => d.id === studio.displayId) || studio.model?.displays[0];
/* '' is the screen the display opens on. '*' is every element at once. */
const screenOf = (display) => {
  const all = screensOf(display);
  return studio.displayScreen === '*' || !all.length
    ? null
    : all.find((s) => s.id === studio.displayScreen) ||
        all.find((s) => s.id === display.navigation.initial_screen) ||
        all[0];
};
const shownOn = (display, screen) =>
  list(display.rectangles)
    .filter((element) => element?.id && (!screen || list(screen.elements).includes(element.id)))
    .sort((a, b) => (a.z_index || 0) - (b.z_index || 0));
const hidden = (element) => element.properties?.visible === false || element.state?.visible === false;

/* ---------- One element ----------
   Drawn plainly from its type, then in the colours the project gives it. */
const colour = (value) =>
  typeof value === 'string' &&
  /^(#[0-9a-f]{3,8}|[a-z]+|(rgb|hsl)a?\([\d\s.,%/]+\))$/i.test(value.trim()) &&
  value !== 'none'
    ? value.trim()
    : null;
const LOOK = {
  button: 'edge round center',
  textbox: 'edge round entry',
  label: '',
  panel: 'edge part tall',
  menu: 'edge round tall rows',
  dialog: 'edge round tall titled',
  dropdown: 'edge round',
  checkbox: 'bare',
  radio: 'bare',
  slider: 'bare',
  progressbar: 'part round center',
  image: '',
  table: 'edge tall',
  tabs: 'under',
  accordion: 'edge tall rows',
  tooltip: 'act round center',
  modal: 'edge round tall titled',
  window: 'edge round tall titled',
  navbar: 'part',
  sidebar: 'part tall',
  card: 'edge round tall',
  list: 'edge tall rows'
};
const amount = (element) => {
  const value = parseFloat(element.state?.value ?? textOf(element));
  return Number.isFinite(value) ? Math.min(100, Math.max(0, value)) : 0;
};
const chosen = (element) =>
  element.state?.selected === true ||
  element.state?.value === true ||
  element.state?.value === 'true' ||
  element.state?.value === 'checked';
function inside(element, box) {
  const text = textOf(element);
  const type = element.type;
  const words = text ? html`<span>${text}</span>` : '';
  const kind = element.content?.type;
  if (kind === 'image' || type === 'image') {
    const src = /^(https?:|data:image\/)/i.test(text) ? text : picture(text);
    const fit =
      { center: 'none', none: 'none', contain: 'contain', cover: 'cover', stretch: 'fill' }[
        element.properties?.layout
      ] || 'contain';
    return src
      ? html`<img src="${src}" alt="" draggable="false" style="object-fit:${fit}" />`
      : html`<span class="art gap">${icon('image')}</span>`;
  }
  if (kind === 'icon')
    return html`<span class="art gap"
      >${icon({ button: 'pointer', menu: 'more', navbar: 'more', sidebar: 'panel', textbox: 'text', table: 'grid' }[type] || 'states')}</span
    >`;
  if (type === 'checkbox' || type === 'radio')
    return html`<i class="tickbox ${type} ${chosen(element) ? 'on' : ''}"
        >${chosen(element) && type === 'checkbox' ? icon('check') : ''}</i
      >${words}`;
  if (type === 'slider') return html`<i class="rail" style="--at:${amount(element)}"></i>`;
  if (type === 'progressbar') return html`<i class="filled" style="--at:${amount(element)}"></i>${words}`;
  if (type === 'dropdown') return html`${words || html`<span></span>`}${icon('down')}`;
  if (type === 'tabs')
    return html`${text
      .split(/[|,\n]/)
      .filter((x) => x.trim())
      .map((x, index) => html`<span class="tab-part ${index ? '' : 'on'}">${x.trim()}</span>`)}`;
  if (/rows/.test(LOOK[type]) && text.includes('\n'))
    return html`<span class="stack"
      >${text
        .split('\n')
        .filter((x) => x.trim())
        .map((x) => html`<span>${x}</span>`)}</span
    >`;
  if (type === 'table') {
    const cols = text.split('\n')[0].includes('|') ? text.split('\n')[0].split('|') : null;
    const rows = Math.floor((box.height - 40) / 34);
    return html`<span class="art"
        ><svg viewBox="0 0 ${box.width} ${box.height}" preserveAspectRatio="none" aria-hidden="true">
          <path
            d="M0 40H${box.width}${Array.from({ length: Math.max(0, Math.min(40, rows)) }, (_, i) => `M0 ${40 + (i + 1) * 34}H${box.width}`).join('')}"
          /></svg></span
      >${cols ? html`<span class="cols">${cols.map((c) => html`<span>${c.trim()}</span>`)}</span>` : words}`;
  }
  return type === 'textbox' && element.state?.value
    ? html`<span>${String(element.state.value)}</span>`
    : words;
}
function element(element, scale, box, options) {
  const properties = element.properties || {};
  const state = element.state || {};
  const background = colour(properties.background);
  const line = colour(properties.border);
  const ink = colour(properties.text_color);
  const clear = properties.background === 'transparent';
  const cls = `el ${LOOK[element.type] ?? 'edge'} ${{ center: 'center', right: 'right', left: 'left' }[element.content?.alignment] || ''} ${hidden(element) ? 'away' : ''} ${state.enabled === false ? 'off' : ''} ${state.selected ? 'chosen' : ''} ${state.validation_state === 'invalid' ? 'wrong' : state.validation_state === 'warning' ? 'unsure' : ''}`;
  const css = `left:${fixed(box.x * scale)}px;top:${fixed(box.y * scale)}px;width:${fixed(box.width * scale)}px;height:${fixed(box.height * scale)}px${clear ? ';background:none' : background ? (element.type === 'progressbar' ? `;--fill:${background}` : `;background:${background}`) : ''}${properties.border === 'none' ? ';box-shadow:none' : line ? `;box-shadow:inset 0 0 0 1px ${line}` : ''}${ink ? `;color:${ink}` : ''}`;
  if (!options) return html`<span class="${cls}" style="${css}">${inside(element, box)}</span>`;
  return html`<button
    type="button"
    class="${cls}"
    data-key="el-${element.id}"
    ${attr('data-box', !options.trying && element.id)}
    data-act="select-element"
    data-arg="${element.id}"
    style="${css}"
    aria-label="${title(element)}, ${humanise(element.type).toLowerCase()}${hidden(element) ? ', hidden' : ''}"
    ${options.trying ? '' : html`aria-pressed="${String(studio.selection?.kind === 'element' && (studio.selection.ids || [studio.selection.id]).includes(element.id))}"`}
  >
    ${inside(element, box)}
  </button>`;
}

/* ---------- Starting points ---------- */
const shape = (type, x, y, width, height, value = '', options = {}) => ({
  id: options.id || `${type}_${x}_${y}`,
  type,
  bounds: { x, y, width, height },
  z_index: options.depth || 1,
  parent_id: null,
  content: { type: 'text', value, alignment: options.align || (type === 'button' ? 'center' : 'left') },
  properties: { visible: true, clickable: type === 'button', ...options.look },
  state: {
    enabled: true,
    selected: false,
    visible: true,
    value: options.value ?? null,
    validation_state: 'valid',
    loading: false
  },
  interactions: [],
  animations: []
});
const STARTS = [
  [
    'blank',
    'Blank screen',
    'Draw it yourself, one element at a time.',
    { name: 'Display', width: 1280, height: 800, rectangles: [] }
  ],
  [
    'status',
    'Status board',
    'What is running now, for people to read from across the room.',
    {
      name: 'Status board',
      width: 1280,
      height: 800,
      rectangles: [
        shape('navbar', 0, 0, 1280, 88, 'Status board', {
          id: 'title_bar',
          look: { background: '#12162d', border: 'none', text_color: '#ffffff' }
        }),
        shape('card', 40, 128, 580, 260, 'Now', { id: 'now_card' }),
        shape('card', 660, 128, 580, 260, 'Next', { id: 'next_card' }),
        shape('progressbar', 72, 312, 516, 36, '', {
          id: 'progress',
          depth: 2,
          value: 60,
          look: { background: '#5a6485', text_color: '#12162d' }
        }),
        shape('table', 40, 428, 1200, 332, 'Job | Station | Ready', { id: 'job_table' })
      ]
    }
  ],
  [
    'control',
    'Control panel',
    'Buttons and readings beside a machine.',
    {
      name: 'Control panel',
      width: 800,
      height: 500,
      rectangles: [
        shape('label', 40, 32, 480, 44, 'Machine 1', { id: 'machine_name' }),
        shape('card', 40, 96, 340, 190, 'Temperature', { id: 'temperature_card' }),
        shape('card', 420, 96, 340, 190, 'Pressure', { id: 'pressure_card' }),
        shape('slider', 40, 326, 720, 32, '', { id: 'speed', value: 40 }),
        shape('button', 40, 400, 340, 64, 'Start', {
          id: 'start_button',
          look: { background: '#12162d', border: 'none', text_color: '#ffffff' }
        }),
        shape('button', 420, 400, 340, 64, 'Stop', { id: 'stop_button' })
      ]
    }
  ]
];
function still(display) {
  const scale = (Math.min(208 / display.width, 128 / display.height) / 16) * remPixels();
  return html`<span
    class="screen"
    style="position:relative;width:${fixed(display.width * scale)}px;height:${fixed(display.height * scale)}px;--k:${(scale * 2.6).toFixed(3)}"
    >${display.rectangles.map((item) => element(item, scale, boundsOf(item)))}</span
  >`;
}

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
  return html`${btn('try-display', 'Try it', { icon: 'play', cls: 'opt', pressed: studio.tool === 'try', title: 'Press the buttons as someone would' })}${btn('snap-toggle', 'Snap', { icon: 'snap', cls: 'opt', pressed: studio.snapping, title: 'Snap to the grid and to other elements. Hold Alt to do the opposite.' })}${btn('arrange', 'Arrange', { icon: 'left_', cls: 'opt', menu: true, disabled: !many })}<span
      class="rule opt"
    ></span
    >${btn('add-display', 'Add display', { icon: 'display', cls: 'opt', menu: true })}${btn('add-element', 'Add element', { icon: 'plus', cls: 'line', menu: true })}`;
};
export function displays(model, width, height) {
  if (!model.displays.length)
    return html`<div class="work">
      <div class="begin">
        <h2>What do people see on screen?</h2>
        <p>
          Lay out the screens your work depends on: the board everyone checks, the panel beside a machine, the
          page a customer uses. Press the buttons to check how it moves from one screen to the next.
        </p>
        <div class="starters">
          ${STARTS.map(([id, name, text, d]) => html`<button type="button" data-act="start-display" data-arg="${id}"><span class="pic">${still(d)}</span><b>${name}</b><small>${text}</small></button>`)}
        </div>
      </div>
    </div>`;
  const display = current();
  const view = viewOf(display);
  const screen = screenOf(display);
  const shown = shownOn(display, screen);
  const lane = width > 800 ? token('--lane') : 0;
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
  const cam = canvas.stage(`display-${display.id}`, { x: 0, y: 0, ...view }, width - lane, height, {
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
    ${lane ? outline(model, display, screen) : ''}
    <div
      class="floor plain"
      tabindex="0"
      role="group"
      aria-label="${nameOf(display)}${screen ? `, ${screen.name || humanise(screen.id)}` : ''}. Tab moves between elements. Arrow keys move the one that is selected, and Shift with an arrow key resizes it."
      style="${canvas.style(cam, 8)}"
    >
      <div class="world">
        <button type="button" class="screen-name" data-act="select-display" data-arg="${display.id}">
          ${nameOf(display)}${screen && screensOf(display).length > 1 ? html` <small>${screen.name || humanise(screen.id)}</small>` : ''}
        </button>
        <div
          class="screen ${studio.selection?.kind === 'display' ? 'on' : ''}"
          style="width:${fixed(view.width * cam.scale)}px;height:${fixed(view.height * cam.scale)}px;--k:${cam.scale.toFixed(4)}"
        >
          ${shown.filter((item) => !trying || !hidden(item)).map((item) => element(item, cam.scale, along(item), { trying }))}
        </div>
        ${trying ? '' : canvas.overlay(cam, studio.selection?.kind === 'element' ? studio.selection.ids || [studio.selection.id] : [])}
      </div>
      ${trying ? html`<div class="hint-bar">Press a button that leads to another screen. ${btn('try-display', 'Stop trying', { cls: 'link' })}</div>` : !shown.length ? html`<div class="hint-bar">${screen ? 'This screen is empty.' : 'Nothing on it yet.'} ${btn('add-element', 'Add an element', { cls: 'link', menu: true })}</div>` : ''}${canvas.zoomer(cam)}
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
      ${studio.selection?.kind === 'element' && (studio.selection.ids || [studio.selection.id]).includes(element.id) ? html`aria-current="true"` : ''}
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
                      ${screensOf(other).map((s) => html`<button type="button" data-key="s-${s.id}" data-act="display-screen" data-arg="${s.id}" ${s === screen ? html`aria-current="page"` : ''}><span class="cut">${s.name || humanise(s.id)}</span></button>`)}<button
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
let clip = null;
const copyThese = () => {
  const display = current();
  const ids = new Set(chosenIds());
  clip = structuredClone(display.rectangles.filter((element) => ids.has(element.id)));
  return clip;
};
function put(items, step = 16) {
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
  const undo = undoIt;
  if (!ids.length) return;
  const name =
    ids.length > 1
      ? plural(ids.length, 'element')
      : title(current().rectangles.find((element) => element.id === ids[0]));
  studio.selection = null;
  onDisplay((d) => edits.removeElements(d, ids));
  toast(`Deleted ${name}.`, { text: 'Undo', run: undo });
}
let undoIt = () => {};
export const onUndo = (f) => {
  undoIt = f;
};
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
const ALIGN = [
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
const newScreen = async () => {
  const name = await ask({ title: 'New screen', label: 'Name', value: '', yes: 'Add screen' });
  if (!name) return;
  const id = onDisplay((display) => {
    const nav = (display.navigation ||= {});
    const all = Array.isArray(nav.screens) ? nav.screens : (nav.screens = []);
    if (!all.length && display.rectangles.length)
      all.push({ id: 'main', name: 'Main', elements: display.rectangles.map((element) => element.id) });
    const next = unique(
      name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_|_$/g, '') || 'screen',
      all.map((s) => s.id)
    );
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
  'add-display': (_, event) => {
    studio.screen = 'model';
    studio.view.model = 'displays';
    menu(
      beside(event),
      STARTS.map(([id, text]) => ({ text, icon: 'display', run: () => acts['start-display'](id) })),
      { label: 'Start from' }
    );
  },
  'add-element': (_, event) =>
    menu(
      beside(event),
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
  arrange: (_, event) =>
    menu(
      event,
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
