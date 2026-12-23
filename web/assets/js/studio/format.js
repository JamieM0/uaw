/* Words and numbers for people. Pure functions, no DOM. */
export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const plural = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;
export const humanise = (id) => {
  const s = String(id ?? '')
    .replace(/[_.-]+/g, ' ')
    .trim();
  return s.charAt(0).toUpperCase() + s.slice(1);
};
export const lower = (s) => (/^[A-Z][a-z]/.test(s) ? s.charAt(0).toLowerCase() + s.slice(1) : s);
export const sentence = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : '');
export const listed = (items) =>
  items.length < 3 ? items.join(' and ') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`;
const round = (n, d = 2) => Number(n.toFixed(d));

export function minutes(m) {
  if (!Number.isFinite(m)) return '';
  if (m > 0 && m < 1) return `${round(m * 60, 0)} s`;
  const whole = round(m, 1);
  const days = Math.floor(whole / 1440);
  const hours = Math.floor((whole % 1440) / 60);
  const rest = round(whole % 60, 1);
  return [days && `${days} d`, hours && `${hours} h`, (rest || (!days && !hours)) && `${rest} min`]
    .filter(Boolean)
    .join(' ');
}
export const hhmm = (t) => {
  const m = ((Math.floor(t + 1e-6) % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
};
/* "7:05", "07:05", "0705" and "705" are all five past seven. */
export function parseClock(text) {
  const m = String(text)
    .trim()
    .match(/^(\d{1,2})[:.]?(\d{2})$/);
  return m && +m[1] < 24 && +m[2] < 60 ? +m[1] * 60 + +m[2] : null;
}

const UNITS = {
  c: '°C',
  kpa: 'kPa',
  bar: 'bar',
  pct: '%',
  percent: '%',
  minutes: 'min',
  seconds: 's',
  hours: 'h',
  kg: 'kg',
  g: 'g',
  ml: 'ml',
  l: 'l',
  mm: 'mm',
  cm: 'cm',
  m: 'm',
  gb: 'GB',
  mb: 'MB',
  kwh: 'kWh',
  rpm: 'rpm',
  usd: 'USD',
  gbp: 'GBP',
  eur: 'EUR'
};
/* chamber_temperature_c reads as "Chamber temperature", with its values in °C. */
export function prop(id) {
  const m = String(id).match(/^(.{2,})_([a-z]+)$/);
  return m && UNITS[m[2]] ? { name: humanise(m[1]), unit: UNITS[m[2]] } : { name: humanise(id), unit: '' };
}
export const show = (v) =>
  v === undefined
    ? 'not set'
    : v === null
      ? 'none'
      : typeof v === 'boolean'
        ? v
          ? 'yes'
          : 'no'
        : typeof v === 'number'
          ? String(round(v))
          : Array.isArray(v) && v.every((x) => x === null || typeof x !== 'object')
            ? v.length
              ? v.map(show).join(', ')
              : 'none'
            : typeof v === 'object'
              ? JSON.stringify(v)
              : v === ''
                ? 'empty'
                : String(v).replace(/_/g, ' ');
export const showAs = (id, v) =>
  typeof v === 'number' && prop(id).unit ? `${show(v)} ${prop(id).unit}`.replace(' %', '%') : show(v);
export const initials = (name) => {
  const w = String(name).trim().split(/\s+/).filter(Boolean);
  return (
    w.length > 1 ? [...w[0]][0] + [...w.at(-1)][0] : [...(w[0] || '?')].slice(0, 2).join('')
  ).toUpperCase();
};
export const slug = (text) => {
  const s = String(text)
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 200);
  return !s ? '' : /^[a-z]/.test(s) ? s : 'x_' + s;
};
export const unique = (id, taken) => {
  const used = taken instanceof Set ? taken : new Set(taken);
  if (!used.has(id)) return id;
  let n = 2;
  while (used.has(`${id}_${n}`)) n++;
  return `${id}_${n}`;
};
export const ID = /^[a-z][a-z0-9_]{0,249}$/;
export const bytes = (n) =>
  n < 1024 ? `${n} B` : n < 1048576 ? `${Math.round(n / 1024)} KB` : `${round(n / 1048576, 1)} MB`;
export function ago(when, now = Date.now()) {
  const d = new Date(when);
  const s = (now - d) / 1000;
  if (!when || Number.isNaN(+d)) return '';
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400 && d.getDate() === new Date(now).getDate())
    return `today at ${d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
  if (s < 172800) return 'yesterday';
  return d.toLocaleDateString([], {
    day: 'numeric',
    month: 'long',
    ...(d.getFullYear() === new Date(now).getFullYear() ? {} : { year: 'numeric' })
  });
}

/* An icon someone chose. Anything that is not a short symbol is left out rather than drawn over its neighbours. */
export const symbol = (v) => (typeof v === 'string' && v.length <= 12 && !/[\w<>&]/.test(v) ? v.trim() : '');
