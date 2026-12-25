/* Finds the icons that suit a thing's name, and the icons a person searches for. The words are in studio-emoji.json. */

// Words that join other words and say nothing about the thing itself.
const SMALL = new Set(
  (
    'a an the and or of for to at by with from into onto per via as is are be been was were it its this that these ' +
    'those their our my your his her each every any some then than when while until after before if has have had ' +
    'will can does'
  ).split(' ')
);

// These say something inside a phrase, as in "sign off" or "log in", and nothing on their own.
const LOOSE = new Set('up out off on in over down not no do all'.split(' '));

// What follows one of these describes what came before it: "certificate of analysis", "wait for approval".
const LINKS = new Set('of for to at by with from into onto per via'.split(' '));

// Last words that say little about a thing. In "coating station" it is the coating that tells.
const VAGUE = new Set(
  (
    'machine equipment station system unit area room line set service product material work job day time type state ' +
    'status item batch data level zone floor site bay surface center centre operation point supply management ' +
    'process plant test section thing stuff group resource location digital object actor new old first second third ' +
    'last final main general daily weekly monthly'
  ).split(' ')
);

// First words of a task that say little about it. In "change tyre" it is the tyre that tells.
const VAGUE_VERBS = new Set(
  (
    'change make take get give put set use run process perform prepare handle issue finish carry bring go have ' +
    'complete do batch day new first second third last final main general daily weekly monthly'
  ).split(' ')
);

// Forms that no ending rule reaches.
// prettier-ignore
const IRREGULAR = {
  men: 'man', women: 'woman', children: 'child', mice: 'mouse', geese: 'goose', feet: 'foot', teeth: 'tooth',
  sent: 'send', built: 'build', bought: 'buy', sold: 'sell', froze: 'freeze', ground: 'grind', spun: 'spin',
  woven: 'weave', wound: 'wind', held: 'hold', kept: 'keep', paid: 'pay', shipped: 'ship', drawn: 'draw',
  written: 'write', driven: 'drive', risen: 'rise', chosen: 'choose', taken: 'take', torn: 'tear', worn: 'wear',
  cleanup: 'clean', analyses: 'analysis', diagnoses: 'diagnosis', delivery: 'deliver', deliveries: 'deliver',
  maintenance: 'maintain', signature: 'sign', mixture: 'mix', receipt: 'receive',
  analysis: 'analyse', diagnosis: 'diagnose', synthesis: 'synthesise', removal: 'remove', refusal: 'refuse'
};

// Words that only look like a verb with an ending. "Corner" is not something that corns.
const WHOLE = new Set(
  (
    'corner flower tower shower letter matter butter number paper water order counter master meter monitor motor ' +
    'factor doctor border power layer liver river silver copper rubber timber member center corridor tender ' +
    'server vector rotor sensor tractor folder poster feed speed need seed weed breed shed bed red ceiling ' +
    'wedding evening morning building bearing during nothing something string spring bring ring wing king thing ' +
    'summer winter dinner supper offer buffer finger cover hammer ladder lumber filter character quarter ' +
    'signal animal department compartment apartment basement cement moment element station ration nation portion ' +
    'section mission onion lotion caution auction version vision fraction function junction million battery ' +
    'nursery grocery factory party body story'
  ).split(' ')
);

