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
  ],
  [
    'list',
    'Work list',
    'The next jobs, and a button to take one.',
    {
      name: 'Work list',
      width: 1024,
      height: 768,
      rectangles: [
        shape('navbar', 0, 0, 1024, 88, 'Work list', {
          id: 'title_bar',
          look: { background: '#12162d', border: 'none', text_color: '#ffffff' }
        }),
        shape('list', 40, 128, 600, 600, 'Order 101\nOrder 102\nOrder 103\nOrder 104', { id: 'jobs' }),
        shape('card', 680, 128, 304, 400, 'Order 101', { id: 'job_details' }),
        shape('button', 680, 568, 304, 72, 'Start', {
          id: 'start_button',
          look: { background: '#12162d', border: 'none', text_color: '#ffffff' }
        }),
        shape('button', 680, 656, 304, 72, 'Finish', { id: 'finish_button' })
      ]
    }
  ],
  [
    'form',
    'Form',
    'Something that people fill in and send.',
    {
      name: 'Form',
      width: 900,
      height: 640,
      rectangles: [
        shape('label', 60, 40, 600, 52, 'New booking', { id: 'form_title' }),
        shape('label', 60, 116, 360, 36, 'Name', { id: 'name_label' }),
        shape('textbox', 60, 156, 780, 64, '', { id: 'name_field' }),
        shape('label', 60, 244, 360, 36, 'Day', { id: 'day_label' }),
        shape('dropdown', 60, 284, 380, 64, 'Monday', { id: 'day_field' }),
        shape('checkbox', 60, 392, 600, 48, 'Send a reminder', { id: 'reminder' }),
        shape('button', 60, 504, 260, 72, 'Send', {
          id: 'send_button',
          look: { background: '#12162d', border: 'none', text_color: '#ffffff' }
        }),
        shape('button', 344, 504, 260, 72, 'Cancel', { id: 'cancel_button' })
      ]
    }
  ],
  [
    'phone',
    'Phone screen',
    'What someone carries with them.',
    {
      name: 'Phone screen',
      width: 390,
      height: 780,
      rectangles: [
        shape('label', 24, 40, 342, 48, 'Your task', { id: 'screen_title' }),
        shape('card', 24, 112, 342, 230, 'Now', { id: 'now_card' }),
        shape('list', 24, 366, 342, 260, 'Next\nLater', { id: 'next_tasks' }),
        shape('button', 24, 664, 342, 76, 'Done', {
          id: 'done_button',
          look: { background: '#12162d', border: 'none', text_color: '#ffffff' }
        })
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
