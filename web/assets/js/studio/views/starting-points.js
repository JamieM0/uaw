/* What an empty Process, Objects, Physical or Rules view offers: real first steps, each drawn as it
   will look. Digital and Displays keep theirs beside their own drawings. Every set has six, so that
   three or six across always fill their rows. */
import { studio, edit } from '../session.js';
import { html } from '../html.js';
import { icon, starter } from '../ui.js';
import { performerMark } from '../parts.js';
import { addLocation, addObject, addTask, baseType, setAt, item } from '../edit.js';
import { performersOf } from './performers.js';
import { ppu } from '../model.js';
import { initials } from '../format.js';

const percent = (value) => `${value.toFixed(2)}%`;

/* ---------- Work ----------
   People take the first performers of the project when there are some, and are added when there are none. */
const OPERATOR = { name: 'Operator', type: 'actor' };
const WORK = [
  {
    id: 'steps',
    name: 'One after another',
    text: 'One person works through a list.',
    people: [OPERATOR],
    tasks: [
      { name: 'Prepare', by: 0, start: 0, length: 20 },
      { name: 'Make', by: 0, start: 20, length: 30, after: [0] },
      { name: 'Check', by: 0, start: 50, length: 15, after: [1] }
    ]
  },
  {
    id: 'together',
    name: 'Two people at once',
    text: 'Separate work that comes together at the end.',
    people: [OPERATOR, { name: 'Assistant', type: 'actor' }],
    tasks: [
      { name: 'Prepare', by: 0, start: 0, length: 30 },
      { name: 'Fetch parts', by: 1, start: 0, length: 25 },
      { name: 'Assemble', by: 0, start: 30, length: 30, after: [0, 1] }
    ]
  },
  {
    id: 'machine',
    name: 'A machine does the middle',
    text: 'Someone loads it, and comes back when it has finished.',
    people: [OPERATOR, { name: 'Machine', type: 'equipment' }],
    tasks: [
      { name: 'Load', by: 0, start: 0, length: 15 },
      { name: 'Run', by: 1, start: 15, length: 30, after: [0] },
      { name: 'Unload', by: 0, start: 45, length: 20, after: [1] }
    ]
  },
  {
    id: 'line',
    name: 'A line of stations',
    text: 'Each station starts when the one before it finishes.',
    people: [OPERATOR, { name: 'Assistant', type: 'actor' }, { name: 'Packer', type: 'actor' }],
    tasks: [
      { name: 'Cut', by: 0, start: 0, length: 20 },
      { name: 'Join', by: 1, start: 20, length: 25, after: [0] },
      { name: 'Pack', by: 2, start: 45, length: 20, after: [1] }
    ]
  },
  {
    id: 'batches',
    name: 'Two batches, one machine',
    text: 'The second batch waits until the machine is free.',
    people: [OPERATOR, { name: 'Machine', type: 'equipment' }],
    tasks: [
      { name: 'Load 1', by: 0, start: 0, length: 20 },
      { name: 'Batch 1', by: 1, start: 20, length: 25, after: [0] },
      { name: 'Load 2', by: 0, start: 45, length: 20, after: [1] },
      { name: 'Batch 2', by: 1, start: 65, length: 25, after: [2] }
    ]
  },
  {
    id: 'helper',
    name: 'Help for the busy part',
    text: 'A second person joins, and leaves when it is quiet again.',
    people: [OPERATOR, { name: 'Assistant', type: 'actor' }],
    tasks: [
      { name: 'Open', by: 0, start: 0, length: 20 },
      { name: 'Serve', by: 0, start: 20, length: 35, after: [0] },
      { name: 'Help', by: 1, start: 20, length: 35, after: [0] },
      { name: 'Close', by: 0, start: 55, length: 20, after: [1, 2] }
    ]
  }
];
function lanes({ people, tasks }) {
  const end = Math.max(...tasks.map((task) => task.start + task.length));
  return html`<span class="mini">
    ${people.map(
      (person, index) =>
        html`<span class="mini-lane"
          >${performerMark({ slot: index, tag: initials(person.name) })}<span class="mini-track"
            >${tasks
              .filter((task) => task.by === index)
              .map(
                (task) =>
                  html`<i
                    class="mini-bar p${index + 1}"
                    style="left:${percent((task.start / end) * 100)};width:${percent((task.length / end) * 100)}"
                    >${task.name}</i
                  >`
              )}</span
          ></span
        >`
    )}
  </span>`;
}
export const workStarts = () =>
  WORK.map((start) => starter('start-work', start.id, lanes(start), start.name, start.text));
