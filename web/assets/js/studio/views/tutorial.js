/* The tutorial: a real project on loan. The person's own work is set aside and given back at the end.
   They do every step with Studio's own controls, and a step is done when the project shows it. The
   tutorial itself only reads, and points. It changes the project or the screen only when someone selects
   “Do it for me”. */
import { btn, icon } from '../ui.js';
import { studio, store, enter, goTo, render, refreshRows, saveLayout, toFix } from '../session.js';
import { play } from '../clock.js';
import { commitAll } from '../source.js';
import { $, html, patch } from '../html.js';
import { closeAll, confirm, layerOpen, toast } from '../layers.js';
import { plural } from '../format.js';
import { newProject } from './project-dialogs.js';
import { check, idsOf, make, seen, stays, touched, where } from './tutorial-steps.js';
import * as guide from './tutorial-guide.js';

const CONTENT = '/assets/static/tutorial-content.json';
/* In milliseconds. A new step stands for a moment before it can be ticked, someone's last key has to be
   this long ago before the next one comes, and what is wrong is said only once it has stayed wrong. */
const STAND = 700;
const TYPING = 1200;
const WRONG = 500;
const LOOK = 80;
let steps = null;
let host = null;

/* ---------- The bar ---------- */
const step = (index = studio.lesson.step) => steps[index];
const count = () => steps.length - 1;
/* **words** are the names of controls, and `words` are code. */
const words = (text) =>
  text
    .replace('{problems}', plural(toFix().length, 'problem'))
    .split(/(\*\*[^*]+\*\*|`[^`]+`)/)
    .map((part) =>
      part.startsWith('**')
        ? html`<b>${part.slice(2, -2)}</b>`
        : part.startsWith('`')
          ? html`<code>${part.slice(1, -1)}</code>`
          : part
    );
function progress({ step: at, met, until, since }) {
  const chapters = [];
  steps.slice(0, -1).forEach((one, index) => {
    if (one.chapter !== steps[index - 1]?.chapter) chapters.push([]);
    chapters
      .at(-1)
      .push(
        html`<i
          class="${index < at ? 'past' : index > at ? '' : met ? 'on met' : 'on'}"
          ${index === at && met ? html`style="--hold:${Math.round(until - since)}ms"` : ''}
        ></i>`
      );
  });
  return html`<div class="way" role="img" aria-label="${Math.min(at, count())} of ${count()} steps done">
    ${chapters.map((chapter) => html`<span>${chapter}</span>`)}
  </div>`;
}
function bar() {
  const { lesson } = studio;
  const back = lesson.back ?? lesson.step;
  const current = step(back);
  const reading = back !== lesson.step;
  const last = !reading && back === count();
  const said = reading ? lesson.said[back] : lesson.met;
  const told = said || (reading ? '' : lesson.miss);
  return html`<div class="at">
      <h2>${current.chapter}</h2>
      ${progress(lesson)}
      <span>${last ? 'All steps done' : `Step ${back + 1} of ${count()}`}</span>
    </div>
    <div class="words ${said ? 'done' : ''}" aria-live="polite">
      <p class="do" data-key="${current.id}">${words(current.text)}</p>
      ${
        told
          ? html`<p class="told ${said ? 'met' : 'miss'}" data-key="${told}">
              ${icon(said ? 'check' : 'arrow')}<span>${words(told)}</span>
            </p>`
          : ''
      }
    </div>
    <div class="acts">
      ${btn('lesson-back', '', { icon: 'left', cls: 'icon', label: 'Read the step before', disabled: !back })}${
        last
          ? html`${btn('lesson-end', 'Finish', { cls: 'line' })}${btn(
              'lesson-own',
              'Start your own project',
              {
                cls: 'main'
              }
            )}`
          : reading
            ? btn('lesson-forward', 'Back to your step', { cls: 'line' })
            : btn('lesson-help', 'Do it for me', { cls: 'help', disabled: Boolean(lesson.met) })
      }${last ? '' : btn('lesson-leave', '', { icon: 'x', cls: 'icon', label: 'Leave the tutorial' })}
    </div>`;
}
/* The room for the bar above the work. The bar itself is outside #app, so that what it asks for can still
   be read, and its buttons used, while a dialog is open. */
