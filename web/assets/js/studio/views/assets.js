/* Assets: the project's images, and the State Libraries that give each state of an object its picture. */
import { btn, icon, tabs, count } from '../ui.js';
import { studio, render, store, refreshAssets } from '../session.js';
import { drop as forget, onReady, everything, pic, byName } from '../pictures.js';
import { ago, bytes, humanise, listed, plural, show, slug, unique } from '../format.js';
import { html, patch, $ } from '../html.js';
import { dialog, confirm, toast } from '../layers.js';
import { libsOf, looksOf, plain, libraries, setSlot, onLib, split } from './libraries.js';

const PAGE = 60;
const MOST = 25 * 1048576;

let shown = PAGE;
let picked = '';
let busy = 0;
let sizes = new Map();
export const reset = () => {
  shown = PAGE;
  picked = '';
  sizes = new Map();
};
/* Everywhere a picture is used: [what, id of the image, where to go]. */
function uses(model) {
  const out = [];
  if (!model) return out;
  for (const [id, l] of Object.entries(libsOf(model)))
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
  for (const display of model.displays)
    for (const element of display.rectangles || [])
      if (String(element?.content?.value).startsWith('asset:'))
        out.push({
          id: plain(element.content.value),
          text: `${display.name || humanise(display.id)}, ${humanise(element.id)}`,
          act: 'select-element',
          arg: element.id,
          icon: 'display'
        });
  return out;
}

