/* State Libraries: the states a kind of thing can be in, with a picture for each. */
import { panels } from './panels.js';
import * as edits from '../edit.js';
import { html } from '../html.js';
import { glyph } from '../parts.js';
import { icon, btn } from '../ui.js';
import { show, plural, humanise, listed, slug } from '../format.js';
import { picture, pic, byName, everything } from '../pictures.js';
import { editable, edit, studio } from '../session.js';
import { ask, menu, toast, dialog } from '../layers.js';

export const libsOf = (model) => (model ? edits.librariesOf(model.sim) : {});
export const looksOf = (l) => Object.entries(l?.appearances || {});
export const plain = (ref) => String(ref || '').replace(/^asset:/, '');

/* ---------- State Libraries ---------- */
const statesOf = (model, id) => [
  ...new Set(
    (model.series.get(`${id}\u0000state`)?.points || [])
      .map((point) => point.value)
      .filter((value) => typeof value === 'string' && value)
  )
];
export function libraries(model, libs) {
  if (!model) return html`<div class="work"><p class="soft">Fix the Starting State first.</p></div>`;
  if (!libs.length) {
    const ideas = model.objects
      .map((object) => ({ object, states: statesOf(model, object.id) }))
      .filter((x) => x.states.length > 1)
      .sort(
        (a, b) =>
          (a.object.type === 'equipment' ? 0 : 1) - (b.object.type === 'equipment' ? 0 : 1) ||
          b.states.length - a.states.length
      )
      .slice(0, 4);
    return html`<div class="work">
      <div class="begin">
        <h2>Give every state a picture</h2>
        <p>
          A State Library lists the states a kind of thing can be in, with a picture for each. When a task
          changes the state, the picture in the Physical view changes with it.
        </p>
        ${
          ideas.length
            ? html`<h3>From the states in this project</h3>
                <div class="ideas">
                  ${ideas.map(
                    ({ object, states }) =>
                      html`<button type="button" data-act="library-from" data-arg="${object.id}">
                        <span class="who-line"
                          >${glyph(object)}<b class="cut">${model.nameOf(object.id)}</b></span
                        ><span class="states"
                          >${states
                            .slice(0, 4)
                            .map(
                              (s) =>
                                html`<span class="slot small"
                                  >${icon('image')}<span class="cut">${show(s)}</span></span
                                >`
                            )}</span
                        ><small
                          >${
                            states.length > 4
                              ? `${plural(states.length, 'state')}, four shown here`
                              : plural(states.length, 'state')
                          }</small
                        >
                      </button>`
                  )}
                </div>`
            : ''
        }
        <div class="acts">${btn('add-library', 'Start an empty library', { icon: 'plus', cls: 'line' })}</div>
      </div>
    </div>`;
  }
  return html`<div class="work">${libs.map(([id, l]) => library(model, id, l))}</div>`;
}
function library(model, id, l) {
  const states = Array.isArray(l.states) ? l.states : [];
  const looks = looksOf(l);
  const users = model.objects.filter((object) => object.state_library === id);
  const filled = looks.reduce((a, [, x]) => a + states.filter((s) => x?.[s]).length, 0);
  return html`<section class="library" data-key="${id}" aria-labelledby="lib-${id}">
    <header>
      <h2 id="lib-${id}">${humanise(id)}</h2>
      <p class="soft">
        ${
          users.length
            ? html`Used by
              ${listed(users.slice(0, 3).map((o) => model.nameOf(o.id)))}${users.length > 3 ? ` and ${users.length - 3} more` : ''}`
            : 'Not used by any object yet'
        }
      </p>
      ${btn('library-objects', 'Objects', { icon: 'resource', cls: 'line', arg: id, menu: true })}${btn(
        'library-menu',
        '',
        { icon: 'more', cls: 'icon', label: `More for ${humanise(id)}`, arg: id, menu: true }
      )}
    </header>
    <div class="scroll">
      <table class="matrix">
        <thead>
          <tr>
            <th scope="col">${looks.length ? 'Appearance' : ''}</th>
            ${states.map(
              (state) =>
                html`<th scope="col">
                  <span class="state-head"
                    ><span>${show(state)}</span>${btn('state-menu', '', {
                      icon: 'more',
                      cls: 'icon',
                      label: `More for ${show(state)}`,
                      arg: `${id}|${state}`,
                      menu: true
                    })}</span
                  >
                </th>`
            )}
            <th>${btn('add-state', 'Add state', { icon: 'plus', arg: id })}</th>
          </tr>
        </thead>
        <tbody>
          ${looks.map(
            ([look, appearance]) =>
              html`<tr data-drop="${id}|${look}">
                <th scope="row">
                  <span class="state-head"
                    ><span>${humanise(look)}</span>${btn('look-menu', '', {
                      icon: 'more',
                      cls: 'icon',
                      label: `More for ${humanise(look)}`,
                      arg: `${id}|${look}`,
                      menu: true
                    })}</span
                  >
                </th>
                ${states.map((state) => {
                  const ref = appearance?.[state];
                  const src = ref ? picture(ref) : null;
                  return html`<td>
                    <button
                      type="button"
                      class="slot ${ref ? (src === null ? 'lost' : 'full') : ''}"
                      data-act="fill-slot"
                      data-arg="${id}|${look}|${state}"
                      data-drop="${id}|${look}|${state}"
                      aria-label="${humanise(look)}, ${show(state)}: ${
                        !ref ? 'no picture' : src === null ? `missing image ${ref}` : ref
                      }"
                      ${ref && src === null ? html`data-tip="The image “${plain(ref)}” is missing"` : ''}
                    >
                      ${ref ? pic(ref) : icon('plus')}
                    </button>
                  </td>`;
                })}
                <td></td>
              </tr>`
          )}
        </tbody>
      </table>
    </div>
    <div class="acts">
      ${btn('add-look', looks.length ? 'Add an appearance' : 'Add pictures', {
        icon: 'plus',
        cls: looks.length ? '' : 'line',
        arg: id
      })}${
        looks.length
          ? html`<span class="soft"
              >${filled} of ${looks.length * states.length} pictures chosen. Drop files on a row and Studio
              matches them to states by name.</span
            >`
          : html`<span class="soft"
              >An appearance is one set of pictures, such as Red oven or Small oven.</span
            >`
      }
    </div>
  </section>`;
}
export const onLib = (id, f) => edit((sim) => f(edits.librariesOf(sim)[id], sim), { flash: true });
const join = (sim, id, objects) => {
  const lib = edits.librariesOf(sim)[id];
  const look = Object.keys(lib.appearances || {})[0];
  for (const object of objects) {
    object.state_library = id;
    if (look && !lib.appearances[object.appearance]) object.appearance = look;
    const now = object.properties?.state;
    if (typeof now === 'string' && now && !lib.states.includes(now)) lib.states.push(now);
  }
};
export const setSlot = (lib, look, state, id) =>
  onLib(lib, (l) => {
    const x = (l.appearances[look] ||= {});
    if (id) x[state] = id;
    else delete x[state];
  });

