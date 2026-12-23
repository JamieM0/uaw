/* Edits to the Starting State. Every function changes a copy of the simulation it is given and
   leaves fields it does not know about alone. source-tools.js then writes the smallest change to the text. */
import { DAY, writeStart, writeDuration } from './calendar.js';
import { humanise, slug, unique } from './format.js';

const list = (box, key) => (Array.isArray(box[key]) ? box[key] : (box[key] = []));
const plain = (v) => v && typeof v === 'object' && !Array.isArray(v);
const tasksOf = (sim) => list((sim.process ||= {}), 'tasks');
export const objectsOf = (sim) => list((sim.world ||= {}), 'objects');
const locationsOf = (sim) => {
  const w = (sim.world ||= {});
  return !w.layout?.locations && Array.isArray(w.locations)
    ? w.locations
    : list((w.layout ||= {}), 'locations');
};
export const digitalOf = (sim, key) => list((sim.digital_space ||= {}), key);
const displaysOf = (sim) =>
  !sim.displays && Array.isArray(sim.world?.displays) ? sim.world.displays : list(sim, 'displays');
const LISTS = {
  task: tasksOf,
  object: objectsOf,
  location: locationsOf,
  display: displaysOf,
  'digital-location': (s) => digitalOf(s, 'digital_locations'),
  'digital-object': (s) => digitalOf(s, 'digital_objects'),
  connection: (s) => digitalOf(s, 'connections')
};
export const itemsOf = (sim, kind) => LISTS[kind](sim);
export const item = (sim, kind, id) => itemsOf(sim, kind).find((x) => x?.id === id);
export const NOUN = {
  task: 'task',
  object: 'object',
  location: 'location',
  display: 'display',
  element: 'element',
  'digital-location': 'digital location',
  'digital-object': 'digital object',
  connection: 'connection'
};

/* Set one field by path. An empty value removes the field rather than leaving "" or null behind. */
export function put(target, path, value) {
  const keys = Array.isArray(path) ? path : String(path).split('.');
  const last = keys.pop();
  let at = target;
  for (const k of keys) {
    if (!plain(at[k]) && !Array.isArray(at[k])) {
      if (value === undefined || value === '') return;
      at[k] = {};
    }
    at = at[k];
  }
  if (value === undefined || value === '') delete at[last];
  else at[last] = value;
}
const newId = (sim, name, noun, items) =>
  unique(
    slug(name) || `new_${noun}`,
    items.map((x) => x?.id)
  );
const insertAfter = (items, id, next) => {
  const i = items.findIndex((x) => x?.id === id);
  items.splice(i < 0 ? items.length : i + 1, 0, next);
  return next.id;
};