// American spellings as the one spelling the index uses. spell() does the rest by rule.
// prettier-ignore
const SPELLINGS = {
  color: 'colour', labor: 'labour', laborer: 'labourer', vapor: 'vapour', odor: 'odour', harbor: 'harbour',
  flavor: 'flavour', armor: 'armour', neighbor: 'neighbour', favorite: 'favourite', honor: 'honour',
  fiber: 'fibre', liter: 'litre', center: 'centre', theater: 'theatre', aluminum: 'aluminium', tire: 'tyre',
  mold: 'mould', molding: 'moulding', plow: 'plough', catalog: 'catalogue', jewelry: 'jewellery', gray: 'grey',
  license: 'licence', defense: 'defence',
  airplane: 'aeroplane', anesthetic: 'anaesthetic', pediatric: 'paediatric', orthopedic: 'orthopaedic',
  fulfillment: 'fulfilment', enrollment: 'enrolment', artifact: 'artefact', caliper: 'calliper',
  chili: 'chilli', whiskey: 'whisky', yogurt: 'yoghurt', dialog: 'dialogue', maneuver: 'manoeuvre',
  sulfur: 'sulphur', labeling: 'labelling', labeler: 'labeller', labeled: 'labelled', fueling: 'fuelling'
};

/** One spelling for a word, so that "sterilize" and "sterilise" meet. */
function spell(word) {
  const same = Object.hasOwn(SPELLINGS, word) ? SPELLINGS[word] : word;
  if (!same.includes('z')) return same;
  return same
    .replace(/^(.{3,})iz(e|es|ed|er|ers|ing|ation|ations)$/, '$1is$2')
    .replace(/yz(e|es|ed|er|ing)$/, 'ys$1');
}

