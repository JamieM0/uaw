/* Reading and writing directories. A folder on the computer, one in the browser's private storage and one
   in memory all answer to the same small interface, so the rest of Studio never asks which it has. */

export const missing = (error) => error?.name === 'NotFoundError';
export const aborted = (error) => error?.name === 'AbortError';
export const refused = (error) => error?.name === 'NotAllowedError' || error?.name === 'SecurityError';

/* ---------- A directory in memory ---------- */
const gone = (name) => Object.assign(new Error(`${name} does not exist.`), { name: 'NotFoundError' });
export const wait = (request) =>
  new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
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
export const readText = async (dir, name) => {
  try {
    return await (await (await dir.getFileHandle(name)).getFile()).text();
  } catch (error) {
    if (missing(error)) return null;
    throw error;
  }
};
export async function readJson(dir, name, fallback) {
  const text = await readText(dir, name);
  if (text === null) return fallback;
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new Error(`${name} is not valid JSON: ${error.message}`);
  }
}
export async function write(dir, name, data) {
  const writer = await (await dir.getFileHandle(name, { create: true })).createWritable();
  try {
    await writer.write(data);
    await writer.close();
  } catch (error) {
    await writer.abort?.().catch(() => {});
    throw error;
  }
}
export const subdir = async (dir, name) => {
  try {
    return await dir.getDirectoryHandle(name);
  } catch (error) {
    if (missing(error)) return null;
    throw error;
  }
};
export async function copyDirectory(from, to) {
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
export async function freshDirectory(parent, name) {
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
export function toBlob(data) {
  if (data instanceof Blob) return data;
  const match = String(data || '').match(/^data:([^;,]+)?(;base64)?,(.*)$/s);
  if (!match) return new Blob([data || '']);
  const s = match[2] ? atob(match[3]) : decodeURIComponent(match[3]);
  const out = match[2] ? Uint8Array.from(s, (c) => c.charCodeAt(0)) : s;
  return new Blob([out], { type: match[1] || 'application/octet-stream' });
}
