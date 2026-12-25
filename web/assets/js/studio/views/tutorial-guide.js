/* The marker that points at the control to use next: a ring round it, and an arrow beside it. It takes no
   clicks, follows its control wherever that goes, and puts its arrow where it covers no words. */
import { $, $$ } from '../html.js';
import { clamp } from '../format.js';
import { layerOpen } from '../layers.js';
import { token } from '../parts.js';

const GAP = 3; /* From the control to its ring. */
const ARROW = 14;
let node = null;
let shown = null;

/* ---------- Where something is ---------- */
const boxOf = ({ left, top, width, height }) => ({ left, top, width, height });
const joined = (boxes) => {
  const left = Math.min(...boxes.map((box) => box.left));
  const top = Math.min(...boxes.map((box) => box.top));
  return {
    left,
    top,
    width: Math.max(...boxes.map((box) => box.left + box.width)) - left,
    height: Math.max(...boxes.map((box) => box.top + box.height)) - top
  };
};
const scrollers = new WeakMap();
function scrollersOf(el) {
  if (!scrollers.has(el)) {
    const out = [];
    for (let up = el.parentElement; up && up !== document.body; up = up.parentElement)
      if (getComputedStyle(up).overflow !== 'visible') out.push(up);
    scrollers.set(el, out);
  }
  return scrollers.get(el);
}
/* The part of an element that is in sight. When it has scrolled away, the edge it went past. */
function inSight(el) {
  let box = boxOf(el.getBoundingClientRect());
  for (const up of scrollersOf(el)) {
    const frame = up.getBoundingClientRect();
    const middle = clamp(box.left + box.width / 2, frame.left + 12, frame.right - 12);
    const least = Math.min(box.height, 10);
    if (box.top > frame.bottom - least) return { edge: 'below', at: [middle, frame.bottom - 4] };
    if (box.top + box.height < frame.top + least) return { edge: 'above', at: [middle, frame.top + 4] };
    const left = Math.max(box.left, frame.left);
    const top = Math.max(box.top, frame.top);
    box = {
      left,
      top,
      width: Math.min(box.left + box.width, frame.right) - left,
      height: Math.min(box.top + box.height, frame.bottom) - top
    };
    if (box.width < 4) return null;
  }
  return { box };
}
/* The control that is meant: the first in sight of a list, and nothing behind an open dialog. */
function controlOf(wanted) {
  for (const selector of [wanted].flat()) {
    const found = $$(selector).find((el) => el.checkVisibility() && el.getClientRects().length);
    if (found) return layerOpen() && !found.closest('#layer') ? null : found;
  }
  return null;
}
/* Part of a line in a source file, in either editor. The first group of the pattern is the part. */
export function inCode(file, pattern) {
  const host = $$(`[data-code][data-file="${file}"]`).find((box) => box.checkVisibility());
  const plain = host && $('textarea', host);
  if (plain && host.querySelector('.plain-code')) return inPlain(plain, pattern);
  const line = host && $$('.view-line', host).find((one) => pattern.test(tidy(one.textContent)));
  if (!line) return null;
  const [from, to] = spot(tidy(line.textContent), pattern);
  const range = document.createRange();
  let at = 0;
  const words = document.createTreeWalker(line, NodeFilter.SHOW_TEXT);
  for (let text; (text = words.nextNode()); at += text.length) {
    if (from >= at && from < at + text.length) range.setStart(text, from - at);
    if (to > at && to <= at + text.length) range.setEnd(text, to - at);
  }
  return { rect: boxOf(range.getBoundingClientRect()), code: true };
}
const tidy = (text) => text.replace(/\u00a0/g, ' ');
function spot(text, pattern) {
  const found = pattern.exec(text);
  const from = found.index + found[0].lastIndexOf(found[1]);
  return [from, from + found[1].length];
}
let pen;
function inPlain(box, pattern) {
  const lines = box.value.split('\n');
  const index = lines.findIndex((line) => pattern.test(line));
  if (index < 0) return null;
  const [from, to] = spot(lines[index], pattern);
  const style = getComputedStyle(box);
  pen ||= document.createElement('canvas').getContext('2d');
  pen.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
  const wide = (text) => pen.measureText(text).width;
  const frame = box.getBoundingClientRect();
  const height = parseFloat(style.lineHeight);
  return {
    rect: {
      left: frame.left + parseFloat(style.paddingLeft) + wide(lines[index].slice(0, from)) - box.scrollLeft,
      top: frame.top + parseFloat(style.paddingTop) + index * height - box.scrollTop,
      width: wide(lines[index].slice(from, to)),
      height
    },
    code: true
  };
}

/* ---------- The side for the arrow ---------- */
const crosses = (a, b) =>
  a.left < b.left + b.width &&
  a.left + a.width > b.left &&
  a.top < b.top + b.height &&
  a.top + a.height > b.top;