/** The words of a text, in order. "mixDough_2" is "mix dough". */
function words(text) {
  // Almost every keyword is plain already, and there are twenty thousand of them to read when the picker opens.
  if (typeof text === 'string' && /^[a-z]+( [a-z]+)*$/.test(text)) return text.split(' ').map(spell);
  return String(text ?? '')
    .replace(/(\p{Ll})(\p{Lu})/gu, '$1 $2')
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/['’]s?\b/g, '')
    .replace(/&/g, ' and ')
    .split(/[^\p{L}\p{N}]+/u)
    .filter((word) => word && !/^\d+$/.test(word))
    .map(spell);
}

/** The words that tell something. A text of small words alone keeps them. */
function telling(list) {
  const left = list.filter((word) => !SMALL.has(word));
  return left.length ? left : list;
}

/** What a word may be a form of, best guess first: [base, how sure]. The word itself is not in the list. */
function bases(word) {
  const list = [];
  const add = (base, sure) => base.length > 2 && /[aeiouy]/.test(base) && list.push([base, sure]);
  // An abbreviation such as "PCBs" has no vowel, so a plural needs none.
  const plural = (base) => base.length > 1 && list.push([base, 0.97]);
  if (Object.hasOwn(IRREGULAR, word)) add(IRREGULAR[word], 0.9);
  if (WHOLE.has(word) || WHOLE.has(word.replace(/s$/, ''))) {
    if (word.endsWith('s') && !WHOLE.has(word)) plural(word.slice(0, -1));
    return list;
  }
  // "Cutting" doubled a letter and "baking" lost an "e", so a stem has two readings.
  const stem = (base, sure) => {
    if (/([^aeiouy])\1$/.test(base)) {
      add(base, sure);
      add(base.slice(0, -1), sure);
    } else {
      add(base + 'e', sure);
      add(base, sure);
    }
  };
  let match;
  if (/[^su]s$|ss?es$/.test(word)) {
    if (word.endsWith('ies')) plural(word.slice(0, -3) + 'y');
    if (word.endsWith('ves')) (plural(word.slice(0, -3) + 'f'), plural(word.slice(0, -3) + 'fe'));
    if (/(s|x|z|ch|sh|o)es$/.test(word)) plural(word.slice(0, -2));
    plural(word.slice(0, -1));
  }
  if ((match = /^(.+)ied$/.exec(word))) add(match[1] + 'y', 0.9);
  if ((match = /^(.+)(ing|ings|ed)$/.exec(word))) stem(match[1], 0.9);
  if ((match = /^(.+)(ers?|ors?)$/.exec(word))) stem(match[1], 0.45);
  if ((match = /^(.{4,}|pay)(ments?|als?)$/.exec(word))) stem(match[1], 0.8);
  if ((match = /^(.+)ications?$/.exec(word))) add(match[1] + 'y', 0.8);
  if ((match = /^(.+)ations?$/.exec(word))) (add(match[1] + 'ate', 0.8), stem(match[1], 0.8));
  if ((match = /^(.+)ions?$/.exec(word))) stem(match[1], 0.8);
  if ((match = /^(.{4,})l?y$/.exec(word))) add(match[1], 0.6);
  return list;
}

const indexes = new WeakMap();

/** Every keyword by its first word, and each icon's words for search. Built once for each data object. */
function indexOf(data) {
  const known = indexes.get(data);
  if (known) return known;
  const phrases = new Map();
  const vocabulary = new Set();
  const entries = data.emoji.map((entry) => ({ name: words(entry.name), keys: entry.k.map(words) }));
  entries.forEach((entry, at) => {
    const seen = new Set();
    // The name is as strong as the first keyword. After that a word loses strength slowly.
    [entry.name, ...entry.keys].forEach((keyword, position) => {
      const place = Math.max(0, position - 1);
      const parts = telling(keyword);
      const key = parts.join(' ');
      if (!key || seen.has(key)) return;
      seen.add(key);
      parts.forEach((part) => vocabulary.add(part));
      // "Per unit" is not about a unit, so a phrase that comes down to one word speaks for no name.
      if (parts.length === 1 && keyword.length > 1) return;
      if (!phrases.has(key)) phrases.set(key, { key, parts, uses: [] });
      phrases.get(key).uses.push({ at, rank: 1 - (0.6 * place) / (place + 12) });
    });
  });
  const byFirst = new Map();
  for (const phrase of phrases.values()) {
    // A keyword that few icons share says more than one that many share.
    phrase.rare = 1 / (1 + 0.3 * Math.log(phrase.uses.length));
    const first = phrase.parts[0];
    if (!byFirst.has(first)) byFirst.set(first, []);
    byFirst.get(first).push(phrase);
  }
  const index = { byFirst, vocabulary, entries };
  indexes.set(data, index);
  return index;
}

/** The forms of a word that the index knows: Map of base to how sure. */
function forms(word, vocabulary) {
  const found = new Map();
  const plain = word.replace(/\d+$/, '').replace(/^\d+/, '');
  for (const start of new Set([word, plain])) {
    if (!start) continue;
    if (vocabulary.has(start)) found.set(start, 1);
    const guesses = bases(start);
    for (const [base, sure] of guesses) {
      // "Openings" is "opening", which is "open".
      if (vocabulary.has(base)) {
        if (!found.has(base)) found.set(base, sure);
        if (sure < 0.97) break;
      }
      if (sure >= 0.97)
        for (const [deeper, less] of bases(base))
          if (vocabulary.has(deeper) && !found.has(deeper)) {
            found.set(deeper, less);
            break;
          }
    }
  }
  return found;
}

// What a task is done to, when that says less than what is done: "degrease parts".
const VAGUE_OBJECTS = new Set('part sample sheet component order piece goods'.split(' '));

/**
 * How much each word of a text counts, from 0 to 1.
 * The last word of a thing's name is what it is, and the words before it only describe it: a starter kit is a kit.
 * A task's name has two words that count, what is done and what it is done to: "mop the warehouse floor".
 */
function weights(list, known, kind) {
  const task = kind === 'task';
  const isIn = (at, set) => [list[at], ...known[at].keys()].some((form) => set.has(form));
  const told = list.map((word, at) => word.length > 1 && !SMALL.has(word) && !isIn(at, LOOSE));
  const plain = (at) => told[at] && !isIn(at, task && at === 0 ? VAGUE_VERBS : VAGUE);
  // The part that names the thing ends at the first linking word, unless nothing before it tells anything.
  let end = list.findIndex(
    (word, at) => LINKS.has(word) && list.some((_, before) => before < at && plain(before))
  );
  if (end < 0) end = list.length;
  const telling = list.map((_, at) => at).filter((at) => at < end && plain(at));
  const head = telling.at(-1);
  const verb = task ? telling[0] : undefined;
  return list.map((word, at) => {
    if (!told[at]) return 0;
    if (at === verb) return 1.2;
    if (at === head) return task && isIn(at, VAGUE_OBJECTS) ? 0.6 : 1;
    if (!plain(at)) return 0.3;
    // "Rinse and dry" is two things to do.
    if (task && at < end && list[at - 1] === 'and') return 0.8;
    return 0.4;
  });
}

/** Adds up what one text says for each icon: Map of icon to score. */
function read(text, kind, index) {
  // What stands in brackets is an aside.
  const [, name, aside] = /^([^([]*)(.*)$/s.exec(String(text ?? ''));
  const main = words(name);
  const list = [...main, ...words(aside)];
  const known = list.map((word) => forms(word, index.vocabulary));
  const counts = weights(main.length ? main : list, known, kind);
  while (counts.length < list.length) counts.push(SMALL.has(list[counts.length]) ? 0 : 0.3);
  // Phrases are read without the small words, so the places of the others are needed.
  let places = list.map((_, at) => at).filter((at) => !SMALL.has(list[at]));
  if (!places.length) places = list.map((_, at) => at);
  const hits = new Map();
  places.forEach((place, at) => {
    for (const [first, sure] of known[place])
      for (const phrase of index.byFirst.get(first) ?? []) {
        const size = phrase.parts.length;
        if (at + size > places.length) continue;
        let certain = sure;
        let weight = counts[place];
        let more = 1;
        for (; more < size; more++) {
          const next = known[places[at + more]].get(phrase.parts[more]);
          if (!next) break;
          certain = Math.min(certain, next);
          weight += counts[places[at + more]];
        }
        if (more < size) continue;
        const last = places[at + size - 1];
        if (size > 1) {
          // A phrase that ends the name is the thing itself, even when its words are vague: "clean room".
          if (last === main.length - 1) weight = Math.max(weight, 1);
          weight *= 1.35;
        } else if (places.length === 1) weight ||= 0.3;
        if (!weight) continue;
        for (const { at: icon, rank } of phrase.uses) {
          if (!hits.has(icon)) hits.set(icon, []);
          hits.get(icon).push({ from: at, to: at + size, score: weight * certain * rank * phrase.rare });
        }
      }
  });
  const scores = new Map();
  for (const [icon, found] of hits) {
    // Each word of the text counts once for an icon, in the best keyword that holds it.
    found.sort((a, b) => b.score - a.score);
    const used = new Set();
    let total = 0;
    for (const hit of found) {
      let free = true;
      for (let at = hit.from; at < hit.to; at++) if (used.has(at)) free = false;
      if (!free) continue;
      for (let at = hit.from; at < hit.to; at++) used.add(at);
      total += hit.score;
    }
    scores.set(icon, total);
  }
  return scores;
}

/** How well an icon suits a kind of thing. An actor should look like someone, and other things should not. */
function fit(entry, kind) {
  if (!kind) return 1;
  const kinds = entry.t ?? [];
  if (kinds.includes(kind)) return kind === 'actor' ? 1.7 : 1.2;
  if (kind === 'actor') return 0.5;
  if (kinds.length === 1 && kinds[0] === 'actor') return 0.55;
  return kinds.length ? 0.95 : 1;
}

const answer = (data, scores, limit) =>
  [...scores]
    .sort((a, b) => b[1] - a[1] || a[0] - b[0])
    .slice(0, limit)
    .map(([at]) => ({ e: data.emoji[at].e, name: data.emoji[at].name, g: data.emoji[at].g }));

// How close to the best icon the others must come.
const NEAR = 0.5;

// A name whose best icon scores less than this has only a vague word, or a weak sense of one.
const LITTLE = 0.35;

/** The best icons for a thing, best first. An empty list when nothing fits. */
export function suggest(data, { text, kind, limit = 8 } = {}) {
  const index = indexOf(data);
  const best = (scores) => Math.max(0, ...scores.values());
  // Two icons that are right are better than four with two odd ones, so what is far behind the best is left out.
  // For an actor this comes before the kind is weighed: a truck driver may have the truck, after the people.
  const drop = (scores) => {
    const least = best(scores) * NEAR;
    for (const [icon, score] of scores) if (score < least) scores.delete(icon);
  };
  const weigh = (scores) => {
    if (kind === 'actor') drop(scores);
    for (const [icon, score] of scores) scores.set(icon, score * fit(data.emoji[icon], kind));
    if (kind !== 'actor') drop(scores);
    return scores;
  };
  const [name, ...others] = Array.isArray(text) ? text : [text];
  const told = read(name, kind, index);
  const little = best(told) < LITTLE;
  const scores = weigh(told);
  if (little) {
    // The other fields speak only when the name says little, as "Alice" and "Unit 7" do. The first of them counts
    // most, and a long description counts no more than a short one, because only its best icon scores count.
    const extra = new Map();
    others.forEach((other, place) => {
      for (const [icon, score] of read(other, kind, index))
        extra.set(icon, Math.max(extra.get(icon) ?? 0, Math.min(score, 1.5) / (1 + place * 0.5)));
    });
    weigh(extra);
    // What they add comes after what the name itself gives.
    const most = scores.size ? (0.9 * Math.min(...scores.values())) / best(extra) : 1;
    for (const [icon, score] of extra) if (!scores.has(icon)) scores.set(icon, score * most);
  }
  return answer(data, scores, limit);
}

/** What a person typed in the search box. An empty query returns an empty list. */
export function search(data, query, { limit = 60 } = {}) {
  const pasted = String(query ?? '').trim();
  if (!pasted) return [];
  const index = indexOf(data);
  const bare = (emoji) => emoji.replaceAll('\uFE0F', '');
  const same = data.emoji.findIndex((entry) => bare(entry.e) === bare(pasted));
  if (same >= 0) return answer(data, new Map([[same, 1]]), limit);
  const all = words(pasted);
  const typed = telling(all);
  if (!typed.length) return [];
  const whole = all.join(' ');
  // One typed word against one text: the word itself, a form of it, or its start.
  const tests = typed.map((word) => ({ word, known: forms(word, index.vocabulary) }));
  const hit = ({ word, known }, parts) => {
    const alone = parts.length === 1;
    let best = 0;
    for (const part of parts) {
      if (part === word) return alone ? 1 : 0.75;
      if (known.has(part)) best = Math.max(best, (alone ? 0.9 : 0.65) * known.get(part));
      else if (part.startsWith(word)) best = Math.max(best, alone ? 0.7 : 0.5);
    }
    return best;
  };
  const fades = (place) => 1 - (0.5 * place) / (place + 12);
  const every = new Map();
  const some = new Map();
  index.entries.forEach((entry, at) => {
    let total = 0;
    let met = 0;
    for (const test of tests) {
      let best = 1.3 * hit(test, entry.name);
      entry.keys.forEach((key, place) => {
        best = Math.max(best, hit(test, key) * fades(place));
      });
      if (best) met++;
      total += best;
    }
    if (!met) return;
    // The whole query as one phrase is stronger than the same words apart.
    if (typed.length > 1) {
      const place = entry.keys.findIndex((key) => key.join(' ').startsWith(whole));
      if (place >= 0) total += fades(place);
      if (entry.name.join(' ').startsWith(whole)) total += 1.3;
    }
    (met === tests.length ? every : some).set(at, total);
  });
  // Icons that match only some of the words are better than an empty panel, but only then.
  return answer(data, every.size ? every : some, limit);
}