export const split = (arg) => arg.split('|');
const named = async (question, taken) =>
  editable() &&
  ask({
    ...question,
    idOf: slug,
    check: (value) =>
      !slug(value)
        ? 'Use at least one letter or number.'
        : taken.includes(slug(value))
          ? 'That name is already used here.'
          : ''
  }).then((value) => (value ? slug(value) : null));
export const acts = {
  'add-library': async () => {
    const name = await named(
      {
        title: 'New State Library',
        label: 'Name',
        value: '',
        yes: 'Create library',
        hint: 'Name the kind of thing, such as Oven or Order.'
      },
      Object.keys(libsOf(studio.model))
    );
    if (!name) return;
    studio.screen = 'assets';
    studio.assetsTab = 'libraries';
    edit((sim) => edits.addLibrary(sim, name), { flash: true });
  },
  'library-from': (id) => {
    const model = studio.model;
    const states = statesOf(model, id);
    const name = model.nameOf(id);
    studio.assetsTab = 'libraries';
    edit(
      (sim) => {
        const lib = edits.addLibrary(sim, name);
        sim.state_libraries[lib] = {
          states,
          appearances: {
            standard: byName(
              states,
              everything().map((a) => a.id)
            )
          }
        };
        join(sim, lib, [edits.item(sim, 'object', id)]);
      },
      { flash: true }
    );
  },
  'add-state': async (id) => {
    const label = await named(
      {
        title: 'New state',
        label: 'State',
        value: '',
        yes: 'Add state',
        hint: 'Changes refer to it by this name.'
      },
      libsOf(studio.model)[id].states || []
    );
    if (label)
      onLib(id, (l) => {
        (Array.isArray(l.states) ? l.states : (l.states = [])).push(label);
      });
  },
  'add-look': async (id) => {
    const library = libsOf(studio.model)[id];
    const appearances = Object.keys(library.appearances || {}).length
      ? await named(
          { title: 'New appearance', label: 'Name', value: '', yes: 'Add appearance' },
          Object.keys(library.appearances)
        )
      : 'standard';
    if (appearances)
      onLib(id, (x, sim) => {
        (x.appearances ||= {})[appearances] = {};
        for (const o of edits.objectsOf(sim))
          if (o.state_library === id && !o.appearance) o.appearance = appearances;
      });
  },
  'state-menu': (arg, el) => {
    const [id, state] = split(arg);
    const by = edits.usedStates(studio.model, id).get(state);
    const index = libsOf(studio.model)[id].states.indexOf(state);
    menu(el, [
      {
        text: 'Move left',
        icon: 'back',
        disabled: index < 1,
        run: () => onLib(id, (l) => l.states.splice(index - 1, 0, l.states.splice(index, 1)[0]))
      },
      {
        text: 'Move right',
        icon: 'fwd',
        disabled: index >= libsOf(studio.model)[id].states.length - 1,
        run: () => onLib(id, (l) => l.states.splice(index + 1, 0, l.states.splice(index, 1)[0]))
      },
      '-',
      {
        text: by ? `In use by ${by}` : 'Delete the state',
        icon: by ? 'lock' : 'trash',
        disabled: Boolean(by),
        run: () =>
          onLib(id, (l) => {
            l.states.splice(index, 1);
            for (const [, x] of looksOf(l)) delete x[state];
          })
      }
    ]);
  },
  'look-menu': (arg, el) => {
    const [id, look] = split(arg);
    const users = studio.model.objects.filter(
      (object) => object.state_library === id && object.appearance === look
    );
    menu(el, [
      {
        text: 'Rename',
        icon: 'text',
        run: async () => {
          const value = await named(
            { title: 'Rename the appearance', label: 'Name', value: humanise(look) },
            Object.keys(libsOf(studio.model)[id].appearances).filter((key) => key !== look)
          );
          if (value && value !== look)
            onLib(id, (l, sim) => {
              l.appearances = Object.fromEntries(
                looksOf(l).map(([key, x]) => [key === look ? value : key, x])
              );
              for (const object of edits.objectsOf(sim))
                if (object.state_library === id && object.appearance === look) object.appearance = value;
            });
        }
      },
      '-',
      {
        text: users.length ? `In use by ${studio.model.nameOf(users[0].id)}` : 'Delete the appearance',
        icon: users.length ? 'lock' : 'trash',
        disabled: users.length > 0,
        run: () =>
          onLib(id, (l) => {
            delete l.appearances[look];
          })
      }
    ]);
  },
  'library-menu': (id, el) => {
    const users = studio.model.objects.filter((object) => object.state_library === id);
    menu(el, [
      {
        text: 'Rename',
        icon: 'text',
        run: async () => {
          const value = await named(
            { title: 'Rename the State Library', label: 'Name', value: humanise(id) },
            Object.keys(libsOf(studio.model)).filter((key) => key !== id)
          );
          if (value && value !== id)
            edit(
              (sim) => {
                sim.state_libraries = Object.fromEntries(
                  Object.entries(sim.state_libraries).map(([key, l]) => [key === id ? value : key, l])
                );
                for (const o of edits.objectsOf(sim)) if (o.state_library === id) o.state_library = value;
              },
              { flash: true }
            );
        }
      },
      '-',
      {
        text: 'Delete the library',
        icon: 'trash',
        run: () => {
          edit(
            (sim) => {
              delete sim.state_libraries[id];
              if (!Object.keys(sim.state_libraries).length) delete sim.state_libraries;
              for (const object of edits.objectsOf(sim))
                if (object.state_library === id) {
                  delete object.state_library;
                  delete object.appearance;
                }
            },
            { flash: true }
          );
          toast(
            users.length
              ? `Deleted ${humanise(id)}, and removed it from ${plural(users.length, 'object')}.`
              : `Deleted ${humanise(id)}.`,
            { text: 'Undo', run: panels.undo }
          );
        }
      }
    ]);
  },
  'library-objects': (id) => {
    if (!editable()) return;
    const model = studio.model;
    dialog({
      title: `Objects that use ${humanise(id)}`,
      body: html`<div class="choice scroll">
          ${model.objects
            .filter((object) => typeof object.properties?.state === 'string' || object.state_library === id)
            .map(
              (object) =>
                html`<label
                  ><input
                    type="checkbox"
                    name="object"
                    value="${object.id}"
                    ${object.state_library === id ? html`checked` : ''}
                  /><span>${model.nameOf(object.id)}</span
                  ><span class="soft"
                    >${
                      object.state_library && object.state_library !== id
                        ? `uses ${humanise(object.state_library)}`
                        : humanise(object.type)
                    }</span
                  ></label
                >`
            )}
        </div>
        <p>States these objects already have are added to the library.</p>`,
      foot: html`${btn('dismiss', 'Cancel', { cls: 'line' })}${btn(null, 'Save', { cls: 'main', type: 'submit' })}`,
      submit: (f) => {
        const on = new Set(f.getAll('object'));
        edit(
          (sim) => {
            for (const object of edits.objectsOf(sim))
              if (object.state_library === id && !on.has(object.id)) {
                delete object.state_library;
                delete object.appearance;
              }
            join(
              sim,
              id,
              edits.objectsOf(sim).filter((o) => on.has(o.id))
            );
            for (const x of on)
              for (const s of statesOf(model, x))
                if (!edits.librariesOf(sim)[id].states.includes(s)) edits.librariesOf(sim)[id].states.push(s);
          },
          { flash: true }
        );
        return true;
      }
    });
  }
};