/* ---------- Object types ---------- */
export const TYPES = [
  ['actor', 'Actor', 'A person or agent who does tasks'],
  ['equipment', 'Equipment', 'A machine or tool, which can also do tasks'],
  ['resource', 'Resource', 'Something used up or refilled, with a quantity'],
  ['product', 'Product', 'Something the work makes, with a quantity'],
  ['service', 'Service', 'A system that runs by itself or does tasks'],
  ['digital_object', 'Digital object', 'A file, record or message'],
  ['display', 'Display', 'A screen that someone reads or presses'],
  ['screen_element', 'Screen element', 'One part of a display']
];
export const TYPE_GROUP = {
  actor: 'Actors',
  equipment: 'Equipment',
  resource: 'Resources',
  product: 'Products',
  service: 'Services',
  digital_object: 'Digital objects',
  display: 'Displays',
  screen_element: 'Screen elements'
};
export function baseType(sim, type) {
  const seen = new Set();
  let t = type;
  while (sim.type_definitions?.[t]?.extends && !seen.has(t) && !TYPE_GROUP[t]) {
    seen.add(t);
    t = sim.type_definitions[t].extends;
  }
  return t;
}
export function typesOf(sim, settings) {
  const own = Object.keys(sim.type_definitions || {})
    .filter((t) => !TYPE_GROUP[t])
    .map((t) => [
      t,
      sim.type_definitions[t]?.name || humanise(t),
      `Based on ${humanise(baseType(sim, t)).toLowerCase()}`
    ]);
  const saved = (Array.isArray(settings?.customObjectTypes) ? settings.customObjectTypes : [])
    .filter((t) => t?.id && t.label && !TYPE_GROUP[t.id] && !own.some((o) => o[0] === t.id))
    .map((t) => [
      t.id,
      t.label,
      `Based on ${humanise(t.baseType || 'resource').toLowerCase()}`,
      t.baseType || 'resource'
    ]);
  return [...TYPES, ...own, ...saved];
}
/* The fields each type is expected to carry: [property, label, kind, unit, hint]. */
const FIELDS = {
  actor: [
    ['role', 'Role', 'text'],
    ['cost_per_hour', 'Cost per hour', 'number']
  ],
  equipment: [
    ['capacity', 'Capacity', 'number'],
    ['cost_per_hour', 'Cost per hour', 'number']
  ],
  service: [
    ['interval', 'Runs every', 'text', '', 'For example 5m'],
    ['last_run', 'Last run', 'text', '', 'A date and time'],
    ['cost_per_hour', 'Cost per hour', 'number']
  ],
  resource: [
    ['quantity', 'Quantity', 'number'],
    ['unit', 'Unit', 'text']
  ],
  product: [
    ['quantity', 'Quantity', 'number'],
    ['unit', 'Unit', 'text']
  ],
  display: [['resolution', 'Resolution', 'text', '', 'For example 1920x1080']],
  screen_element: [['display_id', 'Display', 'display']],
  digital_object: [
    ['quantity', 'Quantity', 'number'],
    ['capacity', 'Capacity', 'number']
  ]
};
export const fieldsOf = (sim, type) => {
  const base = baseType(sim, type);
  const known = FIELDS[base] || [];
  const extra = Object.entries(sim.type_definitions?.[type]?.additional_properties || {})
    .filter(([k]) => !known.some((f) => f[0] === k))
    .map(([k, d]) => [
      k,
      humanise(k),
      d?.type === 'boolean' ? 'boolean' : /number|integer/.test(d?.type) ? 'number' : 'text'
    ]);
  return [...known, ...extra];
};
const STATEFUL = /^(actor|equipment|service|display|screen_element|digital_object)$/;
const COUNTED = /^(resource|product|digital_object)$/;
export function requiredProperties(sim, type) {
  const base = baseType(sim, type);
  const out = {};
  if (STATEFUL.test(base))
    out.state = base === 'service' ? 'running' : /display|screen_element/.test(base) ? 'active' : 'available';
  if (COUNTED.test(base)) out.quantity = 0;
  for (const [k, d] of Object.entries(sim.type_definitions?.[type]?.additional_properties || {}))
    out[k] ??= d?.default ?? { number: 0, integer: 0, boolean: false, array: [], object: {} }[d?.type] ?? '';
  return out;
}
export const isPerformer = (sim, type) =>
  /^(actor|equipment|service)$/.test(baseType(sim, type)) ||
  (sim.type_definitions?.[type]?.traits || []).some((t) => sim.type_traits?.[t]?.can_be_actor_id === true);
