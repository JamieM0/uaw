/* The icon picker's emoji and words, and the icons it offers for real names. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { search, suggest } from '../assets/js/studio/emoji-match.js';

const read = (name) => JSON.parse(readFileSync(new URL(`../assets/static/${name}`, import.meta.url), 'utf8'));
const data = read('studio-emoji.json');
const KINDS = ['actor', 'equipment', 'resource', 'product', 'location', 'digital', 'task'];
const icons = (list) => list.map((found) => found.e);
const first = (text, kind) => icons(suggest(data, { text, kind, limit: 3 }));

/* The icon that must come first for a name. */
const FIRST = [
  // Food
  ['Baker', 'actor', '🧑‍🍳'],
  ['Sous Chef', 'actor', '🧑‍🍳'],
  ['Waiter', 'actor', '🤵'],
  ['Commercial Oven', 'equipment', '🔥'],
  ['Stand Mixer', 'equipment', '🌀'],
  ['Flour', 'resource', '🌾'],
  ['Coffee Beans', 'resource', '🫘'],
  ['Risen Dough', 'product', '🍞'],
  ['Bake bread', 'task', '🍞'],
  ['knead_dough', 'task', '👐'],
  ['Peel potatoes', 'task', '🥔'],
  // Healthcare
  ['Triage nurse', 'actor', '🧑‍⚕️'],
  ['Autoclave', 'equipment', '♨️'],
  ['MRI scanner', 'equipment', '🩻'],
  ['Blood sample', 'resource', '🩸'],
  ['Operating theatre', 'location', '🏥'],
  ['Sterilise trays', 'task', '♨️'],
  ['Take blood pressure', 'task', '🩺'],
  ['Administer medication', 'task', '💉'],
  // Factories and workshops
  ['Tablet Press Operator', 'actor', '🧑‍🏭'],
  ['PCB Technician', 'actor', '🧑‍🔧'],
  ['SMT Pick & Place', 'equipment', '🤖'],
  ['Hydraulic Press', 'equipment', '🗜️'],
  ['Conveyor belt', 'equipment', '⚙️'],
  ['Screws', 'resource', '🔩'],
  ['Assembled PCBs', 'product', '🟩'],
  ['Assembly line', 'location', '🏭'],
  ['Tighten bolts', 'task', '🪛'],
  ['Weigh ingredients', 'task', '⚖️'],
  // Laboratories
  ['Junior Chemist', 'actor', '🧑‍🔬'],
  ['Quality Control Lab', 'location', '🔬'],
  ['Test sample', 'task', '🧪'],
  // Warehouses, shops, and transport
  ['Forklift driver', 'actor', '👷'],
  ['Forklift', 'equipment', '🚚'],
  ['Barcode Scanner', 'equipment', '🏷️'],
  ['Cardboard boxes', 'resource', '📦'],
  ['Shipping label', 'digital', '🏷️'],
  ['Cold storage', 'location', '❄️'],
  ['Load truck', 'task', '🚚'],
  ['add_to_cart', 'task', '🛒'],
  ['Clear customs', 'task', '🛃'],
  ['Refuel vehicle', 'task', '⛽'],
  // Software and offices
  ['AI agent', 'actor', '🤖'],
  ['Data Scientist', 'actor', '🧑‍💻'],
  ['Accountant', 'actor', '🧑‍💼'],
  ['Invoice', 'digital', '🧾'],
  ['Dashboard', 'digital', '📊'],
  ['Customer database', 'digital', '🗃️'],
  ['Server Room', 'location', '🖥️'],
  ['Deploy to production', 'task', '🚀'],
  ['Approve invoice', 'task', '🧾'],
  ['Schedule appointment', 'task', '📅'],
  ['Wait for approval', 'task', '⏳'],
  ['Fix bug', 'task', '🐛'],
  // Farms, building, energy, cleaning, teaching, hotels, and safety
  ['Beekeeper', 'actor', '🧑‍🌾'],
  ['Combine Harvester', 'equipment', '🚜'],
  ['Harvest wheat', 'task', '🌾'],
  ['Shear sheep', 'task', '🐑'],
  ['Tower crane', 'equipment', '🏗️'],
  ['Lay bricks', 'task', '🧱'],
  ['Wind turbine', 'equipment', '🌬️'],
  ['Charge battery', 'task', '🔋'],
  ['Sweep floor', 'task', '🧹'],
  ['Empty bins', 'task', '🗑️'],
  ['Teach class', 'task', '🧑‍🏫'],
  ['Check in guest', 'task', '🛎️'],
  ['Extinguish fire', 'task', '🧯'],
  ['Lock door', 'task', '🔒'],
  // The last word of a thing's name says what it is, and a task has a verb and an object.
  ['Starter kits', 'product', '🧰'],
  ['Pack kit', 'task', '📦'],
  ['Packer', 'actor', '👷'],
  ['Parts', 'resource', '🔩'],
  ['Packing bench', 'location', '🪑'],
  ['Mop floor', 'task', '🧹'],
  ['Change tyre', 'task', '🛞'],
  ['pick_items', 'task', '🛒'],
  ['Packaging Station', 'location', '📦'],
  ['Sample tubes', 'equipment', '🧪'],
  ['Fire station', 'location', '🚒'],
  ['Coffee bar', 'location', '☕'],
  ['Birthday cards', 'product', '✉️'],
  ['Phone cases', 'product', '📱'],
  ['Error log', 'digital', '📒'],
  ['Stock level', 'digital', '📊'],
  ['Line lead', 'actor', '🧑‍💼'],
  ['Traffic cones', 'equipment', '🚧'],
  ['Dish washer', 'equipment', '🍽️'],
  ['Copper pipes', 'resource', '🚰'],
  ['empty_ice_tray', 'task', '🧊'],
  ['change_dressing', 'task', '🩹'],
  ['book_meeting_room', 'task', '📅'],
  ['charge_forklift', 'task', '🔋'],
  ['finish_weekly_report', 'task', '📊'],
  ['Enteric Coating Solution', 'resource', '🧪'],
  ['Component Storage', 'location', '📦'],
  ['Storage Room', 'location', '📦']
];

