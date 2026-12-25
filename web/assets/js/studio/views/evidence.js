/* What broke a rule: one sentence with the numbers, and the value drawn against what the rule allows. */
import { html } from '../html.js';
import { label, valueAt } from '../model.js';
import { remPixels, textWidth, tickText, ticksOf, token } from '../parts.js';
import { prop, show, showAs } from '../format.js';
import { DAY } from '../calendar.js';
import { axis, dayRange, domain, isNumber } from '../time-axis.js';

const MOMENT = 1e-6;
/* ---------- What the rule allows ----------
   From the rule's own report: { min, max }, { not }, one value, or names such as minimum_temperature_c, which
   belongs to chamber_temperature_c. Null when the report says it in another way, such as a sentence. */
function ruleOf(expected, property) {
  if (/^(number|string|boolean)$/.test(typeof expected)) return { is: expected };
  if (!expected || typeof expected !== 'object') return null;
  const named = String(property).split('_');
  const rule = {};
  for (const [key, value] of Object.entries(expected)) {
    if (key === 'not' && typeof value !== 'object') rule.not = value;
    const [, kind, about] = key.match(/^(min|max)(?:imum)?(?:_(.+))?$/) || [];
    if (kind && typeof value === 'number' && (about || '').split('_').every((x) => !x || named.includes(x)))
      rule[kind] = value;
  }
  return Object.keys(rule).length ? rule : null;
}
const allows = (rule, value) =>
  !(value < rule.min || value > rule.max) &&
  (rule.not === undefined || value !== rule.not) &&
  (rule.is === undefined || value === rule.is);
/* A rule about one value that is a sentence in the source, such as "sold out", is not that value. */
const comparable = (rule, observed) => {
  const one = rule.is ?? rule.not;
  return typeof observed === (one === undefined ? 'number' : typeof one);
};
/* What a rule needs, for a label: "at least 0", "10 to 90 °C", "never faulty", "exactly 3". */
function needs(rule, said) {
  if (rule.not !== undefined) return `never ${said(rule.not)}`;
  if (rule.is !== undefined) return typeof rule.is === 'number' ? `exactly ${said(rule.is)}` : said(rule.is);
  if (rule.max === undefined) return `at least ${said(rule.min)}`;
  if (rule.min === undefined) return `at most ${said(rule.max)}`;
  return `${show(rule.min)} to ${said(rule.max)}`;
}
/* The same beside the name of a value: "must be clean". */
const brief = ({ rule, said }) =>
  rule.is !== undefined && typeof rule.is !== 'number' ? `must be ${said(rule.is)}` : needs(rule, said);
/* How far a number is from what is allowed: "1 too low". */
function missed(rule, value, said) {
  if (typeof value !== 'number') return '';
  const low = rule.min ?? rule.is;
  const high = rule.max ?? rule.is;
  return value < low ? `${said(low - value)} too low` : value > high ? `${said(value - high)} too high` : '';
}

/* ---------- What happened ---------- */
const sayer = (model, id, property) => {
  const unit = property === 'quantity' && model.byId.get(id)?.properties?.unit;
  return (value) =>
    property === 'location'
      ? value
        ? model.place(value)
        : 'nowhere'
      : `${showAs(property, value)}${unit && typeof value === 'number' ? ` ${unit}` : ''}`;
};
/* Reads one broken rule. series: the value that the rule found, when that is one value of one object. */
function read(model, problem, tracks) {
  const { property, observed, expected } = problem.violation || {};
  const time = problem.time ?? model.end;
  const rule = observed === undefined || observed === null ? null : ruleOf(expected, property);
  if (!rule || !comparable(rule, observed) || allows(rule, observed)) return { time };
  const [series, ...others] = tracks.filter((one) => valueAt(one, time)?.value === observed);
  const said = sayer(model, tracks[0]?.object, property);
  if (!series || others.length) return { time, rule, said, observed };
  const before = valueAt(series, Math.max(time - MOMENT, series.points[0].time))?.value;
  /* A value that had not just changed when the run ended was tested there, and only there. */
  const atEnd =
    time >= model.end - MOMENT && (rule.is !== undefined || before === observed) && time > model.start;
  const back = series.points.find((point) => point.time > time + MOMENT && allows(rule, point.value));
  return {
    time,
    rule,
    said,
    observed,
    series,
    fromStart: time <= model.start + MOMENT,
    before: before !== observed && allows(rule, before) ? before : undefined,
    atEnd,
    until: atEnd ? time : (back?.time ?? model.end),
    back: Boolean(back)
  };
}
const nameOf = (model, { object, property }) =>
  property === 'state'
    ? model.nameOf(object)
    : `${model.nameOf(object)} ${prop(property).name.toLowerCase()}`;