/* Whether a place is free of words, and of any control but the one that is meant. */
function free(place, target) {
  if (
    place.left < 2 ||
    place.top < 2 ||
    place.left + place.width > innerWidth - 2 ||
    place.top + place.height > innerHeight - 2
  )
    return false;
  const spots = [
    [0.5, 0.5],
    [0.05, 0.05],
    [0.95, 0.05],
    [0.05, 0.95],
    [0.95, 0.95]
  ];
  const under = new Set(
    spots.map(([x, y]) =>
      document.elementFromPoint(place.left + place.width * x, place.top + place.height * y)
    )
  );
  under.delete(null);
  for (const el of under) {
    if (el === target || target?.contains(el)) continue;
    if (el.closest('input, select, textarea, svg.i, .glyph, .who')) return false;
    const words = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let text, left = 60; left && (text = words.nextNode()); left--) {
      if (!text.data.trim()) continue;
      const range = document.createRange();
      range.selectNodeContents(text);
      for (const line of range.getClientRects()) if (crosses(place, line)) return false;
    }
  }
  return true;
}
const besideOf = (box) => {
  const middle = box.left + box.width / 2 - ARROW / 2;
  const centre = box.top + box.height / 2 - ARROW / 2;
  const off = GAP + 3;
  return {
    below: { left: middle, top: box.top + box.height + off },
    left: { left: box.left - ARROW - off, top: centre },
    right: { left: box.left + box.width + off, top: centre },
    above: { left: middle, top: box.top - ARROW - off }
  };
};
const sideFor = (box, target, first) =>
  [...first, 'below', 'left', 'right', 'above'].find((side) =>
    free({ ...besideOf(box)[side], width: ARROW, height: ARROW }, target)
  ) || '';

/* ---------- Drawing it ---------- */
const smooth = (x) => 1 - (1 - x) ** 3;
const between = (a, b, x) => ({
  left: a.left + (b.left - a.left) * x,
  top: a.top + (b.top - a.top) * x,
  width: a.width + (b.width - a.width) * x,
  height: a.height + (b.height - a.height) * x
});
const near = (a, b) =>
  a && b && ['left', 'top', 'width', 'height'].every((key) => Math.abs(a[key] - b[key]) < 1.5);

export function hide() {
  if (node) node.hidden = true;
  shown = null;
}
export function remove() {
  node?.remove();
  node = shown = null;
}
/* wanted: a selector, a list of them, { look: what to watch }, or { rect }. step: a new one starts from the
   words in the bar that name the control, so the eye goes from one to the other. */
export function point(wanted, { step, from, now, quiet = false }) {
  if (!wanted) return hide();
  let target = null;
  let place;
  let key;
  if (wanted.rect) {
    place = { box: wanted.rect };
    key = wanted.drag ? 'drag' : 'code';
    if (layerOpen()) return hide();
  } else if (wanted.look) {
    const boxes = wanted.look
      .map(controlOf)
      .filter(Boolean)
      .map((el) => inSight(el)?.box)
      .filter(Boolean);
    if (!boxes.length) return hide();
    place = { box: joined(boxes) };
    key = 'look';
    quiet = true;
  } else {
    target = controlOf(wanted);
    place = target && inSight(target);
    if (!place) return hide();
    key = `${target.dataset.act || ''} ${target.dataset.set || target.name || ''} ${target.dataset.arg || ''} ${target.type || ''}`;
  }
  if (!node) {
    node = document.createElement('div');
    node.id = 'guide';
    node.setAttribute('aria-hidden', 'true');
    node.append(document.createElement('i'));
    document.body.append(node);
  }
  if (place.edge) {
    /* Out of sight: the arrow stands at the edge and says which way to scroll. */
    const [x, y] = place.at;
    place.box = { left: x, top: y, width: 0, height: 0 };
  }
  key = `${step} ${key} ${place.edge || ''}`;
  if (shown?.key !== key) {
    const start = shown ? shown.box : from?.();
    shown = { key, start, since: now, box: null, still: null, side: '' };
  }
  const time = token('--move');
  const moved = shown.start && time ? clamp((now - shown.since) / time, 0, 1) : 1;
  const box = moved < 1 ? between(shown.start, place.box, smooth(moved)) : place.box;
  shown.box = box;
  /* The arrow comes once the ring has arrived, and finds its side again when the layout changes. */
  if (moved < 1 || quiet || wanted.drag) shown.side = '';
  else if (place.edge) shown.side = place.edge === 'below' ? 'above' : 'below';
  else if (!near(shown.still, place.box) || (!shown.side && now - shown.looked > 500)) {
    shown.side = sideFor(place.box, target, wanted.code ? ['below'] : []);
    shown.still = place.box;
    shown.looked = now;
  }
  const full = !place.edge && target && target.matches('.tab, .rowlink, .begin *, tr');
  const gap = place.edge ? 0 : full ? 0 : GAP;
  node.hidden = false;
  node.className = [
    quiet && 'quiet',
    wanted.drag && 'drag',
    place.edge && 'edge',
    moved < 1 && 'moving',
    shown.side
  ]
    .filter(Boolean)
    .join(' ');
  node.style.transform = `translate(${(box.left - gap).toFixed(1)}px, ${(box.top - gap).toFixed(1)}px)`;
  node.style.width = `${(box.width + 2 * gap).toFixed(1)}px`;
  node.style.height = `${(box.height + 2 * gap).toFixed(1)}px`;
}
