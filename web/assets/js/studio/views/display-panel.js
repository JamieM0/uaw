/* The side panels for a display and for the elements on it. */
import { html, btn, area, select, field, group, input, check, toast, menu, dialog } from '../ui.js';
import { S, render } from '../session.js';
import * as E from '../edit.js';
import { humanise, plural } from '../format.js';
import { head, idField, set, typed } from './inspector.js';
import {
  TYPES,
  aligner,
  boundsOf,
  chosenIds,
  current,
  elementMenu,
  nameOf,
  onDisplay,
  place,
  screensOf,
  title,
  textOf,
  viewOf
} from './displays.js';

const SIZES = [
  ['390x844', 'Phone'],
  ['1024x768', 'Tablet'],
  ['1280x800', 'Laptop'],
  ['1920x1080', 'Desktop or television']
];
const list = (v) => (Array.isArray(v) ? v : []);
const screenName = (s) => s.name || humanise(s.id);
const HOLDERS = /^(window|panel|menu|dialog|table|tabs|accordion|modal|navbar|sidebar|card|list)$/;

export function display(m, s) {
  const d = m.displays.find((x) => x.id === s.id);
  if (!d) return null;
  const v = viewOf(d);
  const all = screensOf(d);
  const size = `${v.width}x${v.height}`;
  return html`${head(nameOf(d), `Display, ${plural(list(d.rectangles).length, 'element')}`)}
    <div class="side-body">
      <div class="sec form">
        ${field('Name', input('name', d.name || '', { max: 200 }))}${field('Size', select('display-size', [...SIZES, ...(SIZES.some((x) => x[0] === size) ? [] : [[size, 'Another size']])], size))}
        <div class="two">
          ${field('Width', input('viewport', v.width, { arg: 'width', number: true, unit: 'px' }))}${field('Height', input('viewport', v.height, { arg: 'height', number: true, unit: 'px' }))}
        </div>
      </div>
      <div class="sec">
        <h3>Screens${btn('add-screen', 'Add', { cls: 'link' })}</h3>
        ${
          all.length
            ? html`<ul class="form">
                  ${all.map((x) => html`<li class="with-end">${input('screen-name', screenName(x), { arg: x.id, label: `Name of ${screenName(x)}` })}${btn('screen-menu', '', { icon: 'more', cls: 'icon', label: `More for ${screenName(x)}`, arg: x.id, menu: true })}</li>`)}
                </ul>
                <p class="soft">
                  It opens on ${screenName(all.find((x) => x.id === d.navigation.initial_screen) || all[0])}.
                </p>`
            : html`<p class="soft">
                A display with one layout needs no screens. Add them when pressing something shows a different
                page.
              </p>`
        }
      </div>
      <div class="sec form">${idField(d.id)}</div>
    </div>`;
}
const swatch = (k, text, e, none) => {
  const v = e.properties?.[k];
  const hex = /^#[0-9a-f]{6}$/i.test(v || '') ? v : null;
  const off = v === none;
  return group(
    text,
    html`<div class="swatch">
      <input
        class="input"
        type="color"
        data-set="colour"
        data-arg="${k}"
        value="${hex || '#ffffff'}"
        aria-label="${text}"
      /><span class="soft">${hex ? hex : off ? 'None' : v || 'Automatic'}</span
      >${v ? btn('colour-off', '', { icon: 'x', cls: 'icon', label: `Clear ${text.toLowerCase()}`, arg: k }) : ''}
    </div>`
  );
};
export function element(m, s) {
  const d = current();
  const ids = chosenIds();
  if (!d) return null;
  if (ids.length > 1)
    return html`${head(plural(ids.length, 'element'), `On ${nameOf(d)}`)}
      <div class="side-body">
        <div class="sec">${aligner()}</div>
        <div class="sec">
          <h3>Space out</h3>
          <div class="acts">
            ${btn('align', 'Across', { cls: 'line', arg: 'across', disabled: ids.length < 3 })}${btn('align', 'Down', { cls: 'line', arg: 'down', disabled: ids.length < 3 })}
          </div>
        </div>
      </div>`;
  const e = list(d.rectangles).find((x) => x.id === s.id);
  if (!e) return null;
  const b = boundsOf(e);
  const p = e.properties || {};
  const st = e.state || {};
  const kind = e.content?.type || 'text';
  const screens = screensOf(d);
  const on = screens.filter((x) => list(x.elements).includes(e.id));
  const leads = list(d.navigation?.transitions).filter((t) => t.trigger_element === e.id);
  const inner = new Set([e.id]);
  for (let grew = true; grew;) {
    grew = false;
    for (const x of d.rectangles)
      if (inner.has(x.parent_id) && !inner.has(x.id)) {
        inner.add(x.id);
        grew = true;
      }
  }
  const n = (k, text) => field(text, input('bounds', Math.round(b[k] * 100) / 100, { arg: k, number: true }));
  const images = S.assets.filter((a) => a.mimeType.startsWith('image/'));
  const at = textOf(e);
  const holders = d.rectangles.filter(
    (x) => !inner.has(x.id) && (HOLDERS.test(x.type) || x.id === e.parent_id)
  );
  return html`${head(title(e), `${humanise(e.type)} on ${nameOf(d)}`)}
    <div class="side-body">
      <div class="sec form">
        <div class="two">
          ${field('Element', select('element-type', [...TYPES.map((t) => [t, humanise(t)]), ...(TYPES.includes(e.type) ? [] : [[e.type, humanise(e.type)]])], e.type))}${field(
            'Shows',
            select(
              'element-put',
              [
                ['text', 'Text'],
                ['image', 'An image'],
                ['icon', 'An icon']
              ],
              kind,
              { arg: 'content.type' }
            )
          )}
        </div>
        ${
          kind === 'image'
            ? html`${field('Image', select('element-put', [['', images.length ? 'Choose an image' : 'No images yet'], ...images.map((a) => [`asset:${a.id}`, a.name || a.id]), ...(at && !images.some((a) => `asset:${a.id}` === at) ? [[at, at.replace(/^asset:/, '')]] : [])], at, { arg: 'content.value' }), { hint: images.length ? '' : 'Upload images in Assets, or type a web address below.' })}
                <div class="two">
                  ${field('Web address', input('element-put', /^https?:/.test(at) ? at : '', { arg: 'content.value', placeholder: 'https://' }))}${field(
                    'Fit',
                    select(
                      'element-put',
                      [
                        ['contain', 'Whole image'],
                        ['cover', 'Fill the box'],
                        ['stretch', 'Stretch'],
                        ['none', 'Actual size'],
                        ['center', 'Centred']
                      ],
                      p.layout || 'contain',
                      { arg: 'properties.layout' }
                    )
                  )}
                </div>`
            : kind === 'text'
              ? html`${field('Text', area('element-put', at, { arg: 'content.value', rows: /list|menu|accordion|table|tabs/.test(e.type) ? 4 : 2 }), { hint: { list: 'One line for each item.', menu: 'One line for each item.', accordion: 'One line for each heading.', tabs: 'Separate the tabs with commas.', table: 'Separate the column names with | signs.' }[e.type] })}${group(
                  'Text position',
                  html`<div class="pick wide" role="group" aria-label="Text position">
                    ${[
                      ['left', 'Left'],
                      ['center', 'Centre'],
                      ['right', 'Right']
                    ].map(
                      ([id, text]) =>
                        html`<button
                          type="button"
                          data-act="text-align"
                          data-arg="${id}"
                          aria-pressed="${String((e.content?.alignment || 'left') === id)}"
                        >
                          ${text}
                        </button>`
                    )}
                  </div>`
                )}`
              : ''
        }
      </div>
      <div class="sec form">
        <div class="four">
          ${n('x', 'Left')}${n('y', 'Top')}${n('width', 'Width')}${n('height', 'Height')}
        </div>
        ${aligner()}
      </div>
      <div class="sec form">
        ${swatch('background', 'Fill', e, 'transparent')}${swatch('border', 'Outline', e, 'none')}${swatch('text_color', 'Text colour', e)}
      </div>
      <div class="sec form">
        ${check('element-shown', 'Shown when the run starts', p.visible !== false && st.visible !== false)}${check('element-flag', 'Can be pressed', p.clickable === true, { arg: 'properties.clickable' })}${check('element-flag', 'Turned on', st.enabled !== false, { arg: 'state.enabled', hint: 'When off, it is greyed out.' })}${check('element-flag', 'Selected', st.selected === true, { arg: 'state.selected' })}
        <div class="two">
          ${field('Value', input('element-value', st.value ?? ''))}${field(
            'Entry is',
            select(
              'element-put',
              [
                ['valid', 'Valid'],
                ['warning', 'Doubtful'],
                ['invalid', 'Not valid']
              ],
              st.validation_state || 'valid',
              { arg: 'state.validation_state' }
            )
          )}
        </div>
      </div>
      ${
        screens.length
          ? html`<div class="sec form">
              ${group('Appears on', html`${screens.map((x) => check('on-screen', screenName(x), on.includes(x), { arg: x.id }))}`)}${on.map(
                (x) => {
                  const t = leads.find((q) => q.from === x.id);
                  return field(
                    on.length > 1 ? `Pressing it on ${screenName(x)} opens` : 'Pressing it opens',
                    select(
                      'leads-to',
                      [['', 'Nothing'], ...screens.filter((q) => q !== x).map((q) => [q.id, screenName(q)])],
                      t?.to || '',
                      { arg: x.id }
                    )
                  );
                }
              )}
            </div>`
          : ''
      }
      <div class="sec">
        <h3>Interactions${btn('add-interaction', 'Add', { cls: 'link' })}</h3>
        ${
          list(e.interactions).length
            ? html`<ul class="list">
                ${e.interactions.map((x, i) => html`<li class="with-end"><span>${describe(m, d, x)}</span>${btn('drop-interaction', '', { icon: 'x', cls: 'icon', label: 'Remove this interaction', arg: i })}</li>`)}
              </ul>`
            : html`<p class="soft">Nothing else happens when someone uses it.</p>`
        }
      </div>
      <div class="sec form">
        ${field('Inside', select('element-put', [['', 'The display itself'], ...holders.map((x) => [x.id, title(x)])], e.parent_id || '', { arg: 'parent_id' }), { hint: 'It moves with what it is inside.' })}
        <div class="acts">
          ${btn('stack', 'Bring to front', { cls: 'line', arg: 'front' })}${btn('stack', 'Send to back', { cls: 'line', arg: 'back' })}
        </div>
        ${idField(e.id)}
      </div>
    </div>`;
}
const WHEN = [
  ['click', 'When pressed'],
  ['hover', 'When pointed at'],
  ['focus', 'When it gets focus']
];
const DOES = [
  ['navigate', 'Go to a screen'],
  ['show_tooltip', 'Show a tip'],
  ['update_value', 'Change a value'],
  ['toggle_visibility', 'Show or hide'],
  ['start_task', 'Start a task']
];
const wordFor = (l, id) => l.find((x) => x[0] === id)?.[1] || humanise(id || '');
const describe = (m, d, x) => {
  const to = screensOf(d).find((s) => s.id === x.target);
  const el = list(d.rectangles).find((e) => e.id === x.target);
  const task = m.taskById.get(x.task_id);
  const what = to ? screenName(to) : el ? title(el) : task ? task.name : x.target || '';
  return `${wordFor(WHEN, x.trigger)}: ${wordFor(DOES, x.action).toLowerCase()}${what ? `, ${what}` : ''}`;
};
function newInteraction() {
  const m = S.m;
  const d = current();
  const targets = [
    ...screensOf(d).map((s) => [s.id, `Screen: ${screenName(s)}`]),
    ...list(d.rectangles).map((e) => [e.id, title(e)])
  ];
  dialog({
    title: 'New interaction',
    body: html`<div class="two">
        ${field('When', select(null, WHEN, 'click', { name: 'trigger' }))}${field('What happens', select(null, DOES, 'navigate', { name: 'action' }))}
      </div>
      <div class="two">
        ${field('To what', select(null, [['', 'Nothing in particular'], ...targets], '', { name: 'target' }))}${field('Task it belongs to', select(null, [['', 'None'], ...m.tasks.filter((t) => !t.made).map((t) => [t.id, t.name])], '', { name: 'task' }))}
      </div>`,
    foot: html`${btn('dismiss', 'Cancel', { cls: 'line' })}${btn(null, 'Add interaction', { cls: 'main', type: 'submit' })}`,
    submit: (f) => {
      onThis((e) => {
        (Array.isArray(e.interactions) ? e.interactions : (e.interactions = [])).push({
          trigger: f.get('trigger'),
          action: f.get('action'),
          target: f.get('target'),
          task_id: f.get('task') || null
        });
      });
      return true;
    }
  });
}
const onThis = (f) =>
  onDisplay((d) =>
    f(
      d.rectangles.find((e) => e.id === S.sel.id),
      d
    )
  );
