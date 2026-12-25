/* Edits to the Starting State. Every function changes a copy of the simulation it is given and
   leaves fields it does not know about alone. source-tools.js then writes the smallest change to the text. */
import { DAY, timeUnit, writeStart, writeDuration } from './calendar.js';
import { humanise, slug, unique } from './format.js';

const list = (holder, key) => (Array.isArray(holder[key]) ? holder[key] : (holder[key] = []));
const plain = (value) => value && typeof value === 'object' && !Array.isArray(value);
const tasksOf = (sim) => list((sim.process ||= {}), 'tasks');
export const objectsOf = (sim) => list((sim.world ||= {}), 'objects');
const locationsOf = (sim) => {
  const model = (sim.world ||= {});
  return !model.layout?.locations && Array.isArray(model.locations)
    ? model.locations
    : list((model.layout ||= {}), 'locations');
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
export function setAt(target, path, value) {
  const keys = Array.isArray(path) ? path : String(path).split('.');
  const last = keys.pop();
  let at = target;
  for (const key of keys) {
    if (!plain(at[key]) && !Array.isArray(at[key])) {
      if (value === undefined || value === '') return;
      at[key] = {};
    }
    at = at[key];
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
  let base = type;
  while (sim.type_definitions?.[base]?.extends && !seen.has(base) && !TYPE_GROUP[base]) {
    seen.add(base);
    base = sim.type_definitions[base].extends;
  }
  return base;
}
export function typesOf(sim, settings) {
  const own = Object.keys(sim.type_definitions || {})
    .filter((key) => !TYPE_GROUP[key])
    .map((key) => [
      key,
      sim.type_definitions[key]?.name || humanise(key),
      `Based on ${humanise(baseType(sim, key)).toLowerCase()}`
    ]);
  const saved = (Array.isArray(settings?.customObjectTypes) ? settings.customObjectTypes : [])
    .filter((t) => t?.id && t.label && !TYPE_GROUP[t.id] && !own.some((o) => o[0] === t.id))
    .map((type) => [
      type.id,
      type.label,
      `Based on ${humanise(type.baseType || 'resource').toLowerCase()}`,
      type.baseType || 'resource'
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
    .filter(([key]) => !known.some((f) => f[0] === key))
    .map(([key, definition]) => [
      key,
      humanise(key),
      definition?.type === 'boolean' ? 'boolean' : /number|integer/.test(definition?.type) ? 'number' : 'text'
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
  for (const [key, d] of Object.entries(sim.type_definitions?.[type]?.additional_properties || {}))
    out[key] ??=
      d?.default ?? { number: 0, integer: 0, boolean: false, array: [], object: {} }[d?.type] ?? '';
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
  const custom = (settings?.customObjectTypes || []).find((x) => x?.id === type);
  if (custom)
    (sim.type_definitions ||= {})[type] = {
      extends: TYPE_GROUP[custom.baseType] ? custom.baseType : 'resource',
      name: custom.label
    };
};

/* ---------- Adding ---------- */
/* id: the ID that a person chose for the new thing. Without it, the ID comes from the name. */
export function addTask(
  sim,
  fields,
  { id: wanted, name, performer, start, duration = 30, unit, after = [], location, emoji },
  afterId
) {
  const items = tasksOf(sim);
  const id = wanted || newId(sim, name, 'task', items);
  /* Written the way the tasks beside it are. */
  const beside = item(sim, 'task', afterId)?.duration ?? items.find((task) => task?.duration)?.duration;
  const at = performer && objectsOf(sim).find((o) => o.id === performer)?.location;
  return insertAfter(items, afterId, {
    id,
    ...(name && humanise(id) !== name ? { name } : {}),
    ...(emoji ? { emoji } : {}),
    ...(performer ? { actor_id: performer } : {}),
    ...(after.length ? { depends_on: after } : { start: writeStart(fields, start ?? 480) }),
    duration: writeDuration(duration, beside, timeUnit(sim), unit),
    ...(location || at ? { location: location || at } : {})
  });
}
export function addObject(sim, { id: wanted, name, type, location, emoji }, settings) {
  ensureType(sim, type, settings);
  const items = objectsOf(sim);
  const id = wanted || newId(sim, name, 'object', items);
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
const near = (items, width, height) => {
  const right = Math.max(0, ...items.map((l) => (l.x || 0) + (l.width || 0)));
  return {
    x: items.length ? right + 6 : 4,
    y: items.length ? Math.min(...items.map((l) => l.y || 0)) : 4,
    width,
    height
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
export function addDigitalObject(sim, { id: wanted, name, type = 'file', location, ...properties }) {
  const items = digitalOf(sim, 'digital_objects');
  const id = wanted || newId(sim, name, 'item', items);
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
  const [wide, high] = ELEMENT_SIZE[type] || [200, 60];
  const viewport = display.viewport || { width: 1280, height: 800 };
  const width = Math.min(at.width || wide, viewport.width);
  const height = Math.min(at.height || high, viewport.height);
  items.push({
    id,
    type,
    bounds: {
      x: Math.max(0, Math.min(viewport.width - width, Math.round(at.x ?? (viewport.width - width) / 2))),
      y: Math.max(0, Math.min(viewport.height - height, Math.round(at.y ?? (viewport.height - height) / 2))),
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
export function duplicate(sim, kind, id, f, after = id) {
  const items = itemsOf(sim, kind);
  const was = item(sim, kind, id);
  if (!was) return null;
  const copy = structuredClone(was);
  copy.id = unique(
    `${id.replace(/_copy(_\d+)?$/, '')}_copy`,
    items.map((x) => x?.id)
  );
  if (copy.name) copy.name = `${was.name} copy`;
  /* A copied task follows the original, or the task after which its performer is free. */
  if (kind === 'task') {
    delete copy.start;
    copy.depends_on = [after];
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
const without = (value, id) => (Array.isArray(value) ? value.filter((x) => x !== id) : value);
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
  const waits = task?.depends_on;
  const ids = (value) =>
    (Array.isArray(value) ? value : typeof value === 'string' ? [value] : []).filter(
      (x) => typeof x === 'string'
    );
  return plain(waits) ? { all: ids(waits.all), any: ids(waits.any) } : { all: ids(waits), any: [] };
};
/* m supplies the times, so work that waited for a removed task keeps its place. */
export function remove(sim, kind, id, model) {
  const items = itemsOf(sim, kind);
  const i = items.findIndex((x) => x?.id === id);
  if (i < 0) return;
  items.splice(i, 1);
  if (kind === 'task')
    for (const item of items) {
      const waits = dependencies(item);
      if (!waits.all.includes(id) && !waits.any.includes(id)) continue;
      setDependencies(item, { all: without(waits.all, id), any: without(waits.any, id) });
      const start = model?.taskById.get(item.id)?.start;
      if (!item.depends_on && item.start == null && Number.isFinite(start))
        item.start = writeStart(model.frame, start);
    }
  if (kind === 'location') {
    for (const x of [...objectsOf(sim), ...tasksOf(sim)]) if (x?.location === id) delete x.location;
    for (const l of items) {
      if (l.parentId === id) delete l.parentId;
      if (l.connectedLocations?.includes?.(id)) l.connectedLocations = without(l.connectedLocations, id);
    }
  }
  if (kind === 'digital-location')
    for (const object of digitalOf(sim, 'digital_objects'))
      if (object?.properties?.location_id === id) delete object.properties.location_id;
  if (/^digital/.test(kind)) {
    const c = digitalOf(sim, 'connections');
    for (let n = c.length - 1; n >= 0; n--) if (c[n].from === id || c[n].to === id) c.splice(n, 1);
  }
}
export function removeElements(display, ids) {
  const gone = new Set(ids);
  for (let grew = true; grew;) {
    grew = false;
    for (const element of display.rectangles)
      if (gone.has(element.parent_id) && !gone.has(element.id)) {
        gone.add(element.id);
        grew = true;
      }
  }
  display.rectangles = display.rectangles.filter((element) => !gone.has(element.id));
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
  const entry = item(sim, kind, id);
  const keys = new Set(REFERS[kind]);
  let count = 0;
  entry.id = next;
  const swap = (value) => (value === id ? (count++, next) : value);
  const walk = (value, depth) => {
    if (Array.isArray(value)) return value.forEach((x) => walk(x, depth + 1));
    if (!plain(value)) return;
    for (const key in value) {
      if (!depth && SKIP[kind].includes(key)) continue;
      if (keys.has(key)) {
        if (typeof value[key] === 'string') value[key] = swap(value[key]);
        else if (Array.isArray(value[key])) value[key] = value[key].map(swap);
      }
      walk(value[key], depth + 1);
    }
  };
  walk(sim, 0);
  const shared = Object.keys(LISTS).some(
    (key) =>
      key !== kind &&
      !(key.startsWith('digital') || key === 'connection') &&
      itemsOf(sim, key).some((x) => x?.id === id)
  );
  const out = {};
  for (const [file, text] of Object.entries(sources))
    out[file] = shared
      ? text
      : text.replace(
          new RegExp(`(['"\`])${id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\1`, 'g'),
          (_, quote) => {
            count++;
            return quote + next + quote;
          }
        );
  return { count, sources: out };
}
export function renameElement(display, id, next) {
  const renamed = display.rectangles.find((element) => element.id === id);
  if (!renamed) return;
  renamed.id = next;
  for (const element of display.rectangles) {
    if (element.parent_id === id) element.parent_id = next;
    for (const i of element.interactions || []) if (i.target === id) i.target = next;
  }
  for (const s of display.navigation?.screens || [])
    if (Array.isArray(s.elements)) s.elements = s.elements.map((x) => (x === id ? next : x));
  for (const transition of display.navigation?.transitions || [])
    if (transition.trigger_element === id) transition.trigger_element = next;
}

/* ---------- When a task happens ---------- */
/* Tasks that already wait for this one, directly or through others: it cannot wait for them. */
export function dependents(sim, id) {
  const out = new Set([id]);
  for (let grew = true; grew;) {
    grew = false;
    for (const task of tasksOf(sim)) {
      if (out.has(task.id)) continue;
      const waits = dependencies(task);
      if ([...waits.all, ...waits.any].some((x) => out.has(x))) {
        out.add(task.id);
        grew = true;
      }
    }
  }
  return out;
}
/* The earliest time that a start can say: 00:00 on the first day, except in a project with real dates. */
export const earliest = (frame) => (frame.dated ? -Infinity : 0);
/* The earliest moment its dependencies allow, or null when it has none. */
export function ready(model, task) {
  const end = (id) => model.taskById.get(id)?.end;
  const all = task.all.map(end).filter(Number.isFinite);
  const any = task.any.map(end).filter(Number.isFinite);
  return all.length || any.length ? Math.max(...all, any.length ? Math.min(...any) : -Infinity) : null;
}
/* A task goes where it is put, on any performer and at any time. What that breaks is a Problem, and never a
   reason to put it somewhere else. Only at the very moment when what it waits for has finished does it lose
   its own time: then it starts as soon as it can. */
export function moveTask(sim, model, id, start, performer) {
  const raw = item(sim, 'task', id);
  const task = model.taskById.get(id);
  if (!raw || !task) return;
  if (Number.isFinite(start) && start !== task.start) {
    if (start === ready(model, task)) delete raw.start;
    else raw.start = writeStart(model.frame, start, raw.start);
  }
  if (performer !== undefined && performer !== task.performerId) setAt(raw, 'actor_id', performer);
}
/* typed: the unit that a person used for it, if one did. */
export const setDuration = (raw, minutes, sim, typed) => {
  raw.duration = writeDuration(minutes, raw.duration, timeUnit(sim), typed);
};
export const setStart = (raw, f, time) => {
  if (time == null) delete raw.start;
  else raw.start = writeStart(f, time, raw.start);
};

/* ---------- State Libraries ---------- */
export const librariesOf = (sim) =>
  sim.state_libraries && plain(sim.state_libraries) ? sim.state_libraries : {};
export function addLibrary(sim, name) {
  const libraries = (sim.state_libraries ||= {});
  const id = unique(slug(name) || 'library', Object.keys(libraries));
  libraries[id] = { states: ['available'], appearances: {} };
  return id;
}
/* States that objects start in or that the run reaches, so they cannot be removed from under it. */
export function usedStates(model, id) {
  const out = new Map();
  for (const object of model.objects)
    if (object.state_library === id)
      for (const p of model.series.get(`${object.id}\u0000state`)?.points || [
        { value: object.properties?.state }
      ])
        if (p.value) out.set(p.value, object.name || object.id);
  return out;
}
export { DAY };
