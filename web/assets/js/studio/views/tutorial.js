/* The tutorial: a real project on loan. The person's own work is set aside and given back at the end. */
import { html, raw, btn, icon, confirm, toast } from '../ui.js';
import { S, store, enter, change, recompute, render, refreshRows, openProblems } from '../session.js';
import { play, setTime } from '../clock.js';
import { value } from '../model.js';
import { commitAll, openAt } from '../source.js';

const CONTENT = '/assets/static/tutorial-content.json';
let steps = null;
/* A step is done when the project itself shows it. */
const ends = (m, id) => m && value(m, id, 'quantity', m.t1);
const DONE = {
  parts_three: () => S.m?.byId.get('parts')?.properties?.quantity === 3,
  problems_seen: () => S.screen === 'simulate' && S.view.simulate === 'problems',
  kit_packed: () => ends(S.m, 'parts') === 2 && ends(S.m, 'kits') === 1,
  finished: () => Boolean(S.m) && S.t >= S.m.t1 - 0.01,
  violation_followed: () => {
    if (
      S.view.simulate === 'problems' &&
      S.screen === 'simulate' &&
      openProblems().some((p) => p.metric_id === 'inventory.parts_non_negative' && p.time === 550)
    )
      S.lesson.saw = true;
    return (
      Boolean(S.lesson.saw) && S.m?.byId.get('parts')?.properties?.quantity === 3 && !openProblems().length
    );
  }
};
const step = () => steps[S.lesson.i];
/* Called on every redraw, so the panel knows the moment a step is done. */
const finished = () => {
  const s = step();
  return (S.lesson.done[s.id] ||= !s.done || DONE[s.done]());
};

export function lesson() {
  const s = step();
  const ok = finished();
  const last = S.lesson.i === steps.length - 1;
  return html`<section class="lesson" aria-label="Tutorial">
    <div class="words">
      <h2>${s.title}<span>${S.lesson.i + 1} of ${steps.length}</span></h2>
      <div class="prose">${raw(s.instructions)}</div>
      ${ok && s.success ? html`<p class="met" role="status">${icon('check')}${s.success}</p>` : ''}
    </div>
    <div class="acts">
      ${S.lesson.i ? btn('lesson-back', 'Back') : ''}${s.help && !ok ? btn('lesson-help', s.help.text, { cls: 'line' }) : ''}${last ? btn('lesson-end', 'Finish', { cls: 'main' }) : ok ? btn('lesson-next', 'Next', { cls: 'main' }) : btn('lesson-next', 'Skip this step', { cls: 'line' })}${last ? '' : btn('lesson-leave', '', { icon: 'x', cls: 'icon', label: 'Leave the tutorial' })}
    </div>
  </section>`;
}
function arrive() {
  const s = step();
  const o = s.open || {};
  S.screen = o.screen;
  if (o.view) S.view[o.screen] = o.view;
  if (o.panes) S.panes = [...o.panes];
  S.sel = null;
  S.side = 'inspector';
  S.scope = 'whole';
  S.playing = false;
  if (s.files && S.lesson.i && !S.lesson.put[s.id]) {
    S.lesson.put[s.id] = true;
    change(s.files, { flash: true });
    recompute();
  }
  render();
  if (o.t != null) setTime(o.t, { force: true });
  const at = o.find ? S.project.files.start.indexOf(o.find) : -1;
  if (at >= 0) openAt('start', at + o.find.length, { editor: true });
}
async function start() {
  if (S.lesson) return;
  commitAll();
  steps ||= (await (await fetch(CONTENT)).json()).steps;
  const from = S.screen;
  const p = await store.borrow(steps[0].files);
  play(false);
  enter(p, {
    lesson: { i: 0, done: {}, put: {}, saw: false, from, panes: [...S.panes] },
    screen: 'editor',
    fresh: true
  });
  arrive();
}
async function end() {
  commitAll();
  const { from, panes } = S.lesson;
  const p = store.giveBack();
  S.lesson = null;
  S.playing = false;
  S.panes = panes;
  if (p) enter(p, { screen: from === 'projects' ? 'model' : from });
  if (!p || from === 'projects') {
    if (!p) {
      S.project = null;
      S.m = null;
    }
    S.screen = 'projects';
    await refreshRows();
  }
  render();
}
export const acts = {
  tutorial: start,
  'lesson-next': () => {
    commitAll();
    S.lesson.i = Math.min(S.lesson.i + 1, steps.length - 1);
    arrive();
  },
  'lesson-back': () => {
    commitAll();
    S.lesson.i--;
    arrive();
  },
  'lesson-help': () => {
    const { file, from, to, append } = step().help;
    const text = S.project.files[file];
    commitAll();
    change({ [file]: append ? `${text.trimEnd()}\n\n${append}\n` : text.replace(from, to) }, { flash: true });
    recompute();
    render();
  },
  'lesson-end': async () => {
    await end();
    toast('You can start the tutorial again from the help menu.');
  },
  'lesson-leave': async () => {
    if (
      await confirm({
        title: 'Leave the tutorial?',
        danger: false,
        yes: 'Leave',
        no: 'Stay',
        text: `You are on step ${S.lesson.i + 1} of ${steps.length}. Your own project is waiting as you left it.`
      })
    )
      end();
  }
};
