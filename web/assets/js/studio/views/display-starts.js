/* Starting points for a new display. */
import { remPixels } from '../parts.js';
import { html } from '../html.js';
import { fixed, element, boundsOf } from './display-drawing.js';

/* ---------- Starting points ---------- */
const shape = (type, x, y, width, height, value = '', options = {}) => ({
  id: options.id || `${type}_${x}_${y}`,
  type,
  bounds: { x, y, width, height },
  z_index: options.depth || 1,
  parent_id: null,
  content: { type: 'text', value, alignment: options.align || (type === 'button' ? 'center' : 'left') },
  properties: { visible: true, clickable: type === 'button', ...options.look },
  state: {
    enabled: true,
    selected: false,
    visible: true,
    value: options.value ?? null,
    validation_state: 'valid',
    loading: false
  },
  interactions: [],
  animations: []
});
export const STARTS = [
  [
    'blank',
    'Blank screen',
    'Draw it yourself, one element at a time.',
    { name: 'Display', width: 1280, height: 800, rectangles: [] }
  ],
  [
    'status',
    'Status board',
    'What is running now, for people to read from across the room.',
    {
      name: 'Status board',
      width: 1280,
      height: 800,
      rectangles: [
        shape('navbar', 0, 0, 1280, 88, 'Status board', {
          id: 'title_bar',
          look: { background: '#12162d', border: 'none', text_color: '#ffffff' }
        }),
        shape('card', 40, 128, 580, 260, 'Now', { id: 'now_card' }),
        shape('card', 660, 128, 580, 260, 'Next', { id: 'next_card' }),
        shape('progressbar', 72, 312, 516, 36, '', {
          id: 'progress',
          depth: 2,
          value: 60,
          look: { background: '#5a6485', text_color: '#12162d' }
        }),
        shape('table', 40, 428, 1200, 332, 'Job | Station | Ready', { id: 'job_table' })
      ]
    }
  ],
  [
    'control',
    'Control panel',
    'Buttons and readings beside a machine.',
    {
      name: 'Control panel',
      width: 800,
      height: 500,
      rectangles: [
        shape('label', 40, 32, 480, 44, 'Machine 1', { id: 'machine_name' }),
        shape('card', 40, 96, 340, 190, 'Temperature', { id: 'temperature_card' }),
        shape('card', 420, 96, 340, 190, 'Pressure', { id: 'pressure_card' }),
        shape('slider', 40, 326, 720, 32, '', { id: 'speed', value: 40 }),
        shape('button', 40, 400, 340, 64, 'Start', {
          id: 'start_button',
          look: { background: '#12162d', border: 'none', text_color: '#ffffff' }
        }),
        shape('button', 420, 400, 340, 64, 'Stop', { id: 'stop_button' })
      ]
    }
  ]
];
export function still(display) {
  const scale = (Math.min(208 / display.width, 128 / display.height) / 16) * remPixels();
  return html`<span
    class="screen"
    style="position:relative;width:${fixed(display.width * scale)}px;height:${fixed(display.height * scale)}px;--k:${(scale * 2.6).toFixed(3)}"
    >${display.rectangles.map((item) => element(item, scale, boundsOf(item)))}</span
  >`;
}
