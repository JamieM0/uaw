/* Lines between cards: square, round cards rather than over them, and never two in one place. Everything
   is in pixels. A card is { x, y, w, h }. An end is a card, and the row of it that the line belongs to. */
const APART = 8;
/* How far a line runs straight out of a card before it may turn, and how near it may pass to another. */
const STUB = 14;
const AIR = 5;
/* From the edge of a card to the tip of an arrow. The path ends this much before the tip. */
const GAP = 4;
const TIP = 1.5;
const ROUND = 8;
const BEND = 30;
const OUT = { r: [1, 0], l: [-1, 0], b: [0, 1], t: [0, -1] };
const flat = (side) => side === 'l' || side === 'r';
const middle = ({ x, y, w, h }) => [x + w / 2, y + h / 2];

/* A line leaves from the side that faces where it goes. Two rows of one card are joined on its right. */
function sides({ from: { card: a }, to: { card: b } }) {
  if (a === b) return ['r', 'r'];
  const across = b.x >= a.x + a.w ? b.x - a.x - a.w : a.x >= b.x + b.w ? -(a.x - b.x - b.w) : 0;
  const down = b.y >= a.y + a.h ? b.y - a.y - a.h : a.y >= b.y + b.h ? -(a.y - b.y - b.h) : 0;
  if (across && (Math.abs(across) > 2 * STUB || !down)) return across > 0 ? ['r', 'l'] : ['l', 'r'];
  return middle(b)[1] >= middle(a)[1] ? ['b', 't'] : ['t', 'b'];
}
/* Where each line meets its card. Lines that share a side are spread out, in the order of where they go. */
function ports(links) {
  const ends = links.flatMap((link) => {
    const [from, to] = sides(link);
    const made = [
      { link, end: link.from, side: from, arrow: Boolean(link.both) },
      { link, end: link.to, side: to, arrow: true }
    ];
    made[0].other = made[1];
    made[1].other = made[0];
    return made;
  });
  const groups = [];
  for (const port of ends) {
    const { card, row } = port.end;
    const box = flat(port.side) && row ? { ...card, ...row } : card;
    port.box = box;
    const far = port.other.end;
    if (flat(port.side)) {
      port.wish = box.y + box.h / 2;
      port.room = [box.y + 4, box.y + box.h - 4];
      port.order = middle(far.row ? { ...far.card, ...far.row } : far.card)[1];
      /* A line to another row of its own card turns first, so it is on the outside. */
      if (far.card === card) port.order += port.order > port.wish ? 1e6 : -1e6;
    } else {
      const left = Math.max(card.x, far.card.x);
      const right = Math.min(card.x + card.w, far.card.x + far.card.w);
      port.wish = left < right ? (left + right) / 2 : middle(card)[0];
      port.room = [card.x + 12, card.x + card.w - 12];
      port.order = middle(far.card)[0];
    }
    const group = groups.find(
      (g) => g.side === port.side && g.card === card && (!flat(port.side) || g.row?.y === row?.y)
    );
    if (group) group.ports.push(port);
    else groups.push({ side: port.side, card, row, ports: [port] });
  }
  const into = (value, [low, high]) => Math.min(Math.max(value, low), Math.max(low, high));
  for (const { ports: list } of groups) {
    list.sort((a, b) => a.order - b.order);
    const [low, high] = list[0].room;
    const step = Math.min(APART, (high - low) / Math.max(1, list.length - 1));
    const centre = list.reduce((sum, port) => sum + port.wish, 0) / list.length;
    const first = into(centre - (step * (list.length - 1)) / 2, [low, high - step * (list.length - 1)]);
    list.forEach((port, index) => (port.at = first + index * step));
  }
  /* A line that has a side to itself runs straight when it can. */
  for (const { ports: list } of groups)
    if (
      list.length === 1 &&
      flat(list[0].side) === flat(list[0].other.side) &&
      list[0].other.end.card !== list[0].end.card
    )
      list[0].at = into(list[0].other.at, list[0].room);
  for (const port of ends) {
    const { card } = port.end;
    const [dx, dy] = OUT[port.side];
    const gap = port.arrow ? GAP + TIP : 0;
    port.x = flat(port.side) ? (dx > 0 ? card.x + card.w : card.x) + dx * gap : port.at;
    port.y = flat(port.side) ? port.at : (dy > 0 ? card.y + card.h : card.y) + dy * gap;
    port.gap = gap;
  }
  return ends;
}
const crosses = (card, x1, y1, x2, y2, air) =>
  Math.max(x1, x2) > card.x - air &&
  Math.min(x1, x2) < card.x + card.w + air &&
  Math.max(y1, y2) > card.y - air &&
  Math.min(y1, y2) < card.y + card.h + air;