export function defineType(sim, { name, base, properties = [] }) {
  const defs = (sim.type_definitions ||= {});
  const id = unique(slug(name) || 'custom_type', [
    ...Object.keys(defs),
    ...Object.keys(TYPE_GROUP),
    'any',
    'unknown',
    'timeline_actors'
  ]);
  const props = Object.fromEntries(
    properties.filter((p) => slug(p.name)).map((p) => [slug(p.name), { type: p.type }])
  );
  defs[id] = {
    extends: base,
    ...(humanise(id) === name ? {} : { name }),
    ...(Object.keys(props).length ? { additional_properties: props } : {})
  };
  return id;
}
/* A type kept as a project preset by an earlier version becomes a real definition when it is first used. */
const ensureType = (sim, type, settings) => {
  if (TYPE_GROUP[type] || sim.type_definitions?.[type]) return;
  const t = (settings?.customObjectTypes || []).find((x) => x?.id === type);
  if (t)
    (sim.type_definitions ||= {})[type] = {
      extends: TYPE_GROUP[t.baseType] ? t.baseType : 'resource',
      name: t.label
    };
};

/* ---------- Adding ---------- */
export function addTask(
  sim,
  f,
  { name, performer, start, duration = 30, after = [], location, emoji },
  afterId
) {
  const items = tasksOf(sim);
  const id = newId(sim, name, 'task', items);
  const at = performer && objectsOf(sim).find((o) => o.id === performer)?.location;
  return insertAfter(items, afterId, {
    id,
    ...(name && humanise(id) !== name ? { name } : {}),
    ...(emoji ? { emoji } : {}),
    ...(performer ? { actor_id: performer } : {}),
    ...(after.length ? { depends_on: after } : { start: writeStart(f, start ?? 480) }),
    duration: writeDuration(duration),
    ...(location || at ? { location: location || at } : {})
  });
}
export function addObject(sim, { name, type, location, emoji }, settings) {
  ensureType(sim, type, settings);
  const items = objectsOf(sim);
  const id = newId(sim, name, 'object', items);
  items.push({
    id,
    type,
    name: name || humanise(id),
    ...(emoji ? { emoji } : {}),
    ...(location ? { location } : {}),
    properties: requiredProperties(sim, type)
  });
  return id;
}
export function addLocation(sim, { name, shape, parentId }) {
  const items = locationsOf(sim);
  const id = newId(sim, name, 'location', items);
  items.push({
    id,
    name: name || humanise(id),
    ...(parentId ? { parentId } : {}),
    ...(shape ? { shape: { type: 'rect', ...shape } } : {})
  });
  return id;
}
const near = (items, w, h) => {
  const right = Math.max(0, ...items.map((l) => (l.x || 0) + (l.width || 0)));
  return {
    x: items.length ? right + 6 : 4,
    y: items.length ? Math.min(...items.map((l) => l.y || 0)) : 4,
    width: w,
    height: h
  };
};
export function addDigitalLocation(sim, { name, storage = 'file_system', ...box }) {
  const items = digitalOf(sim, 'digital_locations');
  const id = newId(sim, name, 'store', items);
  items.push({
    id,
    name: name || humanise(id),
    type: storage,
    storage_type: storage,
    ...near(items, 16, 10),
    ...box
  });
  return id;
}
export function addDigitalObject(sim, { name, type = 'file', location, ...properties }) {
  const items = digitalOf(sim, 'digital_objects');
  const id = newId(sim, name, 'item', items);
  items.push({
    id,
    name: name || humanise(id),
    type,
    properties: { ...(location ? { location_id: location } : {}), permissions: 'read_write', ...properties }
  });
  return id;
}
export function addConnection(sim, { from, to, type = 'data_flow', properties = {} }) {
  const items = digitalOf(sim, 'connections');
  const id = unique(
    slug(`${from}_to_${to}`),
    items.map((x) => x?.id)
  );
  items.push({ id, from, to, type, properties });
  return id;
}
export function addDisplay(sim, { name, width = 1280, height = 800, rectangles = [], navigation }) {
  const items = displaysOf(sim);
  const id = newId(sim, name, 'display', items);
  items.push({
    id,
    name: name || humanise(id),
    viewport: { width, height },
    rectangles: structuredClone(rectangles),
    ...(navigation ? { navigation: structuredClone(navigation) } : {})
  });
  return id;
}
export const ELEMENT_SIZE = {
  window: [640, 420],
  button: [160, 44],
  textbox: [280, 40],
  label: [220, 32],
  panel: [360, 240],
  menu: [220, 200],
  menu_item: [220, 40],
  dialog: [420, 240],
  dropdown: [220, 40],
  checkbox: [200, 28],
  radio: [200, 28],
  slider: [240, 28],
  progressbar: [280, 20],
  image: [240, 160],
  table: [480, 240],
  tabs: [420, 44],
  accordion: [320, 200],
  tooltip: [180, 40],
  modal: [480, 300],
  navbar: [1280, 56],
  sidebar: [240, 640],
  card: [280, 180],
  list: [280, 240]
};
export function addElement(display, type, at = {}) {
  const items = list(display, 'rectangles');
  const id = unique(
    type,
    items.map((x) => x?.id)
  );
  const [w, h] = ELEMENT_SIZE[type] || [200, 60];
  const V = display.viewport || { width: 1280, height: 800 };
  const width = Math.min(at.width || w, V.width);
  const height = Math.min(at.height || h, V.height);
  items.push({
    id,
    type,
    bounds: {
      x: Math.max(0, Math.min(V.width - width, Math.round(at.x ?? (V.width - width) / 2))),
      y: Math.max(0, Math.min(V.height - height, Math.round(at.y ?? (V.height - height) / 2))),
      width: Math.round(width),
      height: Math.round(height)
    },
    z_index: Math.max(0, ...items.map((x) => x?.z_index || 0)) + 1,
    parent_id: null,
    content: {
      type: type === 'image' ? 'image' : 'text',
      value: type === 'image' ? '' : humanise(type),
      alignment: /button|tab|tooltip/.test(type) ? 'center' : 'left'
    },
    properties: {
      visible: true,
      clickable: /button|dropdown|checkbox|radio|slider|textbox|tabs|menu/.test(type)
    },
    state: {
      enabled: true,
      selected: false,
      visible: true,
      value: null,
      validation_state: 'valid',
      loading: false
    },
    interactions: [],
    animations: []
  });
  return id;
}