const put = (path, v) => onThis((e) => E.put(e, path, v));
const refuse = (text) => {
  toast(text);
  render();
};
const screenAct = (id, f) =>
  onDisplay((d) => {
    const nav = d.navigation;
    const i = nav.screens.findIndex((s) => s.id === id);
    f(nav, i, d);
  });
export const acts = {
  'screen-menu': (id, e) => {
    const d = current();
    const all = screensOf(d);
    const i = all.findIndex((s) => s.id === id);
    menu(e, [
      {
        text: 'Show it',
        icon: 'eye',
        run: () => {
          S.displayScreen = id;
          render();
        }
      },
      {
        text: 'Open the display on this screen',
        icon: 'display',
        disabled: (d.navigation.initial_screen || all[0].id) === id,
        run: () =>
          screenAct(id, (nav) => {
            nav.initial_screen = id;
          })
      },
      i > 0 && {
        text: 'Move up',
        icon: 'up',
        run: () => screenAct(id, (nav) => nav.screens.splice(i - 1, 0, nav.screens.splice(i, 1)[0]))
      },
      '-',
      {
        text: 'Delete the screen',
        icon: 'trash',
        run: () => {
          S.displayScreen = '';
          screenAct(id, (nav) => {
            nav.screens.splice(i, 1);
            if (Array.isArray(nav.transitions))
              nav.transitions = nav.transitions.filter((t) => t.from !== id && t.to !== id);
            if (nav.initial_screen === id) {
              if (nav.screens.length) nav.initial_screen = nav.screens[0].id;
              else delete nav.initial_screen;
            }
          });
          toast('Screen deleted. Its elements are still under Every element.');
        }
      }
    ]);
  },
  'colour-off': (k) =>
    onThis((e) => {
      const none = { background: 'transparent', border: 'none' }[k];
      E.put(e, ['properties', k], none && e.properties[k] !== none ? none : undefined);
    }),
  'text-align': (v) => put('content.alignment', v),
  stack: (to) => elementMenu()[to === 'front' ? 2 : 3].run(),
  'add-interaction': newInteraction,
  'drop-interaction': (i) =>
    onThis((e) => {
      e.interactions.splice(+i, 1);
    })
};
export const sets = {
  'display-size': (v) => {
    const [width, height] = v.split('x').map(Number);
    set('viewport', { ...current().viewport, width, height });
  },
  viewport: (v, el) =>
    +v >= 100
      ? set(['viewport', el.dataset.arg], Math.round(+v))
      : refuse('A display is at least 100 pixels each way.'),
  'screen-name': (v, el) =>
    v.trim()
      ? screenAct(el.dataset.arg, (nav, i) => {
          nav.screens[i].name = v.trim();
        })
      : refuse('It needs a name.'),
  'element-type': (v) => put('type', v),
  'element-put': (v, el) =>
    el.dataset.arg === 'parent_id'
      ? onThis((e) => {
          e.parent_id = v || null;
        })
      : el.dataset.arg === 'content.value'
        ? onThis((e) => {
            (e.content ||= { type: 'text' }).value = v;
          })
        : put(el.dataset.arg, v),
  'element-flag': (yes, el) => put(el.dataset.arg, yes),
  'element-shown': (yes) =>
    onThis((e) => {
      E.put(e, 'properties.visible', yes);
      if (e.state) e.state.visible = yes;
    }),
  'element-value': (v) =>
    onThis((e) => {
      (e.state ||= {}).value = v === '' ? null : (typed(v, e.state.value) ?? null);
    }),
  colour: (v, el) => put(['properties', el.dataset.arg], v),
  bounds: (v, el) => {
    const k = el.dataset.arg;
    const x = Number(v);
    if (v.trim() === '' || !Number.isFinite(x) || (/width|height/.test(k) && x < 1))
      return refuse('Enter a number of pixels.');
    onDisplay((d) => {
      const e = d.rectangles.find((q) => q.id === S.sel.id);
      place(d, [[e.id, { ...boundsOf(e), [k]: x }]]);
    });
  },
  'on-screen': (yes, el) =>
    screenAct(el.dataset.arg, (nav, i) => {
      const s = nav.screens[i];
      const have = list(s.elements).filter((x) => x !== S.sel.id);
      s.elements = yes ? [...have, S.sel.id] : have;
    }),
  'leads-to': (to, el) =>
    onThis((e, d) => {
      const from = el.dataset.arg;
      const nav = d.navigation;
      const had = list(nav.transitions).find((t) => t.trigger_element === e.id && t.from === from);
      if (had && to) had.to = to;
      else
        nav.transitions = [
          ...list(nav.transitions).filter((t) => t !== had),
          ...(to ? [{ from, to, trigger_element: e.id }] : [])
        ];
      if (to) E.put(e, 'properties.clickable', true);
    })
};
