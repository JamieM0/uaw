/* Where projects live. A project is a directory of four files plus a .uaw folder. The directory is
   a folder on the computer, a folder in the browser's private storage, or, if neither can be written,
   memory in this tab. All three answer to the same small directory interface, so one set of code
   reads, writes, copies and restores them. Nothing here touches the page. */

const DB = 'uaw-playground-v2';
const DB_VERSION = 4;
const REGISTRY = 'project-registry';
const OLD_PROJECTS = 'projects';
const OLD_ASSETS = 'assets';
export const FILE = {
  start: 'start.workspec.json',
  changes: 'changes.workspec.js',
  generator: 'generator.workspec.js',
  constraints: 'constraints.workspec.js'
};
const PARTS = Object.keys(FILE);
const META_DIR = '.uaw';
const META = 'project.json';
const LAST_VALID = 'last-valid-start.workspec.json';
const CHECKPOINTS = 'checkpoints';
const ASSET_DIR = 'assets';
const ASSET_META = 'assets.json';
const KEPT_CHECKPOINTS = 20;
const SAVE_DELAY = 700;
const TRUSTED = 'uaw:trusted-projects';
const LAST = 'uaw:last-project';
const OLD_DOCUMENT = 'uaw-json-editor-content';
const OLD_LIST = 'uaw-v2-projects';
const OLD_SHARE = 'uaw-save-code-v1:';
const OLD_CATALOG = 'uaw-metrics-catalog-custom';
const OLD_VALIDATOR = 'uaw-metrics-validator-custom';
const OLD_TYPES = 'uaw-custom-object-types';
const OLD_ASSET_LIST = 'uaw-v2-assets:';

export const blank = {
  start: (title = 'Untitled process') =>
    JSON.stringify(
      {
        $schema: 'https://universalautomation.wiki/workspec/v2.2.schema.json',
        simulation: {
          schema_version: '2.2',
          meta: { title, description: 'Describe what this process should accomplish.', domain: 'General' },
          world: { objects: [], layout: { locations: [] } },
          process: { tasks: [] }
        }
      },
      null,
      2
    ),
  changes: () =>
    '// WorkSpec 2 Changes\n// Register task behaviour with WorkSpec.task(...).\n// set, change, move, create and remove are available inside handlers.\n',
  /* Empty on purpose: a Generator that holds only comments still runs for every minute of the project. */
  generator: () => '',
  constraints: () =>
    '// WorkSpec 2 Constraints\n// Rules inspect the resolved simulation with ctx.state(), ctx.stateAt(), ctx.get(), ctx.getAt(), and ctx.times().\n'
};
const complete = (files = {}) => Object.fromEntries(PARTS.map((k) => [k, files[k] ?? blank[k]()]));
const missing = (e) => e?.name === 'NotFoundError';
const aborted = (e) => e?.name === 'AbortError';
const refused = (e) => e?.name === 'NotAllowedError' || e?.name === 'SecurityError';
const wait = (request) =>
  new Promise((ok, no) => {
    request.onsuccess = () => ok(request.result);
    request.onerror = () => no(request.error);
  });

/* ---------- A directory in memory ---------- */
const gone = (name) => Object.assign(new Error(`${name} does not exist.`), { name: 'NotFoundError' });
class MemoryFile {
  constructor(name) {
    this.kind = 'file';
    this.name = name;
    this.parts = [];
  }
  async getFile() {
    return new Blob(this.parts);
  }
  async createWritable() {
    let next = [];
    return {
      write: async (v) => {
        next.push(v);
      },
      close: async () => {
        this.parts = next;
      },
      abort: async () => {}
    };
  }
}
export class MemoryDirectory {
  constructor(name) {
    this.kind = 'directory';
    this.name = name;
    this.children = new Map();
  }
  async #get(name, kind, make, create) {
    const had = this.children.get(name);
    if (had?.kind === kind) return had;
    if (!create || had) throw gone(name);
    const made = make();
    this.children.set(name, made);
    return made;
  }
  getDirectoryHandle(name, o = {}) {
    return this.#get(name, 'directory', () => new MemoryDirectory(name), o.create);
  }
  getFileHandle(name, o = {}) {
    return this.#get(name, 'file', () => new MemoryFile(name), o.create);
  }
  async removeEntry(name) {
    if (!this.children.delete(name)) throw gone(name);
  }
  async *values() {
    yield* this.children.values();
  }
}

