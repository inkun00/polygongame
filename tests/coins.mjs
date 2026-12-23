import assert from 'node:assert/strict';
import { bank, grade, sample } from '../src/charge/bank.ts';
import { validLoop, fits, rotate } from '../src/charge/geometry.ts';

const counts = {};
assert.equal(bank.length, 300);
assert.equal(new Set(bank.map((q) => q.id)).size, 300);
assert.equal(new Set(bank.map((q) => q.text)).size, 300);
assert.equal(
  new Set(
    bank.map((q) =>
      JSON.stringify([q.text, q.figures, q.options, q.board, q.fields, q.targets, q.labels, q.icons])
    )
  ).size,
  300
);
for (const q of bank) {
  counts[q.kind] = (counts[q.kind] ?? 0) + 1;
  assert.ok(grade(q, q.solution), q.id + ' ' + q.text + ' ' + JSON.stringify(q.solution));
  for (const a of [[], [999], null, [''], {}]) assert.ok(!grade(q, a), q.id + ' invalid ' + JSON.stringify(a));
  const s = q.solution;
  if (q.kind === 'choice') {
    assert.equal(new Set(q.options.map((o) => JSON.stringify(o))).size, q.options.length);
    for (let mask = 0; mask < 2 ** q.options.length; mask++) {
      const subset = q.options.map((_, i) => i).filter((i) => (mask >> i) & 1);
      assert.equal(grade(q, subset), subset.length === s.length && subset.every((i) => s.includes(i)), q.id);
    }
  } else if (q.kind === 'short') {
    assert.equal(q.fields.length, s.length);
    for (let i = 0; i < s.length; i++)
      assert.ok(
        !grade(
          q,
          s.map((a, j) => (i === j ? '잘못된답' : a))
        ),
        q.id
      );
  } else {
    assert.ok(!grade(q, s.slice(1)), q.id);
    if (q.kind === 'loop') {
      assert.ok(grade(q, [...s].reverse()), q.id);
      assert.ok(grade(q, [...s.slice(2), ...s.slice(1, 3)]), q.id);
      assert.ok(!grade(q, [...s.slice(0, -1), s[0], s[0]]));
    } else if (q.kind === 'lines' || q.kind === 'match') {
      assert.ok(
        grade(
          q,
          [...s].reverse().map(([a, b]) => [b, a])
        ),
        q.id
      );
      assert.ok(!grade(q, [...s, s[0]]));
    } else if (q.kind === 'tiles') {
      assert.ok(
        grade(
          q,
          [...s].reverse().map((p) => [...p].reverse())
        ),
        q.id
      );
      assert.ok(
        !grade(
          q,
          s.map(() => s[0])
        ),
        q.id
      );
    } else assert.ok(grade(q, [...s].reverse()));
  }
}
assert.deepEqual(counts, { choice: 90, short: 90, loop: 30, lines: 36, match: 12, points: 10, tiles: 32 });
const qid = (id) => bank.find((q) => q.id === id);
// Reference checks use geometry and hand calculations, not the answer key.
const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const equal = (x, y) => Math.abs(x - y) < 1e-6;
const regular = (p) =>
  [1, 2].every((step) => p.every((v, i) => equal(distance(v, p[(i + step) % p.length]), distance(p[0], p[step]))));