/* ---------- Copying and removing ---------- */
export function duplicate(sim, kind, id, f) {
  const items = itemsOf(sim, kind);
  const was = item(sim, kind, id);
  if (!was) return null;
  const copy = structuredClone(was);
  copy.id = unique(
    `${id.replace(/_copy(_\d+)?$/, '')}_copy`,
    items.map((x) => x?.id)
  );
  if (copy.name) copy.name = `${was.name} copy`;
  /* A copied task follows the original, so the two never land on top of each other. */
  if (kind === 'task') {
    delete copy.start;
    copy.depends_on = [id];
  }
  if (copy.shape) {
    const step = sim.world?.layout?.meta?.pixels_per_unit || 20;
    copy.shape.x += step;
    copy.shape.y += step;
  }
  if (Number.isFinite(copy.x)) {
    copy.x += 2;
    copy.y += 2;
  }
  return insertAfter(items, id, copy);
}
const without = (v, id) => (Array.isArray(v) ? v.filter((x) => x !== id) : v);
export function setDependencies(task, { all = [], any = [] }) {
  if (!all.length && !any.length) delete task.depends_on;
  else if (any.length)
    task.depends_on = {
      ...(plain(task.depends_on) ? task.depends_on : {}),
      ...(all.length ? { all } : {}),
      any
    };
  else if (plain(task.depends_on)) {
    task.depends_on = { ...task.depends_on, all };
    delete task.depends_on.any;
    if (Object.keys(task.depends_on).length === 1) task.depends_on = all;
  } else task.depends_on = typeof task.depends_on === 'string' && all.length === 1 ? all[0] : all;
  if (plain(task.depends_on) && !task.depends_on.all?.length) delete task.depends_on.all;
}
export const dependencies = (task) => {
  const d = task?.depends_on;
  const ids = (v) =>
    (Array.isArray(v) ? v : typeof v === 'string' ? [v] : []).filter((x) => typeof x === 'string');
  return plain(d) ? { all: ids(d.all), any: ids(d.any) } : { all: ids(d), any: [] };
};
/* m supplies the times, so work that waited for a removed task keeps its place. */
export function remove(sim, kind, id, m) {
  const items = itemsOf(sim, kind);
  const i = items.findIndex((x) => x?.id === id);
  if (i < 0) return;
  items.splice(i, 1);
  if (kind === 'task')
    for (const t of items) {
      const d = dependencies(t);
      if (!d.all.includes(id) && !d.any.includes(id)) continue;
      setDependencies(t, { all: without(d.all, id), any: without(d.any, id) });
      const at = m?.taskById.get(t.id)?.start;
      if (!t.depends_on && t.start == null && Number.isFinite(at)) t.start = writeStart(m.frame, at);
    }
  if (kind === 'location') {
    for (const x of [...objectsOf(sim), ...tasksOf(sim)]) if (x?.location === id) delete x.location;
    for (const l of items) {
      if (l.parentId === id) delete l.parentId;
      if (l.connectedLocations?.includes?.(id)) l.connectedLocations = without(l.connectedLocations, id);
    }
  }
  if (kind === 'digital-location')
    for (const o of digitalOf(sim, 'digital_objects'))
      if (o?.properties?.location_id === id) delete o.properties.location_id;
  if (/^digital/.test(kind)) {
    const c = digitalOf(sim, 'connections');
    for (let n = c.length - 1; n >= 0; n--) if (c[n].from === id || c[n].to === id) c.splice(n, 1);
  }
}
export function removeElements(display, ids) {
  const gone = new Set(ids);
  for (let grew = true; grew;) {
    grew = false;
    for (const e of display.rectangles)
      if (gone.has(e.parent_id) && !gone.has(e.id)) {
        gone.add(e.id);
        grew = true;
      }
  }
  display.rectangles = display.rectangles.filter((e) => !gone.has(e.id));
  for (const s of display.navigation?.screens || [])
    if (Array.isArray(s.elements)) s.elements = s.elements.filter((x) => !gone.has(x));
  if (Array.isArray(display.navigation?.transitions))
    display.navigation.transitions = display.navigation.transitions.filter(
      (t) => !gone.has(t.trigger_element)
    );
  return gone.size;
}

