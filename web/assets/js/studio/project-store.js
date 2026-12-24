/* Where projects live. A project is a directory of four files plus a .uaw folder. The directory is
   a folder on the computer, a folder in the browser's private storage, or, if neither can be written,
   memory in this tab. All three answer to the same small directory interface, so one set of code
   reads, writes, copies and restores them. Nothing here touches the page. */
import {
  wait,
  aborted,
  write,
  subdir,
  readJson,
  readText,
  missing,
  freshDirectory,
  MemoryDirectory,
  copyDirectory,
  refused,
  toBlob,
  extension
} from './directories.js';
import { META_DIR, PARTS, FILE, blank, complete, CHECKPOINTS } from './project-files.js';
import { findOldProjects, bringForward, dropOldProject } from './old-projects.js';

const DATABASE = 'uaw-playground-v2';
const DB_VERSION = 4;
const REGISTRY = 'project-registry';
const META = 'project.json';
const LAST_VALID = 'last-valid-start.workspec.json';
const ASSET_DIR = 'assets';
const ASSET_META = 'assets.json';
const KEPT_CHECKPOINTS = 20;
const TYPING_PAUSE = 500;
const TRUSTED = 'uaw:trusted-projects';
const LAST = 'uaw:last-project';
const UNSAVED = 'uaw:unsaved:';
/* The lock for a project that is being made, before it has an id of its own. */
const NEW = 'new';
const CHANNEL = 'uaw-studio-projects';
/* The stored project is not the one this tab last read or wrote. Nothing was overwritten. */
export class NewerVersion extends Error {
  constructor(gone) {
    super(
      gone ? 'The project is no longer where Studio kept it.' : 'The project was changed somewhere else.'
    );
    this.name = 'NewerVersionError';
    this.gone = Boolean(gone);
  }
}

