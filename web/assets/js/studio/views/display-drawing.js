/* Draws the elements of a display screen, on the canvas and in small. */
import { humanise } from '../format.js';
import { html, attr } from '../html.js';
import { picture } from '../pictures.js';
import { icon } from '../ui.js';
import { studio } from '../session.js';

export const list = (value) => (Array.isArray(value) ? value : []);
export const fixed = (value) => value.toFixed(1);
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
export const hidden = (element) => element.properties?.visible === false || element.state?.visible === false;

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
  textbox: 'edge round typed',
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
      >${icon(
        { button: 'pointer', menu: 'more', navbar: 'more', sidebar: 'panel', textbox: 'text', table: 'grid' }[
          type
        ] || 'states'
      )}</span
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
            d="M0 40H${box.width}${Array.from(
              { length: Math.max(0, Math.min(40, rows)) },
              (_, i) => `M0 ${40 + (i + 1) * 34}H${box.width}`
            ).join('')}"
          /></svg></span
      >${cols ? html`<span class="cols">${cols.map((c) => html`<span>${c.trim()}</span>`)}</span>` : words}`;
  }
  return type === 'textbox' && element.state?.value
    ? html`<span>${String(element.state.value)}</span>`
    : words;
}
const VALIDITY = { invalid: 'wrong', warning: 'unsure' };
export function element(element, scale, box, options) {
  const properties = element.properties || {};
  const state = element.state || {};
  const background = colour(properties.background);
  const line = colour(properties.border);
  const ink = colour(properties.text_color);
  const clear = properties.background === 'transparent';
  const cls = [
    'el',
    LOOK[element.type] ?? 'edge',
    /^(left|center|right)$/.test(element.content?.alignment) && element.content.alignment,
    hidden(element) && 'away',
    state.enabled === false && 'off',
    state.selected && 'chosen',
    VALIDITY[state.validation_state]
  ]
    .filter(Boolean)
    .join(' ');
  /* The project's own colours. A progress bar uses its background for the part that is done. */
  const css = [
    `left:${fixed(box.x * scale)}px`,
    `top:${fixed(box.y * scale)}px`,
    `width:${fixed(box.width * scale)}px`,
    `height:${fixed(box.height * scale)}px`,
    clear && 'background:none',
    !clear && background && `${element.type === 'progressbar' ? '--fill' : 'background'}:${background}`,
    properties.border === 'none' && 'box-shadow:none',
    properties.border !== 'none' && line && `box-shadow:inset 0 0 0 1px ${line}`,
    ink && `color:${ink}`
  ]
    .filter(Boolean)
    .join(';');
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
    ${
      options.trying
        ? ''
        : html`aria-pressed="${String(
            studio.selection?.kind === 'element' &&
              (studio.selection.ids || [studio.selection.id]).includes(element.id)
          )}"`
    }
  >
    ${inside(element, box)}
  </button>`;
}

export const screensOf = (d) => list(d.navigation?.screens);
export const current = () =>
  studio.model?.displays.find((d) => d.id === studio.displayId) || studio.model?.displays[0];
/* '' is the screen the display opens on. '*' is every element at once. */
export const screenOf = (display) => {
  const all = screensOf(display);
  return studio.displayScreen === '*' || !all.length
    ? null
    : all.find((s) => s.id === studio.displayScreen) ||
        all.find((s) => s.id === display.navigation.initial_screen) ||
        all[0];
};
