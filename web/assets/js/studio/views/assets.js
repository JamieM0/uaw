/* Assets: the project's images, and the State Libraries that give each state of an object its picture. */
import { html, btn, icon, tabs, count, menu, dialog, confirm, ask, toast, patch, $ } from '../ui.js';
import { S, edit, render, store, refreshAssets } from '../session.js';
import { glyph } from '../parts.js';
import { drop as forget, onReady, picture } from '../pictures.js';
import { embeddedAssets } from '../transfer.js';
import * as E from '../edit.js';
import { ago, bytes, humanise, listed, plural, show, slug, unique } from '../format.js';

const PAGE = 60;
const MOST = 25 * 1048576;
let tab = 'images';
let shown = PAGE;
let picked = '';
let busy = 0;
let sizes = new Map();
export const reset = () => {
  shown = PAGE;
  picked = '';
  sizes = new Map();
};
const libsOf = (m) => (m ? E.librariesOf(m.sim) : {});
const looksOf = (l) => Object.entries(l?.appearances || {});
const plain = (ref) => String(ref || '').replace(/^asset:/, '');
const everything = () => {
  const own = S.assets.filter((a) => a.mimeType.startsWith('image/'));
  const have = new Set(own.map((a) => a.id));
  return [
    ...own,
    ...(S.m
      ? embeddedAssets(S.m.doc)
          .filter((a) => !have.has(a.id))
          .map((a) => ({ id: a.id, name: a.name || a.id, mimeType: a.mimeType || '', inside: true }))
      : [])
  ];
};
/* Everywhere a picture is used: [what, id of the image, where to go]. */
function uses(m) {
  const out = [];
  if (!m) return out;
  for (const [id, l] of Object.entries(libsOf(m)))
    for (const [look, states] of looksOf(l))
      for (const [state, ref] of Object.entries(states || {}))
        if (ref)
          out.push({
            id: plain(ref),
            text: `${humanise(id)}, ${show(state)}`,
            act: 'asset-tab',
            arg: 'libraries',
            icon: 'states'
          });
  for (const d of m.displays)
    for (const e of d.rectangles || [])
      if (String(e?.content?.value).startsWith('asset:'))
        out.push({
          id: plain(e.content.value),
          text: `${d.name || humanise(d.id)}, ${humanise(e.id)}`,
          act: 'select-element',
          arg: e.id,
          icon: 'display'
        });
  return out;
}
const pic = (ref) => {
  const src = picture(ref);
  return src
    ? html`<img src="${src}" alt="" loading="lazy" draggable="false" />`
    : src === ''
      ? html`<span class="sr">Loading</span>`
      : icon('problem');
};

