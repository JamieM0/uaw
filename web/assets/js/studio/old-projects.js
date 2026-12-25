/* Projects kept by earlier versions of Studio, in its old database, list, draft and share links.
   They are offered on the Projects screen and brought into the current form one at a time. */
import { wait, write } from './directories.js';
import { META_DIR, CHECKPOINTS, FILE } from './project-files.js';

const OLD_PROJECTS = 'projects';
const OLD_ASSETS = 'assets';
const OLD_DOCUMENT = 'uaw-json-editor-content';
const OLD_LIST = 'uaw-v2-projects';
const OLD_SHARE = 'uaw-save-code-v1:';
const OLD_CATALOG = 'uaw-metrics-catalog-custom';
const OLD_VALIDATOR = 'uaw-metrics-validator-custom';
const OLD_TYPES = 'uaw-custom-object-types';
const OLD_ASSET_LIST = 'uaw-v2-assets:';

async function oldStore(store, name) {
  await store.ready;
  return store.db?.objectStoreNames.contains(name)
    ? wait(store.db.transaction(name, 'readonly').objectStore(name).getAll())
    : [];
}
export async function findOldProjects(store) {
  const known = new Set((await store.records()).map((r) => r.id));
  const found = (await oldStore(store, OLD_PROJECTS))
    .filter((p) => p?.workSpecDraft || p?.lastValidWorkSpec)
    .map((p) => ({ ...p, from: 'database' }));
  const storage = store.env.localStorage;
  try {
    const settings = {};
    const catalog = storage.getItem(OLD_CATALOG);
    const validator = storage.getItem(OLD_VALIDATOR);
    if (catalog || validator) settings.customMetrics = { catalog, validator };
    try {
      const types = JSON.parse(storage.getItem(OLD_TYPES) || '[]');
      if (Array.isArray(types) && types.length) settings.customObjectTypes = types;
    } catch {
      /* Left where it is. */
    }
    const list = JSON.parse(storage.getItem(OLD_LIST) || '[]');
    if (Array.isArray(list))
      found.push(
        ...list.map((project) => ({
          ...project,
          settings: { ...settings, ...(project.settings || {}) },
          from: 'list'
        }))
      );
    const draft = storage.getItem(OLD_DOCUMENT);
    if (draft)
      found.push({
        id: 'legacy-editor-draft',
        name: 'Recovered editor draft',
        workSpecDraft: draft,
        settings,
        from: 'draft'
      });
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i);
      if (!key?.startsWith(OLD_SHARE)) continue;
      try {
        const value = JSON.parse(storage.getItem(key));
        if (value?.payload)
          found.push({
            id: `legacy-share-${key.slice(OLD_SHARE.length)}`,
            name: 'Recovered browser snapshot',
            workSpecDraft: JSON.stringify(value.payload, null, 2),
            settings,
            from: 'share',
            key
          });
      } catch {
        /* Left for manual recovery. */
      }
    }
  } catch {
    /* No storage, or nothing readable in it. */
  }
  const seen = new Set();
  store.old = found.filter((p) => {
    const print = `${p.id || ''}:${p.workSpecDraft || p.lastValidWorkSpec || ''}`;
    return !known.has(p.id) && !seen.has(print) && seen.add(print);
  });
  return store.old;
}
export async function dropOldProject(store, old) {
  const storage = store.env.localStorage;
  if (old.from === 'database' && store.db) {
    const stores = [OLD_PROJECTS, OLD_ASSETS].filter((s) => store.db.objectStoreNames.contains(s));
    await new Promise((resolve, reject) => {
      const transaction = store.db.transaction(stores, 'readwrite');
      transaction.objectStore(OLD_PROJECTS).delete(old.id);
      if (stores.includes(OLD_ASSETS)) {
        const request = transaction
          .objectStore(OLD_ASSETS)
          .index('projectId')
          .openCursor(store.env.IDBKeyRange.only(old.id));
        request.onsuccess = () => {
          if (request.result) {
            request.result.delete();
            request.result.continue();
          }
        };
      }
      transaction.oncomplete = resolve;
      transaction.onerror = () => reject(transaction.error);
    });
  }
  if (old.from === 'list') {
    storage.removeItem(OLD_ASSET_LIST + old.id);
    try {
      const rest = JSON.parse(storage.getItem(OLD_LIST) || '[]').filter((x) => x?.id !== old.id);
      if (rest.length) storage.setItem(OLD_LIST, JSON.stringify(rest));
      else storage.removeItem(OLD_LIST);
    } catch {
      /* Left for manual recovery. */
    }
  }
  if (old.from === 'draft') storage.removeItem(OLD_DOCUMENT);
  if (old.from === 'share') storage.removeItem(old.key);
  store.old = store.old.filter((x) => x !== old);
  if (!store.old.length) for (const key of [OLD_CATALOG, OLD_VALIDATOR, OLD_TYPES]) storage.removeItem(key);
}
/* The old copy is deleted only after the new one is written. */
export async function bringForward(store, id, parent) {
  const old = store.old.find((x) => x.id === id);
  if (!old) return null;
  let assets = [];
  if (old.from === 'database')
    assets = (await oldStore(store, OLD_ASSETS)).filter((a) => a.projectId === old.id);
  else if (old.from === 'list')
    try {
      assets = JSON.parse(store.env.localStorage.getItem(OLD_ASSET_LIST + old.id) || '[]');
    } catch {
      /* No images. */
    }
  const checkpoints = (Array.isArray(old.checkpoints) ? old.checkpoints : []).filter(
    (c) => c.id && c.workSpec
  );
  const project = await store.create({
    name: old.name,
    files: {
      start: old.workSpecDraft || old.lastValidWorkSpec,
      changes: old.changesDraft,
      generator: old.generatorDraft,
      constraints: old.constraintsDraft
    },
    seed: Number.isInteger(old.seed) ? old.seed : 1,
    settings: old.settings || {},
    assets,
    parent,
    open: false,
    extra: {
      ...(old.id ? { id: old.id } : {}),
      description: old.description || '',
      ...(old.createdAt ? { createdAt: old.createdAt } : {}),
      agentThreadId: old.agentThreadId || null,
      checkpoints
    }
  });
  if (checkpoints.length) {
    const dir = await (
      await project.dir.getDirectoryHandle(META_DIR, { create: true })
    ).getDirectoryHandle(CHECKPOINTS, { create: true });
    for (const checkpoint of checkpoints)
      for (const [part, was] of [
        ['start', 'workSpec'],
        ['changes', 'changes'],
        ['generator', 'generator'],
        ['constraints', 'constraints']
      ])
        if (typeof checkpoint[was] === 'string')
          await write(dir, `${checkpoint.id}.${FILE[part]}`, checkpoint[was]);
  }
  await dropOldProject(store, old);
  return project;
}
