/* The side panels for a display and for the elements on it. */
import { chooseTask, taskField } from './task-picker.js';
import { btn, area, select, field, group, input, check } from '../ui.js';
import { editable, studio, render } from '../session.js';
import * as edits from '../edit.js';
import { humanise, plural } from '../format.js';
import { TYPES, elementMenu } from './displays.js';
import { html } from '../html.js';
import { toast, menu, dialog } from '../layers.js';
import { head, idField, pair, props, refuse, section, setField } from './panel-parts.js';
import { typed } from './object-panel.js';
import { aligner, chosenIds, onDisplay, place } from './display-arrange.js';
import { current, screensOf, boundsOf, nameOf, title, textOf, viewOf } from './display-drawing.js';

const SIZES = [
  ['390x844', 'Phone'],
  ['1024x768', 'Tablet'],
  ['1280x800', 'Laptop'],
  ['1920x1080', 'Desktop or television']
];
const list = (value) => (Array.isArray(value) ? value : []);
const screenName = (s) => s.name || humanise(s.id);
const HOLDERS = /^(window|panel|menu|dialog|table|tabs|accordion|modal|navbar|sidebar|card|list)$/;

export function display(model, s) {
  const display = model.displays.find((display) => display.id === s.id);
  if (!display) return null;
  const viewport = viewOf(display);
  const all = screensOf(display);
  const size = `${viewport.width}x${viewport.height}`;
  const side = (key, label, pre) =>
    input('viewport', viewport[key], { arg: key, number: true, unit: 'px', label, pre });
  return html`${head(nameOf(display), `Display, ${plural(list(display.rectangles).length, 'element')}`)}
    <div class="side-body">
      ${section(
        'display-about',
        'Properties',
        props(
          field('Name', input('name', display.name || '', { live: 'naming', max: 200 })),
          idField(display.id),
          field(
            'Device',
            select(
              'display-size',
              [...SIZES, ...(SIZES.some((x) => x[0] === size) ? [] : [[size, 'Another size']])],
              size
            )
          ),
          pair('Size', side('width', 'Width', 'W'), side('height', 'Height', 'H'))
        )
      )}${section(
        'display-screens',
        'Screens',
        all.length
          ? html`<ul class="props">
                ${all.map(
                  (x) =>
                    html`<li class="with-end">
                      ${input('screen-name', screenName(x), {
                        arg: x.id,
                        label: `Name of ${screenName(x)}`
                      })}${btn('screen-menu', '', {
                        icon: 'more',
                        cls: 'icon',
                        label: `More for ${screenName(x)}`,
                        arg: x.id,
                        menu: true
                      })}
                    </li>`
                )}
              </ul>
              <p class="soft">
                It opens on
                ${screenName(all.find((x) => x.id === display.navigation.initial_screen) || all[0])}.
              </p>`
          : html`<p class="soft">
              A display with one layout needs no screens. Add them when pressing something shows a different
              page.
            </p>`,
        btn('add-screen', 'Add', { cls: 'link' })
      )}
    </div>`;
}
const swatch = (key, text, element, none) => {
  const value = element.properties?.[key];
  const hex = /^#[0-9a-f]{6}$/i.test(value || '') ? value : null;
  const off = value === none;
  return group(
    text,
    html`<div class="swatch">
      <input
        class="input"
        type="color"
        data-set="colour"
        data-arg="${key}"
        value="${hex || '#ffffff'}"
        aria-label="${text}"
      /><span class="soft">${hex ? hex : off ? 'None' : value || 'Automatic'}</span
      >${value ? btn('colour-off', '', { icon: 'x', cls: 'icon', label: `Clear ${text.toLowerCase()}`, arg: key }) : ''}
    </div>`
  );
};
export function element(model, selection) {
  const display = current();
  const ids = chosenIds();
  if (!display) return null;
  if (ids.length > 1)
    return html`${head(plural(ids.length, 'element'), `On ${nameOf(display)}`)}
      <div class="side-body">
        <div class="sec">${aligner()}</div>
        <div class="sec">
          <h3>Space out</h3>
          <div class="acts">
            ${btn('align', 'Across', { cls: 'line', arg: 'across', disabled: ids.length < 3 })}${btn(
              'align',
              'Down',
              { cls: 'line', arg: 'down', disabled: ids.length < 3 }
            )}
          </div>
        </div>
      </div>`;
  const element = list(display.rectangles).find((element) => element.id === selection.id);
  if (!element) return null;
  const box = boundsOf(element);
  const properties = element.properties || {};
  const state = element.state || {};
  const kind = element.content?.type || 'text';
  const screens = screensOf(display);
  const on = screens.filter((x) => list(x.elements).includes(element.id));
  const leads = list(display.navigation?.transitions).filter((t) => t.trigger_element === element.id);
  const inner = new Set([element.id]);
  for (let grew = true; grew;) {
    grew = false;
    for (const element of display.rectangles)
      if (inner.has(element.parent_id) && !inner.has(element.id)) {
        inner.add(element.id);
        grew = true;
      }
  }
  const side = (key, label, pre) =>
    input('bounds', Math.round(box[key] * 100) / 100, { arg: key, number: true, label, pre });
  const images = studio.assets.filter((asset) => asset.mimeType.startsWith('image/'));
  const at = textOf(element);
  const holders = display.rectangles.filter(
    (other) => !inner.has(other.id) && (HOLDERS.test(other.type) || other.id === element.parent_id)
  );
  return html`${head(title(element), `${humanise(element.type)} on ${nameOf(display)}`)}
    <div class="side-body">
      ${section(
        'element-about',
        'Properties',
        props(
          html`${field(
            'Element',
            select(
              'element-type',
              [
                ...TYPES.map((t) => [t, humanise(t)]),
                ...(TYPES.includes(element.type) ? [] : [[element.type, humanise(element.type)]])
              ],
              element.type
            )
          )}${field(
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
          ${
            kind === 'image'
              ? html`${field(
                  'Image',
                  select(
                    'element-put',
                    [
                      ['', images.length ? 'Choose an image' : 'No images yet'],
                      ...images.map((a) => [`asset:${a.id}`, a.name || a.id]),
                      ...(at && !images.some((a) => `asset:${a.id}` === at)
                        ? [[at, at.replace(/^asset:/, '')]]
                        : [])
                    ],
                    at,
                    { arg: 'content.value' }
                  ),
                  { hint: images.length ? '' : 'Upload images in Assets, or type a web address.' }
                )}
                ${field(
                  'Web address',
                  input('element-put', /^https?:/.test(at) ? at : '', {
                    arg: 'content.value',
                    placeholder: 'https://'
                  })
                )}${field(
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
                    properties.layout || 'contain',
                    { arg: 'properties.layout' }
                  )
                )}`
              : kind === 'text'
                ? html`${field(
                    'Text',
                    area('element-put', at, {
                      arg: 'content.value',
                      rows: /list|menu|accordion|table|tabs/.test(element.type) ? 4 : 2
                    }),
                    {
                      hint: {
                        list: 'One line for each item.',
                        menu: 'One line for each item.',
                        accordion: 'One line for each heading.',
                        tabs: 'Separate the tabs with commas.',
                        table: 'Separate the column names with | signs.'
                      }[element.type]
                    }
                  )}${group(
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
                            aria-pressed="${String((element.content?.alignment || 'left') === id)}"
                          >
                            ${text}
                          </button>`
                      )}
                    </div>`
                  )}`
                : ''
          }`,
          idField(element.id)
        )
      )}${section(
        'element-box',
        'Layout',
        props(
          pair('Position', side('x', 'From the left', 'X'), side('y', 'From the top', 'Y')),
          pair('Size', side('width', 'Width', 'W'), side('height', 'Height', 'H')),
          group('Align', aligner()),
          field(
            'Inside',
            select(
              'element-put',
              [['', 'The display itself'], ...holders.map((x) => [x.id, title(x)])],
              element.parent_id || '',
              { arg: 'parent_id' }
            ),
            { tip: 'It moves with what it is inside.' }
          ),
          group(
            'Order',
            html`<div class="two">
              ${btn('stack', 'To front', { cls: 'line', arg: 'front' })}${btn('stack', 'To back', {
                cls: 'line',
                arg: 'back'
              })}
            </div>`
          )
        )
      )}${section(
        'element-colours',
        'Colours',
        props(
          swatch('background', 'Fill', element, 'transparent'),
          swatch('border', 'Outline', element, 'none'),
          swatch('text_color', 'Text', element)
        )
      )}${section(
        'element-state',
        'State',
        props(html`
          ${check(
            'element-shown',
            'Shown when the run starts',
            properties.visible !== false && state.visible !== false
          )}${check('element-flag', 'Can be pressed', properties.clickable === true, {
            arg: 'properties.clickable'
          })}${check('element-flag', 'Turned on', state.enabled !== false, {
            arg: 'state.enabled',
            tip: 'When off, it is greyed out.'
          })}${check('element-flag', 'Selected', state.selected === true, { arg: 'state.selected' })}
          ${field('Value', input('element-value', state.value ?? ''))}${field(
            'Entry is',
            select(
              'element-put',
              [
                ['valid', 'Valid'],
                ['warning', 'Doubtful'],
                ['invalid', 'Not valid']
              ],
              state.validation_state || 'valid',
              { arg: 'state.validation_state' }
            )
          )}
        `)
      )}
      ${
        screens.length
          ? section(
              'element-screens',
              'Screens',
              props(
                group(
                  'Appears on',
                  html`<div class="checks">
                    ${screens.map((x) => check('on-screen', screenName(x), on.includes(x), { arg: x.id }))}
                  </div>`
                ),
                on.map((screen) => {
                  const lead = leads.find((candidate) => candidate.from === screen.id);
                  return field(
                    on.length > 1 ? `${screenName(screen)}, opens` : 'Opens',
                    select(
                      'leads-to',
                      [
                        ['', 'Nothing'],
                        ...screens
                          .filter((other) => other !== screen)
                          .map((other) => [other.id, screenName(other)])
                      ],
                      lead?.to || '',
                      { arg: screen.id }
                    ),
                    { tip: 'The screen that pressing it opens.' }
                  );
                })
              )
            )
          : ''
      }${section(
        'element-acts',
        'Interactions',
        list(element.interactions).length
          ? html`<ul class="list">
              ${element.interactions.map(
                (x, index) =>
                  html`<li class="with-end">
                    <span>${describe(model, display, x)}</span>${btn('drop-interaction', '', {
                      icon: 'x',
                      cls: 'icon',
                      label: 'Remove this interaction',
                      arg: index
                    })}
                  </li>`
              )}
            </ul>`
          : html`<p class="soft">Nothing else happens when someone uses it.</p>`,
        btn('add-interaction', 'Add', { cls: 'link' })
      )}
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
const describe = (model, display, lead) => {
  const to = screensOf(display).find((s) => s.id === lead.target);
  const el = list(display.rectangles).find((element) => element.id === lead.target);
  const task = model.taskById.get(lead.task_id);
  const what = to ? screenName(to) : el ? title(el) : task ? task.name : lead.target || '';
  return `${wordFor(WHEN, lead.trigger)}: ${wordFor(DOES, lead.action).toLowerCase()}${what ? `, ${what}` : ''}`;
};
function newInteraction() {
  if (!editable()) return;
  const model = studio.model;
  const display = current();
  const targets = [
    ...screensOf(display).map((s) => [s.id, `Screen: ${screenName(s)}`]),
    ...list(display.rectangles).map((element) => [element.id, title(element)])
  ];
  dialog({
    title: 'New interaction',
    body: html`<div class="two">
        ${field('When', select(null, WHEN, 'click', { name: 'trigger' }))}${field(
          'What happens',
          select(null, DOES, 'navigate', { name: 'action' })
        )}
      </div>
      <div class="two">
        ${field(
          'To what',
          select(null, [['', 'Nothing in particular'], ...targets], '', { name: 'target' })
        )}${field('Task it belongs to', taskField(model, 'task', null, 'None'))}
      </div>`,
    foot: html`${btn('dismiss', 'Cancel', { cls: 'line' })}${btn(null, 'Add interaction', { cls: 'main', type: 'submit' })}`,
    on: {
      'choose-task': chooseTask({ tasks: () => model.tasks.filter((task) => !task.made), none: 'None' })
    },
    submit: (form) => {
      onThis((element) => {
        (Array.isArray(element.interactions) ? element.interactions : (element.interactions = [])).push({
          trigger: form.get('trigger'),
          action: form.get('action'),
          target: form.get('target'),
          task_id: form.get('task') || null
        });
      });
      return true;
    }
  });
}
const onThis = (f) =>
  onDisplay((display) =>
    f(
      display.rectangles.find((element) => element.id === studio.selection.id),
      display
    )
  );
const put = (path, value) => onThis((element) => edits.setAt(element, path, value));
const screenAct = (id, change) =>
  onDisplay((display) => {
    const nav = display.navigation;
    const i = nav.screens.findIndex((s) => s.id === id);
    change(nav, i, display);
  });
export const acts = {
  'screen-menu': (id, el) => {
    const display = current();
    const all = screensOf(display);
    const index = all.findIndex((s) => s.id === id);
    menu(el, [
      {
        text: 'Show it',
        icon: 'eye',
        run: () => {
          studio.displayScreen = id;
          render();
        }
      },
      {
        text: 'Open the display on this screen',
        icon: 'display',
        disabled: (display.navigation.initial_screen || all[0].id) === id,
        run: () =>
          screenAct(id, (nav) => {
            nav.initial_screen = id;
          })
      },
      index > 0 && {
        text: 'Move up',
        icon: 'up',
        run: () => screenAct(id, (nav) => nav.screens.splice(index - 1, 0, nav.screens.splice(index, 1)[0]))
      },
      '-',
      {
        text: 'Delete the screen',
        icon: 'trash',
        run: () => {
          studio.displayScreen = '';
          screenAct(id, (nav) => {
            nav.screens.splice(index, 1);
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
  'colour-off': (key) =>
    onThis((element) => {
      const none = { background: 'transparent', border: 'none' }[key];
      edits.setAt(element, ['properties', key], none && element.properties[key] !== none ? none : undefined);
    }),
  'text-align': (value) => put('content.alignment', value),
  stack: (to) => elementMenu()[to === 'front' ? 2 : 3].run(),
  'add-interaction': newInteraction,
  'drop-interaction': (i) =>
    onThis((element) => {
      element.interactions.splice(+i, 1);
    })
};
export const sets = {
  'display-size': (value) => {
    const [width, height] = value.split('x').map(Number);
    setField('viewport', { ...current().viewport, width, height });
  },
  viewport: (value, el) =>
    +value >= 100
      ? setField(['viewport', el.dataset.arg], Math.round(+value))
      : refuse('A display is at least 100 pixels each way.'),
  'screen-name': (value, el) =>
    value.trim()
      ? screenAct(el.dataset.arg, (nav, i) => {
          nav.screens[i].name = value.trim();
        })
      : refuse('It needs a name.'),
  'element-type': (value) => put('type', value),
  'element-put': (value, el) =>
    el.dataset.arg === 'parent_id'
      ? onThis((element) => {
          element.parent_id = value || null;
        })
      : el.dataset.arg === 'content.value'
        ? onThis((element) => {
            (element.content ||= { type: 'text' }).value = value;
          })
        : put(el.dataset.arg, value),
  'element-flag': (yes, el) => put(el.dataset.arg, yes),
  'element-shown': (yes) =>
    onThis((element) => {
      edits.setAt(element, 'properties.visible', yes);
      if (element.state) element.state.visible = yes;
    }),
  'element-value': (value) =>
    onThis((element) => {
      (element.state ||= {}).value = value === '' ? null : (typed(value, element.state.value) ?? null);
    }),
  colour: (value, el) => put(['properties', el.dataset.arg], value),
  bounds: (value, el) => {
    const side = el.dataset.arg;
    const number = Number(value);
    if (value.trim() === '' || !Number.isFinite(number) || (/width|height/.test(side) && number < 1))
      return refuse('Enter a number of pixels.');
    onDisplay((display) => {
      const element = display.rectangles.find((element) => element.id === studio.selection.id);
      place(display, [[element.id, { ...boundsOf(element), [side]: number }]]);
    });
  },
  'on-screen': (yes, el) =>
    screenAct(el.dataset.arg, (nav, i) => {
      const s = nav.screens[i];
      const have = list(s.elements).filter((x) => x !== studio.selection.id);
      s.elements = yes ? [...have, studio.selection.id] : have;
    }),
  'leads-to': (to, el) =>
    onThis((element, display) => {
      const from = el.dataset.arg;
      const nav = display.navigation;
      const had = list(nav.transitions).find((t) => t.trigger_element === element.id && t.from === from);
      if (had && to) had.to = to;
      else
        nav.transitions = [
          ...list(nav.transitions).filter((t) => t !== had),
          ...(to ? [{ from, to, trigger_element: element.id }] : [])
        ];
      if (to) edits.setAt(element, 'properties.clickable', true);
    })
};