export function assets() {
  const m = S.m;
  const all = everything();
  const libs = Object.entries(libsOf(m));
  const readOnly = !m;
  return html`<div class="bar">
      ${tabs(
        'Assets views',
        [
          ['images', 'Images', count(all.length)],
          ['libraries', 'State Libraries', count(libs.length)]
        ],
        tab,
        'asset-tab'
      )}
      <div class="tools">
        ${tab === 'images' ? html`${all.length > 8 ? html`<label class="search">${icon('search')}<input class="input" type="search" data-live="find" data-arg="assets" value="${S.find.assets}" placeholder="Find an image" aria-label="Find an image" autocomplete="off" /></label>` : ''}${btn('upload', busy ? 'Adding…' : 'Upload images', { icon: 'upload', cls: 'line', disabled: busy > 0 })}` : btn('add-library', 'New State Library', { icon: 'plus', cls: 'line', disabled: readOnly })}
      </div>
    </div>
    ${tab === 'images' ? images(m, all) : libraries(m, libs)}`;
}
function images(m, all) {
  const used = uses(m);
  const have = new Set(all.map((a) => a.id));
  const lost = [...new Map(used.filter((u) => !have.has(u.id)).map((u) => [u.id, u])).values()];
  if (!all.length && !lost.length)
    return html`<div class="assets solo" data-drop="images">
      <div class="begin">
        <h2>Pictures of the real thing</h2>
        <p>
          Add photos or drawings of your equipment, products and places. Put them on a display, or give each
          state of an object its own picture, so the Physical view shows what it looks like at any moment.
        </p>
        <button type="button" class="dropzone" data-act="upload">
          ${icon('image')}<b>Drop images here, or choose them</b
          ><small>PNG, JPEG, SVG, WebP or GIF, up to 25 MB each</small>
        </button>
      </div>
    </div>`;
  const q = S.find.assets.trim().toLowerCase();
  const found = all.filter((a) => !q || `${a.name} ${a.id}`.toLowerCase().includes(q));
  const on = all.find((a) => a.id === picked);
  return html`<div class="assets ${on ? '' : 'solo'}" data-drop="images">
    <div>
      ${
        lost.length && !q
          ? html`<div class="banner bad">
              ${icon('problem')}
              <p>
                ${plural(lost.length, 'image')} used in this project ${lost.length === 1 ? 'is' : 'are'}
                missing: ${listed(lost.slice(0, 4).map((u) => u.id))}${lost.length > 4 ? ' and others' : ''}.
                Upload ${lost.length === 1 ? 'a file' : 'files'} with
                ${lost.length === 1 ? 'that name' : 'those names'} to put ${lost.length === 1 ? 'it' : 'them'}
                back.
              </p>
            </div>`
          : ''
      }
      ${
        found.length
          ? html`<div class="gallery">
                ${found.slice(0, shown).map((a) => html`<button type="button" class="asset" data-key="${a.id}" data-act="pick-asset" data-arg="${a.id}" aria-pressed="${String(a.id === picked)}"><span class="pic">${pic(a.id)}</span><span class="cut" title="${a.name}">${a.name}</span></button>`)}
              </div>
              ${found.length > shown ? html`<div class="more-row">${btn('more-assets', `Show ${Math.min(PAGE, found.length - shown)} more`, { cls: 'line' })}<span class="soft">${shown} of ${found.length}</span></div>` : ''}`
          : html`<div class="work">
              ${
                lost.length && !q
                  ? ''
                  : html`<div class="empty">
                      <h2>No images match</h2>
                      <p>Nothing here is called “${S.find.assets.trim()}”.</p>
                      <div class="acts">
                        ${btn('clear-find', 'Show all images', { cls: 'line', arg: 'assets' })}
                      </div>
                    </div>`
              }
            </div>`
      }
    </div>
    ${
      on
        ? detail(
            on,
            used.filter((u) => u.id === on.id)
          )
        : ''
    }
  </div>`;
}
function detail(a, used) {
  const s = sizes.get(a.id);
  if (s === undefined && !a.inside) {
    sizes.set(a.id, null);
    store.readAsset(a).then(
      (b) => {
        sizes.set(a.id, b?.size || 0);
        render();
      },
      () => {}
    );
  }
  return html`<aside class="panel" aria-label="${a.name}">
    <header class="side-head">
      <h2 class="cut">${a.name}</h2>
      <span class="btns"
        >${btn('pick-asset', '', { icon: 'x', cls: 'icon', label: 'Close', arg: a.id })}</span
      >
      <p>
        ${[(a.mimeType.split('/')[1] || 'image').replace('+xml', '').toUpperCase(), s ? bytes(s) : '', a.updatedAt ? `added ${ago(a.updatedAt)}` : ''].filter(Boolean).join(', ')}
      </p>
    </header>
    <div class="side-body">
      <div class="sec"><div class="bigpic">${pic(a.id)}</div></div>
      <div class="sec">
        <h3>Used by</h3>
        ${
          used.length
            ? html`<ul class="list">
                ${used.map(
                  (u) =>
                    html`<li>
                      <button type="button" class="entry" data-act="${u.act}" data-arg="${u.arg}">
                        ${icon(u.icon)}<span>${u.text}</span>
                      </button>
                    </li>`
                )}
              </ul>`
            : html`<p class="soft">Nothing uses this image yet.</p>`
        }
      </div>
      <div class="sec">
        ${a.inside ? html`<p class="soft">This image is stored inside the Starting State file.</p>` : html`<div class="acts">${btn('replace-asset', 'Replace', { icon: 'import', cls: 'line', arg: a.id })}${btn('remove-asset', 'Delete', { icon: 'trash', cls: 'line', arg: a.id })}</div>`}
      </div>
    </div>
  </aside>`;
}

