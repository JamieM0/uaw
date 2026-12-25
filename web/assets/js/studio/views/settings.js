/* Settings, for Studio and for the open project, and the feedback form. */
import { btn, field, input, area, pick, select, check } from '../ui.js';
import { studio, recompute, render } from '../session.js';
import { SPEEDS, savePrefs } from '../state.js';
import { html } from '../html.js';
import { dialog, toast } from '../layers.js';
import { download } from '../events.js';
import { CHOICES, look, setLook } from './look.js';

const FEEDBACK = 'https://4hmwnax7r1.execute-api.us-east-1.amazonaws.com/default/uaw-feedback-handler';
let theme = () => {};
export const onTheme = (f) => {
  theme = f;
};
const row = (title, hint, control) =>
  html`<div class="setting">
    <div><b>${title}</b>${hint ? html`<small>${hint}</small>` : ''}</div>
    ${control}
  </div>`;
const press = (el) => {
  for (const b of el.parentElement.children) b.setAttribute('aria-pressed', String(b === el));
};
function settings() {
  const chosen = document.documentElement.dataset.theme || 'system';
  const project = studio.project && !studio.lesson && studio.screen !== 'projects' ? studio.project : null;
  const days = studio.model?.multi;
  dialog({
    title: 'Settings',
    body: html`<section>
        <h3>Studio</h3>
        ${row(
          'Theme',
          '',
          pick(
            'Theme',
            [
              ['light', 'Light'],
              ['dark', 'Dark'],
              ['system', 'System']
            ],
            chosen,
            'pick-theme',
            'wide'
          )
        )}${row(
          'Look',
          'Quiet has neutral greys and plain edges.',
          pick('Look', CHOICES, look(), 'pick-look', 'wide')
        )}${row(
          'Run while I type',
          'Off, Studio waits until you select Check now.',
          check('auto-check', 'On', studio.autoCheck)
        )}${row(
          'Playback speed',
          days ? 'Nights and closed days pass faster.' : '',
          select(
            'speed',
            SPEEDS.map((n) => [n, `${n}×`]),
            studio.speed,
            { label: 'Playback speed' }
          )
        )}${row(
          'Snap to the grid',
          'When you move things in Physical, Digital and Displays.',
          check('snap', 'On', studio.snapping)
        )}
      </section>
      ${
        project
          ? html`<section>
              <h3>${project.name}</h3>
              ${row(
                'Seed',
                'The same seed gives the Generator the same random values.',
                input('seed', project.seed, { number: true, label: 'Seed' })
              )}${row(
                'Agent',
                project.settings.agentEndpoint || 'On this computer',
                btn('agent-address', 'Change the address', { cls: 'line' })
              )}${row(
                'Older rules',
                'Checks from before Constraints. They run apart from the page, without the network.',
                btn('view-simulate', 'Open Rules', { cls: 'line', arg: 'rules' })
              )}
            </section>`
          : ''
      }`,
    foot: btn('dismiss', 'Done', { cls: 'main', focus: true }),
    on: {
      'pick-theme': (id, el) => {
        press(el);
        theme(id);
      },
      'pick-look': (id, el) => {
        press(el);
        setLook(id);
      }
    }
  });
}
function feedback() {
  const handle = dialog({
    title: 'Send feedback',
    body: html`<p>
        What were you trying to do, and what happened? This goes to the people who make WorkSpec, with the
        address of this page. Your project is not sent.
      </p>
      ${field(
        'Subject',
        input(null, '', { name: 'subject', focus: true, max: 200 })
      )}${field('Message', area(null, '', { name: 'body', rows: 6 }))}
      <div class="two">
        ${field('Your name, if you like', input(null, '', { name: 'name' }))}${field(
          'Email, if you want a reply',
          input(null, '', { name: 'email', type: 'email' })
        )}
      </div>`,
    foot: html`<span class="start">${btn('keep-feedback', 'Download instead')}</span
      >${btn('dismiss', 'Cancel', { cls: 'line' })}${btn(null, 'Send feedback', { cls: 'main', type: 'submit' })}`,
    on: {
      'keep-feedback': () => {
        const error = read(new FormData(handle.form));
        download(
          `${error.message}\n\n${[error.name, error.email].filter(Boolean).join(', ')}\n`,
          'workspec-feedback.txt',
          'text/plain'
        );
      }
    },
    submit: async (data) => {
      const answer = read(data);
      if (!data.get('subject').trim()) return handle.wrong('subject', 'Write a subject.');
      if (!data.get('body').trim()) return handle.wrong('body', 'Write a message.');
      const response = await fetch(FEEDBACK, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(answer)
      }).catch(() => null);
      if (!response?.ok) {
        handle.error(
          'It could not be sent. Check the connection and try again, or download it and send it later.'
        );
        return false;
      }
      toast('Thank you. Your feedback was sent.');
      return true;
    }
  });
}
const read = (data) => ({
  name: data.get('name').trim() || 'Anonymous',
  email: data.get('email').trim(),
  message: `${data.get('subject').trim()}\n\n${data.get('body').trim()}`,
  pageUrl: location.origin + location.pathname
});
export const acts = { settings, feedback };
export const sets = {
  'auto-check': (on) => {
    studio.autoCheck = on;
    savePrefs();
    if (on && studio.needsCheck) {
      recompute();
      render();
    }
  },
  speed: (value) => {
    studio.speed = +value;
    savePrefs();
    render();
  },
  snap: (on) => {
    studio.snapping = on;
    savePrefs();
    render();
  }
};