/* Someone of the same sort who is already in the project, or someone new. */
function staff(sim, people) {
  const known = performersOf(studio.model);
  return people.map(({ name, type }) => {
    const same = known.findIndex((object) => baseType(sim, object.type) === type);
    return same < 0 ? addObject(sim, { name, type }, studio.project.settings) : known.splice(same, 1)[0].id;
  });
}
function startWork(id) {
  const { people, tasks } = WORK.find((start) => start.id === id);
  edit(
    (sim) => {
      const who = staff(sim, people);
      const ids = [];
      for (const { name, by, length, after = [] } of tasks)
        ids.push(
          addTask(sim, studio.model.frame, {
            name,
            performer: who[by],
            duration: length,
            after: after.map((index) => ids[index])
          })
        );
    },
    { flash: true }
  );
}

/* ---------- People and things ---------- */
const THINGS = [
  {
    type: 'actor',
    name: 'A person',
    text: 'Someone who does the work.',
    example: 'Baker',
    states: [
      ['free', 27],
      ['kneading', 46],
      ['free', 27]
    ]
  },
  {
    type: 'equipment',
    name: 'Equipment',
    text: 'A machine, tool or place to work, which can do tasks too.',
    example: 'Oven',
    states: [
      ['cold', 25],
      ['hot', 45],
      ['dirty', 30]
    ]
  },
  {
    type: 'resource',
    name: 'A material',
    text: 'Something that is used up, refilled or counted.',
    example: 'Flour',
    steps: [
      ['5 kg', 8, 30],
      ['', 45, 35],
      ['1.5 kg', 78, 35]
    ],
    now: '1.5 kg'
  },
  {
    type: 'product',
    name: 'A product',
    text: 'What the work makes, counted as it is finished.',
    example: 'Loaf',
    steps: [
      ['', 92, 40],
      ['', 50, 30],
      ['', 8, 30]
    ],
    now: '24'
  },
  {
    type: 'service',
    name: 'A service',
    text: 'A system or supply that runs by itself.',
    example: 'Booking system',
    states: [
      ['running', 45],
      ['full', 25],
      ['closed', 30]
    ]
  },
  {
    type: 'digital_object',
    name: 'A record',
    text: 'A file, order or message that tasks read and update.',
    example: 'Order',
    states: [
      ['new', 28],
      ['picked', 37],
      ['sent', 35]
    ]
  }
];
const segments = (states, on) =>
  html`<span class="mini-states"
    >${states.map(
      ([word, width], index) =>
        html`<i class="${index === on ? 'on' : ''}" style="width:${percent(width)}">${word}</i>`
    )}</span
  >`;
/* A quantity as steps. Each is [label, percent from the top, percent wide]. */
function steps(list, extra = '') {
  let x = 0;
  const path = list.map(([, y, width], index) => `${index ? 'V' : 'M0 '}${y}H${(x += width)}`).join('');
  return html`<span class="mini-plot"
    ><svg viewBox="0 0 100 100" preserveAspectRatio="none"><path d="${path}" /></svg>${extra}</span
  >`;
}
const thing = ({ type, example, states, steps: levels, now }) =>
  html`<span class="mini card">
    <span class="mini-name"
      >${
        type === 'actor' ? performerMark({ slot: 0, tag: 'B' }) : icon(type)
      }<b>${example}</b>${now ? html`<small>${now}</small>` : ''}</span
    >${states ? segments(states, 1) : steps(levels)}
  </span>`;
export const thingStarts = () =>
  THINGS.map((start) => starter('add-object', start.type, thing(start), start.name, start.text));

