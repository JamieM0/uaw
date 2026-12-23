/* The images in a project, as addresses the page can draw. Each file is read once, when first needed. */
import { S, store, render } from './session.js';
import { embeddedAssets } from './transfer.js';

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
  for (const v of urls.values()) if (typeof v === 'string' && v.startsWith('blob:')) URL.revokeObjectURL(v);
  urls.clear();
  owner = S.project;
}
export const drop = (id) => {
  const v = urls.get(id);
  if (typeof v === 'string' && v.startsWith('blob:')) URL.revokeObjectURL(v);
  urls.delete(id);
};
/* An address, '' while it is being read, or null when the project has no such image. */
export function picture(ref) {
  if (owner !== S.project) clear();
  const id = plain(ref);
  if (!id) return null;
  if (urls.has(id)) return urls.get(id);
  const item = S.assets.find((a) => a.id === id);
  const inside = !item && S.m && embeddedAssets(S.m.doc).find((a) => a.id === id);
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
export function artFor(o, state) {
  const id =
    o?.state_library && globalThis.WorkSpecStateVisuals?.resolveStateVisualAssetId(S.m.doc, o, state);
  return id ? picture(id) : null;
}