const diag = [0, 0, 0, 0, 2, 5, 9, 14, 20, 27, 35, 44];
for (let i = 0; i < 54; i++) {
  const q = qid('choice' + i),
    type = i % 9;
  const n = [3, 4, 5, 6, 7, 8][Math.floor(i / 9)];
  const odd = Math.floor(i / 9) % 2 === 1;
  const expected = q.options.flatMap((item, k) => {
    const size = item.outline?.length;
    const sizes = q.options.map((o) => o.outline?.length);
    const good = () => {
      switch (type) {
        case 0:
          return Boolean(item.style) === odd;
        case 1:
          return size === n;
        case 2:
          return regular(item.outline) !== odd;
        case 3:
          return sizes.filter((s) => s === size).length === 1;
        case 4:
          return size === n && regular(item.outline);
        case 5: {
          const [[a, b]] = item.strokes;
          return [1, size - 1].includes(Math.abs(a - b)) === odd;
        }
        case 6:
          return size === (odd ? Math.min : Math.max)(...sizes);
        case 7: {
          const m = q.figures[0].outline.length;
          const num = Number(item.match(/\d+/)[0]);
          return num === (item.startsWith('전체') ? diag[m] : item.startsWith('한') ? m - 3 : m);
        }
        case 8:
          return !item.style && diag[size] === 2;
      }
    };
    return good() ? [k] : [];
  });
  assert.ok(grade(q, expected), q.id);
}
for (let i = 0; i < 8; i++) {
  const q = qid('short' + (8 * i + 6));
  const [a, b] = q.figures.map((o) => diag[o.outline.length]);
  assert.ok(grade(q, [a, b, i % 2 ? a + b : Math.abs(a - b)].map(String)));
  const other = qid('short' + (8 * i + 7));
  const [total, side] = [
    [48, 12],
    [240, 24],
    [84, 12],
    [360, 20],
    [300, 60],
    [252, 42],
    [320, 40],
    [504, 63],
  ][i];
  assert.ok(grade(other, [String(total), String(side)]));
}
for (const q of bank.filter((q) => q.kind === 'lines')) {
  const n = q.board.length;
  for (const [a, b] of q.allowed) {
    const loop = q.outlines.find((v) => v.includes(a));
    assert.ok(loop.includes(b) && ![0, 1, loop.length - 1].includes(Math.abs(a - b)), q.id);
  }
  if (q.id.startsWith('full')) assert.equal(q.solution.length, diag[n]);
  if (q.id.startsWith('fan')) assert.equal(q.solution.length, n - 3);
  if (q.id.startsWith('skip')) assert.equal(q.solution.length, n);
  if (q.id.startsWith('away')) {
    assert.equal(q.allowed.length, diag[n] - n + 3);
    assert.equal(q.solution.length, n >= 8 ? n - 4 : diag[n] - n + 3);
  }
  if (q.id.startsWith('some')) assert.ok(grade(q, q.allowed.slice(-q.solution.length)));
  assert.ok(!grade(q, [[0, 1], ...q.solution.slice(1)]));
}
assert.ok(grade(qid('loop-22'), [3, 27, 45, 21, 3]));
assert.ok(grade(qid('loop-22'), [0, 2, 16, 14, 0]));
assert.ok(!grade(qid('loop-22'), [0, 3, 17, 14, 0]));
assert.ok(!grade(qid('loop-22'), [0, 2, 16, 14]));
assert.ok(
  grade(qid('some5'), [
    [0, 2],
    [2, 4],
  ])
);
assert.ok(
  grade(qid('some5'), [
    [1, 3],
    [0, 3],
  ])
);
assert.ok(
  !grade(qid('some5'), [
    [1, 3],
    [3, 1],
  ])
);
assert.ok(grade(qid('short70'), ['변의 길이가 달라요']));
assert.ok(!grade(qid('short70'), ['각의 크기가 달라요']));
assert.ok(grade(qid('short71'), ['각의 크기가 모두 같지 않습니다']));
assert.ok(!grade(qid('short71'), ['각의 크기가 같아요']));
assert.ok(grade(qid('short70'), ['변의 길이가 모두 같지 않기 때문이에요.']));
assert.ok(grade(qid('short71'), ['각의 크기가 모두 같지 않기 때문이에요.']));
assert.ok(grade(qid('short70'), ['변의 길이가 모두 같지는 않다']));
assert.ok(grade(qid('short71'), ['각의 크기가 모두 같지는 않다']));
assert.ok(grade(qid('short71'), ['각의 크기가 서로 다르다']));
assert.ok(!grade(qid('short70'), ['모든 변의 길이가 서로 달라요.']));
assert.ok(!grade(qid('short71'), ['네 각의 크기가 모두 달라요.']));
assert.ok(!grade(qid('short70'), ['네 변의 길이가 전부 다르기 때문이에요.']));
assert.ok(!grade(qid('short71'), ['모든 각의 크기가 각각 달라요.']));
assert.ok(
  !validLoop([
    [0, 0],
    [4, 4],
    [0, 4],
    [4, 0],
  ])
);
assert.ok(
  !validLoop([
    [0, 0],
    [1, 0],
    [3, 0],
    [0, 1],
  ])
);
assert.ok(
  !fits(
    [
      [
        [0, 0],
        [2, 0],
        [0, 2],
      ],
    ],
    [
      [0, 0],
      [2, 0],
      [2, 2],
    ]
  )
);
assert.ok(
  fits(
    [
      [
        [0, 0],
        [2, 0],
        [0, 2],
      ],
    ],
    [
      [2, 0],
      [2, 2],
      [0, 2],
    ]
  )
);
assert.deepEqual(
  rotate([
    [0, 0],
    [2, 0],
    [0, 1],
  ]),
  [
    [1, 0],
    [1, 2],
    [0, 0],
  ]
);
const sets = new Set();
for (let i = 0; i < 500; i++) {
  const batch = sample([]);
  assert.equal(new Set(batch.map((q) => q.id)).size, 10);
  for (const [kind, n] of Object.entries({ choice: 3, short: 3, loop: 1, lines: 1, tiles: 1 }))
    assert.ok(batch.filter((q) => q.kind === kind).length >= n);
  sets.add(batch.map((q) => q.id).join());
}
assert.equal(sets.size, 500);
console.log('PASS 300개 문항, 정답·오답·동등 그림·500세트', counts);
