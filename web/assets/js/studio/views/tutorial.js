/* The tutorial: a real project on loan. The person's own work is set aside and given back at the end. */
import { btn, icon } from '../ui.js';
import { studio, store, enter, change, recompute, render, refreshRows, openProblems } from '../session.js';
import { play, setTime } from '../clock.js';
import { value } from '../model.js';
import { commitAll, openAt } from '../source.js';
import { html, raw } from '../html.js';
import { confirm, toast } from '../layers.js';

const CONTENT = '/assets/static/tutorial-content.json';
let steps = null;
/* A step is done when the project itself shows it. */
const ends = (model, id) => model && value(model, id, 'quantity', model.end);
const DONE = {
  parts_three: () => studio.model?.byId.get('parts')?.properties?.quantity === 3,
  problems_seen: () => studio.screen === 'simulate' && studio.view.simulate === 'problems',
  kit_packed: () => ends(studio.model, 'parts') === 2 && ends(studio.model, 'kits') === 1,
  finished: () => Boolean(studio.model) && studio.time >= studio.model.end - 0.01,
  violation_followed: () => {
    if (
      studio.view.simulate === 'problems' &&
      studio.screen === 'simulate' &&
      openProblems().some(
        (problem) => problem.metric_id === 'inventory.parts_non_negative' && problem.time === 550
      )
    )
      studio.lesson.saw = true;
    return (
      Boolean(studio.lesson.saw) &&
      studio.model?.byId.get('parts')?.properties?.quantity === 3 &&
      !openProblems().length
    );
  }
};
const step = () => steps[studio.lesson.step];
/* Called on every redraw, so the panel knows the moment a step is done. */
const finished = () => {
  const s = step();
  return (studio.lesson.done[s.id] ||= !s.done || DONE[s.done]());
};

export function lesson() {
  const current = step();
  const done = finished();
  const last = studio.lesson.step === steps.length - 1;
  return html`<section class="lesson" aria-label="Tutorial">
    <div class="words">
      <h2>${current.title}<span>${studio.lesson.step + 1} of ${steps.length}</span></h2>
      <div class="prose">${raw(current.instructions)}</div>
      ${done && current.success ? html`<p class="met" role="status">${icon('check')}${current.success}</p>` : ''}
    </div>
    <div class="acts">
      ${studio.lesson.step ? btn('lesson-back', 'Back') : ''}${
        current.help && !done ? btn('lesson-help', current.help.text, { cls: 'line' }) : ''
      }${
        last
          ? btn('lesson-end', 'Finish', { cls: 'main' })
          : done
            ? btn('lesson-next', 'Next', { cls: 'main' })
            : btn('lesson-next', 'Skip this step', { cls: 'line' })
      }${last ? '' : btn('lesson-leave', '', { icon: 'x', cls: 'icon', label: 'Leave the tutorial' })}
    </div>
  </section>`;
}
function arrive() {
  const project = step();
  const place = project.open || {};
  studio.screen = place.screen;
  if (place.view) studio.view[place.screen] = place.view;
  if (place.panes) studio.panes = [...place.panes];
  studio.selection = null;
  studio.sidePanel = 'inspector';
  studio.editorScope = 'whole';
  studio.playing = false;
  if (project.files && studio.lesson.step && !studio.lesson.put[project.id]) {
    studio.lesson.put[project.id] = true;
    change(project.files, { flash: true });
    recompute();
  }
  render();
  if (place.time != null) setTime(place.time, { force: true });
  const at = place.find ? studio.project.files.start.indexOf(place.find) : -1;
  if (at >= 0) openAt('start', at + place.find.length, { editor: true });
}
async function start() {
  if (studio.lesson) return;
  commitAll();
  steps ||= (await (await fetch(CONTENT)).json()).steps;
  const from = studio.screen;
  const p = await store.borrow(steps[0].files);
  play(false);
  enter(p, {
    lesson: { step: 0, done: {}, put: {}, saw: false, from, panes: [...studio.panes] },
    screen: 'editor',
    fresh: true
  });
  arrive();
}
async function end() {
  commitAll();
  const { from, panes } = studio.lesson;
  const project = store.giveBack();
  studio.lesson = null;
  studio.playing = false;
  studio.panes = panes;
  if (project) enter(project, { screen: from === 'projects' ? 'model' : from });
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
export const acts = {
  tutorial: start,
  'lesson-next': () => {
    commitAll();
    studio.lesson.step = Math.min(studio.lesson.step + 1, steps.length - 1);
    arrive();
  },
  'lesson-back': () => {
    commitAll();
    studio.lesson.step--;
    arrive();
  },
  'lesson-help': () => {
    const { file, from, to, append } = step().help;
    const text = studio.project.files[file];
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
        text: `You are on step ${studio.lesson.step + 1} of ${steps.length}. Your own project is waiting as you left it.`
      })
    )
      end();
  }
};
