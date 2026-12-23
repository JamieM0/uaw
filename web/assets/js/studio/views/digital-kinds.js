/* The kinds of digital location, item and connection, and how to read one from a project. */
import { humanise } from '../format.js';

export const STORES = [
  ['file_system', 'File system', 'folder'],
  ['database', 'Database', 'database'],
  ['cloud', 'Cloud storage', 'cloud'],
  ['server', 'Server', 'server'],
  ['cache', 'Cache', 'cache'],
  ['backup', 'Backup', 'disk'],
  ['network', 'Network drive', 'network'],
  ['custom', 'Something else', 'grid']
];
export const ITEMS = [
  ['file', 'File'],
  ['folder', 'Folder', 'folder'],
  ['document', 'Document'],
  ['database', 'Database', 'database'],
  ['application', 'Application', 'browser'],
  ['service', 'Service', 'service'],
  ['process', 'Process', 'gear'],
  ['log', 'Log', 'text'],
  ['backup', 'Backup', 'disk'],
  ['image', 'Image', 'image'],
  ['video', 'Video', 'play'],
  ['audio', 'Audio', 'play'],
  ['archive', 'Archive', 'product'],
  ['cache', 'Cache', 'cache']
];
export const LINKS = [
  ['data_flow', 'Data flow'],
  ['network', 'Network'],
  ['sync', 'Sync'],
  ['backup', 'Backup']
];
export const RIGHTS = [
  ['read', 'Read'],
  ['read_only', 'Read only'],
  ['read_write', 'Read and write'],
  ['admin', 'Full control'],
  ['execute', 'Run']
];
export const storeType = (l) => l.storage_type || l.type || 'custom';
export const storeIcon = (l) =>
  STORES.find((s) => s[0] === storeType(l))?.[2] || (l.type === 'storage' ? 'cloud' : 'database');
export const itemIcon = (o) => ITEMS.find((s) => s[0] === o.type)?.[2] || 'digital_object';
export const wordFor = (list, id) => list.find((x) => x[0] === id)?.[1] || humanise(id);
export const nameOf = (x) => x?.name || humanise(x?.id);
export const withOwn = (list, value) =>
  !value || list.some((x) => x[0] === value)
    ? list.map((x) => x.slice(0, 2))
    : [...list.map((x) => x.slice(0, 2)), [value, humanise(value)]];
export const size = (mb) =>
  mb >= 1e6 ? `${+(mb / 1e6).toFixed(1)} TB` : mb >= 1000 ? `${+(mb / 1000).toFixed(1)} GB` : `${mb} MB`;
export const home = (o) => o.properties?.location_id ?? o.location_id;
export const unitsOf = (l) => ({ x: +l.x || 0, y: +l.y || 0, width: +l.width || 14, height: +l.height || 9 });
export const list = (value) => (Array.isArray(value) ? value : []);
export const spaceOf = (model) => ({
  digital_locations: model.digital.locations,
  digital_objects: model.digital.objects,
  connections: model.digital.connections,
  data_flows: list(model.sim.digital_space?.data_flows)
});
export const nameById = (model, id) =>
  nameOf(
    [...model.digital.locations, ...model.digital.objects].find((location) => location.id === id) || { id }
  );