/* ---------- State Libraries ---------- */
const statesOf = (m, id) => [
  ...new Set(
    (m.series.get(`${id}\u0000state`)?.points || []).map((p) => p.v).filter((v) => typeof v === 'string' && v)
  )
];
function libraries(m, libs) {
  if (!m) return html`<div class="work"><p class="soft">Fix the Starting State first.</p></div>`;
  if (!libs.length) {
    const ideas = m.objects
      .map((o) => ({ o, states: statesOf(m, o.id) }))
      .filter((x) => x.states.length > 1)
      .sort(
        (a, b) =>
          (a.o.type === 'equipment' ? 0 : 1) - (b.o.type === 'equipment' ? 0 : 1) ||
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
                    ({ o, states }) =>
                      html`<button type="button" data-act="library-from" data-arg="${o.id}">
                        <span class="who-line">${glyph(o)}<b class="cut">${m.nameOf(o.id)}</b></span
                        ><span class="states"
                          >${states.slice(0, 4).map((s) => html`<span class="slot small">${icon('image')}<span class="cut">${show(s)}</span></span>`)}</span
                        ><small
                          >${states.length > 4 ? `${plural(states.length, 'state')}, four shown here` : plural(states.length, 'state')}</small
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
  return html`<div class="work">${libs.map(([id, l]) => library(m, id, l))}</div>`;
}
function library(m, id, l) {
  const states = Array.isArray(l.states) ? l.states : [];
  const looks = looksOf(l);
  const users = m.objects.filter((o) => o.state_library === id);
  const filled = looks.reduce((a, [, x]) => a + states.filter((s) => x?.[s]).length, 0);
  return html`<section class="library" data-key="${id}" aria-labelledby="lib-${id}">
    <header>
      <h2 id="lib-${id}">${humanise(id)}</h2>
      <p class="soft">
        ${users.length ? html`Used by ${listed(users.slice(0, 3).map((o) => m.nameOf(o.id)))}${users.length > 3 ? ` and ${users.length - 3} more` : ''}` : 'Not used by any object yet'}
      </p>
      ${btn('library-objects', 'Objects', { icon: 'resource', cls: 'line', arg: id, menu: true })}${btn('library-menu', '', { icon: 'more', cls: 'icon', label: `More for ${humanise(id)}`, arg: id, menu: true })}
    </header>
    <div class="scroll">
      <table class="matrix">
        <thead>
          <tr>
            <th scope="col">${looks.length ? 'Appearance' : ''}</th>
            ${states.map(
              (s) =>
                html`<th scope="col">
                  <span class="state-head"
                    ><span>${show(s)}</span
                    >${btn('state-menu', '', { icon: 'more', cls: 'icon', label: `More for ${show(s)}`, arg: `${id}|${s}`, menu: true })}</span
                  >
                </th>`
            )}
            <th>${btn('add-state', 'Add state', { icon: 'plus', arg: id })}</th>
          </tr>
        </thead>
        <tbody>
          ${looks.map(
            ([look, x]) =>
              html`<tr data-drop="${id}|${look}">
                <th scope="row">
                  <span class="state-head"
                    ><span>${humanise(look)}</span
                    >${btn('look-menu', '', { icon: 'more', cls: 'icon', label: `More for ${humanise(look)}`, arg: `${id}|${look}`, menu: true })}</span
                  >
                </th>
                ${states.map((s) => {
                  const ref = x?.[s];
                  const src = ref ? picture(ref) : null;
                  return html`<td>
                    <button
                      type="button"
                      class="slot ${ref ? (src === null ? 'lost' : 'full') : ''}"
                      data-act="fill-slot"
                      data-arg="${id}|${look}|${s}"
                      data-drop="${id}|${look}|${s}"
                      aria-label="${humanise(look)}, ${show(s)}: ${!ref ? 'no picture' : src === null ? `missing image ${ref}` : ref}"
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
      ${btn('add-look', looks.length ? 'Add an appearance' : 'Add pictures', { icon: 'plus', cls: looks.length ? '' : 'line', arg: id })}${looks.length ? html`<span class="soft">${filled} of ${looks.length * states.length} pictures chosen. Drop files on a row and Studio matches them to states by name.</span>` : html`<span class="soft">An appearance is one set of pictures, such as Red oven or Small oven.</span>`}
    </div>
  </section>`;
}
const onLib = (id, f) => edit((sim) => f(E.librariesOf(sim)[id], sim), { flash: true });
const join = (sim, id, objects) => {
  const lib = E.librariesOf(sim)[id];
  const look = Object.keys(lib.appearances || {})[0];
  for (const o of objects) {
    o.state_library = id;
    if (look && !lib.appearances[o.appearance]) o.appearance = look;
    const now = o.properties?.state;
    if (typeof now === 'string' && now && !lib.states.includes(now)) lib.states.push(now);
  }
};

/* ---------- Files ---------- */
function choosePictures(many = true) {
  return new Promise((ok) => {
    const x = document.createElement('input');
    x.type = 'file';
    x.accept = 'image/*';
    x.multiple = many;
    x.addEventListener('change', () => ok([...x.files]));
    x.addEventListener('cancel', () => ok([]));
    x.click();
  });
}
/* Returns the ids given to the files, in order. A file named like a missing image takes its place. */
async function addPictures(files, as = null) {
  const good = files.filter((f) => f.type.startsWith('image/') && f.size <= MOST);
  const bad = files.length - good.length;
  const ids = [];
  if (!good.length) {
    if (bad)
      toast(files.some((f) => f.size > MOST) ? 'Images can be up to 25 MB.' : 'Those files are not images.');
    return ids;
  }
  busy++;
  render();
  const made = globalThis.WorkSpecStateVisuals?.assetIdFromFilename || slug;
  const taken = new Set(everything().map((a) => a.id));
  try {
    for (const f of good) {
      const id = as || unique(made(f.name) || 'image', taken);
      taken.add(id);
      const item = await store.putAsset({ id, name: f.name, mimeType: f.type, data: f });
      forget(id);
      sizes.set(item.id, f.size);
      ids.push(id);
    }
  } catch (e) {
    toast(`The image could not be saved. ${e.message || ''}`);
  } finally {
    busy--;
  }
  await refreshAssets();
  render();
  if (bad) toast(`${plural(bad, 'file')} left out: not an image, or over 25 MB.`);
  return ids;
}
const setSlot = (lib, look, state, id) =>
  onLib(lib, (l) => {
    const x = (l.appearances[look] ||= {});
    if (id) x[state] = id;
    else delete x[state];
  });
function fill(lib, look, state) {
  const all = everything();
  const now = plain(libsOf(S.m)[lib]?.appearances?.[look]?.[state]);
  const take = async () => {
    const [f] = await choosePictures(false);
    if (!f) return;
    const [id] = await addPictures([f]);
    if (id) {
      d.close();
      setSlot(lib, look, state, id);
    }
  };
  if (!all.length)
    return choosePictures(false).then(async ([f]) => {
      if (!f) return;
      const [id] = await addPictures([f]);
      if (id) setSlot(lib, look, state, id);
    });
  const choices = (q) => {
    const found = all
      .filter((a) => `${a.name} ${a.id}`.toLowerCase().includes(q))
      .sort((a, b) => (b.id === now) - (a.id === now));
    return html`<div class="gallery pickable">
        ${found.slice(0, PAGE).map((a) => html`<button type="button" class="asset" data-act="use" data-arg="${a.id}" aria-pressed="${String(a.id === now)}"><span class="pic">${pic(a.id)}</span><span class="cut">${a.name}</span></button>`)}
      </div>
      ${found.length > PAGE ? html`<p class="soft">Showing ${PAGE} of ${plural(found.length, 'image')}. Type a name to find the others.</p>` : found.length ? '' : html`<p class="soft">No image has that name.</p>`}`;
  };
  const d = dialog({
    title: `Picture for “${show(state)}”`,
    cls: 'wide',
    body: html`${all.length > 8 ? html`<label class="search">${icon('search')}<input class="input" type="search" data-narrow aria-label="Find an image" placeholder="Find an image" /></label>` : ''}
      <div data-found>${choices('')}</div>`,
    foot: html`${now ? html`<span class="start">${btn('none', 'Remove the picture')}</span>` : ''}${btn('dismiss', 'Cancel', { cls: 'line' })}${btn('take', 'Upload another', { icon: 'import', cls: 'main' })}`,
    on: {
      use: (id) => {
        d.close();
        setSlot(lib, look, state, id);
      },
      none: () => {
        d.close();
        setSlot(lib, look, state, null);
      },
      take
    }
  });
  const find = $('[data-narrow]', d.node);
  const found = $('[data-found]', d.node);
  const redraw = () => patch(found, choices(find?.value.trim().toLowerCase() || ''));
  d.done.then(onReady(redraw));
  find?.addEventListener('input', redraw);
  find?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      $('.asset', found)?.click();
    }
  });
}
/* The state in each file's name, longest first, so “not ready” is not taken for “ready”. */
const byName = (states, ids) => {
  const out = {};
  const order = [...states].sort((a, b) => b.length - a.length);
  for (const id of ids) {
    const s = order.find((x) => id.includes(slug(x)));
    if (s) out[s] = id;
  }
  return out;
};
/* Files dropped anywhere on the screen, on a row of a library, or on one picture. */
export function files(e) {
  if (S.screen !== 'assets' || !e.dataTransfer?.types?.includes('Files')) return false;
  const at = e.target.closest?.('[data-drop]');
  document.querySelectorAll('.over').forEach((x) => x.classList.remove('over'));
  e.preventDefault();
  if (e.type === 'dragleave') return true;
  if (!at) return true;
  if (e.type !== 'drop') {
    at.classList.add('over');
    return true;
  }
  const list = [...e.dataTransfer.files];
  const [lib, look, state] = at.dataset.drop.split('|');
  addPictures(list).then((ids) => {
    if (lib === 'images' || !ids.length) {
      if (ids.length) toast(`Added ${plural(ids.length, 'image')}.`);
      return;
    }
    if (state) return setSlot(lib, look, state, ids[0]);
    let n = 0;
    onLib(lib, (l) => {
      const got = byName(l.states, ids);
      n = Object.keys(got).length;
      Object.assign(l.appearances[look], got);
    });
    toast(
      n
        ? `Matched ${n} of ${plural(ids.length, 'image')} to states.`
        : 'No file name contained a state. The images are in Images.'
    );
  });
  return true;
}

const split = (arg) => arg.split('|');
const named = (o, taken) =>
  ask({
    ...o,
    check: (v) =>
      !slug(v)
        ? 'Use at least one letter or number.'
        : taken.includes(slug(v))
          ? 'That name is already used here.'
          : ''
  }).then((v) => (v ? slug(v) : null));
export const acts = {
  'asset-tab': (id) => {
    tab = id;
    S.screen = 'assets';
    render();
  },
  'pick-asset': (id) => {
    picked = picked === id ? '' : id;
    render();
  },
  'more-assets': () => {
    shown += PAGE;
    render();
  },
  upload: async () => {
    S.screen = 'assets';
    tab = 'images';
    render();
    const ids = await addPictures(await choosePictures());
    if (ids.length === 1) picked = ids[0];
    if (ids.length) toast(`Added ${plural(ids.length, 'image')}.`);
    render();
  },
  'replace-asset': async (id) => {
    const [f] = await choosePictures(false);
    if (f && (await addPictures([f], id)).length) toast('Image replaced.');
  },
  'remove-asset': async (id) => {
    const a = S.assets.find((x) => x.id === id);
    const used = uses(S.m).filter((u) => u.id === id);
    if (
      !a ||
      !(await confirm({
        title: `Delete ${a.name}?`,
        text: used.length
          ? `It is used in ${plural(used.length, 'place')}, which will show a missing image. This cannot be undone.`
          : 'This cannot be undone.',
        yes: 'Delete image'
      }))
    )
      return;
    await store.removeAsset(id);
    forget(id);
    picked = '';
    await refreshAssets();
    toast(`Deleted ${a.name}.`);
  },
  'add-library': async () => {
    const name = await named(
      {
        title: 'New State Library',
        label: 'Name',
        value: '',
        yes: 'Create library',
        hint: 'Name the kind of thing, such as Oven or Order.'
      },
      Object.keys(libsOf(S.m))
    );
    if (!name) return;
    S.screen = 'assets';
    tab = 'libraries';
    edit((sim) => E.addLibrary(sim, name), { flash: true });
  },
  'library-from': (id) => {
    const m = S.m;
    const states = statesOf(m, id);
    const name = m.nameOf(id);
    tab = 'libraries';
    edit(
      (sim) => {
        const lib = E.addLibrary(sim, name);
        sim.state_libraries[lib] = {
          states,
          appearances: {
            standard: byName(
              states,
              everything().map((a) => a.id)
            )
          }
        };
        join(sim, lib, [E.item(sim, 'object', id)]);
      },
      { flash: true }
    );
  },
  'add-state': async (id) => {
    const v = await named(
      {
        title: 'New state',
        label: 'State',
        value: '',
        yes: 'Add state',
        hint: 'Changes refer to it by this name.'
      },
      libsOf(S.m)[id].states || []
    );
    if (v)
      onLib(id, (l) => {
        (Array.isArray(l.states) ? l.states : (l.states = [])).push(v);
      });
  },
  'add-look': async (id) => {
    const l = libsOf(S.m)[id];
    const v = Object.keys(l.appearances || {}).length
      ? await named(
          { title: 'New appearance', label: 'Name', value: '', yes: 'Add appearance' },
          Object.keys(l.appearances)
        )
      : 'standard';
    if (v)
      onLib(id, (x, sim) => {
        (x.appearances ||= {})[v] = {};
        for (const o of E.objectsOf(sim)) if (o.state_library === id && !o.appearance) o.appearance = v;
      });
  },
  'fill-slot': (arg) => fill(...split(arg)),
  'state-menu': (arg, e) => {
    const [id, s] = split(arg);
    const by = E.usedStates(S.m, id).get(s);
    const i = libsOf(S.m)[id].states.indexOf(s);
    menu(e, [
      {
        text: 'Move left',
        icon: 'back',
        disabled: i < 1,
        run: () => onLib(id, (l) => l.states.splice(i - 1, 0, l.states.splice(i, 1)[0]))
      },
      {
        text: 'Move right',
        icon: 'fwd',
        disabled: i >= libsOf(S.m)[id].states.length - 1,
        run: () => onLib(id, (l) => l.states.splice(i + 1, 0, l.states.splice(i, 1)[0]))
      },
      '-',
      {
        text: by ? `In use by ${by}` : 'Delete the state',
        icon: by ? 'lock' : 'trash',
        disabled: Boolean(by),
        run: () =>
          onLib(id, (l) => {
            l.states.splice(i, 1);
            for (const [, x] of looksOf(l)) delete x[s];
          })
      }
    ]);
  },
  'look-menu': (arg, e) => {
    const [id, look] = split(arg);
    const users = S.m.objects.filter((o) => o.state_library === id && o.appearance === look);
    menu(e, [
      {
        text: 'Rename',
        icon: 'text',
        run: async () => {
          const v = await named(
            { title: 'Rename the appearance', label: 'Name', value: humanise(look) },
            Object.keys(libsOf(S.m)[id].appearances).filter((x) => x !== look)
          );
          if (v && v !== look)
            onLib(id, (l, sim) => {
              l.appearances = Object.fromEntries(looksOf(l).map(([k, x]) => [k === look ? v : k, x]));
              for (const o of E.objectsOf(sim))
                if (o.state_library === id && o.appearance === look) o.appearance = v;
            });
        }
      },
      '-',
      {
        text: users.length ? `In use by ${S.m.nameOf(users[0].id)}` : 'Delete the appearance',
        icon: users.length ? 'lock' : 'trash',
        disabled: users.length > 0,
        run: () =>
          onLib(id, (l) => {
            delete l.appearances[look];
          })
      }
    ]);
  },
  'library-menu': (id, e) => {
    const users = S.m.objects.filter((o) => o.state_library === id);
    menu(e, [
      {
        text: 'Rename',
        icon: 'text',
        run: async () => {
          const v = await named(
            { title: 'Rename the State Library', label: 'Name', value: humanise(id) },
            Object.keys(libsOf(S.m)).filter((x) => x !== id)
          );
          if (v && v !== id)
            edit(
              (sim) => {
                sim.state_libraries = Object.fromEntries(
                  Object.entries(sim.state_libraries).map(([k, l]) => [k === id ? v : k, l])
                );
                for (const o of E.objectsOf(sim)) if (o.state_library === id) o.state_library = v;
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
              for (const o of E.objectsOf(sim))
                if (o.state_library === id) {
                  delete o.state_library;
                  delete o.appearance;
                }
            },
            { flash: true }
          );
          toast(
            users.length
              ? `Deleted ${humanise(id)}, and removed it from ${plural(users.length, 'object')}.`
              : `Deleted ${humanise(id)}.`,
            { text: 'Undo', run: undoIt }
          );
        }
      }
    ]);
  },
  'library-objects': (id) => {
    const m = S.m;
    dialog({
      title: `Objects that use ${humanise(id)}`,
      body: html`<div class="choice scroll">
          ${m.objects.filter((o) => typeof o.properties?.state === 'string' || o.state_library === id).map((o) => html`<label><input type="checkbox" name="object" value="${o.id}" ${o.state_library === id ? html`checked` : ''} /><span>${m.nameOf(o.id)}</span><span class="soft">${o.state_library && o.state_library !== id ? `uses ${humanise(o.state_library)}` : humanise(o.type)}</span></label>`)}
        </div>
        <p>States these objects already have are added to the library.</p>`,
      foot: html`${btn('dismiss', 'Cancel', { cls: 'line' })}${btn(null, 'Save', { cls: 'main', type: 'submit' })}`,
      submit: (f) => {
        const on = new Set(f.getAll('object'));
        edit(
          (sim) => {
            for (const o of E.objectsOf(sim))
              if (o.state_library === id && !on.has(o.id)) {
                delete o.state_library;
                delete o.appearance;
              }
            join(
              sim,
              id,
              E.objectsOf(sim).filter((o) => on.has(o.id))
            );
            for (const x of on)
              for (const s of statesOf(m, x))
                if (!E.librariesOf(sim)[id].states.includes(s)) E.librariesOf(sim)[id].states.push(s);
          },
          { flash: true }
        );
        return true;
      }
    });
  }
};
let undoIt = () => {};
export const onUndo = (f) => {
  undoIt = f;
};
