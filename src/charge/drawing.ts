import {
  grid,
  indices,
  shift,
  normalize,
  rotate,
  satisfies,
  type Edge,
  type Piece,
  type Rule,
} from './geometry.ts';
import { names, polygon, diagonals, type Question } from './questions.ts';

export const drawing: Question[] = [];
const loop = (rule: Rule, path: Piece, task: string, anchors: number[] = []) => {
  const ids = path.map(([x, y]) => y * 7 + x);
  drawing.push({
    kind: 'loop',
    id: 'loop-' + drawing.length,
    text: task,
    rule,
    sides: path.length,
    anchors: anchors.map((i) => ids[i]),
    solution: [...ids, ids[0]],
    hint: '변이 교차하거나 한 줄로 이어지면 안 돼요. 마지막에 처음 점을 다시 눌러 닫으세요.',
  });
};
const rim: Piece = [
  [1, 1],
  [3, 0],
  [5, 0],
  [6, 1],
  [6, 4],
  [5, 6],
  [3, 6],
  [1, 5],
  [0, 4],
  [0, 2],
];
const outline = (n: number) => indices(n).map((i) => rim[Math.floor((i * 10) / n)]);
for (let n = 3; n <= 10; n++) loop('free', outline(n), names[n] + ' 모양의 깃발을 자유롭게 그려요.');
for (let n = 4; n <= 9; n++)
  loop('convex', outline(n), '금색 점 두 곳을 꼭짓점으로 쓰고 오목한 곳 없는 ' + names[n] + '을 닫아요.', [
    0,
    Math.floor(n / 2),
  ]);
for (let n = 5; n <= 9; n++) {
  const p = outline(n - 1);
  const inset = grid.find((v) => satisfies([p[0], v, ...p.slice(1)], 'dent'))!;
  loop('dent', [p[0], inset, ...p.slice(1)], '안으로 들어간 모서리가 있는 ' + names[n] + ' 성벽을 만들어요.');
}
loop(
  'right',
  [
    [0, 1],
    [5, 1],
    [0, 4],
  ],
  '금색 점을 꼭짓점으로 쓰는 직각삼각형을 그려요.',
  [0]
);
loop(
  'isosceles',
  [
    [1, 4],
    [5, 4],
    [3, 1],
  ],
  '길이가 같은 변이 딱 두 개인 삼각형을 그려요.'
);
loop(
  'scalene',
  [
    [1, 1],
    [1, 3],
    [5, 1],
  ],
  '세 변의 길이가 모두 다른 삼각형을 지어요.'
);
loop(
  'square',
  [
    [1, 1],
    [5, 1],
    [5, 5],
    [1, 5],
  ],
  '정사각형 연못을 만들어요. 기울여도 좋아요.'
);
loop(
  'rectangle',
  [
    [0, 1],
    [6, 1],
    [6, 4],
    [0, 4],
  ],
  '긴 변과 짧은 변이 있는 직사각형을 그려요.'
);
loop(
  'diamond',
  [
    [0, 3],
    [3, 1],
    [6, 3],
    [3, 5],
  ],
  '직각이 없는 마름모 방패를 만들어요.'
);
loop(
  'parallel',
  [
    [0, 4],
    [2, 1],
    [6, 1],
    [4, 4],
  ],
  '금색 점을 모두 꼭짓점으로 쓰는 평행사변형을 그려요.',
  [0, 1, 2]
);
loop(
  'slant',
  [
    [0, 4],
    [1, 2],
    [5, 2],
    [4, 4],
  ],
  '직각도 없고 네 변이 모두 같지도 않은 평행사변형을 그려요.'
);
loop(
  'trap',
  [
    [0, 4],
    [1, 1],
    [5, 1],
    [6, 4],
  ],
  '평행한 변이 한 쌍뿐인 사다리꼴 지붕을 그려요.'
);
loop(
  'square',
  [
    [0, 3],
    [3, 0],
    [6, 3],
    [3, 6],
  ],
  '금색 두 꼭짓점을 모두 지나는 정사각형을 만들어요.',
  [0, 2]
);
loop(
  'right',
  [
    [0, 0],
    [4, 0],
    [5, 2],
    [3, 5],
    [0, 4],
  ],
  '직각을 하나 이상 넣어 오각형 문패를 그려요.'
);

