// WorkSpec 2 Validator (RFC 7807 Problem Details)
// Universal Automation Wiki
//
// Single-source validator intended to run in both:
// - Browser (UAW Playground) via `window.WorkSpecValidator`
// - Node.js (CLI / npm package) via `require()`
//
// NOTE: This validator is intentionally dependency-free.

(function() {
    'use strict';

    const WORKSPEC_NAMESPACE = 'https://universalautomation.wiki/workspec';
    const SUPPORTED_SCHEMA_VERSIONS = Object.freeze(['2.0', '2.1', '2.2']);

    const BUILTIN_TYPES = Object.freeze([
        'actor',
        'equipment',
        'resource',
        'product',
        'service',
        'display',
        'screen_element',
        'digital_object'
    ]);

    const DISALLOWED_TYPE_ALIASES = Object.freeze({
        material: 'resource',
        ingredient: 'resource',
        tool: 'equipment'
    });

    const RESERVED_TYPE_NAMES = Object.freeze([
        'timeline_actors',
        'any',
        'unknown'
    ]);

    const PLAIN_ID_RE = /^[a-z][a-z0-9_]{0,249}$/;
    const OBJECT_ID_RE = /^[a-z][a-z0-9_]*:[a-z][a-z0-9_]{0,249}$/;
    const TIME_HHMM_RE = /^([01][0-9]|2[0-3]):[0-5][0-9]$/;
    const TIME_HHMMSS_RE = /^([01][0-9]|2[0-3]):[0-5][0-9]:[0-5][0-9]$/;
    const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
    const ISO_DATE_TIME_RE = /^(\d{4})-(\d{2})-(\d{2})T([01]\d|2[0-3]):([0-5]\d):([0-5]\d)(?:\.\d+)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/;
    // At least one component must be non-zero; leading zero components (PT0H30M) are fine.
    const ISO_DURATION_RE = /^P(?=.*[1-9])(?:\d+Y)?(?:\d+M)?(?:\d+D)?(?:T(?:\d+H)?(?:\d+M)?(?:\d+S)?)?$/i;
    const SHORTHAND_DURATION_RE = /^([0-9]+(?:\.[0-9]+)?)([smhdwWM])$/;

    // Render any JSON value for a message without throwing on odd shapes
    // such as { "toString": 0 }.
    function describeValue(value) {
        try {
            const text = typeof value === 'string' ? `'${value}'` : JSON.stringify(value);
            const shown = text === undefined ? String(typeof value) : text;
            return shown.length > 120 ? `${shown.slice(0, 117)}...` : shown;
        } catch (_error) {
            return `a ${Array.isArray(value) ? 'list' : typeof value}`;
        }
    }

    function isPlainObject(value) {
        return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
    }

    function ensureString(value) {
        return (typeof value === 'string') ? value : '';
    }

    function safeTrim(value) {
        return ensureString(value).trim();
    }

    function isValidCalendarDate(year, month, day) {
        if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return false;
        if (month < 1 || month > 12 || day < 1) return false;
        return day <= new Date(Date.UTC(year, month, 0)).getUTCDate();
    }

    function parseStrictIsoDate(value) {
        if (typeof value !== 'string') return null;
        const match = value.trim().match(ISO_DATE_RE);
        if (!match || !isValidCalendarDate(Number(match[1]), Number(match[2]), Number(match[3]))) return null;
        return new Date(`${value.trim()}T00:00:00Z`);
    }

    function parseStrictIsoDateTime(value) {
        if (typeof value !== 'string') return null;
        const trimmed = value.trim();
        const match = trimmed.match(ISO_DATE_TIME_RE);
        if (!match || !isValidCalendarDate(Number(match[1]), Number(match[2]), Number(match[3]))) return null;
        const millis = Date.parse(trimmed);
        return Number.isFinite(millis) ? new Date(millis) : null;
    }

    function isValidDateExpressionString(value) {
        if (typeof value !== 'string') return false;
        const trimmed = value.trim();
        if (parseStrictIsoDate(trimmed)) return true;
        return /^date\.(?:today|start)(?:\s*[+-]\s*\d+)?$/.test(trimmed);
    }

    function isValidTimezone(value) {
        if (typeof value !== 'string' || !value.trim()) return false;
        try {
            new Intl.DateTimeFormat('en-US', { timeZone: value.trim() }).format();
            return true;
        } catch (_error) {
            return false;
        }
    }

    function toJsonPointer(parts) {
        if (!Array.isArray(parts)) return '';
        return parts
            .map((part) => String(part).replace(/~/g, '~0').replace(/\//g, '~1'))
            .join('/')
            .replace(/^/, '/');
    }

    function buildProblem(metricId, severity, title, detail, instance, context, suggestions, docUri) {
        const safeMetricId = safeTrim(metricId) || 'system.error';
        const safeSeverity = (severity === 'warning' || severity === 'info') ? severity : 'error';
        const safeTitle = safeTrim(title) || safeMetricId;
        const safeDetail = safeTrim(detail) || safeTitle;
        const safeInstance = safeTrim(instance) || '/';
        const safeContext = isPlainObject(context) ? context : {};
        const safeSuggestions = Array.isArray(suggestions)
            ? suggestions.filter((s) => typeof s === 'string' && s.trim()).map((s) => s.trim())
            : [];

        const result = {
            type: `${WORKSPEC_NAMESPACE}/errors/${safeMetricId}`,
            title: safeTitle,
            severity: safeSeverity,
            detail: safeDetail,
            instance: safeInstance,
            metric_id: safeMetricId,
            scope: 'document',
            provenance: { layer: 'document', source: 'start.workspec.json' },
            context: safeContext,
            suggestions: safeSuggestions
        };

        if (safeTrim(docUri)) {
            result.doc_uri = safeTrim(docUri);
        }

        return result;
    }

    function getSimFromDocument(documentValue) {
        if (!isPlainObject(documentValue)) return null;
        if (isPlainObject(documentValue.simulation)) return documentValue.simulation;

        // Support legacy "flat" root with simulation fields (playground convenience).
        if (isPlainObject(documentValue.meta) || isPlainObject(documentValue.config) || Array.isArray(documentValue.tasks) || Array.isArray(documentValue.objects)) {
            return documentValue;
        }

        return null;
    }

    function normalizeTimeUnit(rawValue) {
        const value = safeTrim(rawValue).toLowerCase();
        if (value === 'seconds') return 'seconds';
        if (value === 'minutes') return 'minutes';
        if (value === 'hours') return 'hours';
        return '';
    }

    function durationToMinutesByUnit(amount, timeUnit) {
        if (typeof amount !== 'number' || !Number.isFinite(amount)) return null;
        if (timeUnit === 'seconds') return amount / 60;
        if (timeUnit === 'minutes') return amount;
        if (timeUnit === 'hours') return amount * 60;
        return null;
    }

    function parseIso8601DurationToMinutes(value) {
        if (typeof value !== 'string' || !ISO_DURATION_RE.test(value)) return null;
        const upper = value.toUpperCase();

        // Very small ISO8601 subset parser (PnYnMnDTnHnMnS)
        // WorkSpec v2 only requires common cases (PT30M, PT1H, P2D, etc.)
        const match = upper.match(/^P(?:(\d+)Y)?(?:(\d+)M)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/);
        if (!match) return null;

        const years = match[1] ? Number(match[1]) : 0;
        const months = match[2] ? Number(match[2]) : 0;
        const days = match[3] ? Number(match[3]) : 0;
        const hours = match[4] ? Number(match[4]) : 0;
        const minutes = match[5] ? Number(match[5]) : 0;
        const seconds = match[6] ? Number(match[6]) : 0;

        if (![years, months, days, hours, minutes, seconds].every((n) => Number.isFinite(n) && n >= 0)) return null;

        // Approximation for calendar units: 1 month = 30 days, 1 year = 365 days
        const totalMinutes = (years * 365 * 24 * 60)
            + (months * 30 * 24 * 60)
            + (days * 24 * 60)
            + (hours * 60)
            + minutes
            + (seconds / 60);

        return totalMinutes;
    }

    // Suggest the earliest whole minute at or after `minutes`. Rounding up
    // guarantees the suggestion actually satisfies the dependency, so applying
    // it repeatedly converges. A start past midnight keeps its day.
    function formatSuggestedStart(original, minutes) {
        if (!Number.isFinite(minutes)) return null;
        const whole = Math.max(0, Math.ceil(minutes - 1e-9));
        const day = Math.floor(whole / 1440) + 1;
        const clock = whole % 1440;
        const hhmm = `${String(Math.floor(clock / 60)).padStart(2, '0')}:${String(clock % 60).padStart(2, '0')}`;
        if ((isPlainObject(original) && Number.isInteger(original.day)) || day > 1) return { day, time: hhmm };
        return hhmm;
    }

    // Keep the author's timezone offset when suggesting a date-time start.
    function formatIsoLike(original, millis) {
        const wholeMillis = Math.ceil(millis / 60000) * 60000;
        const offsetMatch = typeof original === 'string' ? original.match(/([+-])(\d{2}):(\d{2})$/) : null;
        if (!offsetMatch) return new Date(wholeMillis).toISOString().replace('.000Z', 'Z');
        const sign = offsetMatch[1] === '-' ? -1 : 1;
        const offsetMinutes = sign * (Number(offsetMatch[2]) * 60 + Number(offsetMatch[3]));
        const local = new Date(wholeMillis + offsetMinutes * 60000).toISOString().replace(/\.000Z$/, '');
        return `${local}${offsetMatch[0]}`;
    }

    function parseShorthandDurationToMinutes(value) {
        if (typeof value !== 'string') return null;
        const match = value.match(SHORTHAND_DURATION_RE);
        if (!match) return null;

        const amount = Number(match[1]);
        const unit = match[2];

        if (!Number.isFinite(amount) || amount <= 0) return null;

        switch (unit) {
            case 's':
                return amount / 60;
            case 'm':
                return amount;
            case 'h':
                return amount * 60;
            case 'd':
                return amount * 24 * 60;
            case 'w':
            case 'W':
                return amount * 7 * 24 * 60;
            case 'M':
                return amount * 30 * 24 * 60;
            default:
                return null;
        }
    }

    function parseDurationToMinutes(value, timeUnit) {
        if (typeof value === 'number') {
            if (!Number.isFinite(value)) return { ok: false, minutes: null, kind: 'number' };
            if (!Number.isInteger(value)) return { ok: false, minutes: null, kind: 'number' };
            if (value <= 0) return { ok: false, minutes: null, kind: 'number' };

            const minutes = durationToMinutesByUnit(value, timeUnit);
            if (minutes === null) return { ok: false, minutes: null, kind: 'number' };
            return { ok: true, minutes, kind: 'number' };
        }

        if (typeof value === 'string') {
            const trimmed = value.trim();
            if (!trimmed) return { ok: false, minutes: null, kind: 'string' };

            const iso = parseIso8601DurationToMinutes(trimmed);
            if (iso !== null) return { ok: true, minutes: iso, kind: 'iso8601' };

            const shorthand = parseShorthandDurationToMinutes(trimmed);
            if (shorthand !== null) return { ok: true, minutes: shorthand, kind: 'shorthand' };

            return { ok: false, minutes: null, kind: 'string' };
        }

        return { ok: false, minutes: null, kind: typeof value };
    }

    function parseStrictTimeStringToMinutes(value) {
        if (typeof value !== 'string') return { ok: false, minutes: null, kind: 'non-string' };
        const trimmed = value.trim();
        if (TIME_HHMM_RE.test(trimmed)) {
            const [h, m] = trimmed.split(':').map(Number);
            return { ok: true, minutes: (h * 60) + m, kind: 'hhmm' };
        }
        if (TIME_HHMMSS_RE.test(trimmed)) {
            const [h, m, s] = trimmed.split(':').map(Number);
            return { ok: true, minutes: (h * 60) + m + (s / 60), kind: 'hhmmss' };
        }
        return { ok: false, minutes: null, kind: 'invalid' };
    }

    function isIsoDateTimeString(value) {
        return Boolean(parseStrictIsoDateTime(value));
    }

    function parseTaskStart(value) {
        if (typeof value === 'string') {
            const trimmed = value.trim();

            const strictTime = parseStrictTimeStringToMinutes(trimmed);
            if (strictTime.ok) {
                return { ok: true, kind: 'time', startMinutes: strictTime.minutes, raw: trimmed };
            }

            const isoDateTime = parseStrictIsoDateTime(trimmed);
            if (isoDateTime) {
                const ms = isoDateTime.getTime();
                return { ok: true, kind: 'datetime', startMillis: ms, raw: trimmed };
            }

            return { ok: false, kind: 'string', raw: trimmed };
        }

        if (isPlainObject(value)) {
            const day = value.day;
            const time = value.time;

            if (!Number.isInteger(day) || day < 1) {
                return { ok: false, kind: 'daytime', raw: value, reason: 'invalid_day' };
            }

            if (typeof time !== 'string') {
                return { ok: false, kind: 'daytime', raw: value, reason: 'invalid_time' };
            }

            const strictTime = parseStrictTimeStringToMinutes(time.trim());
            if (!strictTime.ok) {
                return { ok: false, kind: 'daytime', raw: value, reason: 'invalid_time_format' };
            }

            return { ok: true, kind: 'daytime', day, time: time.trim(), startMinutes: ((day - 1) * 1440) + strictTime.minutes, raw: value };
        }

        return { ok: false, kind: typeof value, raw: value };
    }

    function parseObjectIdParts(objectId) {
        const id = ensureString(objectId);
        if (!id) return { ok: false, kind: 'empty' };
        if (id.length > 250) return { ok: false, kind: 'too_long' };

        if (PLAIN_ID_RE.test(id)) return { ok: true, kind: 'plain', id };

        if (OBJECT_ID_RE.test(id)) {
            const [namespace, local] = id.split(':');
            return { ok: true, kind: 'namespaced', id, namespace, local };
        }

        return { ok: false, kind: 'format' };
    }

    function validateMultiPeriodConfiguration(simulation, problems) {
        const base = ['simulation'];
        const dayTypes = simulation.day_types;
        const knownDayTypes = new Set();

        if (dayTypes !== undefined && !isPlainObject(dayTypes)) {
            problems.push(buildProblem(
                'calendar.integrity.invalid_day_types',
                'error',
                'Invalid Day Types',
                'simulation.day_types must be an object keyed by day-type ID.',
                toJsonPointer(base.concat(['day_types'])),
                { value_type: typeof dayTypes },
                ['Use an object such as { "weekday": { "name": "Weekday", "tasks": [] } }.']
            ));
        } else if (isPlainObject(dayTypes)) {
            for (const [dayTypeId, dayType] of Object.entries(dayTypes)) {
                const instance = toJsonPointer(base.concat(['day_types', dayTypeId]));
                if (!PLAIN_ID_RE.test(dayTypeId)) {
                    problems.push(buildProblem(
                        'calendar.integrity.invalid_day_type_id',
                        'error',
                        'Invalid Day-Type ID',
                        `Day-type ID '${dayTypeId}' must use lower snake_case (for example 'weekday').`,
                        instance,
                        { day_type: dayTypeId },
                        ['Rename the day type to a lower snake_case ID.']
                    ));
                }
                knownDayTypes.add(dayTypeId);
                if (!isPlainObject(dayType) || !safeTrim(dayType.name)) {
                    problems.push(buildProblem(
                        'calendar.integrity.missing_day_type_name',
                        'error',
                        'Missing Day-Type Name',
                        `Day type '${dayTypeId}' must be an object with a non-empty name.`,
                        instance,
                        { day_type: dayTypeId },
                        ['Add a display name, for example "name": "Weekday".']
                    ));
                }
            }
        }

        const multiPeriodConfig = simulation.simulation_config;
        if (multiPeriodConfig !== undefined && !isPlainObject(multiPeriodConfig)) {
            problems.push(buildProblem(
                'calendar.integrity.invalid_simulation_config',
                'error',
                'Invalid Multi-Period Config',
                'simulation.simulation_config must be an object when provided.',
                toJsonPointer(base.concat(['simulation_config'])),
                { value_type: typeof multiPeriodConfig },
                ['Use an object with optional start_date and duration_days fields.']
            ));
        } else if (isPlainObject(multiPeriodConfig)) {
            if (multiPeriodConfig.start_date !== undefined && !isValidDateExpressionString(multiPeriodConfig.start_date)) {
                problems.push(buildProblem(
                    'calendar.integrity.invalid_start_date',
                    'error',
                    'Invalid Simulation Start Date',
                    'simulation.simulation_config.start_date must be YYYY-MM-DD or date.today/date.start with an optional whole-day offset.',
                    toJsonPointer(base.concat(['simulation_config', 'start_date'])),
                    { value: multiPeriodConfig.start_date },
                    ['Use a real date such as "2026-09-03" or an expression such as "date.start + 1".']
                ));
            }
            if (multiPeriodConfig.duration_days !== undefined && (!Number.isInteger(multiPeriodConfig.duration_days) || multiPeriodConfig.duration_days < 1)) {
                problems.push(buildProblem(
                    'calendar.integrity.invalid_duration_days',
                    'error',
                    'Invalid Duration Days',
                    'simulation.simulation_config.duration_days must be a positive integer.',
                    toJsonPointer(base.concat(['simulation_config', 'duration_days'])),
                    { value: multiPeriodConfig.duration_days },
                    ['Use a whole number such as 7 or 30.']
                ));
            }
        }

        const calendar = simulation.calendar;
        if (calendar === undefined) return;
        if (!isPlainObject(calendar)) {
            problems.push(buildProblem(
                'calendar.integrity.invalid_calendar',
                'error',
                'Invalid Calendar',
                'simulation.calendar must be an object when provided.',
                toJsonPointer(base.concat(['calendar'])),
                { value_type: typeof calendar },
                ['Use an object with cycle_length and pattern fields.']
            ));
            return;
        }

        if (!isPlainObject(dayTypes)) {
            problems.push(buildProblem(
                'calendar.integrity.missing_day_types',
                'error',
                'Missing Calendar Day Types',
                'A calendar cannot resolve its pattern without simulation.day_types.',
                toJsonPointer(base.concat(['day_types'])),
                {},
                ['Declare each referenced day type under simulation.day_types.']
            ));
        }

        const cycleLength = calendar.cycle_length;
        const validCycleLength = Number.isInteger(cycleLength) && cycleLength >= 1;
        if (!validCycleLength) {
            problems.push(buildProblem(
                'calendar.integrity.invalid_cycle_length',
                'error',
                'Invalid Calendar Cycle Length',
                'simulation.calendar.cycle_length must be a positive integer.',
                toJsonPointer(base.concat(['calendar', 'cycle_length'])),
                { value: cycleLength },
                ['Set cycle_length to the number of entries in the repeating cycle, such as 7.']
            ));
        }

        const pattern = calendar.pattern;
        const patternDays = new Set();
        if (!Array.isArray(pattern) || pattern.length === 0) {
            problems.push(buildProblem(
                'calendar.integrity.missing_pattern',
                'error',
                'Missing Calendar Pattern',
                'simulation.calendar.pattern must be a non-empty array.',
                toJsonPointer(base.concat(['calendar', 'pattern'])),
                { value_type: Array.isArray(pattern) ? 'empty_array' : typeof pattern },
                ['Add one entry for each cycle day, for example { "day": 1, "type": "weekday" }.']
            ));
        } else {
            pattern.forEach((entry, index) => {
                const instance = toJsonPointer(base.concat(['calendar', 'pattern', index]));
                if (!isPlainObject(entry)) {
                    problems.push(buildProblem(
                        'calendar.integrity.invalid_pattern_entry',
                        'error',
                        'Invalid Calendar Pattern Entry',
                        'Each calendar pattern entry must be an object with day and type fields.',
                        instance,
                        { index },
                        ['Use an entry such as { "day": 1, "type": "weekday" }.']
                    ));
                    return;
                }

                const day = entry.day;
                if (!Number.isInteger(day) || day < 1 || (validCycleLength && day > cycleLength)) {
                    problems.push(buildProblem(
                        'calendar.integrity.invalid_pattern_day',
                        'error',
                        'Invalid Calendar Pattern Day',
                        `Pattern day must be an integer from 1 through ${validCycleLength ? cycleLength : 'cycle_length'}.`,
                        toJsonPointer(base.concat(['calendar', 'pattern', index, 'day'])),
                        { value: day, cycle_length: cycleLength },
                        ['Keep pattern day numbers within the declared cycle, without using zero.']
                    ));
                } else if (patternDays.has(day)) {
                    problems.push(buildProblem(
                        'calendar.integrity.duplicate_pattern_day',
                        'error',
                        'Duplicate Calendar Pattern Day',
                        `Calendar pattern day ${day} appears more than once.`,
                        instance,
                        { day },
                        ['Keep one pattern entry per cycle day.']
                    ));
                } else {
                    patternDays.add(day);
                }

                const type = safeTrim(entry.type);
                if (!PLAIN_ID_RE.test(type)) {
                    problems.push(buildProblem(
                        'calendar.integrity.invalid_pattern_type',
                        'error',
                        'Invalid Calendar Day Type',
                        'Calendar pattern type must be a lower snake_case day-type ID.',
                        toJsonPointer(base.concat(['calendar', 'pattern', index, 'type'])),
                        { value: entry.type },
                        ['Set type to an ID declared in simulation.day_types.']
                    ));
                } else if (isPlainObject(dayTypes) && !knownDayTypes.has(type)) {
                    problems.push(buildProblem(
                        'calendar.integrity.unknown_day_type',
                        'error',
                        'Unknown Calendar Day Type',
                        `Calendar pattern refers to day type '${type}', but simulation.day_types does not declare it.`,
                        toJsonPointer(base.concat(['calendar', 'pattern', index, 'type'])),
                        { day_type: type },
                        ['Add the day type to simulation.day_types or correct the calendar reference.']
                    ));
                }
            });

            if (validCycleLength) {
                // Describe missing days as ranges, without one entry per day,
                // so a very long cycle cannot produce a huge Problem.
                const present = [...patternDays].filter((day) => Number.isInteger(day) && day >= 1 && day <= cycleLength).sort((a, b) => a - b);
                const ranges = [];
                let next = 1;
                for (const day of present) {
                    if (day > next) ranges.push([next, day - 1]);
                    next = day + 1;
                }
                if (next <= cycleLength) ranges.push([next, cycleLength]);
                const missingCount = ranges.reduce((total, [from, to]) => total + (to - from + 1), 0);
                if (missingCount > 0) {
                    const shown = ranges.slice(0, 20).map(([from, to]) => (from === to ? String(from) : `${from}-${to}`));
                    const label = `${shown.join(', ')}${ranges.length > shown.length ? `, and ${ranges.length - shown.length} more range(s)` : ''}`;
                    const missingDays = [];
                    for (const [from, to] of ranges) {
                        for (let day = from; day <= to && missingDays.length < 100; day += 1) missingDays.push(day);
                        if (missingDays.length >= 100) break;
                    }
                    problems.push(buildProblem(
                        'calendar.integrity.incomplete_pattern',
                        'error',
                        'Incomplete Calendar Pattern',
                        `Calendar pattern is missing cycle day(s): ${label}.`,
                        toJsonPointer(base.concat(['calendar', 'pattern'])),
                        { missing_days: missingDays, missing_ranges: ranges.slice(0, 100), missing_count: missingCount, cycle_length: cycleLength },
                        ['Add one pattern entry for every day from 1 through cycle_length, or lower cycle_length to the number of days the pattern covers.']
                    ));
                }
            }
        }

        if (calendar.overrides !== undefined && !Array.isArray(calendar.overrides)) {
            problems.push(buildProblem(
                'calendar.integrity.invalid_overrides',
                'error',
                'Invalid Calendar Overrides',
                'simulation.calendar.overrides must be an array when provided.',
                toJsonPointer(base.concat(['calendar', 'overrides'])),
                { value_type: typeof calendar.overrides },
                ['Use an array of { "date": "YYYY-MM-DD", "type": "..." } entries.']
            ));
        } else if (Array.isArray(calendar.overrides)) {
            calendar.overrides.forEach((override, index) => {
                const instance = toJsonPointer(base.concat(['calendar', 'overrides', index]));
                if (!isPlainObject(override) || !isValidDateExpressionString(override.date)) {
                    problems.push(buildProblem(
                        'calendar.integrity.invalid_override_date',
                        'error',
                        'Invalid Calendar Override Date',
                        'Each calendar override date must be YYYY-MM-DD or a supported relative date expression.',
                        toJsonPointer(base.concat(['calendar', 'overrides', index, 'date'])),
                        { value: override?.date },
                        ['Use a real date such as "2026-12-25" or "date.start + 14".']
                    ));
                    return;
                }
                const type = safeTrim(override.type);
                if (!PLAIN_ID_RE.test(type) || (isPlainObject(dayTypes) && !knownDayTypes.has(type))) {
                    problems.push(buildProblem(
                        'calendar.integrity.unknown_override_day_type',
                        'error',
                        'Unknown Calendar Override Day Type',
                        `Calendar override refers to day type '${type}', but that type is not declared in simulation.day_types.`,
                        `${instance}/type`,
                        { day_type: override.type },
                        ['Set the override type to an ID declared in simulation.day_types.']
                    ));
                }
            });
        }
    }

    function getBuiltInBaseType(type, typeDefinitions, seen = new Set()) {
        const raw = safeTrim(type);
        if (!raw) return '';
        if (BUILTIN_TYPES.includes(raw)) return raw;
        if (!typeDefinitions || !isPlainObject(typeDefinitions)) return '';
        if (seen.has(raw)) return '';
        seen.add(raw);
        const def = typeDefinitions[raw];
        if (!isPlainObject(def)) return '';
        const extendsType = safeTrim(def.extends);
        if (!extendsType) return '';
        return getBuiltInBaseType(extendsType, typeDefinitions, seen);
    }

    function isPerformerType(type, typeDefinitions, typeTraits, seen = new Set()) {
        const raw = safeTrim(type);
        if (!raw || seen.has(raw)) return false;
        seen.add(raw);
        const base = getBuiltInBaseType(type, typeDefinitions) || safeTrim(type);
        if (base === 'actor' || base === 'equipment' || base === 'service') return true;
        const definition = isPlainObject(typeDefinitions?.[raw]) ? typeDefinitions[raw] : null;
        if (!definition) return false;
        if (Array.isArray(definition.traits) && definition.traits.some((trait) => typeof trait === 'string' && Object.prototype.hasOwnProperty.call(typeTraits || {}, trait) && typeTraits[trait]?.can_be_actor_id === true)) return true;
        return isPerformerType(definition.extends, typeDefinitions, typeTraits, seen);
    }

    function isQuantifiableType(type, typeDefinitions) {
        const base = getBuiltInBaseType(type, typeDefinitions) || safeTrim(type);
        return base === 'resource' || base === 'product' || base === 'digital_object';
    }

    function isStatefulType(type, typeDefinitions) {
        const base = getBuiltInBaseType(type, typeDefinitions) || safeTrim(type);
        return base === 'actor' || base === 'equipment' || base === 'service' || base === 'display' || base === 'screen_element' || base === 'digital_object';
    }

    function isValidPerformerExpressionShape(value) {
        if (typeof value === 'string') {
            const trimmed = value.trim();
            if (!trimmed) return false;
            if (!trimmed.startsWith('@') || trimmed.startsWith('@@')) return true;
            return /^@[a-z][a-z0-9_]*(?::[a-z][a-z0-9_]*)?\.[a-z][a-z0-9_]*$/.test(trimmed);
        }
        if (!isPlainObject(value)) return false;
        const keys = Object.keys(value);
        if (keys.length === 1 && isPlainObject(value.select_member)) return true;
        if (keys.length === 1 && typeof value.literal === 'string' && value.literal.trim()) return true;
        if (keys.length !== 2) return false;
        const selector = ['object', 'task', 'location'].find((key) => Object.prototype.hasOwnProperty.call(value, key));
        const member = ['field', 'property'].find((key) => Object.prototype.hasOwnProperty.call(value, key));
        return Boolean(selector && member && typeof value[selector] === 'string' && value[selector] && typeof value[member] === 'string' && value[member] && !value[member].includes('.'));
    }

    function validatePropertyOperator(metricBase, operatorValue, instanceParts, problems, contextBase) {
        if (!isPlainObject(operatorValue)) {
            problems.push(buildProblem(
                `${metricBase}.invalid_operator`,
                'error',
                'Invalid Property Change Operator',
                'Property change operator must be an object.',
                toJsonPointer(instanceParts),
                { ...contextBase, operator: operatorValue },
                ['Replace this operator with a valid object like { "set": ... } or { "delta": ... }.']
            ));
            return;
        }

        const hasFrom = Object.prototype.hasOwnProperty.call(operatorValue, 'from');
        const hasTo = Object.prototype.hasOwnProperty.call(operatorValue, 'to');
        const hasDelta = Object.prototype.hasOwnProperty.call(operatorValue, 'delta');
        const hasSet = Object.prototype.hasOwnProperty.call(operatorValue, 'set');
        const hasMultiply = Object.prototype.hasOwnProperty.call(operatorValue, 'multiply');
        const hasAppend = Object.prototype.hasOwnProperty.call(operatorValue, 'append');
        const hasRemove = Object.prototype.hasOwnProperty.call(operatorValue, 'remove');
        const hasIncrement = Object.prototype.hasOwnProperty.call(operatorValue, 'increment');
        const hasDecrement = Object.prototype.hasOwnProperty.call(operatorValue, 'decrement');

        const keys = Object.keys(operatorValue);
        const allowedKeys = ['from', 'to', 'delta', 'set', 'multiply', 'append', 'remove', 'increment', 'decrement'];
        const unknownKeys = keys.filter((k) => !allowedKeys.includes(k));

        if (unknownKeys.length > 0) {
            problems.push(buildProblem(
                `${metricBase}.unknown_operator`,
                'warning',
                'Unknown Property Change Operator',
                `Property change operator includes unknown keys: ${unknownKeys.join(', ')}.`,
                toJsonPointer(instanceParts),
                { ...contextBase, unknown_keys: unknownKeys },
                ['Remove unknown keys or replace them with supported operators (from/to, delta, set, multiply, append, remove, increment, decrement).']
            ));
        }

        // Cannot combine from/to with delta (or multiply) for same property
        if ((hasFrom || hasTo) && (hasDelta || hasMultiply || hasIncrement || hasDecrement)) {
            problems.push(buildProblem(
                `${metricBase}.conflicting_operator`,
                'error',
                'Conflicting Property Change Operators',
                'Cannot combine from/to with delta/multiply/increment/decrement for the same property.',
                toJsonPointer(instanceParts),
                { ...contextBase, operator: operatorValue },
                ['Use either { "from": ..., "to": ... } for transitions, or use { "delta": ... } / { "set": ... } for direct changes.']
            ));
        }

        if ((hasFrom || hasTo) && !(hasFrom && hasTo)) {
            problems.push(buildProblem(
                `${metricBase}.incomplete_transition`,
                'error',
                'Incomplete State Transition',
                'from/to transitions require both "from" and "to".',
                toJsonPointer(instanceParts),
                { ...contextBase, operator: operatorValue },
                ['Provide both "from" and "to", or use { "set": ... } instead.']
            ));
        }

        if (hasDelta && (typeof operatorValue.delta !== 'number' || !Number.isFinite(operatorValue.delta))) {
            problems.push(buildProblem(
                `${metricBase}.invalid_delta`,
                'error',
                'Invalid Delta',
                'delta must be a finite number.',
                toJsonPointer(instanceParts.concat(['delta'])),
                { ...contextBase, delta: operatorValue.delta },
                ['Use a numeric delta like { "delta": -1 } or { "delta": 2.5 }.']
            ));
        }

        if (hasMultiply && (typeof operatorValue.multiply !== 'number' || !Number.isFinite(operatorValue.multiply))) {
            problems.push(buildProblem(
                `${metricBase}.invalid_multiply`,
                'error',
                'Invalid Multiply',
                'multiply must be a finite number.',
                toJsonPointer(instanceParts.concat(['multiply'])),
                { ...contextBase, multiply: operatorValue.multiply },
                ['Use a numeric multiplier like { "multiply": 1.1 }.']
            ));
        }

        if (hasIncrement && operatorValue.increment !== true) {
            problems.push(buildProblem(
                `${metricBase}.invalid_increment`,
                'error',
                'Invalid Increment',
                'increment must be true when present.',
                toJsonPointer(instanceParts.concat(['increment'])),
                { ...contextBase, increment: operatorValue.increment },
                ['Use { "increment": true } or remove this operator.']
            ));
        }

        if (hasDecrement && operatorValue.decrement !== true) {
            problems.push(buildProblem(
                `${metricBase}.invalid_decrement`,
                'error',
                'Invalid Decrement',
                'decrement must be true when present.',
                toJsonPointer(instanceParts.concat(['decrement'])),
                { ...contextBase, decrement: operatorValue.decrement },
                ['Use { "decrement": true } or remove this operator.']
            ));
        }

        if (hasSet && (hasDelta || hasMultiply || hasAppend || hasRemove || hasIncrement || hasDecrement || hasFrom || hasTo)) {
            problems.push(buildProblem(
                `${metricBase}.conflicting_set`,
                'warning',
                'Conflicting Set Operator',
                'set is typically used alone; combining it with other operators is unusual.',
                toJsonPointer(instanceParts),
                { ...contextBase, operator: operatorValue },
                ['Prefer a single operator per property (use set alone, or remove set if delta/from-to is intended).']
            ));
        }
    }

    // Advisory warnings for document shapes that are trimmed, ignored or
    // unenforced. They never block a run, and each says what to change.
    function hasEdgeWhitespace(value) {
        return typeof value === 'string' && value.length > 0 && value !== value.trim();
    }

    function whitespaceWarning(pointer, label, value) {
        return buildProblem(
            'schema.integrity.identifier_whitespace',
            'warning',
            'Identifier Has Extra Spaces',
            `${label} ${JSON.stringify(value)} has spaces or line breaks at the start or end. Validation ignores them, but the runtime does not, so references to it can fail when the project runs.`,
            pointer,
            { value, trimmed: value.trim() },
            [`Change it to ${JSON.stringify(value.trim())}.`]
        );
    }

    function identifierWhitespaceWarnings(simulation) {
        const problems = [];
        if (hasEdgeWhitespace(simulation.schema_version)) problems.push(whitespaceWarning('/simulation/schema_version', 'schema_version', simulation.schema_version));
        const tasks = Array.isArray(simulation.process?.tasks) ? simulation.process.tasks : (Array.isArray(simulation.tasks) ? simulation.tasks : []);
        const tasksBase = Array.isArray(simulation.process?.tasks) ? ['simulation', 'process', 'tasks'] : ['simulation', 'tasks'];
        tasks.forEach((task, index) => {
            if (!isPlainObject(task)) return;
            if (hasEdgeWhitespace(task.id)) problems.push(whitespaceWarning(toJsonPointer(tasksBase.concat([index, 'id'])), 'Task id', task.id));
            if (hasEdgeWhitespace(task.actor_id)) problems.push(whitespaceWarning(toJsonPointer(tasksBase.concat([index, 'actor_id'])), 'Task actor_id', task.actor_id));
            if (hasEdgeWhitespace(task.location)) problems.push(whitespaceWarning(toJsonPointer(tasksBase.concat([index, 'location'])), 'Task location', task.location));
            const groups = Array.isArray(task.depends_on) ? [[null, task.depends_on]] : (isPlainObject(task.depends_on) ? ['all', 'any'].filter((group) => Array.isArray(task.depends_on[group])).map((group) => [group, task.depends_on[group]]) : []);
            for (const [group, list] of groups) {
                list.forEach((dep, depIndex) => {
                    if (hasEdgeWhitespace(dep)) problems.push(whitespaceWarning(toJsonPointer(tasksBase.concat([index, 'depends_on'], group ? [group] : [], [depIndex])), 'Dependency id', dep));
                });
            }
        });
        const objects = Array.isArray(simulation.world?.objects) ? simulation.world.objects : [];
        objects.forEach((object, index) => {
            if (!isPlainObject(object)) return;
            if (hasEdgeWhitespace(object.type)) problems.push(whitespaceWarning(toJsonPointer(['simulation', 'world', 'objects', index, 'type']), 'Object type', object.type));
            if (hasEdgeWhitespace(object.location)) problems.push(whitespaceWarning(toJsonPointer(['simulation', 'world', 'objects', index, 'location']), 'Object location', object.location));
        });
        const locations = Array.isArray(simulation.world?.layout?.locations) ? simulation.world.layout.locations : [];
        locations.forEach((location, index) => {
            if (isPlainObject(location) && hasEdgeWhitespace(location.id)) problems.push(whitespaceWarning(toJsonPointer(['simulation', 'world', 'layout', 'locations', index, 'id']), 'Location id', location.id));
        });
        return problems;
    }

    function typeDefinitionWarnings(simulation) {
        const problems = [];
        const definitions = simulation.type_definitions;
        if (definitions === undefined) return problems;
        const base = ['simulation', 'type_definitions'];
        const warn = (pointer, title, detail, context, suggestions) => problems.push(buildProblem(
            'object.integrity.invalid_type_definition', 'warning', title, detail, toJsonPointer(pointer), context, suggestions
        ));
        if (!isPlainObject(definitions)) {
            warn(base, 'Invalid Type Definitions', `simulation.type_definitions must be an object keyed by type name, but it is ${describeValue(definitions)}, so it is ignored.`, { value_type: Array.isArray(definitions) ? 'array' : typeof definitions }, ['Use an object such as { "baker": { "extends": "actor" } }, or remove type_definitions.']);
            return problems;
        }
        for (const [name, definition] of Object.entries(definitions)) {
            const pointer = base.concat([name]);
            if (BUILTIN_TYPES.includes(name)) {
                warn(pointer, 'Type Definition Shadows Built-In Type', `Type definition '${name}' has the same name as a built-in type, so it is ignored and '${name}' keeps its built-in behaviour.`, { type: name }, [`Rename the definition (for example '${name}_custom') and use that name on your objects, or remove it.`]);
                continue;
            }
            if (!isPlainObject(definition)) {
                warn(pointer, 'Invalid Type Definition', `Type definition '${name}' must be an object, but it is ${describeValue(definition)}.`, { type: name }, [`Write it as { "extends": "actor" } (or another built-in type such as ${BUILTIN_TYPES.slice(0, 4).join(', ')}).`]);
                continue;
            }
            if (definition.extends === undefined) continue;
            const parent = typeof definition.extends === 'string' ? definition.extends.trim() : '';
            if (!parent) {
                warn(pointer.concat(['extends']), 'Invalid Type Extension', `Type definition '${name}' has an extends value that is not a type name: ${describeValue(definition.extends)}.`, { type: name, extends: definition.extends }, [`Set "extends" to a built-in type (${BUILTIN_TYPES.join(', ')}) or another type defined in type_definitions.`]);
                continue;
            }
            if (RESERVED_TYPE_NAMES.includes(parent)) {
                warn(pointer.concat(['extends']), 'Reserved Type Extension', `Type definition '${name}' extends '${parent}', which is a reserved name, not a type.`, { type: name, extends: parent }, [`Set "extends" to a built-in type (${BUILTIN_TYPES.join(', ')}) or another type defined in type_definitions.`]);
                continue;
            }
            if (!BUILTIN_TYPES.includes(parent) && !Object.prototype.hasOwnProperty.call(definitions, parent)) {
                warn(pointer.concat(['extends']), 'Unknown Type Extension', `Type definition '${name}' extends '${parent}', which is neither a built-in type nor defined in type_definitions.`, { type: name, extends: parent }, [`Define '${parent}' in type_definitions, or set "extends" to a built-in type (${BUILTIN_TYPES.join(', ')}).`]);
                continue;
            }
            // Follow the chain to detect a loop back to this definition.
            const chain = [name];
            let current = parent;
            while (current && !BUILTIN_TYPES.includes(current) && isPlainObject(definitions[current]) && !chain.includes(current)) {
                chain.push(current);
                current = typeof definitions[current].extends === 'string' ? definitions[current].extends.trim() : '';
            }
            if (current === name) {
                warn(pointer.concat(['extends']), 'Circular Type Extension', `Type definition '${name}' extends itself through ${chain.concat([name]).join(' -> ')}, so it has no built-in base type.`, { type: name, chain: chain.concat([name]) }, [`Change one "extends" in that chain to a built-in type such as ${BUILTIN_TYPES.slice(0, 3).join(', ')}.`]);
            }
        }
        return problems;
    }

    function loadRuntime() {
        const globalRuntime = typeof globalThis !== 'undefined' ? globalThis.WorkSpecRuntime : null;
        if (globalRuntime?.validateSource) return globalRuntime;
        if (typeof require === 'function') {
            try { return require('./workspec-runtime.js'); } catch (_error) { return null; }
        }
        return null;
    }

    // WorkSpec 2.2 checks that only the runtime knows (collections, timing
    // declarations, work definitions, ...). Document validation reports them
    // as warnings so they are visible everywhere; project validation keeps
    // reporting them as errors, because the project cannot run until they
    // are fixed.
    function projectShapeWarnings(documentValue, existingProblems) {
        const runtime = loadRuntime();
        if (!runtime?.validateSource) return [];
        let runtimeProblems;
        try { runtimeProblems = runtime.validateSource(documentValue); }
        catch (_error) { return []; }
        const seen = new Set(existingProblems.map((problem) => `${problem.metric_id}|${problem.instance}`));
        return (Array.isArray(runtimeProblems) ? runtimeProblems : [])
            .filter((problem) => problem && problem.severity === 'error' && !seen.has(`${problem.metric_id}|${problem.instance}`))
            .map((problem) => ({
                ...problem,
                severity: 'warning',
                scope: 'document',
                context: { ...(problem.context || {}), project_severity: 'error' },
                suggestions: [
                    ...(Array.isArray(problem.suggestions) ? problem.suggestions : []),
                    `Correct the value at ${problem.instance || '/simulation'} as described. Project validation reports this as an error and the project will not run until it is fixed.`
                ]
            }));
    }

    function validate(documentValue, options = {}) {
        let result;
        try {
            result = validateDocument(documentValue, options);
        } catch (error) {
            return {
                ok: false,
                problems: [buildProblem(
                    'schema.integrity.unexpected_value',
                    'error',
                    'Validation Could Not Finish',
                    `Validation stopped on a value with an unexpected shape (${error && error.message ? error.message : String(error)}).`,
                    '/simulation',
                    {},
                    ['Check the values you changed most recently: each must be the JSON type the WorkSpec reference describes (text, number, list or object).']
                )]
            };
        }
        const simulation = getSimFromDocument(isPlainObject(documentValue) ? documentValue : null);
        if (!isPlainObject(simulation)) return result;
        const advisory = [];
        // The JSON Schema allows only $schema and simulation at the top level.
        if (isPlainObject(documentValue) && isPlainObject(documentValue.simulation)) {
            for (const key of Object.keys(documentValue)) {
                if (key === '$schema' || key === 'simulation') continue;
                advisory.push(buildProblem(
                    'schema.integrity.unknown_root_field',
                    'warning',
                    'Unknown Top-Level Field',
                    `Top-level field '${key}' is not part of WorkSpec and is ignored. A WorkSpec document has only "$schema" and "simulation" at the top level, and JSON Schema tools reject other fields.`,
                    toJsonPointer([key]),
                    { field: key },
                    [`Move '${key}' inside "simulation" (for example under simulation.meta), or remove it.`]
                ));
            }
        }
        try {
            // Skip an advisory warning where validation already reports a Problem at the same place.
            const reported = new Set(result.problems.map((problem) => problem.instance));
            advisory.push(...[...identifierWhitespaceWarnings(simulation), ...typeDefinitionWarnings(simulation)].filter((problem) => !reported.has(problem.instance)));
            if (options.projectShapeChecks !== false && safeTrim(simulation.schema_version) === '2.2') {
                advisory.push(...projectShapeWarnings(documentValue, result.problems.concat(advisory)));
            }
        } catch (_error) { /* Advisory checks never block validation. */ }
        if (!advisory.length) return result;
        const problems = result.problems.concat(advisory);
        return { ...result, ok: problems.every((problem) => problem.severity !== 'error'), problems };
    }

    function validateDocument(documentValue, options = {}) {
        const problems = [];

        const root = isPlainObject(documentValue) ? documentValue : null;
        const simulation = getSimFromDocument(root);

        if (!simulation) {
            problems.push(buildProblem(
                'schema.integrity.missing_root',
                'error',
                'Missing Simulation Root',
                "The root 'simulation' object is missing.",
                '/simulation',
                { expected: 'simulation' },
                ['Wrap the document in { "simulation": { ... } }.', 'If this is a v1 document, run the migration tool first.']
            ));
            return { ok: false, problems };
        }

        const schemaVersion = safeTrim(simulation.schema_version);
        if (simulation === root && !isPlainObject(root.simulation) && schemaVersion) {
            problems.push(buildProblem(
                'schema.integrity.noncanonical_root',
                'error',
                'Non-Canonical Simulation Root',
                "WorkSpec v2 documents must wrap their model in a top-level 'simulation' object.",
                '/simulation',
                { schema_version: schemaVersion },
                ['Move the WorkSpec fields under { "simulation": { ... } } before validating the document.']
            ));
            return { ok: false, problems };
        }

        if (!schemaVersion && simulation.schema_version !== undefined && simulation.schema_version !== null) {
            problems.push(buildProblem(
                'schema.integrity.invalid_version',
                'error',
                'Invalid Schema Version',
                `simulation.schema_version must be text such as "2.2", but it is ${describeValue(simulation.schema_version)}.`,
                '/simulation/schema_version',
                { value: simulation.schema_version },
                [`Put the version in quotes: "schema_version": "${typeof simulation.schema_version === 'number' ? String(simulation.schema_version) : '2.2'}".`]
            ));
            return { ok: false, problems };
        }

        if (!schemaVersion) {
            problems.push(buildProblem(
                'schema.integrity.missing_version',
                'error',
                'Missing Schema Version',
                "Missing required field 'simulation.schema_version'. Documents without schema_version are treated as WorkSpec v1.0 and are rejected.",
                '/simulation/schema_version',
                { field: 'schema_version' },
                [
                    "Add \"schema_version\": \"2.2\" under simulation.",
                    'Run the migration tool (WorkSpec Studio: Tools → Migrate v1 → v2) or CLI: workspec migrate <file> --out <output>.'
                ]
            ));
            return { ok: false, problems };
        }

        if (!/^[0-9]+\.[0-9]+$/.test(schemaVersion)) {
            problems.push(buildProblem(
                'schema.integrity.invalid_version',
                'error',
                'Invalid Schema Version',
                `simulation.schema_version must be in Major.Minor format (example: "2.0"). Received "${schemaVersion}".`,
                '/simulation/schema_version',
                { value: schemaVersion },
                ['Change schema_version to "2.2".']
            ));
            return { ok: false, problems };
        }

        if (!SUPPORTED_SCHEMA_VERSIONS.includes(schemaVersion)) {
            problems.push(buildProblem(
                'schema.integrity.unsupported_version',
                'error',
                'Unsupported Schema Version',
                `WorkSpec schema_version "${schemaVersion}" is not supported by this validator. Supported versions: ${SUPPORTED_SCHEMA_VERSIONS.join(', ')}.`,
                '/simulation/schema_version',
                { value: schemaVersion, supported: [...SUPPORTED_SCHEMA_VERSIONS] },
                ['Use the current schema version "2.2".']
            ));
            return { ok: false, problems };
        }

        if (root.$schema !== undefined && typeof root.$schema !== 'string') {
            problems.push(buildProblem(
                'schema.integrity.schema_uri_version_mismatch',
                'warning',
                'Invalid Schema URI',
                `$schema must be a text URI, but it is ${describeValue(root.$schema)}, so it is ignored.`,
                '/$schema',
                { schema_version: schemaVersion, schema: root.$schema },
                [`Set $schema to "https://universalautomation.wiki/workspec/v${schemaVersion}.schema.json", or remove it.`]
            ));
        }

        const declaredSchemaUri = safeTrim(root.$schema);
        const expectedSchemaSuffix = `/workspec/v${schemaVersion}.schema.json`;
        if (declaredSchemaUri && !declaredSchemaUri.endsWith(expectedSchemaSuffix)) {
            problems.push(buildProblem(
                'schema.integrity.schema_uri_version_mismatch',
                'warning',
                'Schema URI Version Mismatch',
                `The document declares schema_version '${schemaVersion}' but its $schema URI does not point to ${expectedSchemaSuffix}.`,
                '/$schema',
                { schema_version: schemaVersion, schema: declaredSchemaUri },
                [`Set $schema to a matching URI such as "https://universalautomation.wiki/workspec/v${schemaVersion}.schema.json", or omit it.`]
            ));
        }

        if (Object.prototype.hasOwnProperty.call(root, 'assets') || Object.prototype.hasOwnProperty.call(simulation, 'assets')) {
            const instance = Object.prototype.hasOwnProperty.call(root, 'assets') ? '/assets' : '/simulation/assets';
            problems.push(buildProblem(
                'schema.integrity.embedded_assets',
                'error',
                'Embedded Assets Are Not Allowed',
                'WorkSpec v2 stores project asset IDs only. Uploaded file bytes must remain in project asset storage.',
                instance,
                { field: instance.slice(1) },
                ['Remove the embedded assets object.', 'Upload files through the project Assets workspace and reference their asset IDs from WorkSpec.']
            ));
        }

        // Required top-level sections
        if (!isPlainObject(simulation.meta)) {
            problems.push(buildProblem(
                'schema.integrity.missing_meta',
                'error',
                'Missing Meta Section',
                "Missing required object 'simulation.meta'.",
                '/simulation/meta',
                { field: 'meta' },
                ['Add simulation.meta with required fields: title, description, domain.']
            ));
        } else {
            const meta = simulation.meta;
            const missingFields = [];
            for (const key of ['title', 'description', 'domain']) {
                if (!safeTrim(meta[key])) missingFields.push(key);
            }

            if (missingFields.length > 0) {
                problems.push(buildProblem(
                    'schema.integrity.missing_meta_fields',
                    'error',
                    'Missing Meta Fields',
                    `simulation.meta is missing required field(s): ${missingFields.join(', ')}.`,
                    '/simulation/meta',
                    { missing: missingFields },
                    ['Add the missing meta fields: title, description, domain.']
                ));
            }

            if (Object.prototype.hasOwnProperty.call(meta, 'article_title')) {
                problems.push(buildProblem(
                    'schema.integrity.disallowed_meta_field',
                    'error',
                    'Disallowed Meta Field',
                    "Legacy field 'meta.article_title' is not allowed in WorkSpec 2.1. Use 'meta.title' instead.",
                    '/simulation/meta/article_title',
                    { field: 'article_title' },
                    ['Remove meta.article_title.', 'Rename meta.article_title to meta.title.']
                ));
            }

            const createdAt = meta.created_at;
            const updatedAt = meta.updated_at;
            const createdDate = createdAt === undefined ? null : parseStrictIsoDateTime(createdAt);
            const updatedDate = updatedAt === undefined ? null : parseStrictIsoDateTime(updatedAt);
            if (createdAt !== undefined && !createdDate) {
                problems.push(buildProblem(
                    'schema.integrity.invalid_metadata_timestamp',
                    'error',
                    'Invalid Metadata Timestamp',
                    'meta.created_at must be a real RFC 3339 date-time with an explicit timezone.',
                    '/simulation/meta/created_at',
                    { value: createdAt },
                    ['Use a value such as "2026-09-03T09:30:00Z".']
                ));
            }
            if (updatedAt !== undefined && !updatedDate) {
                problems.push(buildProblem(
                    'schema.integrity.invalid_metadata_timestamp',
                    'error',
                    'Invalid Metadata Timestamp',
                    'meta.updated_at must be a real RFC 3339 date-time with an explicit timezone.',
                    '/simulation/meta/updated_at',
                    { value: updatedAt },
                    ['Use a value such as "2026-09-03T09:30:00Z".']
                ));
            }
            if (createdDate && updatedDate && updatedDate.getTime() < createdDate.getTime()) {
                problems.push(buildProblem(
                    'schema.integrity.metadata_order',
                    'error',
                    'Metadata Timestamps Out Of Order',
                    'meta.updated_at cannot be earlier than meta.created_at.',
                    '/simulation/meta',
                    { created_at: createdAt, updated_at: updatedAt },
                    ['Set updated_at to the same time or a later time than created_at.']
                ));
            }
        }

        const configRequired = schemaVersion === '2.0';
        if ((configRequired && !isPlainObject(simulation.config)) || (simulation.config !== undefined && !isPlainObject(simulation.config))) {
            problems.push(buildProblem(
                configRequired ? 'schema.integrity.missing_config' : 'schema.integrity.invalid_config',
                'error',
                configRequired ? 'Missing Config Section' : 'Invalid Config Section',
                configRequired ? "Missing required object 'simulation.config'." : "simulation.config must be an object when provided.",
                '/simulation/config',
                { field: 'config' },
                configRequired ? ['Add simulation.config with the required legacy fields.'] : ['Remove simulation.config, or set it to an object.']
            ));
        }

        const config = isPlainObject(simulation.config) ? simulation.config : {};
        const normalizedTimeUnit = config.time_unit === undefined && !configRequired ? 'minutes' : normalizeTimeUnit(config.time_unit);
        if (config.time_unit !== undefined && !normalizedTimeUnit) {
            problems.push(buildProblem(
                'schema.integrity.invalid_time_unit',
                'error',
                'Invalid Time Unit',
                "simulation.config.time_unit must be one of: seconds, minutes, hours.",
                '/simulation/config/time_unit',
                { value: config.time_unit },
                ['Set time_unit to "seconds", "minutes", or "hours".']
            ));
        }

        for (const key of ['start_time', 'end_time']) {
            const raw = config[key];
            if ((configRequired && (typeof raw !== 'string' || !safeTrim(raw))) || (raw !== undefined && (typeof raw !== 'string' || !safeTrim(raw)))) {
                problems.push(buildProblem(
                    'schema.integrity.missing_config_field',
                    'error',
                    raw === undefined || raw === null ? 'Missing Config Field' : 'Invalid Config Field',
                    raw === undefined || raw === null
                        ? `simulation.config.${key} is required.`
                        : `simulation.config.${key} must be a non-empty time string, but it is ${describeValue(raw)}.`,
                    toJsonPointer(['simulation', 'config', key]),
                    { field: key, value: raw },
                    [`Set ${key} to a time in quotes, such as "09:00" (HH:MM) or an ISO 8601 date-time${configRequired ? '' : ', or remove it'}.`]
                ));
            } else if (raw !== undefined && !parseStrictTimeStringToMinutes(raw).ok && !isIsoDateTimeString(raw)) {
                problems.push(buildProblem(
                    'schema.integrity.invalid_config_value',
                    'error',
                    'Invalid Config Time',
                    `simulation.config.${key} must be HH:MM, HH:MM:SS, or a strict ISO 8601 date-time.`,
                    toJsonPointer(['simulation', 'config', key]),
                    { field: key, value: raw },
                    [`Use a value such as "08:00" or "2026-09-03T08:00:00Z" for ${key}.`]
                ));
            }
        }

        for (const key of ['currency', 'locale']) {
            const raw = config[key];
            if ((configRequired && (typeof raw !== 'string' || !safeTrim(raw))) || (raw !== undefined && (typeof raw !== 'string' || !safeTrim(raw)))) {
                problems.push(buildProblem(
                    'schema.integrity.missing_config_field',
                    'error',
                    raw === undefined || raw === null ? 'Missing Config Field' : 'Invalid Config Field',
                    raw === undefined || raw === null
                        ? `simulation.config.${key} is required.`
                        : `simulation.config.${key} must be a non-empty text value, but it is ${describeValue(raw)}.`,
                    toJsonPointer(['simulation', 'config', key]),
                    { field: key, value: raw },
                    [`Set ${key} in quotes (currency: ISO 4217 such as "USD", locale: BCP 47 such as "en-GB")${configRequired ? '' : ', or remove it'}.`]
                ));
            } else if (raw !== undefined) {
                const valid = key === 'currency'
                    ? /^[A-Z]{3}$/.test(raw.trim())
                    : /^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/.test(raw.trim());
                if (!valid) {
                    problems.push(buildProblem(
                        'schema.integrity.invalid_config_value',
                        'error',
                        'Invalid Config Value',
                        `simulation.config.${key} is not a valid ${key === 'currency' ? 'ISO 4217 currency code' : 'BCP 47-style locale tag'}.`,
                        toJsonPointer(['simulation', 'config', key]),
                        { field: key, value: raw },
                        [key === 'currency' ? 'Use a three-letter uppercase code such as "USD".' : 'Use a locale such as "en-US" or "zh-Hans-CN".']
                    ));
                }
            }
        }

        if (config.timezone !== undefined && !isValidTimezone(config.timezone)) {
            problems.push(buildProblem(
                'schema.integrity.invalid_timezone',
                'error',
                'Invalid Timezone',
                'simulation.config.timezone must be a valid IANA timezone identifier.',
                '/simulation/config/timezone',
                { value: config.timezone },
                ['Use a value such as "UTC" or "Europe/London".']
            ));
        }

        validateMultiPeriodConfiguration(simulation, problems);

        // world/process structure
        if (!isPlainObject(simulation.world)) {
            problems.push(buildProblem(
                'schema.integrity.missing_world',
                'error',
                'Missing World Section',
                "Missing required object 'simulation.world'.",
                '/simulation/world',
                { field: 'world' },
                ['Add simulation.world with required world.objects and optional world.layout.']
            ));
        }

        if (!isPlainObject(simulation.process)) {
            problems.push(buildProblem(
                'schema.integrity.missing_process',
                'error',
                'Missing Process Section',
                "Missing required object 'simulation.process'.",
                '/simulation/process',
                { field: 'process' },
                ['Add simulation.process with required process.tasks and optional process.recipes.']
            ));
        }

        const world = isPlainObject(simulation.world) ? simulation.world : {};
        const process = isPlainObject(simulation.process) ? simulation.process : {};

        const legacyLayout = isPlainObject(simulation.layout) ? simulation.layout : null;
        const legacyObjects = Array.isArray(simulation.objects) ? simulation.objects : null;
        const legacyTasks = Array.isArray(simulation.tasks) ? simulation.tasks : null;
        const legacyRecipes = isPlainObject(simulation.recipes) ? simulation.recipes : null;

        const objectsFromWorld = Array.isArray(world.objects) ? world.objects : null;
        const tasksFromProcess = Array.isArray(process.tasks) ? process.tasks : null;
        const layoutForLocations = isPlainObject(world.layout) ? world.layout : (legacyLayout || {});

        const objects = objectsFromWorld !== null ? objectsFromWorld : legacyObjects;
        const tasks = tasksFromProcess !== null ? tasksFromProcess : legacyTasks;

        const objectsBasePtr = (objects === objectsFromWorld)
            ? ['simulation', 'world', 'objects']
            : ['simulation', 'objects'];
        const tasksBasePtr = (tasks === tasksFromProcess)
            ? ['simulation', 'process', 'tasks']
            : ['simulation', 'tasks'];
        const tasksBaseInstance = toJsonPointer(tasksBasePtr);

        if (!objectsFromWorld) {
            problems.push(buildProblem(
                'schema.integrity.invalid_world_objects',
                'error',
                'Invalid World Objects',
                "simulation.world.objects must be an array.",
                '/simulation/world/objects',
                { field: 'world.objects', value_type: typeof world.objects },
                ['Set simulation.world.objects to an array (use [] if empty).']
            ));
        }

        if (!tasksFromProcess) {
            problems.push(buildProblem(
                'schema.integrity.invalid_process_tasks',
                'error',
                'Invalid Process Tasks',
                "simulation.process.tasks must be an array.",
                '/simulation/process/tasks',
                { field: 'process.tasks', value_type: typeof process.tasks },
                ['Set simulation.process.tasks to an array (use [] if empty).']
            ));
        }

        // Stop early if basic structure is invalid
        if (!objects || !tasks || !normalizedTimeUnit) {
            return { ok: problems.every((p) => p.severity !== 'error'), problems };
        }

        const typeDefinitions = isPlainObject(simulation.type_definitions) ? simulation.type_definitions : null;
        const typeTraits = isPlainObject(simulation.type_traits) ? simulation.type_traits : {};
        const stateLibraries = isPlainObject(simulation.state_libraries) ? simulation.state_libraries : {};
        const stateLibraryStates = new Map();

        if (simulation.state_libraries !== undefined && !isPlainObject(simulation.state_libraries)) {
            problems.push(buildProblem(
                'state_visuals.integrity.invalid_libraries',
                'error',
                'Invalid State Libraries',
                'simulation.state_libraries must be an object keyed by library ID.',
                '/simulation/state_libraries',
                { value_type: typeof simulation.state_libraries },
                ['Set simulation.state_libraries to an object, or remove it when no state visuals are needed.']
            ));
        }

        for (const [libraryId, library] of Object.entries(stateLibraries)) {
            const libraryPtr = ['simulation', 'state_libraries', libraryId];
            if (!PLAIN_ID_RE.test(libraryId) || !isPlainObject(library)) {
                problems.push(buildProblem(
                    'state_visuals.integrity.invalid_library',
                    'error',
                    'Invalid State Library',
                    `State Library '${libraryId}' must use a snake_case ID and contain an object value.`,
                    toJsonPointer(libraryPtr),
                    { state_library: libraryId },
                    ['Use a snake_case library ID and provide states plus optional appearances.']
                ));
                continue;
            }

            const states = Array.isArray(library.states) ? library.states : [];
            const validStates = states.filter(state => typeof state === 'string' && safeTrim(state));
            const uniqueStates = new Set(validStates.map(safeTrim));
            stateLibraryStates.set(libraryId, uniqueStates);
            if (!states.length || validStates.length !== states.length || uniqueStates.size !== states.length) {
                problems.push(buildProblem(
                    'state_visuals.integrity.invalid_states',
                    'error',
                    'Invalid State Library States',
                    `State Library '${libraryId}' must define one or more unique, non-empty string states.`,
                    toJsonPointer(libraryPtr.concat(['states'])),
                    { state_library: libraryId },
                    ['Add a non-empty states array and remove blank or duplicate state names.']
                ));
            }

            if (library.appearances !== undefined && !isPlainObject(library.appearances)) {
                problems.push(buildProblem(
                    'state_visuals.integrity.invalid_appearances',
                    'error',
                    'Invalid State Library Appearances',
                    `State Library '${libraryId}' appearances must be an object.`,
                    toJsonPointer(libraryPtr.concat(['appearances'])),
                    { state_library: libraryId },
                    ['Set appearances to an object keyed by appearance ID.']
                ));
                continue;
            }

            for (const [appearanceId, mapping] of Object.entries(library.appearances || {})) {
                const appearancePtr = libraryPtr.concat(['appearances', appearanceId]);
                if (!PLAIN_ID_RE.test(appearanceId) || !isPlainObject(mapping)) {
                    problems.push(buildProblem(
                        'state_visuals.integrity.invalid_appearance',
                        'error',
                        'Invalid State Appearance',
                        `Appearance '${appearanceId}' in State Library '${libraryId}' must use a snake_case ID and contain a state-to-asset map.`,
                        toJsonPointer(appearancePtr),
                        { state_library: libraryId, appearance: appearanceId },
                        ['Use a snake_case appearance ID and map state names to uploaded asset IDs.']
                    ));
                    continue;
                }
                for (const [state, assetId] of Object.entries(mapping)) {
                    if (!uniqueStates.has(state) || typeof assetId !== 'string' || !safeTrim(assetId)) {
                        problems.push(buildProblem(
                            'state_visuals.integrity.invalid_mapping',
                            'error',
                            'Invalid State Visual Mapping',
                            `Appearance '${appearanceId}' maps unknown state '${state}' or has an empty asset ID.`,
                            toJsonPointer(appearancePtr.concat([state])),
                            { state_library: libraryId, appearance: appearanceId, state, asset_id: assetId },
                            ['Map only states declared by the library and use a non-empty uploaded asset ID.']
                        ));
                    }
                }
            }
        }
        const locationIds = new Set();
        const locations = layoutForLocations?.locations;
        if (Array.isArray(locations)) {
            for (let i = 0; i < locations.length; i += 1) {
                const loc = locations[i];
                if (isPlainObject(loc) && safeTrim(loc.id)) {
                    locationIds.add(safeTrim(loc.id));
                }
            }
        }

        const objectIds = new Set();
        const objectTypeById = new Map();
        const objectById = new Map();

        for (let i = 0; i < objects.length; i += 1) {
            const obj = objects[i];
            const objPtr = objectsBasePtr.concat([i]);

            if (!isPlainObject(obj)) {
                problems.push(buildProblem(
                    'object.integrity.invalid_object',
                    'error',
                    'Invalid Object',
                    `Object at index ${i} must be an object.`,
                    toJsonPointer(objPtr),
                    { index: i },
                    ['Replace this entry with a valid object containing id, type, and name.']
                ));
                continue;
            }

            const rawId = ensureString(obj.id);
            const rawType = safeTrim(obj.type);
            const rawName = safeTrim(obj.name);

            if (!rawId || !rawType || !rawName) {
                const missing = [];
                if (!rawId) missing.push('id');
                if (!rawType) missing.push('type');
                if (!rawName) missing.push('name');
                problems.push(buildProblem(
                    'object.integrity.missing_required_fields',
                    'error',
                    'Missing Object Fields',
                    `Object is missing required field(s): ${missing.join(', ')}.`,
                    toJsonPointer(objPtr),
                    { object_index: i, missing },
                    ['Ensure each object includes: id, type, name.']
                ));
                continue;
            }

            if (rawType.startsWith('_') || RESERVED_TYPE_NAMES.includes(rawType)) {
                problems.push(buildProblem(
                    'schema.integrity.disallowed_types',
                    'error',
                    'Disallowed Object Type',
                    `Object '${rawId}' uses reserved type '${rawType}', which is not allowed.`,
                    toJsonPointer(objPtr.concat(['type'])),
                    { object_id: rawId, type: rawType },
                    ['Use a non-reserved type name.', 'Avoid types: timeline_actors, any, unknown, and any type starting with underscore.']
                ));
            }

            if (Object.prototype.hasOwnProperty.call(DISALLOWED_TYPE_ALIASES, rawType)) {
                problems.push(buildProblem(
                    'object.integrity.disallowed_type_alias',
                    'error',
                    'Disallowed Type Alias',
                    `Object '${rawId}' uses legacy type alias '${rawType}'.`,
                    toJsonPointer(objPtr.concat(['type'])),
                    { object_id: rawId, type: rawType, suggested_type: DISALLOWED_TYPE_ALIASES[rawType] },
                    [`Use canonical type '${DISALLOWED_TYPE_ALIASES[rawType]}' instead of '${rawType}'.`]
                ));
            }

            const idParts = parseObjectIdParts(rawId);
            if (!idParts.ok) {
                problems.push(buildProblem(
                    'object.integrity.invalid_object_id',
                    'error',
                    'Invalid Object ID',
                    `Object id '${rawId}' is invalid. IDs must be snake_case, optionally namespaced as '{type}:{id}', max 250 chars.`,
                    toJsonPointer(objPtr.concat(['id'])),
                    { object_id: rawId },
                    ['Use snake_case IDs like "head_baker".', 'Optional namespacing is allowed: "actor:head_baker".']
                ));
            } else if (idParts.kind === 'namespaced' && idParts.namespace !== rawType) {
                problems.push(buildProblem(
                    'object.integrity.namespace_mismatch',
                    'error',
                    'Namespaced ID Type Mismatch',
                    `Object id '${rawId}' is namespaced as '${idParts.namespace}', but object.type is '${rawType}'. Namespace must match type exactly.`,
                    toJsonPointer(objPtr.concat(['id'])),
                    { object_id: rawId, namespace: idParts.namespace, type: rawType },
                    [`Change id to '${rawType}:${idParts.local}'.`, `Or change type to '${idParts.namespace}'.`]
                ));
            }

            if (objectIds.has(rawId)) {
                problems.push(buildProblem(
                    'object.integrity.duplicate_object_id',
                    'error',
                    'Duplicate Object ID',
                    `Duplicate object id '${rawId}'. Object IDs must be unique.`,
                    toJsonPointer(objPtr.concat(['id'])),
                    { object_id: rawId },
                    ['Rename one of the duplicate objects to a unique id.']
                ));
            } else {
                objectIds.add(rawId);
            }

            if (!BUILTIN_TYPES.includes(rawType) && (!typeDefinitions || !isPlainObject(typeDefinitions[rawType]))) {
                problems.push(buildProblem(
                    'object.integrity.missing_type_definition',
                    'error',
                    'Missing Type Definition',
                    `Object '${rawId}' uses custom type '${rawType}' but no corresponding simulation.type_definitions['${rawType}'] entry exists.`,
                    toJsonPointer(objPtr.concat(['type'])),
                    { object_id: rawId, type: rawType },
                    ['Add a type definition under simulation.type_definitions.', `Or change object.type to a built-in type: ${BUILTIN_TYPES.join(', ')}.`]
                ));
            }

            if (typeDefinitions && isPlainObject(typeDefinitions[rawType])) {
                const def = typeDefinitions[rawType];
                const extendsType = safeTrim(def.extends);
                if (!extendsType) {
                    problems.push(buildProblem(
                        'object.integrity.invalid_type_definition',
                        'error',
                        'Invalid Type Definition',
                        `Type definition '${rawType}' is missing required field 'extends'.`,
                        toJsonPointer(['simulation', 'type_definitions', rawType]),
                        { type: rawType },
                        ['Add "extends" (actor|equipment|resource|product|service|display|screen_element|digital_object).']
                    ));
                }
            }

            if (safeTrim(obj.location) && locationIds.size > 0 && !locationIds.has(safeTrim(obj.location))) {
                problems.push(buildProblem(
                    'object.reference.invalid_location',
                    'error',
                    'Invalid Location Reference',
                    `Object '${rawId}' references unknown location '${obj.location}'.`,
                    toJsonPointer(objPtr.concat(['location'])),
                    { object_id: rawId, location: obj.location },
                    ['Fix the location id to one defined in simulation.world.layout.locations.', 'Or add this location to the layout.']
                ));
            }

            const props = isPlainObject(obj.properties) ? obj.properties : {};
            if (isQuantifiableType(rawType, typeDefinitions)) {
                const q = props.quantity;
                if (typeof q !== 'number' || !Number.isFinite(q) || q < 0) {
                    problems.push(buildProblem(
                        'object.integrity.missing_required_properties',
                        'error',
                        'Missing Required Properties',
                        `Quantifiable object '${rawId}' must have numeric properties.quantity >= 0.`,
                        toJsonPointer(objPtr.concat(['properties', 'quantity'])),
                        { object_id: rawId, type: rawType, quantity: q },
                        ['Add properties.quantity as a non-negative number.']
                    ));
                }
            }

            if (isStatefulType(rawType, typeDefinitions)) {
                const state = props.state;
                if (typeof state !== 'string' || !safeTrim(state)) {
                    problems.push(buildProblem(
                        'object.integrity.missing_required_properties',
                        'error',
                        'Missing Required Properties',
                        `Stateful object '${rawId}' must have string properties.state.`,
                        toJsonPointer(objPtr.concat(['properties', 'state'])),
                        { object_id: rawId, type: rawType },
                        ['Add properties.state (example: "available", "running", "clean").']
                    ));
                }
            }

            const stateLibraryId = safeTrim(obj.state_library);
            const appearanceId = safeTrim(obj.appearance);
            if (obj.state_library !== undefined && !stateLibraryId) {
                problems.push(buildProblem(
                    'state_visuals.reference.invalid_library',
                    'error',
                    'Invalid State Library Reference',
                    `Object '${rawId}' has an empty state_library reference.`,
                    toJsonPointer(objPtr.concat(['state_library'])),
                    { object_id: rawId },
                    ['Select a defined State Library or remove state_library.']
                ));
            } else if (stateLibraryId && !stateLibraryStates.has(stateLibraryId)) {
                problems.push(buildProblem(
                    'state_visuals.reference.unknown_library',
                    'error',
                    'Unknown State Library',
                    `Object '${rawId}' references unknown State Library '${stateLibraryId}'.`,
                    toJsonPointer(objPtr.concat(['state_library'])),
                    { object_id: rawId, state_library: stateLibraryId },
                    ['Select a State Library defined in simulation.state_libraries.']
                ));
            } else if (stateLibraryId) {
                const allowedStates = stateLibraryStates.get(stateLibraryId);
                const objectState = safeTrim(props.state);
                if (!objectState || !allowedStates.has(objectState)) {
                    problems.push(buildProblem(
                        'state_visuals.reference.invalid_state',
                        'error',
                        'State Outside State Library',
                        `Object '${rawId}' state '${objectState}' is not defined by State Library '${stateLibraryId}'.`,
                        toJsonPointer(objPtr.concat(['properties', 'state'])),
                        { object_id: rawId, state_library: stateLibraryId, state: objectState },
                        ['Choose one of the states declared by the selected State Library.']
                    ));
                }

                if (obj.appearance !== undefined && !appearanceId) {
                    problems.push(buildProblem(
                        'state_visuals.reference.invalid_appearance',
                        'error',
                        'Invalid Appearance Reference',
                        `Object '${rawId}' has an empty appearance reference.`,
                        toJsonPointer(objPtr.concat(['appearance'])),
                        { object_id: rawId, state_library: stateLibraryId },
                        ['Select a defined appearance or remove appearance.']
                    ));
                } else if (appearanceId && !(
                    isPlainObject(stateLibraries[stateLibraryId]?.appearances)
                    && Object.prototype.hasOwnProperty.call(stateLibraries[stateLibraryId].appearances, appearanceId)
                    && isPlainObject(stateLibraries[stateLibraryId].appearances[appearanceId])
                )) {
                    problems.push(buildProblem(
                        'state_visuals.reference.unknown_appearance',
                        'error',
                        'Unknown State Appearance',
                        `Object '${rawId}' references unknown appearance '${appearanceId}' in State Library '${stateLibraryId}'.`,
                        toJsonPointer(objPtr.concat(['appearance'])),
                        { object_id: rawId, state_library: stateLibraryId, appearance: appearanceId },
                        ['Select an appearance defined by the selected State Library.']
                    ));
                }
            } else if (appearanceId) {
                problems.push(buildProblem(
                    'state_visuals.reference.appearance_without_library',
                    'error',
                    'Appearance Without State Library',
                    `Object '${rawId}' sets appearance '${appearanceId}' without a state_library.`,
                    toJsonPointer(objPtr.concat(['appearance'])),
                    { object_id: rawId, appearance: appearanceId },
                    ['Select a State Library or remove appearance.']
                ));
            }

            objectTypeById.set(rawId, rawType);
            objectById.set(rawId, obj);
        }

        const taskIds = new Set();
        const taskById = new Map();
        const taskIndexById = new Map();
        const taskTiming = new Map(); // id -> { startMinutes, endMinutes } (for time/daytime tasks)
        const taskMillis = new Map(); // id -> { startMillis, endMillis } (for datetime tasks)

        const referencedObjectIds = new Set();
        const recipeDefinitions = isPlainObject(process.recipes)
            ? process.recipes
            : (legacyRecipes || null);

        // Object lifecycle (create/delete): allow references to objects created via action:create.
        // Temporal existence checks are performed later using chronological replay.
        const createdObjectIds = new Set();
        for (let i = 0; i < tasks.length; i += 1) {
            const task = tasks[i];
            if (!isPlainObject(task) || !Array.isArray(task.interactions)) continue;
            for (let j = 0; j < task.interactions.length; j += 1) {
                const interaction = task.interactions[j];
                if (!isPlainObject(interaction)) continue;
                if (safeTrim(interaction.action) !== 'create') continue;
                if (!isPlainObject(interaction.object)) continue;
                const createdId = safeTrim(interaction.object.id);
                if (createdId) createdObjectIds.add(createdId);
            }
        }
        const knownObjectIds = new Set([...objectIds, ...createdObjectIds]);

        for (let i = 0; i < tasks.length; i += 1) {
            const task = tasks[i];
            const taskPtr = tasksBasePtr.concat([i]);

            if (!isPlainObject(task)) {
                problems.push(buildProblem(
                    'task.integrity.invalid_task',
                    'error',
                    'Invalid Task',
                    `Task at index ${i} must be an object.`,
                    toJsonPointer(taskPtr),
                    { index: i },
                    ['Replace this entry with a valid task containing id, actor_id, start, duration.']
                ));
                continue;
            }

            const rawId = safeTrim(task.id);
            const rawActorId = ensureString(task.actor_id);
            const hasActorExpression = task.actor_id !== undefined
                && task.actor_id !== null
                && !(typeof task.actor_id === 'string' && !safeTrim(task.actor_id));

            if (!rawId) {
                problems.push(buildProblem(
                    'task.integrity.invalid_task_id',
                    'error',
                    'Invalid Task ID',
                    `Task at index ${i} is missing id.`,
                    toJsonPointer(taskPtr.concat(['id'])),
                    { task_index: i },
                    ['Add a unique snake_case id to this task.']
                ));
                continue;
            }

            if (!PLAIN_ID_RE.test(rawId)) {
                problems.push(buildProblem(
                    'task.integrity.invalid_task_id',
                    'error',
                    'Invalid Task ID',
                    `Task id '${rawId}' is invalid. Task IDs must be snake_case (no namespaces).`,
                    toJsonPointer(taskPtr.concat(['id'])),
                    { task_id: rawId },
                    ['Use snake_case IDs like "mix_dough".']
                ));
            }

            if (taskIds.has(rawId)) {
                problems.push(buildProblem(
                    'task.integrity.duplicate_task_id',
                    'error',
                    'Duplicate Task ID',
                    `Duplicate task id '${rawId}'. Task IDs must be unique.`,
                    toJsonPointer(taskPtr.concat(['id'])),
                    { task_id: rawId },
                    ['Rename one of the duplicate tasks to a unique id.']
                ));
            } else {
                taskIds.add(rawId);
            }

            taskById.set(rawId, task);
            taskIndexById.set(rawId, i);

            if (!hasActorExpression) {
                problems.push(buildProblem(
                    'task.reference.invalid_actor',
                    'error',
                    'Invalid Actor Reference',
                    `Task '${rawId}' is missing actor_id.`,
                    toJsonPointer(taskPtr.concat(['actor_id'])),
                    { task_id: rawId },
                    ['Set actor_id to an existing performer object id (actor, equipment, or service).']
                ));
            } else if (schemaVersion === '2.2' && !isValidPerformerExpressionShape(task.actor_id)) {
                problems.push(buildProblem(
                    'task.reference.invalid_actor',
                    'error',
                    'Invalid Performer Expression',
                    `Task '${rawId}' has a malformed actor_id performer expression.`,
                    toJsonPointer(taskPtr.concat(['actor_id'])),
                    { task_id: rawId },
                    ['Use a literal performer ID, compact string reference, structured string reference, or select_member expression.']
                ));
            } else if (typeof task.actor_id === 'string' && !knownObjectIds.has(rawActorId) && schemaVersion !== '2.2') {
                problems.push(buildProblem(
                    'task.reference.invalid_actor',
                    'error',
                    'Invalid Actor Reference',
                    `Task '${rawId}' references unknown actor_id '${rawActorId}'.`,
                    toJsonPointer(taskPtr.concat(['actor_id'])),
                    { task_id: rawId, actor_id: rawActorId },
                    ['Fix the actor_id to match an object id in simulation.world.objects.', 'Add the missing object to world.objects.', 'Or create the object earlier via action:create.']
                ));
            } else if (typeof task.actor_id === 'string' && objectTypeById.has(rawActorId) && !isPerformerType(objectTypeById.get(rawActorId), typeDefinitions, typeTraits)) {
                problems.push(buildProblem(
                    'task.reference.invalid_actor',
                    'error',
                    'Invalid Actor Reference',
                    `Task '${rawId}' actor_id '${rawActorId}' references an object that cannot perform tasks (type: '${objectTypeById.get(rawActorId)}').`,
                    toJsonPointer(taskPtr.concat(['actor_id'])),
                    { task_id: rawId, actor_id: rawActorId, type: objectTypeById.get(rawActorId) },
                    ['Use actor/equipment/service objects as actor_id.', 'Change the referenced object type to a performer type if appropriate.']
                ));
            }

            if (schemaVersion !== '2.2' && hasActorExpression && typeof task.actor_id !== 'string') {
                problems.push(buildProblem(
                    'task.reference.invalid_actor',
                    'warning',
                    'Invalid Actor Reference',
                    `Task '${rawId}' actor_id must be a performer id in quotes, but it is ${describeValue(task.actor_id)}.`,
                    toJsonPointer(taskPtr.concat(['actor_id'])),
                    { task_id: rawId, actor_id: task.actor_id },
                    ['Set actor_id to the id of an actor, equipment or service object, for example "actor_id": "baker".']
                ));
            }

            const hasDependencies = (Array.isArray(task.depends_on) && task.depends_on.length > 0)
                || (isPlainObject(task.depends_on) && ['all', 'any'].some((key) => Array.isArray(task.depends_on[key]) && task.depends_on[key].length > 0));
            const startParse = task.start === undefined && hasDependencies
                ? { ok: false, derived: true }
                : parseTaskStart(task.start);
            if (!startParse.ok && !startParse.derived) {
                const suggestions = [
                    'Use strict time strings like "09:30" (zero-padded).',
                    'Use "HH:MM:SS" if you need seconds.',
                    'Use ISO 8601 date-time strings (e.g., "2026-02-03T09:30:00Z").',
                    'For multi-day: use { "day": 2, "time": "09:30" }.'
                ];
                problems.push(buildProblem(
                    'task.integrity.invalid_start_time',
                    'error',
                    'Invalid Start Time Format',
                    `Task '${rawId}' has invalid start value.`,
                    toJsonPointer(taskPtr.concat(['start'])),
                    { task_id: rawId, value: task.start, reason: startParse.reason || startParse.kind },
                    suggestions
                ));
            }

            const durationParse = parseDurationToMinutes(task.duration, normalizedTimeUnit);
            if (durationParse.ok && typeof task.duration === 'string' && /^P.*T$/i.test(task.duration.trim())) {
                problems.push(buildProblem(
                    'task.integrity.invalid_duration',
                    'warning',
                    'Incomplete ISO 8601 Duration',
                    `Task '${rawId}' duration '${task.duration}' ends with "T" but has no hours, minutes or seconds after it. It is read as ${durationParse.minutes} minutes.`,
                    toJsonPointer(taskPtr.concat(['duration'])),
                    { task_id: rawId, duration: task.duration },
                    [`Remove the trailing "T" (use "${task.duration.trim().slice(0, -1)}"), or add a time part such as "${task.duration.trim()}2H".`]
                ));
            }
            if (!durationParse.ok) {
                problems.push(buildProblem(
                    'task.integrity.invalid_duration',
                    'error',
                    'Invalid Task Duration',
                    `Task '${rawId}' has invalid duration ${describeValue(task.duration)}. Duration must be a positive integer (uses config.time_unit), ISO 8601 (PT30M), or shorthand (30m, 1h, 1d, 10s, 1w, 1M).`,
                    toJsonPointer(taskPtr.concat(['duration'])),
                    { task_id: rawId, duration: task.duration },
                    ['Use a positive integer for duration (e.g., 30).', 'Or use "PT30M" / "30m" / "1h".']
                ));
            }

            if (startParse.ok && durationParse.ok) {
                if (startParse.kind === 'datetime') {
                    const endMillis = startParse.startMillis + (durationParse.minutes * 60 * 1000);
                    taskMillis.set(rawId, { startMillis: startParse.startMillis, endMillis, index: i });
                } else {
                    const startMinutes = startParse.startMinutes;
                    const endMinutes = startMinutes + durationParse.minutes;
                    taskTiming.set(rawId, { startMinutes, endMinutes, index: i });
                }
            }

            if (safeTrim(task.location) && locationIds.size > 0 && !locationIds.has(safeTrim(task.location))) {
                problems.push(buildProblem(
                    'object.reference.invalid_location',
                    'error',
                    'Invalid Location Reference',
                    `Task '${rawId}' references unknown location '${task.location}'.`,
                    toJsonPointer(taskPtr.concat(['location'])),
                    { task_id: rawId, location: task.location },
                    ['Fix the task location id to one defined in simulation.world.layout.locations.', 'Or add this location to the layout.']
                ));
            }

            // depends_on validation (array or {all, any})
            const depends = task.depends_on;
            const depIds = [];
            const depPointers = [];
            if (Array.isArray(depends)) {
                depends.forEach((dep, depIndex) => { depIds.push(dep); depPointers.push(taskPtr.concat(['depends_on', depIndex])); });
            } else if (isPlainObject(depends)) {
                for (const group of ['all', 'any']) {
                    if (Array.isArray(depends[group])) {
                        depends[group].forEach((dep, depIndex) => { depIds.push(dep); depPointers.push(taskPtr.concat(['depends_on', group, depIndex])); });
                    } else if (depends[group] !== undefined) {
                        problems.push(buildProblem(
                            'task.reference.invalid_dependency',
                            'warning',
                            'Dependency Group Ignored',
                            `Task '${rawId}' depends_on.${group} is not an array, so it is ignored.`,
                            toJsonPointer(taskPtr.concat(['depends_on', group])),
                            { task_id: rawId, group, value: depends[group] },
                            [`Write depends_on.${group} as an array, for example { "${group}": [${JSON.stringify(typeof depends[group] === 'string' ? depends[group] : 'task_id')}] }.`]
                        ));
                    }
                }
            } else if (depends !== undefined && depends !== null) {
                problems.push(buildProblem(
                    'task.reference.invalid_dependency',
                    'error',
                    'Invalid Dependency Format',
                    `Task '${rawId}' depends_on must be an array of task ids or an object with "all"/"any" arrays.`,
                    toJsonPointer(taskPtr.concat(['depends_on'])),
                    { task_id: rawId, depends_on: depends },
                    ['Use "depends_on": ["task_a", "task_b"] or { "all": [...], "any": [...] }.']
                ));
            }

            for (let depIndex = 0; depIndex < depIds.length; depIndex += 1) {
                const dep = depIds[depIndex];
                const depPointer = depPointers[depIndex] || taskPtr.concat(['depends_on']);
                if (typeof dep !== 'string' || !safeTrim(dep)) {
                    problems.push(buildProblem(
                        'task.reference.invalid_dependency',
                        'error',
                        'Invalid Dependency Reference',
                        `Task '${rawId}' has a depends_on entry that is not a string id.`,
                        toJsonPointer(depPointer),
                        { task_id: rawId, dependency: dep },
                        ['Replace this dependency entry with a valid task id string.']
                    ));
                    continue;
                }

                if (safeTrim(dep) === rawId) {
                    problems.push(buildProblem(
                        'task.reference.invalid_dependency',
                        'error',
                        'Self-Referencing Dependency',
                        `Task '${rawId}' cannot depend on itself.`,
                        toJsonPointer(depPointer),
                        { task_id: rawId, dependency: dep },
                        ['Remove the self-reference from depends_on.']
                    ));
                }
            }

            // Interactions validation
            const interactions = task.interactions;
            const executableFields = ['interactions', 'equipment_interactions', 'consumes', 'produces'].filter((field) => Object.prototype.hasOwnProperty.call(task, field));
            if (schemaVersion === '2.2' && executableFields.length) {
                problems.push(buildProblem(
                    'starting_state.behaviour.disallowed',
                    'error',
                    'Executable Behaviour In Starting State',
                    `Task '${rawId}' contains executable behaviour (${executableFields.join(', ')}). WorkSpec 2 Starting State is declarative; author effects in changes.workspec.js.`,
                    toJsonPointer(taskPtr.concat([executableFields[0]])),
                    { task_id: rawId, fields: executableFields },
                    ['Move task effects to changes.workspec.js using WorkSpec.task(...).']
                ));
            }
            if (schemaVersion !== '2.2' && interactions !== undefined && !Array.isArray(interactions)) {
                problems.push(buildProblem(
                    'task.integrity.invalid_interactions',
                    'error',
                    'Invalid Interactions',
                    `Task '${rawId}' interactions must be an array.`,
                    toJsonPointer(taskPtr.concat(['interactions'])),
                    { task_id: rawId },
                    ['Set interactions to an array (use [] if none).']
                ));
            }

            if (schemaVersion !== '2.2' && Array.isArray(interactions)) {
                for (let j = 0; j < interactions.length; j += 1) {
                    const interaction = interactions[j];
                    const interactionPtr = taskPtr.concat(['interactions', j]);

                    if (!isPlainObject(interaction)) {
                        problems.push(buildProblem(
                            'task.integrity.invalid_interaction',
                            'error',
                            'Invalid Interaction',
                            `Task '${rawId}' has an interaction at index ${j} that is not an object.`,
                            toJsonPointer(interactionPtr),
                            { task_id: rawId, interaction_index: j },
                            ['Replace this entry with a valid interaction object.']
                        ));
                        continue;
                    }

                    if (Object.prototype.hasOwnProperty.call(interaction, 'object_id')) {
                        problems.push(buildProblem(
                            'task.integrity.legacy_field',
                            'error',
                            'Legacy Interaction Field',
                            `Task '${rawId}' uses legacy field 'object_id'. WorkSpec v2 requires 'target_id'.`,
                            toJsonPointer(interactionPtr.concat(['object_id'])),
                            { task_id: rawId, legacy_field: 'object_id' },
                            ['Rename object_id to target_id.']
                        ));
                    }

                    if (Object.prototype.hasOwnProperty.call(interaction, 'revert_after')) {
                        problems.push(buildProblem(
                            'task.integrity.legacy_field',
                            'error',
                            'Legacy Interaction Field',
                            `Task '${rawId}' uses legacy field 'revert_after'. WorkSpec v2 requires 'temporary'.`,
                            toJsonPointer(interactionPtr.concat(['revert_after'])),
                            { task_id: rawId, legacy_field: 'revert_after' },
                            ['Rename revert_after to temporary.']
                        ));
                    }

                    const action = safeTrim(interaction.action);
                    const targetId = ensureString(interaction.target_id);

                    if (action) {
                        if (action !== 'create' && action !== 'delete') {
                            problems.push(buildProblem(
                                'task.integrity.invalid_interaction_action',
                                'error',
                                'Invalid Interaction Action',
                                `Task '${rawId}' has invalid interaction.action '${action}'. Supported actions: create, delete.`,
                                toJsonPointer(interactionPtr.concat(['action'])),
                                { task_id: rawId, action },
                                ['Use action "create" or "delete".', 'Remove action to use property_changes interactions.']
                            ));
                        }

                        if (action === 'create') {
                            if (!isPlainObject(interaction.object)) {
                                problems.push(buildProblem(
                                    'task.integrity.invalid_interaction',
                                    'error',
                                    'Invalid Create Interaction',
                                    `Task '${rawId}' create interaction requires an 'object' field.`,
                                    toJsonPointer(interactionPtr),
                                    { task_id: rawId, action },
                                    ['Add an object field containing the new object definition.']
                                ));
                            }
                        }

                        if (action === 'delete') {
                            if (!safeTrim(targetId)) {
                                problems.push(buildProblem(
                                    'task.integrity.invalid_interaction',
                                    'error',
                                    'Invalid Delete Interaction',
                                    `Task '${rawId}' delete interaction requires 'target_id'.`,
                                    toJsonPointer(interactionPtr),
                                    { task_id: rawId, action },
                                    ['Add target_id to indicate which object is deleted.']
                                ));
                            }
                        }
                    } else {
                        // Property change interaction
                        if (!safeTrim(targetId)) {
                            problems.push(buildProblem(
                                'task.integrity.invalid_interaction',
                                'error',
                                'Invalid Interaction',
                                `Task '${rawId}' interaction is missing target_id.`,
                                toJsonPointer(interactionPtr.concat(['target_id'])),
                                { task_id: rawId, interaction_index: j },
                                ['Add target_id referencing an existing object.']
                            ));
                        }

                        if (!isPlainObject(interaction.property_changes)) {
                            problems.push(buildProblem(
                                'task.integrity.invalid_interaction',
                                'error',
                                'Invalid Interaction',
                                `Task '${rawId}' property-change interaction requires property_changes object.`,
                                toJsonPointer(interactionPtr.concat(['property_changes'])),
                                { task_id: rawId, interaction_index: j },
                                ['Add property_changes with one or more property operations.']
                            ));
                        }
                    }

                    if (safeTrim(targetId)) {
                        referencedObjectIds.add(targetId);
                        if (!knownObjectIds.has(targetId)) {
                            problems.push(buildProblem(
                                'task.integrity.invalid_object_reference',
                                'error',
                                'Invalid Object Reference',
                                `Task '${rawId}' references unknown object '${targetId}'.`,
                                toJsonPointer(interactionPtr.concat(['target_id'])),
                                { task_id: rawId, target_id: targetId },
                                ['Fix target_id to match an existing object id in simulation.world.objects.', 'Or create the object earlier via action:create.']
                            ));
                        }
                    }

                    if (isPlainObject(interaction.property_changes)) {
                        for (const [propertyName, op] of Object.entries(interaction.property_changes)) {
                            const operatorPtr = interactionPtr.concat(['property_changes', propertyName]);
                            validatePropertyOperator(
                                'interaction.operator',
                                op,
                                operatorPtr,
                                problems,
                                { task_id: rawId, target_id: targetId, property: propertyName }
                            );

                            if (propertyName === 'state' && isPlainObject(op)) {
                                const targetObject = objectById.get(targetId);
                                const stateLibraryId = safeTrim(targetObject?.state_library);
                                const allowedStates = stateLibraryStates.get(stateLibraryId);
                                if (allowedStates) {
                                    for (const operatorName of ['from', 'to', 'set']) {
                                        if (!Object.prototype.hasOwnProperty.call(op, operatorName)) continue;
                                        const stateValue = safeTrim(op[operatorName]);
                                        if (!allowedStates.has(stateValue)) {
                                            problems.push(buildProblem(
                                                'state_visuals.reference.invalid_interaction_state',
                                                'error',
                                                'Interaction State Outside State Library',
                                                `Task '${rawId}' sets state '${stateValue}' on '${targetId}', but that state is not defined by State Library '${stateLibraryId}'.`,
                                                toJsonPointer(operatorPtr.concat([operatorName])),
                                                { task_id: rawId, target_id: targetId, state_library: stateLibraryId, state: stateValue },
                                                ['Choose a state declared by the target object\'s State Library.']
                                            ));
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }

            // Track actor_id as object reference for unused-resource detection
            if (rawActorId) referencedObjectIds.add(rawActorId);
            if (Array.isArray(task.reservations)) {
                task.reservations.forEach((reservation) => {
                    if (isPlainObject(reservation) && typeof reservation.resource === 'string' && safeTrim(reservation.resource)) {
                        referencedObjectIds.add(safeTrim(reservation.resource));
                    }
                });
            }
        }

        // Validate dependency references now that we have taskIds
        for (let i = 0; i < tasks.length; i += 1) {
            const task = tasks[i];
            if (!isPlainObject(task)) continue;
            const rawId = safeTrim(task.id);
            if (!rawId) continue;
            const depends = task.depends_on;

            const collect = [];
            if (Array.isArray(depends)) for (const dep of depends) collect.push(dep);
            if (isPlainObject(depends)) {
                if (Array.isArray(depends.all)) for (const dep of depends.all) collect.push(dep);
                if (Array.isArray(depends.any)) for (const dep of depends.any) collect.push(dep);
            }

            for (const dep of collect) {
                const depId = safeTrim(dep);
                if (!depId) continue;
                if (!taskIds.has(depId)) {
                    problems.push(buildProblem(
                        'task.reference.invalid_dependency',
                        'error',
                        'Invalid Dependency Reference',
                        `Task '${rawId}' depends_on references unknown task '${depId}'.`,
                        toJsonPointer(tasksBasePtr.concat([i, 'depends_on'])),
                        { task_id: rawId, dependency_id: depId },
                        ['Fix the dependency id (typo), or add the missing task.']
                    ));
                }
            }
        }

        // Circular dependency detection (graph on ALL dependencies; any/all are both edges)
        const graph = new Map(); // taskId -> Set(depId)
        for (const id of taskIds) {
            graph.set(id, new Set());
        }
        for (let i = 0; i < tasks.length; i += 1) {
            const task = tasks[i];
            if (!isPlainObject(task)) continue;
            const id = safeTrim(task.id);
            if (!id) continue;
            const deps = new Set();
            const depends = task.depends_on;
            if (Array.isArray(depends)) {
                depends.forEach((d) => { if (safeTrim(d)) deps.add(safeTrim(d)); });
            } else if (isPlainObject(depends)) {
                if (Array.isArray(depends.all)) depends.all.forEach((d) => { if (safeTrim(d)) deps.add(safeTrim(d)); });
                if (Array.isArray(depends.any)) depends.any.forEach((d) => { if (safeTrim(d)) deps.add(safeTrim(d)); });
            }
            // Merge duplicate task ids so a duplicate cannot hide a cycle.
            const existingDeps = graph.get(id);
            if (existingDeps) deps.forEach((dep) => existingDeps.add(dep));
            else graph.set(id, deps);
        }

        // Iterative Tarjan: one Problem per group of mutually dependent tasks,
        // with one example cycle. Recursion overflowed on long chains, and one
        // Problem per back edge flooded dense graphs.
        {
            let nextIndex = 0;
            const indexOf = new Map();
            const lowLink = new Map();
            const onStack = new Set();
            const sccStack = [];
            const components = [];
            for (const root of graph.keys()) {
                if (indexOf.has(root)) continue;
                const work = [{ node: root, deps: [...graph.get(root)].filter((dep) => graph.has(dep)), cursor: 0 }];
                indexOf.set(root, nextIndex); lowLink.set(root, nextIndex); nextIndex += 1;
                sccStack.push(root); onStack.add(root);
                while (work.length) {
                    const frame = work[work.length - 1];
                    if (frame.cursor < frame.deps.length) {
                        const dep = frame.deps[frame.cursor];
                        frame.cursor += 1;
                        if (!indexOf.has(dep)) {
                            indexOf.set(dep, nextIndex); lowLink.set(dep, nextIndex); nextIndex += 1;
                            sccStack.push(dep); onStack.add(dep);
                            work.push({ node: dep, deps: [...graph.get(dep)].filter((next) => graph.has(next)), cursor: 0 });
                        } else if (onStack.has(dep)) {
                            lowLink.set(frame.node, Math.min(lowLink.get(frame.node), indexOf.get(dep)));
                        }
                        continue;
                    }
                    work.pop();
                    if (work.length) {
                        const parent = work[work.length - 1].node;
                        lowLink.set(parent, Math.min(lowLink.get(parent), lowLink.get(frame.node)));
                    }
                    if (lowLink.get(frame.node) === indexOf.get(frame.node)) {
                        const component = [];
                        let member;
                        do {
                            member = sccStack.pop();
                            onStack.delete(member);
                            component.push(member);
                        } while (member !== frame.node);
                        if (component.length > 1 || graph.get(frame.node).has(frame.node)) components.push(component.reverse());
                    }
                }
            }
            for (const component of components) {
                const members = new Set(component);
                const start = component[0];
                // Breadth-first search inside the group for a shortest example cycle.
                const previous = new Map([[start, null]]);
                const queue = [start];
                let closing = null;
                while (queue.length && !closing) {
                    const node = queue.shift();
                    for (const dep of graph.get(node)) {
                        if (!members.has(dep)) continue;
                        if (dep === start) { closing = node; break; }
                        if (!previous.has(dep)) { previous.set(dep, node); queue.push(dep); }
                    }
                }
                const path = [];
                for (let node = closing; node !== null && node !== undefined; node = previous.get(node)) path.unshift(node);
                const cycle = path.length ? path.concat([start]) : [start, start];
                problems.push(buildProblem(
                    'temporal.scheduling.circular_dependency',
                    'error',
                    'Circular Dependencies',
                    component.length > 2
                        ? `Circular dependency detected: ${cycle.join(' -> ')} (${component.length} tasks depend on each other in a loop).`
                        : `Circular dependency detected: ${cycle.join(' -> ')}`,
                    tasksBaseInstance,
                    { cycle, tasks: component.slice(0, 200), task_count: component.length },
                    ['Break the cycle by removing or rewriting one of the depends_on references.']
                ));
            }
        }

        // Object lifecycle semantics (best-effort, legacy inline-interaction documents only):
        // - Objects created via action:create become valid targets after the create interaction runs.
        // - References to objects after action:delete must error.
        //
        // Evaluated by replaying create/delete interactions in chronological order (task start time).
        if (schemaVersion !== '2.2') try {
            const tasksInOrderForLifecycle = [...taskTiming.entries()]
                .map(([taskId, timing]) => ({ taskId, ...timing }))
                .sort((a, b) => (a.startMinutes - b.startMinutes) || (a.index - b.index));

            const existing = new Set(objectIds); // objects currently "alive" at this point in time
            const everDefined = new Set(objectIds); // enforce unique IDs across the whole simulation
            const deletedBy = new Map(); // objectId -> { task_id, start_minutes }
            let pendingEndEvents = []; // { time, kind: 'create'|'delete', object_id, task_id, order }

            function applyEndEvents(upToTime) {
                if (pendingEndEvents.length === 0) return;
                const due = pendingEndEvents.filter((e) => typeof e.time === 'number' && e.time <= upToTime);
                if (due.length === 0) return;
                pendingEndEvents = pendingEndEvents.filter((e) => !(typeof e.time === 'number' && e.time <= upToTime));

                due.sort((a, b) => (a.time - b.time) || (a.order - b.order));
                for (const event of due) {
                    if (event.kind === 'create') {
                        existing.add(event.object_id);
                        deletedBy.delete(event.object_id);
                    } else if (event.kind === 'delete') {
                        existing.delete(event.object_id);
                        deletedBy.set(event.object_id, { task_id: event.task_id, start_minutes: event.time });
                    }
                }
            }

            for (const entry of tasksInOrderForLifecycle) {
                applyEndEvents(entry.startMinutes);

                const task = taskById.get(entry.taskId);
                if (!task) continue;
                const taskIndex = taskIndexById.get(entry.taskId);
                const taskPtr = tasksBasePtr.concat([typeof taskIndex === 'number' ? taskIndex : entry.index]);

                const actorId = safeTrim(task.actor_id);
                if (actorId && knownObjectIds.has(actorId) && !existing.has(actorId)) {
                    const lastDelete = deletedBy.get(actorId);
                    const detail = lastDelete
                        ? `Task '${entry.taskId}' references '${actorId}' after it was deleted by task '${lastDelete.task_id}'.`
                        : `Task '${entry.taskId}' references '${actorId}' before it is created.`;

                    problems.push(buildProblem(
                        'object.reference.lifecycle_violation',
                        'error',
                        'Object Lifecycle Violation',
                        detail,
                        toJsonPointer(taskPtr.concat(['actor_id'])),
                        { task_id: entry.taskId, object_id: actorId, reference: 'actor_id', deleted_by: lastDelete ? lastDelete.task_id : null },
                        ['Move the reference to after the object is created.', 'Or remove/replace the reference.', 'If this is meant to be permanent, remove temporary from the create/delete interaction.']
                    ));
                }

                if (!Array.isArray(task.interactions)) continue;
                for (let j = 0; j < task.interactions.length; j += 1) {
                    const interaction = task.interactions[j];
                    if (!isPlainObject(interaction)) continue;
                    const interactionPtr = taskPtr.concat(['interactions', j]);

                    const action = safeTrim(interaction.action);
                    const isTemporary = interaction.temporary === true;

                    if (action === 'create') {
                        if (!isPlainObject(interaction.object)) continue;
                        const createdId = safeTrim(interaction.object.id);
                        if (!createdId) continue;

                        if (everDefined.has(createdId)) {
                            problems.push(buildProblem(
                                'object.integrity.duplicate_object_id',
                                'error',
                                'Duplicate Object ID',
                                `Task '${entry.taskId}' creates object id '${createdId}', but that id is already defined.`,
                                toJsonPointer(interactionPtr.concat(['object', 'id'])),
                                { task_id: entry.taskId, object_id: createdId },
                                ['Use a unique id for the created object.', 'If you meant to modify an existing object, remove action:create and use property_changes.']
                            ));
                        } else {
                            everDefined.add(createdId);
                        }

                        existing.add(createdId);
                        deletedBy.delete(createdId);

                        if (isTemporary && typeof entry.endMinutes === 'number' && Number.isFinite(entry.endMinutes)) {
                            pendingEndEvents.push({
                                time: entry.endMinutes,
                                kind: 'delete',
                                object_id: createdId,
                                task_id: entry.taskId,
                                order: (entry.index * 1000) + j
                            });
                        }

                        continue;
                    }

                    const targetId = safeTrim(interaction.target_id);
                    if (!targetId) continue;

                    if (knownObjectIds.has(targetId) && !existing.has(targetId)) {
                        const lastDelete = deletedBy.get(targetId);
                        const detail = lastDelete
                            ? `Task '${entry.taskId}' references '${targetId}' after it was deleted by task '${lastDelete.task_id}'.`
                            : `Task '${entry.taskId}' references '${targetId}' before it is created.`;

                        problems.push(buildProblem(
                            'object.reference.lifecycle_violation',
                            'error',
                            'Object Lifecycle Violation',
                            detail,
                            toJsonPointer(interactionPtr.concat(['target_id'])),
                            { task_id: entry.taskId, object_id: targetId, reference: 'target_id', deleted_by: lastDelete ? lastDelete.task_id : null },
                            ['Move the reference to after the object is created.', 'Or remove/replace the reference.', 'If this is meant to be permanent, remove temporary from the create/delete interaction.']
                        ));
                    }

                    if (action === 'delete') {
                        if (existing.has(targetId)) {
                            existing.delete(targetId);
                            deletedBy.set(targetId, { task_id: entry.taskId, start_minutes: entry.startMinutes });

                            if (isTemporary && typeof entry.endMinutes === 'number' && Number.isFinite(entry.endMinutes)) {
                                pendingEndEvents.push({
                                    time: entry.endMinutes,
                                    kind: 'create',
                                    object_id: targetId,
                                    task_id: entry.taskId,
                                    order: (entry.index * 1000) + j
                                });
                            }
                        }
                    }
                }
            }
        } catch (error) {
            problems.push(buildProblem(
                'object.reference.lifecycle_validation_error',
                'warning',
                'Lifecycle Validation Error',
                `Lifecycle validation encountered an internal error: ${error.message}`,
                tasksBaseInstance,
                { error: error.message },
                ['Retry validation.', 'If this persists, simplify create/delete interactions or report a bug.']
            ));
        }

        // Temporal actor overlap is a runtime claim in 2.2. Preserve the
        // authored inline schedule check for 2.0/2.1 documents.
        if (schemaVersion !== '2.2') {
            const tasksByActor = new Map(); // actorId -> [{taskId, start, end}]
            for (const [taskId, timing] of taskTiming.entries()) {
                const task = taskById.get(taskId);
                if (!task) continue;
                const actorId = ensureString(task.actor_id);
                if (!safeTrim(actorId)) continue;
                if (!tasksByActor.has(actorId)) tasksByActor.set(actorId, []);
                tasksByActor.get(actorId).push({ taskId, start: timing.startMinutes, end: timing.endMinutes, index: timing.index });
            }

            for (const [actorId, items] of tasksByActor.entries()) {
                items.sort((a, b) => (a.start - b.start) || (a.index - b.index));
                for (let i = 1; i < items.length; i += 1) {
                    const prev = items[i - 1];
                    const cur = items[i];
                    if (cur.start < prev.end) {
                        problems.push(buildProblem(
                            'temporal.scheduling.actor_overlap',
                            'error',
                            'Actor Overlap',
                            `Actor '${actorId}' has overlapping tasks: '${prev.taskId}' overlaps '${cur.taskId}'.`,
                            tasksBaseInstance,
                            { actor_id: actorId, task_a: prev.taskId, task_b: cur.taskId },
                            ['Adjust start times/durations to remove the overlap.', 'Assign one task to a different performer object.']
                        ));
                    }
                }
            }
        }

        // Authored dependency timing contradictions remain document-local.
        for (let i = 0; i < tasks.length; i += 1) {
            const task = tasks[i];
            if (!isPlainObject(task)) continue;
            const id = safeTrim(task.id);
            if (!id) continue;
            const timing = taskTiming.get(id);
            if (!timing) continue;
            if (!Object.prototype.hasOwnProperty.call(task, 'start')) continue;

            const depends = task.depends_on;
            const allDeps = [];
            const anyDeps = [];
            if (Array.isArray(depends)) {
                for (const d of depends) if (safeTrim(d)) allDeps.push(safeTrim(d));
            } else if (isPlainObject(depends)) {
                if (Array.isArray(depends.all)) for (const d of depends.all) if (safeTrim(d)) allDeps.push(safeTrim(d));
                if (Array.isArray(depends.any)) for (const d of depends.any) if (safeTrim(d)) anyDeps.push(safeTrim(d));
            }

            if (allDeps.length === 0 && anyDeps.length === 0) continue;

            let requiredEnd = 0;
            if (allDeps.length > 0) {
                // Every 'all' predecessor must finish, so any known end is a valid lower bound.
                const ends = allDeps.map((depId) => taskTiming.get(depId)?.endMinutes).filter((v) => typeof v === 'number');
                if (ends.length > 0) requiredEnd = ends.reduce((max, value) => Math.max(max, value), requiredEnd);
            }
            if (anyDeps.length > 0) {
                // An 'any' group is satisfied by its earliest predecessor. If one
                // member's end is unknown (a derived start), it may finish first,
                // so the document alone cannot prove a violation.
                const ends = anyDeps.map((depId) => taskTiming.get(depId)?.endMinutes);
                if (ends.every((v) => typeof v === 'number')) requiredEnd = Math.max(requiredEnd, ends.reduce((min, value) => Math.min(min, value), Infinity));
            }

            if (Number.isFinite(requiredEnd) && timing.startMinutes < requiredEnd) {
                const suggestedStart = formatSuggestedStart(task.start, requiredEnd);
                const startPointer = toJsonPointer(tasksBasePtr.concat([i, 'start']));
                const context = { task_id: id, start_minutes: timing.startMinutes, required_end_minutes: requiredEnd };
                if (suggestedStart !== null) {
                    context.suggested_start = suggestedStart;
                    context.correction = { pointer: startPointer, value: suggestedStart };
                }
                problems.push(buildProblem(
                    'temporal.scheduling.dependency_violation',
                    'error',
                    'Dependency Violation',
                    `Task '${id}' starts before its dependency condition is satisfied.`,
                    startPointer,
                    context,
                    suggestedStart !== null
                        ? [`Replace only the explicit start with ${JSON.stringify(suggestedStart)}. The source will change only if you apply this suggestion.`, 'Or remove the explicit start so the task starts when its dependencies finish.']
                        : ['Move the explicit start to after its dependencies finish, or remove it so the task starts when they finish.']
                ));
            }
        }

        // Date-time starts get the same dependency check. It is a warning, so
        // documents that ran before this check keep running.
        for (let i = 0; i < tasks.length; i += 1) {
            const task = tasks[i];
            if (!isPlainObject(task)) continue;
            const id = safeTrim(task.id);
            const timing = id ? taskMillis.get(id) : null;
            if (!timing || !Object.prototype.hasOwnProperty.call(task, 'start')) continue;
            const depends = task.depends_on;
            const allDeps = Array.isArray(depends) ? depends : (isPlainObject(depends) && Array.isArray(depends.all) ? depends.all : []);
            const anyDeps = isPlainObject(depends) && Array.isArray(depends.any) ? depends.any : [];
            let requiredEndMillis = -Infinity;
            const allEnds = allDeps.map((depId) => taskMillis.get(safeTrim(depId))?.endMillis).filter((v) => typeof v === 'number');
            if (allEnds.length) requiredEndMillis = allEnds.reduce((max, value) => Math.max(max, value), requiredEndMillis);
            const anyEnds = anyDeps.map((depId) => taskMillis.get(safeTrim(depId))?.endMillis);
            if (anyEnds.length && anyEnds.every((v) => typeof v === 'number')) requiredEndMillis = Math.max(requiredEndMillis, anyEnds.reduce((min, value) => Math.min(min, value), Infinity));
            if (!Number.isFinite(requiredEndMillis) || timing.startMillis >= requiredEndMillis) continue;
            const startPointer = toJsonPointer(tasksBasePtr.concat([i, 'start']));
            const suggestedStart = formatIsoLike(task.start, requiredEndMillis);
            problems.push(buildProblem(
                'temporal.scheduling.dependency_violation',
                'warning',
                'Dependency Violation',
                `Task '${id}' starts before its dependency condition is satisfied, so it will wait for its dependencies.`,
                startPointer,
                { task_id: id, required_end: suggestedStart, suggested_start: suggestedStart, correction: { pointer: startPointer, value: suggestedStart } },
                [`Replace the explicit start with ${JSON.stringify(suggestedStart)}, or remove it so the task starts when its dependencies finish.`]
            ));
        }

        // The remaining checks replay inline interactions and are truthful only
        // for 2.0/2.1. WorkSpec 2.2 effects live in Changes/Generator and are
        // validated by the project/runtime layer.
        if (schemaVersion !== '2.2') {
        // Recipe validation (optional warnings)
        if (recipeDefinitions) {
            for (let i = 0; i < tasks.length; i += 1) {
                const task = tasks[i];
                if (!isPlainObject(task)) continue;
                const taskId = safeTrim(task.id);
                if (!taskId) continue;
                if (!Array.isArray(task.interactions)) continue;

                const produced = new Map(); // productId -> producedQuantity
                const consumed = new Map(); // resourceId -> consumedQuantity (positive number)

                for (const interaction of task.interactions) {
                    if (!isPlainObject(interaction) || safeTrim(interaction.action)) continue;
                    const targetId = safeTrim(interaction.target_id);
                    if (!targetId) continue;
                    if (!isPlainObject(interaction.property_changes)) continue;
                    const qChange = interaction.property_changes.quantity;
                    if (!isPlainObject(qChange)) continue;
                    if (Object.prototype.hasOwnProperty.call(qChange, 'delta') && typeof qChange.delta === 'number') {
                        if (qChange.delta > 0) {
                            produced.set(targetId, (produced.get(targetId) || 0) + qChange.delta);
                        } else if (qChange.delta < 0) {
                            consumed.set(targetId, (consumed.get(targetId) || 0) + Math.abs(qChange.delta));
                        }
                    }
                }

                for (const [productId] of produced.entries()) {
                    const recipe = recipeDefinitions[productId];
                    if (!isPlainObject(recipe) || !isPlainObject(recipe.inputs)) continue;
                    const missing = [];
                    for (const [inputId, requiredQty] of Object.entries(recipe.inputs)) {
                        const req = typeof requiredQty === 'number' ? requiredQty : null;
                        if (req === null || req <= 0) continue;
                        const used = consumed.get(inputId) || 0;
                        if (used < req) missing.push(inputId);
                    }
                    if (missing.length > 0) {
                        problems.push(buildProblem(
                            'recipe.compliance.missing_inputs',
                            'warning',
                            'Recipe Violation',
                            `Task '${taskId}' produces '${productId}' but is missing required recipe inputs: ${missing.join(', ')}.`,
                            toJsonPointer(tasksBasePtr.concat([i])),
                            { task_id: taskId, product_id: productId, missing_inputs: missing },
                            ['Add consumption interactions for the missing inputs.', 'Or update/remove the recipe if it does not apply.']
                        ));
                    }
                }
            }
        }

        // Resource flow: negative stock (best-effort sequential application by start time)
        const quantities = new Map(); // objectId -> quantity
        for (let i = 0; i < objects.length; i += 1) {
            const obj = objects[i];
            if (!isPlainObject(obj)) continue;
            const id = safeTrim(obj.id);
            if (!id) continue;
            const type = safeTrim(obj.type);
            const props = isPlainObject(obj.properties) ? obj.properties : {};
            if (type === 'resource' || type === 'product') {
                if (typeof props.quantity === 'number' && Number.isFinite(props.quantity)) {
                    quantities.set(id, props.quantity);
                }
            }
        }

        const tasksInOrder = [...taskTiming.entries()]
            .map(([taskId, timing]) => ({ taskId, ...timing }))
            .sort((a, b) => (a.startMinutes - b.startMinutes) || (a.index - b.index));

        for (const entry of tasksInOrder) {
            const task = taskById.get(entry.taskId);
            if (!task || !Array.isArray(task.interactions)) continue;

            for (const interaction of task.interactions) {
                if (!isPlainObject(interaction) || safeTrim(interaction.action)) continue;
                const targetId = safeTrim(interaction.target_id);
                if (!targetId) continue;
                if (!isPlainObject(interaction.property_changes)) continue;
                const qOp = interaction.property_changes.quantity;
                if (!isPlainObject(qOp)) continue;

                let delta = null;
                if (Object.prototype.hasOwnProperty.call(qOp, 'delta') && typeof qOp.delta === 'number' && Number.isFinite(qOp.delta)) {
                    delta = qOp.delta;
                } else if (qOp.increment === true) {
                    delta = 1;
                } else if (qOp.decrement === true) {
                    delta = -1;
                }

                if (delta === null) continue;

                if (!quantities.has(targetId)) continue;
                const before = quantities.get(targetId);
                const after = before + delta;
                quantities.set(targetId, after);

                if (after < 0) {
                    problems.push(buildProblem(
                        'resource.flow.negative_stock',
                        'error',
                        'Negative Stock',
                        `Resource '${targetId}' goes negative (${before} -> ${after}) in task '${entry.taskId}'.`,
                        tasksBaseInstance,
                        { task_id: entry.taskId, object_id: targetId, before, delta, after },
                        ['Increase the starting quantity for this resource.', 'Reduce consumption deltas, or add production earlier.']
                    ));
                }
            }
        }

        // Economic: negative margin (warning)
        try {
            let totalLaborCost = 0;
            let totalMaterialCost = 0;
            let totalRevenue = 0;

            for (let i = 0; i < tasksInOrder.length; i += 1) {
                const entry = tasksInOrder[i];
                const task = taskById.get(entry.taskId);
                if (!task) continue;

                const durationMinutes = taskTiming.get(entry.taskId)?.endMinutes - taskTiming.get(entry.taskId)?.startMinutes;
                const hours = (typeof durationMinutes === 'number' && Number.isFinite(durationMinutes)) ? (durationMinutes / 60) : 0;

                const actorId = safeTrim(task.actor_id);
                if (actorId && objectById.has(actorId)) {
                    const performer = objectById.get(actorId);
                    const props = isPlainObject(performer.properties) ? performer.properties : {};
                    const costPerHour = typeof props.cost_per_hour === 'number' ? props.cost_per_hour : 0;
                    const overheadRate = typeof props.overhead_rate === 'number' ? props.overhead_rate : 0;
                    const effectiveCostPerHour = costPerHour * (1 + (Number.isFinite(overheadRate) ? overheadRate : 0));
                    totalLaborCost += effectiveCostPerHour * hours;

                    const depreciationPerHour = typeof props.depreciation_per_hour === 'number' ? props.depreciation_per_hour : 0;
                    totalLaborCost += depreciationPerHour * hours;
                }

                if (!Array.isArray(task.interactions)) continue;
                for (const interaction of task.interactions) {
                    if (!isPlainObject(interaction) || safeTrim(interaction.action)) continue;
                    const targetId = safeTrim(interaction.target_id);
                    if (!targetId || !objectById.has(targetId)) continue;
                    const obj = objectById.get(targetId);
                    const type = safeTrim(obj.type);
                    const props = isPlainObject(obj.properties) ? obj.properties : {};
                    const qOp = interaction.property_changes?.quantity;
                    if (!isPlainObject(qOp) || typeof qOp.delta !== 'number') continue;

                    if (qOp.delta < 0 && type === 'resource') {
                        const unitCost = typeof props.cost_per_unit === 'number' ? props.cost_per_unit : 0;
                        totalMaterialCost += Math.abs(qOp.delta) * unitCost;
                    }

                    if (qOp.delta > 0 && type === 'product') {
                        const unitRevenue = typeof props.revenue_per_unit === 'number' ? props.revenue_per_unit : 0;
                        totalRevenue += qOp.delta * unitRevenue;
                    }
                }
            }

            const grossProfit = totalRevenue - totalLaborCost - totalMaterialCost;
            if (Number.isFinite(grossProfit) && grossProfit < 0) {
                problems.push(buildProblem(
                    'economic.profitability.negative_margin',
                    'warning',
                    'Negative Profitability',
                    `Simulation gross profit is negative (${grossProfit.toFixed(2)}).`,
                    '/simulation',
                    { total_labor_cost: totalLaborCost, total_material_cost: totalMaterialCost, total_revenue: totalRevenue, gross_profit: grossProfit },
                    ['Adjust costs/revenue on objects, reduce task durations, or reduce resource consumption.', 'Confirm the units/currency settings are correct.']
                ));
            }
        } catch (error) {
            problems.push(buildProblem(
                'system.error',
                'warning',
                'Economic Validation Error',
                `Economic validation failed: ${error && error.message ? error.message : String(error)}`,
                '/simulation',
                { error: error && error.message ? error.message : String(error) },
                ['Fix validation errors first, then re-run.', 'If this persists, simplify the document and try again.']
            ));
        }

        // Unused resources (info)
        const allInteractionTargets = new Set([...referencedObjectIds]);
        if (recipeDefinitions) {
            for (const recipe of Object.values(recipeDefinitions)) {
                if (!isPlainObject(recipe) || !isPlainObject(recipe.inputs)) continue;
                for (const inputId of Object.keys(recipe.inputs)) {
                    allInteractionTargets.add(inputId);
                }
            }
        }

        for (let i = 0; i < objects.length; i += 1) {
            const obj = objects[i];
            if (!isPlainObject(obj)) continue;
            const id = safeTrim(obj.id);
            const type = safeTrim(obj.type);
            if (!id || type !== 'resource') continue;
            if (!allInteractionTargets.has(id)) {
                problems.push(buildProblem(
                    'object.optimization.unused_resource',
                    'info',
                    'Unused Resource',
                    `Resource '${id}' is defined but never used by any task.`,
                    toJsonPointer(objectsBasePtr.concat([i])),
                    { object_id: id },
                    ['Remove the unused resource, or reference it from a task actor, reservation, recipe, or inline interaction.']
                ));
            }
        }
        }

        const ok = problems.every((p) => p.severity !== 'error');
        return { ok, problems };
    }

    const api = {
        validate,
        parseDurationToMinutes,
        parseTaskStart,
        parseStrictTimeStringToMinutes,
        SUPPORTED_SCHEMA_VERSIONS,
        WORKSPEC_NAMESPACE
    };

    if (typeof window !== 'undefined') {
        window.WorkSpecValidator = api;
    }

    if (typeof module !== 'undefined' && module.exports) {
        module.exports = api;
    }
})();