/* ---------- Renaming an id everywhere ---------- */
const REFERS = {
  object: [
    'actor_id',
    'resource',
    'object_id',
    'target_id',
    'target',
    'object',
    'physical_object_id',
    'performer',
    'operator_id'
  ],
  location: [
    'location',
    'location_id',
    'parentId',
    'parent_id',
    'connectedLocations',
    'from_location',
    'to_location'
  ],
  task: ['depends_on', 'all', 'any', 'task_id', 'task', 'after', 'before'],
  'digital-location': ['location_id', 'from', 'to', 'target_id'],
  'digital-object': ['from', 'to', 'target_id', 'object_id'],
  display: ['display_id'],
  connection: []
};
const SKIP = {
  location: ['digital_space', 'displays'],
  'digital-location': ['world', 'process', 'displays'],
  object: [],
  task: [],
  display: [],
  connection: [],
  'digital-object': ['world', 'displays']
};
/* Returns how many other places changed, in the document and in the three JavaScript files. */
export function rename(sim, sources, kind, id, next) {
  const it = item(sim, kind, id);
  const keys = new Set(REFERS[kind]);
  let n = 0;
  it.id = next;
  const swap = (v) => (v === id ? (n++, next) : v);
  const walk = (v, depth) => {
    if (Array.isArray(v)) return v.forEach((x) => walk(x, depth + 1));
    if (!plain(v)) return;
    for (const k in v) {
      if (!depth && SKIP[kind].includes(k)) continue;
      if (keys.has(k)) {
        if (typeof v[k] === 'string') v[k] = swap(v[k]);
        else if (Array.isArray(v[k])) v[k] = v[k].map(swap);
      }
      walk(v[k], depth + 1);
    }
  };
  walk(sim, 0);
  const shared = Object.keys(LISTS).some(
    (k) =>
      k !== kind &&
      !(k.startsWith('digital') || k === 'connection') &&
      itemsOf(sim, k).some((x) => x?.id === id)
  );
  const out = {};
  for (const [file, text] of Object.entries(sources))
    out[file] = shared
      ? text
      : text.replace(new RegExp(`(['"\`])${id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\1`, 'g'), (_, q) => {
          n++;
          return q + next + q;
        });
  return { count: n, sources: out };
}
export function renameElement(display, id, next) {
  const e = display.rectangles.find((x) => x.id === id);
  if (!e) return;
  e.id = next;
  for (const x of display.rectangles) {
    if (x.parent_id === id) x.parent_id = next;
    for (const i of x.interactions || []) if (i.target === id) i.target = next;
  }
  for (const s of display.navigation?.screens || [])
    if (Array.isArray(s.elements)) s.elements = s.elements.map((x) => (x === id ? next : x));
  for (const t of display.navigation?.transitions || [])
    if (t.trigger_element === id) t.trigger_element = next;
}

