/* Studio counts minutes from midnight on the first day. The runtime does too, unless a project
   uses real date-times: then it counts from the Unix epoch. A frame converts between the two,
   and only a project with real dates ever shows one. */
import { hhmm } from './format.js';

export const DAY = 1440;
const MINUTE = 60000;
const ISO = /^\d{4}-\d{2}-\d{2}T/;
const isIso = (v) => typeof v === 'string' && ISO.test(v.trim());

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
  const f = new Intl.DateTimeFormat('en-GB', {
    timeZone: zone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23'
  });
  const p = Object.fromEntries(f.formatToParts(new Date(millis)).map((x) => [x.type, +x.value]));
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
    ...(simulation?.process?.tasks || []).map((t) => t?.start)
  ].filter(isIso);
  const times = stamps.map((s) => Date.parse(s)).filter(Number.isFinite);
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
    iso(t) {
      const at = Math.round(midnight / MINUTE + t) * MINUTE;
      if (suffix === 'Z') return new Date(at).toISOString().replace('.000Z', 'Z');
      const shift = (suffix[0] === '-' ? -1 : 1) * (+suffix.slice(1, 3) * 60 + +suffix.slice(4, 6));
      return new Date(at + shift * MINUTE).toISOString().slice(0, 19) + suffix;
    }
  };
}
const wall = (f, t) =>
  new Intl.DateTimeFormat('en-GB', {
    timeZone: f.zone,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23'
  }).format(f.date(t));
export const clockAt = (f, t) => (f.dated ? wall(f, t) : hhmm(t));
export const dayName = (f, day, style = 'short') =>
  f.dated
    ? new Intl.DateTimeFormat([], { timeZone: f.zone, weekday: style, day: 'numeric', month: style }).format(
        f.date(day * DAY + 720)
      )
    : `Day ${day + 1}`;

/* A start in the form the document uses: a clock time, a day and time, or a date-time. */
export function writeStart(f, t, previous) {
  t = Math.round(t);
  if (f.dated) return f.iso(t);
  if (previous && typeof previous === 'object')
    return { ...previous, day: Math.floor(t / DAY) + 1, time: hhmm(t) };
  return t >= DAY ? { day: Math.floor(t / DAY) + 1, time: hhmm(t) } : hhmm(t);
}
/* Keep the form of the previous duration: "30m" stays shorthand, "PT30M" stays ISO, 30 stays a number. */
export function writeDuration(m, previous, unit = 'minutes') {
  if (typeof previous === 'number') {
    const n = unit === 'hours' ? m / 60 : unit === 'seconds' ? m * 60 : m;
    if (Number.isInteger(n)) return n;
  }
  if (typeof previous === 'string' && /^P/i.test(previous.trim())) {
    const h = Math.floor(m / 60);
    const r = m % 60;
    return `PT${h ? h + 'H' : ''}${r || !h ? (Number.isInteger(r) ? r + 'M' : `${Math.round(r * 60)}S`) : ''}`;
  }
  const was = typeof previous === 'string' && previous.match(/^\d+(?:\.\d+)?([smhdwM])$/)?.[1];
  const size = { h: 60, d: DAY }[was];
  if (size && Number.isInteger(m / size)) return `${m / size}${was}`;
  return Number.isInteger(m) ? `${m}m` : `${Math.round(m * 60)}s`;
}
/* "30", "30m", "1h 30m", "1:30" or "90 min", as minutes. */
export function readDuration(text) {
  const s = String(text).trim().toLowerCase();
  if (!s) return null;
  if (/^\d+(\.\d+)?$/.test(s)) return +s;
  const c = s.match(/^(\d+):(\d{2})$/);
  if (c) return +c[1] * 60 + +c[2];
  let total = 0;
  const rest = s.replace(
    /(\d+(?:\.\d+)?)\s*(d|days?|h|hrs?|hours?|m|mins?|minutes?|s|secs?|seconds?)(?![a-z])/g,
    (_, n, u) => {
      total += +n * (u[0] === 'd' ? DAY : u[0] === 'h' ? 60 : u[0] === 's' ? 1 / 60 : 1);
      return '';
    }
  );
  return rest.trim() || !total ? null : total;
}