const chords = (n: number): Edge[] =>
  indices(n).flatMap((i) =>
    indices(n)
      .filter((j) => j > i + 1 && j - i < n - 1)
      .map((j): Edge => [i, j])
  );
const tip = '서로 이웃하지 않는 두 꼭짓점을 이으면 대각선이 돼요.';
for (let i = 0; i < 7; i++) {
  for (const mode of ['full', 'fan', 'some', 'away']) {
    const n = (mode === 'full' ? 4 : 5) + i;
    const anchor = (i * 3 + 1) % n;
    const skip = mode === 'full' && n > 7;
    const allowed = chords(n).filter(([a, b]) => {
      if (skip) return Math.min(b - a, n - b + a) === 2;
      const touches = a === anchor || b === anchor;
      return mode === 'fan' ? touches : mode === 'away' ? !touches : true;
    });
    const count = mode === 'some' ? 2 + i : mode === 'away' && n >= 8 ? n - 4 : allowed.length;
    const text = skip
      ? '꼭짓점 하나만 건너뛰어 잇는 대각선을 모두 그어요.'
      : mode === 'full'
        ? '모든 대각선을 빠짐없이 그어요.'
        : mode === 'fan'
          ? '금색 꼭짓점에서 시작할 수 있는 대각선을 모두 그어요.'
          : mode === 'away'
            ? '금색 꼭짓점을 끝점으로 쓰지 않는 대각선을 ' + (n >= 8 ? count + '개' : '모두') + ' 그어요.'
            : '서로 다른 대각선 ' + count + '개를 골라 직접 그어요.';
    drawing.push({
      kind: 'lines',
      id: (skip ? 'skip' : mode) + n,
      board: polygon(n, i % 3).outline,
      anchor: ['fan', 'away'].includes(mode) ? anchor : undefined,
      text: names[n] + ' 전망대에서 ' + text,
      outlines: [indices(n)],
      allowed,
      solution: allowed.slice(0, count),
      hint: tip,
    });
  }
}
const quads: Piece[] = [
  [
    [0, 1],
    [2.5, 1],
    [2.5, 5],
    [0, 5],
  ],
  [
    [0, 3],
    [1.25, 1],
    [2.5, 3],
    [1.25, 5],
  ],
  [
    [0, 2],
    [2.5, 2],
    [2.5, 4.5],
    [0, 4.5],
  ],
  [
    [0, 4],
    [0.6, 1],
    [2.5, 1],
    [1.9, 4],
  ],
  [
    [0, 5],
    [0.5, 2],
    [2, 2],
    [2.5, 5],
  ],
  [
    [0, 4],
    [0.5, 1],
    [2.5, 2],
    [2.2, 5],
  ],
];
for (const [i, [a, b]] of [
  [0, 1],
  [1, 2],
  [2, 3],
  [3, 4],
  [4, 5],
  [0, 5],
  [1, 3],
  [0, 2],
].entries()) {
  const allowed: Edge[] = [
    [0, 2],
    [1, 3],
    [4, 6],
    [5, 7],
  ];
  drawing.push({
    kind: 'lines',
    id: 'pair' + i,
    board: [...quads[a], ...shift(quads[b], 3.5, 0)],
    outlines: [indices(4), [4, 5, 6, 7]],
    text: [
      '두 창틀에 대각선을 모두 그어 보강해요.',
      '두 개의 연에 대각선을 모두 그어 뼈대를 만들어요.',
      '두 패널의 마주 보는 꼭짓점들을 모두 연결해요.',
      '두 섬에 각각 대각선 다리를 빠짐없이 지어요.',
      '지붕 두 곳에 각각 대각선을 모두 표시해요.',
      '양쪽 방패의 대각선을 모두 그려 중심을 찾아요.',
      '두 배지 안에서 이웃하지 않는 꼭짓점 쌍을 모두 이어요.',
      '두 마당에 대각선을 모두 그어 길을 만들어요.',
    ][i],
    hint: tip,
    allowed,
    solution: allowed,
  });
}
for (let i = 0; i < 10; i++) {
  const n = 5 + (i % 5),
    anchor = (2 * i + 1) % n,
    near = i >= 5;
  const solution = indices(n).filter((j) => j !== anchor && [1, n - 1].includes(Math.abs(j - anchor)) === near);
  drawing.push({
    kind: 'points',
    id: 'points' + i,
    board: polygon(n, i % 2).outline,
    anchor,
    outlines: [indices(n)],
    solution,
    text:
      names[n] +
      '에서 금색 꼭짓점과 ' +
      (near ? '변으로 바로 이어진 점을' : '대각선으로 연결할 수 있는 점을') +
      ' 모두 찍어요.',
    hint: tip,
  });
}
for (let i = 0; i < 12; i++) {
  const ns = [
    [3, 5, 7],
    [4, 6, 9],
    [5, 8, 10],
    [6, 7, 8],
  ][i % 4];
  const label = (n: number) => (i < 4 ? names[n] : i < 8 ? '변 ' + n + '개' : diagonals(n) + '개');
  const order = [
    [1, 2, 0],
    [2, 0, 1],
    [1, 0, 2],
    [0, 2, 1],
    [2, 1, 0],
  ][i % 5];
  const solution = order.map((j, k): Edge => [j, k + 3]);
  drawing.push({
    kind: 'match',
    id: 'join' + i,
    icons: ns.map((n, j) => polygon(n, j)),
    labels: order.map((j) => label(ns[j])),
    board: [
      [1.55, 0.85],
      [1.55, 3],
      [1.55, 5.15],
      [4.2, 0.85],
      [4.2, 3],
      [4.2, 5.15],
    ],
    outlines: [],
    solution,
    allowed: solution,
    text:
      ['쟁반', '나무 간판', '창문', '문장 장식'][i % 4] +
      ' 모양과 알맞은 ' +
      (i < 4 ? '이름' : i < 8 ? '변의 수' : '전체 대각선 수') +
      '를 선으로 짝지어요.',
    hint: i < 8 ? '꼭짓점 수와 변의 수는 같아요.' : tip,
  });
}

