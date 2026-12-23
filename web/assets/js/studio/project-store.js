/* Where projects live. A project is a directory of four files plus a .uaw folder. The directory is
   a folder on the computer, a folder in the browser's private storage, or, if neither can be written,
   memory in this tab. All three answer to the same small directory interface, so one set of code
   reads, writes, copies and restores them. Nothing here touches the page. */

const DATABASE = 'uaw-playground-v2';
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
const complete = (files = {}) => Object.fromEntries(PARTS.map((key) => [key, files[key] ?? blank[key]()]));
const missing = (event) => event?.name === 'NotFoundError';
const aborted = (event) => event?.name === 'AbortError';
const refused = (event) => event?.name === 'NotAllowedError' || event?.name === 'SecurityError';
const wait = (request) =>
  new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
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
      write: async (value) => {
        next.push(value);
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
  getDirectoryHandle(name, options = {}) {
    return this.#get(name, 'directory', () => new MemoryDirectory(name), options.create);
  }
  getFileHandle(name, options = {}) {
    return this.#get(name, 'file', () => new MemoryFile(name), options.create);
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
  } catch (error) {
    if (missing(error)) return null;
    throw error;
  }
};
async function readJson(dir, name, fallback) {
  const text = await readText(dir, name);
  if (text === null) return fallback;
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new Error(`${name} is not valid JSON: ${error.message}`);
  }
}
async function write(dir, name, data) {
  const writer = await (await dir.getFileHandle(name, { create: true })).createWritable();
  try {
    await writer.write(data);
    await writer.close();
  } catch (error) {
    await writer.abort?.().catch(() => {});
    throw error;
  }
}
const subdir = async (dir, name) => {
  try {
    return await dir.getDirectoryHandle(name);
  } catch (error) {
    if (missing(error)) return null;
    throw error;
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
      } catch (error) {
        if (!missing(error)) free = false;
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
  const match = String(data || '').match(/^data:([^;,]+)?(;base64)?,(.*)$/s);
  if (!match) return new Blob([data || '']);
  const s = match[2] ? atob(match[3]) : decodeURIComponent(match[3]);
  const out = match[2] ? Uint8Array.from(s, (c) => c.charCodeAt(0)) : s;
  return new Blob([out], { type: match[1] || 'application/octet-stream' });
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
    return new Promise((resolve) => {
      if (!this.env.indexedDB) {
        this.remembers = false;
        return resolve();
      }
      let request;
      try {
        request = this.env.indexedDB.open(DATABASE, DB_VERSION);
      } catch {
        this.remembers = false;
        return resolve();
      }
      request.onupgradeneeded = () => {
        if (!request.result.objectStoreNames.contains(REGISTRY))
          request.result.createObjectStore(REGISTRY, { keyPath: 'id' });
      };
      request.onsuccess = () => {
        this.db = request.result;
        resolve();
      };
      request.onerror = () => {
        this.remembers = false;
        resolve();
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
  async #remember(project) {
    if (project.place === 'sample') return;
    const record = {
      id: project.id,
      name: project.name,
      place: project.place,
      updatedAt: project.updatedAt,
      summary: project.summary || null,
      ...(project.place === 'browser' ? { path: project.dir.name } : { directoryHandle: project.dir })
    };
    if (project.place === 'memory' || (!this.db && (await this.ready, !this.db))) {
      this.memory.set(record.id, record);
      return;
    }
    await this.#registry('readwrite', (s) => s.put(record));
  }
  /* A project that was only opened has not been saved, so the list learns its shape here. */
  async note() {
    const project = this.current;
    const s = project && project.place !== 'sample' && !this.paused && this.summary(project);
    if (s) {
      project.summary = s;
      await this.#remember(project);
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
    } catch (error) {
      if (aborted(error)) return null;
      throw error;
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
    const access = { mode: 'readwrite' };
    if ((await dir.queryPermission(access)) === 'granted') return true;
    return ask && typeof dir.requestPermission === 'function'
      ? (await dir.requestPermission(access)) === 'granted'
      : false;
  }
  async #locate(record) {
    if (record.directoryHandle) return record.directoryHandle;
    const root = await this.browserStorage();
    return root && record.path ? subdir(root, record.path) : null;
  }

  /* ---------- Reading and writing ---------- */
  async read(dir, project = {}) {
    const inner = await subdir(dir, META_DIR);
    const meta = inner ? await readJson(inner, META, {}) : {};
    const files = {};
    const disk = {};
    for (const key of PARTS) {
      disk[key] = await readText(dir, FILE[key]);
      files[key] = disk[key] ?? blank[key]();
    }
    if (disk.start === null)
      throw new Error(`The folder “${dir.name}” has no ${FILE.start} file, so it is not a WorkSpec project.`);
    this.written.set(dir, disk);
    const lastValid = inner ? (await readText(inner, LAST_VALID)) || '' : '';
    disk.lastValid = lastValid;
    return {
      ...meta,
      id: meta.id || project.id || this.id(),
      name: meta.name || project.name || dir.name || 'Untitled project',
      settings: meta.settings || {},
      createdAt: meta.createdAt || null,
      updatedAt: meta.updatedAt || null,
      seed: Number.isInteger(meta.seed) ? meta.seed : 1,
      checkpoints: Array.isArray(meta.checkpoints) ? meta.checkpoints : [],
      files,
      lastValid,
      dir,
      place: project.place || 'folder',
      summary: project.summary || null,
      meta
    };
  }
  #metadata(project) {
    const { checkpoints, ...rest } = project.meta || {};
    return {
      ...rest,
      formatVersion: 2,
      id: project.id,
      name: project.name,
      description: project.description || '',
      createdAt: project.createdAt,
      updatedAt: project.updatedAt,
      archived: Boolean(project.archived),
      agentThreadId: project.agentThreadId || null,
      settings: project.settings || {},
      seed: project.seed,
      checkpoints: project.checkpoints.map(({ id, label, createdAt }) => ({ id, label, createdAt }))
    };
  }
  async #write(project) {
    if (!(await this.allowed(project.dir)))
      throw Object.assign(new Error(`Studio no longer has access to the folder “${project.dir?.name}”.`), {
        name: 'NotAllowedError'
      });
    project.updatedAt = new Date().toISOString();
    project.createdAt ||= project.updatedAt;
    const inner = await project.dir.getDirectoryHandle(META_DIR, { create: true });
    const disk = this.written.get(project.dir) || {};
    this.written.set(project.dir, disk);
    for (const part of PARTS)
      if (disk[part] !== project.files[part]) {
        const text = project.files[part];
        await write(project.dir, FILE[part], text);
        disk[part] = text;
      }
    if (project.lastValid && disk.lastValid !== project.lastValid) {
      await write(inner, LAST_VALID, project.lastValid);
      disk.lastValid = project.lastValid;
    }
    await write(inner, META, JSON.stringify(this.#metadata(project), null, 2));
    project.summary = this.summary(project) || project.summary;
    await this.#remember(project);
  }

  /* ---------- Trust ----------
     A project's Changes, Generator and Constraints are JavaScript that Studio runs, so a project is
     trusted in this browser before any of its text reaches an editor, the runtime or the page. */
  trusted() {
    try {
      const value = JSON.parse(this.env.localStorage.getItem(TRUSTED) || '[]');
      return new Set(Array.isArray(value) ? value.filter((x) => typeof x === 'string') : []);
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
      [...(await this.records()), ...(this.db ? this.memory.values() : [])].map(async (project) => {
        const place = project.place || 'folder';
        const row = {
          id: project.id,
          name: project.name,
          place,
          folder: project.directoryHandle?.name || project.path,
          updatedAt: project.updatedAt || null,
          summary: project.summary
        };
        try {
          const dir = await this.#locate(project);
          if (!dir) return { ...row, gone: true };
          if (!(await this.allowed(dir))) return { ...row, locked: true };
          const inner = await subdir(dir, META_DIR);
          const meta = inner ? await readJson(inner, META, {}) : {};
          if (!inner) await dir.getFileHandle(FILE.start);
          return { ...row, name: meta.name || row.name, updatedAt: meta.updatedAt || row.updatedAt };
        } catch (error) {
          return { ...row, gone: true, error: error.message };
        }
      })
    );
    return all.sort((a, b) => new Date(b.updatedAt || 0) - new Date(a.updatedAt || 0));
  }
  #install(project) {
    this.current = project;
    this.setLast(project.id);
    this.#say(project.place === 'sample' ? 'sample' : 'saved', { at: project.updatedAt });
    return project;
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
    const record = this.memory.get(id) || (await this.record(id));
    if (!record) return null;
    const dir = await this.#locate(record);
    if (!dir)
      throw new Error(`Studio cannot find “${record.name}”. Its files may have been moved or cleared.`);
    if (!(await this.allowed(dir, ask))) return { locked: true, name: record.name, id };
    let project;
    try {
      project = await this.read(dir, record);
    } catch (error) {
      if (missing(error))
        throw new Error(
          `Studio cannot find the folder “${dir.name}”. It may have been moved, renamed or deleted.`
        );
      throw error;
    }
    if (!this.isTrusted(project.id)) {
      if (!(await this.trust({ name: project.name, folder: dir.name }))) return null;
      this.setTrusted(project.id);
    }
    if (project.id !== id) {
      await this.#forget(id);
      await this.#remember(project);
    }
    return this.#install(project);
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
    const project = await this.read(dir);
    const had = await this.record(project.id);
    const same = had?.directoryHandle
      ? ((await had.directoryHandle.isSameEntry?.(dir).catch(() => false)) ?? had.directoryHandle === dir)
      : false;
    if (had && !same) {
      /* A copied folder carries the original's id. Give the copy its own, so neither replaces the other. */
      if (!(await this.trust({ name: project.name, folder: dir.name, copy: had.name }))) return null;
      project.id = this.id();
      project.meta = { ...project.meta, id: project.id };
      this.setTrusted(project.id);
      await this.#write(project);
      project.copied = true;
    } else if (!this.isTrusted(project.id)) {
      if (!(await this.trust({ name: project.name, folder: dir.name }))) return null;
      this.setTrusted(project.id);
    }
    try {
      await this.flush();
    } catch {
      /* As in open(). */
    }
    await this.#remember(project);
    return this.#install(project);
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
    const project = {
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
    if (this.validate(project.files.start)) project.lastValid = project.files.start;
    await this.#house(project, parent);
    await this.#write(project);
    if (trusted) this.setTrusted(project.id);
    for (const asset of assets) await this.putAsset(asset, project);
    if (!open) return project;
    try {
      await this.flush();
    } catch {
      /* As in open(). */
    }
    return this.#install(project);
  }
  async #house(project, parent) {
    if (parent) {
      if (!(await this.allowed(parent, true)))
        throw new Error(`Studio was not given access to “${parent.name}”.`);
      project.place = 'folder';
      project.dir = await freshDirectory(parent, project.name);
      return;
    }
    const root = await this.browserStorage();
    if (root) {
      project.place = 'browser';
      project.dir = await root.getDirectoryHandle(project.id, { create: true });
    } else {
      project.place = 'memory';
      project.dir = new MemoryDirectory(project.id);
    }
  }
  /* Put the open project in a folder, with its checkpoints, images, seed and settings. */
  async saveToFolder(parent) {
    const project = this.current;
    if (!project) return null;
    const dir = parent || (await this.pickFolder('uaw-new-project'));
    if (!dir) return null;
    if (project.place !== 'sample') await this.flush();
    const was = { place: project.place, dir: project.dir };
    if (!(await this.allowed(dir, true))) throw new Error(`Studio was not given access to “${dir.name}”.`);
    const target = await freshDirectory(dir, project.name);
    if (was.dir) await copyDirectory(was.dir, target);
    if (project.place === 'sample') {
      project.id = this.id();
      delete project.sample;
      this.setTrusted(project.id);
    }
    this.written.delete(target);
    project.dir = target;
    project.place = 'folder';
    try {
      await this.#write(project);
    } catch (error) {
      Object.assign(project, was);
      throw error;
    }
    if (was.place === 'browser')
      await (await this.browserStorage())?.removeEntry(was.dir.name, { recursive: true }).catch(() => {});
    if (was.place === 'memory' && this.db) this.memory.delete(project.id);
    return this.#install(project);
  }
  async duplicate(id, parent) {
    const open = this.current?.id === id;
    if (open) await this.flush().catch(() => {});
    const record = open ? null : (await this.record(id)) || this.memory.get(id);
    const dir = open ? this.current.dir : await this.#locate(record);
    if (!dir) throw new Error('Open the project before duplicating it.');
    if (!(await this.allowed(dir, true))) return null;
    const project = await this.read(dir, record || {});
    const copy = { ...project, id: this.id(), name: `${project.name} copy`, meta: { ...project.meta } };
    copy.createdAt = new Date().toISOString();
    await this.#house(copy, parent);
    await copyDirectory(dir, copy.dir);
    await this.#write(copy);
    if (this.isTrusted(project.id)) this.setTrusted(copy.id);
    return copy;
  }
  async rename(id, name) {
    if (this.current?.id === id) {
      this.current.name = name;
      if (this.current.place === 'sample') await this.#adopt(this.current);
      return this.save();
    }
    const record = (await this.record(id)) || this.memory.get(id);
    const dir = record && (await this.#locate(record));
    if (!dir || !(await this.allowed(dir, true))) return null;
    const project = await this.read(dir, record);
    project.name = name;
    await this.#write(project);
    return project;
  }
  /* Forgets a folder. Deletes a project that lives in this browser. */
  async remove(id) {
    const project = (await this.record(id)) || this.memory.get(id);
    if (this.current?.id === id) {
      clearTimeout(this.timer);
      this.timer = null;
      this.current = null;
      this.#say('none');
    }
    await this.#forget(id);
    this.setTrusted(id, false);
    if (project?.place === 'browser')
      await (await this.browserStorage())?.removeEntry(project.path, { recursive: true }).catch((event) => {
        if (!missing(event)) throw event;
      });
    if (this.last() === id) this.setLast('');
  }

  /* ---------- Saving ---------- */
  /* Call after any change to current.files, seed or settings. A sample becomes a project on its first edit. */
  touch({ quiet = false } = {}) {
    const project = this.current;
    if (!project || this.paused || (quiet && project.place === 'sample')) return;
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
  async #adopt(project) {
    project.id = this.id();
    delete project.sample;
    await this.#house(project, null);
    project.createdAt = new Date().toISOString();
    this.setTrusted(project.id);
    this.setLast(project.id);
    project.adopted = true;
  }
  save() {
    clearTimeout(this.timer);
    this.timer = null;
    const project = this.current;
    if (this.paused || !project) return Promise.resolve(null);
    const run = async () => {
      if (this.paused || this.current !== project) return project;
      try {
        this.dirty = false;
        if (project.place === 'sample') await this.#adopt(project);
        if (this.validate(project.files.start)) project.lastValid = project.files.start;
        await this.#write(project);
        if (this.current === project && !this.timer) this.#say('saved', { at: project.updatedAt });
        return project;
      } catch (error) {
        this.dirty = true;
        if (this.current === project) this.#say(refused(error) ? 'locked' : 'failed', { error });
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
    const project = this.current;
    if (!project || this.paused) return null;
    await this.save();
    const checkpoint = { id: this.id(), label, createdAt: new Date().toISOString() };
    const dir = await (
      await project.dir.getDirectoryHandle(META_DIR, { create: true })
    ).getDirectoryHandle(CHECKPOINTS, { create: true });
    for (const key of PARTS) await write(dir, `${checkpoint.id}.${FILE[key]}`, project.files[key]);
    const all = [...project.checkpoints, checkpoint];
    const dropped = all.slice(0, -KEPT_CHECKPOINTS);
    project.checkpoints = all.slice(-KEPT_CHECKPOINTS);
    await this.save();
    for (const d of dropped)
      for (const key of PARTS) await dir.removeEntry(`${d.id}.${FILE[key]}`).catch(() => {});
    return checkpoint;
  }
  async readCheckpoint(id) {
    const p = this.current;
    const inner = p?.dir && (await subdir(p.dir, META_DIR));
    const dir = inner && (await subdir(inner, CHECKPOINTS));
    if (!dir) return null;
    const files = {};
    for (const key of PARTS) files[key] = await readText(dir, `${id}.${FILE[key]}`);
    return files.start === null ? null : complete(files);
  }
  /* The caller applies the returned files. The state being replaced is kept as a checkpoint first. */
  async restoreCheckpoint(id) {
    const project = this.current;
    if (!project || this.paused) return null;
    const files = await this.readCheckpoint(id);
    if (!files) throw new Error('The files for this checkpoint are missing.');
    await this.checkpoint('Before checkpoint restore');
    return this.current === project ? files : null;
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
    } catch (error) {
      if (missing(error)) return null;
      throw error;
    }
  }
  async putAsset({ id, name, mimeType, data }, project = this.current) {
    if (project.place === 'sample') {
      await this.#adopt(project);
      await this.#write(project);
    }
    const blob = toBlob(data);
    const type = mimeType || blob.type || 'application/octet-stream';
    const fileName = `${String(id).replace(/[^a-zA-Z0-9_-]/g, '_')}.${extension(type)}`;
    const old = await this.#assetList(project);
    const was = old.find((x) => x.id === id);
    const dir = await project.dir.getDirectoryHandle(ASSET_DIR, { create: true });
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
      await project.dir.getDirectoryHandle(META_DIR, { create: true }),
      ASSET_META,
      JSON.stringify([...old.filter((x) => x.id !== id), item], null, 2)
    );
    return item;
  }
  async removeAsset(id, project = this.current) {
    const list = await this.#assetList(project);
    const item = list.find((x) => x.id === id);
    if (!item) return;
    await (await subdir(project.dir, ASSET_DIR))?.removeEntry(item.fileName).catch((event) => {
      if (!missing(event)) throw event;
    });
    await write(
      await project.dir.getDirectoryHandle(META_DIR, { create: true }),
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
    const event = this.env.localStorage;
    try {
      const settings = {};
      const catalog = event.getItem(OLD_CATALOG);
      const validator = event.getItem(OLD_VALIDATOR);
      if (catalog || validator) settings.customMetrics = { catalog, validator };
      try {
        const types = JSON.parse(event.getItem(OLD_TYPES) || '[]');
        if (Array.isArray(types) && types.length) settings.customObjectTypes = types;
      } catch {
        /* Left where it is. */
      }
      const list = JSON.parse(event.getItem(OLD_LIST) || '[]');
      if (Array.isArray(list))
        found.push(
          ...list.map((project) => ({
            ...project,
            settings: { ...settings, ...(project.settings || {}) },
            from: 'list'
          }))
        );
      const draft = event.getItem(OLD_DOCUMENT);
      if (draft)
        found.push({
          id: 'legacy-editor-draft',
          name: 'Recovered editor draft',
          workSpecDraft: draft,
          settings,
          from: 'draft'
        });
      for (let i = 0; i < event.length; i++) {
        const key = event.key(i);
        if (!key?.startsWith(OLD_SHARE)) continue;
        try {
          const value = JSON.parse(event.getItem(key));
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
    this.old = found.filter((p) => {
      const print = `${p.id || ''}:${p.workSpecDraft || p.lastValidWorkSpec || ''}`;
      return !known.has(p.id) && !seen.has(print) && seen.add(print);
    });
    return this.old;
  }
  async #dropOld(event) {
    const storage = this.env.localStorage;
    if (event.from === 'database' && this.db) {
      const stores = [OLD_PROJECTS, OLD_ASSETS].filter((s) => this.db.objectStoreNames.contains(s));
      await new Promise((resolve, reject) => {
        const transaction = this.db.transaction(stores, 'readwrite');
        transaction.objectStore(OLD_PROJECTS).delete(event.id);
        if (stores.includes(OLD_ASSETS)) {
          const request = transaction
            .objectStore(OLD_ASSETS)
            .index('projectId')
            .openCursor(this.env.IDBKeyRange.only(event.id));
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
    if (event.from === 'list') {
      storage.removeItem(OLD_ASSET_LIST + event.id);
      try {
        const rest = JSON.parse(storage.getItem(OLD_LIST) || '[]').filter((x) => x?.id !== event.id);
        if (rest.length) storage.setItem(OLD_LIST, JSON.stringify(rest));
        else storage.removeItem(OLD_LIST);
      } catch {
        /* Left for manual recovery. */
      }
    }
    if (event.from === 'draft') storage.removeItem(OLD_DOCUMENT);
    if (event.from === 'share') storage.removeItem(event.key);
    this.old = this.old.filter((x) => x !== event);
    if (!this.old.length) for (const key of [OLD_CATALOG, OLD_VALIDATOR, OLD_TYPES]) storage.removeItem(key);
  }
  async removeOld(id) {
    const p = this.old.find((x) => x.id === id);
    if (p) await this.#dropOld(p);
  }
  /* The old copy is deleted only after the new one is written. */
  async bringForward(id, parent) {
    const old = this.old.find((x) => x.id === id);
    if (!old) return null;
    let assets = [];
    if (old.from === 'database')
      assets = (await this.#oldStore(OLD_ASSETS)).filter((a) => a.projectId === old.id);
    else if (old.from === 'list')
      try {
        assets = JSON.parse(this.env.localStorage.getItem(OLD_ASSET_LIST + old.id) || '[]');
      } catch {
        /* No images. */
      }
    const checkpoints = (Array.isArray(old.checkpoints) ? old.checkpoints : []).filter(
      (c) => c.id && c.workSpec
    );
    const project = await this.create({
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
    await this.#dropOld(old);
    return project;
  }
}