export const lesson = () => html`<div class="lesson-room"></div>`;
let drawn = '';
function draw() {
  const markup = bar().toString();
  if (markup === drawn) return;
  drawn = markup;
  patch(host, markup);
}
function settle() {
  const room = $('.lesson-room')?.getBoundingClientRect();
  host.hidden = !room?.width;
  if (host.hidden) return false;
  for (const side of ['left', 'top', 'width', 'height']) {
    const size = `${room[side]}px`;
    if (host.style[side] !== size) host.style[side] = size;
  }
  return true;
}

/* ---------- Moving on ---------- */
let lastKey = 0;
/* The field someone has typed in, until it takes the value. */
let open = null;
const typed = (event) => {
  lastKey = performance.now();
  if (event.type === 'input') open = event.target;
};
const taken = () => {
  open = null;
};
const inCode = () => Boolean(document.activeElement?.closest?.('[data-code]'));
/* Someone is busy while a form is open, while they type, and while a field holds what is not yet set. */
const busy = (now) =>
  layerOpen() || now - lastKey < TYPING || Boolean(open?.isConnected && open.matches('#side [data-set]'));
/* Long enough to read what was said. */
const holdFor = (text) => Math.min(4200, Math.max(2200, 1200 + 45 * text.length));

function begin(index) {
  const { lesson } = studio;
  Object.assign(lesson, {
    step: index,
    since: performance.now(),
    until: 0,
    met: '',
    miss: '',
    heard: '',
    heardAt: 0,
    moving: false,
    right: false,
    helped: false,
    was: { files: { ...studio.project.files }, ids: studio.model ? idsOf(studio.model) : lesson.was.ids }
  });
}
function watch(now) {
  const { lesson } = studio;
  const { id } = step();
  const { files } = studio.project;
  if (studio.model && !studio.fault && !studio.model.unread.length) lesson.good = { ...files };
  if (lesson.met) {
    if (now >= lesson.until && !busy(now)) begin(lesson.step + 1);
    return;
  }
  if (now - lesson.since < STAND) return;
  const found = check(id);
  if (found?.met) {
    /* In the code editor a number may be half typed. */
    lesson.right = inCode() && now - lastKey < TYPING;
    if (lesson.right) return;
    Object.assign(lesson, {
      met: found.met,
      miss: '',
      back: null,
      since: now,
      until: now + holdFor(found.met)
    });
    lesson.said[lesson.step] = found.met;
    return;
  }
  lesson.right = false;
  const miss = (touched(id) && found?.miss) || '';
  if (miss !== lesson.heard) Object.assign(lesson, { heard: miss, heardAt: now });
  else if (miss !== lesson.miss && (!miss || (now - lesson.heardAt > WRONG && now - lastKey > WRONG)))
    lesson.miss = miss;
}
/* What the bar calls the control is where the marker sets out from. */
function wordFor() {
  const found = $('.do b', host)?.getBoundingClientRect();
  return found && { left: found.left, top: found.top, width: found.width, height: found.height };
}
let looked = 0;
let frame = 0;
function tick(now) {
  const { lesson } = studio;
  if (!lesson) return clear();
  frame = requestAnimationFrame(tick);
  if (lesson.leaving) return undefined;
  if (studio.screen === 'projects') return leaveBy();
  lesson.screen = studio.screen;
  if (now - looked > LOOK) {
    looked = now;
    watch(now);
    draw();
  }
  if (!settle()) return guide.hide();
  const { id } = step();
  /* Nothing is left to point at once what was typed is right. */
  const wanted =
    lesson.back != null || lesson.right
      ? null
      : !lesson.met
        ? where(id)
        : lesson.helped || stays(id)
          ? seen(id)
          : null;
  guide.point(wanted, { step: lesson.step, from: wordFor, now, quiet: Boolean(lesson.met) });
  return undefined;
}
function clear() {
  cancelAnimationFrame(frame);
  removeEventListener('keydown', typed, true);
  removeEventListener('input', typed, true);
  removeEventListener('change', taken, true);
  guide.remove();
  host?.remove();
  host = null;
  drawn = '';
}