/* An icon that must be among the first three, where more than one is right. */
const NEAR = [
  ['Security guard', 'actor', '💂'],
  ['Baker', 'actor', '🍞'],
  ['Forklift', 'equipment', '🚜'],
  ['Water pump', 'equipment', '💧'],
  ['Biological Indicator Incubator', 'equipment', '🌡️'],
  ['Pan Sauces', 'product', '🥘'],
  ['Coated Tablets', 'product', '💊'],
  ['Purchase order', 'digital', '📝'],
  ['Contract', 'digital', '📜'],
  ['Loading Dock', 'location', '🅿️'],
  ['Clean room', 'location', '😷'],
  ['Clean room', 'task', '🧹'],
  ['Send invoice', 'task', '🧾'],
  ['Inspect weld', 'task', '🔍'],
  ['review_and_release', 'task', '👀'],
  ['Repair pump', 'task', '🛠️'],
  ['Truck driver', 'actor', '🚚']
];

/* Icons that fit only another sense of a word in the name, and must not be offered at all. */
const NEVER = [
  ['Starter kits', 'product', '🥗▶️'],
  ['Mop floor', 'task', '🛗🏢'],
  ['Change tyre', 'task', '✏️🪙💵'],
  ['pick_items', 'task', '🔍⛏️'],
  ['Enteric Coating Solution', 'resource', '💡🧩'],
  ['Stock level', 'digital', '🍲'],
  ['Traffic cones', 'equipment', '🍦'],
  ['Copper pipes', 'resource', '🪙'],
  ['change_dressing', 'task', '🥗'],
  ['Component Storage', 'location', '🛅'],
  ['Stand Mixer', 'equipment', '🧍'],
  ['Unit 7', 'location', '➗'],
  ['Unit 7', 'equipment', '➗']
];

