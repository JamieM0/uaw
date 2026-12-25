/* The two looks of Studio, Standard and Quiet, and the one question about them at the first launch.
   What differs between them is in tokens.css. The script in the head of studio.html sets the look before
   the first paint. */
import { attr, html, $ } from '../html.js';
import { dialog, layerOpen } from '../layers.js';
import { studio, render } from '../session.js';
import { panels } from './panels.js';

const KEY = 'workspec-studio-look';
const LOOKS = [
  ['standard', 'Standard', 'Blue-violet, with soft shadows'],
  ['quiet', 'Quiet', 'Neutral greys, with plain edges']
];
export const CHOICES = LOOKS.map(([id, name]) => [id, name]);
export const look = () => (document.documentElement.dataset.look === 'quiet' ? 'quiet' : 'standard');
/* False when this browser keeps nothing. */
function keep(name) {
  try {
    localStorage.setItem(KEY, name);
    return true;
  } catch {
    return false;
  }
}
export function setLook(name) {
  document.documentElement.dataset.look = name;
  keep(name);
  panels.themed?.();
  render();
}

/* A small piece of a timeline, drawn with the tokens of the look it stands for. */
const bar = (hue, left, width, done) =>
  html`<i class="${hue}" style="left:${left}%;width:${width}%;--done:${done}"></i>`;
const lane = (hue, tag, name, bars, cls = '') =>
  html`<span class="lane ${cls}"
    ><i class="who ${hue}">${tag}</i><span>${name}</span
    ><span class="in-run" style="--now:52">${bars}</span></span
  >`;
const example = (id) =>
  html`<span class="look-show" data-look="${id}" aria-hidden="true">
    <span class="sheet">
      <span class="views"><b>Timeline</b><span>Problems</span><span>Rules</span></span>
      ${lane('p1', 'AN', 'Ann', html`${bar('p1', 4, 30, 100)}${bar('p1', 60, 32, 0)}`)}
      ${lane('p2', 'BE', 'Ben', bar('p2', 34, 34, 53), 'on')} ${lane('p3', 'CY', 'Cyd', bar('p3', 68, 28, 0))}
      <span class="lane"
        ><span class="oven">Oven</span
        ><span class="in-run" style="--now:52"
          ><i class="st" style="left:0;width:34%"></i><i class="st on" style="left:34%;width:34%"></i
          ><i class="st" style="left:68%;width:32%"></i></span
      ></span>
    </span>
    <span class="over"><span>Bake the loaves</span><small>10:20 to 11:05</small></span>
  </span>`;

/* Asked once, on the first launch. It counts as asked when it is shown, so closing it or leaving the page
   keeps Standard. */
export function askOnce() {
  try {
    if (localStorage.getItem(KEY)) return;
  } catch {
    return;
  }
  /* In a window too narrow for Studio, or with something else open, it waits for the next launch. */
  if (layerOpen() || studio.lesson || !$('#app').checkVisibility() || !keep('standard')) return;
  const layer = dialog({
    title: 'Choose a look',
    cls: 'looks',
    body: html`<div class="look-choices">
        ${LOOKS.map(
          ([id, name, text], index) =>
            html`<button type="button" data-act="pick-look" data-arg="${id}" ${attr('data-focus', !index)}>
              ${example(id)}<b>${name}</b><small>${text}</small>
            </button>`
        )}
      </div>
      <p>You can change this later in Settings.</p>`,
    on: {
      'pick-look': (id) => {
        layer.close();
        setLook(id);
      }
    }
  });
}
export const acts = { look: () => setLook(look() === 'quiet' ? 'standard' : 'quiet') };