function sentence(model, { time, rule, said, observed, series, before, fromStart, atEnd, until, back }) {
  const at = label(model, time);
  const value = html`<b class="bad">${said(observed)}</b>`;
  const off = missed(rule, observed, said);
  const need = needs(rule, said);
  const but = off ? html`, so it was <b>${off}</b>` : '';
  if (!series)
    return html`The rule found ${value} at <b>${at}</b>. It allows
      <b>${need}</b>${off ? html`, so that is <b>${off}</b>` : ''}.`;
  const name = nameOf(model, series);
  const placed = series.property === 'location';
  const number = typeof observed === 'number';
  const did = placed
    ? 'moved to'
    : number && typeof before === 'number'
      ? observed < before
        ? 'fell to'
        : 'rose to'
      : 'became';
  const was = placed ? 'was at' : 'was';
  const what = atEnd
    ? html`${name} ${was} ${value} when the run ended at <b>${at}</b>.`
    : before !== undefined
      ? html`${name} ${was} ${said(before)}, then ${did} ${value} at <b>${at}</b>.`
      : fromStart
        ? html`${name} ${was} ${value} from the start.`
        : html`${name} ${was} ${value} at <b>${at}</b>.`;
  const verb = rule.is !== undefined ? 'needs' : 'allows';
  const allowed =
    rule.not !== undefined
      ? html`The rule never allows ${said(rule.not)}.`
      : html`The rule ${verb} <b>${need}</b>${but}.`;
  const stay = atEnd
    ? ''
    : back
      ? rule.not !== undefined
        ? ` It stayed that way until ${label(model, until)}.`
        : ` It was ${rule.min !== undefined && rule.max !== undefined ? 'in that range' : need} again at ${label(model, until)}.`
      : until > time
        ? ' It stayed that way to the end of the run.'
        : '';
  return html`${what} ${allowed}${stay}`;
}

/* ---------- The chart ----------
   The value is one strong line with its numbers on it. What the rule forbids is tinted, up to a line that is
   named. From the moment the rule breaks until the value is allowed again, the line is red. */
const TALL = 8.5;
const LOW = 5.5;
const pieces = (series, from, to) =>
  series.points
    .map((point, index) => ({
      from: Math.max(point.time, from),
      to: Math.min(series.points[index + 1]?.time ?? to, to),
      value: point.value
    }))
    .filter((piece) => piece.to > piece.from || (piece.from === to && piece.to === to));
