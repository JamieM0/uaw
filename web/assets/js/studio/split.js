/* Dragging the dividers between panes. */
import { studio, savePrefs } from './state.js';
import { clamp } from './format.js';
import { render } from './session.js';
import { el } from './shell.js';

/* ---------- Resizing ---------- */
/* Until someone drags it, a panel in a larger window has room for longer names. */
export const widthOf = (panel) =>
  studio.sideWidth[panel] ||
  (panel !== 'inspector' || innerWidth < 1600 ? 320 : innerWidth < 2200 ? 360 : 420);

export function resizeBy(split, delta) {
  if (split.dataset.split === 'panes') studio.paneRatio = clamp(studio.paneRatio + (delta / 16) * 2, 20, 80);
  else {
    const low = studio.sidePanel === 'source' && studio.dock === 'bottom';
    const panel = low ? 'low' : studio.sidePanel;
    const sign = studio.sidePanel === 'source' && studio.dock === 'left' ? 1 : -1;
    studio.sideWidth[panel] = clamp(
      widthOf(panel) + sign * delta,
      low ? 160 : studio.sidePanel === 'inspector' ? 280 : 340,
      low ? innerHeight * 0.6 : innerWidth * 0.6
    );
  }
  savePrefs();
  render();
}
export function dragSplit(event, split) {
  event.preventDefault();
  split.classList.add('on');
  const low = studio.sidePanel === 'source' && studio.dock === 'bottom' && split.dataset.split === 'side';
  const panes = split.dataset.split === 'panes';
  let at = low ? event.clientY : event.clientX;
  const move = (event) => {
    const now = low ? event.clientY : event.clientX;
    if (panes) {
      studio.paneRatio = clamp(studio.paneRatio + ((now - at) / el.main.clientWidth) * 100, 20, 80);
      render();
    } else resizeBy(split, now - at);
    at = now;
  };
  const up = () => {
    split.classList.remove('on');
    removeEventListener('pointermove', move);
    removeEventListener('pointerup', up);
    savePrefs();
  };
  addEventListener('pointermove', move);
  addEventListener('pointerup', up);
}
export const wide = () => !['projects', 'editor', 'assets'].includes(studio.screen);