/* ---------- Places, in metres ---------- */
const PLACES = [
  {
    id: 'row',
    name: 'Rooms in a row',
    text: 'Things arrive, are worked on, and leave.',
    places: [
      { name: 'Goods in', x: 0, y: 0, width: 6.5, height: 6, joins: [1] },
      { name: 'Work area', x: 8, y: 0, width: 8, height: 6, joins: [2] },
      { name: 'Goods out', x: 17.5, y: 0, width: 6.5, height: 6 }
    ]
  },
  {
    id: 'stations',
    name: 'Stations in one room',
    text: 'Benches or machines that share a floor.',
    places: [
      { name: 'Workshop', x: 0, y: 0, width: 24, height: 11 },
      { name: 'Station 1', x: 1.5, y: 3.5, width: 6, height: 5.5, inside: 0 },
      { name: 'Station 2', x: 9, y: 3.5, width: 6, height: 5.5, inside: 0 },
      { name: 'Station 3', x: 16.5, y: 3.5, width: 6, height: 5.5, inside: 0 }
    ]
  },
  {
    id: 'corridor',
    name: 'Rooms on a corridor',
    text: 'People move between rooms to reach the work.',
    places: [
      { name: 'Reception', x: 0, y: 0, width: 7, height: 5, joins: [3] },
      { name: 'Room 1', x: 8.5, y: 0, width: 7, height: 5, joins: [3] },
      { name: 'Room 2', x: 17, y: 0, width: 7, height: 5, joins: [3] },
      { name: 'Corridor', x: 0, y: 7, width: 24, height: 3 }
    ]
  },
  {
    id: 'loop',
    name: 'Stations in a loop',
    text: 'The work ends beside the place where it began.',
    places: [
      { name: 'Workshop', x: 0, y: 0, width: 24, height: 11.5 },
      { name: 'Station 1', x: 1.5, y: 2.75, width: 6, height: 3.5, inside: 0, joins: [2] },
      { name: 'Station 2', x: 9, y: 2.75, width: 6, height: 3.5, inside: 0, joins: [3] },
      { name: 'Station 3', x: 16.5, y: 2.75, width: 6, height: 3.5, inside: 0, joins: [4] },
      { name: 'Station 4', x: 16.5, y: 7, width: 6, height: 3.5, inside: 0, joins: [5] },
      { name: 'Station 5', x: 9, y: 7, width: 6, height: 3.5, inside: 0 }
    ]
  },
  {
    id: 'yard',
    name: 'A building and its yard',
    text: 'Vehicles stay outside, and the work is inside.',
    places: [
      { name: 'Building', x: 0, y: 0, width: 15, height: 12 },
      { name: 'Office', x: 1.5, y: 3, width: 5, height: 7.5, inside: 0, joins: [2] },
      { name: 'Store', x: 8, y: 3, width: 5.5, height: 7.5, inside: 0, joins: [3] },
      { name: 'Yard', x: 16.5, y: 0, width: 7.5, height: 12 }
    ]
  },
  {
    id: 'floors',
    name: 'Two floors',
    text: 'Work that moves up and down between levels.',
    places: [
      { name: 'Upstairs', x: 0, y: 0, width: 24, height: 5, joins: [2] },
      { name: 'Entrance', x: 0, y: 6.5, width: 8, height: 5, joins: [2] },
      { name: 'Stairs', x: 9.5, y: 6.5, width: 5, height: 5, joins: [3] },
      { name: 'Downstairs', x: 16, y: 6.5, width: 8, height: 5 }
    ]
  }
];
function floorplan({ places }) {
  const wide = Math.max(...places.map((place) => place.x + place.width));
  const high = Math.max(...places.map((place) => place.y + place.height));
  return html`<span class="mini-plan" style="aspect-ratio:${wide}/${high}"
    >${places.map(
      (place) =>
        html`<i
          style="left:${percent((place.x / wide) * 100)};top:${percent((place.y / high) * 100)};width:${percent((place.width / wide) * 100)};height:${percent((place.height / high) * 100)}"
          >${place.name}</i
        >`
    )}</span
  >`;
}
export const placeStarts = () =>
  PLACES.map((start) => starter('start-places', start.id, floorplan(start), start.name, start.text));
function startPlaces(id) {
  const { places } = PLACES.find((start) => start.id === id);
  const metre = ppu(studio.model);
  edit(
    (sim) => {
      const ids = [];
      for (const { name, inside, x, y, width, height } of places)
        ids.push(
          addLocation(sim, {
            name,
            parentId: ids[inside],
            shape: { x: x * metre, y: y * metre, width: width * metre, height: height * metre }
          })
        );
      /* A connection is kept at both of its ends. */
      const joined = ids.map((_, index) =>
        places.flatMap(({ joins = [] }, other) =>
          other === index ? joins : joins.includes(index) ? [other] : []
        )
      );
      joined.forEach((others, index) => {
        if (others.length)
          setAt(
            item(sim, 'location', ids[index]),
            'connectedLocations',
            others.map((other) => ids[other])
          );
      });
    },
    { flash: true }
  );
}