const rect = (w: number, h: number, x = 0, y = 0): Piece =>
  shift(
    [
      [0, 0],
      [w, 0],
      [w, h],
      [0, h],
    ],
    x,
    y
  );
function halves(p: Piece): Piece[] {
  return [
    [p[0], p[1], p[2]],
    [p[0], p[2], p[3]],
  ];
}
function fill(text: string, targets: Piece[], solution: Piece[]) {
  drawing.push({
    kind: 'tiles',
    id: 'tile' + drawing.filter((q) => q.kind === 'tiles').length,
    text,
    targets,
    solution,
    pieces: solution.map((p, i) => (i % 2 ? rotate(p) : normalize(p))),
    hint: targets.length
      ? '모든 조각을 한 번씩 써요. 겹치거나 밖으로 나가면 놓을 수 없어요.'
      : '모든 조각이 변의 일부를 맞대어 한 덩어리가 되어야 해요.',
  });
}
for (const [i, [w, h]] of [
  [3, 2],
  [4, 2],
  [4, 3],
  [5, 3],
  [5, 4],
  [6, 4],
].entries()) {
  const name = ['문패', '책상', '화단', '현수막', '성문', '광장'][i];
  const blocks = [rect(1, h), rect(w - 1, h, 1)];
  fill(
    name + '의 직사각형 틀을 채워요.',
    [rect(w, h)],
    i % 2 ? [...halves(blocks[0]), ...halves(blocks[1])] : [blocks[0], ...halves(blocks[1])]
  );
  const para: Piece = [
    [0, h],
    [1, 0],
    [w, 0],
    [w - 1, h],
  ];
  const parts: Piece[] = [
    [
      [0, h],
      [1, 0],
      [1, h],
    ],
    [
      [w - 1, h],
      [w - 1, 0],
      [w, 0],
    ],
  ];
  const core = rect(w - 2, h, 1);
  fill(name + '의 기울어진 평행사변형을 완성해요.', [para], [...parts, ...(i % 2 ? halves(core) : [core])]);
  const roof: Piece = [
    [0, h],
    [1, 0],
    [w - 1, 0],
    [w, h],
  ];
  fill(
    name + '의 사다리꼴 장식을 조립해요.',
    [roof],
    [
      parts[0],
      [
        [w - 1, h],
        [w - 1, 0],
        [w, h],
      ],
      ...(i % 2 ? [core] : halves(core)),
    ]
  );
  if (i < 4) {
    const tip: Piece = [
      [0, 2],
      [w - 1, 0],
      [w, 2],
    ];
    fill(
      '오각형 ' + name + '에 삼각형 조각을 빈틈없이 끼워요.',
      [[...tip, [w, h + 2], [0, h + 2]]],
      [tip, ...halves(rect(w, h, 0, 2))]
    );
    const left: Piece = [
      [0, h],
      [1, 0],
      [w - 1, 0],
      [w - 2, h],
    ];
    const right = shift(left, i % 2 ? 1 : 0, h);
    fill(
      name + '에 두 평행사변형을 각각 삼각형 두 조각으로 만들어요. 한 조각이 두 틀에 걸치면 안 돼요.',
      [left, right],
      [...halves(left), ...halves(right)]
    );
  }
}
// Seven tangram pieces on a lattice. The free task checks shared edges, not a silhouette.
const tangram: Piece[] = [
  [
    [0, 0],
    [4, 0],
    [2, 2],
  ],
  [
    [0, 0],
    [2, 2],
    [0, 4],
  ],
  [
    [4, 2],
    [4, 4],
    [2, 4],
  ],
  [
    [4, 0],
    [3, 1],
    [4, 2],
  ],
  [
    [3, 1],
    [4, 2],
    [3, 3],
    [2, 2],
  ],
  [
    [0, 4],
    [1, 3],
    [3, 3],
    [2, 4],
  ],
  [
    [1, 3],
    [2, 2],
    [3, 3],
  ],
];
fill('칠교 일곱 조각으로 나만의 섬을 만들어요. 모양은 자유예요.', [], tangram);
fill('칠교판의 정사각형 테두리 안에 일곱 조각을 넣어요.', [rect(4, 4)], tangram);
fill(
  '칠교 삼각형 다섯 장으로 직사각형 돛을 완성해요.',
  [rect(6, 4)],
  [
    ...halves(rect(4, 4)),
    [
      [4, 0],
      [6, 0],
      [4, 2],
    ],
    [
      [4, 2],
      [6, 0],
      [6, 4],
    ],
    [
      [4, 2],
      [4, 4],
      [6, 4],
    ],
  ]
);
fill(
  '크기가 같은 삼각형 네 장으로 커다란 삼각 깃발을 만들어요.',
  [
    [
      [0, 0],
      [6, 0],
      [0, 6],
    ],
  ],
  [
    [
      [0, 0],
      [3, 0],
      [0, 3],
    ],
    [
      [3, 0],
      [0, 3],
      [3, 3],
    ],
    [
      [3, 0],
      [6, 0],
      [3, 3],
    ],
    [
      [0, 3],
      [3, 3],
      [0, 6],
    ],
  ]
);
fill(
  '마름모 등불을 같은 모양 네 조각으로 채워요.',
  [
    [
      [0, 3],
      [3, 0],
      [6, 3],
      [3, 6],
    ],
  ],
  [
    [
      [0, 3],
      [3, 0],
      [3, 3],
    ],
    [
      [3, 0],
      [6, 3],
      [3, 3],
    ],
    [
      [6, 3],
      [3, 6],
      [3, 3],
    ],
    [
      [3, 6],
      [0, 3],
      [3, 3],
    ],
  ]
);
fill(
  '육각형 연못에 두 종류의 조각을 모두 놓아요.',
  [
    [
      [0, 2],
      [2, 0],
      [4, 0],
      [6, 2],
      [4, 4],
      [2, 4],
    ],
  ],
  [
    [
      [0, 2],
      [2, 0],
      [2, 4],
    ],
    [
      [4, 0],
      [6, 2],
      [4, 4],
    ],
    rect(2, 2, 2),
    rect(2, 2, 2, 2),
  ]
);