/* The room in front of a port, halved between the two cards that share it. */
function stub(port, cards) {
  const [dx, dy] = OUT[port.side];
  let room = 2 * (STUB + port.gap);
  for (const card of cards) {
    if (card === port.end.card) continue;
    if (!crosses(card, port.x, port.y, port.x + dx * room, port.y + dy * room, 0)) continue;
    const near =
      dx > 0
        ? card.x - port.x
        : dx < 0
          ? port.x - card.x - card.w
          : dy > 0
            ? card.y - port.y
            : port.y - card.y - card.h;
    room = Math.max(0, near);
  }
  const length = Math.min(STUB, room / 2);
  return [port.x + dx * length, port.y + dy * length];
}
const sorted = (values) =>
  [...new Set(values.map((value) => Math.round(value * 10) / 10))].sort((a, b) => a - b);
/* The lanes a line may use: beside every card, and halfway between two. */
function lanes(cards, start, size, ends) {
  const edges = cards.flatMap((card) => [card[start], card[start] + card[size]]).sort((a, b) => a - b);
  return sorted([
    ...ends,
    ...cards.flatMap((card) => [
      card[start] - STUB,
      card[start] - STUB - APART,
      card[start] + card[size] + STUB,
      card[start] + card[size] + STUB + APART
    ]),
    ...edges.slice(1).map((edge, index) => (edge + edges[index]) / 2)
  ]);
}
/* What it costs to run along here: its length, and a price for lying on another line or crossing it. */
function price(x1, y1, x2, y2, taken) {
  const length = Math.abs(x2 - x1) + Math.abs(y2 - y1);
  const level = y1 === y2;
  let cost = length;
  for (const [a1, b1, a2, b2] of taken) {
    const alike = level === (b1 === b2);
    const reach = alike ? APART - 1 : 0;
    if (
      Math.max(x1, x2) >= Math.min(a1, a2) - (level ? 0 : reach) &&
      Math.min(x1, x2) <= Math.max(a1, a2) + (level ? 0 : reach) &&
      Math.max(y1, y2) >= Math.min(b1, b2) - (level ? reach : 0) &&
      Math.min(y1, y2) <= Math.max(b1, b2) + (level ? reach : 0)
    )
      cost += alike ? 40 + 3 * length : 12;
  }
  return cost;
}
/* The cheapest way over the lanes, with a price for each turn. Returns its corners, or null. */
function search(from, to, heading, arriving, cards, taken) {
  const xs = lanes(cards, 'x', 'w', [from[0], to[0]]);
  const ys = lanes(cards, 'y', 'h', [from[1], to[1]]);
  const place = (list, value) => list.indexOf(Math.round(value * 10) / 10);
  const goal = [place(xs, to[0]), place(ys, to[1])];
  const ways = [OUT.r, OUT.b, OUT.l, OUT.t];
  const id = (i, j, way) => (j * xs.length + i) * 4 + way;
  const cells = xs.length * ys.length;
  const best = new Float64Array(cells * 4).fill(Infinity);
  const back = new Int32Array(cells * 4).fill(-1);
  /* What a step right or down from each point costs, worked out when it is first asked for. */
  const steps = new Float64Array(cells * 2).fill(-1);
  const step = (i, j, ni, nj) => {
    const [si, sj] = [Math.min(i, ni), Math.min(j, nj)];
    const at = (sj * xs.length + si) * 2 + (ni === i ? 1 : 0);
    if (steps[at] < 0) {
      const line = [xs[si], ys[sj], xs[Math.max(i, ni)], ys[Math.max(j, nj)]];
      steps[at] = cards.some((card) => crosses(card, ...line, AIR)) ? Infinity : price(...line, taken);
    }
    return steps[at];
  };
  const left = (i, j) => Math.abs(xs[i] - to[0]) + Math.abs(ys[j] - to[1]);
  const queue = [];
  const push = (item) => {
    let at = queue.push(item) - 1;
    while (at) {
      const up = (at - 1) >> 1;
      if (queue[up][0] <= item[0]) break;
      queue[at] = queue[up];
      at = up;
    }
    queue[at] = item;
  };
  const pop = () => {
    const top = queue[0];
    const last = queue.pop();
    if (queue.length) {
      let at = 0;
      for (;;) {
        let down = 2 * at + 1;
        if (down >= queue.length) break;
        if (down + 1 < queue.length && queue[down + 1][0] < queue[down][0]) down += 1;
        if (queue[down][0] >= last[0]) break;
        queue[at] = queue[down];
        at = down;
      }
      queue[at] = last;
    }
    return top;
  };
  const start = [place(xs, from[0]), place(ys, from[1]), ways.indexOf(OUT[heading])];
  const last = (ways.indexOf(OUT[arriving]) + 2) % 4;
  best[id(...start)] = 0;
  push([left(start[0], start[1]), ...start, 0]);
  while (queue.length) {
    const [, i, j, way, cost] = pop();
    const here = id(i, j, way);
    if (cost > best[here]) continue;
    if (i === goal[0] && j === goal[1]) {
      const points = [];
      for (let at = here; at >= 0; at = back[at]) {
        const cell = at >> 2;
        points.unshift([xs[cell % xs.length], ys[Math.floor(cell / xs.length)]]);
      }
      return points;
    }
    for (let turn = -1; turn <= 1; turn += 1) {
      const next = (way + turn + 4) % 4;
      const [dx, dy] = ways[next];
      const [ni, nj] = [i + dx, j + dy];
      if (ni < 0 || nj < 0 || ni >= xs.length || nj >= ys.length) continue;
      const done = ni === goal[0] && nj === goal[1];
      const total = cost + step(i, j, ni, nj) + (turn ? BEND : 0) + (done && next !== last ? BEND : 0);
      const there = id(ni, nj, next);
      if (total >= best[there]) continue;
      best[there] = total;
      back[there] = here;
      push([total + left(ni, nj), ni, nj, next, total]);
    }
  }
  return null;
}
/* Leaves out every point that is not a corner. */
const corners = (points) =>
  points.filter(([x, y], index) => {
    const [before, after] = [points[index - 1], points[index + 1]];
    if (!before || !after) return true;
    if (x === before[0] && y === before[1]) return false;
    return !((before[0] === x && after[0] === x) || (before[1] === y && after[1] === y));
  });