/* place: 'folder' (on the computer), 'browser' (private storage), 'memory' (this tab), 'sample' (not kept yet). */
export class ProjectStore {
  constructor({
    env = globalThis,
    trust = async () => false,
    validate = () => true,
    summary = () => null,
    changed = () => {},
    settle = () => {},
    loaded = () => {},
    clashed = () => {},
    heard = () => {}
  } = {}) {
    /* settle: finish what is half typed. loaded: a newer version was read. clashed: it was, but there is
       unsaved work here. heard: another tab changed the list of projects. */
    Object.assign(this, { env, trust, validate, summary, changed, settle, loaded, clashed, heard });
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
    this.clash = null;
    this.ready = this.#openDatabase();
    this.#listen();
  }
  /* ---------- Other tabs ---------- */
  #listen() {
    if (typeof this.env.BroadcastChannel !== 'function') return;
    this.channel = new this.env.BroadcastChannel(CHANNEL);
    this.channel.onmessage = ({ data }) => {
      if (data?.id && data.id === this.current?.id) this.check();
      this.heard(data);
    };
    this.channel.unref?.();
  }
  #tell(id) {
    try {
      this.channel?.postMessage({ id });
    } catch {
      /* The revision is still checked before the next write. */
    }
  }
  /* One tab at a time reads and writes a stored project. */
  #alone(id, work) {
    const locks = this.env.navigator?.locks;
    return locks ? locks.request(`uaw-project:${id}`, work) : work();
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
  async read(dir, project = {}, { peek = false } = {}) {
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
    if (!peek) this.written.set(dir, disk);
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
      revision: Number.isInteger(meta.revision) ? meta.revision : 0,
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
      revision: project.revision,
      checkpoints: project.checkpoints.map(({ id, label, createdAt }) => ({ id, label, createdAt }))
    };
  }
  /* What is stored now, compared with what this tab last read or wrote. Editors, Git and other tabs all
     change these files, so this is asked before every write. */
  async #isNewer(project) {
    const known = this.written.get(project.dir);
    if (!known) return false;
    const start = await readText(project.dir, FILE.start);
    const inner = await subdir(project.dir, META_DIR);
    if (start === null && !inner) throw Object.assign(new Error('Not there.'), { name: 'NotFoundError' });
    const meta = inner ? await readJson(inner, META, null).catch(() => null) : null;
    if (meta && (Number.isInteger(meta.revision) ? meta.revision : 0) !== project.revision) return true;
    let newer = false;
    for (const part of PARTS) {
      const text = part === 'start' ? start : await readText(project.dir, FILE[part]);
      if (text === null) known[part] = null;
      else if (text !== known[part]) newer = true;
    }
    return newer;
  }
  async #write(project) {
    if (!(await this.allowed(project.dir)))
      throw Object.assign(new Error(`Studio no longer has access to the folder “${project.dir?.name}”.`), {
        name: 'NotAllowedError'
      });
    await this.#alone(project.id, async () => {
      if (await this.#isNewer(project)) throw new NewerVersion();
      const updatedAt = new Date().toISOString();
      const inner = await project.dir.getDirectoryHandle(META_DIR, { create: true });
      const disk = this.written.get(project.dir) || {};
      this.written.set(project.dir, disk);
      /* The sources go first, so they are safe even if the page closes a moment later. */
      for (const part of PARTS)
        if (disk[part] !== project.files[part]) {
          const text = project.files[part];
          await write(project.dir, FILE[part], text);
          disk[part] = text;
        }
      project.updatedAt = updatedAt;
      project.createdAt ||= updatedAt;
      const next = { ...project, revision: (project.revision || 0) + 1 };
      await write(inner, META, JSON.stringify(this.#metadata(next), null, 2));
      project.revision = next.revision;
      if (disk.start !== project.lastValid && this.validate(disk.start)) project.lastValid = disk.start;
      if (project.lastValid && disk.lastValid !== project.lastValid) {
        await write(inner, LAST_VALID, project.lastValid);
        disk.lastValid = project.lastValid;
      }
    });
    project.summary = this.summary(project) || project.summary;
    await this.#remember(project);
    this.#tell(project.id);
  }

  /* ---------- When something else changed the project ---------- */
  /* Another tab may have moved the project to a folder. */
  async #follow(project) {
    const record = await this.record(project.id);
    const dir = record && (await this.#locate(record).catch(() => null));
    if (!dir || (await dir.isSameEntry?.(project.dir).catch(() => false))) return false;
    if (!(await this.allowed(dir))) return false;
    this.written.set(dir, this.written.get(project.dir));
    Object.assign(project, { dir, place: record.place });
    return true;
  }
  /* Reads the stored version when it is newer. Called when the window gets the focus back and when
     another tab saves. Unsaved work here is never replaced: then the person chooses. */
  check() {
    const project = this.current;
    if (!project?.dir || this.paused || project.place === 'memory' || this.clash)
      return Promise.resolve(false);
    const run = async () => {
      if (this.current !== project || this.paused || this.clash) return false;
      try {
        if (!(await this.allowed(project.dir))) return false;
        this.settle();
        const look = () => this.#alone(project.id, () => this.#isNewer(project));
        const newer = await look().catch(async (error) => {
          if (!missing(error)) throw error;
          if (await this.#follow(project)) return look();
          throw new NewerVersion(true);
        });
        if (!newer) return false;
        if (this.dirty) throw new NewerVersion();
        await this.#take(project);
        return true;
      } catch (error) {
        if (error instanceof NewerVersion) this.#clash(project, error);
        return false;
      }
    };
    return (this.chain = this.chain.then(run, run));
  }
  #clash(project, error) {
    if (this.current !== project || this.clash) return;
    this.dirty = true;
    this.clash = error;
    this.#say('newer', { error });
    this.clashed(project, error);
  }
  async #take(project) {
    const outside = project.revision;
    const fresh = await this.#alone(project.id, () => this.read(project.dir, project));
    const next = Object.fromEntries(
      PARTS.filter((part) => fresh.files[part] !== project.files[part]).map((part) => [
        part,
        fresh.files[part]
      ])
    );
    const { name, settings, seed, revision, checkpoints, updatedAt, lastValid, meta } = fresh;
    Object.assign(project, { name, settings, seed, revision, checkpoints, updatedAt, lastValid, meta });
    this.dirty = false;
    this.clash = null;
    this.loaded(project, next, { tab: outside !== revision });
    Object.assign(project.files, next);
    this.dirty = false;
    this.#say('saved', { at: updatedAt });
  }
  /* The files as they are stored now. */
  async stored() {
    const project = this.current;
    return (await this.#alone(project.id, () => this.read(project.dir, project, { peek: true }))).files;
  }
  /* Load the newer version. The one here is kept as a checkpoint of the stored project first. */
  async loadNewer() {
    const project = this.current;
    if (!project || !this.clash) return null;
    const checkpoint = {
      id: this.id(),
      label: 'My version, before loading the newer one',
      createdAt: new Date().toISOString()
    };
    await this.#alone(project.id, () => this.#keep(project, checkpoint, project.files));
    await this.#take(project);
    this.#forgetUnsaved(project.id);
    return project;
  }
  /* Adds a checkpoint to the stored project and changes nothing else in it. */
  async #keep(project, checkpoint, files) {
    const inner = await project.dir.getDirectoryHandle(META_DIR, { create: true });
    const dir = await inner.getDirectoryHandle(CHECKPOINTS, { create: true });
    for (const key of PARTS) await write(dir, `${checkpoint.id}.${FILE[key]}`, files[key]);
    const meta = await readJson(inner, META, {});
    const list = [...(Array.isArray(meta.checkpoints) ? meta.checkpoints : []), checkpoint];
    const revision = (Number.isInteger(meta.revision) ? meta.revision : 0) + 1;
    await write(inner, META, JSON.stringify({ ...meta, revision, checkpoints: list }, null, 2));
    return { list, revision };
  }
  /* Keep the version here as a project of its own, with the images. The newer one stays as it is. */
  async keepMine() {
    const project = this.current;
    if (!project || !this.clash) return null;
    const copy = {
      ...project,
      files: { ...project.files },
      meta: { ...project.meta },
      id: this.id(),
      name: `${project.name} copy`,
      revision: 0,
      createdAt: new Date().toISOString()
    };
    await this.#house(copy, null);
    await copyDirectory(project.dir, copy.dir).catch((error) => {
      if (!missing(error)) throw error;
    });
    await this.#write(copy);
    this.setTrusted(copy.id);
    this.#forgetUnsaved(project.id);
    this.dirty = false;
    return this.#install(copy);
  }

  /* ---------- Work that was not written when the page closed ----------
     Writing a file takes a moment, and a page that closes does not get one. What is unsaved then goes
     to localStorage, which is written at once, and into the project when it is next opened. */
  journal() {
    const project = this.paused ? this.paused.project : this.current;
    if (!project) return true;
    if (!this.dirty && !this.writing) return true;
    const { id, name, files, seed, settings, revision = 0 } = project;
    try {
      this.env.localStorage.setItem(
        UNSAVED + id,
        JSON.stringify({ id, name, files, seed, settings, revision, at: new Date().toISOString() })
      );
      return true;
    } catch {
      return false;
    }
  }
  #unsaved(id) {
    try {
      const kept = JSON.parse(this.env.localStorage.getItem(UNSAVED + id));
      return kept && typeof kept.files?.start === 'string' ? kept : null;
    } catch {
      return null;
    }
  }
  #forgetUnsaved(id) {
    try {
      this.env.localStorage?.removeItem(UNSAVED + id);
    } catch {
      /* Nothing was kept. */
    }
  }
  /* Puts what was unsaved into a project that was just read. When the stored one has moved on, it becomes
     a checkpoint instead. */
  async #recover(project) {
    const kept = this.#unsaved(project.id);
    if (!kept) return;
    const files = complete(kept.files);
    const same = PARTS.every((part) => files[part] === project.files[part]);
    if (same) return this.#forgetUnsaved(project.id);
    if (kept.revision === project.revision) {
      Object.assign(project, { files, seed: kept.seed, settings: kept.settings || project.settings });
      project.recovered = 'files';
      return;
    }
    const checkpoint = { id: this.id(), label: 'Unsaved work from another visit', createdAt: kept.at };
    const { list, revision } = await this.#alone(project.id, () => this.#keep(project, checkpoint, files));
    Object.assign(project, { checkpoints: list, revision, recovered: 'checkpoint' });
    this.#forgetUnsaved(project.id);
  }
  /* A sample that was changed for the first time may have closed before it became a project. Then no
     project has the id its work was kept under. The lock keeps a second tab from taking a sample that
     the first is still making a project of. */
  recoverNew() {
    return this.#alone(NEW, async () => {
      const keys = Object.keys(this.env.localStorage || {}).filter((key) => key.startsWith(UNSAVED));
      for (const id of keys.map((key) => key.slice(UNSAVED.length))) {
        if (await this.record(id)) continue;
        const kept = this.#unsaved(id);
        if (kept) {
          const { name, files, seed, settings } = kept;
          const project = await this.create({ name, files, seed, settings, open: false });
          this.setLast(project.id);
        }
        this.#forgetUnsaved(id);
      }
    });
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
    this.clash = null;
    this.dirty = false;
    this.setLast(project.id);
    this.#say(project.place === 'sample' ? 'sample' : 'saved', { at: project.updatedAt });
    return project;
  }
  openSample(sample) {
    return this.#leave().then(() =>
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
  /* A folder that cannot be written must not stop someone leaving it. Its unsaved work is kept here. */
  async #leave() {
    try {
      await this.flush();
    } catch {
      this.journal();
    }
  }
  async open(id, { ask = false } = {}) {
    await this.#leave();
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
    await this.#recover(project);
    this.#install(project);
    if (project.recovered === 'files') this.touch();
    return project;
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
    await this.#leave();
    await this.#recover(project);
    await this.#remember(project);
    this.#install(project);
    if (project.recovered === 'files') this.touch();
    return project;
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
      revision: 0,
      archived: false,
      ...extra
    };
    if (this.validate(project.files.start)) project.lastValid = project.files.start;
    await this.#house(project, parent);
    await this.#write(project);
    if (trusted) this.setTrusted(project.id);
    for (const asset of assets) await this.putAsset(asset, project);
    if (!open) return project;
    await this.#leave();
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
    copy.revision = 0;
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
    this.#forgetUnsaved(id);
    this.#tell(id);
  }

  /* ---------- Saving ---------- */
  /* Call after any change to current.files, seed or settings. A sample becomes a project on its first edit.
     An edit is saved at once. Only typing waits for a pause. */
  touch({ quiet = false, typed = false } = {}) {
    const project = this.current;
    if (!project || this.paused || (quiet && project.place === 'sample')) return;
    clearTimeout(this.timer);
    this.timer = null;
    this.dirty = true;
    /* Until someone chooses a version, nothing here is written over the other one. */
    if (this.clash) return;
    if (this.status.state !== 'failed' && this.status.state !== 'locked') this.#say('saving');
    const save = () => this.save().catch(() => {});
    if (typed) this.timer = setTimeout(save, TYPING_PAUSE);
    else save();
  }
  get pending() {
    return Boolean(this.dirty || this.timer || this.writing) && !this.paused;
  }
  /* What closing the page would lose, or leave only in this browser. */
  get atRisk() {
    return (
      ['failed', 'locked', 'newer'].includes(this.status.state) ||
      (this.current?.place === 'memory' && Boolean(this.current.updatedAt))
    );
  }
  async #adopt(project) {
    const was = project.id;
    project.id = this.id();
    /* No project has this id yet, so what it holds is kept until one does. */
    this.journal();
    this.#forgetUnsaved(was);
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
    if (this.clash) return Promise.reject(this.clash);
    /* Edits that come while a save waits its turn go with it. */
    if (this.queued?.project === project) return this.queued.done;
    const run = async () => {
      if (this.queued?.project === project) this.queued = null;
      if (this.paused || this.current !== project) return project;
      if (this.clash) throw this.clash;
      this.writing = true;
      try {
        this.dirty = false;
        if (project.place === 'sample')
          await this.#alone(NEW, async () => {
            await this.#adopt(project);
            await this.#write(project);
          });
        else
          await this.#write(project).catch(async (error) => {
            if (!missing(error)) throw error;
            if (!(await this.#follow(project))) throw new NewerVersion(true);
            await this.#write(project);
          });
        this.writing = false;
        if (this.current === project && !this.dirty) {
          this.#forgetUnsaved(project.id);
          this.#say('saved', { at: project.updatedAt });
        }
        return project;
      } catch (error) {
        this.writing = false;
        this.dirty = true;
        if (error instanceof NewerVersion) this.#clash(project, error);
        else if (this.current === project) this.#say(refused(error) ? 'locked' : 'failed', { error });
        throw error;
      }
    };
    const done = (this.chain = this.chain.then(run, run));
    this.queued = { project, done };
    return done;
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
    this.#tell(project.id);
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
    this.#tell(project.id);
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
    this.check();
    return held.project;
  }

  /* ---------- Projects from earlier versions of Studio: see old-projects.js ---------- */
  findOld() {
    return findOldProjects(this);
  }
  bringForward(id, parent) {
    return bringForward(this, id, parent);
  }
  async removeOld(id) {
    const old = this.old.find((project) => project.id === id);
    if (old) await dropOldProject(this, old);
  }
}
