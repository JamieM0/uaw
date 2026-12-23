import { raw } from './ui.js';

/* One icon set: 16px grid, 1.5px stroke, square joins to match the 3px corners. */
const P = {
  blank: '', play: '<path d="M4.5 2.8v10.4L13 8z" fill="currentColor" stroke-linejoin="round"/>',
  pause: '<path d="M5 3v10M11 3v10" stroke-width="2.6"/>',
  back: '<path d="M10 4 6 8l4 4M3.5 4v8"/>', fwd: '<path d="m6 4 4 4-4 4M12.5 4v8"/>',
  check: '<path d="m3 8.5 3.2 3L13 4.5"/>', x: '<path d="m4 4 8 8m0-8-8 8"/>', plus: '<path d="M8 3v10M3 8h10"/>', minus: '<path d="M3 8h10"/>',
  down: '<path d="m4 6 4 4 4-4"/>', right: '<path d="m6 4 4 4-4 4"/>', arrow: '<path d="M2.5 8h11M10 4.5 13.5 8 10 11.5"/>',
  search: '<circle cx="7" cy="7" r="4.2"/><path d="m10.2 10.2 3.3 3.3"/>',
  problem: '<path d="M8 2.2 14.3 13H1.7z" stroke-linejoin="round"/><path d="M8 6.3v3.2M8 11.2v.1"/>',
  info: '<circle cx="8" cy="8" r="6"/><path d="M8 7.3v3.6M8 5v.1"/>',
  folder: '<path d="M1.8 12.8V3.2h4.4l1.5 1.9h6.5v7.7z" stroke-linejoin="round"/>', open: '<path d="M9 3h4v4M13 3 7.5 8.5M7 4H3v9h9V9"/>',
  import: '<path d="M8 2v7.5M5 6.8l3 3 3-3M2.5 11v2.5h11V11"/>', export: '<path d="M8 10V2.5M5 5.2l3-3 3 3M2.5 11v2.5h11V11"/>',
  upload: '<path d="M8 10.5V3M4.8 6 8 2.8 11.2 6M3 13.5h10"/>',
  more: '<path d="M3 8h.1M8 8h.1M13 8h.1" stroke-width="2.4" stroke-linecap="round"/>',
  sun: '<circle cx="8" cy="8" r="2.8"/><path d="M8 1.5v1.6M8 12.9v1.6M1.5 8h1.6M12.9 8h1.6M3.4 3.4l1.1 1.1M11.5 11.5l1.1 1.1M3.4 12.6l1.1-1.1M11.5 4.5l1.1-1.1"/>',
  moon: '<path d="M13.2 9.7A5.6 5.6 0 0 1 6.3 2.8a5.6 5.6 0 1 0 6.9 6.9z" stroke-linejoin="round"/>',
  help: '<circle cx="8" cy="8" r="6"/><path d="M6.2 6.4c0-1 .8-1.7 1.8-1.7s1.8.7 1.8 1.6c0 1.2-1.8 1.4-1.8 2.7M8 11.2v.1"/>',
  agent: '<path d="M8 1.8 9.4 6.6 14.2 8 9.4 9.4 8 14.2 6.6 9.4 1.8 8l4.8-1.4z" stroke-linejoin="round"/>',
  code: '<path d="M5.5 4.5 2 8l3.5 3.5M10.5 4.5 14 8l-3.5 3.5"/>', split: '<path d="M2 3h12v10H2zM8 3v10"/>', panel: '<path d="M2 3h12v10H2zM10 3v10"/>',
  pointer: '<path d="m3 2.5 9.5 4.3-4 1.4-1.6 4z" stroke-linejoin="round"/>', draw: '<path d="M3 3h10v10H3z" stroke-dasharray="2.4 1.9"/><path d="M8 5.6v4.8M5.6 8h4.8"/>',
  snap: '<path d="M3 3v5a5 5 0 0 0 10 0V3h-3v5a2 2 0 0 1-4 0V3z"/>', fit: '<path d="M2.5 6V2.5H6M10 2.5h3.5V6M13.5 10v3.5H10M6 13.5H2.5V10"/>', grid: '<path d="M2.5 6h11M2.5 10h11M6 2.5v11M10 2.5v11"/>',
  actor: '<circle cx="8" cy="5" r="2.6"/><path d="M3 13.5c.4-3 2.4-4.5 5-4.5s4.6 1.5 5 4.5"/>',
  equipment: '<path d="M2.5 5.5h11v7h-11zM5 5.5v-3h6v3M5 9h2"/>', resource: '<path d="m8 2 5.5 3v6L8 14l-5.5-3V5zM2.5 5 8 8l5.5-3M8 8v6"/>', product: '<path d="M2.5 4h11v9h-11zM2.5 7h11M6.5 4v3h3V4"/>',
  digital_object: '<path d="M3.5 2h6l3 3v9h-9zM9.5 2v3h3"/>', service: '<circle cx="8" cy="8" r="2"/><path d="M8 2v3M8 11v3M2 8h3M11 8h3"/>', location: '<path d="M8 14.2S3.2 9.9 3.2 6.6a4.8 4.8 0 0 1 9.6 0c0 3.3-4.8 7.6-4.8 7.6z" stroke-linejoin="round"/><circle cx="8" cy="6.6" r="1.6"/>',
  task: '<path d="M2 5.5h8v5H2zM12.5 3v10"/>', clock: '<circle cx="8" cy="8" r="6"/><path d="M8 4.6V8l2.4 1.6"/>', link: '<path d="M2 4h4v8h8M11.5 9.5 14 12l-2.5 2.5"/>', undo: '<path d="M5.5 3 2.5 6l3 3M2.5 6h6.7a4 4 0 0 1 0 8H6"/>',
  filter: '<path d="M2 4h12M4.5 8h7M7 12h2"/>', copy: '<path d="M5.5 5.5h8v8h-8zM3 10.5h-.5v-8h8V3"/>', trash: '<path d="M3 4.5h10M6 4.5v-2h4v2M4.5 4.5l.6 9h5.8l.6-9"/>', display: '<path d="M2 3h12v8H2zM6 13.5h4M8 11v2.5"/>', tracks: '<path d="M2 4h5M9 4h5M2 8h8M12 8h2M2 12h3M7 12h7"/>', disk: '<path d="M2.5 2.5h8.6l2.4 2.4v8.6h-11zM5 2.5v3.6h5V2.5M5 13.5V9.5h6v4"/>',
  redo: '<path d="m10.5 3 3 3-3 3M13.5 6H6.8a4 4 0 0 0 0 8H10"/>', up: '<path d="m4 10 4-4 4 4"/>', image: '<path d="M2 3h12v10H2zM2 11l3.5-3.5 3 3L10.5 8.5 14 12"/><path d="M10.5 5.7v.1" stroke-width="2.2" stroke-linecap="round"/>',
  states: '<path d="M2.5 2.5h4.5v4.5H2.5zM9 9h4.5v4.5H9z"/><path d="M9 4.7h4.5v2M7 11.3H2.5v-2"/>', gear: '<circle cx="8" cy="8" r="2.2"/><path d="M8 1.8v2M8 12.2v2M1.8 8h2M12.2 8h2M3.6 3.6 5 5M11 11l1.4 1.4M3.6 12.4 5 11M11 5l1.4-1.4"/>',
  lock: '<path d="M3.5 7h9v6.5h-9zM5.5 7V4.8a2.5 2.5 0 0 1 5 0V7"/>', browser: '<path d="M2 3h12v10H2zM2 6h12M4.2 4.5v.1M6.2 4.5v.1"/>', refresh: '<path d="M13 8a5 5 0 1 1-1.5-3.6M13 2v3h-3"/>',
  database: '<ellipse cx="8" cy="4" rx="5" ry="2"/><path d="M3 4v8c0 1.1 2.2 2 5 2s5-.9 5-2V4M3 8c0 1.1 2.2 2 5 2s5-.9 5-2"/>', cloud: '<path d="M4.6 12.5a3 3 0 0 1-.2-6 3.9 3.9 0 0 1 7.5.6 2.7 2.7 0 0 1-.3 5.4z" stroke-linejoin="round"/>',
  server: '<path d="M2.5 2.5h11v4.5h-11zM2.5 9h11v4.5h-11zM5 4.7v.1M5 11.2v.1"/>', cache: '<path d="M8.8 1.8 3.5 9H8l-.8 5.2L12.5 7H8z" stroke-linejoin="round"/>', network: '<path d="M6 2h4v3.5H6zM2 10.5h4V14H2zM10 10.5h4V14h-4zM8 5.5V8M4 10.5V8h8v2.5"/>',
  text: '<path d="M3 4V3h10v1M8 3v10M6.5 13h3"/>', connect: '<circle cx="3.5" cy="8" r="1.7"/><circle cx="12.5" cy="8" r="1.7"/><path d="M5.2 8h5.6"/>', eye: '<path d="M1.5 8S4 3.8 8 3.8 14.5 8 14.5 8 12 12.2 8 12.2 1.5 8 1.5 8z"/><circle cx="8" cy="8" r="1.8"/>',
  left_: '<path d="M2.5 2v12M5 4.5h8.5v2.5H5zM5 9.5h5V12H5z"/>', center_: '<path d="M8 2v2.5M8 7v2.5M8 12v2M3.5 4.5h9V7h-9zM5.5 9.5h5V12h-5z"/>', right_: '<path d="M13.5 2v12M2.5 4.5H11V7H2.5zM6 9.5h5V12H6z"/>', top_: '<path d="M2 2.5h12M4.5 5v8.5H7V5zM9.5 5v5H12V5z"/>', middle_: '<path d="M2 8h2.5M7 8h2.5M12 8h2M4.5 3.5v9H7v-9zM9.5 5.5v5H12v-5z"/>', bottom_: '<path d="M2 13.5h12M4.5 2.5V11H7V2.5zM9.5 6v5H12V6z"/>'
};
export const icon = (n, cls = '') => raw(`<svg class="i${cls ? ' ' + cls : ''}" viewBox="0 0 16 16" aria-hidden="true">${P[n] ?? P.info}</svg>`);
export const typeIcon = (t) => icon(P[t] ? t : 'resource');