/* ---------- Files ---------- */
const readText = async (dir, name) => {
  try {
    return await (await (await dir.getFileHandle(name)).getFile()).text();
  } catch (e) {
    if (missing(e)) return null;
    throw e;
  }
};
async function readJson(dir, name, fallback) {
  const text = await readText(dir, name);
  if (text === null) return fallback;
  try {
    return JSON.parse(text);
  } catch (e) {
    throw new Error(`${name} is not valid JSON: ${e.message}`);
  }
}
async function write(dir, name, data) {
  const w = await (await dir.getFileHandle(name, { create: true })).createWritable();
  try {
    await w.write(data);
    await w.close();
  } catch (e) {
    await w.abort?.().catch(() => {});
    throw e;
  }
}
const subdir = async (dir, name) => {
  try {
    return await dir.getDirectoryHandle(name);
  } catch (e) {
    if (missing(e)) return null;
    throw e;
  }
};
async function copyDirectory(from, to) {
  for await (const x of from.values()) {
    if (x.kind === 'directory') await copyDirectory(x, await to.getDirectoryHandle(x.name, { create: true }));
    else await write(to, x.name, await x.getFile());
  }
}
const safeName = (name) =>
  String(name || '')
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '-')
    .replace(/[. ]+$/g, '')
    .trim()
    .slice(0, 80) || 'Untitled project';
async function freshDirectory(parent, name) {
  const base = safeName(name);
  for (let n = 1; ; n++) {
    const at = n === 1 ? base : `${base} (${n})`;
    let free = true;
    for (const get of ['getDirectoryHandle', 'getFileHandle']) {
      try {
        await parent[get](at);
        free = false;
      } catch (e) {
        if (!missing(e)) free = false;
      }
    }
    if (free) return parent.getDirectoryHandle(at, { create: true });
  }
}
const EXTENSION = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'image/svg+xml': 'svg',
  'audio/mpeg': 'mp3',
  'audio/wav': 'wav',
  'video/mp4': 'mp4',
  'application/pdf': 'pdf'
};
export const extension = (type) => EXTENSION[type] || 'bin';
function toBlob(data) {
  if (data instanceof Blob) return data;
  const m = String(data || '').match(/^data:([^;,]+)?(;base64)?,(.*)$/s);
  if (!m) return new Blob([data || '']);
  const s = m[2] ? atob(m[3]) : decodeURIComponent(m[3]);
  const out = m[2] ? Uint8Array.from(s, (c) => c.charCodeAt(0)) : s;
  return new Blob([out], { type: m[1] || 'application/octet-stream' });
}

