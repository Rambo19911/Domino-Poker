// The second scorer of All Fives. Written from the rules' words, with nothing taken from the engine:
// here the tiles are things lying on a table with free sides, and the count is taken by looking at them.
const parse = (t) => (typeof t === "string" ? t.split("-").map(Number) : [...t]);
export const pips = (hand) => { let n = 0; for (const t of hand) for (const p of parse(t)) n += p; return n; };

export class Table {
  /** Every open place: { name, number, tile, bare }. `bare`: the spinner's own short end, no tile on it yet. */
  places = [];
  tiles = [];
  spinner = null;

  lay(text, arm) {
    const [a, b] = parse(text);
    const tile = { a, b, double: a === b, sides: new Set() };
    if (this.tiles.length === 0) {
      this.places = [{ name: "left", number: a, tile }, { name: "right", number: b, tile }];
    } else {
      const place = this.places.find((p) => p.name === arm);
      if (!place) throw new Error(`${arm} is not open`);
      if (a !== place.number && b !== place.number) throw new Error(`${text} does not fit ${place.number}`);
      place.tile.sides.add(place.tile === this.spinner || place.tile.double ? arm : "far");
      // The new tile has the old one behind it: on the other side of itself, seen along the arm.
      tile.sides.add({ left: "right", right: "left", up: "down", down: "up" }[arm]);
      place.number = a === place.number ? b : a;
      place.tile = tile;
      place.bare = false;
    }
    this.tiles.push(tile);
    if (tile.double && this.spinner === null) this.spinner = tile;
    const s = this.spinner;
    if (s && !this.places.some((p) => p.name === "up") && s.sides.has("left") && s.sides.has("right")) {
      for (const name of ["up", "down"]) this.places.push({ name, number: s.a, tile: s, bare: true });
    }
    return this;
  }

  /** Looks at every open place and counts what lies there. */
  count() {
    if (this.tiles.length === 1) return this.tiles[0].a + this.tiles[0].b;
    let total = 0;
    for (const p of this.places) if (!p.bare) total += p.tile.double ? p.tile.a + p.tile.b : p.number;
    return total;
  }

  worth(p) { return p.bare ? 0 : p.tile.double ? p.tile.a + p.tile.b : p.number; }
  score() { const n = this.count(); return n > 0 && [0, 5].includes(n % 10) ? n : 0; }
  fits(text) { const t = parse(text); return this.tiles.length === 0 ? ["left"] : this.places.filter((p) => t.includes(p.number)).map((p) => p.name); }
}

export const fives = (n) => { let low = 0; while (low + 5 <= n) low += 5; return n - low >= 3 ? low + 5 : low; };

/** How a round that is over is paid. */
export function settle(how, hands, wentOut) {
  const left = hands.map(pips);
  if (how === "blocked") {
    const order = [0, 1, 2, 3].sort((x, y) => left[x] - left[y]);
    if (left[order[0]] === left[order[1]]) return { tie: [0, 1, 2, 3].filter((s) => left[s] === left[order[0]]) };
    wentOut = order[0];
  }
  const total = left[0] + left[1] + left[2] + left[3] - left[wentOut];
  return { winner: wentOut, pips: total, gain: fives(total) };
}

/** One play from a position, and what follows. */
export function move({ target, totals, lead, turn, hands, line, play }) {
  const table = new Table();
  for (const [tile, arm] of line) table.lay(tile, arm);
  const key = (t) => parse(t).sort().join();
  const held = hands.map((h) => h.map(key));
  const at = held[turn].indexOf(key(play[0]));
  if (at < 0) throw new Error("not in hand");
  held[turn].splice(at, 1);
  table.lay(play[0], play[1]);
  const back = held.map((h) => h.map((t) => t.split(",").map(Number)));
  const now = [...totals];
  const out = { sum: table.count(), points: table.score(), passed: [], end: null, matchOver: false };
  now[turn] += out.points;
  out.totals = now;
  if (now[turn] >= target) return { ...out, end: "target", winner: turn, matchOver: true };
  let how = back[turn].length === 0 ? "out" : null;
  let next = turn;
  while (how === null) {
    next = next === 3 ? 0 : next + 1;
    if (back[next].some((t) => table.fits(t).length > 0)) return { ...out, turn: next };
    out.passed.push(next);
    if (out.passed.length === 4) how = "blocked";
  }
  const paid = settle(how, back, turn);
  if (paid.tie) return { ...out, end: "tie", tie: paid.tie, nextLead: lead === 3 ? 0 : lead + 1 };
  now[paid.winner] += paid.gain;
  const matchOver = now[paid.winner] >= target;
  return { ...out, end: how, winner: paid.winner, gain: paid.gain, matchOver, ...(matchOver ? {} : { nextLead: paid.winner }) };
}

export function places({ totals, scoredAt, lead }) {
  const left = [lead, lead + 1, lead + 2, lead + 3].map((s) => s % 4);
  const out = [];
  while (left.length > 0) {
    let best = left[0];
    for (const s of left) if (totals[s] > totals[best] || (totals[s] === totals[best] && scoredAt[s] < scoredAt[best])) best = s;
    out.push(best);
    left.splice(left.indexOf(best), 1);
  }
  return out;
}