function numbers(series, timeAxis, width, height, found, limited) {
  const px = remPixels();
  const all = pieces(series, timeAxis.from, timeAxis.to).filter((piece) => typeof piece.value === 'number');
  if (!all.length) return '';
  const { rule, time, until, atEnd } = found;
  const mine = found.series === series;
  const say = found.sayFor(series);
  const lines = !limited
    ? []
    : [
        ['min', rule.min],
        ['max', rule.max],
        ['is', rule.is],
        ['not', rule.not]
      ].filter(([, value]) => typeof value === 'number');
  const values = [...all.map((piece) => piece.value), ...lines.map(([, value]) => value)];
  const [least, most] = [Math.min(...values), Math.max(...values)];
  /* Room above and below for the numbers. */
  const edge = 1.375 * px;
  const yOf = (value) =>
    most === least ? height / 2 : edge + ((most - value) / (most - least)) * (height - 2 * edge);
  const xOf = (t) => (Math.min(100, Math.max(0, timeAxis.percentAt(t))) / 100) * width;
  const path = (list) =>
    list
      .map(
        ({ from, to, value }, index) =>
          `${index ? 'L' : 'M'}${xOf(from).toFixed(1)} ${yOf(value).toFixed(1)}H${xOf(to).toFixed(1)}`
      )
      .join('');
  /* What was wrong from the start was never right. */
  const whole = mine && found.fromStart && found.before === undefined;
  const broken =
    !mine || atEnd
      ? []
      : all
          .map((piece) => ({
            ...piece,
            from: Math.max(piece.from, whole ? timeAxis.from : time),
            to: Math.min(piece.to, until)
          }))
          .filter((piece) => piece.to > piece.from);
  const first = broken[0];
  /* The drop itself is part of what broke. */
  const drop =
    first && found.before !== undefined
      ? `M${xOf(time).toFixed(1)} ${yOf(found.before).toFixed(1)}V${yOf(first.value).toFixed(1)}`
      : '';
  /* Numbers go where there is room, the ones that matter most first, and never across a line. */
  const boxes = [];
  const high = 0.875 * px;
  const strokes = all.flatMap(({ from, to, value }, index) => [
    { left: xOf(from), right: xOf(to), top: yOf(value), bottom: yOf(value) },
    ...(index
      ? [
          {
            left: xOf(from),
            right: xOf(from),
            top: Math.min(yOf(all[index - 1].value), yOf(value)),
            bottom: Math.max(yOf(all[index - 1].value), yOf(value))
          }
        ]
      : [])
  ]);
  strokes.push(...lines.map(([, value]) => ({ left: 0, right: width, top: yOf(value), bottom: yOf(value) })));
  const meets = (a, b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
  const place = (text, at, value, { cls = '', under = false, end = false } = {}) => {
    const wide = textWidth(text, 0.75 * px, token('--strong')) + 2;
    const tops = [yOf(value) - high - 4, yOf(value) + 4];
    /* A label that is not about one moment can stand further along its line. */
    const steps = cls === 'limit' ? Array.from({ length: 24 }, (_, index) => index * -0.04 * width) : [0];
    for (const step of steps) {
      const left = Math.min(Math.max(4, (end ? at - wide - 4 : at + 5) + step), width - wide - 2);
      for (const top of under ? [tops[1], tops[0]] : tops) {
        const box = { left, right: left + wide, top, bottom: top + high };
        const near = (line) => ({
          left: line.left - 2,
          right: line.right + 2,
          top: line.top - 1,
          bottom: line.bottom + 1
        });
        if (top < 0 || top + high > height || [...boxes, ...strokes.map(near)].some((one) => meets(box, one)))
          continue;
        boxes.push(box);
        return html`<b class="${cls}" style="left:${left.toFixed(1)}px;top:${top.toFixed(1)}px">${text}</b>`;
      }
    }
    return '';
  };
  const labels = [];
  if (mine) {
    const off = missed(rule, found.observed, say);
    labels.push(
      place(
        `${say(found.observed)}${off ? ` (${off})` : ''}`,
        xOf(atEnd ? timeAxis.to : time),
        found.observed,
        {
          cls: 'bad',
          under: found.observed < (rule.min ?? rule.is),
          end: atEnd
        }
      )
    );
  }
  for (const [kind, value] of lines)
    labels.push(
      place(
        { min: 'at least ', max: 'at most ', is: 'exactly ', not: 'never ' }[kind] + say(value),
        width,
        value,
        { cls: 'limit', under: kind === 'max', end: true }
      )
    );
  const told = new Set(mine ? [found.observed] : []);
  for (const piece of [...all].sort(
    (a, b) => (b.to === time) - (a.to === time) || b.to - b.from - (a.to - a.from)
  )) {
    const text = say(piece.value);
    /* A number that is next to the same number says nothing. */
    if (told.has(piece.value) && mine && piece.value === found.observed) continue;
    /* A change in the last moment of the run has its number in front of it. */
    const end = piece.from === timeAxis.to;
    if (!end && piece.to !== time && xOf(piece.to) - xOf(piece.from) < textWidth(text, 0.75 * px) + 4)
      continue;
    labels.push(place(text, xOf(piece.from), piece.value, { end }));
  }
  const wash = (top, bottom) =>
    html`<i class="no" style="top:${top.toFixed(1)}px;height:${Math.max(0, bottom - top).toFixed(1)}px"></i>`;
  return html`${lines.map(([kind, value]) =>
      kind === 'min' ? wash(yOf(value), height) : kind === 'max' ? wash(0, yOf(value)) : ''
    )}
    <svg viewBox="0 0 ${width} ${height}" preserveAspectRatio="none" aria-hidden="true">
      ${lines.map(([, value]) => html`<path class="limit" d="M0 ${yOf(value)}H${width}" />`)}
      <path d="${path(all)}" />
      ${broken.length ? html`<path class="bad" d="${drop}${path(broken)}" />` : ''}
    </svg>
    ${
      mine
        ? html`<i
            class="dot"
            style="left:${xOf(atEnd ? timeAxis.to : time).toFixed(1)}px;top:${yOf(found.observed).toFixed(1)}px"
          ></i>`
        : ''
    }${labels}`;
}
/* Words, such as a state: a band for each value. The ones that broke the rule are red. */
function bands(series, timeAxis, width, found) {
  const px = remPixels();
  const say = found.sayFor(series);
  const mine = found.series === series;
  const list = pieces(series, timeAxis.from, timeAxis.to);
  return list.map((piece, index) => {
    const left = timeAxis.percentAt(piece.from);
    const wide = timeAxis.percentAt(piece.to) - left;
    const bad =
      mine &&
      (found.atEnd
        ? index === list.length - 1
        : piece.to > found.time && piece.from < found.until && !allows(found.rule, piece.value));
    const text = say(piece.value);
    const fits = (wide / 100) * width > textWidth(text, 0.75 * px, token('--strong')) + 0.75 * px;
    return html`<i
      class="is ${bad ? 'bad' : ''}"
      title="${text}"
      style="left:${left.toFixed(2)}%;width:${wide.toFixed(2)}%"
      >${fits ? html`<b>${text}</b>` : ''}</i
    >`;
  });
}

/* width: the room for the chart in pixels. Returns the markup, and whether it says what the rule expects. */
export function evidence(model, problem, tracks, width) {
  const px = remPixels();
  const found = read(model, problem, tracks);
  found.sayFor = (series) => sayer(model, series.object, series.property);
  const told = Boolean(found.rule);
  /* A run of many days shows the day it broke. Otherwise the chart ends where the run does. */
  const [from, to] = model.multi
    ? dayRange(model, Math.floor(Math.min(found.time, model.end - MOMENT) / DAY))
    : [domain(model)[0], model.end];
  /* The limit belongs to this value: it is the one the rule found, or the only one it is about. */
  const isAbout = (series) => (found.series ? found.series === series : tracks.length === 1);
  const names = tracks.map((series) => [model.nameOf(series.object), prop(series.property).name]);
  const noted = (series) => told && !isNumber(series) && isAbout(series);
  const lane = Math.min(
    16 * px,
    Math.max(
      ...names.map(([name]) => textWidth(name, 0.8125 * px)),
      ...names.map(([, property], index) =>
        textWidth(property + (noted(tracks[index]) ? `: ${brief(found)}` : ''), 0.75 * px)
      )
    ) +
      1.625 * px
  );
  const trackWidth = Math.max(200, Math.floor(width - lane - px - 2));
  const timeAxis = axis(from, Math.max(to, found.time, from + 1), trackWidth);
  const inside = problem.times.filter((time) => time >= timeAxis.from && time <= timeAxis.to);
  const words = inside.length
    ? `${found.atEnd ? 'The run ended' : 'Broke'} at ${label(model, inside[0])}`
    : '';
  const half = (textWidth(words, 0.75 * px, token('--strong')) / 2 / trackWidth) * 100;
  const mark = inside.length ? Math.min(Math.max(timeAxis.percentAt(inside[0]), half), 100 - half) : null;
  const apart = half + (24 / trackWidth) * 100;
  const markup = html`<h3>${told ? 'What happened' : 'The values over the run'}</h3>
    ${told ? html`<p class="account">${sentence(model, found)}</p>` : ''}
    ${
      tracks.length
        ? html`<div class="evidence" style="--lane:${Math.ceil(lane)}px">
            <div class="ticks" aria-hidden="true">
              ${ticksOf(model, timeAxis)
                .filter((t) => mark === null || Math.abs(timeAxis.percentAt(t) - mark) > apart)
                .map(
                  (t) =>
                    html`<span style="left:${timeAxis.percentAt(t)}%">${tickText(model, timeAxis, t)}</span>`
                )}${mark === null ? '' : html`<b style="left:${mark}%">${words}</b>`}
            </div>
            <div class="over" aria-hidden="true">
              ${ticksOf(model, timeAxis).map((t) => html`<i style="left:${timeAxis.percentAt(t)}%"></i>`)}${inside
                .slice(0, 60)
                .map((t) => html`<i class="broke" style="left:${timeAxis.percentAt(t)}%"></i>`)}
            </div>
            ${tracks.map((series, index) => {
              const counted = isNumber(series);
              const height = Math.round((counted ? (tracks.length > 1 ? LOW : TALL) : 2.75) * px);
              const limited = told && isAbout(series);
              return html`<div class="value" style="height:${height}px">
                <button type="button" data-act="open-object" data-arg="${series.object}">
                  <span class="cut">${names[index][0]}</span
                  ><small class="cut"
                    >${names[index][1]}${limited && !counted ? html`: <b>${brief(found)}</b>` : ''}</small
                  >
                </button>
                <div class="chart ${counted ? '' : 'words'}">
                  ${
                    counted
                      ? numbers(series, timeAxis, trackWidth, height, found, limited)
                      : bands(series, timeAxis, trackWidth, found)
                  }
                </div>
              </div>`;
            })}
          </div>`
        : ''
    }`;
  return { markup, told };
}
