/* Displays: the screens people read and press, drawn as they would see them. */
import { html, btn, icon, attr, menu, toast, ask } from '../ui.js';
import { S, edit, render, select as choose } from '../session.js';
import { rem, token } from '../parts.js';
import { picture } from '../pictures.js';
import * as canvas from '../canvas.js';
import * as E from '../edit.js';
import { humanise, plural, unique } from '../format.js';
import { focusName } from './digital.js';

const list = (v) => (Array.isArray(v) ? v : []);
const n = (v) => v.toFixed(1);
export const nameOf = (d) => d.name || humanise(d.id);
export const viewOf = (d) => ({ width: +d.viewport?.width || 1280, height: +d.viewport?.height || 800 });
export const textOf = (e) => String(e.content?.value ?? '');
export const title = (e) =>
  textOf(e).startsWith('asset:') || !textOf(e).trim() ? humanise(e.type) : textOf(e).split('\n')[0];
export const boundsOf = (e) => ({
  x: +e.bounds?.x || 0,
  y: +e.bounds?.y || 0,
  width: +e.bounds?.width || 100,
  height: +e.bounds?.height || 40
});
export const screensOf = (d) => list(d.navigation?.screens);
export const current = () => S.m?.displays.find((d) => d.id === S.display) || S.m?.displays[0];
/* '' is the screen the display opens on. '*' is every element at once. */
const screenOf = (d) => {
  const all = screensOf(d);
  return S.displayScreen === '*' || !all.length
    ? null
    : all.find((s) => s.id === S.displayScreen) ||
        all.find((s) => s.id === d.navigation.initial_screen) ||
        all[0];
};
const shownOn = (d, screen) =>
  list(d.rectangles)
    .filter((e) => e?.id && (!screen || list(screen.elements).includes(e.id)))
    .sort((a, b) => (a.z_index || 0) - (b.z_index || 0));
const hidden = (e) => e.properties?.visible === false || e.state?.visible === false;

/* ---------- One element ----------
   Drawn plainly from its type, then in the colours the project gives it. */
