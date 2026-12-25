/* Studio counts minutes from midnight on the first day. The runtime does too, unless a project
   uses real date-times: then it counts from the Unix epoch. A frame converts between the two,
   and only a project with real dates ever shows one. */
import { hhmm } from './format.js';

export const DAY = 1440;
const MINUTE = 60000;
const ISO = /^\d{4}-\d{2}-\d{2}T/;
const isIso = (value) => typeof value === 'string' && ISO.test(value.trim());

function zonedMidnight(date, zone) {
  const wanted = Date.UTC(date.y, date.m - 1, date.d);
  let guess = wanted;
  /* Two passes cover a daylight-saving change around the guess. */
  for (let i = 0; i < 2; i++) {
    const p = parts(guess, zone);
    guess += wanted - Date.UTC(p.y, p.m - 1, p.d, p.h, p.min);
  }
  return guess;
}
function parts(millis, zone) {
  const formatter = new Intl.DateTimeFormat('en-GB', {
    timeZone: zone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23'
  });
  const p = Object.fromEntries(formatter.formatToParts(new Date(millis)).map((x) => [x.type, +x.value]));
  return { y: p.year, m: p.month, d: p.day, h: p.hour, min: p.minute };
}
function zoneOf(simulation) {
  const zone = simulation?.config?.timezone;
  try {
    new Intl.DateTimeFormat('en-GB', { timeZone: zone || 'UTC' });
    return zone || 'UTC';
  } catch {
    return 'UTC';
  }
}

export function frame(simulation) {
  const stamps = [
    simulation?.config?.start_time,
    ...(simulation?.process?.tasks || []).map((task) => task?.start)
  ].filter(isIso);
  const times = stamps.map((words) => Date.parse(words)).filter(Number.isFinite);
  if (!times.length) return { dated: false, offset: 0 };
  const zone = zoneOf(simulation);
  const first = parts(Math.min(...times), zone);
  const midnight = zonedMidnight(first, zone);
  const suffix = stamps[0].match(/([+-]\d{2}:\d{2}|Z)$/)?.[1] || 'Z';
  return {
    dated: true,
    zone,
    midnight,
    offset: midnight / MINUTE,
    date: (t) => new Date(midnight + t * MINUTE),
    /* Write a start the way this project already writes them. */
    iso(time) {
      const at = Math.round(midnight / MINUTE + time) * MINUTE;
      if (suffix === 'Z') return new Date(at).toISOString().replace('.000Z', 'Z');
      const shift = (suffix[0] === '-' ? -1 : 1) * (+suffix.slice(1, 3) * 60 + +suffix.slice(4, 6));
      return new Date(at + shift * MINUTE).toISOString().slice(0, 19) + suffix;
    }
  };
}
const wall = (formatter, time) =>
  new Intl.DateTimeFormat('en-GB', {
    timeZone: formatter.zone,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23'
  }).format(formatter.date(time));
export const clockAt = (frame, t) => (frame.dated ? wall(frame, t) : hhmm(t));
export const dayName = (frame, day, style = 'short') =>
  frame.dated
    ? new Intl.DateTimeFormat([], {
        timeZone: frame.zone,
        weekday: style,
        day: 'numeric',
        month: style
      }).format(frame.date(day * DAY + 720))
    : `Day ${day + 1}`;

/* A day as its field shows it, and back: a date where the project has dates, and a number that starts at 1
   where it does not. readDay gives null for anything else. */
const dateOf = (frame, day) => new Date(frame.date(day * DAY + 720)).toISOString().slice(0, 10);
export const writeDay = (frame, day) => (frame.dated ? dateOf(frame, day) : String(day + 1));
export function readDay(frame, text) {
  if (!frame.dated)
    return /^\s*(day\s*)?\d+\s*$/i.test(text) && parseInt(String(text).replace(/\D/g, ''), 10) > 0
      ? parseInt(String(text).replace(/\D/g, ''), 10) - 1
      : null;
  const days = Math.round(
    (Date.parse(`${text}T12:00:00Z`) - Date.parse(`${dateOf(frame, 0)}T12:00:00Z`)) / 86400000
  );
  return Number.isFinite(days) && days >= 0 ? days : null;
}

/* A start in the form the document uses: a clock time, a day and time, or a date-time. */
export function writeStart(frame, time, previous) {
  time = Math.round(time);
  if (frame.dated) return frame.iso(time);
  if (previous && typeof previous === 'object')
    return { ...previous, day: Math.floor(time / DAY) + 1, time: hhmm(time) };
  return time >= DAY ? { day: Math.floor(time / DAY) + 1, time: hhmm(time) } : hhmm(time);
}
/* The unit of a duration that is a number alone, as the package reads it. */
export const timeUnit = (simulation) => {
  const unit = String(simulation?.config?.time_unit ?? '')
    .trim()
    .toLowerCase();
  return /^(seconds|hours)$/.test(unit) ? unit : 'minutes';
};
/* Keep the form of the previous duration: "30m" stays shorthand, "PT30M" stays ISO, 30 stays a number.
   unit: what a number alone counts. typed: the unit that a person used, which shorthand takes over. */
export function writeDuration(minutes, previous, unit = 'minutes', typed = null) {
  if (typeof previous === 'number') {
    const n = unit === 'hours' ? minutes / 60 : unit === 'seconds' ? minutes * 60 : minutes;
    if (Number.isInteger(n)) return n;
  }
  if (typeof previous === 'string' && /^P/i.test(previous.trim())) {
    const height = Math.floor(minutes / 60);
    const r = minutes % 60;
    return `PT${height ? height + 'H' : ''}${r || !height ? (Number.isInteger(r) ? r + 'M' : `${Math.round(r * 60)}S`) : ''}`;
  }
  const by = { seconds: 1 / 60, minutes: 1, hours: 60 }[typed];
  const count = by && Math.round((minutes / by) * 1e6) / 1e6;
  if (count && Number.isInteger(count)) return `${count}${typed[0]}`;
  const was = typeof previous === 'string' && previous.match(/^\d+(?:\.\d+)?([smhdwM])$/)?.[1];
  const size = { h: 60, d: DAY }[was];
  if (size && Number.isInteger(minutes / size)) return `${minutes / size}${was}`;
  return Number.isInteger(minutes) ? `${minutes}m` : `${Math.round(minutes * 60)}s`;
}
/* "30", "30m", "1h 30m", "1h 30", "1:30" or "90 min", as minutes. */
export function readDuration(text) {
  const words = String(text)
    .trim()
    .toLowerCase()
    .replace(/\s*(?:\band\b|,)\s*(?=\d)/g, ' ');
  if (!words) return null;
  if (/^\d+(\.\d+)?$/.test(words)) return +words;
  const match = words.match(/^(\d+):([0-5]\d)$/);
  if (match) return +match[1] * 60 + +match[2];
  let total = 0;
  const rest = words.replace(
    /(\d+(?:\.\d+)?)\s*(d|days?|h|hrs?|hours?|m|mins?|minutes?|s|secs?|seconds?)(?![a-z])/g,
    (_, n, u) => {
      total += +n * (u[0] === 'd' ? DAY : u[0] === 'h' ? 60 : u[0] === 's' ? 1 / 60 : 1);
      return '';
    }
  );
  /* A number after the hours, with nothing said, is minutes. */
  const after = /^(?:\d+(?:\.\d+)?)\s*h[a-z]*\s*([0-5]?\d)$/.exec(words);
  if (after) return total + +after[1];
  return rest.trim() || !total ? null : total;
}