/* ---------- When a task happens ---------- */
/* Tasks that already wait for this one, directly or through others: it cannot wait for them. */
export function dependents(sim, id) {
  const out = new Set([id]);
  for (let grew = true; grew;) {
    grew = false;
    for (const t of tasksOf(sim)) {
      if (out.has(t.id)) continue;
      const d = dependencies(t);
      if ([...d.all, ...d.any].some((x) => out.has(x))) {
        out.add(t.id);
        grew = true;
      }
    }
  }
  return out;
}
/* The earliest moment its dependencies allow, or null when it has none. */
export function ready(m, task) {
  const end = (id) => m.taskById.get(id)?.end;
  const all = task.all.map(end).filter(Number.isFinite);
  const any = task.any.map(end).filter(Number.isFinite);
  return all.length || any.length ? Math.max(...all, any.length ? Math.min(...any) : -Infinity) : null;
}
/* Dragged to the end of what it waits for, a task goes back to "as soon as possible". Later than that, it gets a time of its own. */
export function moveTask(sim, m, id, start, performer) {
  const raw = item(sim, 'task', id);
  const t = m.taskById.get(id);
  if (!raw || !t) return;
  if (Number.isFinite(start) && start !== t.start) {
    const from = ready(m, t);
    if (from != null && start <= from) delete raw.start;
    else raw.start = writeStart(m.frame, Math.max(0, start), raw.start);
  }
  if (performer !== undefined && performer !== t.by) put(raw, 'actor_id', performer);
}
export const setDuration = (raw, m) => {
  raw.duration = writeDuration(m, raw.duration);
};
export const setStart = (raw, f, t) => {
  if (t == null) delete raw.start;
  else raw.start = writeStart(f, t, raw.start);
};

/* ---------- State Libraries ---------- */
export const librariesOf = (sim) =>
  sim.state_libraries && plain(sim.state_libraries) ? sim.state_libraries : {};
export function addLibrary(sim, name) {
  const box = (sim.state_libraries ||= {});
  const id = unique(slug(name) || 'library', Object.keys(box));
  box[id] = { states: ['available'], appearances: {} };
  return id;
}
/* States that objects start in or that the run reaches, so they cannot be removed from under it. */
export function usedStates(m, id) {
  const out = new Map();
  for (const o of m.objects)
    if (o.state_library === id)
      for (const p of m.series.get(`${o.id}\u0000state`)?.points || [{ v: o.properties?.state }])
        if (p.v) out.set(p.v, o.name || o.id);
  return out;
}
export { DAY };
