/* Import and export. A zip holds the four source files byte for byte, the images and a manifest. */
import { parseTree, valueOf, rewrite } from './source-tools.js';
import { FILE } from './project-files.js';
import { extension } from './directories.js';

const MB = 1048576;
const LIMIT = { file: 10 * MB, entries: 1000, entry: 25 * MB, total: 50 * MB };
const MANIFEST = 'workspec.manifest.json';
const CATALOG = 'metrics-catalog-custom.json';
const VALIDATOR = 'simulation-validator-custom.js';
const TYPES = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  svg: 'image/svg+xml',
  webp: 'image/webp',
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  mp4: 'video/mp4',
  pdf: 'application/pdf'
};

let zipReady;
const zipLibrary = () =>
  window.JSZip
    ? Promise.resolve(window.JSZip)
    : (zipReady ||= new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = '/assets/js/jszip.min.js';
        script.onload = () => resolve(window.JSZip);
        script.onerror = () => {
          zipReady = null;
          reject(new Error('The zip tool did not load. Check the connection and try again.'));
        };
        document.head.append(script);
      }));
const baseName = (name) =>
  String(name || '')
    .trim()
    .replace(/\.workspec\.zip$|\.start\.workspec\.json$|\.json$|\.zip$/i, '')
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '-')
    .trim() || 'project';

function readDocument(text, source) {
  if (!text.trim()) throw new Error(`${source} is empty.`);
  let doc;
  try {
    doc = valueOf(parseTree(text));
  } catch (error) {
    throw new Error(`${source} is not valid JSON. Line ${error.line}: ${error.message}`);
  }
  const sim = doc?.simulation;
  if (!sim || typeof sim !== 'object')
    throw new Error(`${source} is not a WorkSpec project: it has no “simulation” part.`);
  if (
    !/^2\./.test(sim.schema_version || '') &&
    !sim.world &&
    !sim.process &&
    !(Array.isArray(sim.objects) && Array.isArray(sim.tasks))
  )
    throw new Error(`${source} is not a WorkSpec project: it has no objects or tasks.`);
  return doc;
}
/* Reads a file into project parts. Nothing in it is run or shown until the person trusts it. */
export async function readImport(file) {
  if (file.size > LIMIT.file)
    throw new Error(`${file.name} is ${(file.size / MB).toFixed(1)} MB. The limit is 10 MB.`);
  const lower = file.name.toLowerCase();
  if (lower.endsWith('.json')) {
    const start = await file.text();
    const doc = readDocument(start, file.name);
    return {
      name: doc.simulation.meta?.title || baseName(file.name),
      files: { start },
      seed: 1,
      settings: {},
      assets: []
    };
  }
  if (!lower.endsWith('.zip'))
    throw new Error('Studio imports WorkSpec zip files and Starting State JSON files.');
  const zip = await (await zipLibrary()).loadAsync(file).catch(() => {
    throw new Error(`${file.name} could not be read as a zip file.`);
  });
  const entries = Object.values(zip.files);
  let total = 0;
  if (entries.length > LIMIT.entries) throw new Error('The zip has more than 1,000 files.');
  for (const entry of entries) {
    if (
      [entry.name, entry.unsafeOriginalName].some(
        (n) => n && (n.startsWith('/') || n.split(/[/\\]/).includes('..'))
      )
    )
      throw new Error('The zip contains an unsafe path.');
    const size = Number(entry._data?.uncompressedSize) || 0;
    total += size;
    if (size > LIMIT.entry || total > LIMIT.total) throw new Error('The zip is too large once unpacked.');
  }
  const text = async (name) => (zip.file(name) ? zip.file(name).async('text') : undefined);
  const start = await text(FILE.start);
  if (start === undefined) throw new Error(`The zip has no ${FILE.start} file.`);
  const doc = readDocument(start, FILE.start);
  const files = { start };
  for (const key of ['changes', 'generator', 'constraints']) files[key] = await text(FILE[key]);
  let manifest = {};
  try {
    manifest = JSON.parse((await text(MANIFEST)) || '{}') || {};
  } catch {
    /* The files matter; the manifest only adds to them. */
  }
  const listed = new Map((Array.isArray(manifest.assets) ? manifest.assets : []).map((a) => [a?.file, a]));
  const assets = [];
  for (const entry of entries)
    if (!entry.dir && entry.name.startsWith('assets/')) {
      const fileName = entry.name.split('/').pop();
      const info = listed.get(entry.name) || {};
      const mimeType = TYPES[fileName.split('.').pop().toLowerCase()] || 'application/octet-stream';
      assets.push({
        id: typeof info.id === 'string' ? info.id : fileName.replace(/\.[^.]+$/, ''),
        name: typeof info.name === 'string' ? info.name : fileName,
        mimeType,
        data: new Blob([await entry.async('uint8array')], { type: mimeType })
      });
    }
  const catalog = await text(CATALOG);
  const validator = await text(VALIDATOR);
  return {
    name:
      (typeof manifest.name === 'string' && manifest.name.trim().slice(0, 120)) ||
      doc.simulation.meta?.title ||
      baseName(file.name),
    files,
    seed: Number.isSafeInteger(manifest.seed) ? manifest.seed : 1,
    settings: {},
    assets,
    rules: catalog || validator ? { catalog: catalog || null, validator: validator || null } : null
  };
}

