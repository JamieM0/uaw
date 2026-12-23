/* The images in a project, as addresses the page can draw. Each file is read once, when first needed. */
import { studio, store, render } from './session.js';
import { embeddedAssets } from './transfer.js';
import { html } from './html.js';
import { icon } from './ui.js';
import { slug } from './format.js';

const urls = new Map();
const waiting = new Set();
let owner = null;
let queued = false;
const plain = (ref) => String(ref || '').replace(/^asset:/, '');
/* For a layer that render() does not reach: runs when more images are ready. Returns a way to stop. */
export const onReady = (f) => {
  waiting.add(f);
  return () => waiting.delete(f);
};
export function clear() {
  for (const value of urls.values())
    if (typeof value === 'string' && value.startsWith('blob:')) URL.revokeObjectURL(value);
  urls.clear();
  owner = studio.project;
}
export const drop = (id) => {
  const value = urls.get(id);
  if (typeof value === 'string' && value.startsWith('blob:')) URL.revokeObjectURL(value);
  urls.delete(id);
};
/* An address, '' while it is being read, or null when the project has no such image. */
export function picture(ref) {
  if (owner !== studio.project) clear();
  const id = plain(ref);
  if (!id) return null;
  if (urls.has(id)) return urls.get(id);
  const item = studio.assets.find((asset) => asset.id === id);
  const inside = !item && studio.model && embeddedAssets(studio.model.doc).find((a) => a.id === id);
  if (inside) {
    urls.set(id, /^data:image\//.test(inside.data) ? inside.data : null);
    return urls.get(id);
  }
  if (!item || !item.mimeType.startsWith('image/')) return null;
  urls.set(id, '');
  const mine = owner;
  store
    .readAsset(item)
    .then(
      (b) => {
        if (mine === owner) urls.set(id, b ? URL.createObjectURL(b) : null);
      },
      () => urls.set(id, null)
    )
    .then(() => {
      if (!queued) {
        queued = true;
        requestAnimationFrame(() => {
          queued = false;
          render();
          for (const f of waiting) f();
        });
      }
    });
  return '';
}
/* The picture for an object in the state it is in now, chosen by the package. */
export function artFor(object, state) {
  const id =
    object?.state_library &&
    globalThis.WorkSpecStateVisuals?.resolveStateVisualAssetId(studio.model.doc, object, state);
  return id ? picture(id) : null;
}
export const everything = () => {
  const own = studio.assets.filter((asset) => asset.mimeType.startsWith('image/'));
  const have = new Set(own.map((a) => a.id));
  return [
    ...own,
    ...(studio.model
      ? embeddedAssets(studio.model.doc)
          .filter((a) => !have.has(a.id))
          .map((a) => ({ id: a.id, name: a.name || a.id, mimeType: a.mimeType || '', inside: true }))
      : [])
  ];
};
export const pic = (ref) => {
  const src = picture(ref);
  return src
    ? html`<img src="${src}" alt="" loading="lazy" draggable="false" />`
    : src === ''
      ? html`<span class="sr">Loading</span>`
      : icon('problem');
};
/* The state in each file's name, longest first, so “not ready” is not taken for “ready”. */
export const byName = (states, ids) => {
  const out = {};
  const order = [...states].sort((a, b) => b.length - a.length);
  for (const id of ids) {
    const s = order.find((x) => id.includes(slug(x)));
    if (s) out[s] = id;
  }
  return out;
};