test('emoji data: groups, emoji, and words keep to the contract', () => {
  assert.ok(data.groups.length >= 10 && data.groups.length <= 16);
  const groups = new Set(data.groups.map((group) => group.id));
  assert.equal(groups.size, data.groups.length);
  for (const group of data.groups) assert.ok(group.name && data.emoji.some((entry) => entry.g === group.id));
  assert.ok(data.emoji.length >= 560 && data.emoji.length <= 660, `${data.emoji.length} emoji`);

  const bare = data.emoji.map((entry) => entry.e.replaceAll('\uFE0F', ''));
  assert.deepEqual(
    bare.filter((emoji, at) => bare.indexOf(emoji) !== at),
    []
  );
  const graphemes = new Intl.Segmenter('en', { granularity: 'grapheme' });
  for (const { e, name, g, k, t } of data.emoji) {
    assert.ok(groups.has(g), `${e} has the group "${g}"`);
    assert.equal([...graphemes.segment(e)].length, 1, `${e} is one grapheme`);
    assert.match(e, /\p{Emoji}/u);
    assert.doesNotMatch(e, /\p{Emoji_Modifier}/u, `${e} has no skin tone`);
    // A character that is text by default needs U+FE0F, or Windows draws it in black and white.
    if (/^\P{Emoji_Presentation}$/u.test(e)) assert.fail(`${e} needs U+FE0F`);
    assert.ok(name && name === name.toLowerCase().trim(), `${e} is called "${name}"`);
    assert.ok(k.length >= 20 && k.length <= 40, `${e} has ${k.length} keywords`);
    assert.equal(new Set(k).size, k.length, `${e} repeats a keyword`);
    for (const word of k)
      assert.ok(/^\S+( \S+)*$/.test(word) && word === word.toLowerCase(), `${e} "${word}"`);
    for (const kind of t ?? []) assert.ok(KINDS.includes(kind), `${e} suits "${kind}"`);
  }
  for (const kind of KINDS)
    assert.ok(data.emoji.filter((entry) => entry.t?.includes(kind)).length > 20, kind);
});

test('emoji data: no word is spread over many emoji', () => {
  const uses = new Map();
  for (const { e, k } of data.emoji) for (const word of k) uses.set(word, [...(uses.get(word) ?? []), e]);
  assert.deepEqual(
    [...uses].filter(([, list]) => list.length > 10),
    []
  );
});

test('emoji suggestions: at least 90% of the names in the samples get one', () => {
  const names = new Map();
  for (const { simulation } of read('simulation-library.json').simulations) {
    const kinds = { digital_object: 'digital', service: 'digital' };
    for (const { name, type } of simulation.world.objects)
      names.set(`${type} ${name}`, [name, kinds[type] ?? type]);
    for (const { name, id } of simulation.process.tasks)
      names.set(`task ${name ?? id}`, [name ?? id, 'task']);
  }
  assert.ok(names.size > 200, `${names.size} names`);
  const without = [...names.values()].filter(([text, kind]) => !suggest(data, { text, kind }).length);
  assert.ok(without.length <= names.size * 0.1, `No icon for: ${without.map(([text]) => text).join(', ')}`);
});

test('emoji suggestions: the icon a sensible person would pick', () => {
  const wrong = [];
  for (const [text, kind, icon] of FIRST) {
    const found = first(text, kind);
    if (found[0] !== icon) wrong.push(`${text} (${kind}): ${icon} is not first in ${found.join(' ')}`);
  }
  for (const [text, kind, icon] of NEAR) {
    const found = first(text, kind);
    if (!found.includes(icon)) wrong.push(`${text} (${kind}): ${icon} is not in ${found.join(' ')}`);
  }
  assert.deepEqual(wrong, []);
});

test('emoji suggestions: no icon for another sense of a word', () => {
  const graphemes = new Intl.Segmenter('en', { granularity: 'grapheme' });
  const wrong = [];
  for (const [text, kind, never] of NEVER) {
    const found = icons(suggest(data, { text, kind }));
    for (const { segment } of graphemes.segment(never))
      if (found.includes(segment)) wrong.push(`${text} (${kind}): ${segment} is in ${found.join(' ')}`);
  }
  assert.deepEqual(wrong, []);
});

