/* Buttons, tabs, fields and empty states: every control in Studio is one of these. */
import { icon } from './icons.js';
import { html, attr } from './html.js';
import { errorIn } from './field-errors.js';

/* ---------- Controls ---------- */
export const btn = (act, text, options = {}) =>
  html`<button
    type="${options.type || 'button'}"
    class="btn${options.cls ? ' ' + options.cls : ''}"
    ${attr('data-act', act)}
    ${attr('data-arg', options.arg)}
    ${attr('aria-pressed', options.pressed == null ? null : String(options.pressed))}
    ${
      options.label
        ? html`aria-label="${options.label}" title="${options.title || options.label}"`
        : attr('title', options.title)
    }
    ${attr('aria-haspopup', options.menu && 'menu')}
    ${attr('value', options.value)}
    ${attr('disabled', !!options.disabled)}
    ${attr('data-focus', !!options.focus)}
  >
    ${options.icon ? icon(options.icon) : ''}${text ? html`<span>${text}</span>` : ''}${options.after || ''}
  </button>`;
export const tabs = (name, items, on, act) =>
  html`<div class="tabs" role="tablist" aria-label="${name}">
    ${items.map(
      ([id, text, extra]) =>
        html`<button
          type="button"
          class="tab"
          role="tab"
          data-act="${act}"
          data-arg="${id}"
          aria-selected="${String(id === on)}"
          tabindex="${id === on ? 0 : -1}"
        >
          <span class="grow" data-text="${text}">${text}</span>${extra ?? ''}
        </button>`
    )}
  </div>`;
export const pick = (name, items, on, act, cls = '') =>
  html`<div class="pick ${cls}" role="group" aria-label="${name}">
    ${items.map(
      ([id, text]) =>
        html`<button type="button" data-act="${act}" data-arg="${id}" aria-pressed="${String(id === on)}">
          ${text}
        </button>`
    )}
  </div>`;
export const count = (n, bad) => (n ? html`<span class="count${bad ? ' bad' : ''}">${n}</span>` : '');
/* tip: what the field is for, shown when the pointer rests on it. A hint is always in sight. */
export const field = (label, control, options = {}) =>
  html`<label class="field" ${attr('title', options.tip)}
    ><span title="${options.tip || label}">${label}</span
    >${control}${options.hint ? html`<span class="hint">${options.hint}</span>` : ''}${
      options.error ? html`<span class="error" role="alert">${options.error}</span>` : ''
    }</label
  >`;
export const group = (label, control, options = {}) =>
  html`<div class="field" role="group" aria-label="${label}" ${attr('title', options.tip)}>
    <span aria-hidden="true" title="${options.tip || label}">${label}</span
    >${control}${options.hint ? html`<span class="hint">${options.hint}</span>` : ''}
  </div>`;
/* set: the name of the setter that receives the value on change. live: one that receives every letter. pre: a letter in front of the value.
   unit: a word after it, or a list of units. */
export const input = (set, value, options = {}) => {
  const error = set && errorIn(set, options.arg);
  const id = error && `error-${set}-${options.arg ?? ''}`.replace(/[^\w-]/g, '-');
  const box = html`<input
      class="input${options.mono ? ' mono' : ''}"
      ${attr('type', options.type)}
      ${attr('data-set', set)}
      ${attr('data-live', options.live)}
      ${attr('data-arg', options.arg)}
      ${attr('name', options.name)}
      ${attr('data-exact', options.exact)}
      value="${error ? error.value : (value ?? '')}"
      ${attr('aria-invalid', error && 'true')}
      ${attr('aria-describedby', id)}
      ${attr('placeholder', options.placeholder)}
      ${attr('aria-label', options.label)}
      ${attr('title', options.pre && options.label)}
      ${attr('inputmode', options.number ? 'decimal' : null)}
      ${attr('list', options.list)}
      ${attr('maxlength', options.max)}
      ${attr('required', !!options.required)}
      ${attr('disabled', !!options.disabled)}
      ${attr('data-focus', !!options.focus)}
      ${attr('list', options.choices?.length ? `list-${options.name}` : null)}
      autocomplete="off"
      spellcheck="false"
    />${
      /* Values that are offered, though any other can be typed. */
      options.choices?.length
        ? html`<datalist id="list-${options.name}">
            ${options.choices.map((value) => html`<option value="${value}"></option>`)}
          </datalist>`
        : ''
    }`;
  return html`${
    options.unit || options.pre
      ? html`<span class="unit"
          >${options.pre ? html`<i class="pre" aria-hidden="true">${options.pre}</i>` : ''}${box}${
            options.unit
              ? typeof options.unit === 'string'
                ? html`<i>${options.unit}</i>`
                : options.unit
              : ''
          }</span
        >`
      : box
  }${error ? html`<span class="error" id="${id}" data-key="${id}" role="alert">${error.text}</span>` : ''}`;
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
    ${options.map(
      ([value, text]) =>
        html`<option value="${value ?? ''}" ${attr('selected', String(value ?? '') === String(on ?? ''))}>
          ${text}
        </option>`
    )}
  </select>`;
export const check = (set, text, on, options = {}) =>
  html`<label class="check" ${attr('title', options.tip)}
    ><input
      type="checkbox"
      ${attr('data-set', set)}
      ${attr('data-arg', options.arg)}
      ${attr('name', options.name)}
      ${attr('checked', !!on)}
    /><span>${text}${options.hint ? html`<small>${options.hint}</small>` : ''}</span></label
  >`;
/* One empty state everywhere: what belongs here, first steps drawn as they will look, then buttons. */
export const empty = (title, text, actions, starters, more = '') =>
  html`<div class="begin">
    <h2>${title}</h2>
    <p>${text}</p>
    ${more}${
      starters ? html`<div class="starters">${starters}</div>` : ''
    }${actions ? html`<div class="acts">${actions}</div>` : ''}
  </div>`;
export const starter = (act, arg, picture, name, text) =>
  html`<button type="button" data-act="${act}" data-arg="${arg}">
    <span class="pic" aria-hidden="true">${picture}</span><b>${name}</b><small>${text}</small>
  </button>`;
export { icon };
