/* Words and numbers for people. Pure functions, no DOM. */
export const clamp = (value, a, b) => Math.min(b, Math.max(a, value));
export const plural = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;
export const humanise = (id) => {
  const words = String(id ?? '')
    .replace(/[_.-]+/g, ' ')
    .trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
};
export const lower = (s) => (/^[A-Z][a-z]/.test(s) ? s.charAt(0).toLowerCase() + s.slice(1) : s);
export const sentence = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : '');
export const listed = (items) =>
  items.length < 3 ? items.join(' and ') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`;
const round = (n, d = 2) => Number(n.toFixed(d));

export function minutes(length) {
  if (!Number.isFinite(length)) return '';
  if (length > 0 && length < 1) return `${round(length * 60, 0)} s`;
  const whole = round(length, 1);
  const days = Math.floor(whole / 1440);
  const hours = Math.floor((whole % 1440) / 60);
  const rest = round(whole % 60, 1);
  return [days && `${days} d`, hours && `${hours} h`, (rest || (!days && !hours)) && `${rest} min`]
    .filter(Boolean)
    .join(' ');
}
export const hhmm = (time) => {
  const minute = ((Math.floor(time + 1e-6) % 1440) + 1440) % 1440;
  return `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`;
};
/* "7:05", "07:05", "0705", "705", "7.05 am" and "7:05am" are all five past seven. "7 pm" is 19:00. */
export function parseClock(text) {
  const match = String(text)
    .trim()
    .match(/^(\d{1,2})(?:[:.]?(\d{2}))?(?:\s*([ap])\.?m\.?)?$/i);
  if (!match) return null;
  const [, hour, minute, half] = match;
  /* A number alone is not a time. With am or pm it is a whole hour, from 1 to 12. */
  if (+minute > 59 || (half ? +hour < 1 || +hour > 12 : !minute || +hour > 23)) return null;
  const hours = half ? (+hour % 12) + (/p/i.test(half) ? 12 : 0) : +hour;
  return hours * 60 + +(minute || 0);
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
  const match = String(id).match(/^(.{2,})_([a-z]+)$/);
  return match && UNITS[match[2]]
    ? { name: humanise(match[1]), unit: UNITS[match[2]] }
    : { name: humanise(id), unit: '' };
}
export const show = (value) =>
  value === undefined
    ? 'not set'
    : value === null
      ? 'none'
      : typeof value === 'boolean'
        ? value
          ? 'yes'
          : 'no'
        : typeof value === 'number'
          ? String(round(value))
          : Array.isArray(value) && value.every((x) => x === null || typeof x !== 'object')
            ? value.length
              ? value.map(show).join(', ')
              : 'none'
            : typeof value === 'object'
              ? JSON.stringify(value)
              : value === ''
                ? 'empty'
                : String(value).replace(/_/g, ' ');
export const showAs = (id, value) =>
  typeof value === 'number' && prop(id).unit
    ? `${show(value)} ${prop(id).unit}`.replace(' %', '%')
    : show(value);
export const initials = (name) => {
  const words = String(name).trim().split(/\s+/).filter(Boolean);
  return (
    words.length > 1 ? [...words[0]][0] + [...words.at(-1)][0] : [...(words[0] || '?')].slice(0, 2).join('')
  ).toUpperCase();
};
export const slug = (text) => {
  const words = String(text)
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 200);
  return !words ? '' : /^[a-z]/.test(words) ? words : 'x_' + words;
};
export const unique = (id, taken) => {
  const used = taken instanceof Set ? taken : new Set(taken);
  if (!used.has(id)) return id;
  let n = 2;
  while (used.has(`${id}_${n}`)) n++;
  return `${id}_${n}`;
};
export const ID_PATTERN = /^[a-z][a-z0-9_]{0,249}$/;
export const bytes = (n) =>
  n < 1024 ? `${n} B` : n < 1048576 ? `${Math.round(n / 1024)} KB` : `${round(n / 1048576, 1)} MB`;
export function ago(when, now = Date.now()) {
  const date = new Date(when);
  const seconds = (now - date) / 1000;
  if (!when || Number.isNaN(+date)) return '';
  if (seconds < 60) return 'just now';
  if (seconds < 3600) return `${Math.floor(seconds / 60)} min ago`;
  if (seconds < 86400 && date.getDate() === new Date(now).getDate())
    return `today at ${date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
  if (seconds < 172800) return 'yesterday';
  return date.toLocaleDateString([], {
    day: 'numeric',
    month: 'long',
    ...(date.getFullYear() === new Date(now).getFullYear() ? {} : { year: 'numeric' })
  });
}

/* Two letters for a name that no name in `taken` has. The first letter stays and the second comes from
   the name: another word, then the letters of the first word, then of the last. Only then a digit. */
export function tagFor(name, taken) {
  const words = (
    String(name)
      .toUpperCase()
      .match(/[\p{L}\p{N}]+/gu) || ['?']
  ).map((word) => [...word]);
  const first = words[0][0];
  const others = words
    .slice(1)
    .map((word) => word[0])
    .reverse();
  const letters = [...words[0].slice(1), ...words.at(-1).slice(1)];
  const tags = [initials(name), ...[...others, ...letters].map((letter) => first + letter)];
  const free = tags.find((tag) => !taken.has(tag));
  if (free) return free;
  let n = 2;
  while (taken.has(first + n)) n++;
  return first + n;
}

/* One emoji can be many characters in a row, such as a cook, a flag or a family. This counts what people see. */
const signs = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
export const isEmoji = (text) =>
  /[\p{Extended_Pictographic}\p{Regional_Indicator}\p{So}\u20e3]/u.test(text) &&
  [...signs.segment(text)].length === 1;
/* An icon someone chose. Anything that is not a short symbol is left out rather than drawn over its neighbours. */
export const symbol = (value) => {
  if (typeof value !== 'string') return '';
  const text = value.trim();
  return (text.length <= 12 && !/[\w<>&]/.test(text)) || (text.length <= 40 && isEmoji(text)) ? text : '';
};