test('emoji suggestions: endings, spellings, and the way a name is written make no difference', () => {
  const same = [
    ['Sterilise tray', 'Sterilising trays', 'STERILIZE TRAYS', 'sterilised-trays', 'sterilise_the_tray_2'],
    ['Bake loaf', 'Baking loaves', 'bakeLoaf', 'Bake 4 loaves!'],
    ['Label box', 'Labelling boxes', 'Labeling boxes', 'Labelled box'],
    ['Pick and place', 'Pick & Place', 'pick, place']
  ];
  for (const [one, ...others] of same)
    for (const other of others) assert.equal(first(other, 'task')[0], first(one, 'task')[0], other);
  // A word that only looks like it has an ending keeps its own meaning.
  assert.equal(first('Onions', 'resource')[0], '🧅');
  assert.ok(!first('Corner', 'location').includes('🌽'));
  assert.ok(!first('Bandages', 'resource').includes('🎸'));
});

test('emoji suggestions: the name leads, and the other fields help', () => {
  // A person's own name says nothing, so the type and the role decide.
  assert.deepEqual(suggest(data, { text: 'Alice', kind: 'actor' }), []);
  assert.equal(first(['Alice', 'actor'], 'actor')[0], '🧑');
  assert.equal(first(['Alice', 'actor', 'Barista'], 'actor')[0], '🧑‍🍳');
  const long =
    'Load the oven with bread, wait for the timer, then move the tray to the rack beside the door.';
  assert.equal(first(['Invoice', 'digital', 'Office', 'approved', long], 'digital')[0], '🧾');
  // The other fields help a name that says little, and never one that says enough.
  assert.equal(first(['Unit 7', 'equipment'], 'equipment')[0], '⚙️');
  for (const [name, kind] of [...FIRST, ...NEAR, ...NEVER]) {
    const alone = icons(suggest(data, { text: name, kind }));
    const all = icons(suggest(data, { text: [name, kind, 'Bakery', 'on a stand', long], kind }));
    assert.deepEqual(all.slice(0, alone.length), alone, name);
  }
  // The kind settles a name that could be two things.
  assert.equal(first('Train', 'equipment')[0], '🚆');
  assert.equal(first('Train staff', 'task')[0], '🧑‍🏫');
});

test('emoji suggestions: the shape of the answer, the limit, and nothing to go on', () => {
  const [baker] = suggest(data, { text: 'Baker', kind: 'actor' });
  assert.deepEqual(baker, { e: '🧑‍🍳', name: 'cook', g: 'people' });
  assert.ok(suggest(data, { text: 'Clean equipment and check water temperature' }).length <= 8);
  assert.equal(suggest(data, { text: 'Clean equipment and check water temperature', limit: 2 }).length, 2);
  for (const text of [undefined, '', '  ', '42', '!?', 'qwrtzx', [], [undefined]])
    assert.deepEqual(suggest(data, { text, kind: 'task' }), []);
  assert.deepEqual(suggest(data), []);
});

test('emoji search: whole words, the start of a word, and phrases', () => {
  const found = (query) => icons(search(data, query));
  assert.equal(found('wrench')[0], '🔧');
  assert.equal(found('ster')[0], '♨️');
  assert.equal(found('STERILIZE')[0], '♨️');
  assert.equal(found('cold sto')[0], '❄️');
  assert.equal(found('quality check')[0], '✅');
  assert.ok(found('tire').includes('🛞') && found('tyre').includes('🛞'));
  assert.ok(found('nurse').includes('🧑‍⚕️'));
  // Every typed word counts, and icons with only some of them come up when none has all.
  assert.deepEqual(found('ladder'), found(' Ladder '));
  assert.ok(found('robot baker').includes('🤖') && found('robot baker').includes('🧑‍🍳'));
  // Pasting an emoji finds it, with or without U+FE0F.
  assert.deepEqual(found('⚙'), ['⚙️']);
  assert.deepEqual(Object.keys(search(data, 'oven')[0]), ['e', 'name', 'g']);
  assert.ok(found('s').length <= 60);
  assert.equal(search(data, 's', { limit: 5 }).length, 5);
  for (const query of ['', '   ', undefined, null, '?!', 'qwrtzx']) assert.deepEqual(search(data, query), []);
});

test('emoji search: every emoji can be found by its name', () => {
  const lost = data.emoji.filter(({ e, name }) => !icons(search(data, name)).includes(e));
  assert.deepEqual(
    lost.map(({ e, name }) => `${e} ${name}`),
    []
  );
});