/* place: 'folder' (on the computer), 'browser' (private storage), 'memory' (this tab), 'sample' (not kept yet). */
export class ProjectStore {
  constructor({
    env = globalThis,
    trust = async () => false,
    validate = () => true,
    summary = () => null,
    changed = () => {}
  } = {}) {
    Object.assign(this, { env, trust, validate, summary, changed });
    this.current = null;
    this.status = { state: 'none' };
    this.old = [];
    this.memory = new Map();
    this.sessionTrust = new Set();
    this.written = new WeakMap();
    this.chain = Promise.resolve();
    this.timer = null;
    this.paused = null;
    this.db = null;
    this.remembers = true;
    this.ready = this.#openDatabase();
  }
  #say(state, extra = {}) {
    this.status = { state, ...extra };
    this.changed();
  }
  id() {
    return this.env.crypto?.randomUUID?.() || `project-${Date.now()}-${Math.random().toString(16).slice(2)}`;
  }

  /* ---------- What this browser remembers ---------- */
  #openDatabase() {
    return new Promise((ok) => {
      if (!this.env.indexedDB) {
        this.remembers = false;
        return ok();
      }
      let request;
      try {
        request = this.env.indexedDB.open(DB, DB_VERSION);
      } catch {
        this.remembers = false;
        return ok();
      }
      request.onupgradeneeded = () => {
        if (!request.result.objectStoreNames.contains(REGISTRY))
          request.result.createObjectStore(REGISTRY, { keyPath: 'id' });
      };
      request.onsuccess = () => {
        this.db = request.result;
        ok();
      };
      request.onerror = () => {
        this.remembers = false;
        ok();
      };
    });
  }
  async #registry(mode, use) {
    await this.ready;
    if (!this.db) return use(null);
    return wait(use(this.db.transaction(REGISTRY, mode).objectStore(REGISTRY)));
  }
  records() {
    return this.#registry('readonly', (s) => (s ? s.getAll() : [...this.memory.values()]));
  }
  record(id) {
    return this.#registry('readonly', (s) => (s ? s.get(id) : this.memory.get(id)));
  }
  async #remember(p) {
    if (p.place === 'sample') return;
    const r = {
      id: p.id,
      name: p.name,
      place: p.place,
      updatedAt: p.updatedAt,
      summary: p.summary || null,
      ...(p.place === 'browser' ? { path: p.dir.name } : { directoryHandle: p.dir })
    };
    if (p.place === 'memory' || (!this.db && (await this.ready, !this.db))) {
      this.memory.set(r.id, r);
      return;
    }
    await this.#registry('readwrite', (s) => s.put(r));
  }
  /* A project that was only opened has not been saved, so the list learns its shape here. */
  async note() {
    const p = this.current;
    const s = p && p.place !== 'sample' && !this.paused && this.summary(p);
    if (s) {
      p.summary = s;
      await this.#remember(p);
    }
  }
  async #forget(id) {
    this.memory.delete(id);
    await this.ready;
    if (this.db) await this.#registry('readwrite', (s) => s.delete(id));
  }
  setLast(id) {
    try {
      this.env.localStorage?.setItem(LAST, id);
    } catch {
      /* Not remembered. */
    }
  }
  last() {
    try {
      return this.env.localStorage?.getItem(LAST) || null;
    } catch {
      return null;
    }
  }

  /* ---------- Places ---------- */
  get canPickFolder() {
    return typeof this.env.showDirectoryPicker === 'function';
  }
  async pickFolder(id) {
    if (!this.canPickFolder)
      throw new Error(
        'This browser cannot open folders. Use Chrome or Edge, or keep the project in this browser and export it.'
      );
    try {
      return await this.env.showDirectoryPicker({ id, mode: 'readwrite', startIn: 'documents' });
    } catch (e) {
      if (aborted(e)) return null;
      throw e;
    }
  }
  /* The browser's private storage, or null when it is missing or cannot be written. */
  browserStorage() {
    return (this.storage ||= (async () => {
      try {
        const root = await (
          await this.env.navigator.storage.getDirectory()
        ).getDirectoryHandle('studio-projects', { create: true });
        await write(root, '.probe', 'ok');
        await root.removeEntry('.probe');
        return root;
      } catch {
        return null;
      }
    })());
  }
  /* Ask the browser not to clear this storage by itself. */
  async persist() {
    try {
      return await this.env.navigator.storage.persist();
    } catch {
      return false;
    }
  }
  async allowed(dir, ask = false) {
    if (!dir) return false;
    if (typeof dir.queryPermission !== 'function') return true;
    const o = { mode: 'readwrite' };
    if ((await dir.queryPermission(o)) === 'granted') return true;
    return ask && typeof dir.requestPermission === 'function'
      ? (await dir.requestPermission(o)) === 'granted'
      : false;
  }
  async #locate(r) {
    if (r.directoryHandle) return r.directoryHandle;
    const root = await this.browserStorage();
    return root && r.path ? subdir(root, r.path) : null;
  }

  /* ---------- Reading and writing ---------- */
  async read(dir, r = {}) {
    const inner = await subdir(dir, META_DIR);
    const meta = inner ? await readJson(inner, META, {}) : {};
    const files = {};
    const disk = {};
    for (const k of PARTS) {
      disk[k] = await readText(dir, FILE[k]);
      files[k] = disk[k] ?? blank[k]();
    }
    if (disk.start === null)
      throw new Error(`The folder “${dir.name}” has no ${FILE.start} file, so it is not a WorkSpec project.`);
    this.written.set(dir, disk);
    const lastValid = inner ? (await readText(inner, LAST_VALID)) || '' : '';
    disk.lastValid = lastValid;
    return {
      ...meta,
      id: meta.id || r.id || this.id(),
      name: meta.name || r.name || dir.name || 'Untitled project',
      settings: meta.settings || {},
      createdAt: meta.createdAt || null,
      updatedAt: meta.updatedAt || null,
      seed: Number.isInteger(meta.seed) ? meta.seed : 1,
      checkpoints: Array.isArray(meta.checkpoints) ? meta.checkpoints : [],
      files,
      lastValid,
      dir,
      place: r.place || 'folder',
      summary: r.summary || null,
      meta
    };
  }
  #metadata(p) {
    const { checkpoints, ...rest } = p.meta || {};
    return {
      ...rest,
      formatVersion: 2,
      id: p.id,
      name: p.name,
      description: p.description || '',
      createdAt: p.createdAt,
      updatedAt: p.updatedAt,
      archived: Boolean(p.archived),
      agentThreadId: p.agentThreadId || null,
      settings: p.settings || {},
      seed: p.seed,
      checkpoints: p.checkpoints.map(({ id, label, createdAt }) => ({ id, label, createdAt }))
    };
  }
  async #write(p) {
    if (!(await this.allowed(p.dir)))
      throw Object.assign(new Error(`Studio no longer has access to the folder “${p.dir?.name}”.`), {
        name: 'NotAllowedError'
      });
    p.updatedAt = new Date().toISOString();
    p.createdAt ||= p.updatedAt;
    const inner = await p.dir.getDirectoryHandle(META_DIR, { create: true });
    const disk = this.written.get(p.dir) || {};
    this.written.set(p.dir, disk);
    for (const k of PARTS)
      if (disk[k] !== p.files[k]) {
        const text = p.files[k];
        await write(p.dir, FILE[k], text);
        disk[k] = text;
      }
    if (p.lastValid && disk.lastValid !== p.lastValid) {
      await write(inner, LAST_VALID, p.lastValid);
      disk.lastValid = p.lastValid;
    }
    await write(inner, META, JSON.stringify(this.#metadata(p), null, 2));
    p.summary = this.summary(p) || p.summary;
    await this.#remember(p);
  }

  /* ---------- Trust ----------
     A project's Changes, Generator and Constraints are JavaScript that Studio runs, so a project is
     trusted in this browser before any of its text reaches an editor, the runtime or the page. */
  trusted() {
    try {
      const v = JSON.parse(this.env.localStorage.getItem(TRUSTED) || '[]');
      return new Set(Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []);
    } catch {
      return new Set();
    }
  }
  isTrusted(id) {
    return Boolean(id) && (this.sessionTrust.has(id) || this.trusted().has(id));
  }
  setTrusted(id, on = true) {
    if (!id) return;
    const all = this.trusted();
    if (on) {
      this.sessionTrust.add(id);
      all.add(id);
    } else {
      this.sessionTrust.delete(id);
      all.delete(id);
    }
    try {
      this.env.localStorage.setItem(TRUSTED, JSON.stringify([...all]));
    } catch {
      /* Remembered for this session only. */
    }
  }

  /* ---------- Projects ---------- */
  /* Everything the list needs without reading whole projects. */
  async list() {
    const all = await Promise.all(
      [...(await this.records()), ...(this.db ? this.memory.values() : [])].map(async (r) => {
        const place = r.place || 'folder';
        const row = {
          id: r.id,
          name: r.name,
          place,
          folder: r.directoryHandle?.name || r.path,
          updatedAt: r.updatedAt || null,
          summary: r.summary
        };
        try {
          const dir = await this.#locate(r);
          if (!dir) return { ...row, gone: true };
          if (!(await this.allowed(dir))) return { ...row, locked: true };
          const inner = await subdir(dir, META_DIR);
          const meta = inner ? await readJson(inner, META, {}) : {};
          if (!inner) await dir.getFileHandle(FILE.start);
          return { ...row, name: meta.name || row.name, updatedAt: meta.updatedAt || row.updatedAt };
        } catch (e) {
          return { ...row, gone: true, error: e.message };
        }
      })
    );
    return all.sort((a, b) => new Date(b.updatedAt || 0) - new Date(a.updatedAt || 0));
  }
  #install(p) {
    this.current = p;
    this.setLast(p.id);
    this.#say(p.place === 'sample' ? 'sample' : 'saved', { at: p.updatedAt });
    return p;
  }
  openSample(sample) {
    return this.flush()
      .catch(() => {})
      .then(() =>
        this.#install({
          id: `sample:${sample.id}`,
          sample: sample.id,
          name: sample.name,
          place: 'sample',
          files: complete(sample.files),
          seed: 1,
          settings: {},
          checkpoints: [],
          lastValid: '',
          dir: null,
          createdAt: null,
          updatedAt: null
        })
      );
  }
  /* Returns the project, or null when the person declined to trust it, or { locked } without permission. */
  async open(id, { ask = false } = {}) {
    try {
      await this.flush();
    } catch {
      /* A folder that cannot be written must not stop someone leaving it. */
    }
    if (this.current?.id === id) return this.current;
    const r = this.memory.get(id) || (await this.record(id));
    if (!r) return null;
    const dir = await this.#locate(r);
    if (!dir) throw new Error(`Studio cannot find “${r.name}”. Its files may have been moved or cleared.`);
    if (!(await this.allowed(dir, ask))) return { locked: true, name: r.name, id };
    let p;
    try {
      p = await this.read(dir, r);
    } catch (e) {
      if (missing(e))
        throw new Error(
          `Studio cannot find the folder “${dir.name}”. It may have been moved, renamed or deleted.`
        );
      throw e;
    }
    if (!this.isTrusted(p.id)) {
      if (!(await this.trust({ name: p.name, folder: dir.name }))) return null;
      this.setTrusted(p.id);
    }
    if (p.id !== id) {
      await this.#forget(id);
      await this.#remember(p);
    }
    return this.#install(p);
  }
  /* A listed project's files, to export without opening it. Nothing in them is run or shown. */
  async peek(id) {
    if (this.current?.id === id) return this.current;
    const r = (await this.record(id)) || this.memory.get(id);
    const dir = r && (await this.#locate(r));
    return dir && (await this.allowed(dir, true)) ? this.read(dir, r) : null;
  }
  async openFolder(picked) {
    const dir = picked || (await this.pickFolder('uaw-open-project'));
    if (!dir) return null;
    if (!(await this.allowed(dir, true))) return { locked: true, name: dir.name };
    const p = await this.read(dir);
    const had = await this.record(p.id);
    const same = had?.directoryHandle
      ? ((await had.directoryHandle.isSameEntry?.(dir).catch(() => false)) ?? had.directoryHandle === dir)
      : false;
    if (had && !same) {
      /* A copied folder carries the original's id. Give the copy its own, so neither replaces the other. */
      if (!(await this.trust({ name: p.name, folder: dir.name, copy: had.name }))) return null;
      p.id = this.id();
      p.meta = { ...p.meta, id: p.id };
      this.setTrusted(p.id);
      await this.#write(p);
      p.copied = true;
    } else if (!this.isTrusted(p.id)) {
      if (!(await this.trust({ name: p.name, folder: dir.name }))) return null;
      this.setTrusted(p.id);
    }
    try {
      await this.flush();
    } catch {
      /* As in open(). */
    }
    await this.#remember(p);
    return this.#install(p);
  }
  /* parent: a directory the person chose. Without one the project stays in this browser. */
  async create({
    name,
    files,
    seed = 1,
    settings = {},
    assets = [],
    parent = null,
    open = true,
    trusted = true,
    extra = {}
  }) {
    const title = String(name || '').trim() || 'Untitled project';
    const now = new Date().toISOString();
    const p = {
      id: this.id(),
      name: title,
      description: '',
      settings: structuredClone(settings),
      seed,
      checkpoints: [],
      files: complete(files),
      lastValid: '',
      createdAt: now,
      updatedAt: now,
      archived: false,
      ...extra
    };
    if (this.validate(p.files.start)) p.lastValid = p.files.start;
    await this.#house(p, parent);
    await this.#write(p);
    if (trusted) this.setTrusted(p.id);
    for (const a of assets) await this.putAsset(a, p);
    if (!open) return p;
    try {
      await this.flush();
    } catch {
      /* As in open(). */
    }
    return this.#install(p);
  }
  async #house(p, parent) {
    if (parent) {
      if (!(await this.allowed(parent, true)))
        throw new Error(`Studio was not given access to “${parent.name}”.`);
      p.place = 'folder';
      p.dir = await freshDirectory(parent, p.name);
      return;
    }
    const root = await this.browserStorage();
    if (root) {
      p.place = 'browser';
      p.dir = await root.getDirectoryHandle(p.id, { create: true });
    } else {
      p.place = 'memory';
      p.dir = new MemoryDirectory(p.id);
    }
  }
  /* Put the open project in a folder, with its checkpoints, images, seed and settings. */
  async saveToFolder(parent) {
    const p = this.current;
    if (!p) return null;
    const dir = parent || (await this.pickFolder('uaw-new-project'));
    if (!dir) return null;
    if (p.place !== 'sample') await this.flush();
    const was = { place: p.place, dir: p.dir };
    if (!(await this.allowed(dir, true))) throw new Error(`Studio was not given access to “${dir.name}”.`);
    const target = await freshDirectory(dir, p.name);
    if (was.dir) await copyDirectory(was.dir, target);
    if (p.place === 'sample') {
      p.id = this.id();
      delete p.sample;
      this.setTrusted(p.id);
    }
    this.written.delete(target);
    p.dir = target;
    p.place = 'folder';
    try {
      await this.#write(p);
    } catch (e) {
      Object.assign(p, was);
      throw e;
    }
    if (was.place === 'browser')
      await (await this.browserStorage())?.removeEntry(was.dir.name, { recursive: true }).catch(() => {});
    if (was.place === 'memory' && this.db) this.memory.delete(p.id);
    return this.#install(p);
  }
  async duplicate(id, parent) {
    const open = this.current?.id === id;
    if (open) await this.flush().catch(() => {});
    const r = open ? null : (await this.record(id)) || this.memory.get(id);
    const dir = open ? this.current.dir : await this.#locate(r);
    if (!dir) throw new Error('Open the project before duplicating it.');
    if (!(await this.allowed(dir, true))) return null;
    const p = await this.read(dir, r || {});
    const copy = { ...p, id: this.id(), name: `${p.name} copy`, meta: { ...p.meta } };
    copy.createdAt = new Date().toISOString();
    await this.#house(copy, parent);
    await copyDirectory(dir, copy.dir);
    await this.#write(copy);
    if (this.isTrusted(p.id)) this.setTrusted(copy.id);
    return copy;
  }
  async rename(id, name) {
    if (this.current?.id === id) {
      this.current.name = name;
      if (this.current.place === 'sample') await this.#adopt(this.current);
      return this.save();
    }
    const r = (await this.record(id)) || this.memory.get(id);
    const dir = r && (await this.#locate(r));
    if (!dir || !(await this.allowed(dir, true))) return null;
    const p = await this.read(dir, r);
    p.name = name;
    await this.#write(p);
    return p;
  }
  /* Forgets a folder. Deletes a project that lives in this browser. */
  async remove(id) {
    const r = (await this.record(id)) || this.memory.get(id);
    if (this.current?.id === id) {
      clearTimeout(this.timer);
      this.timer = null;
      this.current = null;
      this.#say('none');
    }
    await this.#forget(id);
    this.setTrusted(id, false);
    if (r?.place === 'browser')
      await (await this.browserStorage())?.removeEntry(r.path, { recursive: true }).catch((e) => {
        if (!missing(e)) throw e;
      });
    if (this.last() === id) this.setLast('');
  }

  /* ---------- Saving ---------- */
  /* Call after any change to current.files, seed or settings. A sample becomes a project on its first edit. */
  touch({ quiet = false } = {}) {
    const p = this.current;
    if (!p || this.paused || (quiet && p.place === 'sample')) return;
    clearTimeout(this.timer);
    this.dirty = true;
    if (this.status.state !== 'failed' && this.status.state !== 'locked') this.#say('saving');
    this.timer = setTimeout(() => this.save().catch(() => {}), SAVE_DELAY);
  }
  get pending() {
    return Boolean(this.dirty || this.timer) && !this.paused;
  }
  get atRisk() {
    return (
      this.pending ||
      ['failed', 'locked'].includes(this.status.state) ||
      (this.current?.place === 'memory' && Boolean(this.current.updatedAt))
    );
  }
  async #adopt(p) {
    p.id = this.id();
    delete p.sample;
    await this.#house(p, null);
    p.createdAt = new Date().toISOString();
    this.setTrusted(p.id);
    this.setLast(p.id);
    p.adopted = true;
  }
  save() {
    clearTimeout(this.timer);
    this.timer = null;
    const p = this.current;
    if (this.paused || !p) return Promise.resolve(null);
    const run = async () => {
      if (this.paused || this.current !== p) return p;
      try {
        this.dirty = false;
        if (p.place === 'sample') await this.#adopt(p);
        if (this.validate(p.files.start)) p.lastValid = p.files.start;
        await this.#write(p);
        if (this.current === p && !this.timer) this.#say('saved', { at: p.updatedAt });
        return p;
      } catch (error) {
        this.dirty = true;
        if (this.current === p) this.#say(refused(error) ? 'locked' : 'failed', { error });
        throw error;
      }
    };
    return (this.chain = this.chain.then(run, run));
  }
  async flush() {
    if (this.pending) await this.save();
    else await this.chain.catch(() => {});
  }
  /* After access lapsed: must run from a click, because the browser asks the person. */
  async restoreAccess() {
    if (!(await this.allowed(this.current?.dir, true))) return false;
    await this.save();
    return true;
  }

  /* ---------- Checkpoints ---------- */
  async checkpoint(label = 'Checkpoint') {
    const p = this.current;
    if (!p || this.paused) return null;
    await this.save();
    const c = { id: this.id(), label, createdAt: new Date().toISOString() };
    const dir = await (
      await p.dir.getDirectoryHandle(META_DIR, { create: true })
    ).getDirectoryHandle(CHECKPOINTS, { create: true });
    for (const k of PARTS) await write(dir, `${c.id}.${FILE[k]}`, p.files[k]);
    const all = [...p.checkpoints, c];
    const dropped = all.slice(0, -KEPT_CHECKPOINTS);
    p.checkpoints = all.slice(-KEPT_CHECKPOINTS);
    await this.save();
    for (const d of dropped)
      for (const k of PARTS) await dir.removeEntry(`${d.id}.${FILE[k]}`).catch(() => {});
    return c;
  }
  async readCheckpoint(id) {
    const p = this.current;
    const inner = p?.dir && (await subdir(p.dir, META_DIR));
    const dir = inner && (await subdir(inner, CHECKPOINTS));
    if (!dir) return null;
    const files = {};
    for (const k of PARTS) files[k] = await readText(dir, `${id}.${FILE[k]}`);
    return files.start === null ? null : complete(files);
  }
  /* The caller applies the returned files. The state being replaced is kept as a checkpoint first. */
  async restoreCheckpoint(id) {
    const p = this.current;
    if (!p || this.paused) return null;
    const files = await this.readCheckpoint(id);
    if (!files) throw new Error('The files for this checkpoint are missing.');
    await this.checkpoint('Before checkpoint restore');
    return this.current === p ? files : null;
  }

  /* ---------- Images ---------- */
  async #assetList(p) {
    const inner = p?.dir && (await subdir(p.dir, META_DIR));
    const list = inner ? await readJson(inner, ASSET_META, []) : [];
    return Array.isArray(list) ? list : [];
  }
  assets(p = this.current) {
    return this.#assetList(p);
  }
  async readAsset(item, p = this.current) {
    const dir = p?.dir && (await subdir(p.dir, ASSET_DIR));
    if (!dir) return null;
    try {
      const f = await (await dir.getFileHandle(item.fileName)).getFile();
      return f.type === item.mimeType ? f : new Blob([f], { type: item.mimeType });
    } catch (e) {
      if (missing(e)) return null;
      throw e;
    }
  }
  async putAsset({ id, name, mimeType, data }, p = this.current) {
    if (p.place === 'sample') {
      await this.#adopt(p);
      await this.#write(p);
    }
    const blob = toBlob(data);
    const type = mimeType || blob.type || 'application/octet-stream';
    const fileName = `${String(id).replace(/[^a-zA-Z0-9_-]/g, '_')}.${extension(type)}`;
    const old = await this.#assetList(p);
    const was = old.find((x) => x.id === id);
    const dir = await p.dir.getDirectoryHandle(ASSET_DIR, { create: true });
    await write(dir, fileName, blob);
    if (was && was.fileName !== fileName) await dir.removeEntry(was.fileName).catch(() => {});
    const item = {
      ...was,
      id,
      name: name || fileName,
      fileName,
      mimeType: type,
      updatedAt: new Date().toISOString()
    };
    await write(
      await p.dir.getDirectoryHandle(META_DIR, { create: true }),
      ASSET_META,
      JSON.stringify([...old.filter((x) => x.id !== id), item], null, 2)
    );
    return item;
  }
  async removeAsset(id, p = this.current) {
    const list = await this.#assetList(p);
    const item = list.find((x) => x.id === id);
    if (!item) return;
    await (await subdir(p.dir, ASSET_DIR))?.removeEntry(item.fileName).catch((e) => {
      if (!missing(e)) throw e;
    });
    await write(
      await p.dir.getDirectoryHandle(META_DIR, { create: true }),
      ASSET_META,
      JSON.stringify(
        list.filter((x) => x.id !== id),
        null,
        2
      )
    );
  }

  /* ---------- The tutorial borrows the workspace ----------
     The open project is saved and set aside. Nothing typed in a lesson can reach it. */
  async borrow(files) {
    try {
      await this.flush();
    } catch {
      /* Status already shows it. */
    }
    this.paused = { project: this.current, status: this.status };
    this.current = {
      id: 'lesson',
      name: 'Tutorial',
      place: 'lesson',
      files: complete(files),
      seed: 1,
      settings: {},
      checkpoints: []
    };
    this.status = { state: 'lesson' };
    this.changed();
    return this.current;
  }
  giveBack() {
    const held = this.paused;
    if (!held) return null;
    this.paused = null;
    this.current = held.project;
    this.status = held.project ? held.status : { state: 'none' };
    return held.project;
  }

  /* ---------- Projects from earlier versions of Studio ---------- */
  async #oldStore(name) {
    await this.ready;
    return this.db?.objectStoreNames.contains(name)
      ? wait(this.db.transaction(name, 'readonly').objectStore(name).getAll())
      : [];
  }
  async findOld() {
    const known = new Set((await this.records()).map((r) => r.id));
    const found = (await this.#oldStore(OLD_PROJECTS))
      .filter((p) => p?.workSpecDraft || p?.lastValidWorkSpec)
      .map((p) => ({ ...p, from: 'database' }));
    const L = this.env.localStorage;
    try {
      const settings = {};
      const catalog = L.getItem(OLD_CATALOG);
      const validator = L.getItem(OLD_VALIDATOR);
      if (catalog || validator) settings.customMetrics = { catalog, validator };
      try {
        const types = JSON.parse(L.getItem(OLD_TYPES) || '[]');
        if (Array.isArray(types) && types.length) settings.customObjectTypes = types;
      } catch {
        /* Left where it is. */
      }
      const list = JSON.parse(L.getItem(OLD_LIST) || '[]');
      if (Array.isArray(list))
        found.push(
          ...list.map((p) => ({ ...p, settings: { ...settings, ...(p.settings || {}) }, from: 'list' }))
        );
      const draft = L.getItem(OLD_DOCUMENT);
      if (draft)
        found.push({
          id: 'legacy-editor-draft',
          name: 'Recovered editor draft',
          workSpecDraft: draft,
          settings,
          from: 'draft'
        });
      for (let i = 0; i < L.length; i++) {
        const k = L.key(i);
        if (!k?.startsWith(OLD_SHARE)) continue;
        try {
          const v = JSON.parse(L.getItem(k));
          if (v?.payload)
            found.push({
              id: `legacy-share-${k.slice(OLD_SHARE.length)}`,
              name: 'Recovered browser snapshot',
              workSpecDraft: JSON.stringify(v.payload, null, 2),
              settings,
              from: 'share',
              key: k
            });
        } catch {
          /* Left for manual recovery. */
        }
      }
    } catch {
      /* No storage, or nothing readable in it. */
    }
    const seen = new Set();
    this.old = found.filter((p) => {
      const print = `${p.id || ''}:${p.workSpecDraft || p.lastValidWorkSpec || ''}`;
      return !known.has(p.id) && !seen.has(print) && seen.add(print);
    });
    return this.old;
  }
  async #dropOld(p) {
    const L = this.env.localStorage;
    if (p.from === 'database' && this.db) {
      const stores = [OLD_PROJECTS, OLD_ASSETS].filter((s) => this.db.objectStoreNames.contains(s));
      await new Promise((ok, no) => {
        const x = this.db.transaction(stores, 'readwrite');
        x.objectStore(OLD_PROJECTS).delete(p.id);
        if (stores.includes(OLD_ASSETS)) {
          const q = x.objectStore(OLD_ASSETS).index('projectId').openCursor(this.env.IDBKeyRange.only(p.id));
          q.onsuccess = () => {
            if (q.result) {
              q.result.delete();
              q.result.continue();
            }
          };
        }
        x.oncomplete = ok;
        x.onerror = () => no(x.error);
      });
    }
    if (p.from === 'list') {
      L.removeItem(OLD_ASSET_LIST + p.id);
      try {
        const rest = JSON.parse(L.getItem(OLD_LIST) || '[]').filter((x) => x?.id !== p.id);
        if (rest.length) L.setItem(OLD_LIST, JSON.stringify(rest));
        else L.removeItem(OLD_LIST);
      } catch {
        /* Left for manual recovery. */
      }
    }
    if (p.from === 'draft') L.removeItem(OLD_DOCUMENT);
    if (p.from === 'share') L.removeItem(p.key);
    this.old = this.old.filter((x) => x !== p);
    if (!this.old.length) for (const k of [OLD_CATALOG, OLD_VALIDATOR, OLD_TYPES]) L.removeItem(k);
  }
  async removeOld(id) {
    const p = this.old.find((x) => x.id === id);
    if (p) await this.#dropOld(p);
  }
  /* The old copy is deleted only after the new one is written. */
  async bringForward(id, parent) {
    const o = this.old.find((x) => x.id === id);
    if (!o) return null;
    let assets = [];
    if (o.from === 'database')
      assets = (await this.#oldStore(OLD_ASSETS)).filter((a) => a.projectId === o.id);
    else if (o.from === 'list')
      try {
        assets = JSON.parse(this.env.localStorage.getItem(OLD_ASSET_LIST + o.id) || '[]');
      } catch {
        /* No images. */
      }
    const checkpoints = (Array.isArray(o.checkpoints) ? o.checkpoints : []).filter((c) => c.id && c.workSpec);
    const p = await this.create({
      name: o.name,
      files: {
        start: o.workSpecDraft || o.lastValidWorkSpec,
        changes: o.changesDraft,
        generator: o.generatorDraft,
        constraints: o.constraintsDraft
      },
      seed: Number.isInteger(o.seed) ? o.seed : 1,
      settings: o.settings || {},
      assets,
      parent,
      open: false,
      extra: {
        ...(o.id ? { id: o.id } : {}),
        description: o.description || '',
        ...(o.createdAt ? { createdAt: o.createdAt } : {}),
        agentThreadId: o.agentThreadId || null,
        checkpoints
      }
    });
    if (checkpoints.length) {
      const dir = await (
        await p.dir.getDirectoryHandle(META_DIR, { create: true })
      ).getDirectoryHandle(CHECKPOINTS, { create: true });
      for (const c of checkpoints)
        for (const [k, was] of [
          ['start', 'workSpec'],
          ['changes', 'changes'],
          ['generator', 'generator'],
          ['constraints', 'constraints']
        ])
          if (typeof c[was] === 'string') await write(dir, `${c.id}.${FILE[k]}`, c[was]);
    }
    await this.#dropOld(o);
    return p;
  }
}
