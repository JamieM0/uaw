// WorkSpec 2 authoritative evaluator/runtime.
// Dependency-free UMD module shared by Node, the CLI, Studio, playback and State Visuals.
(function (root, factory) {
    const api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    if (root) root.WorkSpecRuntime = api;
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    const NS = 'https://universalautomation.wiki/workspec';
    const COMPARISONS = new Set(['==', '!=', '<', '<=', '>', '>=']);
    const ARITHMETIC = new Set(['+', '-', '*', '/', 'min', 'max']);
    const MEMBER_QUANTIFIERS = new Set(['all_members', 'any_members', 'no_members']);
    const OBJECT_FIELDS = new Set(['id', 'type', 'name', 'emoji', 'location', 'state_library', 'appearance']);
    const TASK_FIELDS = new Set(['id', 'actor_id', 'start', 'end', 'duration', 'location', 'description', 'priority', 'tags', 'status', 'actual_end', 'progress']);
    const TERMINAL_TASK_STATES = new Set(['completed', 'failed', 'skipped', 'blocked', 'interrupted', 'cancelled']);
    const LOCATION_FIELDS = new Set(['id', 'name', 'parent_id', 'shape', 'coordinates', 'position', 'emoji']);
    const BUILTIN_OBJECT_TYPES = new Set(['actor', 'equipment', 'resource', 'product', 'service', 'display', 'screen_element', 'digital_object']);
    const RESERVED_TYPE_NAMES = new Set(['timeline_actors', 'any', 'unknown']);
    const DISALLOWED_TYPE_ALIASES = new Set(['machine', 'person', 'tool', 'material', 'location', 'ui']);
    const COMPACT_ENTITY_ID = /^(?=.{1,250}$)[a-z][a-z0-9_]*(?::[a-z][a-z0-9_]{0,249})?$/;

    const own = (value, key) => Object.prototype.hasOwnProperty.call(value, key);
    const plain = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
    const clone = (value) => value === undefined ? undefined : JSON.parse(JSON.stringify(value));
    const arrayFrom = (value, key, fallback = []) => {
        if (plain(value) && own(value, key)) return Array.isArray(value[key]) ? value[key] : [];
        return Array.isArray(fallback) ? fallback : [];
    };
    const ptrEscape = (value) => String(value).replace(/~/g, '~0').replace(/\//g, '~1');
    const pointer = (parts) => '/' + parts.map(ptrEscape).join('/');
    const simOf = (documentValue) => plain(documentValue && documentValue.simulation) ? documentValue.simulation : documentValue;

    function problem(metricId, detail, instance, context, severity, suggestions) {
        const scope = metricId.startsWith('constraint.')
            ? 'constraint'
            : (metricId.startsWith('changes.') || metricId === 'generator.compile.failed')
                ? 'source'
                : 'runtime';
        const source = scope === 'constraint'
            ? 'constraints.workspec.js'
            : metricId.startsWith('changes.')
                ? 'changes.workspec.js'
                : metricId === 'generator.compile.failed'
                    ? 'generator.workspec.js'
                    : 'resolved-history';
        return {
            type: `${NS}/errors/${metricId}`,
            title: metricId.split('.').map((part) => part.replace(/_/g, ' ')).join(' '),
            severity: severity || 'error',
            detail,
            instance: instance || '/',
            metric_id: metricId,
            scope,
            provenance: { layer: scope, source },
            context: context || {},
            suggestions: Array.isArray(suggestions) ? suggestions : []
        };
    }

    // config.time_unit defaults to minutes and is read case- and
    // space-insensitively, matching the document validator.
    function normalizeUnit(unit) {
        if (unit === undefined || unit === null) return 'minutes';
        return typeof unit === 'string' ? unit.trim().toLowerCase() : unit;
    }

    function parseDurationToMinutes(value, unit) {
        unit = normalizeUnit(unit);
        if (typeof value === 'string') value = value.trim();
        if (typeof value === 'number') {
            if (!Number.isInteger(value) || value <= 0) return { ok: false, minutes: null };
            const factor = unit === 'seconds' ? 1 / 60 : unit === 'hours' ? 60 : unit === 'minutes' ? 1 : null;
            return factor === null ? { ok: false, minutes: null } : { ok: true, minutes: value * factor };
        }
        if (typeof value !== 'string') return { ok: false, minutes: null };
        const shorthand = value.match(/^([0-9]+(?:\.[0-9]+)?)([smhdwWM])$/);
        if (shorthand) {
            const amount = Number(shorthand[1]);
            const factors = { s: 1 / 60, m: 1, h: 60, d: 1440, w: 10080, W: 10080, M: 43200 };
            return amount > 0 ? { ok: true, minutes: amount * factors[shorthand[2]] } : { ok: false, minutes: null };
        }
        const iso = value.toUpperCase().match(/^P(?:(\d+)Y)?(?:(\d+)M)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/);
        if (!iso) return { ok: false, minutes: null };
        const parts = iso.slice(1).map((v) => Number(v || 0));
        const minutes = parts[0] * 525600 + parts[1] * 43200 + parts[2] * 1440 + parts[3] * 60 + parts[4] + parts[5] / 60;
        return minutes > 0 ? { ok: true, minutes } : { ok: false, minutes: null };
    }

    function parseTime(value) {
        if (typeof value !== 'string') return null;
        value = value.trim();
        const match = value.match(/^([01][0-9]|2[0-3]):([0-5][0-9])(?::([0-5][0-9]))?$/);
        if (match) return Number(match[1]) * 60 + Number(match[2]) + Number(match[3] || 0) / 60;
        const iso = value.match(/^(\d{4})-(\d{2})-(\d{2})T([01]\d|2[0-3]):([0-5]\d):([0-5]\d)(?:\.\d+)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/);
        if (!iso) return null;
        const year = Number(iso[1]); const month = Number(iso[2]); const day = Number(iso[3]);
        if (month < 1 || month > 12 || day < 1 || day > new Date(Date.UTC(year, month, 0)).getUTCDate()) return null;
        const ms = Date.parse(value);
        return Number.isFinite(ms) ? ms / 60000 : null;
    }

    function parseTaskStart(value) {
        if (plain(value) && Number.isInteger(value.day) && value.day > 0) {
            const base = parseTime(value.time);
            return base === null ? { ok: false } : { ok: true, startMinutes: (value.day - 1) * 1440 + base, kind: 'daytime' };
        }
        const minutes = parseTime(value);
        return minutes === null ? { ok: false } : { ok: true, startMinutes: minutes, kind: String(value).includes('T') ? 'datetime' : 'time' };
    }

    function formatTaskStartLike(value, minutes) {
        const whole = Math.max(0, Math.round(minutes));
        const day = Math.floor(whole / 1440) + 1;
        const clock = whole % 1440;
        const hhmm = `${String(Math.floor(clock / 60)).padStart(2, '0')}:${String(clock % 60).padStart(2, '0')}`;
        if (plain(value) && Number.isInteger(value.day)) return { day, time: hhmm };
        if (typeof value === 'string' && value.includes('T')) return new Date(whole * 60000).toISOString().replace('.000Z', 'Z');
        return hhmm;
    }

    function parseOffset(value, unit) {
        unit = normalizeUnit(unit);
        if (typeof value === 'string') value = value.trim();
        if (value === 0 || value === '0m' || value === 'PT0M') return { ok: true, minutes: 0 };
        if (typeof value === 'number') {
            if (!Number.isInteger(value)) return { ok: false, minutes: null };
            const factor = unit === 'seconds' ? 1 / 60 : unit === 'hours' ? 60 : unit === 'minutes' ? 1 : null;
            return factor === null ? { ok: false, minutes: null } : { ok: true, minutes: value * factor };
        }
        const negative = typeof value === 'string' && value.startsWith('-');
        const parsed = parseDurationToMinutes(negative ? value.slice(1) : value, unit);
        return parsed.ok ? { ok: true, minutes: negative ? -parsed.minutes : parsed.minutes } : { ok: false, minutes: null };
    }

    function kindOf(value) {
        if (value === null) return 'null';
        if (Array.isArray(value)) return 'array';
        return typeof value === 'object' ? 'object' : typeof value;
    }

    function result(value, kind) { return { ok: true, value: clone(value), kind: kind || kindOf(value) }; }
    function failure(metricId, detail, instance, context, suggestions) { return { ok: false, problem: problem(metricId, detail, instance, context, undefined, suggestions) }; }

    const STRUCTURED_REFERENCE_KEYS = new Set(['object', 'task', 'location', 'clock', 'field', 'property', 'literal']);

    function compactReference(entity, member) { return `@${entity}.${member}`; }

    function formatCompactReference(entity, member) {
        if (typeof entity !== 'string' || !COMPACT_ENTITY_ID.test(entity) || entity === 'now') throw new TypeError('Compact reference entity must be a valid entity ID other than now.');
        if (typeof member !== 'string' || !member || member.includes('.') || member.includes('@')) throw new TypeError('Compact reference member must be a non-empty direct member without dots.');
        return compactReference(entity, member);
    }

    // Every ValueExpression consumer calls this normalizer. Compact and legacy
    // structured forms therefore share one evaluator and one semantic shape.
    function normalizeValueExpression(value) {
        if (typeof value === 'string') {
            if (value.startsWith('@@')) return { ok: true, kind: 'literal', value: value.slice(1), escaped: true };
            if (!value.startsWith('@')) return { ok: true, kind: 'literal', value };
            if (value === '@now') return { ok: true, kind: 'reference', reference: { clock: 'now', syntax: 'compact' } };
            if (value.startsWith('@now.')) {
                return { ok: false, metric_id: 'reference.clock.invalid', detail: "'@now' is the only clock form; it cannot have a member.", suggestions: ['Use "@now".'] };
            }
            const body = value.slice(1);
            const firstDot = body.indexOf('.');
            if (firstDot <= 0 || firstDot !== body.lastIndexOf('.') || firstDot === body.length - 1) {
                return {
                    ok: false,
                    metric_id: 'reference.compact.grammar',
                    detail: `Invalid compact reference '${value}'. Compact references contain exactly one dot: @entity.member.`,
                    suggestions: ['Use compact syntax such as "@shipment.temperature". Nested paths are not supported.']
                };
            }
            const entity = body.slice(0, firstDot); const member = body.slice(firstDot + 1);
            if (!COMPACT_ENTITY_ID.test(entity) || member.includes('@') || !member) {
                return {
                    ok: false,
                    metric_id: 'reference.compact.grammar',
                    detail: `Invalid compact reference '${value}'.`,
                    suggestions: ['Use compact syntax such as "@shipment.temperature".']
                };
            }
            return { ok: true, kind: 'reference', reference: { entity, member, mode: 'auto', syntax: 'compact' } };
        }

        if (!plain(value)) return { ok: true, kind: 'literal', value };
        const keys = Object.keys(value);
        if (keys.length === 1 && ARITHMETIC.has(keys[0])) {
            return { ok: true, kind: 'derived', operator: keys[0], operands: value[keys[0]] };
        }
        if (keys.length === 1 && own(value, 'count_members')) {
            return { ok: true, kind: 'count_members', specification: value.count_members };
        }
        if (keys.length === 1 && own(value, 'select_member')) {
            return { ok: true, kind: 'select_member', specification: value.select_member };
        }
        if (keys.length === 1 && own(value, 'literal')) return { ok: true, kind: 'literal', value: value.literal, wrapped: true };
        if (keys.length === 1 && own(value, 'clock')) {
            if (value.clock === 'now') return { ok: true, kind: 'reference', reference: { clock: 'now', syntax: 'structured' } };
            return { ok: false, metric_id: 'reference.clock.invalid', detail: "The only clock reference is '@now'.", suggestions: ['Use "@now".'] };
        }

        const selectorKeys = ['object', 'task', 'location'].filter((key) => own(value, key));
        const memberKeys = ['field', 'property'].filter((key) => own(value, key));
        if (keys.length === 2 && selectorKeys.length === 1 && memberKeys.length === 1) {
            const selector = selectorKeys[0]; const mode = memberKeys[0];
            const entity = value[selector]; const member = value[mode];
            const validKinds = selector !== 'task' || mode === 'field';
            if (validKinds && typeof entity === 'string' && entity && typeof member === 'string' && member && !member.includes('.')) {
                return { ok: true, kind: 'reference', reference: { entity, member, mode, selector, syntax: 'structured' } };
            }
        }

        // An object with an unrelated extra key is an ordinary object literal,
        // even if two of its keys happen to resemble a compatibility reference.
        const allKeysAreReferenceKeys = keys.length > 0 && keys.every((key) => STRUCTURED_REFERENCE_KEYS.has(key));
        if (allKeysAreReferenceKeys && keys.some((key) => key !== 'literal')) {
            return {
                ok: false,
                metric_id: 'reference.structured.malformed',
                detail: 'Malformed structured compatibility reference.',
                suggestions: ['Use compact syntax such as "@shipment.temperature".']
            };
        }
        return { ok: true, kind: 'literal', value };
    }

    function isValueReference(value) {
        const normalized = normalizeValueExpression(value);
        return normalized.ok && normalized.kind === 'reference';
    }

    function referenceIdentity(reference) {
        if (reference.clock) return '@now';
        if (reference.entity === 'current' && reference.syntax === 'structured' && reference.selector === 'task') return '@$current_task.' + reference.member;
        return compactReference(reference.entity, reference.member);
    }

    function collectEntities(documentValue) {
        const sim = simOf(documentValue) || {};
        const entities = [];
        const add = (entity, kind, parts) => {
            if (plain(entity) && typeof entity.id === 'string' && entity.id) entities.push({ entity, kind, parts });
        };
        add(sim.meta, 'simulation', ['simulation', 'meta']);
        const world = sim.world || {};
        const worldLayout = plain(world.layout) ? world.layout : {};
        const legacyLayout = plain(sim.layout) ? sim.layout : {};
        const hasCanonicalLocations = Array.isArray(worldLayout.locations);
        const hasCanonicalObjects = Array.isArray(world.objects);
        const hasCanonicalTasks = plain(sim.process) && Array.isArray(sim.process.tasks);
        const mainLocations = hasCanonicalLocations ? worldLayout.locations : arrayFrom(legacyLayout, 'locations');
        const mainObjects = hasCanonicalObjects ? world.objects : arrayFrom(sim, 'objects');
        const tasks = hasCanonicalTasks ? sim.process.tasks : arrayFrom(sim, 'tasks');
        const locationsBase = hasCanonicalLocations ? ['simulation', 'world', 'layout', 'locations'] : ['simulation', 'layout', 'locations'];
        const objectsBase = hasCanonicalObjects ? ['simulation', 'world', 'objects'] : ['simulation', 'objects'];
        const tasksBase = hasCanonicalTasks ? ['simulation', 'process', 'tasks'] : ['simulation', 'tasks'];
        mainLocations.forEach((e, i) => add(e, 'location', locationsBase.concat(i)));
        mainObjects.forEach((e, i) => add(e, 'object', objectsBase.concat(i)));
        tasks.forEach((e, i) => {
            add(e, 'task', tasksBase.concat(i));
            (e.interactions || []).forEach((interaction, j) => {
                if (interaction && interaction.action === 'create') add(interaction.object, 'object', tasksBase.concat([i, 'interactions', j, 'object']));
            });
        });
        Object.entries(sim.day_types || {}).forEach(([key, dayType]) => {
            (dayType.locations || []).forEach((e, i) => add(e, 'location', ['simulation', 'day_types', key, 'locations', i]));
            (dayType.objects || []).forEach((e, i) => add(e, 'object', ['simulation', 'day_types', key, 'objects', i]));
            (dayType.tasks || []).forEach((e, i) => add(e, 'task', ['simulation', 'day_types', key, 'tasks', i]));
        });
        const digital = sim.digital_space || {};
        (digital.digital_locations || digital.locations || []).forEach((e, i) => add(e, 'digital_location', ['simulation', 'digital_space', 'digital_locations', i]));
        (digital.digital_objects || digital.objects || []).forEach((e, i) => add(e, 'digital_object', ['simulation', 'digital_space', 'digital_objects', i]));
        (digital.connections || []).forEach((e, i) => add(e, 'connection', ['simulation', 'digital_space', 'connections', i]));
        (digital.data_flows || []).forEach((e, i) => add(e, 'data_flow', ['simulation', 'digital_space', 'data_flows', i]));
        (sim.displays || world.displays || []).forEach((display, i) => {
            add(display, 'display', ['simulation', 'displays', i]);
            (display.rectangles || display.elements || []).forEach((e, j) => add(e, 'display_element', ['simulation', 'displays', i, 'rectangles', j]));
            (((display.navigation || {}).screens) || display.navigation_screens || []).forEach((e, j) => add(e, 'display_screen', ['simulation', 'displays', i, 'navigation', 'screens', j]));
        });
        return entities;
    }

    function buildIndex(documentValue) {
        const sim = simOf(documentValue) || {};
        const problems = [];
        const ids = new Map();
        collectEntities(documentValue).forEach((entry) => {
            if (entry.entity.id === 'current') {
                problems.push(problem('reference.id.reserved_current', "The exact entity id 'current' is reserved.", pointer(entry.parts.concat('id')), { id: 'current', kind: entry.kind }));
            }
            if (ids.has(entry.entity.id)) {
                const first = ids.get(entry.entity.id);
                problems.push(problem('reference.id.duplicate', `Entity id '${entry.entity.id}' is used by both a ${first.kind} and a ${entry.kind}.`, pointer(entry.parts.concat('id')), { id: entry.entity.id, first_kind: first.kind, second_kind: entry.kind }));
            } else ids.set(entry.entity.id, entry);
        });
        const world = sim.world || {};
        const objectList = Array.isArray(world.objects) ? world.objects : arrayFrom(sim, 'objects');
        const locationList = Array.isArray(world.layout?.locations) ? world.layout.locations : arrayFrom(sim.layout, 'locations');
        const taskList = Array.isArray(sim.process?.tasks) ? sim.process.tasks : arrayFrom(sim, 'tasks');
        const objects = new Map(objectList.map((entity) => [entity.id, clone(entity)]));
        const locations = new Map(locationList.map((entity) => [entity.id, clone(entity)]));
        const tasks = new Map(taskList.map((entity) => [entity.id, entity]));
        const tasksBase = Array.isArray(sim.process?.tasks)
            ? '/simulation/process/tasks'
            : '/simulation/tasks';
        return { sim, ids, objects, locations, tasks, tasksBase, problems };
    }

    function makeInitialState(index) {
        const createDeclarations = new Map();
        collectEntities(index.sim).forEach((entry) => {
            if (entry.kind !== 'object' || entry.parts.at(-1) !== 'object' || !entry.parts.includes('interactions')) return;
            const declaredAt = pointer(entry.parts.slice(0, -1));
            if (!createDeclarations.has(entry.entity.id)) createDeclarations.set(entry.entity.id, new Set());
            createDeclarations.get(entry.entity.id).add(declaredAt);
        });
        const state = {
            objects: new Map([...index.objects].map(([id, value]) => [id, shareable(clone(value))])),
            locations: new Map([...index.locations].map(([id, value]) => [id, shareable(clone(value))])),
            kinds: new Map(),
            statuses: new Map([...index.tasks.keys()].map((id) => [id, 'pending'])),
            taskRuntime: new Map(),
            active: new Map(),
            reservations: [],
            temporary: new Map(),
            usage: new Set(),
            entityKinds: new Map([...index.ids].map(([id, entry]) => [id, entry.kind])),
            createDeclarations,
            stateLibraries: shareable(clone(index.sim.state_libraries || {})),
            typeDefinitions: shareable(clone(index.sim.type_definitions || {}))
        };
        index.tasks.forEach((_task, id) => putOwned(state, 'taskRuntime', id, { actual_end: undefined, progress: undefined, assignment_history: [] }));
        ownedBy(state).reservations = { live: state.reservations, shared: null };
        return state;
    }

    // Run states share what did not change.
    //
    // A state is copied several times for each history entry, so a copy must
    // not cost a deep copy of every object. Instead, the objects, locations,
    // task records, temporary captures and the reservation list are shared
    // between a state and its copies, and a state gets its own copy of one of
    // them only when it is about to change it.
    //
    // The rule that keeps this safe: a value that more than one state can
    // reach is never changed again. A state may change a value in place only
    // if it owns that value, and `ownership` records what each state owns.
    // Every in-place change in this file therefore goes through ownedForWrite,
    // putOwned or ownedReservations. cloneState gives the copy its own
    // plain-JSON version of each owned value, exactly what the former deep
    // copy produced, and keeps it until the owner changes the value again.
    //
    // Locations, State Libraries, type definitions and create declarations
    // are never changed after the initial state is built, so they are shared
    // as they are.
    const SHARED_STATE_CHECKS = false;
    const ownership = new WeakMap();

    // With SHARED_STATE_CHECKS on (test/runtime-state-sharing.test.js runs a
    // build with it on), every shared value is deep-frozen, so a change that
    // bypasses the rule above throws instead of silently altering recorded
    // history.
    function shareable(value) {
        if (SHARED_STATE_CHECKS) deepFreeze(value);
        return value;
    }

    function ownedBy(state) {
        let owned = ownership.get(state);
        if (!owned) {
            owned = { objects: new Map(), taskRuntime: new Map(), temporary: new Map(), reservations: null };
            ownership.set(state, owned);
        }
        return owned;
    }

    // Returns the value of state[field].get(id) in a form this state may
    // change in place, or undefined when there is none.
    function ownedForWrite(state, field, id) {
        const current = state[field].get(id);
        if (current === undefined) return undefined;
        const owned = ownedBy(state)[field];
        const slot = owned.get(id);
        if (slot && slot.live === current) { slot.shared = null; return current; }
        const copy = clone(current);
        state[field].set(id, copy);
        owned.set(id, { live: copy, shared: null });
        return copy;
    }

    // Stores a new value that this state may go on changing in place.
    function putOwned(state, field, id, value) {
        state[field].set(id, value);
        ownedBy(state)[field].set(id, { live: value, shared: null });
        return value;
    }

    // Returns state.reservations as a list this state may change in place.
    function ownedReservations(state) {
        const owned = ownedBy(state);
        const slot = owned.reservations;
        if (slot && slot.live === state.reservations) { slot.shared = null; return state.reservations; }
        state.reservations = state.reservations.slice();
        owned.reservations = { live: state.reservations, shared: null };
        return state.reservations;
    }

    function sharedMap(state, field, owned) {
        const copy = new Map(state[field]);
        if (owned) owned[field].forEach((slot, id) => {
            if (copy.get(id) !== slot.live) { owned[field].delete(id); return; }
            if (!slot.shared) slot.shared = shareable(clone(slot.live));
            copy.set(id, slot.shared);
        });
        return copy;
    }

    function cloneState(state) {
        const owned = ownership.get(state);
        let reservations = state.reservations;
        if (owned?.reservations?.live === reservations) {
            if (!owned.reservations.shared) owned.reservations.shared = shareable(clone(reservations));
            reservations = owned.reservations.shared;
        }
        return {
            objects: sharedMap(state, 'objects', owned),
            locations: new Map(state.locations),
            kinds: new Map(state.kinds), statuses: new Map(state.statuses), active: new Map(state.active),
            taskRuntime: sharedMap(state, 'taskRuntime', owned),
            reservations,
            temporary: sharedMap(state, 'temporary', owned),
            usage: new Set(state.usage || []),
            entityKinds: new Map(state.entityKinds || []),
            createDeclarations: new Map(state.createDeclarations || []),
            stateLibraries: state.stateLibraries || {},
            typeDefinitions: state.typeDefinitions || {}
        };
    }

    function runtimeBaseType(type, definitions, seen = new Set()) {
        if (BUILTIN_OBJECT_TYPES.has(type)) return type;
        if (typeof type !== 'string' || !type || seen.has(type)) return '';
        seen.add(type);
        const definition = definitions?.[type];
        return plain(definition) ? runtimeBaseType(definition.extends, definitions, seen) : '';
    }

    function validateRuntimeCreatedObject(created, state, instance) {
        const problems = [];
        if (!plain(created)) return [problem('object.integrity.invalid_object', 'Runtime create requires an object value.', instance)];
        const missing = ['id', 'type', 'name'].filter((field) => typeof created[field] !== 'string' || !created[field].trim());
        if (missing.length) problems.push(problem('object.integrity.missing_required_fields', `Runtime-created object is missing required field(s): ${missing.join(', ')}.`, instance, { missing }));
        if (typeof created.id !== 'string' || !COMPACT_ENTITY_ID.test(created.id)) {
            problems.push(problem('object.integrity.invalid_object_id', `Runtime-created object id '${String(created.id)}' is invalid.`, `${instance}/object/id`, { object_id: created.id }));
        } else if (created.id.includes(':') && created.id.split(':')[0] !== created.type) {
            problems.push(problem('object.integrity.namespace_mismatch', `Runtime-created object id '${created.id}' does not match type '${created.type}'.`, `${instance}/object/id`, { object_id: created.id, type: created.type }));
        }
        if (created.id === 'current') {
            problems.push(problem('reference.id.reserved_current', "The exact entity id 'current' is reserved.", `${instance}/object/id`, { id: 'current', kind: 'object' }));
        } else if (typeof created.id === 'string' && state.entityKinds?.has(created.id)
            && !(state.entityKinds.get(created.id) === 'object'
                && !state.objects.has(created.id)
                && state.createDeclarations?.get(created.id)?.has(instance))) {
            problems.push(problem('reference.id.duplicate', `Runtime-created object id '${created.id}' collides with an existing ${state.entityKinds.get(created.id)} id.`, `${instance}/object/id`, { id: created.id, first_kind: state.entityKinds.get(created.id), second_kind: 'object' }));
        }
        if (typeof created.type === 'string' && (created.type.startsWith('_') || RESERVED_TYPE_NAMES.has(created.type))) {
            problems.push(problem('schema.integrity.disallowed_types', `Runtime-created object '${String(created.id)}' uses reserved type '${created.type}'.`, `${instance}/object/type`, { object_id: created.id, type: created.type }));
        }
        if (DISALLOWED_TYPE_ALIASES.has(created.type)) {
            problems.push(problem('object.integrity.disallowed_type_alias', `Runtime-created object '${String(created.id)}' uses disallowed legacy type alias '${created.type}'.`, `${instance}/object/type`, { object_id: created.id, type: created.type }));
        }
        const baseType = runtimeBaseType(created.type, state.typeDefinitions);
        if (!baseType) problems.push(problem('object.integrity.missing_type_definition', `Runtime-created object '${String(created.id)}' uses unknown type '${String(created.type)}'.`, `${instance}/object/type`, { object_id: created.id, type: created.type }));
        const properties = plain(created.properties) ? created.properties : {};
        if (['resource', 'product', 'digital_object'].includes(baseType)
            && (typeof properties.quantity !== 'number' || !Number.isFinite(properties.quantity) || properties.quantity < 0)) {
            problems.push(problem('object.integrity.missing_required_properties', `Runtime-created quantifiable object '${String(created.id)}' requires numeric properties.quantity >= 0.`, `${instance}/object/properties/quantity`, { object_id: created.id, type: created.type, quantity: properties.quantity }));
        }
        if (['actor', 'equipment', 'service', 'display', 'screen_element', 'digital_object'].includes(baseType)
            && (typeof properties.state !== 'string' || !properties.state.trim())) {
            problems.push(problem('object.integrity.missing_required_properties', `Runtime-created stateful object '${String(created.id)}' requires string properties.state.`, `${instance}/object/properties/state`, { object_id: created.id, type: created.type }));
        }
        if (created.location !== undefined && (typeof created.location !== 'string' || !state.locations.has(created.location))) {
            problems.push(problem('object.reference.invalid_location', `Runtime create would place '${String(created.id)}' in undeclared location '${String(created.location)}'.`, instance, { object_id: created.id, location: created.location }));
        }
        if (created.state_library !== undefined) {
            if (typeof created.state_library !== 'string' || !plain(state.stateLibraries?.[created.state_library])) {
                problems.push(problem('state_visuals.reference.unknown_library', `Runtime-created object '${String(created.id)}' references unknown State Library '${String(created.state_library)}'.`, `${instance}/object/state_library`, { object_id: created.id, state_library: created.state_library }));
            } else if (!Array.isArray(state.stateLibraries[created.state_library].states)
                || !state.stateLibraries[created.state_library].states.includes(properties.state)) {
                problems.push(problem('state_visuals.reference.invalid_runtime_state', `Runtime create would assign '${String(created.id)}' state '${String(properties.state)}', which is not declared by State Library '${created.state_library}'.`, instance, { object_id: created.id, state_library: created.state_library, state: properties.state }));
            }
        }
        if (created.appearance !== undefined) {
            if (typeof created.appearance !== 'string' || !created.appearance.trim()) {
                problems.push(problem('state_visuals.reference.invalid_appearance', `Runtime-created object '${String(created.id)}' has an empty appearance reference.`, `${instance}/object/appearance`, { object_id: created.id }));
            } else if (!created.state_library) {
                problems.push(problem('state_visuals.reference.appearance_without_library', `Runtime-created object '${String(created.id)}' sets an appearance without a State Library.`, `${instance}/object/appearance`, { object_id: created.id, appearance: created.appearance }));
            } else if (!plain(state.stateLibraries?.[created.state_library]?.appearances?.[created.appearance])) {
                problems.push(problem('state_visuals.reference.unknown_appearance', `Runtime-created object '${String(created.id)}' references unknown appearance '${created.appearance}'.`, `${instance}/object/appearance`, { object_id: created.id, state_library: created.state_library, appearance: created.appearance }));
            }
        }
        const definition = state.typeDefinitions?.[created.type];
        Object.entries(definition?.additional_properties || {}).forEach(([member, declaration]) => {
            if (!own(properties, member)) return;
            const value = properties[member]; const expected = declaration?.type;
            const valid = expected === 'integer' ? Number.isInteger(value)
                : expected === 'number' ? typeof value === 'number' && Number.isFinite(value)
                    : expected === 'array' ? Array.isArray(value)
                        : expected === 'object' ? plain(value)
                            : typeof value === expected;
            if (!valid) problems.push(problem('object.property.type.declared', `Property '${member}' on runtime-created '${String(created.id)}' is ${kindOf(value)} but custom type '${created.type}' declares ${String(expected)}.`, `${instance}/object/properties/${ptrEscape(member)}`, { object_id: created.id, property: member, expected, actual: kindOf(value) }));
        });
        return problems;
    }

    function entityFor(reference, context) {
        let id = reference.entity;
        let kind = reference.selector;
        const bound = context.bindings && context.bindings[id];
        if (bound) {
            id = typeof bound === 'string' ? bound : bound.id;
            kind = typeof bound === 'string' ? undefined : bound.kind;
        }
        if (id === 'current') {
            if (!context.currentTask) return failure('reference.current.unavailable', "'@current' requires a current task performer.", context.instance, {}, ['Use "@current.member" only inside a task expression.']);
            if (reference.syntax === 'structured' && reference.selector === 'task') {
                id = context.currentTask.id; kind = 'task';
            } else {
                id = context.currentTask.__selected_actor_id || context.currentTask.actor_id; kind = 'object';
            }
        }

        if (!kind) {
            if (context.state.objects.has(id)) kind = 'object';
            else if (context.state.locations.has(id)) kind = 'location';
            else {
                const declared = context.index.ids.get(id);
                if (!declared) return failure('reference.entity.unknown', `Unknown entity '${id}'.`, context.instance, { entity_id: id }, [`Declare '${id}' or use a reference such as "${compactReference(id, reference.member)}" with an existing entity ID.`]);
                kind = declared.kind;
            }
        }

        let entity = null; let allowlist = null;
        if (kind === 'object') { entity = context.state.objects.get(id); allowlist = OBJECT_FIELDS; }
        else if (kind === 'location') { entity = context.state.locations.get(id); allowlist = LOCATION_FIELDS; }
        else if (kind === 'task') { entity = context.index.tasks.get(id); allowlist = TASK_FIELDS; }
        else return failure('reference.entity.unsupported', `Entity '${id}' is a ${kind}, which is not referenceable in ValueExpression positions.`, context.instance, { entity_id: id, kind });

        if (!entity) {
            const declared = context.index.ids.get(id);
            const detail = declared
                ? `Entity '${id}' is not available at this point in the simulation.`
                : `Unknown entity '${id}'.`;
            return failure(declared ? 'reference.entity.unavailable' : 'reference.entity.unknown', detail, context.instance, { entity_id: id });
        }
        return { ok: true, entity, id, kind, allowlist };
    }

    function evaluateValue(expression, context) {
        const normalized = normalizeValueExpression(expression);
        if (!normalized.ok) return failure(normalized.metric_id, normalized.detail, context.instance, {}, normalized.suggestions);
        if (normalized.kind === 'literal') return result(normalized.value);
        if (normalized.kind === 'derived') {
            if (!Array.isArray(normalized.operands) || normalized.operands.length < 2) return failure('value.arithmetic.arity', `Arithmetic operator '${normalized.operator}' requires at least two operands.`, context.instance);
            const values = normalized.operands.map((operand, index) => evaluateValue(operand, { ...context, instance: `${context.instance}/${normalized.operator}/${index}` }));
            const failed = values.find((entry) => !entry.ok); if (failed) return failed;
            if (values.some((entry) => entry.kind !== 'number' || !Number.isFinite(entry.value))) return failure('value.arithmetic.type', `Arithmetic operator '${normalized.operator}' requires finite numeric operands.`, context.instance);
            if (normalized.operator === '/' && values.slice(1).some((entry) => entry.value === 0)) return failure('value.arithmetic.division_by_zero', 'Division by zero is not allowed.', context.instance);
            let computed;
            if (normalized.operator === '+') computed = values.reduce((sum, entry) => sum + entry.value, 0);
            else if (normalized.operator === '-') computed = values.slice(1).reduce((value, entry) => value - entry.value, values[0].value);
            else if (normalized.operator === '*') computed = values.reduce((value, entry) => value * entry.value, 1);
            else if (normalized.operator === '/') computed = values.slice(1).reduce((value, entry) => value / entry.value, values[0].value);
            else if (normalized.operator === 'min') computed = Math.min(...values.map((entry) => entry.value));
            else computed = Math.max(...values.map((entry) => entry.value));
            return Number.isFinite(computed) ? result(computed, 'number') : failure('value.arithmetic.non_finite', 'Arithmetic result must be finite.', context.instance);
        }
        if (normalized.kind === 'count_members') {
            const members = evaluateCollectionPredicate(normalized.specification, context, 'where');
            return members.ok ? result(members.matches.length, 'number') : members;
        }
        if (normalized.kind === 'select_member') return selectCollectionMember(normalized.specification, context);
        const reference = normalized.reference;
        if (reference.clock === 'now') return result(context.now, 'instant');
        const selected = entityFor(reference, context);
        if (!selected.ok) return selected;
        if ((selected.kind === 'object' || selected.kind === 'location') && context.state.usage) context.state.usage.add(selected.id);
        const member = reference.member;
        const useBuiltIn = reference.mode === 'field' || (reference.mode === 'auto' && selected.allowlist.has(member));
        if (useBuiltIn) {
            if (!selected.allowlist.has(member)) return failure('reference.member.unknown', `Unknown member '${member}' on ${selected.kind} '${selected.id}'.`, context.instance, { member, kind: selected.kind }, [`Use "${compactReference(selected.id, member)}" with an allowed built-in field or direct property.`]);
            if (selected.kind === 'task') {
                const timing = context.timings.get(selected.id);
                if (member === 'end') return result(timing && timing.end, 'instant');
                if (member === 'start') return result(timing && timing.start, 'instant');
                if (member === 'duration') return result(timing && timing.duration, 'duration');
                if (member === 'actor_id') return result(selected.entity.__selected_actor_id || selected.entity.actor_id, 'string');
                if (member === 'status') return result(context.state.statuses.get(selected.id), 'string');
                if (member === 'actual_end') {
                    const value = context.state.taskRuntime.get(selected.id)?.actual_end;
                    return value === undefined ? failure('reference.task.actual_end.unresolved', `Task '${selected.id}' has not terminated, so actual_end is unresolved.`, context.instance, { task_id: selected.id }) : result(value, 'instant');
                }
                if (member === 'progress') {
                    if (!own(selected.entity, 'progress')) return failure('reference.task.progress.undeclared', `Task '${selected.id}' has no progress declaration.`, context.instance, { task_id: selected.id });
                    const value = context.state.taskRuntime.get(selected.id)?.progress;
                    return value === undefined ? failure('reference.task.progress.unresolved', `Task '${selected.id}' has not terminated, so progress is unresolved.`, context.instance, { task_id: selected.id }) : result(value);
                }
            }
            if (!own(selected.entity, member)) return failure('reference.member.missing', `${selected.kind} '${selected.id}' has no built-in field '${member}' value.`, context.instance, { member, kind: selected.kind });
            return result(selected.entity[member]);
        }
        if (selected.kind === 'task') return failure('reference.member.unknown', `Unknown member '${member}' on task '${selected.id}'.`, context.instance, { member, kind: selected.kind }, [`Use an allowed task field such as "${compactReference(selected.id, 'end')}".`]);
        const properties = plain(selected.entity.properties) ? selected.entity.properties : {};
        if (!own(properties, member)) return failure('reference.member.unknown', `Unknown member '${member}' on ${selected.kind} '${selected.id}'.`, context.instance, { member, kind: selected.kind }, [`Use "${compactReference(selected.id, member)}" with an existing direct property.`]);
        const propertyKind = context.state.kinds.get(`${selected.kind}:${selected.id}:${member}`);
        if (!propertyKind && typeof properties[member] === 'string') {
            const instant = parseTime(properties[member]);
            if (instant !== null) return result(instant, 'instant');
        }
        return result(properties[member], propertyKind);
    }

    function equalValues(left, right) {
        if (left.kind !== right.kind) return null;
        if (left.kind === 'object' || left.kind === 'array') return JSON.stringify(left.value) === JSON.stringify(right.value);
        return left.value === right.value;
    }

    function collectionDefinition(index, collectionId) {
        const collections = plain(index.sim.collections) ? index.sim.collections : {};
        return plain(collections[collectionId]) ? collections[collectionId] : null;
    }

    function collectionMembers(collectionId, context) {
        const definition = collectionDefinition(context.index, collectionId);
        if (!definition) return failure('collection.reference.unknown', `Unknown runtime collection '${collectionId}'.`, context.instance, { collection: collectionId });
        if (!['objects', 'locations'].includes(definition.from)) return failure('collection.source.invalid', `Collection '${collectionId}' has invalid source '${definition.from}'.`, context.instance, { collection: collectionId });
        if (definition.open === true) {
            const close = parseTaskStart(definition.closes_at);
            if (!close.ok) return failure('collection.cutoff.invalid', `Open collection '${collectionId}' requires a valid closes_at boundary.`, context.instance, { collection: collectionId });
        }
        const source = definition.from === 'objects' ? context.state.objects : context.state.locations;
        const kind = definition.from === 'objects' ? 'object' : 'location';
        const snapshot = [...source.keys()].sort().map((id) => {
            context.consumeWork?.();
            return { id, kind };
        });
        if (definition.where === undefined) return { ok: true, members: snapshot };
        const alias = definition.as;
        if (typeof alias !== 'string' || !alias || alias === 'current') return failure('collection.binding.invalid', `Collection '${collectionId}' requires a non-current member alias.`, context.instance, { collection: collectionId });
        const matches = [];
        for (const member of snapshot) {
            const local = { ...context, bindings: { ...(context.bindings || {}), [alias]: member } };
            const condition = evaluateCondition(definition.where, local);
            if (!condition.ok) return condition;
            if (condition.value) matches.push(member);
        }
        return { ok: true, members: matches };
    }

    function evaluateCollectionPredicate(specification, context, predicateKey) {
        if (!plain(specification)) return failure('collection.predicate.shape', 'A collection predicate must be an object.', context.instance);
        const collectionId = specification.collection; const alias = specification.as;
        if (typeof collectionId !== 'string' || !collectionId) return failure('collection.reference.invalid', 'A collection predicate requires collection.', context.instance);
        if (typeof alias !== 'string' || !alias || alias === 'current') return failure('collection.binding.invalid', 'A collection predicate requires a distinct member alias.', context.instance);
        const snapshot = collectionMembers(collectionId, context);
        if (!snapshot.ok) return snapshot;
        const predicate = specification[predicateKey];
        const matches = [];
        for (const member of snapshot.members) {
            if (predicate === undefined) { matches.push(member); continue; }
            const local = { ...context, bindings: { ...(context.bindings || {}), [alias]: member } };
            const condition = evaluateCondition(predicate, local);
            if (!condition.ok) return condition;
            if (condition.value) matches.push(member);
        }
        return { ok: true, members: snapshot.members, matches };
    }

    function selectCollectionMember(specification, context) {
        if (!plain(specification)) return failure('actor.selection.shape', 'select_member must be an object.', context.instance);
        const policy = specification.policy;
        if (!['first_by_id', 'lowest', 'highest'].includes(policy)) return failure('actor.selection.policy.invalid', `Unknown deterministic selection policy '${policy}'.`, context.instance);
        if ((policy === 'lowest' || policy === 'highest') && !own(specification, 'by')) return failure('actor.selection.by.missing', `Selection policy '${policy}' requires by.`, context.instance);
        const eligible = evaluateCollectionPredicate(specification, context, 'where');
        if (!eligible.ok) return eligible;
        if (!eligible.matches.length) return failure('actor.selection.empty', `Collection '${specification.collection}' has no eligible member.`, context.instance, { collection: specification.collection });
        if (policy === 'first_by_id') return result(eligible.matches.map((entry) => entry.id).sort()[0], 'string');
        const ranked = [];
        for (const member of eligible.matches) {
            const local = { ...context, bindings: { ...(context.bindings || {}), [specification.as]: member } };
            const value = evaluateValue(specification.by, local);
            if (!value.ok) return value;
            if (value.kind !== 'number' || !Number.isFinite(value.value)) return failure('actor.selection.by.type', `Selection policy '${policy}' requires a finite numeric by value.`, context.instance);
            ranked.push({ member, value: value.value });
        }
        ranked.sort((left, right) => (policy === 'lowest' ? left.value - right.value : right.value - left.value) || left.member.id.localeCompare(right.member.id));
        const tied = ranked.filter((entry) => entry.value === ranked[0].value);
        if (tied.length > 1 && specification.tie_break !== 'stable_id') return failure('actor.selection.tie', `Selection policy '${policy}' has an unresolved tie.`, context.instance, { candidate_ids: tied.map((entry) => entry.member.id) }, ['Declare "tie_break": "stable_id".']);
        return result(ranked[0].member.id, 'string');
    }

    function evaluateCondition(condition, context) {
        if (typeof condition === 'boolean') return result(condition, 'boolean');
        if (!plain(condition)) return failure('condition.shape.invalid', 'A condition must be a boolean or operator object.', context.instance);
        const keys = Object.keys(condition);
        if (keys.length !== 1) return failure('condition.operator.count', 'A condition must contain exactly one operator.', context.instance);
        const operator = keys[0];
        const operands = condition[operator];
        if (COMPARISONS.has(operator) || operator === 'contains') {
            if (!Array.isArray(operands) || operands.length !== 2) return failure('condition.operator.arity', `Operator '${operator}' requires exactly two operands.`, context.instance);
            const left = evaluateValue(operands[0], context); const right = evaluateValue(operands[1], context);
            if (!left.ok) return left; if (!right.ok) return right;
            if (operator === 'contains') {
                if (left.kind === 'array') return result(left.value.some((item) => kindOf(item) === right.kind && JSON.stringify(item) === JSON.stringify(right.value)), 'boolean');
                if (left.kind === 'string' && right.kind === 'string') return result(left.value.includes(right.value), 'boolean');
                return failure('condition.type.incompatible', "'contains' requires an array/member or string/string pair.", context.instance);
            }
            const equality = equalValues(left, right);
            if (equality === null) return failure('condition.type.incompatible', `Cannot compare ${left.kind} with ${right.kind}.`, context.instance);
            if (operator === '==') return result(equality, 'boolean');
            if (operator === '!=') return result(!equality, 'boolean');
            if (!['number', 'instant', 'duration'].includes(left.kind)) return failure('condition.type.incompatible', `Operator '${operator}' requires numbers, instants, or durations of the same type.`, context.instance);
            return result(operator === '<' ? left.value < right.value : operator === '<=' ? left.value <= right.value : operator === '>' ? left.value > right.value : left.value >= right.value, 'boolean');
        }
        if (operator === 'all' || operator === 'any') {
            if (!Array.isArray(operands) || operands.length === 0) return failure('condition.operator.arity', `Operator '${operator}' requires a non-empty array.`, context.instance);
            for (const operand of operands) {
                const value = evaluateCondition(operand, context);
                if (!value.ok) return value;
                if (operator === 'all' && !value.value) return result(false, 'boolean');
                if (operator === 'any' && value.value) return result(true, 'boolean');
            }
            return result(operator === 'all', 'boolean');
        }
        if (MEMBER_QUANTIFIERS.has(operator)) {
            const evaluated = evaluateCollectionPredicate(operands, context, 'satisfy');
            if (!evaluated.ok) return evaluated;
            if (operands.satisfy === undefined) return failure('collection.predicate.missing', `Condition '${operator}' requires satisfy.`, context.instance);
            if (operator === 'all_members') return result(evaluated.matches.length === evaluated.members.length, 'boolean');
            if (operator === 'any_members') return result(evaluated.matches.length > 0, 'boolean');
            return result(evaluated.matches.length === 0, 'boolean');
        }
        if (operator === 'not') {
            const value = evaluateCondition(operands, context); return value.ok ? result(!value.value, 'boolean') : value;
        }
        if (operator === 'held_for') {
            if (!plain(operands) || !own(operands, 'condition') || !own(operands, 'duration')) return failure('condition.held_for.shape', "'held_for' requires condition and duration.", context.instance);
            const duration = parseDurationToMinutes(operands.duration, context.timeUnit);
            if (!duration.ok) return failure('condition.held_for.duration', "'held_for' has an invalid duration.", context.instance);
            const since = context.now - duration.minutes;
            if (since < context.simulationStart) return failure('condition.held_for.history', "'held_for' reaches before available simulation history.", context.instance);
            const samples = (context.history || []).filter((entry) => entry.time >= since && entry.time <= context.now);
            const boundary = [...(context.history || [])].reverse().find((entry) => entry.time <= since);
            if (boundary && !samples.includes(boundary)) samples.unshift(boundary);
            for (const sample of samples) {
                const value = evaluateCondition(operands.condition, { ...context, state: sample.state, now: Math.max(since, sample.time) });
                if (!value.ok || !value.value) return value.ok ? result(false, 'boolean') : value;
            }
            return evaluateCondition(operands.condition, context);
        }
        return failure('condition.operator.invalid', `Unknown condition operator '${operator}'.`, context.instance);
    }

    function dependencyGroups(task) {
        const value = task && task.depends_on;
        if (value === undefined || value === null) return { all: [], any: [], present: false };
        if (Array.isArray(value)) return { all: value, any: [], present: true };
        if (plain(value)) return {
            all: Array.isArray(value.all) ? value.all : [],
            any: Array.isArray(value.any) ? value.any : [],
            present: true
        };
        return { all: [], any: [], present: true };
    }

    function taskTimingReference(expression, index) {
        const normalized = normalizeValueExpression(expression);
        if (!normalized.ok || normalized.kind !== 'reference' || normalized.reference.clock) return null;
        const reference = normalized.reference;
        if (!['start', 'end', 'actual_end'].includes(reference.member)) return null;
        if (reference.member === 'actual_end' && reference.syntax !== 'compact') return null;
        if (reference.entity === 'current') return null;
        if (reference.selector && reference.selector !== 'task') return null;
        const declared = index && index.ids.get(reference.entity);
        if (!declared || declared.kind !== 'task') return null;
        if (reference.mode === 'property') return null;
        return { task: reference.entity, field: reference.member };
    }

    function simpleGuard(condition) {
        if (condition === true || condition === false) return { key: '$literal', operator: '==', value: condition };
        if (!plain(condition) || Object.keys(condition).length !== 1) return null;
        if (own(condition, 'not')) {
            const nested = simpleGuard(condition.not);
            if (!nested) return null;
            return { ...nested, operator: nested.operator === '==' ? '!=' : nested.operator === '!=' ? '==' : nested.operator };
        }
        const operator = Object.keys(condition)[0];
        if (!['==', '!='].includes(operator) || !Array.isArray(condition[operator]) || condition[operator].length !== 2) return null;
        let [reference, literal] = condition[operator];
        let normalizedReference = normalizeValueExpression(reference);
        if (!normalizedReference.ok || normalizedReference.kind !== 'reference') {
            [literal, reference] = [reference, literal];
            normalizedReference = normalizeValueExpression(reference);
        }
        const normalizedLiteral = normalizeValueExpression(literal);
        if (!normalizedReference.ok || normalizedReference.kind !== 'reference' || !normalizedLiteral.ok || normalizedLiteral.kind === 'reference') return null;
        return { key: referenceIdentity(normalizedReference.reference), operator, value: clone(normalizedLiteral.value) };
    }

    function guardsConflict(leftCondition, rightCondition) {
        const left = simpleGuard(leftCondition); const right = simpleGuard(rightCondition);
        if (!left || !right || left.key !== right.key) return false;
        const same = JSON.stringify(left.value) === JSON.stringify(right.value);
        if (left.operator === '==' && right.operator === '==') return !same;
        if (left.operator !== right.operator) return same;
        return false;
    }

    function boundedDependencyProblems(index) {
        const problems = [];
        const entries = [...index.tasks.entries()].filter(([, task]) => !task.__runtime_instance);
        entries.forEach(([id, task], taskIndex) => {
            const groups = dependencyGroups(task); const base = `${index.tasksBase}/${taskIndex}/depends_on`;
            if (Array.isArray(task.depends_on) && task.depends_on.length === 0) {
                problems.push(problem('dependency.group.empty', `Task '${id}' has an empty dependency group. Remove it or add a predecessor.`, base, { task_id: id, group: 'all' }));
            }
            if (plain(task.depends_on)) {
                if (Object.keys(task.depends_on).length === 0) {
                    problems.push(problem('dependency.group.empty', `Task '${id}' has an empty dependency object.`, base, { task_id: id }));
                }
                ['all', 'any'].forEach((group) => {
                    if (own(task.depends_on, group) && Array.isArray(task.depends_on[group]) && task.depends_on[group].length === 0) {
                        problems.push(problem('dependency.group.empty', `Task '${id}' has an empty depends_on.${group} group.`, `${base}/${group}`, { task_id: id, group }));
                    }
                });
            }
            for (let i = 0; i < groups.all.length; i += 1) {
                for (let j = i + 1; j < groups.all.length; j += 1) {
                    const left = index.tasks.get(groups.all[i]); const right = index.tasks.get(groups.all[j]);
                    if (left && right && guardsConflict(left.when, right.when)) {
                        problems.push(problem('dependency.all.mutually_exclusive', `Task '${id}' requires mutually exclusive predecessors '${groups.all[i]}' and '${groups.all[j]}' to both complete. Use depends_on.any when converging alternative branches.`, base, { task_id: id, predecessors: [groups.all[i], groups.all[j]] }));
                    }
                }
            }
            if (groups.all.length === 1 && groups.any.length === 0 && task.when !== undefined) {
                const predecessor = index.tasks.get(groups.all[0]);
                if (predecessor && predecessor.when !== undefined && guardsConflict(task.when, predecessor.when)) {
                    problems.push(problem('dependency.guard.predecessor_skipped', `Task '${id}' can run only when its sole predecessor '${groups.all[0]}' is skipped.`, base, { task_id: id, predecessor: groups.all[0] }));
                }
            }
        });
        return problems;
    }

    function resolveTimingGraph(documentValue, options) {
        const index = options && options.index ? options.index : buildIndex(documentValue);
        const statuses = options && options.statuses instanceof Map ? options.statuses : null;
        const taskRuntime = options && options.taskRuntime instanceof Map ? options.taskRuntime : null;
        const unit = index.sim.config && index.sim.config.time_unit;
        const timings = new Map(); const problems = []; const taskIndexes = new Map();
        [...index.tasks.entries()].forEach(([id, task], taskIndex) => {
            taskIndexes.set(id, taskIndex);
            const duration = parseDurationToMinutes(task.duration, unit);
            const runtimeStart = Number.isFinite(task.__runtime_start) ? task.__runtime_start : null;
            const authored = own(task, 'start');
            const parsedStart = authored ? parseTaskStart(task.start) : null;
            const timing = {
                task_id: id,
                start: parsedStart && parsedStart.ok ? parsedStart.startMinutes : null,
                end: null,
                completion: null,
                duration: duration.ok ? duration.minutes : null,
                source: runtimeStart !== null ? 'runtime_instance' : authored ? 'explicit' : 'derived',
                start_source: runtimeStart !== null ? 'runtime_instance' : authored ? 'explicit' : 'derived',
                explicit: authored,
                derived: !authored,
                resolved: Boolean(authored && parsedStart && parsedStart.ok && duration.ok),
                lower_bounds: [],
                upper_bounds: [],
                error: null
            };
            if (!duration.ok) timing.error = { metric_id: 'task.integrity.invalid_duration', detail: `Task '${id}' has an invalid duration, so it cannot run.` };
            else if (authored && !parsedStart.ok) timing.error = { metric_id: 'task.integrity.invalid_start_time', detail: `Task '${id}' has an invalid explicit start, so it cannot run.` };
            // Report the reason a task cannot be scheduled instead of leaving it silently pending.
            if (timing.error) problems.push(problem(timing.error.metric_id, timing.error.detail, `${index.tasksBase}/${taskIndex}/${duration.ok ? 'start' : 'duration'}`, { task_id: id, value: duration.ok ? task.start : task.duration }, undefined, [duration.ok ? 'Use a start such as "09:30", { "day": 2, "time": "09:30" }, or an ISO 8601 date-time.' : 'Use a positive whole number (in config.time_unit), an ISO 8601 duration such as "PT30M", or shorthand such as "30m".']));
            if (timing.resolved) timing.end = timing.completion = timing.start + timing.duration;
            timings.set(id, timing);
        });

        // A timing anchor becomes usable once the referenced task has done the
        // thing it refers to: a start is known once the task has started, and
        // an end once it has completed. An anchor that must fire before the
        // referenced task ends (a negative offset from its end) may use the
        // planned end of an active task, or the dependent task could never start.
        const boundFor = (reference, includeInactive = false, allowPlannedEnd = false) => {
            const taskRef = taskTimingReference(reference, index);
            if (!taskRef) return null;
            if (taskRef.field === 'actual_end') {
                const value = taskRuntime && taskRuntime.get(taskRef.task)?.actual_end;
                return value === undefined ? null : value;
            }
            const target = timings.get(taskRef.task);
            if (!target || !target.resolved) return null;
            if (statuses && !includeInactive) {
                const status = statuses.get(taskRef.task);
                const started = ['active', 'completed', 'interrupted'].includes(status);
                if (taskRef.field === 'start') {
                    if (!started) return null;
                } else if (status !== 'completed' && !(allowPlannedEnd && status === 'active')) {
                    return null;
                }
            }
            return target[taskRef.field];
        };
        const dependencyBounds = (task) => {
            const groups = dependencyGroups(task); const values = []; const waiting = [];
            for (const id of groups.all) {
                const timing = timings.get(id); const status = statuses && statuses.get(id);
                if (!timing || !timing.resolved || (statuses && status !== 'completed')) waiting.push(id);
                else values.push({ value: timing.end, kind: 'dependency', task: id, group: 'all' });
            }
            if (groups.any.length) {
                const eligible = groups.any
                    .map((id) => ({ id, timing: timings.get(id), status: statuses && statuses.get(id) }))
                    .filter((entry) => entry.timing && entry.timing.resolved && (!statuses || entry.status === 'completed'));
                if (!eligible.length) waiting.push({ any: groups.any });
                else {
                    const earliest = eligible.reduce((best, entry) => entry.timing.end < best.timing.end ? entry : best);
                    values.push({ value: earliest.timing.end, kind: 'dependency', task: earliest.id, group: 'any' });
                }
            }
            return { values, waiting };
        };

        let changed = true;
        for (let pass = 0; changed && pass <= timings.size; pass += 1) {
            changed = false;
            index.tasks.forEach((task, id) => {
                const timing = timings.get(id);
                if (!timing || timing.duration === null) return;
                const deps = dependencyBounds(task); const lower = [...deps.values]; let unresolvedLower = false;
                if (Number.isFinite(task.__runtime_start)) lower.push({ value: task.__runtime_start, kind: 'appearance', correlation_id: task.__correlation_id });
                (Array.isArray(task.timing) ? task.timing : []).forEach((constraint, constraintIndex) => {
                    if (!plain(constraint) || constraint.relation !== 'offset') return;
                    const reference = taskTimingReference(constraint.relative_to, index);
                    if (!reference) return;
                    if (own(constraint, 'min_offset')) {
                        const offset = parseOffset(constraint.min_offset, unit);
                        const leadsEnd = offset.ok && reference.field !== 'start'
                            && offset.minutes - (constraint.event === 'completion' ? timing.duration : 0) < 0;
                        const base = boundFor(constraint.relative_to, false, leadsEnd);
                        if (base === null || !offset.ok) unresolvedLower = true;
                        else lower.push({
                            value: base + offset.minutes - (constraint.event === 'completion' ? timing.duration : 0),
                            kind: 'timing', task: reference.task, field: reference.field, constraint: constraintIndex
                        });
                    }
                });
                timing.lower_bounds = lower;
                if (timing.explicit || timing.resolved || deps.waiting.length || unresolvedLower || lower.length === 0) return;
                timing.start = Math.max(...lower.map((entry) => entry.value));
                timing.end = timing.completion = timing.start + timing.duration;
                timing.resolved = true;
                changed = true;
            });
        }

        // Record and validate every statically resolvable bound, including inactive alternatives (VG001).
        index.tasks.forEach((task, id) => {
            const timing = timings.get(id); const taskIndex = taskIndexes.get(id); const groups = dependencyGroups(task);
            if (!timing) return;
            const deps = dependencyBounds(task);
            if (timing.resolved && deps.values.length) {
                const required = Math.max(...deps.values.map((entry) => entry.value));
                if (timing.start < required) {
                    const suggestedStart = formatTaskStartLike(task.start, required);
                    timing.error = { metric_id: 'temporal.scheduling.dependency_violation', detail: `Task '${id}' starts before its dependency condition is satisfied.` };
                    problems.push(problem('temporal.scheduling.dependency_violation', timing.error.detail, `${index.tasksBase}/${taskIndex}/start`, { task_id: id, start_minutes: timing.start, required_end_minutes: required, suggested_start: suggestedStart, correction: { pointer: `${index.tasksBase}/${taskIndex}/start`, value: suggestedStart } }, undefined, [`Replace only the explicit start with ${JSON.stringify(suggestedStart)}.`]));
                }
            }
            (Array.isArray(task.timing) ? task.timing : []).forEach((constraint, constraintIndex) => {
                if (!plain(constraint) || constraint.relation !== 'offset') return;
                const base = boundFor(constraint.relative_to, true);
                if (base === null || !timing.resolved) return;
                const eventTime = constraint.event === 'completion' ? timing.end : timing.start;
                const offsetValue = eventTime - base;
                const min = own(constraint, 'min_offset') ? parseOffset(constraint.min_offset, unit) : null;
                const max = own(constraint, 'max_offset') ? parseOffset(constraint.max_offset, unit) : null;
                if (min && min.ok) {
                    const value = base + min.minutes - (constraint.event === 'completion' ? timing.duration : 0);
                    if (!timing.lower_bounds.some((entry) => entry.kind === 'timing' && entry.constraint === constraintIndex && entry.value === value)) {
                        timing.lower_bounds.push({ value, kind: 'timing', task: taskTimingReference(constraint.relative_to, index)?.task, field: taskTimingReference(constraint.relative_to, index)?.field, constraint: constraintIndex });
                    }
                }
                if (max && max.ok) timing.upper_bounds.push({ value: base + max.minutes - (constraint.event === 'completion' ? timing.duration : 0), kind: 'timing', task: taskTimingReference(constraint.relative_to, index)?.task, field: taskTimingReference(constraint.relative_to, index)?.field, constraint: constraintIndex });
                if ((min && min.ok && offsetValue < min.minutes) || (max && max.ok && offsetValue > max.minutes)) {
                    timing.error = { metric_id: 'timing.offset.violation', detail: `Task '${id}' violates its offset timing constraint.` };
                    problems.push(problem('timing.offset.violation', timing.error.detail, `${index.tasksBase}/${taskIndex}/timing/${constraintIndex}`, { task_id: id, offset_minutes: offsetValue }));
                }
            });
            if (timing.resolved || timing.duration === null || timing.explicit) return;
            let metricId = 'timing.resolution.missing_anchor';
            let detail = `Task '${id}' omits start but has no deterministic dependency or lower timing anchor.`;
            if ((Array.isArray(task.timing) ? task.timing : []).some((constraint) => constraint && constraint.relation === 'not_overlap') && !groups.all.length && !groups.any.length) {
                metricId = 'timing.resolution.ambiguous_not_overlap';
                detail = `Task '${id}' cannot derive a unique start from not_overlap; that constraint does not choose an ordering.`;
            } else if (groups.any.length && (!statuses || !groups.any.some((depId) => statuses.get(depId) === 'completed'))) {
                metricId = 'timing.resolution.any_unsatisfied';
                detail = `Task '${id}' cannot derive a start because no depends_on.any alternative completed.`;
            } else if (groups.all.length || groups.any.length) {
                metricId = 'timing.resolution.dependency_unresolved';
                detail = `Task '${id}' cannot derive a start because a required predecessor is unresolved, skipped, or blocked.`;
            } else if ((Array.isArray(task.timing) ? task.timing : []).some((constraint) => taskTimingReference(constraint && constraint.relative_to, index)?.field === 'actual_end')) {
                timing.runtime_unresolved = true;
                timing.error = null;
                return;
            } else if ((Array.isArray(task.timing) ? task.timing : []).some((constraint) => constraint && constraint.relation === 'offset' && own(constraint, 'min_offset'))) {
                metricId = 'timing.resolution.reference_unresolved';
                detail = `Task '${id}' cannot derive a start because its lower timing anchor is unresolved.`;
            }
            timing.error = { metric_id: metricId, detail };
            problems.push(problem(metricId, detail, `${index.tasksBase}/${taskIndex}/start`, { task_id: id }));
        });

        // Identify the unresolved strongly connected portion without attempting fixed-point scheduling.
        const visiting = new Set(); const visited = new Set(); const stack = [];
        const unresolvedEdges = (id) => {
            const task = index.tasks.get(id); if (!task) return [];
            const deps = dependencyGroups(task); const edges = [...deps.all, ...deps.any];
            (Array.isArray(task.timing) ? task.timing : []).forEach((constraint) => {
                if (constraint && constraint.relation === 'offset' && own(constraint, 'min_offset')) {
                    const ref = taskTimingReference(constraint.relative_to, index); if (ref) edges.push(ref.task);
                }
            });
            return [...new Set(edges)].filter((edge) => timings.get(edge) && !timings.get(edge).resolved && !timings.get(edge).runtime_unresolved);
        };
        const cycleKeys = new Set();
        function visit(id) {
            if (visiting.has(id)) {
                const offset = stack.indexOf(id); const cycle = stack.slice(offset).concat(id); const key = [...new Set(cycle)].sort().join('|');
                if (!cycleKeys.has(key)) {
                    cycleKeys.add(key);
                    const taskIds = [...new Set(cycle)];
                    const detail = `Timing cannot be resolved because tasks ${taskIds.map((value) => `'${value}'`).join(', ')} form a cycle.`;
                    taskIds.forEach((taskId) => { timings.get(taskId).error = { metric_id: 'timing.resolution.cycle', detail }; });
                    problems.push(problem('timing.resolution.cycle', detail, `${index.tasksBase}/${taskIndexes.get(id)}/start`, { task_ids: taskIds }));
                }
                return;
            }
            if (visited.has(id)) return;
            visiting.add(id); stack.push(id);
            unresolvedEdges(id).forEach(visit);
            stack.pop(); visiting.delete(id); visited.add(id);
        }
        timings.forEach((timing, id) => { if (!timing.resolved && !timing.runtime_unresolved && timing.derived && timing.duration !== null) visit(id); });

        const seen = new Set();
        return {
            index,
            timings,
            problems: problems.filter((entry) => {
                const key = `${entry.metric_id}|${entry.instance}|${entry.detail}`;
                if (seen.has(key)) return false;
                seen.add(key); return true;
            })
        };
    }

    function referenceableFields(kind) {
        return kind === 'object' ? OBJECT_FIELDS : kind === 'task' ? TASK_FIELDS : kind === 'location' ? LOCATION_FIELDS : null;
    }

    function bindingForCollection(index, collectionId) {
        const definition = collectionDefinition(index, collectionId);
        if (!definition || !['objects', 'locations'].includes(definition.from)) return null;
        const kind = definition.from === 'objects' ? 'object' : 'location';
        const source = kind === 'object' ? index.objects : index.locations;
        const properties = {};
        source.forEach((entity) => Object.keys(entity.properties || {}).forEach((name) => { properties[name] = null; }));
        if (kind === 'object') Object.values(index.sim.type_definitions || {}).forEach((type) => Object.keys(type.additional_properties || {}).forEach((name) => { properties[name] = null; }));
        return { id: `$${collectionId}`, kind, collection_id: collectionId, entity: { id: `$${collectionId}`, properties } };
    }

    const BUILTIN_KINDS = {
        object: { id: 'string', type: 'string', name: 'string', emoji: 'string', location: 'string', state_library: 'string', appearance: 'string' },
        task: { id: 'string', actor_id: 'string', start: 'instant', end: 'instant', duration: 'duration', location: 'string', description: 'string', priority: 'string', tags: 'array', status: 'string', actual_end: 'instant' },
        location: { id: 'string', name: 'string', parent_id: 'string', shape: 'object', coordinates: 'object', position: 'object', emoji: 'string' }
    };

    function declaredPropertyKind(index, selected, member) {
        const normalize = (kind) => kind === 'integer' ? 'number' : kind;
        if (selected.collection_id) {
            const kinds = new Set();
            if (selected.kind === 'object') Object.values(index.sim.type_definitions || {}).forEach((definition) => {
                const declared = definition?.additional_properties?.[member]?.type;
                if (declared) kinds.add(normalize(declared));
            });
            const source = selected.kind === 'location' ? index.locations : index.objects;
            source.forEach((entity) => { if (own(entity.properties || {}, member)) kinds.add(kindOf(entity.properties[member])); });
            return kinds.size === 1 ? [...kinds][0] : null;
        }
        if (selected.kind !== 'object') return null;
        const definition = (index.sim.type_definitions || {})[selected.entity.type];
        return normalize(definition?.additional_properties?.[member]?.type) || null;
    }

    function propertyMayChangeType(index, id, member) {
        let uncertain = false;
        const visit = (task) => (Array.isArray(task.interactions) ? task.interactions : []).forEach((interaction) => {
            if (!plain(interaction) || !plain(interaction.property_changes) || !own(interaction.property_changes, member)) return;
            const target = normalizeValueExpression(interaction.target_id);
            if (!target.ok || target.kind !== 'literal' || typeof target.value !== 'string' || target.value === id) uncertain = true;
        });
        index.tasks.forEach(visit);
        (index.sim.process?.work_definitions || []).forEach((definition) => visit(definition.task || {}));
        return uncertain;
    }

    function staticExpressionKind(expression, index, currentTask, bindings) {
        const normalized = normalizeValueExpression(expression);
        if (!normalized.ok) return null;
        if (normalized.kind === 'derived' || normalized.kind === 'count_members') return 'number';
        if (normalized.kind === 'select_member') return 'string';
        if (normalized.kind === 'literal') return kindOf(normalized.value);
        if (normalized.reference.clock) return 'instant';
        const selected = staticReferenceEntity(normalized.reference, index, currentTask, bindings);
        if (!selected) return null;
        const builtIn = normalized.reference.mode === 'field' || (normalized.reference.mode === 'auto' && referenceableFields(selected.kind)?.has(normalized.reference.member));
        if (builtIn) return BUILTIN_KINDS[selected.kind]?.[normalized.reference.member] || null;
        const declared = declaredPropertyKind(index, selected, normalized.reference.member);
        if (declared) return declared;
        if (selected.collection_id) return null;
        const value = selected.entity.properties?.[normalized.reference.member];
        if (value === undefined || propertyMayChangeType(index, selected.id, normalized.reference.member)) return null;
        if (typeof value === 'string' && parseTime(value) !== null) return 'instant';
        return kindOf(value);
    }

    function staticReferenceEntity(reference, index, currentTask, bindings) {
        let id = reference.entity; let kind = reference.selector; let entry = null;
        if (bindings && bindings[id]) return bindings[id];
        if (id === 'current') {
            if (!currentTask) return null;
            if (reference.syntax === 'structured' && reference.selector === 'task') {
                id = currentTask.id; kind = 'task'; entry = { entity: currentTask, kind };
            } else {
                id = currentTask.__selected_actor_id || currentTask.actor_id; kind = 'object'; entry = typeof id === 'string' ? index.ids.get(id) : null;
                if (!entry) {
                    const properties = {};
                    index.objects.forEach((entity) => Object.keys(entity.properties || {}).forEach((name) => { properties[name] = null; }));
                    Object.values(index.sim.type_definitions || {}).forEach((type) => Object.keys(type.additional_properties || {}).forEach((name) => { properties[name] = null; }));
                    return { id: '$current', kind: 'object', collection_id: '$all_objects', entity: { id: '$current', properties } };
                }
            }
        } else entry = index.ids.get(id);
        if (!entry) return null;
        if (kind && entry.kind !== kind) return null;
        return { id, kind: entry.kind, entity: entry.entity };
    }

    function validateExpressionShape(expression, index, instance, currentTask, bindings) {
        const normalized = normalizeValueExpression(expression);
        if (!normalized.ok) return [problem(normalized.metric_id, normalized.detail, instance, {}, undefined, normalized.suggestions)];
        if (normalized.kind === 'derived') {
            if (!Array.isArray(normalized.operands) || normalized.operands.length < 2) return [problem('value.arithmetic.arity', `Arithmetic operator '${normalized.operator}' requires at least two operands.`, instance)];
            const problems = normalized.operands.flatMap((operand, i) => validateExpressionShape(operand, index, `${instance}/${normalized.operator}/${i}`, currentTask, bindings));
            normalized.operands.forEach((operand, i) => {
                const kind = staticExpressionKind(operand, index, currentTask, bindings);
                if (kind && kind !== 'number') problems.push(problem('value.arithmetic.type', `Arithmetic operator '${normalized.operator}' requires numeric operands; operand ${i + 1} is ${kind}.`, `${instance}/${normalized.operator}/${i}`));
            });
            if (normalized.operator === '/') normalized.operands.slice(1).forEach((operand, i) => {
                const value = normalizeValueExpression(operand);
                if (value.ok && value.kind === 'literal' && value.value === 0) problems.push(problem('value.arithmetic.division_by_zero', 'Division by zero is not allowed.', `${instance}/${normalized.operator}/${i + 1}`));
            });
            return problems;
        }
        if (normalized.kind === 'count_members') return validateCollectionPredicateShape(normalized.specification, index, `${instance}/count_members`, currentTask, bindings, 'where');
        if (normalized.kind === 'select_member') return validateSelectionShape(normalized.specification, index, `${instance}/select_member`, currentTask, bindings);
        if (normalized.kind !== 'reference' || normalized.reference.clock) return [];
        const reference = normalized.reference;
        if (['status', 'actual_end', 'progress'].includes(reference.member) && reference.syntax !== 'compact') {
            return [problem('reference.task.runtime_field.compact_required', `Task runtime field '${reference.member}' must use compact reference syntax.`, instance, { member: reference.member }, undefined, [`Use "@${reference.entity}.${reference.member}".`])];
        }
        const selected = staticReferenceEntity(reference, index, currentTask, bindings);
        if (!selected) {
            if (index.sim.schema_version === '2.2' && (!reference.selector || reference.selector === 'object')) return [];
            return [problem('reference.entity.unknown', `Unknown entity '${reference.entity}'.`, instance, { entity_id: reference.entity }, undefined, [`Use "${compactReference(reference.entity, reference.member)}" with an existing entity ID.`])];
        }
        const allowlist = referenceableFields(selected.kind);
        if (!allowlist) return [problem('reference.entity.unsupported', `Entity '${selected.id}' is not referenceable in a ValueExpression.`, instance, { entity_id: selected.id, kind: selected.kind })];
        const properties = plain(selected.entity.properties) ? selected.entity.properties : {};
        const builtIn = allowlist.has(reference.member);
        const directProperty = own(properties, reference.member);
        const valid = reference.mode === 'field' ? builtIn : reference.mode === 'property' ? directProperty : builtIn || directProperty;
        if (!valid) {
            return [problem('reference.member.unknown', `Unknown member '${reference.member}' on ${selected.kind} '${selected.id}'.`, instance, { entity_id: selected.id, member: reference.member }, undefined, [`Use "${compactReference(selected.id, reference.member)}" with an allowed built-in field or existing direct property.`])];
        }
        if (selected.kind === 'task' && reference.member === 'progress' && !own(selected.entity, 'progress')) {
            return [problem('reference.task.progress.undeclared', `Task '${selected.id}' has no progress declaration.`, instance, { task_id: selected.id })];
        }
        return [];
    }

    function validateCollectionPredicateShape(specification, index, instance, currentTask, bindings, predicateKey, extraAllowed) {
        if (!plain(specification)) return [problem('collection.predicate.shape', 'A collection predicate must be an object.', instance)];
        const allowed = new Set(['collection', 'as', predicateKey, ...(extraAllowed || [])]);
        const problems = [];
        if (Object.keys(specification).some((key) => !allowed.has(key))) problems.push(problem('collection.predicate.shape', 'A collection predicate contains unsupported fields.', instance));
        const descriptor = bindingForCollection(index, specification.collection);
        if (!descriptor) problems.push(problem('collection.reference.unknown', `Unknown runtime collection '${specification.collection}'.`, `${instance}/collection`, { collection: specification.collection }));
        if (typeof specification.as !== 'string' || !COMPACT_ENTITY_ID.test(specification.as) || specification.as === 'current') problems.push(problem('collection.binding.invalid', 'Collection member alias must be a plain id other than current.', `${instance}/as`));
        if (descriptor && specification[predicateKey] !== undefined) {
            const localBindings = { ...(bindings || {}), [specification.as]: descriptor };
            problems.push(...validateConditionShape(specification[predicateKey], index, `${instance}/${predicateKey}`, currentTask, localBindings));
        }
        return problems;
    }

    function validateSelectionShape(specification, index, instance, currentTask, bindings) {
        const problems = validateCollectionPredicateShape(specification, index, instance, currentTask, bindings, 'where', ['policy', 'by', 'tie_break']);
        if (!plain(specification)) return problems;
        if (!['first_by_id', 'lowest', 'highest'].includes(specification.policy)) problems.push(problem('actor.selection.policy.invalid', `Unknown deterministic selection policy '${specification.policy}'.`, `${instance}/policy`));
        const descriptor = bindingForCollection(index, specification.collection);
        const localBindings = descriptor ? { ...(bindings || {}), [specification.as]: descriptor } : bindings;
        if (['lowest', 'highest'].includes(specification.policy)) {
            if (!own(specification, 'by')) problems.push(problem('actor.selection.by.missing', `Selection policy '${specification.policy}' requires by.`, `${instance}/by`));
            else {
                problems.push(...validateExpressionShape(specification.by, index, `${instance}/by`, currentTask, localBindings));
                const kind = staticExpressionKind(specification.by, index, currentTask, localBindings);
                if (kind && kind !== 'number') problems.push(problem('actor.selection.by.type', `Selection policy '${specification.policy}' requires numeric by.`, `${instance}/by`));
            }
        } else if (own(specification, 'by')) problems.push(problem('actor.selection.by.invalid', "Selection policy 'first_by_id' does not use by.", `${instance}/by`));
        if (specification.tie_break !== undefined && specification.tie_break !== 'stable_id') problems.push(problem('actor.selection.tie_break.invalid', "The only supported tie_break is 'stable_id'.", `${instance}/tie_break`));
        return problems;
    }

    function continuationProblems(index) {
        const problems = []; const edges = new Map(); const taskEntries = [...index.tasks.entries()].filter(([, task]) => !task.__runtime_instance);
        taskEntries.forEach(([id, task], taskIndex) => {
            if (task.continues === undefined) return;
            const at = `${index.tasksBase}/${taskIndex}/continues`;
            if (!plain(task.continues) || Object.keys(task.continues).length !== 1 || typeof task.continues.task !== 'string' || !task.continues.task) {
                problems.push(problem('task.continues.invalid', 'continues must contain exactly one task id.', at)); return;
            }
            const target = task.continues.task;
            if (!index.tasks.has(target)) problems.push(problem('task.continues.unknown', `Continuation target '${target}' does not exist.`, `${at}/task`, { task_id: id, target_task_id: target }));
            if (target === id) problems.push(problem('task.continues.self', `Task '${id}' cannot continue itself.`, `${at}/task`, { task_id: id }));
            if (target !== id && index.tasks.has(target) && index.tasks.get(target).while === undefined) problems.push(problem('task.continues.source_not_interruptible', `Continuation source '${target}' has no modeled while rule that can interrupt it.`, `${at}/task`, { task_id: id, source_task_id: target }, 'warning'));
            edges.set(id, target);
        });
        const visited = new Set(); const visiting = new Set(); const stack = [];
        function visit(id) {
            if (visiting.has(id)) {
                const start = stack.indexOf(id); const cycle = stack.slice(start).concat(id);
                problems.push(problem('task.continues.cycle', `Continuation cycle detected: ${cycle.join(' -> ')}.`, index.tasksBase, { task_ids: [...new Set(cycle)] })); return;
            }
            if (visited.has(id)) return;
            visiting.add(id); stack.push(id);
            const target = edges.get(id); if (target && edges.has(target)) visit(target);
            stack.pop(); visiting.delete(id); visited.add(id);
        }
        edges.forEach((_target, id) => visit(id));
        return problems;
    }

    function validateReferenceablePropertyNames(index) {
        const problems = [];
        collectEntities(index.sim).forEach((entry) => {
            if (!plain(entry.entity.properties)) return;
            const builtIns = referenceableFields(entry.kind);
            Object.keys(entry.entity.properties).forEach((name) => {
                const instance = pointer(entry.parts.concat(['properties', name]));
                if (name.includes('.')) {
                    problems.push(problem('reference.property.dotted', `Property name '${name}' contains '.', which is reserved for compact references.`, instance, { entity_id: entry.entity.id, property: name }, undefined, [`Rename it to '${name.replace(/\./g, '_')}'.`]));
                }
                if (builtIns && builtIns.has(name)) {
                    problems.push(problem('reference.property.shadows_builtin', `Property '${name}' on ${entry.kind} '${entry.entity.id}' shadows a referenceable built-in field.`, instance, { entity_id: entry.entity.id, property: name, kind: entry.kind }, undefined, [`Rename the property; "${compactReference(entry.entity.id, name)}" always resolves to the built-in field.`]));
                }
            });
        });
        Object.entries(index.sim.type_definitions || {}).forEach(([typeName, definition]) => {
            Object.keys((definition && definition.additional_properties) || {}).forEach((name) => {
                const instance = pointer(['simulation', 'type_definitions', typeName, 'additional_properties', name]);
                if (name.includes('.')) problems.push(problem('reference.property.dotted', `Custom property name '${name}' contains '.', which is reserved for compact references.`, instance, { type: typeName, property: name }, undefined, [`Rename it to '${name.replace(/\./g, '_')}'.`]));
                if (OBJECT_FIELDS.has(name)) problems.push(problem('reference.property.shadows_builtin', `Custom property '${name}' shadows a referenceable object field.`, instance, { type: typeName, property: name }, undefined, [`Rename the property; compact references to '.${name}' select the built-in field.`]));
            });
        });
        return problems;
    }

    function validateDeclaredPropertyTypes(index) {
        const problems = [];
        index.objects.forEach((entity) => {
            const definition = (index.sim.type_definitions || {})[entity.type];
            Object.entries(definition?.additional_properties || {}).forEach(([member, declaration]) => {
                if (!own(entity.properties || {}, member)) return;
                const value = entity.properties[member]; const expected = declaration.type;
                const valid = expected === 'integer' ? Number.isInteger(value)
                    : expected === 'number' ? typeof value === 'number' && Number.isFinite(value)
                        : expected === 'array' ? Array.isArray(value)
                            : expected === 'object' ? plain(value)
                                : typeof value === expected;
                if (!valid) problems.push(problem('object.property.type.declared', `Property '${member}' on '${entity.id}' is ${kindOf(value)} but custom type '${entity.type}' declares ${expected}.`, `/simulation/world/objects/${[...index.objects.keys()].indexOf(entity.id)}/properties/${ptrEscape(member)}`, { object_id: entity.id, property: member, expected, actual: kindOf(value) }));
            });
        });
        return problems;
    }

    function validateConditionShape(condition, index, instance, currentTask, bindings) {
        const problems = [];
        if (typeof condition === 'boolean') return problems;
        if (!plain(condition) || Object.keys(condition).length !== 1) return [problem('condition.shape.invalid', 'A condition must be a boolean or contain exactly one operator.', instance)];
        const operator = Object.keys(condition)[0]; const operands = condition[operator];
        if (COMPARISONS.has(operator) || operator === 'contains') {
            if (!Array.isArray(operands) || operands.length !== 2) return [problem('condition.operator.arity', `Operator '${operator}' requires exactly two operands.`, instance)];
            operands.forEach((operand, i) => problems.push(...validateExpressionShape(operand, index, `${instance}/${operator}/${i}`, currentTask, bindings)));
            const operandKinds = operands.map((operand) => staticExpressionKind(operand, index, currentTask, bindings));
            if (operandKinds[0] && operandKinds[1]) {
                if (operator === 'contains') {
                    const compatible = (operandKinds[0] === 'array') || (operandKinds[0] === 'string' && operandKinds[1] === 'string');
                    if (!compatible) problems.push(problem('condition.type.incompatible', "'contains' requires an array/member or string/string pair.", instance));
                } else if (operandKinds[0] !== operandKinds[1] || (!['==', '!='].includes(operator) && !['number', 'instant', 'duration'].includes(operandKinds[0]))) {
                    problems.push(problem('condition.type.incompatible', `Operator '${operator}' has incompatible operand types ${operandKinds[0]} and ${operandKinds[1]}.`, instance));
                }
            }
            return problems;
        }
        if (operator === 'all' || operator === 'any') {
            if (!Array.isArray(operands) || operands.length === 0) return [problem('condition.operator.arity', `Operator '${operator}' requires a non-empty array.`, instance)];
            operands.forEach((entry, i) => problems.push(...validateConditionShape(entry, index, `${instance}/${operator}/${i}`, currentTask, bindings)));
            return problems;
        }
        if (MEMBER_QUANTIFIERS.has(operator)) return validateCollectionPredicateShape(operands, index, `${instance}/${operator}`, currentTask, bindings, 'satisfy');
        if (operator === 'not') return validateConditionShape(operands, index, `${instance}/not`, currentTask, bindings);
        if (operator === 'held_for') {
            if (!plain(operands) || !own(operands, 'condition') || !own(operands, 'duration') || Object.keys(operands).some((key) => !['condition', 'duration'].includes(key))) return [problem('condition.held_for.shape', "'held_for' requires only condition and duration.", instance)];
            if (!parseDurationToMinutes(operands.duration, (index.sim.config || {}).time_unit).ok) problems.push(problem('condition.held_for.duration', "'held_for' has an invalid duration.", `${instance}/held_for/duration`));
            problems.push(...validateConditionShape(operands.condition, index, `${instance}/held_for/condition`, currentTask, bindings));
            return problems;
        }
        return [problem('condition.operator.invalid', `Unknown condition operator '${operator}'.`, instance)];
    }

    function validateChangeOperatorShape(operator, index, instance, currentTask, bindings) {
        const taskLabel = currentTask?.id ? `Task '${currentTask.id}'` : 'This task';
        if (!plain(operator)) return [problem('interaction.operator.invalid', `${taskLabel} has a property change operator that is not an object.`, instance, { task_id: currentTask?.id })];
        const problems = [];
        const expressionOperators = ['from', 'to', 'set', 'delta', 'multiply', 'append', 'remove'];
        const flagOperators = ['increment', 'decrement'];
        const allowed = new Set([...expressionOperators, ...flagOperators]);
        const keys = Object.keys(operator);
        const unknown = keys.filter((key) => !allowed.has(key));
        if (unknown.length) problems.push(problem('interaction.operator.unknown_operator', `${taskLabel} uses unknown property change operator${unknown.length === 1 ? '' : 's'}: ${unknown.join(', ')}.`, instance, { task_id: currentTask?.id, unknown_keys: unknown }));

        const isTransition = keys.length === 2 && keys.includes('from') && keys.includes('to');
        const isSingle = keys.length === 1 && allowed.has(keys[0]) && !['from', 'to'].includes(keys[0]);
        if (!isTransition && !isSingle) {
            const metricId = own(operator, 'set') && keys.length > 1
                ? 'interaction.operator.conflicting_set'
                : (own(operator, 'from') !== own(operator, 'to'))
                    ? 'interaction.operator.incomplete_transition'
                    : 'interaction.operator.conflicting_operator';
            problems.push(problem(metricId, `${taskLabel} must use exactly one property-change operator, or the exact from/to pair.`, instance, { task_id: currentTask?.id, operators: keys }));
        }

        flagOperators.forEach((key) => {
            if (own(operator, key) && operator[key] !== true) problems.push(problem(`interaction.operator.invalid_${key}`, `${taskLabel} requires ${key} to be true when present.`, `${instance}/${key}`, { task_id: currentTask?.id }));
        });
        expressionOperators.forEach((key) => {
            if (!own(operator, key)) return;
            problems.push(...validateExpressionShape(operator[key], index, `${instance}/${key}`, currentTask, bindings));
            if (['delta', 'multiply'].includes(key)) {
                const kind = staticExpressionKind(operator[key], index, currentTask, bindings);
                if (kind && kind !== 'number') problems.push(problem(`interaction.operator.invalid_${key}`, `${taskLabel} requires ${key} to resolve to a finite number.`, `${instance}/${key}`, { task_id: currentTask?.id, actual_kind: kind }));
            }
        });
        return problems;
    }

    function validateStatic(index) {
        const problems = []; const unit = (index.sim.config || {}).time_unit;
        [...index.tasks.values()].forEach((task, taskIndex) => {
            if (task.__runtime_instance) return;
            const base = `${index.tasksBase}/${taskIndex}`;
            const taskTiming = Array.isArray(task.timing) ? task.timing : [];
            const taskReservations = Array.isArray(task.reservations) ? task.reservations : [];
            const taskInteractions = Array.isArray(task.interactions) ? task.interactions : [];
            if (task.timing !== undefined && !Array.isArray(task.timing)) problems.push(problem('timing.declaration.shape.invalid', `Task '${task.id}' timing must be an array.`, `${base}/timing`, { task_id: task.id }));
            if (task.reservations !== undefined && !Array.isArray(task.reservations)) problems.push(problem('reservation.declaration.shape.invalid', `Task '${task.id}' reservations must be an array.`, `${base}/reservations`, { task_id: task.id }));
            if (task.interactions !== undefined && !Array.isArray(task.interactions)) problems.push(problem('task.integrity.invalid_interactions', `Task '${task.id}' interactions must be an array.`, `${base}/interactions`, { task_id: task.id }));
            problems.push(...validateExpressionShape(task.actor_id, index, `${base}/actor_id`, task));
            const actorKind = staticExpressionKind(task.actor_id, index, task);
            if (actorKind && actorKind !== 'string') problems.push(problem('task.actor.type', `Task '${task.id}' actor_id is definitely ${actorKind}, not an object id string.`, `${base}/actor_id`, { task_id: task.id }));
            const actorExpression = normalizeValueExpression(task.actor_id);
            if (actorExpression.ok && actorExpression.kind === 'select_member' && bindingForCollection(index, actorExpression.specification.collection)?.kind !== 'object') problems.push(problem('task.actor.collection.type', `Task '${task.id}' actor selection must use an object collection.`, `${base}/actor_id/select_member/collection`, { task_id: task.id }));
            if (task.when !== undefined) problems.push(...validateConditionShape(task.when, index, `${base}/when`, task));
            if (task.requires !== undefined) problems.push(...validateConditionShape(task.requires, index, `${base}/requires`, task));
            if (task.while !== undefined) problems.push(...validateConditionShape(task.while, index, `${base}/while`, task));
            if (task.progress !== undefined) {
                const normalized = normalizeValueExpression(task.progress);
                problems.push(...validateExpressionShape(task.progress, index, `${base}/progress`, task));
                const selected = normalized.ok && normalized.kind === 'reference' && !normalized.reference.clock ? staticReferenceEntity(normalized.reference, index, task) : null;
                if (typeof task.progress !== 'string' || !task.progress.startsWith('@') || !selected || !['object', 'location'].includes(selected.kind)) {
                    problems.push(problem('task.progress.invalid', 'progress must be one compact reference to a world object or location member.', `${base}/progress`, { task_id: task.id }, undefined, ['Use compact syntax such as "@blood_unit_42.infused_ml".']));
                }
            }
            taskTiming.forEach((constraint, i) => {
                const at = `${base}/timing/${i}`;
                if (!plain(constraint) || !['offset', 'not_overlap'].includes(constraint.relation)) { problems.push(problem('timing.constraint.invalid', 'Unknown or malformed timing constraint.', at)); return; }
                if (constraint.relation === 'offset') {
                    if (!['start', 'completion'].includes(constraint.event)) problems.push(problem('timing.event.invalid', "Offset event must be 'start' or 'completion'.", `${at}/event`));
                    problems.push(...validateExpressionShape(constraint.relative_to, index, `${at}/relative_to`, task));
                    if (!taskTimingReference(constraint.relative_to, index)) problems.push(problem('timing.relative_to.invalid', 'relative_to must be a task start, end, or actual_end reference.', `${at}/relative_to`, {}, undefined, ['Use compact syntax such as "@inspect.end" or "@inspect.actual_end".']));
                    if (!own(constraint, 'min_offset') && !own(constraint, 'max_offset')) problems.push(problem('timing.offset.bounds_missing', 'An offset constraint requires min_offset or max_offset.', at));
                    const min = own(constraint, 'min_offset') ? parseOffset(constraint.min_offset, unit) : null; const max = own(constraint, 'max_offset') ? parseOffset(constraint.max_offset, unit) : null;
                    if ((min && !min.ok) || (max && !max.ok)) problems.push(problem('timing.offset.invalid', 'Invalid relative time offset.', at));
                    if (min?.ok && max?.ok && min.minutes > max.minutes) problems.push(problem('timing.offset.range_invalid', 'min_offset cannot exceed max_offset.', at));
                } else if (!plain(constraint.with) || typeof constraint.with.task !== 'string' || !index.tasks.has(constraint.with.task)) problems.push(problem('timing.not_overlap.reference', 'not_overlap requires an existing task reference.', `${at}/with`));
            });
            taskReservations.forEach((reservation, i) => {
                const at = `${base}/reservations/${i}`;
                if (!plain(reservation) || !['exclusive', 'capacity'].includes(reservation.mode)) { problems.push(problem('reservation.shape.invalid', 'Reservation mode must be exclusive or capacity.', at)); return; }
                problems.push(...validateExpressionShape(reservation.resource, index, `${at}/resource`, task));
                if (reservation.mode === 'capacity') {
                    if (!own(reservation, 'amount')) problems.push(problem('reservation.amount.missing', 'Capacity reservation requires amount.', `${at}/amount`));
                    else {
                        problems.push(...validateExpressionShape(reservation.amount, index, `${at}/amount`, task));
                        const amountKind = staticExpressionKind(reservation.amount, index, task);
                        if (amountKind && amountKind !== 'number') problems.push(problem('reservation.amount.type', `Capacity reservation amount is definitely ${amountKind}, not number.`, `${at}/amount`));
                    }
                } else if (own(reservation, 'amount')) problems.push(problem('reservation.amount.invalid', 'Exclusive reservation does not use amount.', `${at}/amount`));
            });
            taskInteractions.forEach((interaction, i) => {
                const at = `${base}/interactions/${i}`; if (!plain(interaction)) return;
                if (interaction.when !== undefined) problems.push(...validateConditionShape(interaction.when, index, `${at}/when`, task));
                if (interaction.at !== undefined && !['start', 'completion'].includes(interaction.at)) problems.push(problem('interaction.timing.invalid', "Interaction at must be 'start' or 'completion'.", `${at}/at`));
                if (interaction.temporary === true && interaction.action) problems.push(problem('interaction.temporary.lifecycle_invalid', 'Temporary create and delete interactions are invalid in WorkSpec 2.1.', at));
                if (interaction.temporary === true && interaction.at === 'completion') problems.push(problem('interaction.temporary.timing_invalid', "A temporary interaction cannot use at:'completion'.", at));
                if (interaction.action === 'create') {
                    Object.entries((interaction.object || {}).properties || {}).forEach(([name, value]) => problems.push(...validateExpressionShape(value, index, `${at}/object/properties/${ptrEscape(name)}`, task)));
                    if (interaction.object && own(interaction.object, 'location')) problems.push(...validateExpressionShape(interaction.object.location, index, `${at}/object/location`, task));
                } else {
                    problems.push(...validateExpressionShape(interaction.target_id, index, `${at}/target_id`, task));
                    Object.entries(interaction.property_changes || {}).forEach(([name, operator]) => {
                        if (name.includes('.')) problems.push(problem('reference.property.dotted', `Property name '${name}' contains '.', which is reserved for compact references.`, `${at}/property_changes/${ptrEscape(name)}`, { property: name }, undefined, [`Rename it to '${name.replace(/\./g, '_')}'.`]));
                        problems.push(...validateChangeOperatorShape(operator, index, `${at}/property_changes/${ptrEscape(name)}`, task));
                    });
                }
            });
        });
        if (index.sim.collections !== undefined && !plain(index.sim.collections)) problems.push(problem('collection.declaration.shape.invalid', 'simulation.collections must be an object keyed by collection id.', '/simulation/collections'));
        const collections = plain(index.sim.collections) ? index.sim.collections : {};
        Object.entries(collections).forEach(([collectionId, definition]) => {
            const base = `/simulation/collections/${ptrEscape(collectionId)}`;
            if (!COMPACT_ENTITY_ID.test(collectionId) || collectionId.includes(':')) problems.push(problem('collection.id.invalid', `Collection id '${collectionId}' must be a plain id.`, base));
            if (!plain(definition) || !['objects', 'locations'].includes(definition.from)) { problems.push(problem('collection.source.invalid', `Collection '${collectionId}' must select from objects or locations.`, base)); return; }
            if (typeof definition.as !== 'string' || !COMPACT_ENTITY_ID.test(definition.as) || definition.as === 'current') problems.push(problem('collection.binding.invalid', `Collection '${collectionId}' requires a plain member alias other than current.`, `${base}/as`));
            const descriptor = bindingForCollection(index, collectionId);
            if (definition.where !== undefined && descriptor) problems.push(...validateConditionShape(definition.where, index, `${base}/where`, null, { [definition.as]: descriptor }));
            if (definition.open === true && !parseTaskStart(definition.closes_at).ok) problems.push(problem('collection.cutoff.invalid', `Open collection '${collectionId}' requires a valid closes_at boundary.`, `${base}/closes_at`));
        });
        if (index.sim.process?.work_definitions !== undefined && !Array.isArray(index.sim.process.work_definitions)) problems.push(problem('work_definition.declaration.shape.invalid', 'simulation.process.work_definitions must be an array.', '/simulation/process/work_definitions'));
        const definitions = Array.isArray(index.sim.process?.work_definitions) ? index.sim.process.work_definitions : [];
        const definitionIds = new Set();
        definitions.forEach((definition, definitionIndex) => {
            const base = `/simulation/process/work_definitions/${definitionIndex}`;
            if (!plain(definition) || typeof definition.id !== 'string' || !COMPACT_ENTITY_ID.test(definition.id) || definition.id.includes(':')) { problems.push(problem('work_definition.id.invalid', 'A work definition requires a unique plain id.', `${base}/id`)); return; }
            if (definitionIds.has(definition.id)) problems.push(problem('work_definition.id.duplicate', `Duplicate work definition id '${definition.id}'.`, `${base}/id`, { definition_id: definition.id }));
            definitionIds.add(definition.id);
            if (!plain(definition.instantiate) || !plain(definition.task)) { problems.push(problem('work_definition.shape.invalid', `Work definition '${definition.id}' requires instantiate and task objects.`, base)); return; }
            const trigger = definition.instantiate; const descriptor = bindingForCollection(index, trigger.for_each);
            if (!descriptor) problems.push(problem('instance.trigger.collection.invalid', `Work definition '${definition.id}' references unknown collection '${trigger.for_each}'.`, `${base}/instantiate/for_each`));
            if (typeof trigger.as !== 'string' || !COMPACT_ENTITY_ID.test(trigger.as) || trigger.as === 'current') problems.push(problem('instance.trigger.binding.invalid', `Work definition '${definition.id}' requires a distinct member alias.`, `${base}/instantiate/as`));
            if (trigger.start !== undefined && trigger.start !== 'on_appearance') problems.push(problem('instance.trigger.start.invalid', "The only runtime instantiation start is 'on_appearance'.", `${base}/instantiate/start`));
            if (own(trigger, 'offset') && !parseOffset(trigger.offset, unit).ok) problems.push(problem('instance.trigger.offset.invalid', `Work definition '${definition.id}' has invalid offset.`, `${base}/instantiate/offset`));
            if (own(definition.task, 'id') || own(definition.task, 'start')) problems.push(problem('work_definition.task.identity.invalid', 'A reusable task template cannot declare id or start; runtime supplies deterministic identity and appearance timing.', `${base}/task`));
            const template = { ...definition.task, id: `${definition.id}:runtime` };
            const templateTiming = Array.isArray(template.timing) ? template.timing : [];
            const templateReservations = Array.isArray(template.reservations) ? template.reservations : [];
            const templateInteractions = Array.isArray(template.interactions) ? template.interactions : [];
            if (template.timing !== undefined && !Array.isArray(template.timing)) problems.push(problem('timing.declaration.shape.invalid', `Work definition '${definition.id}' task timing must be an array.`, `${base}/task/timing`, { definition_id: definition.id }));
            if (template.reservations !== undefined && !Array.isArray(template.reservations)) problems.push(problem('reservation.declaration.shape.invalid', `Work definition '${definition.id}' task reservations must be an array.`, `${base}/task/reservations`, { definition_id: definition.id }));
            if (template.interactions !== undefined && !Array.isArray(template.interactions)) problems.push(problem('task.integrity.invalid_interactions', `Work definition '${definition.id}' task interactions must be an array.`, `${base}/task/interactions`, { definition_id: definition.id }));
            const bindings = descriptor ? { [trigger.as]: descriptor } : {};
            if (!parseDurationToMinutes(template.duration, unit).ok) problems.push(problem('task.integrity.invalid_duration', `Work definition '${definition.id}' has invalid task duration.`, `${base}/task/duration`));
            problems.push(...validateExpressionShape(template.actor_id, index, `${base}/task/actor_id`, template, bindings));
            const templateActorKind = staticExpressionKind(template.actor_id, index, template, bindings);
            if (templateActorKind && templateActorKind !== 'string') problems.push(problem('task.actor.type', `Work definition '${definition.id}' actor_id is definitely ${templateActorKind}, not string.`, `${base}/task/actor_id`));
            const templateActorExpression = normalizeValueExpression(template.actor_id);
            if (templateActorExpression.ok && templateActorExpression.kind === 'select_member' && bindingForCollection(index, templateActorExpression.specification.collection)?.kind !== 'object') problems.push(problem('task.actor.collection.type', `Work definition '${definition.id}' actor selection must use an object collection.`, `${base}/task/actor_id/select_member/collection`, { definition_id: definition.id }));
            if (template.when !== undefined) problems.push(...validateConditionShape(template.when, index, `${base}/task/when`, template, bindings));
            if (template.requires !== undefined) problems.push(...validateConditionShape(template.requires, index, `${base}/task/requires`, template, bindings));
            if (template.while !== undefined) problems.push(...validateConditionShape(template.while, index, `${base}/task/while`, template, bindings));
            if (template.progress !== undefined) problems.push(...validateExpressionShape(template.progress, index, `${base}/task/progress`, template, bindings));
            const dependencies = dependencyGroups(template);
            [...dependencies.all, ...dependencies.any].forEach((dependencyId) => {
                if (!index.tasks.has(dependencyId)) problems.push(problem('dependency.reference.unknown', `Work definition '${definition.id}' references unknown dependency '${dependencyId}'.`, `${base}/task/depends_on`, { definition_id: definition.id, dependency_id: dependencyId }));
            });
            if (template.continues !== undefined) {
                const sourceId = template.continues?.task; const source = index.tasks.get(sourceId);
                if (typeof sourceId !== 'string' || !source) problems.push(problem('task.continues.unknown', `Work definition '${definition.id}' references unknown continuation source '${sourceId}'.`, `${base}/task/continues/task`));
                else if (source.while === undefined) problems.push(problem('task.continues.source_not_interruptible', `Continuation source '${sourceId}' has no modeled while rule that can interrupt it.`, `${base}/task/continues/task`, { source_task_id: sourceId }, 'warning'));
            }
            templateTiming.forEach((constraint, i) => {
                const at = `${base}/task/timing/${i}`;
                if (!plain(constraint) || !['offset', 'not_overlap'].includes(constraint.relation)) { problems.push(problem('timing.constraint.invalid', 'Unknown or malformed timing constraint.', at)); return; }
                if (constraint.relation === 'offset') {
                    problems.push(...validateExpressionShape(constraint.relative_to, index, `${at}/relative_to`, template, bindings));
                    if (!taskTimingReference(constraint.relative_to, index)) problems.push(problem('timing.relative_to.invalid', 'Runtime work timing relative_to must name an authored task start, end, or actual_end.', `${at}/relative_to`));
                    if (own(constraint, 'min_offset') && !parseOffset(constraint.min_offset, unit).ok) problems.push(problem('timing.offset.invalid', 'Invalid minimum timing offset.', `${at}/min_offset`));
                    if (own(constraint, 'max_offset') && !parseOffset(constraint.max_offset, unit).ok) problems.push(problem('timing.offset.invalid', 'Invalid maximum timing offset.', `${at}/max_offset`));
                } else if (!index.tasks.has(constraint.with?.task)) problems.push(problem('timing.not_overlap.reference', 'not_overlap requires an existing authored task reference.', `${at}/with/task`));
            });
            templateReservations.forEach((reservation, i) => {
                problems.push(...validateExpressionShape(reservation.resource, index, `${base}/task/reservations/${i}/resource`, template, bindings));
                if (reservation.mode === 'capacity') {
                    problems.push(...validateExpressionShape(reservation.amount, index, `${base}/task/reservations/${i}/amount`, template, bindings));
                    const amountKind = staticExpressionKind(reservation.amount, index, template, bindings);
                    if (amountKind && amountKind !== 'number') problems.push(problem('reservation.amount.type', `Capacity reservation amount is definitely ${amountKind}, not number.`, `${base}/task/reservations/${i}/amount`));
                }
            });
            templateInteractions.forEach((interaction, i) => {
                const at = `${base}/task/interactions/${i}`;
                if (interaction.when !== undefined) problems.push(...validateConditionShape(interaction.when, index, `${at}/when`, template, bindings));
                if (interaction.action === 'create') {
                    Object.entries(interaction.object?.properties || {}).forEach(([name, value]) => problems.push(...validateExpressionShape(value, index, `${at}/object/properties/${ptrEscape(name)}`, template, bindings)));
                    if (interaction.object && own(interaction.object, 'location')) problems.push(...validateExpressionShape(interaction.object.location, index, `${at}/object/location`, template, bindings));
                } else {
                    problems.push(...validateExpressionShape(interaction.target_id, index, `${at}/target_id`, template, bindings));
                    Object.entries(interaction.property_changes || {}).forEach(([name, change]) => {
                        if (name.includes('.')) problems.push(problem('reference.property.dotted', `Property name '${name}' contains '.', which is reserved for compact references.`, `${at}/property_changes/${ptrEscape(name)}`, { property: name }, undefined, [`Rename it to '${name.replace(/\./g, '_')}'.`]));
                        problems.push(...validateChangeOperatorShape(change, index, `${at}/property_changes/${ptrEscape(name)}`, template, bindings));
                    });
                }
            });
        });
        problems.push(...validateReferenceablePropertyNames(index));
        problems.push(...validateDeclaredPropertyTypes(index));
        problems.push(...boundedDependencyProblems(index));
        problems.push(...continuationProblems(index));
        return problems;
    }

    function validateSource(documentValue) {
        const index = buildIndex(documentValue);
        const seen = new Set();
        return [...index.problems, ...validateStatic(index)].filter((entry) => {
            const key = `${entry.metric_id}|${entry.instance}|${entry.detail}`;
            if (seen.has(key)) return false;
            seen.add(key);
            return true;
        });
    }

    function expressionContext(index, state, timings, task, now, history, instance) {
        const parsedStart = parseTaskStart((index.sim.config || {}).start_time);
        return { index, state, timings, currentTask: task, bindings: task && task.__bindings ? task.__bindings : {}, now, history, instance: instance || '/', timeUnit: (index.sim.config || {}).time_unit, simulationStart: parsedStart.ok ? parsedStart.startMinutes : -Infinity, consumeWork: index.__consumeWork };
    }

    function resolveTarget(target, context) {
        const value = evaluateValue(target, context);
        if (!value.ok) return value;
        if (typeof value.value !== 'string') return failure('interaction.target.type', 'An interaction target must resolve to an object id string.', context.instance);
        return result(value.value, 'string');
    }

    function operationOf(change) {
        if (own(change, 'from') && own(change, 'to')) return 'to';
        return ['set', 'delta', 'multiply', 'append', 'remove', 'increment', 'decrement'].find((key) => own(change, key));
    }

    function prepareInteractions(task, at, context, runtimeProblems, temporaryOnly) {
        const writes = [];
        (Array.isArray(task.interactions) ? task.interactions : []).forEach((interaction, index) => {
            context.consumeWork?.();
            const instance = `${task.__instance || `/simulation/process/tasks/${task.__index}`}/interactions/${index}`;
            if (!plain(interaction)) return;
            const isTemporary = interaction.temporary === true;
            if (Boolean(temporaryOnly) !== isTemporary) return;
            if (isTemporary && interaction.action) {
                runtimeProblems.push(problem('interaction.temporary.lifecycle_invalid', 'Temporary create and delete interactions are invalid in WorkSpec 2.1.', instance));
                return;
            }
            if (isTemporary && interaction.at === 'completion') {
                runtimeProblems.push(problem('interaction.temporary.timing_invalid', "A temporary property interaction cannot use at:'completion'.", instance));
                return;
            }
            const phase = isTemporary ? 'start' : (interaction.at || 'completion');
            if (phase !== at) return;
            const local = { ...context, instance };
            if (interaction.when !== undefined) {
                const condition = evaluateCondition(interaction.when, local);
                if (!condition.ok) { runtimeProblems.push(condition.problem); return; }
                if (!condition.value) return;
            }
            if (interaction.action === 'create') {
                const entity = clone(interaction.object || {});
                if (context.state.objects.has(entity.id)) { runtimeProblems.push(problem('object.lifecycle.create_existing', `Object '${entity.id}' is already live.`, instance)); return; }
                const properties = {};
                Object.entries(entity.properties || {}).forEach(([key, expression]) => {
                    const evaluated = evaluateValue(expression, local);
                    if (!evaluated.ok) runtimeProblems.push(evaluated.problem); else properties[key] = evaluated.value;
                });
                entity.properties = properties;
                if (own(entity, 'location')) {
                    const evaluated = evaluateValue(entity.location, local);
                    if (!evaluated.ok) runtimeProblems.push(evaluated.problem); else entity.location = evaluated.value;
                }
                writes.push({ kind: 'create', id: entity.id, entity, task: task.id, instance });
                return;
            }
            const target = resolveTarget(interaction.target_id, local);
            if (!target.ok) { runtimeProblems.push(target.problem); return; }
            if (!context.state.objects.has(target.value)) { runtimeProblems.push(problem('object.lifecycle.target_not_live', `Object '${target.value}' is not live.`, instance)); return; }
            if (interaction.action === 'delete') { writes.push({ kind: 'delete', id: target.value, task: task.id, instance }); return; }
            Object.entries(interaction.property_changes || {}).forEach(([propertyName, change]) => {
                const operation = operationOf(change || {});
                let operand;
                if (operation === 'increment') operand = result(1, 'number');
                else if (operation === 'decrement') operand = result(-1, 'number');
                else operand = evaluateValue(change[operation], local);
                if (!operand || !operand.ok) { runtimeProblems.push((operand && operand.problem) || problem('interaction.operator.invalid', `Property '${propertyName}' has no supported operator.`, instance)); return; }
                let from;
                if (own(change, 'from')) { from = evaluateValue(change.from, local); if (!from.ok) { runtimeProblems.push(from.problem); return; } }
                writes.push({ kind: 'property', id: target.value, property: propertyName, operation: operation === 'increment' || operation === 'decrement' ? 'delta' : operation, value: operand.value, valueKind: operand.kind, from, task: task.id, instance, temporary: isTemporary });
            });
        });
        return writes;
    }

    function readProperty(entity, propertyName) {
        return propertyName === 'location' || propertyName === 'emoji' ? entity[propertyName] : (entity.properties || {})[propertyName];
    }
    function writeProperty(entity, propertyName, value) {
        if (propertyName === 'location' || propertyName === 'emoji') entity[propertyName] = clone(value);
        else { if (!plain(entity.properties)) entity.properties = {}; entity.properties[propertyName] = clone(value); }
    }
    // A temporary delta is undone by subtracting it, so permanent deltas made
    // while it was held survive. A temporary absolute write restores the
    // captured value, which permanent writes during the hold keep up to date.
    function restoreProperty(entity, capture) {
        if (capture.mode === 'delta') {
            const current = readProperty(entity, capture.property);
            if (typeof current === 'number' && Number.isFinite(current)) writeProperty(entity, capture.property, current - capture.amount);
            return;
        }
        if (capture.existed) { writeProperty(entity, capture.property, capture.value); return; }
        if (capture.property === 'location' || capture.property === 'emoji') delete entity[capture.property];
        else if (plain(entity.properties)) delete entity.properties[capture.property];
    }

    // Keep other tasks' temporary captures consistent with a permanent write
    // made while they hold the same property, so restoring them later does not
    // erase it.
    function rebaseTemporaryCaptures(state, write, runtimeProblems) {
        state.temporary.forEach((heldCaptures, taskId) => {
            if (taskId === write.task) return;
            let captures = heldCaptures;
            for (let index = captures.length - 1; index >= 0; index -= 1) {
                if (captures[index].id !== write.id || captures[index].property !== write.property) continue;
                // A permanent delta combines with the held delta and needs no
                // change.
                if (captures[index].mode === 'delta' && write.operation === 'delta') continue;
                // The captures change below, so take this state's own list.
                captures = ownedForWrite(state, 'temporary', taskId);
                const capture = captures[index];
                if (capture.mode === 'delta') {
                    // Any other permanent write sets a new value that must
                    // outlast the hold.
                    captures.splice(index, 1);
                } else if (write.operation === 'delta' && typeof capture.value === 'number' && typeof write.value === 'number') {
                    capture.value += write.value;
                } else if (write.operation === 'multiply' && typeof capture.value === 'number' && typeof write.value === 'number') {
                    capture.value *= write.value;
                } else if (write.operation === 'set' || write.operation === 'to') {
                    capture.value = clone(write.value);
                    capture.existed = true;
                } else if (write.operation === 'append') {
                    capture.value = Array.isArray(capture.value) ? capture.value.concat([clone(write.value)]) : typeof capture.value === 'string' && typeof write.value === 'string' ? capture.value + write.value : capture.value;
                } else if (write.operation === 'remove' && Array.isArray(capture.value)) {
                    capture.value = capture.value.filter((entry) => JSON.stringify(entry) !== JSON.stringify(write.value));
                }
                runtimeProblems.push(problem(
                    'interaction.temporary.rebased',
                    `Task '${write.task}' permanently changed '${write.id}.${write.property}' while task '${taskId}' held a temporary change to it. The permanent change is kept when '${taskId}' ends.`,
                    write.instance,
                    { object_id: write.id, property: write.property, permanent_task: write.task, temporary_task: taskId },
                    'info',
                    ['No action is needed if this is intended. Otherwise schedule the permanent change outside the temporary task, or make it temporary too.']
                ));
            }
        });
    }

    function commitWrites(state, writes, runtimeProblems) {
        const groups = new Map();
        const failedTasks = new Set();
        const markFailed = (group) => group.forEach((write) => {
            if (write.task) failedTasks.add(write.task);
        });
        const lifecycleIds = new Set(writes.filter((write) => write.kind === 'create' || write.kind === 'delete').map((write) => write.id));
        const lifecycleConflicts = new Set(writes.filter((write) => write.kind === 'property' && lifecycleIds.has(write.id)).map((write) => write.id));
        lifecycleConflicts.forEach((id) => {
            const conflicting = writes.filter((write) => write.id === id);
            markFailed(conflicting);
            conflicting.forEach((write) => runtimeProblems.push(problem('interaction.write.conflict', `A lifecycle action and property write conflict on '${id}'.`, write.instance, { object_id: id, writers: conflicting.map((entry) => entry.task) })));
        });
        writes.filter((write) => !lifecycleConflicts.has(write.id)).forEach((write) => {
            const key = write.kind === 'property' ? `${write.id}:property:${write.property}` : `${write.id}:lifecycle`;
            if (!groups.has(key)) groups.set(key, []); groups.get(key).push(write);
        });
        groups.forEach((group) => {
            if (group.length > 1 && !(group.every((write) => write.kind === 'property' && write.operation === 'delta'))) {
                markFailed(group);
                group.forEach((write) => runtimeProblems.push(problem('interaction.write.conflict', `Simultaneous writes conflict on '${write.id}'.`, write.instance, { object_id: write.id, writers: group.map((entry) => entry.task) })));
                return;
            }
            const first = group[0];
            if (first.kind === 'create') {
                const created = first.entity;
                if (state.objects.has(first.id)) {
                    markFailed(group);
                    runtimeProblems.push(problem('object.lifecycle.create_existing', `Object '${first.id}' is already live.`, first.instance, { object_id: first.id }));
                    return;
                }
                const creationProblems = validateRuntimeCreatedObject(created, state, first.instance);
                if (creationProblems.length) { markFailed(group); runtimeProblems.push(...creationProblems); return; }
                state.objects.set(first.id, shareable(clone(created)));
                state.entityKinds?.set(first.id, 'object');
                state.usage.add(first.id);
                return;
            }
            if (first.kind === 'delete') { state.objects.delete(first.id); state.usage.add(first.id); return; }
            const entity = state.objects.get(first.id);
            if (!entity) {
                markFailed(group);
                runtimeProblems.push(problem('object.lifecycle.target_not_live', `Object '${first.id}' is not live.`, first.instance, { object_id: first.id }));
                return;
            }
            const before = readProperty(entity, first.property);
            const hasActiveTemporary = [...state.temporary.entries()].some(([taskId, captures]) => taskId !== first.task && captures.some((capture) => capture.id === first.id && capture.property === first.property));
            if (group.some((write) => write.temporary) && hasActiveTemporary) { markFailed(group); runtimeProblems.push(problem('interaction.temporary.overlap', `Temporary writes overlap on '${first.property}'.`, first.instance)); return; }
            if (group.every((write) => write.operation === 'delta')) {
                if (typeof before !== 'number' || !Number.isFinite(before) || group.some((write) => typeof write.value !== 'number' || !Number.isFinite(write.value))) { markFailed(group); runtimeProblems.push(problem('interaction.operator.type', `Delta on '${first.property}' requires finite numeric values.`, first.instance)); return; }
                const temporaryDeltas = group.filter((write) => write.temporary);
                if (temporaryDeltas.length > 1) { markFailed(group); temporaryDeltas.forEach((write) => runtimeProblems.push(problem('interaction.temporary.overlap', `Temporary writes overlap on '${first.property}'.`, write.instance))); return; }
                const after = before + group.reduce((sum, write) => sum + write.value, 0);
                if (!Number.isFinite(after)) { markFailed(group); runtimeProblems.push(problem('interaction.operator.non_finite', `Delta on '${first.property}' produced a non-finite number.`, first.instance)); return; }
                if (temporaryDeltas.length === 1) {
                    const write = temporaryDeltas[0];
                    const captures = ownedForWrite(state, 'temporary', write.task) || putOwned(state, 'temporary', write.task, []);
                    captures.push({ id: write.id, property: write.property, mode: 'delta', amount: write.value });
                }
                group.filter((write) => !write.temporary).forEach((write) => rebaseTemporaryCaptures(state, write, runtimeProblems));
                writeProperty(ownedForWrite(state, 'objects', first.id), first.property, after);
                state.usage.add(first.id);
                return;
            }
            if (first.from && equalValues(result(before), first.from) !== true) { markFailed(group); runtimeProblems.push(problem('interaction.from.mismatch', `Property '${first.property}' does not equal the required from value.`, first.instance)); return; }
            if (first.temporary) {
                const captures = ownedForWrite(state, 'temporary', first.task) || putOwned(state, 'temporary', first.task, []);
                captures.push({ id: first.id, property: first.property, value: clone(before), existed: before !== undefined });
            }
            let after = first.value;
            if (first.operation === 'delta') after = typeof before === 'number' && Number.isFinite(before) && typeof first.value === 'number' && Number.isFinite(first.value) ? before + first.value : undefined;
            if (first.operation === 'multiply') after = typeof before === 'number' && Number.isFinite(before) && typeof first.value === 'number' && Number.isFinite(first.value) ? before * first.value : undefined;
            if (['delta', 'multiply'].includes(first.operation) && !Number.isFinite(after)) { markFailed(group); runtimeProblems.push(problem('interaction.operator.non_finite', `Operator '${first.operation}' on '${first.property}' produced a non-finite number.`, first.instance)); return; }
            if (first.operation === 'append') after = Array.isArray(before) ? before.concat([clone(first.value)]) : typeof before === 'string' && typeof first.value === 'string' ? before + first.value : undefined;
            if (first.operation === 'remove') after = Array.isArray(before) ? before.filter((entry) => JSON.stringify(entry) !== JSON.stringify(first.value)) : undefined;
            if (after === undefined && first.operation !== 'set' && first.operation !== 'to') { markFailed(group); runtimeProblems.push(problem('interaction.operator.type', `Operator '${first.operation}' is incompatible with '${first.property}'.`, first.instance)); return; }
            if (first.property === 'location' && (typeof after !== 'string' || !state.locations.has(after))) {
                markFailed(group);
                runtimeProblems.push(problem('object.reference.invalid_location', `Runtime write would move '${first.id}' to undeclared location '${String(after)}'.`, first.instance, { object_id: first.id, location: after }));
                return;
            }
            if (first.property === 'state' && entity.state_library) {
                const allowedStates = state.stateLibraries?.[entity.state_library]?.states;
                if (Array.isArray(allowedStates) && !allowedStates.includes(after)) {
                    markFailed(group);
                    runtimeProblems.push(problem('state_visuals.reference.invalid_runtime_state', `Runtime write would set '${first.id}' to state '${String(after)}', which is not declared by State Library '${entity.state_library}'.`, first.instance, { object_id: first.id, state_library: entity.state_library, state: after }));
                    return;
                }
            }
            if (!first.temporary) rebaseTemporaryCaptures(state, { ...first, value: first.operation === 'set' || first.operation === 'to' ? after : first.value }, runtimeProblems);
            writeProperty(ownedForWrite(state, 'objects', first.id), first.property, after);
            state.usage.add(first.id);
            state.kinds.set(`object:${first.id}:${first.property}`, first.valueKind);
        });
        return failedTasks;
    }

    function replaceState(target, source) {
        Object.assign(target, cloneState(source));
        // Nothing the target owned is in it any more.
        ownership.delete(target);
    }

    // Replaces each value the state owns with its shareable plain-JSON copy.
    // The state is then what cloneState(state) would return, and owns nothing.
    function settleOwned(state) {
        const owned = ownership.get(state);
        if (!owned) return;
        ['objects', 'taskRuntime', 'temporary'].forEach((field) => owned[field].forEach((slot, id) => {
            if (state[field].get(id) === slot.live) state[field].set(id, slot.shared || shareable(clone(slot.live)));
        }));
        if (owned.reservations?.live === state.reservations) state.reservations = owned.reservations.shared || shareable(clone(state.reservations));
        ownership.delete(state);
    }

    // The same result as replaceState(target, source) without a second copy,
    // for a source that cloneState made and that is not used again.
    function adoptState(target, source) {
        settleOwned(source);
        Object.assign(target, source);
        ownership.delete(target);
    }

    function setReservations(state, reservations) {
        state.reservations = reservations;
        ownedBy(state).reservations = { live: reservations, shared: null };
    }

    // Applies the writes to a copy first, so that one task's failed write
    // leaves no trace of that task's other writes.
    function commitTaskWrites(state, writes, runtimeProblems) {
        if (!writes.length) {
            // What committing nothing to a copy and taking the copy back does.
            settleOwned(state);
            return new Set();
        }
        const trial = cloneState(state);
        const trialProblems = [];
        const failedTasks = commitWrites(trial, writes, trialProblems);
        runtimeProblems.push(...trialProblems);
        if (!failedTasks.size) {
            adoptState(state, trial);
            return failedTasks;
        }
        const successfulWrites = writes.filter((write) => !failedTasks.has(write.task));
        const successfulState = cloneState(state);
        const unexpectedProblems = [];
        commitWrites(successfulState, successfulWrites, unexpectedProblems);
        runtimeProblems.push(...unexpectedProblems);
        adoptState(state, successfulState);
        return failedTasks;
    }

    function dependencyReady(task, statuses) {
        const deps = task.depends_on;
        if (!deps) return true;
        if (Array.isArray(deps)) return deps.every((id) => statuses.get(id) === 'completed');
        const all = !Array.isArray(deps.all) || deps.all.every((id) => statuses.get(id) === 'completed');
        const any = !Array.isArray(deps.any) || deps.any.length === 0 || deps.any.some((id) => statuses.get(id) === 'completed');
        return all && any;
    }

    function reservationClaims(task, context, runtimeProblems) {
        const claims = [{ task: task.id, resource: task.__selected_actor_id, mode: 'exclusive', amount: 1, implicit: true, instance: `${context.instance}/actor_id` }];
        (Array.isArray(task.reservations) ? task.reservations : []).forEach((reservation, index) => {
            context.consumeWork?.();
            const local = { ...context, instance: `${task.__instance || `/simulation/process/tasks/${task.__index}`}/reservations/${index}/resource` };
            const evaluated = evaluateValue(reservation.resource, local);
            if (!evaluated.ok) { runtimeProblems.push(evaluated.problem); return; }
            if (typeof evaluated.value !== 'string') { runtimeProblems.push(problem('reservation.resource.type', 'A reservation resource must resolve to an id string.', local.instance)); return; }
            const amount = reservation.mode === 'capacity' ? evaluateValue(reservation.amount, local) : result(1);
            if (!amount.ok) { runtimeProblems.push(amount.problem); return; }
            claims.push({ task: task.id, resource: evaluated.value, mode: reservation.mode, amount: amount.value, instance: local.instance });
        });
        return claims;
    }

    function performerType(type, index, seen = new Set()) {
        if (['actor', 'equipment', 'service'].includes(type)) return true;
        if (!type || seen.has(type)) return false;
        seen.add(type);
        const definition = (index.sim.type_definitions || {})[type];
        if (!definition) return false;
        if ((definition.traits || []).some((trait) => index.sim.type_traits?.[trait]?.can_be_actor_id === true)) return true;
        return performerType(definition.extends, index, seen);
    }

    function bindTaskActor(task, context, runtimeProblems) {
        const local = { ...context, instance: `${context.instance}/actor_id` };
        const selected = evaluateValue(task.actor_id, local);
        if (!selected.ok) { runtimeProblems.push(selected.problem); return false; }
        if (selected.kind !== 'string' || !selected.value) {
            runtimeProblems.push(problem('task.actor.type', `Task '${task.id}' actor_id must resolve to an object id string.`, local.instance, { task_id: task.id })); return false;
        }
        const actor = context.state.objects.get(selected.value);
        if (!actor || !performerType(actor.type, context.index)) {
            runtimeProblems.push(problem('task.reference.invalid_actor', `Task '${task.id}' selected '${selected.value}', which is not a live performer object.`, local.instance, { task_id: task.id, actor_id: selected.value })); return false;
        }
        task.__selected_actor_id = selected.value;
        const record = ownedForWrite(context.state, 'taskRuntime', task.id) || putOwned(context.state, 'taskRuntime', task.id, {});
        const selection = normalizeValueExpression(task.actor_id);
        const policy = selection.ok && selection.kind === 'select_member' ? selection.specification.policy : 'value';
        record.selected_actor_id = selected.value;
        record.assignment_history = (record.assignment_history || []).concat([{ actor_id: selected.value, selected_at: context.now, policy }]);
        return true;
    }

    // Who else needs a resource, and for how long the needs overlap. A task
    // that could not start has only its planned end.
    function clashContext(claim, others, time, timings) {
        const endOf = (taskId) => timings?.get(taskId)?.end;
        const ids = [...new Set(others.map((entry) => entry.task))];
        const otherEnds = ids.map(endOf).filter(Number.isFinite);
        const ends = [endOf(claim.task), otherEnds.length ? Math.max(...otherEnds) : NaN].filter(Number.isFinite);
        return {
            task_id: claim.task,
            conflicting_tasks: ids,
            time,
            ...(ends.length ? { overlap: { start: time, end: Math.min(...ends) } } : {})
        };
    }

    function validateClaims(candidateTasks, claimMap, state, runtimeProblems, time, timings) {
        const blocked = new Set();
        const allNew = candidateTasks.flatMap((task) => claimMap.get(task.id) || []);
        allNew.forEach((claim) => {
            state.usage.add(claim.resource);
            const entity = state.objects.get(claim.resource) || state.locations.get(claim.resource);
            if (!entity) { runtimeProblems.push(problem('reservation.resource.invalid', `Reservation target '${claim.resource}' is not a live world object or location.`, claim.instance, { resource: claim.resource })); blocked.add(claim.task); return; }
            const active = state.reservations.filter((entry) => entry.resource === claim.resource);
            const peers = allNew.filter((entry) => entry.resource === claim.resource && entry.task !== claim.task);
            if (claim.mode === 'exclusive') {
                if (active.length || peers.length) { runtimeProblems.push(problem('reservation.exclusive.conflict', `Exclusive reservation '${claim.resource}' conflicts.`, claim.instance, { resource: claim.resource, ...clashContext(claim, active.concat(peers), time, timings) })); blocked.add(claim.task); peers.forEach((entry) => blocked.add(entry.task)); }
                return;
            }
            const capacity = entity.properties && entity.properties.capacity;
            if (typeof capacity !== 'number' || capacity < 0 || typeof claim.amount !== 'number' || claim.amount <= 0) { runtimeProblems.push(problem('reservation.capacity.invalid', `Capacity reservation '${claim.resource}' requires positive numeric amount and numeric non-negative properties.capacity.`, claim.instance)); blocked.add(claim.task); return; }
            const used = active.reduce((sum, entry) => sum + entry.amount, 0) + allNew.filter((entry) => entry.resource === claim.resource && entry.mode === 'capacity').reduce((sum, entry) => sum + entry.amount, 0);
            if (used > capacity) { runtimeProblems.push(problem('reservation.capacity.exceeded', `Reservations for '${claim.resource}' exceed capacity ${capacity}.`, claim.instance, { resource: claim.resource, capacity, used, ...clashContext(claim, active.concat(peers), time, timings) })); blocked.add(claim.task); peers.forEach((entry) => blocked.add(entry.task)); }
            if (active.some((entry) => entry.mode === 'exclusive') || peers.some((entry) => entry.mode === 'exclusive')) { blocked.add(claim.task); }
        });
        return blocked;
    }

    function stableInstanceToken(value) {
        let hash = 2166136261;
        for (const character of String(value)) {
            hash ^= character.charCodeAt(0);
            hash = Math.imul(hash, 16777619);
        }
        return (hash >>> 0).toString(36);
    }

    function taskInstance(task, index, suffix) {
        const base = task.__instance || `${index.tasksBase}/${task.__index}`;
        return suffix ? `${base}/${suffix}` : base;
    }

    function replayWithTimings(index, initialTimings, until, timingProblems, generatorRuntime, options) {
        const runtimeProblems = [];
        const state = makeInitialState(index); const history = [];
        const tasks = [...index.tasks.values()].map((task, indexValue) => ({ ...task, __index: indexValue }));
        tasks.forEach((task) => index.tasks.set(task.id, task));
        const instancesByPair = new Map();
        let timings = initialTimings;
        const initialStart = parseTaskStart((index.sim.config || {}).start_time);
        const initialHistoryTime = Number.isFinite(until) && initialStart.ok && until < initialStart.startMinutes
            ? until
            : (initialStart.ok ? initialStart.startMinutes : -Infinity);
        history.push({ time: initialHistoryTime, state: cloneState(state) });
        // Events at start_time replace the first history point, so keep the
        // pristine Starting State for snapshots before the first event.
        const initialState = cloneState(state);

        const generatorStart = initialStart.ok ? initialStart.startMinutes : 0;
        let nextGeneratorTime = generatorRuntime ? generatorStart : Infinity;
        const generatorRandom = generatorRuntime ? seededRandom(options?.seed ?? 1) : null;
        const hasConfiguredMaxEvents = options && own(options, 'maxEvents');
        const configuredMaxEvents = options?.maxEvents;
        let maxEvents = 10000;
        if (hasConfiguredMaxEvents && (!Number.isInteger(configuredMaxEvents) || configuredMaxEvents <= 0)) {
            runtimeProblems.push(problem(
                'runtime.configuration.max_events_invalid',
                `maxEvents must be a positive integer; received ${String(configuredMaxEvents)}. The default 10000 work-unit limit was used.`,
                '/runtime/maxEvents',
                { requested_max_events: configuredMaxEvents, applied_max_events: maxEvents },
                'error'
            ));
        } else if (hasConfiguredMaxEvents && configuredMaxEvents > 1000000) {
            maxEvents = 1000000;
            runtimeProblems.push(problem(
                'runtime.configuration.max_events_clamped',
                `maxEvents ${configuredMaxEvents} exceeds the supported maximum and was clamped to 1000000 work units.`,
                '/runtime/maxEvents',
                { requested_max_events: configuredMaxEvents, applied_max_events: maxEvents },
                'warning'
            ));
        } else if (hasConfiguredMaxEvents) {
            maxEvents = configuredMaxEvents;
        }
        // What changed each object, in the order it took effect. It is only
        // reported: nothing in the run reads it. commitTaskWrites decides
        // which writes count, so a write that failed is never listed.
        const effects = [];
        function recordEffects(writes, failed, time, phase) {
            writes.forEach((write) => {
                if (failed.has(write.task)) return;
                const generated = write.task === '$generator';
                effects.push({
                    time,
                    source: generated ? 'generator' : 'task',
                    ...(generated ? {} : { task_id: write.task, phase }),
                    object_id: write.id,
                    ...(write.kind === 'property'
                        ? { property: write.property, operation: write.operation, value: clone(write.value), ...(write.temporary ? { temporary: true } : {}) }
                        : { operation: write.kind })
                });
            });
        }
        const eventBudgetExhausted = Object.freeze({ code: 'WORKSPEC_EVENT_BUDGET_EXHAUSTED' });
        let eventCount = 0;
        let eventLimitReached = false;
        function consumeWork(amount = 1) {
            const units = Number.isInteger(amount) && amount > 0 ? amount : 1;
            if (eventCount + units > maxEvents) throw eventBudgetExhausted;
            eventCount += units;
        }
        index.__consumeWork = consumeWork;

        function generatorWritesAt(time) {
            if (!generatorRuntime) return [];
            const writes = [];
            const addProperty = (targetId, property, operation, value) => writes.push({
                kind: 'property', id: targetId, property, operation, value: clone(value),
                valueKind: kindOf(value), task: '$generator', instance: `/generator@${time}`
            });
            // The Generator gets its own copy of the world as it is now. Most
            // Generators never read it, so the copy is made on first use, from
            // values that later steps cannot change.
            const objectsNow = sharedMap(state, 'objects', ownership.get(state));
            const locationsNow = state.locations;
            let world = null;
            const worldCopy = () => world || (world = {
                objects: Object.fromEntries([...objectsNow].map(([id, value]) => [id, clone(value)])),
                locations: Object.fromEntries([...locationsNow].map(([id, value]) => [id, clone(value)]))
            });
            const context = Object.freeze({
                time,
                delta: time === generatorStart ? 0 : 1,
                random: generatorRandom,
                state: Object.freeze({
                    get objects() { return worldCopy().objects; },
                    get locations() { return worldCopy().locations; }
                }),
                get(targetId, property) {
                    const entity = state.objects.get(targetId) || state.locations.get(targetId);
                    if (entity) state.usage.add(targetId);
                    return clone(entity ? readProperty(entity, property) : undefined);
                },
                set(targetId, property, value) { consumeWork(); addProperty(targetId, property, 'set', value); },
                change(targetId, property, amount) { consumeWork(); addProperty(targetId, property, 'delta', amount); },
                move(targetId, locationId) { consumeWork(); addProperty(targetId, 'location', 'set', locationId); },
                create(object) { consumeWork(); writes.push({ kind: 'create', id: object?.id, entity: clone(object), task: '$generator', instance: `/generator@${time}` }); },
                remove(targetId) { consumeWork(); writes.push({ kind: 'delete', id: targetId, task: '$generator', instance: `/generator@${time}` }); }
            });
            const callbacks = time === generatorStart ? generatorRuntime.onStart : generatorRuntime.onUpdate;
            try {
                if (!callbacks.length) consumeWork();
                callbacks.forEach((callback) => { consumeWork(); callback(context); });
            } catch (error) {
                if (error === eventBudgetExhausted) throw error;
                runtimeProblems.push(problem('generator.execution.failed', error.message, `/generator@${time}`, { time }, 'error'));
            }
            return writes;
        }

        const writeKey = (write) => write.kind === 'property'
            ? `${write.id}\u0000${write.property}`
            : `${write.id}\u0000$lifecycle`;

        function reportGeneratorConflict(write, time) {
            runtimeProblems.push(problem(
                'generator.changes.conflict',
                `Generator overrides Changes for '${write.id}.${write.property || '$lifecycle'}' at ${time}.`,
                `/generator@${time}`,
                { target: write.id, property: write.property || '$lifecycle', time },
                'warning'
            ));
        }

        function transition(task, next, time) {
            const current = state.statuses.get(task.id);
            const allowed = (current === 'pending' && ['skipped', 'blocked', 'failed', 'active', 'cancelled'].includes(next)) || (current === 'active' && ['completed', 'failed', 'interrupted'].includes(next));
            if (!allowed) {
                runtimeProblems.push(problem('task.lifecycle.transition.invalid', `Illegal task lifecycle transition '${current}' to '${next}' for '${task.id}'.`, taskInstance(task, index), { task_id: task.id, from: current, to: next, time }));
                return false;
            }
            state.statuses.set(task.id, next); return true;
        }

        function restoreTemporary(tasksToClean, time, phase) {
            tasksToClean.forEach((task) => {
                const captures = state.temporary.get(task.id) || [];
                captures.forEach((capture) => {
                    const entity = ownedForWrite(state, 'objects', capture.id);
                    if (!entity) return;
                    restoreProperty(entity, capture);
                    effects.push({ time, source: 'task', task_id: task.id, phase, object_id: capture.id, property: capture.property, operation: 'restore', temporary: true });
                });
                state.temporary.delete(task.id);
            });
        }

        function captureProgress(task, time, snapshot) {
            const record = ownedForWrite(state, 'taskRuntime', task.id) || putOwned(state, 'taskRuntime', task.id, {});
            record.actual_end = time;
            if (task.progress !== undefined) {
                const captured = evaluateValue(task.progress, expressionContext(index, snapshot || state, timings, task, time, history, taskInstance(task, index, 'progress')));
                if (captured.ok) record.progress = clone(captured.value); else runtimeProblems.push(captured.problem);
            }
        }

        function interruptUntilStable(time) {
            let changed = false;
            for (let pass = 0; pass <= tasks.length; pass += 1) {
                // Taken only when a rule is evaluated: no other reader exists.
                let snapshot = null; const failing = [];
                tasks.forEach((task) => {
                    if (state.statuses.get(task.id) !== 'active' || task.while === undefined) return;
                    consumeWork();
                    if (!snapshot) snapshot = cloneState(state);
                    const condition = evaluateCondition(task.while, expressionContext(index, snapshot, timings, task, time, history, taskInstance(task, index, 'while')));
                    if (!condition.ok) { runtimeProblems.push(condition.problem); failing.push(task); }
                    else if (!condition.value) failing.push(task);
                });
                if (!failing.length) return changed;
                failing.forEach((task) => captureProgress(task, time, snapshot));
                failing.forEach((task) => {
                    transition(task, 'interrupted', time); state.active.delete(task.id);
                    setReservations(state, state.reservations.filter((claim) => claim.task !== task.id));
                });
                restoreTemporary(failing, time, 'interruption'); changed = true;
            }
            runtimeProblems.push(problem('task.while.stabilization.failed', `Active invariants did not stabilize at ${time}.`, index.tasksBase, { time }));
            return changed;
        }

        function refreshTimings() {
            const resolution = resolveTimingGraph(index.sim, { index, statuses: state.statuses, taskRuntime: state.taskRuntime });
            timings = resolution.timings;
            return resolution;
        }

        function synchronizeInstances(time) {
            const definitions = Array.isArray(index.sim.process?.work_definitions) ? index.sim.process.work_definitions : [];
            definitions.forEach((definition, definitionIndex) => {
                consumeWork();
                if (!plain(definition) || !plain(definition.instantiate) || !plain(definition.task)) return;
                const trigger = definition.instantiate;
                const definitionBase = `/simulation/process/work_definitions/${definitionIndex}`;
                const context = expressionContext(index, state, timings, null, time, history, `${definitionBase}/instantiate`);
                const evaluated = collectionMembers(trigger.for_each, context);
                if (!evaluated.ok) { runtimeProblems.push(evaluated.problem); return; }
                const sourceDefinition = collectionDefinition(index, trigger.for_each);
                const cutoff = sourceDefinition?.open === true ? parseTaskStart(sourceDefinition.closes_at) : null;
                const accepting = !cutoff?.ok || time < cutoff.startMinutes;
                const liveIds = new Set(evaluated.members.map((entry) => entry.id));
                evaluated.members.forEach((member) => {
                    if (!accepting) return;
                    const pair = `${definition.id}\u0000${member.id}`;
                    if (instancesByPair.has(pair)) return;
                    const offset = own(trigger, 'offset') ? parseOffset(trigger.offset, (index.sim.config || {}).time_unit) : { ok: true, minutes: 0 };
                    if (!offset.ok) { runtimeProblems.push(problem('instance.trigger.offset.invalid', `Work definition '${definition.id}' has invalid instantiation offset.`, `${definitionBase}/instantiate/offset`)); return; }
                    const id = `${definition.id}:${stableInstanceToken(member.id)}`;
                    if (index.tasks.has(id)) { runtimeProblems.push(problem('instance.identity.collision', `Runtime instance id '${id}' collides with another task.`, definitionBase, { definition_id: definition.id, correlation_id: member.id, instance_id: id })); return; }
                    const instance = {
                        ...clone(definition.task), id,
                        __index: tasks.length,
                        __instance: `${definitionBase}/task`,
                        __runtime_instance: true,
                        __definition_id: definition.id,
                        __correlation_id: member.id,
                        __correlation_collection: trigger.for_each,
                        __bindings: { [trigger.as]: member },
                        __runtime_start: time + offset.minutes
                    };
                    tasks.push(instance); index.tasks.set(id, instance);
                    index.ids.set(id, { entity: instance, kind: 'task', parts: ['simulation', 'process', 'work_definitions', definitionIndex, 'task'] });
                    state.entityKinds.set(id, 'task');
                    state.statuses.set(id, 'pending');
                    putOwned(state, 'taskRuntime', id, {
                        actual_end: undefined, progress: undefined,
                        definition_id: definition.id, correlation_id: member.id,
                        correlation_collection: trigger.for_each, instantiated_at: time,
                        assignment_history: []
                    });
                    instancesByPair.set(pair, instance);
                });
                if (trigger.cancel_pending_on_exit === true) {
                    instancesByPair.forEach((instance, pair) => {
                        if (instance.__definition_id !== definition.id || liveIds.has(instance.__correlation_id) || state.statuses.get(instance.id) !== 'pending') return;
                        transition(instance, 'cancelled', time);
                        const record = ownedForWrite(state, 'taskRuntime', instance.id) || putOwned(state, 'taskRuntime', instance.id, {});
                        record.actual_end = time; record.cancelled_reason = 'collection_exit';
                    });
                }
            });
        }

        let currentTime = -Infinity;
        const stateBeforeInitialSync = cloneState(state);
        try {
            synchronizeInstances(initialStart.ok ? initialStart.startMinutes : 0);
        } catch (error) {
            if (error !== eventBudgetExhausted) throw error;
            replaceState(state, stateBeforeInitialSync);
            eventLimitReached = true;
        }
        for (; !eventLimitReached;) {
            const resolution = refreshTimings();
            const invalidTimingTasks = new Set([...(timingProblems || []), ...resolution.problems]
                .filter((entry) => ['temporal.scheduling.dependency_violation', 'timing.offset.violation'].includes(entry.metric_id))
                .map((entry) => entry.context && entry.context.task_id).filter(Boolean));
            const nextCompletion = tasks
                .filter((task) => state.statuses.get(task.id) === 'active')
                .map((task) => timings.get(task.id)?.end).filter((time) => Number.isFinite(time) && time >= currentTime);
            const nextStart = tasks
                .filter((task) => state.statuses.get(task.id) === 'pending' && timings.get(task.id)?.resolved)
                .map((task) => timings.get(task.id).start).filter((time) => Number.isFinite(time) && time >= currentTime);
            const nextCutoff = Object.values(index.sim.collections || {})
                .filter((definition) => definition?.open === true)
                .map((definition) => parseTaskStart(definition.closes_at))
                .filter((parsed) => parsed.ok && parsed.startMinutes > currentTime)
                .map((parsed) => parsed.startMinutes);
            const naturalEnd = [...timings.values()].filter((timing) => timing?.resolved && Number.isFinite(timing.end))
                .reduce((latest, timing) => Math.max(latest, timing.end), generatorStart);
            const generatorEnd = Number.isFinite(until) ? until : naturalEnd;
            const nextGenerator = nextGeneratorTime <= generatorEnd ? nextGeneratorTime : Infinity;
            const next = Math.min(...nextCompletion, ...nextStart, ...nextCutoff, nextGenerator);
            if (!Number.isFinite(next) || next > until) break;
            const stateBeforeStep = cloneState(state);
            const previousTime = currentTime;
            const problemCountBeforeStep = runtimeProblems.length;
            const effectCountBeforeStep = effects.length;
            try {
                currentTime = next;

            // A. Planned completions. Completion wins over any same-time invariant change.
            const beforeCompletion = stateBeforeStep;
            const finishing = tasks.filter((task) => state.statuses.get(task.id) === 'active' && timings.get(task.id)?.end === currentTime);
            finishing.forEach(() => consumeWork());
            restoreTemporary(finishing, currentTime, 'completion');
            // The snapshots below are read only on behalf of the tasks they
            // are for, so they are not taken when there are none.
            const finishSnapshot = finishing.length ? cloneState(state) : null;
            const completionFailures = new Set();
            const finishWrites = finishing.flatMap((task) => {
                const problemCount = runtimeProblems.length;
                const writes = prepareInteractions(task, 'completion', expressionContext(index, finishSnapshot, timings, task, currentTime, history), runtimeProblems, false);
                if (runtimeProblems.slice(problemCount).some((entry) => entry.severity === 'error')) completionFailures.add(task.id);
                return writes;
            }).filter((write) => !completionFailures.has(write.task));
            commitTaskWrites(state, finishWrites, runtimeProblems).forEach((taskId) => completionFailures.add(taskId));
            recordEffects(finishWrites, completionFailures, currentTime, 'completion');
            const postCompletion = finishing.length ? cloneState(state) : null;
            finishing.forEach((task) => {
                transition(task, completionFailures.has(task.id) ? 'failed' : 'completed', currentTime); captureProgress(task, currentTime, postCompletion);
                state.active.delete(task.id); setReservations(state, state.reservations.filter((claim) => claim.task !== task.id));
            });

            // Generator observes completed task effects and then wins any
            // same-target Changes conflict at this logical time. Task decisions
            // below observe the resulting Generator state.
            const generatedWrites = currentTime === nextGeneratorTime ? generatorWritesAt(currentTime) : [];
            const completionKeys = generatedWrites.length ? changedObjectProperties(beforeCompletion, state) : new Set();
            const generatorFailures = commitTaskWrites(state, generatedWrites, runtimeProblems);
            recordEffects(generatedWrites, generatorFailures, currentTime);
            const generatorKeys = generatorFailures.has('$generator') ? new Set() : new Set(generatedWrites.map(writeKey));
            if (!generatorFailures.has('$generator')) {
                generatedWrites.forEach((write) => {
                    if (completionKeys.has(writeKey(write))) reportGeneratorConflict(write, currentTime);
                });
            }
            if (currentTime === nextGeneratorTime) {
                nextGeneratorTime = currentTime === generatorStart ? Math.floor(generatorStart) + 1 : nextGeneratorTime + 1;
            }

            // B-D can expose a same-time actual_end anchor, start recovery work,
            // and then interrupt more work. Iterate without inventing a new time.
            interruptUntilStable(currentTime);
            synchronizeInstances(currentTime);
            for (let sameTimePass = 0; sameTimePass <= tasks.length + 1; sameTimePass += 1) {
                const sameResolution = refreshTimings();
                const scheduled = tasks.filter((task) => state.statuses.get(task.id) === 'pending' && timings.get(task.id)?.resolved && timings.get(task.id).start === currentTime);
                if (!scheduled.length) break;
                const candidates = [];
                scheduled.forEach((task) => {
                    consumeWork();
                    const base = taskInstance(task, index);
                    if (!dependencyReady(task, state.statuses)) { transition(task, 'blocked', currentTime); runtimeProblems.push(problem('temporal.scheduling.dependency_violation', `Dependencies for task '${task.id}' are not completed at its scheduled start.`, `${base}/start`, { task_id: task.id })); return; }
                    const context = expressionContext(index, state, timings, task, currentTime, history, base);
                    if (task.when !== undefined) { const condition = evaluateCondition(task.when, context); if (!condition.ok) { runtimeProblems.push(condition.problem); transition(task, 'blocked', currentTime); return; } if (!condition.value) { transition(task, 'skipped', currentTime); return; } }
                    if (task.requires !== undefined) { const condition = evaluateCondition(task.requires, context); if (!condition.ok || !condition.value) { runtimeProblems.push(condition.ok ? problem('task.requires.failed', `Required condition for task '${task.id}' is false.`, context.instance) : condition.problem); transition(task, 'blocked', currentTime); return; } }
                    if (task.while !== undefined) { const condition = evaluateCondition(task.while, context); if (!condition.ok || !condition.value) { if (!condition.ok) runtimeProblems.push(condition.problem); else runtimeProblems.push(problem('task.while.failed_at_start', `Active invariant for task '${task.id}' is false before activation.`, `${base}/while`, { task_id: task.id })); transition(task, 'blocked', currentTime); return; } }
                    if (task.continues && state.statuses.get(task.continues.task) !== 'interrupted') { runtimeProblems.push(problem('task.continues.source_not_interrupted', `Task '${task.id}' can start only after '${task.continues.task}' is interrupted.`, `${base}/continues/task`, { task_id: task.id, source_task_id: task.continues.task })); transition(task, 'blocked', currentTime); return; }
                    if (invalidTimingTasks.has(task.id) || sameResolution.problems.some((entry) => ['temporal.scheduling.dependency_violation', 'timing.offset.violation'].includes(entry.metric_id) && entry.context?.task_id === task.id)) { transition(task, 'blocked', currentTime); return; }
                    if (!bindTaskActor(task, context, runtimeProblems)) { transition(task, 'blocked', currentTime); return; }
                    candidates.push(task);
                });
                const claimMap = new Map(candidates.map((task) => [task.id, reservationClaims(task, expressionContext(index, state, timings, task, currentTime, history), runtimeProblems)]));
                const blocked = validateClaims(candidates, claimMap, state, runtimeProblems, currentTime, timings);
                const starting = candidates.filter((task) => !blocked.has(task.id));
                candidates.filter((task) => blocked.has(task.id)).forEach((task) => transition(task, 'blocked', currentTime));
                const startSnapshot = starting.length ? cloneState(state) : null;
                const startFailures = new Set();
                const startWrites = starting.flatMap((task) => {
                    const problemCount = runtimeProblems.length;
                    const writes = prepareInteractions(task, 'start', expressionContext(index, startSnapshot, timings, task, currentTime, history), runtimeProblems, false)
                        .concat(prepareInteractions(task, 'start', expressionContext(index, startSnapshot, timings, task, currentTime, history), runtimeProblems, true));
                    if (runtimeProblems.slice(problemCount).some((entry) => entry.severity === 'error')) startFailures.add(task.id);
                    return writes;
                }).filter((write) => !startFailures.has(write.task));
                const acceptedStartWrites = startWrites.filter((write) => {
                    if (!generatorKeys.has(writeKey(write))) return true;
                    reportGeneratorConflict(write, currentTime);
                    return false;
                });
                commitTaskWrites(state, acceptedStartWrites, runtimeProblems).forEach((taskId) => startFailures.add(taskId));
                recordEffects(acceptedStartWrites, startFailures, currentTime, 'start');
                starting.forEach((task) => {
                    if (startFailures.has(task.id)) {
                        transition(task, 'failed', currentTime);
                        captureProgress(task, currentTime, state);
                        return;
                    }
                    transition(task, 'active', currentTime);
                    state.active.set(task.id, shareable(clone(timings.get(task.id))));
                    const claims = claimMap.get(task.id) || [];
                    ownedReservations(state).push(...claims);
                    claims.forEach((claim) => state.usage.add(claim.resource));
                });
                interruptUntilStable(currentTime);
                synchronizeInstances(currentTime);
            }
            const historyPoint = { time: currentTime, state: cloneState(state) };
            if (history[history.length - 1]?.time === currentTime) history[history.length - 1] = historyPoint;
            else history.push(historyPoint);
            } catch (error) {
                if (error !== eventBudgetExhausted) throw error;
                replaceState(state, stateBeforeStep);
                runtimeProblems.splice(problemCountBeforeStep);
                effects.splice(effectCountBeforeStep);
                currentTime = previousTime;
                eventLimitReached = true;
            }
        }
        if (eventLimitReached) {
            runtimeProblems.push(problem('runtime.execution.event_limit', `Resolved execution exceeded the ${maxEvents} work-unit safety limit.`, '/simulation', { max_events: maxEvents, processed_work_units: eventCount, resolved_through: currentTime, requested_horizon: Number.isFinite(until) ? until : null }, 'error', ['Use a nearer horizon or explicitly raise maxEvents for a trusted long-running project.']));
        }
        // not_overlap applies only to tasks that actually ran.
        tasks.forEach((task) => (Array.isArray(task.timing) ? task.timing : []).forEach((constraint, indexValue) => {
            if (!plain(constraint) || constraint.relation !== 'not_overlap') return;
            const otherId = constraint.with && constraint.with.task; const other = index.tasks.get(otherId);
            if (!other || !['active', 'completed', 'interrupted'].includes(state.statuses.get(task.id)) || !['active', 'completed', 'interrupted'].includes(state.statuses.get(otherId))) return;
            const a = timings.get(task.id); const b = timings.get(otherId);
            const aEnd = state.taskRuntime.get(task.id)?.actual_end ?? a.end;
            const bEnd = state.taskRuntime.get(otherId)?.actual_end ?? b.end;
            if (a.start < bEnd && b.start < aEnd) runtimeProblems.push(problem('timing.not_overlap.violation', `Tasks '${task.id}' and '${otherId}' overlap.`, taskInstance(task, index, `timing/${indexValue}`), { task_id: task.id, conflicting_tasks: [otherId], time: Math.max(a.start, b.start), overlap: { start: Math.max(a.start, b.start), end: Math.min(aEnd, bEnd) } }));
        }));
        const finiteHistoryTimes = history.map((entry) => entry.time).filter(Number.isFinite);
        const resolvedThrough = eventLimitReached
            ? currentTime
            : (Number.isFinite(until) ? until : (finiteHistoryTimes.length ? Math.max(...finiteHistoryTimes) : -Infinity));
        delete index.__consumeWork;
        return { index, timings, state, problems: runtimeProblems, history, effects, initialState: { time: initialHistoryTime, state: initialState }, eventLimitReached, resolvedThrough, processedWorkUnits: eventCount, maxEvents };
    }

    function replay(documentValue, options) {
        const index = buildIndex(documentValue);
        const resolution = resolveTimingGraph(documentValue, { index });
        const until = options && Number.isFinite(options.until) ? options.until : Infinity;
        let generatorRuntime = null;
        const generatorProblems = [];
        if (typeof options?.generatorSource === 'string' && options.generatorSource.trim()) {
            try { generatorRuntime = compileGenerator(options.generatorSource); }
            catch (error) { generatorProblems.push(problem('generator.compile.failed', error.message, '/generator', {}, 'error')); }
        }
        const selectedRun = replayWithTimings(index, resolution.timings, until, resolution.problems, generatorRuntime, options);
        const finalResolution = resolveTimingGraph(documentValue, { index, statuses: selectedRun.state.statuses, taskRuntime: selectedRun.state.taskRuntime });
        const authoritativeTimings = new Map(finalResolution.timings);
        const horizonDeferredTasks = new Set();
        if (Number.isFinite(until)) {
            resolution.timings.forEach((initialTiming, taskId) => {
                if (selectedRun.state.statuses.get(taskId) !== 'pending' || !initialTiming?.resolved || initialTiming.start <= until) return;
                authoritativeTimings.set(taskId, clone(initialTiming));
                horizonDeferredTasks.add(taskId);
            });
        }
        selectedRun.timings = authoritativeTimings;
        const finalProblems = finalResolution.problems.filter((entry) => !(
            horizonDeferredTasks.has(entry.context?.task_id)
            && ['timing.resolution.dependency_unresolved', 'timing.resolution.any_unsatisfied', 'timing.resolution.reference_unresolved'].includes(entry.metric_id)
        ));
        // A task whose derived start became known only after that start had
        // passed can never run. Say so instead of leaving it silently pending.
        const missedStartProblems = [];
        if (!selectedRun.eventLimitReached) {
            const taskOrder = [...index.tasks.keys()];
            authoritativeTimings.forEach((timing, taskId) => {
                if (selectedRun.state.statuses.get(taskId) !== 'pending' || horizonDeferredTasks.has(taskId)) return;
                if (!timing?.resolved || timing.explicit || !Number.isFinite(timing.start) || timing.start >= selectedRun.resolvedThrough) return;
                missedStartProblems.push(problem(
                    'timing.resolution.start_in_past',
                    `Task '${taskId}' resolves to start at minute ${timing.start}, but its timing anchor was known only after that time, so the task never started.`,
                    `${index.tasksBase}/${taskOrder.indexOf(taskId)}/timing`,
                    { task_id: taskId, resolved_start: timing.start },
                    'error',
                    ['Anchor the task to a time that is known before it must start (for example a larger offset), use depends_on, or give it an explicit start.']
                ));
            });
        }
        const sourceProblems = [...index.problems, ...validateStatic(index)];
        const runtimeProblems = [...sourceProblems, ...generatorProblems, ...finalProblems, ...missedStartProblems, ...selectedRun.problems];
        // Several clashes over one resource read the same, so they stay one
        // Problem. Its context then lists every clash.
        const seenProblems = new Map();
        const clashOf = ({ context }) => ({ task_id: context.task_id, conflicting_tasks: context.conflicting_tasks, time: context.time, ...(context.overlap ? { overlap: context.overlap } : {}) });
        const uniqueProblems = runtimeProblems.filter((entry) => {
            const key = `${entry.metric_id}|${entry.instance}|${entry.detail}`;
            const first = seenProblems.get(key);
            if (!first) { seenProblems.set(key, entry); return true; }
            if (first.context?.conflicting_tasks && entry.context?.conflicting_tasks) {
                first.context.clashes = first.context.clashes || [clashOf(first)];
                first.context.clashes.push(clashOf(entry));
            }
            return false;
        });
        return {
            index,
            timings: authoritativeTimings,
            state: selectedRun.state,
            problems: uniqueProblems,
            sourceProblems,
            history: selectedRun.history,
            effects: selectedRun.effects,
            initialState: selectedRun.initialState,
            seed: options?.seed ?? 1,
            horizon: Number.isFinite(until) ? until : null,
            requestedHorizon: Number.isFinite(until) ? until : null,
            resolvedThrough: selectedRun.resolvedThrough,
            complete: !selectedRun.eventLimitReached,
            maxEvents: selectedRun.maxEvents,
            processedWorkUnits: selectedRun.processedWorkUnits
        };
    }

    function serialiseState(run) {
        const now = run.history.length ? run.history[run.history.length - 1].time : Infinity;
        const collectionSnapshot = {};
        const collectionBoundaries = {};
        Object.keys(run.index.sim.collections || {}).forEach((collectionId) => {
            const evaluated = collectionMembers(collectionId, expressionContext(run.index, run.state, run.timings, null, now, run.history, `/simulation/collections/${ptrEscape(collectionId)}`));
            collectionSnapshot[collectionId] = evaluated.ok ? evaluated.members.map((member) => member.id) : [];
            const definition = collectionDefinition(run.index, collectionId);
            const cutoff = definition?.open === true ? parseTaskStart(definition.closes_at) : null;
            collectionBoundaries[collectionId] = cutoff?.ok ? { open: now < cutoff.startMinutes, closes_at: cutoff.startMinutes } : { open: false };
        });
        const taskInstances = [...run.state.taskRuntime.entries()].flatMap(([taskId, record]) => {
            if (!record?.definition_id) return [];
            const task = run.index.tasks.get(taskId);
            if (!task?.__runtime_instance) return [];
            return [{
                id: task.id,
                definition_id: record.definition_id,
                correlation_id: record.correlation_id,
                correlation_collection: record.correlation_collection,
                instantiated_at: record.instantiated_at,
                selected_actor_id: record.selected_actor_id,
                status: run.state.statuses.get(task.id),
                timing: clone(run.timings.get(task.id)),
                assignment_history: clone(record.assignment_history || [])
            }];
        });
        return {
            objects: Object.fromEntries([...run.state.objects].map(([id, value]) => [id, clone(value)])),
            locations: Object.fromEntries([...run.state.locations].map(([id, value]) => [id, clone(value)])),
            task_statuses: Object.fromEntries(run.state.statuses),
            task_runtime: Object.fromEntries([...run.state.taskRuntime].map(([id, value]) => [id, clone(value)])),
            active_tasks: Object.fromEntries([...run.state.active].map(([id, value]) => [id, clone(value)])),
            reservations: clone(run.state.reservations),
            collections: collectionSnapshot,
            collection_boundaries: collectionBoundaries,
            work_definitions: clone(run.index.sim.process?.work_definitions || []),
            task_instances: taskInstances,
            usage: [...(run.state.usage || [])].sort(),
            problems: run.problems
        };
    }

    function snapshotAt(documentValue, time) {
        const parsed = typeof time === 'number' ? time : parseTaskStart(time);
        const valid = typeof parsed === 'number' ? Number.isFinite(parsed) : Boolean(parsed?.ok && Number.isFinite(parsed.startMinutes));
        const until = valid ? (typeof parsed === 'number' ? parsed : parsed.startMinutes) : 0;
        const run = replay(documentValue, { until });
        if (!valid) run.problems.push(problem('snapshot.time.invalid', 'Snapshot time must be a finite minute value or a valid WorkSpec task start.', '/snapshot/time', { value: time }, 'error', ['Use minutes such as 540, HH:MM such as "09:00", or a strict ISO date-time.']));
        return serialiseState(run);
    }

    function resolveTimings(documentValue) {
        const run = replay(documentValue);
        return { index: run.index, timings: run.timings, problems: run.problems.filter((entry) => /^(timing|temporal\.scheduling|dependency)\./.test(entry.metric_id)) };
    }

    function validate(documentValue) { const run = replay(documentValue); return { valid: run.problems.every((entry) => entry.severity !== 'error'), problems: run.problems, state: serialiseState(run), timings: run.timings }; }

    const CHANGES_HANDLER_METHODS = new Set(['onStart', 'onComplete']);
    const CHANGES_HELPERS = new Set(['set', 'change', 'move', 'create', 'remove']);

    function tokenizeChanges(source) {
        const tokens = [];
        let index = 0;
        while (index < source.length) {
            const start = index;
            const character = source[index];
            if (/\s/.test(character)) { index += 1; continue; }
            if (character === '/' && source[index + 1] === '/') {
                index += 2;
                while (index < source.length && source[index] !== '\n') index += 1;
                continue;
            }
            if (character === '/' && source[index + 1] === '*') {
                index += 2;
                while (index < source.length && !(source[index] === '*' && source[index + 1] === '/')) index += 1;
                index = Math.min(source.length, index + 2);
                continue;
            }
            if (character === '"' || character === "'") {
                const quote = character;
                index += 1;
                let value = '';
                let closed = false;
                while (index < source.length) {
                    if (source[index] === '\\') {
                        if (index + 1 < source.length) value += source[index + 1];
                        index += 2;
                    } else if (source[index] === quote) {
                        index += 1;
                        closed = true;
                        break;
                    } else {
                        value += source[index];
                        index += 1;
                    }
                }
                tokens.push({ type: closed ? 'string' : 'invalid-string', value, start, end: index });
                continue;
            }
            if (character === '`') {
                index += 1;
                while (index < source.length) {
                    if (source[index] === '\\') index += 2;
                    else if (source[index] === '`') { index += 1; break; }
                    else index += 1;
                }
                tokens.push({ type: 'template', value: source.slice(start, index), start, end: index });
                continue;
            }
            if (/[A-Za-z_$]/.test(character)) {
                index += 1;
                while (index < source.length && /[A-Za-z0-9_$]/.test(source[index])) index += 1;
                tokens.push({ type: 'identifier', value: source.slice(start, index), start, end: index });
                continue;
            }
            if (character === '=' && source[index + 1] === '>') {
                tokens.push({ type: 'punctuator', value: '=>', start, end: index + 2 });
                index += 2;
                continue;
            }
            tokens.push({ type: 'punctuator', value: character, start, end: index + 1 });
            index += 1;
        }
        return tokens;
    }

    function matchingToken(tokens, startIndex, open, close) {
        if (tokens[startIndex]?.value !== open) return -1;
        let depth = 0;
        for (let index = startIndex; index < tokens.length; index += 1) {
            if (tokens[index].value === open) depth += 1;
            if (tokens[index].value === close) {
                depth -= 1;
                if (depth === 0) return index;
            }
        }
        return -1;
    }

    function sourceLocation(source, offset) {
        const before = source.slice(0, offset);
        const lines = before.split('\n');
        return { offset, line: lines.length, column: lines[lines.length - 1].length + 1 };
    }

    function analyzeChanges(changesSource, options) {
        const source = typeof changesSource === 'string' ? changesSource : '';
        const tokens = tokenizeChanges(source);
        const taskIds = options?.taskIds ? new Set(options.taskIds) : null;
        const taskReferences = [];
        const handlers = [];
        const targetReferences = [];
        const diagnostics = [];
        const aliases = new Map();
        const seenHandlers = new Set();

        const addTaskReference = (taskId, token, form) => {
            const reference = { taskId, form, ...sourceLocation(source, token.start), endOffset: token.end };
            taskReferences.push(reference);
            if (taskIds && !taskIds.has(taskId)) diagnostics.push({
                code: 'changes.task.unknown', severity: 'error',
                message: `Changes refers to task '${taskId}', but Starting State has no task with that ID.`,
                taskId, ...sourceLocation(source, token.start), endOffset: token.end
            });
            return reference;
        };
        const scanHandlerTargets = (openIndex, closeIndex, handler) => {
            for (let index = openIndex + 1; index < closeIndex; index += 1) {
                if (!CHANGES_HELPERS.has(tokens[index]?.value) || tokens[index + 1]?.value !== '(') continue;
                const argument = tokens[index + 2];
                if (argument?.type !== 'string') continue;
                targetReferences.push({ targetId: argument.value, helper: tokens[index].value, taskId: handler.taskId, phase: handler.phase, ...sourceLocation(source, argument.start), endOffset: argument.end });
            }
        };
        const addHandler = (taskId, methodToken, form) => {
            const key = `${taskId}:${methodToken.start}`;
            if (seenHandlers.has(key)) return;
            seenHandlers.add(key);
            const phase = methodToken.value === 'onStart' ? 'start' : 'completion';
            const handler = { taskId, phase, method: methodToken.value, form, ...sourceLocation(source, methodToken.start), endOffset: methodToken.end };
            handlers.push(handler);
            const openIndex = tokens.indexOf(methodToken) + 1;
            const closeIndex = matchingToken(tokens, openIndex, '(', ')');
            if (closeIndex !== -1) scanHandlerTargets(openIndex, closeIndex, handler);
        };

        for (let index = 0; index < tokens.length; index += 1) {
            if (tokens[index]?.value !== 'WorkSpec' || tokens[index + 1]?.value !== '.' || tokens[index + 2]?.value !== 'task' || tokens[index + 3]?.value !== '(') continue;
            const argument = tokens[index + 4];
            const closeIndex = matchingToken(tokens, index + 3, '(', ')');
            if (argument?.type !== 'string') {
                diagnostics.push({ code: 'changes.task.dynamic', severity: 'info', message: 'Dynamic WorkSpec.task(...) references are resolved only at runtime.', ...sourceLocation(source, argument?.start ?? tokens[index + 2].end), endOffset: argument?.end ?? tokens[index + 2].end });
                continue;
            }
            let form = 'chained';
            const previous = tokens[index - 1];
            const previousPrevious = tokens[index - 2];
            if (previous?.value === '=' && previousPrevious?.type === 'identifier') {
                form = 'stored';
                aliases.set(previousPrevious.value, { taskId: argument.value, tokenIndex: index });
            }
            const reference = addTaskReference(argument.value, argument, form);
            if (closeIndex !== -1 && tokens[closeIndex + 1]?.value === '.' && CHANGES_HANDLER_METHODS.has(tokens[closeIndex + 2]?.value)) {
                addHandler(argument.value, tokens[closeIndex + 2], 'chained');
            }
            if (tokens[index + 5]?.value === ',') {
                form = 'grouped';
                reference.form = form;
                let parameter = null;
                let bodyOpen = -1;
                if (tokens[index + 6]?.type === 'identifier' && tokens[index + 7]?.value === '=>') {
                    parameter = tokens[index + 6].value;
                    bodyOpen = index + 8;
                } else if (tokens[index + 6]?.value === '(' && tokens[index + 7]?.type === 'identifier' && tokens[index + 8]?.value === ')' && tokens[index + 9]?.value === '=>') {
                    parameter = tokens[index + 7].value;
                    bodyOpen = index + 10;
                } else if (tokens[index + 6]?.value === 'function' && tokens[index + 7]?.value === '(' && tokens[index + 8]?.type === 'identifier') {
                    parameter = tokens[index + 8].value;
                    bodyOpen = tokens.findIndex((token, tokenIndex) => tokenIndex > index + 8 && token.value === '{');
                }
                if (parameter && bodyOpen !== -1) {
                    const braced = tokens[bodyOpen]?.value === '{';
                    const bodyClose = braced ? matchingToken(tokens, bodyOpen, '{', '}') : closeIndex;
                    for (let cursor = bodyOpen + (braced ? 1 : 0); cursor < bodyClose; cursor += 1) {
                        if (tokens[cursor]?.value === parameter && tokens[cursor + 1]?.value === '.' && CHANGES_HANDLER_METHODS.has(tokens[cursor + 2]?.value)) addHandler(argument.value, tokens[cursor + 2], 'grouped');
                    }
                }
            }
        }
        for (let index = 0; index < tokens.length - 2; index += 1) {
            const alias = aliases.get(tokens[index]?.value);
            if (!alias || tokens[index + 1]?.value !== '.' || !CHANGES_HANDLER_METHODS.has(tokens[index + 2]?.value)) continue;
            const reassigned = tokens.slice(alias.tokenIndex + 1, index).some((token, offset, candidates) => token.value === tokens[index].value && candidates[offset + 1]?.value === '=');
            if (reassigned) {
                diagnostics.push({ code: 'changes.task.alias_dynamic', severity: 'info', message: `Task handle '${tokens[index].value}' was reassigned; Studio leaves this handler to runtime resolution.`, ...sourceLocation(source, tokens[index].start), endOffset: tokens[index].end });
                continue;
            }
            addHandler(alias.taskId, tokens[index + 2], 'stored');
        }
        handlers.sort((left, right) => left.offset - right.offset);
        targetReferences.sort((left, right) => left.offset - right.offset);
        diagnostics.sort((left, right) => left.offset - right.offset);
        return { taskReferences, handlers, targetReferences, diagnostics };
    }

    function compileChanges(changesSource) {
        const effects = new Map();
        const taskHandles = new Map();
        let activeContext = null;
        const add = (taskId, phase, effect) => {
            if (typeof taskId !== 'string' || !taskId) throw new TypeError('Changes task IDs must be non-empty strings.');
            const key = `${taskId}:${phase}`;
            effects.set(key, [...(effects.get(key) || []), effect]);
        };
        const capture = (taskId, phase, callback) => {
            if (typeof callback !== 'function') throw new TypeError('A WorkSpec Changes task handler must be a function.');
            const at = phase === 'start' ? { at: 'start' } : {};
            const context = Object.freeze({
                taskId,
                phase,
                set(targetId, property, value, options) { add(taskId, phase, { target_id: targetId, property_changes: { [property]: { set: clone(value) } }, ...at, ...(options?.temporary ? { temporary: true } : {}) }); },
                change(targetId, property, amount, options) { add(taskId, phase, { target_id: targetId, property_changes: { [property]: { delta: amount } }, ...at, ...(options?.temporary ? { temporary: true } : {}) }); },
                move(targetId, locationId, options) { this.set(targetId, 'location', locationId, options); },
                create(object) { add(taskId, phase, { action: 'create', object: clone(object), ...at }); },
                remove(targetId) { add(taskId, phase, { action: 'delete', target_id: targetId, ...at }); }
            });
            const previousContext = activeContext;
            activeContext = context;
            try { callback(context); }
            finally { activeContext = previousContext; }
        };
        const ambient = (name) => (...args) => {
            if (!activeContext) throw new Error(`WorkSpec Changes helper '${name}' can only be used inside a task handler.`);
            return activeContext[name](...args);
        };
        const task = (taskId, configure) => {
            if (typeof taskId !== 'string' || !taskId) throw new TypeError('Changes task IDs must be non-empty strings.');
            let handle = taskHandles.get(taskId);
            if (!handle) {
                handle = Object.freeze({
                    onStart(callback) { capture(taskId, 'start', callback); return handle; },
                    onComplete(callback) { capture(taskId, 'completion', callback); return handle; }
                });
                taskHandles.set(taskId, handle);
            }
            if (configure !== undefined) {
                if (typeof configure !== 'function') throw new TypeError('WorkSpec.task(id, callback) requires a function callback.');
                configure(handle);
            }
            return handle;
        };
        if (typeof changesSource === 'string' && changesSource.trim()) {
            const names = [...CHANGES_HELPERS];
            const helpers = names.map(ambient);
            Function('WorkSpec', ...names, `'use strict';\n${changesSource}`)(Object.freeze({ task }), ...helpers);
        }
        return effects;
    }

    function applyChanges(documentValue, changesSource) {
        const documentCopy = clone(documentValue);
        const tasks = simOf(documentCopy)?.process?.tasks;
        if (!Array.isArray(tasks)) return documentCopy;
        const effects = compileChanges(changesSource);
        tasks.forEach((task) => {
            const interactions = [...(effects.get(`${task.id}:start`) || []), ...(effects.get(`${task.id}:completion`) || [])];
            if (interactions.length) task.interactions = [...(Array.isArray(task.interactions) ? task.interactions : []), ...interactions];
        });
        return documentCopy;
    }

    function seededRandom(seed) {
        let value = 2166136261;
        for (const character of String(seed ?? 'workspec')) {
            value ^= character.charCodeAt(0);
            value = Math.imul(value, 16777619);
        }
        return function random() {
            value += 0x6D2B79F5;
            let next = value;
            next = Math.imul(next ^ (next >>> 15), next | 1);
            next ^= next + Math.imul(next ^ (next >>> 7), next | 61);
            return ((next ^ (next >>> 14)) >>> 0) / 4294967296;
        };
    }

    function compileGenerator(generatorSource) {
        const lifecycle = { onStart: [], onUpdate: [] };
        const register = (name) => (callback) => {
            if (typeof callback !== 'function') throw new TypeError(`Generator ${name} requires a function.`);
            lifecycle[name].push(callback);
        };
        const WorkSpec = Object.freeze({
            onStart: register('onStart'),
            onUpdate: register('onUpdate'),
            generator(definition) {
                if (!plain(definition)) throw new TypeError('WorkSpec.generator(...) requires an object.');
                if (definition.onStart !== undefined) register('onStart')(definition.onStart);
                if (definition.onUpdate !== undefined) register('onUpdate')(definition.onUpdate);
            }
        });
        if (typeof generatorSource === 'string' && generatorSource.trim()) {
            Function('WorkSpec', `'use strict';\n${generatorSource}`)(WorkSpec);
        }
        return lifecycle;
    }

    function historyStateAt(history, time) {
        let selected = history[0]?.state;
        for (const entry of history) {
            if (entry.time > time) break;
            selected = entry.state;
        }
        return selected ? cloneState(selected) : null;
    }

    function changedObjectProperties(before, after) {
        const keys = new Set();
        const ids = new Set([...(before?.objects?.keys?.() || []), ...(after?.objects?.keys?.() || [])]);
        ids.forEach((id) => {
            const left = before?.objects?.get(id); const right = after?.objects?.get(id);
            if (!left || !right) { keys.add(`${id}\u0000$lifecycle`); return; }
            // Both states share an object that neither has changed.
            if (left === right) return;
            if (left.location !== right.location) keys.add(`${id}\u0000location`);
            if (left.emoji !== right.emoji) keys.add(`${id}\u0000emoji`);
            const names = new Set([...Object.keys(left.properties || {}), ...Object.keys(right.properties || {})]);
            names.forEach((name) => {
                if (JSON.stringify(left.properties?.[name]) !== JSON.stringify(right.properties?.[name])) keys.add(`${id}\u0000${name}`);
            });
        });
        return keys;
    }

    function runProject(documentValue, changesSource, generatorSource, options) {
        // A Changes source that does not compile (or whose registration code
        // throws) is reported as a Problem, as a Generator compile error is,
        // and the project runs without its Changes.
        let changedDocument;
        let changesCompileProblem = null;
        try {
            changedDocument = applyChanges(documentValue, changesSource);
        } catch (error) {
            changedDocument = clone(documentValue);
            changesCompileProblem = problem('changes.compile.failed', `Changes could not be loaded: ${error && error.message ? error.message : String(error)}`, '/changes', {}, 'error', ['Fix the error in changes.workspec.js. The run shown ignores all Changes until it loads.']);
        }
        const run = replay(changedDocument, { ...(options || {}), generatorSource: generatorSource || '' });
        if (changesCompileProblem) run.problems.unshift(changesCompileProblem);
        const taskIds = (simOf(documentValue)?.process?.tasks || []).map(task => task?.id).filter(Boolean);
        const changesAnalysis = analyzeChanges(changesSource, { taskIds });
        changesAnalysis.diagnostics.filter(diagnostic => diagnostic.severity === 'error').forEach((diagnostic) => {
            run.problems.push(problem(diagnostic.code, diagnostic.message, `/changes:${diagnostic.line}:${diagnostic.column}`, { task_id: diagnostic.taskId }));
        });
        run.changesAnalysis = changesAnalysis;
        run.startingState = documentValue;
        run.changes = changesSource || '';
        run.generator = generatorSource || '';
        return run;
    }

    function snapshotProjectAt(documentValue, changesSource, generatorSource, time, options) {
        const parsed = typeof time === 'number' ? time : parseTaskStart(time);
        const valid = typeof parsed === 'number' ? Number.isFinite(parsed) : Boolean(parsed?.ok && Number.isFinite(parsed.startMinutes));
        const until = valid ? (typeof parsed === 'number' ? parsed : parsed.startMinutes) : 0;
        const run = runProject(documentValue, changesSource, generatorSource, { ...(options || {}), until });
        if (!valid) run.problems.push(problem('snapshot.time.invalid', 'Snapshot time must be a finite minute value or a valid WorkSpec task start.', '/snapshot/time', { value: time }, 'error', ['Use minutes such as 540, HH:MM such as "09:00", or a strict ISO date-time.']));
        return snapshotRunAt(run, until);
    }

    function deepFreeze(value) {
        if (!value || typeof value !== 'object' || Object.isFrozen(value)) return value;
        Object.freeze(value);
        Object.values(value).forEach(deepFreeze);
        return value;
    }

    function constraintTimeMinutes(value) {
        if (typeof value === 'number') return Number.isFinite(value) ? value : null;
        const parsed = parseTaskStart(value);
        return parsed.ok && Number.isFinite(parsed.startMinutes) ? parsed.startMinutes : null;
    }

    function snapshotRunAt(run, time) {
        if (!run || !Array.isArray(run.history) || !run.index) throw new TypeError('snapshotRunAt requires an authoritative run.');
        const minutes = constraintTimeMinutes(time);
        if (minutes === null) throw new TypeError('Snapshot time must be finite minutes or a valid WorkSpec task start.');
        const finiteTimes = run.history.map((entry) => entry.time).filter(Number.isFinite);
        const resolvedThrough = typeof run.resolvedThrough === 'number'
            ? run.resolvedThrough
            : (finiteTimes.length ? Math.max(...finiteTimes) : -Infinity);
        if (minutes > resolvedThrough) throw new RangeError(`Authoritative run is resolved only through ${resolvedThrough}; cannot inspect ${minutes}.`);
        // Before the first recorded event the state is the pristine Starting State.
        const beforeFirstEvent = run.initialState && run.history.length && minutes < run.history[0].time;
        const state = beforeFirstEvent ? cloneState(run.initialState.state) : historyStateAt(run.history, minutes);
        if (!state) throw new RangeError(`Authoritative run has no state at ${minutes}.`);
        // Earlier states are only read here, and serialiseState copies every
        // value it returns, so share them. Cloning each one made a Constraint
        // that scans the whole run quadratic.
        const history = run.history.filter((entry) => entry.time <= minutes);
        return serialiseState({ ...run, state, history });
    }

    // The effects that gave a property the value it has at a time: the last one
    // that set it, and every amount added to it after that at the same time.
    // Without a property, everything that happened to the object at that time.
    // The run's own log answers this, so it is never inferred from timing.
    function causesOf(run, objectId, property, time) {
        // With no time, the end of the run. Infinity would never equal the
        // time of an effect, so a call without a property would find nothing.
        const end = typeof run?.resolvedThrough === 'number' && Number.isFinite(run.resolvedThrough)
            ? run.resolvedThrough
            : Infinity;
        const at = constraintTimeMinutes(time) ?? end;
        const causes = [];
        const log = run?.effects || [];
        for (let index = log.length - 1; index >= 0; index -= 1) {
            const effect = log[index];
            if (effect.time > at || effect.object_id !== objectId) continue;
            if (property === undefined || property === null) {
                if (effect.time === at) causes.unshift(effect);
                continue;
            }
            const whole = effect.property === undefined;
            if (!whole && effect.property !== property) continue;
            if (causes.length && effect.time !== causes[0].time) break;
            causes.unshift(effect);
            if (whole || !['delta', 'multiply', 'append', 'remove'].includes(effect.operation)) break;
        }
        return causes.map(clone);
    }

    function compileConstraints(source) {
        if (typeof source !== 'string' || !source.trim()) return [];
        const registered = [];
        const moduleValue = { exports: {} };
        const WorkSpec = Object.freeze({
            constraint(id, check) {
                if (typeof id !== 'string' || !id.trim()) throw new TypeError('Constraint id must be a non-empty string.');
                if (typeof check !== 'function') throw new TypeError(`Constraint '${id}' must be a function.`);
                registered.push({ id: id.trim(), check });
            }
        });
        const evaluate = new Function('WorkSpec', 'module', 'exports', `"use strict";\n${source}\n`); // eslint-disable-line no-new-func
        evaluate(WorkSpec, moduleValue, moduleValue.exports);

        const exported = moduleValue.exports && moduleValue.exports.default
            ? moduleValue.exports.default
            : moduleValue.exports;
        const add = (candidate, id) => {
            if (typeof candidate === 'function') {
                registered.push({ id: String(id || candidate.constraint_id || candidate.constraintId || candidate.name || '').trim(), check: candidate });
            } else if (plain(candidate) && typeof (candidate.check || candidate.run) === 'function') {
                registered.push({ id: String(candidate.id || candidate.constraint_id || id || '').trim(), check: candidate.check || candidate.run });
            }
        };
        if (typeof exported === 'function' || Array.isArray(exported)) {
            (Array.isArray(exported) ? exported : [exported]).forEach((candidate) => add(candidate));
        } else if (plain(exported)) {
            if (Array.isArray(exported.constraints)) exported.constraints.forEach((candidate) => add(candidate));
            else Object.entries(exported).forEach(([id, candidate]) => add(candidate, id));
        }
        return registered.map((entry, index) => ({ ...entry, id: entry.id || `runtime.constraint.${index + 1}` }));
    }

    function normalizeViolation(value, fallbackId, fallbackTime) {
        if (value === null || value === undefined || value === false || value === true) return null;
        const input = plain(value) ? value : { message: String(value) };
        const constraintId = String(input.constraint_id || input.constraintId || fallbackId || 'runtime.constraint').trim();
        const severity = ['error', 'warning', 'info'].includes(input.severity) ? input.severity : 'error';
        const time = constraintTimeMinutes(input.time) ?? fallbackTime;
        const objects = (Array.isArray(input.objects) ? input.objects : input.object ? [input.object] : [])
            .filter((id) => typeof id === 'string' && id.trim()).map((id) => id.trim());
        const violation = {
            constraint_id: constraintId,
            severity,
            time,
            objects,
            message: String(input.message || input.detail || `Runtime constraint '${constraintId}' was violated.`)
        };
        if (typeof input.property === 'string' && input.property) violation.property = input.property;
        if (own(input, 'observed')) violation.observed = clone(input.observed);
        if (own(input, 'expected')) violation.expected = clone(input.expected);
        return violation;
    }

    function normalizeViolations(value, fallbackId, fallbackTime) {
        if (plain(value) && Array.isArray(value.violations)) value = value.violations;
        const entries = Array.isArray(value) ? value : [value];
        return entries.map((entry) => normalizeViolation(entry, fallbackId, fallbackTime)).filter(Boolean);
    }

    function runConstraintsOnResult(run, constraintSource, options) {
        if (!run || !Array.isArray(run.history) || !run.index) throw new TypeError('runConstraintsOnResult requires an authoritative run.');
        const requestedTime = constraintTimeMinutes(options?.time);
        const finiteTimes = run.history.map((entry) => entry.time).filter(Number.isFinite);
        const configuredStart = parseTaskStart((run.index.sim.config || {}).start_time);
        const resolvedThrough = typeof run.resolvedThrough === 'number'
            ? run.resolvedThrough
            : (finiteTimes.length ? Math.max(...finiteTimes) : configuredStart.ok ? configuredStart.startMinutes : -Infinity);
        const time = requestedTime ?? resolvedThrough;
        const problems = [...run.problems];
        let constraints;
        try {
            constraints = compileConstraints(constraintSource);
        } catch (error) {
            problems.push(problem('constraint.compile.failed', error.message, '/constraints', {}, 'error'));
            return { time, violations: [], problems };
        }
        if (time > resolvedThrough) {
            problems.push(problem(
                'runtime.execution.unresolved_time',
                `Constraints requested minute ${time}, but the authoritative run resolved only through ${resolvedThrough}.`,
                '/constraints',
                { requested_time: time, resolved_through: resolvedThrough },
                'error',
                ['Use a time at or before resolved_through, or raise maxEvents for a trusted project.']
            ));
            return { time, violations: [], problems };
        }

        const snapshots = new Map();
        const snapshotFor = (queryTime) => {
            const minutes = constraintTimeMinutes(queryTime);
            if (minutes === null) throw new TypeError('Constraint query time must be finite minutes or a valid WorkSpec task start.');
            if (!snapshots.has(minutes)) {
                const snapshot = snapshotRunAt(run, minutes);
                const { problems: _snapshotProblems, ...observable } = snapshot;
                snapshots.set(minutes, deepFreeze(observable));
            }
            return snapshots.get(minutes);
        };
        const read = (queryTime, targetId, property) => {
            const state = snapshotFor(queryTime);
            const entity = state.objects[targetId] || state.locations[targetId];
            if (!entity) return undefined;
            const value = own(entity, property) ? entity[property] : entity.properties?.[property];
            return deepFreeze(clone(value));
        };
        const queryTimes = deepFreeze([...new Set(finiteTimes.filter((entry) => entry <= resolvedThrough).concat([time]))].sort((left, right) => left - right));
        const context = deepFreeze({
            time,
            state: () => snapshotFor(time),
            stateAt: (queryTime) => snapshotFor(queryTime),
            get: (targetId, property) => read(time, targetId, property),
            getAt: (queryTime, targetId, property) => read(queryTime, targetId, property),
            times: () => queryTimes
        });
        const violations = [];
        constraints.forEach((constraint) => {
            try {
                const resultValue = constraint.check(context);
                if (resultValue && typeof resultValue.then === 'function') throw new TypeError('Async runtime constraints are not supported.');
                violations.push(...normalizeViolations(resultValue, constraint.id, time));
            } catch (error) {
                problems.push(problem('constraint.execution.failed', error.message, `/constraints/${ptrEscape(constraint.id)}`, { constraint_id: constraint.id, time }, 'error'));
            }
        });
        return { time, violations, problems };
    }

    function runConstraints(documentValue, changesSource, generatorSource, constraintSource, options) {
        const runtimeOptions = { seed: options?.seed ?? 1 };
        const requestedTime = constraintTimeMinutes(options?.time);
        if (requestedTime !== null) runtimeOptions.until = requestedTime;
        const run = runProject(documentValue, changesSource, generatorSource, runtimeOptions);
        return runConstraintsOnResult(run, constraintSource, requestedTime === null ? {} : { time: requestedTime });
    }

    return { parseDurationToMinutes, parseTaskStart, parseOffset, formatCompactReference, normalizeValueExpression, isValueReference, evaluateValue, evaluateCondition, buildIndex, resolveTimings, replay, serialiseState, snapshotAt, validate, validateSource, analyzeChanges, compileChanges, compileGenerator, applyChanges, runProject, snapshotRunAt, snapshotProjectAt, runConstraintsOnResult, runConstraints, causesOf, seededRandom, OBJECT_FIELDS: [...OBJECT_FIELDS], TASK_FIELDS: [...TASK_FIELDS], LOCATION_FIELDS: [...LOCATION_FIELDS] };
}));