const colour = (v) =>
  typeof v === 'string' &&
  /^(#[0-9a-f]{3,8}|[a-z]+|(rgb|hsl)a?\([\d\s.,%/]+\))$/i.test(v.trim()) &&
  v !== 'none'
    ? v.trim()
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
const amount = (e) => {
  const v = parseFloat(e.state?.value ?? textOf(e));
  return Number.isFinite(v) ? Math.min(100, Math.max(0, v)) : 0;
};
const chosen = (e) =>
  e.state?.selected === true ||
  e.state?.value === true ||
  e.state?.value === 'true' ||
  e.state?.value === 'checked';
function inside(e, b) {
  const text = textOf(e);
  const T = e.type;
  const words = text ? html`<span>${text}</span>` : '';
  const kind = e.content?.type;
  if (kind === 'image' || T === 'image') {
    const src = /^(https?:|data:image\/)/i.test(text) ? text : picture(text);
    const fit =
      { center: 'none', none: 'none', contain: 'contain', cover: 'cover', stretch: 'fill' }[
        e.properties?.layout
      ] || 'contain';
    return src
      ? html`<img src="${src}" alt="" draggable="false" style="object-fit:${fit}" />`
      : html`<span class="art gap">${icon('image')}</span>`;
  }
  if (kind === 'icon')
    return html`<span class="art gap"
      >${icon({ button: 'pointer', menu: 'more', navbar: 'more', sidebar: 'panel', textbox: 'text', table: 'grid' }[T] || 'states')}</span
    >`;
  if (T === 'checkbox' || T === 'radio')
    return html`<i class="tickbox ${T} ${chosen(e) ? 'on' : ''}"
        >${chosen(e) && T === 'checkbox' ? icon('check') : ''}</i
      >${words}`;
  if (T === 'slider') return html`<i class="rail" style="--at:${amount(e)}"></i>`;
  if (T === 'progressbar') return html`<i class="filled" style="--at:${amount(e)}"></i>${words}`;
  if (T === 'dropdown') return html`${words || html`<span></span>`}${icon('down')}`;
  if (T === 'tabs')
    return html`${text
      .split(/[|,\n]/)
      .filter((x) => x.trim())
      .map((x, i) => html`<span class="tab-part ${i ? '' : 'on'}">${x.trim()}</span>`)}`;
  if (/rows/.test(LOOK[T]) && text.includes('\n'))
    return html`<span class="stack"
      >${text
        .split('\n')
        .filter((x) => x.trim())
        .map((x) => html`<span>${x}</span>`)}</span
    >`;
  if (T === 'table') {
    const cols = text.split('\n')[0].includes('|') ? text.split('\n')[0].split('|') : null;
    const rows = Math.floor((b.height - 40) / 34);
    return html`<span class="art"
        ><svg viewBox="0 0 ${b.width} ${b.height}" preserveAspectRatio="none" aria-hidden="true">
          <path
            d="M0 40H${b.width}${Array.from({ length: Math.max(0, Math.min(40, rows)) }, (_, i) => `M0 ${40 + (i + 1) * 34}H${b.width}`).join('')}"
          /></svg></span
      >${cols ? html`<span class="cols">${cols.map((c) => html`<span>${c.trim()}</span>`)}</span>` : words}`;
  }
  return T === 'textbox' && e.state?.value ? html`<span>${String(e.state.value)}</span>` : words;
}
function element(e, k, b, o) {
  const p = e.properties || {};
  const st = e.state || {};
  const bg = colour(p.background);
  const line = colour(p.border);
  const ink = colour(p.text_color);
  const clear = p.background === 'transparent';
  const cls = `el ${LOOK[e.type] ?? 'edge'} ${{ center: 'center', right: 'right', left: 'left' }[e.content?.alignment] || ''} ${hidden(e) ? 'away' : ''} ${st.enabled === false ? 'off' : ''} ${st.selected ? 'chosen' : ''} ${st.validation_state === 'invalid' ? 'wrong' : st.validation_state === 'warning' ? 'unsure' : ''}`;
  const css = `left:${n(b.x * k)}px;top:${n(b.y * k)}px;width:${n(b.width * k)}px;height:${n(b.height * k)}px${clear ? ';background:none' : bg ? (e.type === 'progressbar' ? `;--fill:${bg}` : `;background:${bg}`) : ''}${p.border === 'none' ? ';box-shadow:none' : line ? `;box-shadow:inset 0 0 0 1px ${line}` : ''}${ink ? `;color:${ink}` : ''}`;
  if (!o) return html`<span class="${cls}" style="${css}">${inside(e, b)}</span>`;
  return html`<button
    type="button"
    class="${cls}"
    data-key="el-${e.id}"
    ${attr('data-box', !o.trying && e.id)}
    data-act="select-element"
    data-arg="${e.id}"
    style="${css}"
    aria-label="${title(e)}, ${humanise(e.type).toLowerCase()}${hidden(e) ? ', hidden' : ''}"
    ${o.trying ? '' : html`aria-pressed="${String(S.sel?.kind === 'element' && (S.sel.ids || [S.sel.id]).includes(e.id))}"`}
  >
    ${inside(e, b)}
  </button>`;
}

/* ---------- Starting points ---------- */
const R = (type, x, y, width, height, value = '', o = {}) => ({
  id: o.id || `${type}_${x}_${y}`,
  type,
  bounds: { x, y, width, height },
  z_index: o.z || 1,
  parent_id: null,
  content: { type: 'text', value, alignment: o.align || (type === 'button' ? 'center' : 'left') },
  properties: { visible: true, clickable: type === 'button', ...o.look },
  state: {
    enabled: true,
    selected: false,
    visible: true,
    value: o.value ?? null,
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
        R('navbar', 0, 0, 1280, 88, 'Status board', {
          id: 'title_bar',
          look: { background: '#12162d', border: 'none', text_color: '#ffffff' }
        }),
        R('card', 40, 128, 580, 260, 'Now', { id: 'now_card' }),
        R('card', 660, 128, 580, 260, 'Next', { id: 'next_card' }),
        R('progressbar', 72, 312, 516, 36, '', {
          id: 'progress',
          z: 2,
          value: 60,
          look: { background: '#5a6485', text_color: '#12162d' }
        }),
        R('table', 40, 428, 1200, 332, 'Job | Station | Ready', { id: 'job_table' })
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
        R('label', 40, 32, 480, 44, 'Machine 1', { id: 'machine_name' }),
        R('card', 40, 96, 340, 190, 'Temperature', { id: 'temperature_card' }),
        R('card', 420, 96, 340, 190, 'Pressure', { id: 'pressure_card' }),
        R('slider', 40, 326, 720, 32, '', { id: 'speed', value: 40 }),
        R('button', 40, 400, 340, 64, 'Start', {
          id: 'start_button',
          look: { background: '#12162d', border: 'none', text_color: '#ffffff' }
        }),
        R('button', 420, 400, 340, 64, 'Stop', { id: 'stop_button' })
      ]
    }
  ]
];
function still(d) {
  const k = (Math.min(208 / d.width, 128 / d.height) / 16) * rem();
  return html`<span
    class="screen"
    style="position:relative;width:${n(d.width * k)}px;height:${n(d.height * k)}px;--k:${(k * 2.6).toFixed(3)}"
    >${d.rectangles.map((e) => element(e, k, boundsOf(e)))}</span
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
export const TYPES = Object.keys(E.ELEMENT_SIZE);
export const tools = (m) => {
  const d = current();
  if (!d) return btn('add-display', 'Add display', { icon: 'plus', cls: 'line', menu: true });
  const many = S.sel?.kind === 'element';
  return html`${btn('try-display', 'Try it', { icon: 'play', cls: 'opt', pressed: S.tool === 'try', title: 'Press the buttons as someone would' })}${btn('snap-toggle', 'Snap', { icon: 'snap', cls: 'opt', pressed: S.snap, title: 'Snap to the grid and to other elements. Hold Alt to do the opposite.' })}${btn('arrange', 'Arrange', { icon: 'left_', cls: 'opt', menu: true, disabled: !many })}<span
      class="rule opt"
    ></span
    >${btn('add-display', 'Add display', { icon: 'display', cls: 'opt', menu: true })}${btn('add-element', 'Add element', { icon: 'plus', cls: 'line', menu: true })}`;
};
export function displays(m, width, height) {
  if (!m.displays.length)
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
  const d = current();
  const view = viewOf(d);
  const screen = screenOf(d);
  const shown = shownOn(d, screen);
  const lane = width > 800 ? token('--lane') : 0;
  const trying = S.tool === 'try';
  const boxes = new Map(shown.map((e) => [e.id, boundsOf(e)]));
  const byId = new Map(list(d.rectangles).map((e) => [e.id, e]));
  S.display = d.id;
  const hold = (b, sizing) => {
    let { x, y, width: w, height: h } = b;
    if (sizing) {
      const l = Math.max(0, x);
      const t = Math.max(0, y);
      return {
        x: l,
        y: t,
        width: Math.max(8, Math.min(view.width, x + w) - l),
        height: Math.max(8, Math.min(view.height, y + h) - t)
      };
    }
    w = Math.min(w, view.width);
    h = Math.min(h, view.height);
    return {
      x: Math.min(view.width - w, Math.max(0, x)),
      y: Math.min(view.height - h, Math.max(0, y)),
      width: w,
      height: h
    };
  };
  const cam = canvas.stage(`display-${d.id}`, { x: 0, y: 0, ...view }, width - lane, height, {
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
      : (l, key) =>
          edit((sim) => place(E.item(sim, 'display', d.id), l), {
            flash: true,
            key: key && `${key}-${l[0][0]}`
          }),
    pick: (ids) =>
      ids.length
        ? choose('element', ids[0], { ids })
        : S.sel?.kind === 'element'
          ? choose('display', d.id)
          : choose(null)
  });
  /* What is inside a dragged panel travels with it. */
  const along = (e) => {
    const own = canvas.live.get(e.id);
    if (own) return own;
    const b = boundsOf(e);
    const seen = new Set();
    for (let p = byId.get(e.parent_id); p && !seen.has(p.id); p = byId.get(p.parent_id)) {
      seen.add(p.id);
      const l = canvas.live.get(p.id);
      const was = boundsOf(p);
      if (l && l.width === was.width && l.height === was.height)
        return { ...b, x: b.x + l.x - was.x, y: b.y + l.y - was.y };
    }
    return b;
  };
  return html`<div class="canvas">
    ${lane ? outline(m, d, screen) : ''}
    <div
      class="floor plain"
      tabindex="0"
      role="group"
      aria-label="${nameOf(d)}${screen ? `, ${screen.name || humanise(screen.id)}` : ''}. Tab moves between elements. Arrow keys move the one that is selected, and Shift with an arrow key resizes it."
      style="${canvas.style(cam, 8)}"
    >
      <div class="world">
        <button type="button" class="screen-name" data-act="select-display" data-arg="${d.id}">
          ${nameOf(d)}${screen && screensOf(d).length > 1 ? html` <small>${screen.name || humanise(screen.id)}</small>` : ''}
        </button>
        <div
          class="screen ${S.sel?.kind === 'display' ? 'on' : ''}"
          style="width:${n(view.width * cam.k)}px;height:${n(view.height * cam.k)}px;--k:${cam.k.toFixed(4)}"
        >
          ${shown.filter((e) => !trying || !hidden(e)).map((e) => element(e, cam.k, along(e), { trying }))}
        </div>
        ${trying ? '' : canvas.overlay(cam, S.sel?.kind === 'element' ? S.sel.ids || [S.sel.id] : [])}
      </div>
      ${trying ? html`<div class="hint-bar">Press a button that leads to another screen. ${btn('try-display', 'Stop trying', { cls: 'link' })}</div>` : !shown.length ? html`<div class="hint-bar">${screen ? 'This screen is empty.' : 'Nothing on it yet.'} ${btn('add-element', 'Add an element', { cls: 'link', menu: true })}</div>` : ''}${canvas.zoomer(cam)}
    </div>
  </div>`;
}
function outline(m, d, screen) {
  const el = (e, deep) =>
    html`<button
      type="button"
      class="thing"
      data-key="e-${e.id}"
      style="--deep:${deep}"
      data-act="select-element"
      data-arg="${e.id}"
      ${S.sel?.kind === 'element' && (S.sel.ids || [S.sel.id]).includes(e.id) ? html`aria-current="true"` : ''}
    >
      <span class="cut">${title(e)}</span><small>${humanise(e.type)}</small>
    </button>`;
  const all = [...shownOn(d, screen)].reverse();
  const ids = new Set(all.map((e) => e.id));
  const tree = (parent, deep, seen = new Set()) =>
    all
      .filter((e) => (ids.has(e.parent_id) ? e.parent_id : null) === parent && !seen.has(e.id))
      .flatMap((e) => {
        seen.add(e.id);
        return [el(e, deep), ...tree(e.id, deep + 1, seen)];
      });
  return html`<nav class="outline" aria-label="Displays, their screens and elements">
    ${m.displays.map(
      (x) =>
        html`<button
            type="button"
            data-key="d-${x.id}"
            data-act="select-display"
            data-arg="${x.id}"
            ${S.sel?.kind === 'display' && S.sel.id === x.id ? html`aria-current="true"` : ''}
          >
            ${icon('display')}<span class="cut">${nameOf(x)}</span></button
          >${
            x.id !== d.id
              ? ''
              : screensOf(x).length
                ? html`<div class="screens">
                      ${screensOf(x).map((s) => html`<button type="button" data-key="s-${s.id}" data-act="display-screen" data-arg="${s.id}" ${s === screen ? html`aria-current="page"` : ''}><span class="cut">${s.name || humanise(s.id)}</span></button>`)}<button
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
export function place(d, moves) {
  const byId = new Map(d.rectangles.map((e) => [e.id, e]));
  const moving = new Set(moves.map(([id]) => id));
  for (const [id, b] of moves) {
    const e = byId.get(id);
    const was = boundsOf(e);
    const dx = b.x - was.x;
    const dy = b.y - was.y;
    e.bounds = { ...e.bounds, x: b.x, y: b.y, width: b.width, height: b.height };
    if (b.width === was.width && b.height === was.height) carry(d, id, dx, dy, moving);
  }
}
function carry(d, id, dx, dy, skip) {
  for (const e of d.rectangles)
    if (e.parent_id === id && !skip.has(e.id)) {
      skip.add(e.id);
      e.bounds = { ...e.bounds, x: boundsOf(e).x + dx, y: boundsOf(e).y + dy };
      carry(d, e.id, dx, dy, skip);
    }
}
export const onDisplay = (f, o) => {
  const id = S.display;
  return edit((sim) => f(E.item(sim, 'display', id), sim), { flash: true, ...o });
};
export const chosenIds = () => (S.sel?.kind === 'element' ? S.sel.ids || [S.sel.id] : []);
let clip = null;
const copyThese = () => {
  const d = current();
  const ids = new Set(chosenIds());
  clip = structuredClone(d.rectangles.filter((e) => ids.has(e.id)));
  return clip;
};
function put(items, step = 16) {
  if (!items?.length) return;
  const screen = screenOf(current());
  const made = onDisplay((d) => {
    const v = viewOf(d);
    const taken = d.rectangles.map((e) => e.id);
    const names = new Map();
    const top = Math.max(0, ...d.rectangles.map((e) => e.z_index || 0));
    for (const e of items) {
      const id = unique(`${e.id.replace(/_copy(_\d+)?$/, '')}_copy`, taken);
      taken.push(id);
      names.set(e.id, id);
    }
    items.forEach((e, i) => {
      const c = structuredClone(e);
      const b = boundsOf(e);
      c.id = names.get(e.id);
      c.parent_id =
        names.get(e.parent_id) ?? (d.rectangles.some((x) => x.id === e.parent_id) ? e.parent_id : null);
      c.z_index = top + 1 + i;
      c.bounds = {
        ...b,
        x: Math.max(0, Math.min(v.width - b.width, b.x + step)),
        y: Math.max(0, Math.min(v.height - b.height, b.y + step))
      };
      d.rectangles.push(c);
      if (screen) {
        const s = d.navigation.screens.find((q) => q.id === screen.id);
        (Array.isArray(s.elements) ? s.elements : (s.elements = [])).push(c.id);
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
    ids.length > 1 ? plural(ids.length, 'element') : title(current().rectangles.find((e) => e.id === ids[0]));
  S.sel = null;
  onDisplay((d) => E.removeElements(d, ids));
  toast(`Deleted ${name}.`, { text: 'Undo', run: undo });
}
let undoIt = () => {};
export const onUndo = (f) => {
  undoIt = f;
};
function addOne(type) {
  S.tool = 'select';
  const screen = screenOf(current());
  const d = current();
  const v = viewOf(d);
  const taken = (list(d.rectangles).length % 6) * 24;
  const [w, h] = E.ELEMENT_SIZE[type];
  const id = onDisplay((x) => {
    const made = E.addElement(x, type, {
      x: type === 'navbar' || type === 'sidebar' ? 0 : (v.width - w) / 2 + taken,
      y: type === 'navbar' || type === 'sidebar' ? 0 : (v.height - h) / 2 + taken
    });
    if (screen) {
      const s = x.navigation.screens.find((q) => q.id === screen.id);
      (Array.isArray(s.elements) ? s.elements : (s.elements = [])).push(made);
    }
    return made;
  });
  if (id) choose('element', id);
}
/* Lines up a group with itself, or one element with the screen. */
export function align(how) {
  const ids = chosenIds();
  const d = current();
  if (!ids.length) return;
  const items = ids.map((id) => [id, boundsOf(d.rectangles.find((e) => e.id === id))]);
  const area = items.length > 1 ? canvas.boundsOf(items.map((i) => i[1])) : { x: 0, y: 0, ...viewOf(d) };
  const f = {
    left: () => ({ x: area.x }),
    center: (b) => ({ x: area.x + (area.width - b.width) / 2 }),
    right: (b) => ({ x: area.x + area.width - b.width }),
    top: () => ({ y: area.y }),
    middle: (b) => ({ y: area.y + (area.height - b.height) / 2 }),
    bottom: (b) => ({ y: area.y + area.height - b.height })
  }[how];
  if (f)
    return onDisplay((x) =>
      place(
        x,
        items.map(([id, b]) => {
          const to = f(b);
          for (const k in to) to[k] = Math.round(to[k]);
          return [id, { ...b, ...to }];
        })
      )
    );
  const [p, s] = how === 'across' ? ['x', 'width'] : ['y', 'height'];
  const order = [...items].sort((a, b) => a[1][p] - b[1][p]);
  const free = area[s] - order.reduce((a, i) => a + i[1][s], 0);
  const gap = free / (order.length - 1);
  let at = area[p];
  onDisplay((x) =>
    place(
      x,
      order.map(([id, b]) => {
        const to = [id, { ...b, [p]: Math.round(at) }];
        at += b[s] + gap;
        return to;
      })
    )
  );
}
export const stack = (front) => {
  const ids = new Set(chosenIds());
  onDisplay((d) => {
    const all = [...d.rectangles].sort((a, b) => (a.z_index || 0) - (b.z_index || 0));
    const mine = all.filter((e) => ids.has(e.id));
    const rest = all.filter((e) => !ids.has(e.id));
    (front ? [...rest, ...mine] : [...mine, ...rest]).forEach((e, i) => {
      e.z_index = i + 1;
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
export function keys(e) {
  if (
    !(e.metaKey || e.ctrlKey) ||
    e.shiftKey ||
    e.altKey ||
    !e.target.closest?.('.canvas') ||
    S.view.model !== 'displays' ||
    S.screen !== 'model'
  )
    return false;
  const k = e.key.toLowerCase();
  if (k === 'v' && clip) {
    e.preventDefault();
    put(clip);
    return true;
  }
  if (k === 'a') {
    e.preventDefault();
    const ids = shownOn(current(), screenOf(current())).map((x) => x.id);
    if (ids.length) choose('element', ids[0], { ids });
    return true;
  }
  if (!/^[cx]$/.test(k) || S.sel?.kind !== 'element') return false;
  e.preventDefault();
  copyThese();
  if (k === 'x') removeElements();
  return true;
}
const beside = (e) =>
  e?.isConnected && e !== document.body && !e.closest?.('.palette') ? e : { x: innerWidth / 2 - 110, y: 90 };
const newScreen = async () => {
  const name = await ask({ title: 'New screen', label: 'Name', value: '', yes: 'Add screen' });
  if (!name) return;
  const id = onDisplay((d) => {
    const nav = (d.navigation ||= {});
    const all = Array.isArray(nav.screens) ? nav.screens : (nav.screens = []);
    if (!all.length && d.rectangles.length)
      all.push({ id: 'main', name: 'Main', elements: d.rectangles.map((e) => e.id) });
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
    S.displayScreen = id;
    S.sel = { kind: 'display', id: S.display };
    render();
  }
};
export const acts = {
  'select-display': (id) => choose('display', id),
  'display-screen': (id) => {
    S.displayScreen = id;
    if (S.sel?.kind === 'element') S.sel = null;
    render();
  },
  'select-element': (id, el, ev) => {
    if (S.tool === 'try') {
      const d = current();
      const here = screenOf(d);
      const e = d.rectangles.find((x) => x.id === id);
      const t = list(d.navigation?.transitions).find(
        (x) => x.trigger_element === id && (!here || x.from === here.id)
      );
      const to =
        t?.to ||
        list(e.interactions).find(
          (i) => /navigate/.test(i.action) && screensOf(d).some((s) => s.id === i.target)
        )?.target;
      if (to) {
        S.displayScreen = to;
        return render();
      }
      return toast(
        e.properties?.clickable ? `${title(e)} does not lead anywhere yet.` : `${title(e)} cannot be pressed.`
      );
    }
    const have = chosenIds();
    if (ev?.shiftKey && have.length) {
      const ids = have.includes(id) ? have.filter((x) => x !== id) : [...have, id];
      return ids.length ? choose('element', ids[0], ids.length > 1 ? { ids } : {}) : choose(null);
    }
    choose('element', id);
  },
  'try-display': () => {
    S.tool = S.tool === 'try' ? 'select' : 'try';
    if (S.tool === 'try') {
      S.sel = null;
      S.displayScreen = '';
    }
    render();
  },
  'start-display': (id) => {
    const { name, ...d } = STARTS.find((s) => s[0] === id)[3];
    const made = edit((sim) => E.addDisplay(sim, { name, ...d }), { flash: true });
    if (made) {
      S.screen = 'model';
      S.view.model = 'displays';
      choose('display', made);
      focusName();
    }
  },
  'add-display': (_, e) => {
    S.screen = 'model';
    S.view.model = 'displays';
    menu(
      beside(e),
      STARTS.map(([id, text]) => ({ text, icon: 'display', run: () => acts['start-display'](id) })),
      { label: 'Start from' }
    );
  },
  'add-element': (_, e) =>
    menu(
      beside(e),
      [
        ...COMMON.map((t) => ({ text: humanise(t), icon: ICON[t], run: () => addOne(t) })),
        '-',
        ...TYPES.filter((t) => !COMMON.includes(t)).map((t) => ({
          text: humanise(t),
          icon: 'blank',
          run: () => addOne(t)
        }))
      ],
      { label: 'Type of element' }
    ),
  arrange: (_, e) =>
    menu(
      e,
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
