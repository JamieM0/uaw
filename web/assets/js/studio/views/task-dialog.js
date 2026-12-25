/* The New task dialog. */
import { editable, studio, edit, select as choose } from '../session.js';
import { clockAt, readDay, writeDay } from '../calendar.js';
import { SNAP } from './timeline-gestures.js';
import { dialog } from '../layers.js';
import { html, $, patch } from '../html.js';
import { field, group, input, select, btn } from '../ui.js';
import { parseClock } from '../format.js';
import { addTask } from '../edit.js';
import { DAY } from '../model.js';
import { shownAs } from '../parts.js';
import { setTime } from '../clock.js';
import { chooseTask, taskField } from './task-picker.js';
import { aboutTask, faceField, faceIn } from './emoji-picker.js';
import { performersOf, performerFields, performerFrom, performerId, watchPerformer } from './performers.js';
import { lengthField, lengthIn } from './length-field.js';
import { idFrom, watchId, withId } from './naming.js';

export function newTask() {
  const model = studio.model;
  if (!model || !editable()) return;
  const people = performersOf(model);
  const from = studio.selection?.kind === 'task' ? model.taskById.get(studio.selection.id) : null;
  const person =
    from?.performerId ||
    (studio.selection?.kind === 'object' && people.some((p) => p.id === studio.selection.id)
      ? studio.selection.id
      : people[0]?.id);
  const before = from || model.timed.at(-1);
  /* The day in view: the one searched for, the one of the selected task, or the one on the clock. */
  const asked = model.multi && studio.search.process.match(/\bday\s*(\d+)\b/i);
  const day = Math.floor(
    asked && studio.view.model === 'process' ? asked[1] - 1 : (from?.start ?? studio.time) / DAY
  );
  const at = clockAt(model.frame, Math.round((model.timed.length ? studio.time : 480) / SNAP) * SNAP);
  dialog({
    title: 'New task',
    body: html`${withId(
        group(
          'What gets done',
          faceField(
            input(null, '', {
              name: 'name',
              focus: true,
              label: 'What gets done',
              placeholder: 'For example, Load the oven',
              max: 120
            })
          )
        )
      )}
      <div class="two">
        ${performerFields(people, person)}${group('Duration', lengthField({ name: 'duration', minutes: 30 }))}
      </div>
      <div data-person></div>
      <div class="two uneven">
        ${field(
          'Starts',
          select(
            null,
            [...(model.tasks.length ? [['after', 'After another task']] : []), ['at', 'At a time']],
            model.tasks.length ? 'after' : 'at',
            { name: 'starts' }
          )
        )}
        <div data-start>${startField(model, model.tasks.length ? 'after' : 'at', before, day, at)}</div>
      </div>`,
    foot: html`${btn('dismiss', 'Cancel', { cls: 'line' })}${btn(null, 'Add task', { cls: 'main', type: 'submit' })}`,
    on: { 'choose-task': chooseTask({ tasks: () => model.tasks.filter((task) => !task.made) }) },
    ready: (d) => {
      faceIn(d, (form) => aboutTask({ name: form.elements.name.value }));
      watchId(d.form, 'task');
      watchPerformer(d.form);
      $('[name=starts]', d.form).addEventListener('change', (event) =>
        patch($('[data-start]', d.form), startField(model, event.target.value, before, day, at))
      );
    },
    submit: (data, handle) => {
      const name = String(data.get('name')).trim();
      const length = lengthIn(handle.form.elements.duration);
      const who = performerFrom(data);
      const clock = data.get('at') == null ? null : parseClock(data.get('at'));
      if (!name) return handle.wrong('name', 'Say what gets done.');
      const { id: own, error } = idFrom(data, 'task');
      if (error) return handle.wrong('own-id', error);
      if (who.error) return handle.wrong('person', who.error);
      if (!(length.minutes > 0))
        return handle.wrong('duration', 'Enter how long it takes, such as 30 or 1h 15m.');
      const onDay = data.get('day') == null ? 0 : readDay(model.frame, data.get('day'));
      if (onDay == null)
        return handle.wrong('day', model.frame.dated ? 'Choose a date in the run.' : 'Days count from 1.');
      if (data.get('starts') === 'at' && clock == null)
        return handle.wrong('at', 'Enter a time, such as 09:30.');
      const id = edit(
        (sim) =>
          addTask(
            sim,
            model.frame,
            {
              id: own,
              name,
              emoji: data.get('emoji'),
              performer: performerId(sim, who),
              duration: length.minutes,
              unit: length.unit,
              ...(data.get('starts') === 'after'
                ? { after: [data.get('after')] }
                : { start: onDay * DAY + clock })
            },
            data.get('after') || from?.id
          ),
        { flash: true }
      );
      if (id) {
        const task = studio.model.taskById.get(id);
        choose('task', id);
        if (task?.scheduled && studio.screen === 'simulate') setTime(task.start, { force: true });
        handle.from = shownAs('task', id);
      }
      return true;
    }
  });
}
const startField = (model, how, before, day, at) =>
  how === 'after'
    ? field('Which task', taskField(model, 'after', before))
    : model.tasks.length
      ? html`<div class="two">
          ${field(
            model.frame.dated ? 'Date' : 'Day',
            input(null, writeDay(model.frame, day), {
              name: 'day',
              type: model.frame.dated ? 'date' : null,
              number: !model.frame.dated
            })
          )}${field('Time', input(null, at, { name: 'at', placeholder: '09:30' }))}
        </div>`
      : field('Time', input(null, at, { name: 'at', placeholder: '09:30' }));