/* ---------- Rules ----------
   with: what a project without objects gets with the rule, so that there is something for it to test. */
const broken = (style) => html`<i class="mini-broke" style="${style}">${icon('problem')}</i>`;
export const RULES = [
  {
    kind: 'limit',
    name: 'A value never drops too low',
    text: 'Flour never drops below 1 kg.',
    with: {
      object: { name: 'Flour', type: 'resource' },
      values: { quantity: 5, unit: 'kg' },
      rule: { kind: 'limit', limit: 'min', property: 'quantity', value: 1 }
    },
    picture: () =>
      html`<span class="mini card"
        ><span class="mini-name">${icon('resource')}<b>Flour</b></span
        >${steps(
          [
            ['', 6, 30],
            ['', 38, 32],
            ['', 92, 38]
          ],
          html`<i class="mini-limit" style="top:66%"></i>${broken('left:62%;top:66%')}`
        )}</span
      >`
  },
  {
    kind: 'most',
    name: 'A value never goes too high',
    text: 'The fridge never gets warmer than 5 °C.',
    with: {
      object: { name: 'Fridge', type: 'equipment' },
      values: { temperature: 4 },
      rule: { kind: 'limit', limit: 'max', property: 'temperature', value: 5 }
    },
    picture: () =>
      html`<span class="mini card"
        ><span class="mini-name">${icon('equipment')}<b>Fridge</b></span
        >${steps(
          [
            ['', 88, 34],
            ['', 60, 28],
            ['', 10, 38]
          ],
          html`<i class="mini-limit" style="top:34%"></i>${broken('left:62%;top:34%')}`
        )}</span
      >`
  },
  {
    kind: 'end',
    name: 'Something is true at the end',
    text: 'The oven is clean when the run finishes.',
    with: {
      object: { name: 'Oven', type: 'equipment' },
      values: { state: 'clean' },
      rule: { kind: 'end', property: 'state', value: 'clean' }
    },
    picture: () =>
      html`<span class="mini card"
        ><span class="mini-name">${icon('equipment')}<b>Oven</b></span
        >${segments(
          [
            ['hot', 38],
            ['dirty', 27],
            ['clean', 35]
          ],
          2
        )}</span
      >`
  },
  {
    kind: 'never',
    name: 'Something never happens',
    text: 'The steriliser is never faulty.',
    with: {
      object: { name: 'Steriliser', type: 'equipment' },
      values: { state: 'ready' },
      rule: { kind: 'never', property: 'state', value: 'faulty' }
    },
    picture: () =>
      html`<span class="mini card"
        ><span class="mini-name">${icon('equipment')}<b>Steriliser</b></span
        ><span class="mini-over"
          >${segments([
            ['running', 42],
            ['faulty', 30],
            ['ready', 28]
          ])}${broken('left:42%;top:0')}</span
        ></span
      >`
  },
  {
    kind: 'model',
    name: 'The project is complete',
    text: 'Every task has someone to do it, before anything runs.',
    picture: () =>
      html`<span class="mini card">
        ${[
          ['Mix dough', 'p1', 'BA'],
          ['Preheat oven', 'p2', 'AS'],
          ['Pack loaves', '', '']
        ].map(
          ([name, hue, tag]) =>
            html`<span class="mini-name"
              >${
                hue
                  ? html`<span class="who ${hue}">${tag}</span>`
                  : html`<i class="mini-nobody">${icon('problem')}</i>`
              }<b>${name}</b></span
            >`
        )}</span
      >`
  },
  {
    kind: 'write',
    name: 'Anything else',
    text: 'Write the check yourself, in JavaScript.',
    picture: () =>
      html`<span class="mini card mini-code"
        ><code>(ctx) =&gt; {</code><code> // null while it holds</code><code> return null;</code
        ><code>}</code></span
      >`
  }
];
export const ruleStarts = () =>
  RULES.map((start) => starter('start-rule', start.kind, start.picture(), start.name, start.text));

export const acts = { 'start-work': startWork, 'start-places': startPlaces };