export function assets() {
  const model = studio.model;
  const all = everything();
  const libs = Object.entries(libsOf(model));
  const readOnly = !model;
  return html`<div class="bar">
      ${tabs(
        'Assets views',
        [
          ['images', 'Images', count(all.length)],
          ['libraries', 'State Libraries', count(libs.length)]
        ],
        studio.assetsTab,
        'asset-tab'
      )}
      <div class="tools">
        ${
          studio.assetsTab === 'images'
            ? html`${
                all.length > 8
                  ? html`<label class="search"
                      >${icon('search')}<input
                        class="input"
                        type="search"
                        data-live="find"
                        data-arg="assets"
                        value="${studio.search.assets}"
                        placeholder="Find an image"
                        aria-label="Find an image"
                        autocomplete="off"
                    /></label>`
                  : ''
              }${btn('upload', busy ? 'Adding…' : 'Upload images', {
                icon: 'upload',
                cls: 'line',
                disabled: busy > 0
              })}`
            : btn('add-library', 'New State Library', { icon: 'plus', cls: 'line', disabled: readOnly })
        }
      </div>
    </div>
    ${studio.assetsTab === 'images' ? images(model, all) : libraries(model, libs)}`;
}
function images(model, all) {
  const used = uses(model);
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
  const query = studio.search.assets.trim().toLowerCase();
  const found = all.filter((a) => !query || `${a.name} ${a.id}`.toLowerCase().includes(query));
  const on = all.find((a) => a.id === picked);
  return html`<div class="assets ${on ? '' : 'solo'}" data-drop="images">
    <div>
      ${
        lost.length && !query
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
                ${found
                  .slice(0, shown)
                  .map(
                    (a) =>
                      html`<button
                        type="button"
                        class="asset"
                        data-key="${a.id}"
                        data-act="pick-asset"
                        data-arg="${a.id}"
                        aria-pressed="${String(a.id === picked)}"
                      >
                        <span class="pic">${pic(a.id)}</span
                        ><span class="cut" title="${a.name}">${a.name}</span>
                      </button>`
                  )}
              </div>
              ${
                found.length > shown
                  ? html`<div class="more-row">
                      ${btn('more-assets', `Show ${Math.min(PAGE, found.length - shown)} more`, {
                        cls: 'line'
                      })}<span class="soft">${shown} of ${found.length}</span>
                    </div>`
                  : ''
              }`
          : html`<div class="work">
              ${
                lost.length && !query
                  ? ''
                  : html`<div class="empty">
                      <h2>No images match</h2>
                      <p>Nothing here is called “${studio.search.assets.trim()}”.</p>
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
function detail(asset, used) {
  const size = sizes.get(asset.id);
  if (size === undefined && !asset.inside) {
    sizes.set(asset.id, null);
    store.readAsset(asset).then(
      (b) => {
        sizes.set(asset.id, b?.size || 0);
        render();
      },
      () => {}
    );
  }
  return html`<aside class="panel" aria-label="${asset.name}">
    <header class="side-head">
      <h2 class="cut">${asset.name}</h2>
      <span class="btns"
        >${btn('pick-asset', '', { icon: 'x', cls: 'icon', label: 'Close', arg: asset.id })}</span
      >
      <p>
        ${[
          (asset.mimeType.split('/')[1] || 'image').replace('+xml', '').toUpperCase(),
          size ? bytes(size) : '',
          asset.updatedAt ? `added ${ago(asset.updatedAt)}` : ''
        ]
          .filter(Boolean)
          .join(', ')}
      </p>
    </header>
    <div class="side-body">
      <div class="sec"><div class="bigpic">${pic(asset.id)}</div></div>
      <div class="sec">
        <h3>Used by</h3>
        ${
          used.length
            ? html`<ul class="list">
                ${used.map(
                  (use) =>
                    html`<li>
                      <button type="button" class="entry" data-act="${use.act}" data-arg="${use.arg}">
                        ${icon(use.icon)}<span>${use.text}</span>
                      </button>
                    </li>`
                )}
              </ul>`
            : html`<p class="soft">Nothing uses this image yet.</p>`
        }
      </div>
      <div class="sec">
        ${
          asset.inside
            ? html`<p class="soft">This image is stored inside the Starting State file.</p>`
            : html`<div class="acts">
                ${btn('replace-asset', 'Replace', { icon: 'import', cls: 'line', arg: asset.id })}${btn(
                  'remove-asset',
                  'Delete',
                  { icon: 'trash', cls: 'line', arg: asset.id }
                )}
              </div>`
        }
      </div>
    </div>
  </aside>`;
}

/* ---------- Files ---------- */
function choosePictures(many = true) {
  return new Promise((resolve) => {
    const picker = document.createElement('input');
    picker.type = 'file';
    picker.accept = 'image/*';
    picker.multiple = many;
    picker.addEventListener('change', () => resolve([...picker.files]));
    picker.addEventListener('cancel', () => resolve([]));
    picker.click();
  });
}
/* Returns the ids given to the files, in order. A file named like a missing image takes its place. */
async function addPictures(files, as = null) {
  const good = files.filter((file) => file.type.startsWith('image/') && file.size <= MOST);
  const bad = files.length - good.length;
  const ids = [];
  if (!good.length) {
    if (bad)
      toast(
        files.some((file) => file.size > MOST) ? 'Images can be up to 25 MB.' : 'Those files are not images.'
      );
    return ids;
  }
  busy++;
  render();
  const made = globalThis.WorkSpecStateVisuals?.assetIdFromFilename || slug;
  const taken = new Set(everything().map((a) => a.id));
  try {
    for (const file of good) {
      const id = as || unique(made(file.name) || 'image', taken);
      taken.add(id);
      const item = await store.putAsset({ id, name: file.name, mimeType: file.type, data: file });
      forget(id);
      sizes.set(item.id, file.size);
      ids.push(id);
    }
  } catch (error) {
    toast(`The image could not be saved. ${error.message || ''}`);
  } finally {
    busy--;
  }
  await refreshAssets();
  render();
  if (bad) toast(`${plural(bad, 'file')} left out: not an image, or over 25 MB.`);
  return ids;
}
function fill(lib, look, state) {
  const all = everything();
  const now = plain(libsOf(studio.model)[lib]?.appearances?.[look]?.[state]);
  const take = async () => {
    const [f] = await choosePictures(false);
    if (!f) return;
    const [id] = await addPictures([f]);
    if (id) {
      handle.close();
      setSlot(lib, look, state, id);
    }
  };
  if (!all.length)
    return choosePictures(false).then(async ([f]) => {
      if (!f) return;
      const [id] = await addPictures([f]);
      if (id) setSlot(lib, look, state, id);
    });
  const choices = (query) => {
    const found = all
      .filter((a) => `${a.name} ${a.id}`.toLowerCase().includes(query))
      .sort((a, b) => (b.id === now) - (a.id === now));
    return html`<div class="gallery pickable">
        ${found
          .slice(0, PAGE)
          .map(
            (a) =>
              html`<button
                type="button"
                class="asset"
                data-act="use"
                data-arg="${a.id}"
                aria-pressed="${String(a.id === now)}"
              >
                <span class="pic">${pic(a.id)}</span><span class="cut">${a.name}</span>
              </button>`
          )}
      </div>
      ${
        found.length > PAGE
          ? html`<p class="soft">
              Showing ${PAGE} of ${plural(found.length, 'image')}. Type a name to find the others.
            </p>`
          : found.length
            ? ''
            : html`<p class="soft">No image has that name.</p>`
      }`;
  };
  const handle = dialog({
    title: `Picture for “${show(state)}”`,
    cls: 'wide',
    body: html`${
        all.length > 8
          ? html`<label class="search"
              >${icon('search')}<input
                class="input"
                type="search"
                data-narrow
                aria-label="Find an image"
                placeholder="Find an image"
            /></label>`
          : ''
      }
      <div data-found>${choices('')}</div>`,
    foot: html`${
      now ? html`<span class="start">${btn('none', 'Remove the picture')}</span>` : ''
    }${btn('dismiss', 'Cancel', { cls: 'line' })}${btn('take', 'Upload another', {
      icon: 'import',
      cls: 'main'
    })}`,
    on: {
      use: (id) => {
        handle.close();
        setSlot(lib, look, state, id);
      },
      none: () => {
        handle.close();
        setSlot(lib, look, state, null);
      },
      take
    }
  });
  const find = $('[data-narrow]', handle.node);
  const found = $('[data-found]', handle.node);
  const redraw = () => patch(found, choices(find?.value.trim().toLowerCase() || ''));
  handle.done.then(onReady(redraw));
  find?.addEventListener('input', redraw);
  find?.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      $('.asset', found)?.click();
    }
  });
}
/* Files dropped anywhere on the screen, on a row of a library, or on one picture. */
export function files(event) {
  if (studio.screen !== 'assets' || !event.dataTransfer?.types?.includes('Files')) return false;
  const at = event.target.closest?.('[data-drop]');
  document.querySelectorAll('.over').forEach((x) => x.classList.remove('over'));
  event.preventDefault();
  if (event.type === 'dragleave') return true;
  if (!at) return true;
  if (event.type !== 'drop') {
    at.classList.add('over');
    return true;
  }
  const list = [...event.dataTransfer.files];
  const [lib, look, state] = at.dataset.drop.split('|');
  addPictures(list).then((ids) => {
    if (lib === 'images' || !ids.length) {
      if (ids.length) toast(`Added ${plural(ids.length, 'image')}.`);
      return;
    }
    if (state) return setSlot(lib, look, state, ids[0]);
    let count = 0;
    onLib(lib, (library) => {
      const got = byName(library.states, ids);
      count = Object.keys(got).length;
      Object.assign(library.appearances[look], got);
    });
    toast(
      count
        ? `Matched ${count} of ${plural(ids.length, 'image')} to states.`
        : 'No file name contained a state. The images are in Images.'
    );
  });
  return true;
}
export const acts = {
  'asset-tab': (id) => {
    studio.assetsTab = id;
    studio.screen = 'assets';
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
    studio.screen = 'assets';
    studio.assetsTab = 'images';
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
    const asset = studio.assets.find((asset) => asset.id === id);
    const used = uses(studio.model).filter((u) => u.id === id);
    if (
      !asset ||
      !(await confirm({
        title: `Delete ${asset.name}?`,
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
    toast(`Deleted ${asset.name}.`);
  },
  'fill-slot': (arg) => fill(...split(arg))
};
