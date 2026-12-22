export type Point = [number, number];
export type Piece = Point[];
export type Edge = [number, number];
export const grid = Array.from({ length: 49 }, (_, i): Point => [i % 7, Math.floor(i / 7)]);
export const indices = (n: number) => Array.from({ length: n }, (_, i) => i);
export const pairs = (p: Piece) => p.map((a, i): [Point, Point] => [a, p[(i + 1) % p.length]]);
export const cross = ([x, y]: Point, [a, b]: Point, [c, d]: Point) => (a - x) * (d - y) - (b - y) * (c - x);
export const area2 = (p: Piece) => Math.abs(pairs(p).reduce((n, [a, b]) => n + cross([0, 0], a, b), 0));
const dot = ([x, y]: Point, [a, b]: Point, [c, d]: Point) => (a - x) * (c - x) + (b - y) * (d - y);
const on = (a: Point, b: Point, c: Point) => cross(a, b, c) === 0 && dot(c, a, b) <= 0;

export function validLoop(p: Piece) {
  if (p.length < 3 || new Set(p.map(String)).size !== p.length) return false;
  const edges = pairs(p);
  return edges.every(([a, b], i) => {
    if (!cross(a, b, p[(i + 2) % p.length])) return false;
    return edges.every(([c, d], j) => {
      if (i === j || b === c || a === d) return true;
      if (on(a, b, c) || on(a, b, d) || on(c, d, a) || on(c, d, b)) return false;
      return !(cross(a, b, c) * cross(a, b, d) < 0 && cross(c, d, a) * cross(c, d, b) < 0);
    });
  });
}

export type Rule =
  | 'free'
  | 'dent'
  | 'convex'
  | 'right'
  | 'parallel'
  | 'square'
  | 'rectangle'
  | 'diamond'
  | 'slant'
  | 'trap'
  | 'isosceles'
  | 'scalene';
export function satisfies(p: Piece, rule: Rule) {
  if (!validLoop(p)) return false;
  const turns = p.map((a, i) => cross(a, p[(i + 1) % p.length], p[(i + 2) % p.length]));
  const convex = turns.every((t) => t * turns[0] > 0);
  const [a, b, c, d] = p;
  const lens = new Set(pairs(p).map(([u, v]) => dot(u, v, v))).size;
  const right = p.some((v, i) => !dot(v, p[(i + 1) % p.length], p[(i + p.length - 1) % p.length]));
  const parallel = (a: Point, b: Point, c: Point, d: Point) => cross(a, b, c) === cross(a, b, d);
  const count = p.length === 4 ? Number(parallel(a, b, c, d)) + Number(parallel(b, c, d, a)) : 0;
  switch (rule) {
    case 'free':
      return true;
    case 'dent':
      return !convex;
    case 'convex':
      return convex;
    case 'right':
      return right;
    case 'parallel':
      return count === 2;
    case 'square':
      return lens === 1 && right;
    case 'rectangle':
      return count === 2 && right && lens === 2;
    case 'diamond':
      return lens === 1 && !right;
    case 'slant':
      return count === 2 && !right && lens === 2;
    case 'trap':
      return count === 1;
    case 'isosceles':
      return lens === 2;
    case 'scalene':
      return lens === 3;
  }
}
export const shift = (p: Piece, x: number, y: number): Piece => p.map(([a, b]) => [x + a, y + b]);
export const normalize = (p: Piece) =>
  shift(p, -Math.min(...p.map((a) => a[0])), -Math.min(...p.map((a) => a[1])));
export const rotate = (p: Piece) => normalize(p.map(([x, y]) => [-y, x]));
export const flip = (p: Piece) => normalize(p.map(([x, y]) => [-x, y]));
const key = (p: Piece) => normalize(p).map(String).sort().join('|');
export function sameShape(p: Piece, q: Piece) {
  const target = key(q);
  for (let i = 0; i < 4; i++) {
    if (key(p) === target || key(flip(p)) === target) return true;
    p = rotate(p);
  }
  return false;
}

// All pieces and individual target frames are convex. A supporting edge
// separates disjoint interiors, including pieces that share a boundary.
function separated(p: Piece, q: Piece) {
  return pairs(p).some(([a, b]) => {
    const side = p.reduce((s, c) => s + cross(a, b, c), 0);
    return q.every((c) => cross(a, b, c) * side <= 0);
  });
}
function inside(frame: Piece, p: Piece) {
  return pairs(frame).every(([a, b]) => {
    const side = frame.reduce((s, c) => s + cross(a, b, c), 0);
    return p.every((c) => cross(a, b, c) * side >= 0);
  });
}
export function fits(placed: Piece[], p: Piece, targets: Piece[] = []) {
  return (
    p.every((v) => v.every((n) => Number.isInteger(n) && n >= 0 && n <= 6)) &&
    (!targets.length || targets.some((t) => inside(t, p))) &&
    placed.every((q) => separated(q, p) || separated(p, q))
  );
}

function linked(p: Piece, q: Piece) {
  return pairs(p).some(([a, b]) =>
    pairs(q).some(([c, d]) => {
      if (cross(a, b, c) || cross(a, b, d)) return false;
      const i = a[0] === b[0] ? 1 : 0;
      return (
        Math.max(Math.min(a[i], b[i]), Math.min(c[i], d[i])) < Math.min(Math.max(a[i], b[i]), Math.max(c[i], d[i]))
      );
    })
  );
}
export function tiled(pieces: Piece[], targets: Piece[], answer: Piece[]) {
  const unused = pieces.slice();
  if (pieces.length !== answer.length) return false;
  for (const [i, p] of answer.entries()) {
    if (
      !Array.isArray(p) ||
      !p.every((v) => Array.isArray(v) && v.length === 2 && v.every(Number.isInteger)) ||
      !validLoop(p) ||
      !fits(answer.slice(0, i), p, targets)
    )
      return false;
    const j = unused.findIndex((q) => sameShape(p, q) && area2(p) === area2(q));
    if (j < 0) return false;
    unused.splice(j, 1);
  }
  const sum = (ps: Piece[]) => ps.reduce((n, p) => n + area2(p), 0);
  if (targets.length) return sum(answer) === sum(targets);
  const seen = new Set([answer[0]]);
  for (const p of seen) for (const q of answer) if (linked(p, q)) seen.add(q);
  return seen.size === answer.length;
}