const segments = (points) => points.slice(1).map((point, index) => [...points[index], ...point]);
const fixed = (value) => value.toFixed(1);
function path(points) {
  let d = `M${fixed(points[0][0])} ${fixed(points[0][1])}`;
  for (let index = 1; index < points.length - 1; index += 1) {
    const [[ax, ay], [x, y], [bx, by]] = points.slice(index - 1);
    const before = Math.hypot(x - ax, y - ay);
    const after = Math.hypot(bx - x, by - y);
    const round = Math.min(ROUND, before / 2, after / 2);
    d += `L${fixed(x + ((ax - x) / before) * round)} ${fixed(y + ((ay - y) / before) * round)}Q${fixed(x)} ${fixed(y)} ${fixed(x + ((bx - x) / after) * round)} ${fixed(y + ((by - y) / after) * round)}`;
  }
  return `${d}L${fixed(points.at(-1)[0])} ${fixed(points.at(-1)[1])}`;
}
const away = (x, y, x1, y1, x2, y2) =>
  Math.hypot(
    Math.max(Math.min(x1, x2) - x, 0, x - Math.max(x1, x2)),
    Math.max(Math.min(y1, y2) - y, 0, y - Math.max(y1, y2))
  );
/* Where a badge can stand on a line: well away from its ends, every card and every other line. It may sit
   a little to one side, as long as it still covers its own line. */