/* ---------- Starting and leaving ---------- */
async function start() {
  if (studio.lesson) return;
  commitAll();
  steps ||= (await (await fetch(CONTENT)).json()).steps;
  saveLayout();
  const { files } = steps[0];
  const kept = Object.fromEntries(
    ['sidePanel', 'file', 'panes', 'inspect', 'search', 'typeFilter', 'problemKind', 'problemSource'].map(
      (key) => [key, studio[key]]
    )
  );
  const from = studio.screen;
  const project = await store.borrow(files);
  play(false);
  Object.assign(studio, {
    sidePanel: 'inspector',
    file: 'start',
    panes: ['start', 'changes'],
    inspect: 'now',
    search: { process: '', objects: '', assets: '' },
    typeFilter: { process: '', objects: '' },
    problemKind: 'all',
    problemSource: 'all'
  });
  enter(project, {
    lesson: { files, from, kept, said: [], back: null, good: files, was: { files, ids: new Set() } },
    screen: 'model',
    fresh: true
  });
  begin(0);
  host = document.createElement('section');
  host.className = 'lesson';
  host.setAttribute('aria-label', 'Tutorial');
  $('#app').before(host);
  addEventListener('keydown', typed, true);
  addEventListener('input', typed, true);
  addEventListener('change', taken, true);
  draw();
  settle();
  frame = requestAnimationFrame(tick);
}
async function end() {
  commitAll();
  const { from, kept } = studio.lesson;
  const project = store.giveBack();
  studio.lesson = null;
  clear();
  studio.playing = false;
  if (project) enter(project, { screen: from === 'projects' ? 'model' : from });
  Object.assign(studio, kept);
  if (!project || from === 'projects') {
    if (!project) {
      studio.project = null;
      studio.model = null;
    }
    studio.screen = 'projects';
    await refreshRows();
  }
  render();
}
async function leave() {
  const { lesson } = studio;
  if (lesson.leaving) return undefined;
  /* At the end there is nothing left to lose. */
  if (lesson.step === count()) return end();
  lesson.leaving = true;
  guide.hide();
  const yes = await confirm({
    title: 'Leave the tutorial?',
    danger: false,
    yes: 'Leave',
    no: 'Stay',
    text: `You are on step ${lesson.step + 1} of ${count()}. ${
      store.paused?.project ? 'Your own project is as you left it.' : 'You can start it again at any time.'
    }`
  });
  if (yes) return end();
  lesson.leaving = false;
  return undefined;
}
/* Projects has no place for the tutorial, so going there is a way of leaving it. */
async function leaveBy() {
  const { screen } = studio.lesson;
  await leave();
  if (studio.lesson) goTo(screen || 'model');
}
export const acts = {
  tutorial: start,
  'lesson-help': () => {
    closeAll();
    commitAll();
    const { lesson } = studio;
    if (lesson.met || lesson.step === count()) return;
    lesson.helped = true;
    lesson.back = null;
    make(step().id);
    lesson.since = 0;
  },
  'lesson-back': () => {
    const { lesson } = studio;
    lesson.back = Math.max(0, (lesson.back ?? lesson.step) - 1);
  },
  'lesson-forward': () => {
    studio.lesson.back = null;
  },
  'lesson-own': async () => {
    await end();
    newProject();
  },
  'lesson-end': async () => {
    await end();
    toast('You can start the tutorial again from the help menu.');
  },
  'lesson-leave': leave
};