/* Older documents kept images inside the JSON. They travel as files instead. */
function withoutEmbedded(start) {
  let doc;
  try {
    doc = valueOf(parseTree(start));
  } catch {
    return { start, doc: null };
  }
  if (!doc.assets && !doc.simulation?.assets) return { start, doc };
  const next = structuredClone(doc);
  delete next.assets;
  if (next.simulation) delete next.simulation.assets;
  return { start: rewrite(start, next), doc };
}
export async function exportZip(project, store, { rules = false } = {}) {
  const zip = new (await zipLibrary())();
  const { start, doc } = withoutEmbedded(project.files.start);
  const assets = [];
  zip.file(FILE.start, start);
  for (const key of ['changes', 'generator', 'constraints']) zip.file(FILE[key], project.files[key]);
  for (const asset of await store.assets(project)) {
    const blob = await store.readAsset(asset, project);
    if (!blob) continue;
    const file = `assets/${asset.id.replace(/[^a-zA-Z0-9_-]/g, '_')}.${extension(asset.mimeType)}`;
    zip.file(file, blob);
    assets.push({ id: asset.id, file, name: asset.name, mime_type: asset.mimeType, size: blob.size });
  }
  const own = rules ? project.settings.customMetrics : null;
  if (own?.catalog) zip.file(CATALOG, own.catalog);
  if (own?.validator) zip.file(VALIDATOR, own.validator);
  zip.file(
    MANIFEST,
    JSON.stringify(
      {
        format_version: 2,
        name: project.name,
        workspec_version: doc?.simulation?.schema_version || null,
        starting_state_file: FILE.start,
        changes_file: FILE.changes,
        generator_file: FILE.generator,
        constraints_file: FILE.constraints,
        seed: project.seed,
        assets,
        custom_metrics: own ? { catalog_file: CATALOG, validator_file: VALIDATOR } : null,
        created_at: new Date().toISOString()
      },
      null,
      2
    )
  );
  return {
    name: `${baseName(project.name)}.workspec.zip`,
    blob: await zip.generateAsync({ type: 'blob', compression: 'DEFLATE' })
  };
}
export const exportParts = (project) =>
  Object.entries(FILE).map(([key, name]) => ({
    name,
    text: key === 'start' ? withoutEmbedded(project.files.start).start : project.files[key]
  }));
/* Images an older document carries inside its JSON: { id: { data, mimeType, name } }. */
export function embeddedAssets(doc) {
  const box = doc?.assets || doc?.simulation?.assets;
  if (!box || typeof box !== 'object') return [];
  return Object.entries(box)
    .map(([id, info]) => ({
      id,
      name: info?.name,
      mimeType: info?.mimeType || info?.mime_type,
      data: typeof info === 'string' ? info : info?.data
    }))
    .filter((a) => /^data:/.test(a.data || ''));
}
