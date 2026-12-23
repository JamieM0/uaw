/* What an empty Process, Objects, Physical or Rules view offers: real first steps, each drawn as it
   will look. Digital and Displays keep theirs beside their own drawings. */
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
const thing = ({ type, example, states, steps: levels }) =>
  html`<span class="mini card">
    <span class="mini-name"
      >${
        type === 'actor' ? performerMark({ slot: 0, tag: 'B' }) : icon(type)
      }<b>${example}</b>${levels ? html`<small>1.5 kg</small>` : ''}</span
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
      { name: 'Goods in', x: 0, y: 0, width: 6, height: 6, joins: [1] },
      { name: 'Work area', x: 7.5, y: 0, width: 9, height: 6, joins: [2] },
      { name: 'Goods out', x: 18, y: 0, width: 6, height: 6 }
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

/* ---------- Rules ---------- */
const broken = (style) => html`<i class="mini-broke" style="${style}">${icon('problem')}</i>`;
const RULES = [
  {
    kind: 'limit',
    name: 'A value stays within a limit',
    text: 'Flour never drops below 1 kg.',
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
    kind: 'end',
    name: 'Something is true at the end',
    text: 'The oven is clean when the run finishes.',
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
  }
];
export const ruleStarts = () =>
  RULES.map((start) => starter('add-rule', start.kind, start.picture(), start.name, start.text));

export const acts = { 'start-work': startWork, 'start-places': startPlaces };