const ASIDE = 5;
function clear(points, cards, others) {
  let best = null;
  for (const [x1, y1, x2, y2] of segments(points)) {
    const long = Math.abs(x2 - x1) + Math.abs(y2 - y1);
    const steps = Math.max(2, 2 * Math.ceil(long / 16));
    const [sideX, sideY] = y1 === y2 ? [0, ASIDE] : [ASIDE, 0];
    for (let step = 0; step <= steps; step += 1)
      for (const side of [0, -1, 1]) {
        const onX = x1 + ((x2 - x1) * step) / steps;
        const onY = y1 + ((y2 - y1) * step) / steps;
        const [x, y] = [onX + side * sideX, onY + side * sideY];
        const room = Math.min(
          ...cards.map((card) => away(x, y, card.x, card.y, card.x + card.w, card.y + card.h)),
          ...others.map((other) => away(x, y, ...other))
        );
        const ends = Math.min(
          ...[points[0], points.at(-1)].map(([ex, ey]) => Math.hypot(onX - ex, onY - ey))
        );
        const score = Math.min(room, 14) + Math.min(ends, 60) / 2 - Math.abs(side);
        if (!best || score > best.score) best = { x, y, score };
      }
  }
  return best;
}
const known = new Map();
/* links: { id, from, to, both }. Returns, for each id, the path to draw and where a badge can stand. */
export function wires(cards, links) {
  const key = JSON.stringify([cards, links]);
  if (known.has(key)) return known.get(key);
  const ends = ports(links);
  const taken = [];
  const routes = links.map((link, index) => ({ link, a: ends[2 * index], b: ends[2 * index + 1] }));
  /* Short lines are placed first, because they have the least choice. */
  routes.sort((one, two) => {
    const span = ({ a, b }) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
    return span(one) - span(two);
  });
  for (const route of routes) {
    const { a, b } = route;
    const straight = flat(a.side) ? Math.abs(a.y - b.y) < 0.1 : Math.abs(a.x - b.x) < 0.1;
    const open = !cards.some(
      (card) => card !== a.end.card && card !== b.end.card && crosses(card, a.x, a.y, b.x, b.y, AIR)
    );
    if (straight && open && a.end.card !== b.end.card)
      route.points = [
        [a.x, a.y],
        [b.x, b.y]
      ];
    else {
      const [from, to] = [stub(a, cards), stub(b, cards)];
      const near = cards.filter(
        (card) =>
          cards.length < 15 ||
          card === a.end.card ||
          card === b.end.card ||
          crosses(card, a.x, a.y, b.x, b.y, 80)
      );
      const found = search(from, to, a.side, b.side, near, taken);
      route.points = corners([[a.x, a.y], ...(found || [from, to]), [b.x, b.y]]);
    }
    taken.push(...segments(route.points));
  }
  const out = new Map(
    routes.map((route) => {
      const others = routes.filter((other) => other !== route).flatMap((other) => segments(other.points));
      return [
        route.link.id,
        { d: path(route.points), points: route.points, ...clear(route.points, cards, others) }
      ];
    })
  );
  if (known.size > 20) known.clear();
  known.set(key, out);
  return out;
}
