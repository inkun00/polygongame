import type { UnitClass } from './battleRules';
import { validLoop, type Point } from '../charge/geometry.ts';
import { diagonals, names, polygon } from '../charge/questions.ts';

interface ShortQuizSpec {
  prompt: string;
  answer: string[]; // ordered character/digit tokens
  unitSuffix?: string;
  choices: string[]; // 8 clickable chips including answer tokens
  hint: string;
}

export interface RecruitFigure {
  points: [number, number][];
  path?: string;
  label: string;
}

type MeasuredFigure = RecruitFigure & { length: number };
type Task = { prompt: string; hint: string };
export type RecruitActivity =
  | Task & { kind: 'split'; sides: number; small: number; anchor?: number }
  | Task & { kind: 'order'; figures: MeasuredFigure[]; metric: 'perimeter' | 'side' | 'diagonals'; descending: boolean; answer: number[] }
  | Task & { kind: 'pair'; figures: MeasuredFigure[]; target: number; answer: number[] }
  | Task & { kind: 'mosaic'; count: number; perimeter: number; answer: number[] }
  | Task & { kind: 'mirror'; source: number[]; vertical: boolean; answer: number[] }
  | Task & { kind: 'audit'; figure: RecruitFigure; choices: string[]; error: number }
  | { kind: 'sort'; prompt: string; hint: string; figures: RecruitFigure[]; answer: number[] }
  | { kind: 'outline'; prompt: string; hint: string; sides: number; points: [number, number][]; anchors: number[] }
  | { kind: 'match'; prompt: string; hint: string; figures: RecruitFigure[]; choices: string[]; answer: number[] };

export interface BattlePolygonTile {
  id: string;
  kind: 'diagonal' | 'quiz' | 'fan' | 'shape' | RecruitActivity['kind'];
  anchor?: number;
  options?: number[];
  prompt?: string;
  sides: number;
  unitClass: UnitClass;
  name: string;
  diagonalsTotal: number;
  summonCount: number;
  theme: 'blue' | 'green' | 'purple' | 'gold' | 'steel' | 'forest';
  quiz?: ShortQuizSpec;
  activity?: RecruitActivity;
}

const POLY_SPECS: Array<{
  sides: number;
  unitClass: UnitClass;
  name: string;
  diagonalsTotal: number;
  summonCount: number;
  theme: BattlePolygonTile['theme'];
}> = [
  { sides: 4, unitClass: 'spearman', name: '사각형', diagonalsTotal: 2, summonCount: 4, theme: 'blue' },
  { sides: 5, unitClass: 'archer', name: '오각형', diagonalsTotal: 5, summonCount: 5, theme: 'green' },
  { sides: 6, unitClass: 'cavalry', name: '육각형', diagonalsTotal: 9, summonCount: 4, theme: 'purple' },
  { sides: 4, unitClass: 'artillery', name: '정사각형 포대', diagonalsTotal: 2, summonCount: 4, theme: 'gold' },
  { sides: 5, unitClass: 'swordsman', name: '도형 찾기', diagonalsTotal: 0, summonCount: 3, theme: 'steel' },
  { sides: 6, unitClass: 'longbow', name: '한 점에서', diagonalsTotal: 3, summonCount: 3, theme: 'forest' },
];

const SHORT_QUIZ_BANK: ShortQuizSpec[] = [
  {
    prompt: '변의 길이와 각의 크기가 모두 같은 다각형을 무엇이라 할까요?',
    answer: ['정', '다', '각', '형'],
    choices: ['정', '다', '각', '형', '삼', '사', '대', '변'],
    hint: '모든 변과 각이 같은 도형은 "정다각형"이에요!',
  },
  {
    prompt: '정오각형(각의 합 540°)의 한 각의 크기는 몇 도(°)인가요?',
    answer: ['1', '0', '8'],
    unitSuffix: '°',
    choices: ['1', '0', '8', '2', '6', '9', '5', '4'],
    hint: '정오각형은 540° ÷ 5 = 108°예요!',
  },
  {
    prompt: '정육각형(각의 합 720°)의 한 각의 크기는 몇 도(°)인가요?',
    answer: ['1', '2', '0'],
    unitSuffix: '°',
    choices: ['1', '2', '0', '8', '6', '9', '5', '4'],
    hint: '정육각형은 720° ÷ 6 = 120°예요!',
  },
  {
    prompt: '육각형의 한 꼭짓점에서 그을 수 있는 대각선은 몇 개인가요?',
    answer: ['3'],
    unitSuffix: '개',
    choices: ['2', '3', '4', '5', '6', '9', '1', '0'],
    hint: '자신과 이웃한 2개를 뺀 6 - 3 = 3개예요!',
  },
  {
    prompt: '팔각형의 변은 모두 몇 개인가요?',
    answer: ['8'],
    unitSuffix: '개',
    choices: ['5', '6', '7', '8', '9', '10', '4', '3'],
    hint: '팔(8)각형은 변이 8개예요!',
  },
  {
    prompt: '대각선을 하나도 그을 수 없는(0개) 다각형은?',
    answer: ['삼', '각', '형'],
    choices: ['삼', '사', '오', '육', '각', '형', '정', '원'],
    hint: '이웃하지 않은 꼭짓점이 없는 도형은 "삼각형"이에요!',
  },
  {
    prompt: '정사각형 한 변의 길이가 6cm일 때 둘레는 몇 cm인가요?',
    answer: ['2', '4'],
    unitSuffix: 'cm',
    choices: ['1', '2', '3', '4', '6', '8', '0', '5'],
    hint: '6cm × 4변 = 24cm예요!',
  },
  {
    prompt: '오각형의 대각선은 모두 몇 개인가요?',
    answer: ['5'],
    unitSuffix: '개',
    choices: ['2', '3', '4', '5', '6', '7', '9', '0'],
    hint: '오각형은 별 모양으로 대각선이 5개 그려져요!',
  },
  {
    prompt: '다각형에서 이웃하지 않은 두 꼭짓점을 이은 선분은?',
    answer: ['대', '각', '선'],
    choices: ['대', '각', '선', '변', '점', '정', '육', '형'],
    hint: '이웃하지 않은 두 꼭짓점을 이은 선분은 "대각선"이에요!',
  },
  {
    prompt: '정육각형의 둘레가 42cm일 때 한 변의 길이는 몇 cm인가요?',
    answer: ['7'],
    unitSuffix: 'cm',
    choices: ['5', '6', '7', '8', '9', '4', '3', '2'],
    hint: '42 ÷ 6 = 7cm예요!',
  },
  {
    prompt: '칠각형의 꼭짓점은 모두 몇 개인가요?',
    answer: ['7'],
    unitSuffix: '개',
    choices: ['5', '6', '7', '8', '9', '4', '3', '10'],
    hint: '칠(7)각형은 꼭짓점이 7개예요!',
  },
  {
    prompt: '두 대각선이 서로 수직이고 길이가 같은 평행사변형은?',
    answer: ['정', '사', '각', '형'],
    choices: ['정', '사', '각', '형', '직', '마', '름', '모'],
    hint: '두 대각선의 길이가 같고 서로 수직인 평행사변형은 "정사각형"이에요!',
  },
];

type FigureGeometry = Omit<RecruitFigure, 'label'>;

function recruitPolygon(sides: number, variant = 0, rotation = 0): FigureGeometry {
  const cos = Math.cos(rotation), sin = Math.sin(rotation);
  return {
    points: polygon(sides, variant).outline.map(([x, y]) => [
      40 + 12 * ((x - 3) * cos - (y - 3) * sin),
      40 + 12 * ((x - 3) * sin + (y - 3) * cos),
    ]),
  };
}

const rectangle: FigureGeometry = { points: [[12, 25], [68, 25], [68, 55], [12, 55]] };
const diamond: FigureGeometry = { points: [[40, 8], [61, 40], [40, 72], [19, 40]] };
const slanted: FigureGeometry = { points: [[29, 13], [68, 13], [52, 67], [13, 67]] };
const trapezoid: FigureGeometry = { points: [[24, 17], [55, 17], [68, 64], [12, 64]] };
const concave: FigureGeometry = { points: [[13, 15], [66, 15], [44, 40], [67, 65], [13, 65]] };
const rightTriangle: FigureGeometry = { points: [[16, 18], [16, 66], [66, 66]] };
const open: FigureGeometry = { points: [], path: 'M16 19 L64 19 L64 63 L16 63 L16 41' };
const curved: FigureGeometry = { points: [], path: 'M14 64 L14 40 Q40 2 66 40 L66 64 Z' };
const circle: FigureGeometry = { points: [], path: 'M40 12 A28 28 0 1 1 40 68 A28 28 0 1 1 40 12 Z' };
const straightHint = '곧은 선분만 이어져 한 바퀴 닫히는지 살펴봐요.';
const regularHint = '정다각형은 모든 변의 길이가 같고 모든 각의 크기도 같아요.';
const countHint = '테두리를 한 바퀴 따라가며 꺾이는 곳을 세어 보세요.';

interface SortSpec {
  prompt: string;
  hint: string;
  figures: FigureGeometry[];
  answer: number[];
}

const SORT_BANK: SortSpec[] = [
  { prompt: '곧은 선분으로 둘러싸인 다각형을 모두 골라요.', hint: straightHint,
    figures: [recruitPolygon(3), open, curved, recruitPolygon(5, 1)], answer: [0, 3] },
  { prompt: '다각형이 아닌 그림을 모두 골라요.', hint: straightHint,
    figures: [recruitPolygon(6, 2), circle, trapezoid, open], answer: [1, 3] },
  { prompt: '정다각형인 도형을 모두 골라요.', hint: regularHint,
    figures: [recruitPolygon(4, 0, Math.PI / 7), diamond, recruitPolygon(5), rectangle], answer: [0, 2] },
  { prompt: '정다각형이 아닌 다각형을 모두 골라요.', hint: regularHint,
    figures: [recruitPolygon(3, 0, Math.PI / 8), rectangle, recruitPolygon(6, 1), recruitPolygon(4)], answer: [1, 2] },
  { prompt: '모양이 달라도 사각형에 속하는 도형을 모두 골라요.', hint: countHint,
    figures: [diamond, trapezoid, recruitPolygon(5), rightTriangle], answer: [0, 1] },
  { prompt: '네 각이 모두 직각인 사각형을 골라요.', hint: '종이의 네모난 모서리를 겹친다고 생각해 보세요.',
    figures: [recruitPolygon(4, 0, Math.PI / 5), diamond, slanted, rectangle], answer: [0, 3] },
  { prompt: '모든 변의 길이가 같은 도형을 골라요.', hint: '한 변과 나머지 변의 길이를 비교해 보세요.',
    figures: [rectangle, diamond, recruitPolygon(5), recruitPolygon(5, 2)], answer: [1, 2] },
  { prompt: '꼭짓점이 다섯 개인 도형을 골라요.', hint: '안쪽으로 들어간 곳에서 꺾이는 점도 꼭짓점이에요.',
    figures: [concave, recruitPolygon(6), recruitPolygon(5, 1), slanted], answer: [0, 2] },
  { prompt: '대각선을 하나도 그을 수 없는 다각형을 골라요.', hint: '두 꼭짓점이 모두 변으로 이어져 있는지 살펴봐요.',
    figures: [trapezoid, recruitPolygon(3, 0, Math.PI / 6), recruitPolygon(5), rightTriangle], answer: [1, 3] },
  { prompt: '대각선을 두 개만 그을 수 있는 도형을 골라요.', hint: '이웃하지 않은 꼭짓점끼리 잇는 선을 떠올려 보세요.',
    figures: [recruitPolygon(5, 1), recruitPolygon(4), trapezoid, recruitPolygon(8)], answer: [1, 2] },
];

interface MatchSpec {
  prompt: string;
  hint: string;
  pairs: [FigureGeometry, string][];
}

const MATCH_BANK: MatchSpec[] = [
  { prompt: '그림과 변의 수를 연결해요.', hint: countHint, pairs: [
    [recruitPolygon(3), '변이 3개'], [rectangle, '변이 4개'], [concave, '변이 5개'],
  ] },
  { prompt: '테두리를 보고 알맞은 특징을 연결해요.', hint: straightHint, pairs: [
    [open, '열린 테두리'], [curved, '굽은 부분이 있는 닫힌 테두리'], [recruitPolygon(6, 2), '곧은 선분으로 닫힌 테두리'],
  ] },
  { prompt: '길이와 각을 비교해 그림의 특징을 연결해요.', hint: regularHint, pairs: [
    [rectangle, '각의 크기만 모두 같아요'], [diamond, '변의 길이만 모두 같아요'], [recruitPolygon(4), '변의 길이와 각의 크기가 각각 같아요'],
  ] },
  { prompt: '정다각형 그림에 이름을 연결해요.', hint: '변의 수를 세어서 이름을 찾아요.', pairs: [
    [recruitPolygon(3, 0, Math.PI / 8), '정삼각형'], [recruitPolygon(4, 0, Math.PI / 5), '정사각형'], [recruitPolygon(7), '정칠각형'],
  ] },
  { prompt: '도형마다 전체 대각선의 수를 연결해요.', hint: '서로 이웃하지 않는 두 꼭짓점을 한 번씩 이어 보세요.', pairs: [
    [rightTriangle, '대각선 0개'], [trapezoid, '대각선 2개'], [recruitPolygon(5), '대각선 5개'],
  ] },
  { prompt: '한 꼭짓점에서 그을 수 있는 대각선의 수를 연결해요.', hint: '출발점과 그 양옆을 빼고 남은 꼭짓점을 세면 돼요.', pairs: [
    [recruitPolygon(5, 1), '한 꼭짓점에서 2개'], [recruitPolygon(6), '한 꼭짓점에서 3개'], [recruitPolygon(8, 1), '한 꼭짓점에서 5개'],
  ] },
  { prompt: '두 오각형의 테두리 특징을 연결해요.', hint: '한 꼭짓점이 안쪽으로 들어갔는지 살펴봐요.', pairs: [
    [concave, '안쪽으로 들어간 꼭짓점이 있어요'], [recruitPolygon(5), '안쪽으로 들어간 꼭짓점이 없어요'],
  ] },
  { prompt: '도형마다 직각의 수를 연결해요.', hint: '종이의 네모난 모서리를 대어 본다고 생각해 보세요.', pairs: [
    [recruitPolygon(3), '직각이 0개'], [rightTriangle, '직각이 1개'], [recruitPolygon(4, 0, Math.PI / 5), '직각이 4개'],
  ] },
];

const OUTLINE_GRID: Point[] = Array.from({ length: 16 }, (_, index) => [index % 4, Math.floor(index / 4)]);
const OUTLINE_BANK: [sides: number, ...anchors: number[]][] = [
  [3, 0], [4, 3, 12], [5, 4], [6, 1, 14],
  [3, 5, 10], [4, 7], [5, 2, 13], [6, 8],
  [3, 11], [4, 1, 14], [5, 6], [6, 3, 12],
];

function activityOrder(length: number, offset: number) {
  return Array.from({ length }, (_, i) => (i + offset) % length);
}

function activityFigure(geometry: FigureGeometry, index: number): RecruitFigure {
  return { ...geometry, label: `도형 ${'가나다라'[index]}` };
}

function createSort(index: number): Extract<RecruitActivity, { kind: 'sort' }> {
  const { prompt, hint, answer, figures } = SORT_BANK[index % SORT_BANK.length];
  const order = activityOrder(figures.length, index);
  return {
    kind: 'sort', prompt, hint,
    figures: order.map((sourceIndex, i) => activityFigure(figures[sourceIndex], i)),
    answer: answer.map(sourceIndex => order.indexOf(sourceIndex)),
  };
}

function createOutline(index: number): Extract<RecruitActivity, { kind: 'outline' }> {
  const [sides, ...anchors] = OUTLINE_BANK[index % OUTLINE_BANK.length];
  return {
    kind: 'outline', sides, anchors, points: OUTLINE_GRID,
    prompt: `표시된 ${anchors.length === 2 ? '두 점' : '점'}을 꼭짓점으로 써서 ${names[sides]}을 만들어요.`,
    hint: `변이 겹치거나 교차하지 않게 ${sides}개의 점을 고르고 처음 점을 다시 눌러 닫아요.`,
  };
}

function createMatch(index: number): Extract<RecruitActivity, { kind: 'match' }> {
  const { prompt, hint, pairs } = MATCH_BANK[index % MATCH_BANK.length];
  const figures = activityOrder(pairs.length, index);
  const choices = activityOrder(pairs.length, index * 2 + 1).reverse();
  return {
    kind: 'match', prompt, hint,
    figures: figures.map((sourceIndex, i) => activityFigure(pairs[sourceIndex][0], i)),
    choices: choices.map(sourceIndex => pairs[sourceIndex][1]),
    answer: figures.map(sourceIndex => choices.indexOf(sourceIndex)),
  };
}

export function gradeRecruitActivity(activity: RecruitActivity, answer: number[]): boolean {
  if (!Array.isArray(answer) || ![...answer].every(Number.isInteger)) return false;
  switch (activity.kind) {
    case 'split': {
      if (answer.length !== 2 || !answer.every(i => i >= 0 && i < activity.sides) ||
          (activity.anchor !== undefined && !answer.includes(activity.anchor))) return false;
      const distance = Math.abs(answer[0] - answer[1]);
      return Math.min(distance, activity.sides - distance) + 1 === activity.small;
    }
    case 'audit':
      return answer.length === 1 && answer[0] === activity.error;
    case 'pair':
      return answer.length === 2 && answer[0] !== answer[1] &&
        answer.every(i => i >= 0 && i < activity.figures.length) &&
        answer.reduce((total, i) => total + perimeterOf(activity.figures[i]), 0) === activity.target;
    case 'mosaic': {
      if (answer.length !== activity.count || new Set(answer).size !== answer.length ||
          !answer.every(i => i >= 0 && i < 16)) return false;
      return connectedPlot(answer) && fenceLength(answer) === activity.perimeter;
    }
    case 'mirror':
    case 'sort':
      return answer.length === activity.answer.length && new Set(answer).size === answer.length &&
        answer.every(index => activity.answer.includes(index));
    case 'order':
    case 'match':
      return answer.length === activity.answer.length && new Set(answer).size === answer.length &&
        answer.every((choice, index) => choice === activity.answer[index]);
    case 'outline': {
      if (answer.length !== activity.sides + 1 || answer[0] !== answer[answer.length - 1] ||
          !answer.every(index => index >= 0 && index < activity.points.length) ||
          !activity.anchors.every(anchor => answer.includes(anchor))) return false;
      return validLoop(answer.slice(0, -1).map(index => activity.points[index]));
    }
  }
}

function isAdjacentVertex(a: number, b: number, sides: number): boolean {
  const diff = Math.abs(a - b);
  return diff === 1 || diff === sides - 1;
}

export function edgeKey(a: number, b: number): string {
  return a < b ? `${a}-${b}` : `${b}-${a}`;
}

export function diagonalError(tile: BattlePolygonTile, a: number, b: number, edges: string[]) {
  if (a === b || isAdjacentVertex(a, b, tile.sides)) return '이웃하지 않은 두 꼭짓점을 이어 보세요.';
  if (tile.anchor !== undefined && a !== tile.anchor && b !== tile.anchor) {
    return `${tile.anchor + 1}번 꼭짓점을 포함해야 해요.`;
  }
  if (edges.includes(edgeKey(a, b))) return '이미 그은 대각선이에요! 다른 꼭짓점을 이어 보세요.';
  return null;
}

function shuffle<T>(source: T[]) {
  const items = [...source];
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [items[i], items[j]] = [items[j], items[i]];
  }
  return items;
}

type RecruitBase = (typeof POLY_SPECS)[number] & { id: string };

function quizQuestion(base: RecruitBase, index: number): BattlePolygonTile {
  const quiz = SHORT_QUIZ_BANK[index % SHORT_QUIZ_BANK.length];
  return { ...base, kind: 'quiz', name: '단답 퀴즈', quiz: { ...quiz, choices: shuffle(quiz.choices) } };
}

function shapeQuestion(base: RecruitBase, index: number): BattlePolygonTile {
  const options = shuffle([3, 4, 5, 6, 7, 8]).slice(0, 4);
  const sides = options[Math.floor(Math.random() * options.length)];
  const prompts = [
    `변이 ${sides}개인 도형을 찾으세요.`,
    `꼭짓점이 ${sides}개인 도형을 찾으세요.`,
    `한 꼭짓점에서 대각선을 ${sides - 3}개 그을 수 있는 도형은?`,
    `한 변이 2cm일 때 둘레가 ${sides * 2}cm인 정다각형은?`,
  ];
  return { ...base, kind: 'shape', name: '도형 찾기', sides, options, prompt: prompts[index % prompts.length] };
}

function fanQuestion(base: RecruitBase, sides: number): BattlePolygonTile {
  return { ...base, kind: 'fan', name: '한 점에서', sides, anchor: Math.floor(Math.random() * sides), diagonalsTotal: sides - 3 };
}

function createSplit(index: number): Extract<RecruitActivity, { kind: 'split' }> {
  // Each cut contributes one side to each of the two new polygons.
  const cuts = [[6, 3], [7, 4], [8, 5], [9, 3], [6, 4], [8, 4], [7, 3], [9, 5], [8, 3], [9, 4]];
  const [sides, small] = cuts[index % cuts.length];
  const large = sides + 2 - small;
  const anchor = index % 2 ? (index * 5 + 1) % sides : undefined;
  const pieces = small === large ? `${names[small]} 두 개로` : `${names[small]}과 ${names[large]}으로`;
  return {
    kind: 'split', sides, small, anchor,
    prompt: `${anchor === undefined ? '두 점을 이어' : '금색 점을 포함해'} ${pieces} 나눠요.`,
    hint: '선을 그으면 새 선이 양쪽 도형의 변이 돼요. 양쪽 테두리를 따로 세어 봐요.',
  };
}

function touching(a: number, b: number) {
  return Math.abs(a % 4 - b % 4) + Math.abs(Math.floor(a / 4) - Math.floor(b / 4)) === 1;
}

function connectedPlot(cells: number[]) {
  const reached = new Set([cells[0]]);
  for (const cell of reached) {
    for (const other of cells) if (touching(cell, other)) reached.add(other);
  }
  return reached.size === cells.length;
}

function fenceLength(cells: number[]) {
  return cells.reduce((total, cell) => total + 4 - cells.filter(other => touching(cell, other)).length, 0);
}

// Describe the student's attempt only after an incorrect submission.
export function recruitHint(task: RecruitActivity, answer: number[]) {
  if (task.kind === 'mosaic') {
    if (!connectedPlot(answer)) return '떨어진 칸이 있어요. 모서리만 닿으면 이어진 칸이 아니에요.';
    return `지금 울타리는 ${fenceLength(answer)}m예요. 맞닿은 변은 세지 않아요.`;
  }
  if (task.kind === 'split' && answer.length === 2) {
    if (task.anchor !== undefined && !answer.includes(task.anchor)) return `금색 ${task.anchor + 1}번 점을 꼭 이어요.`;
    const gap = Math.abs(answer[0] - answer[1]);
    if (gap === 1 || gap === task.sides - 1) return '이웃한 점을 이으면 도형이 나뉘지 않아요.';
    return `지금은 ${names[gap + 1]}, ${names[task.sides - gap + 1]}이 만들어졌어요. 새로 그은 선도 각각 한 변이에요.`;
  }
  if (task.kind === 'pair' && answer.length === 2 && answer.every(i => task.figures[i])) {
    const lengths = answer.map(i => perimeterOf(task.figures[i]));
    return `고른 두 둘레의 합은 ${lengths[0]} + ${lengths[1]} = ${lengths[0] + lengths[1]}cm예요.`;
  }
  return task.hint;
}

const plots = [
  [0,1,4,5], [0,1,2,6,7], [1,2,5,6,9,10], [0,1,4,5,6],
  [0,1,5], [0,1,2,3,4,5,6], [0,1,2,3], [0,1,4,5,6,10],
  [0,1,2,3,5,9], [0,1,2,3,4,5,6,7], [0,1,2,4,5,8,12], [0,1,2,3,4,5,8,12],
];

function createMosaic(index: number): Extract<RecruitActivity, { kind: 'mosaic' }> {
  const answer = plots[index % plots.length];
  const perimeter = fenceLength(answer);
  return {
    kind: 'mosaic', count: answer.length, perimeter, answer,
    prompt: `변끼리 이어진 ${answer.length}칸을 칠해 길이 ${perimeter}m의 울타리를 만들어요.`,
    hint: '한 칸의 한 변은 1m예요. 서로 맞닿은 변은 울타리에 넣지 않아요.',
  };
}

function createMirror(index: number): Extract<RecruitActivity, { kind: 'mirror' }> {
  const patterns = [[0,4,5],[1,4,5,9],[0,1,5,9,13],[0,4,9],[1,5,8,12],[0,5,8,9,13],
    [1,4,9,12],[0,4,5,8,12],[0,1,4,9],[1,4,5,8,13],[0,5,9,12],[0,1,5,8,12,13]];
  const vertical = index % 2 === 0;
  const source = patterns[index % patterns.length].map(i => vertical ? i : (i % 4) * 4 + Math.floor(i / 4));
  const answer = source.map(i => vertical ? i + 3 - 2 * (i % 4) : i + 12 - 8 * Math.floor(i / 4));
  return {
    kind: 'mirror', vertical, source, answer,
    prompt: `점선을 따라 접으면 파란 칸과 겹칠 ${vertical ? '오른쪽' : '아래쪽'} 칸을 모두 칠해요.`,
    hint: '점선 바로 옆의 칸은 반대쪽에서도 점선 바로 옆에 와요.',
  };
}

function perimeterOf(figure: MeasuredFigure) {
  return figure.points.length * figure.length;
}

function measuredFigures(index: number, size: number): MeasuredFigure[] {
  // Choose distinct side counts, lengths and perimeters so every ordering is unambiguous.
  const figures: MeasuredFigure[] = [];
  for (let i = 0; i < size; i++) {
    const n = 3 + (index * 5 + i * 5) % 6;
    let length = 2 + (index * 3 + i * 5) % 7;
    while (figures.some(f => f.length === length || perimeterOf(f) === n * length)) length++;
    figures.push({ ...activityFigure(recruitPolygon(n, 0, index * 0.16), i), length });
  }
  return figures;
}

function createOrder(index: number): Extract<RecruitActivity, { kind: 'order' }> {
  const figures = measuredFigures(index, 3);
  const metric = (['perimeter','side','diagonals'] as const)[index % 3];
  const descending = index % 2 !== 0;
  const subject = { perimeter: '둘레가', side: '한 변이', diagonals: '대각선이' }[metric];
  const direction = metric === 'diagonals' ? (descending ? '많은' : '적은') : (descending ? '긴' : '짧은');
  const value = (i: number) => metric === 'side' ? figures[i].length :
    metric === 'diagonals' ? diagonals(figures[i].points.length) : perimeterOf(figures[i]);
  return {
    kind: 'order', metric, descending, figures,
    answer: [0,1,2].sort((a,b) => (value(a) - value(b)) * (descending ? -1 : 1)),
    prompt: `세 정다각형을 ${subject} ${direction} 순서대로 눌러요.`,
    hint: metric === 'side' ? '둘레를 변의 수로 나누면 한 변의 길이가 돼요.' :
      metric === 'diagonals' ? '이웃하지 않은 두 꼭짓점을 이어요. 같은 선을 두 번 세지 않아요.' :
      '한 변의 길이에 변의 수를 곱해 보세요.',
  };
}

function createPair(index: number): Extract<RecruitActivity, { kind: 'pair' }> {
  const figures = measuredFigures(index, 4);
  const answer = [[0,2],[1,3],[0,3],[1,2],[0,1],[2,3]][index % 6];
  const target = perimeterOf(figures[answer[0]]) + perimeterOf(figures[answer[1]]);
  return {
    kind: 'pair', figures, target, answer,
    prompt: `둘레의 합이 ${target}cm인 정다각형 두 개를 골라요.`,
    hint: '각 도형의 둘레를 구하고 두 둘레를 더해 보세요.',
  };
}

function createAudit(index: number): Extract<RecruitActivity, { kind: 'audit' }> {
  const n = 4 + index % 5;
  const length = 2 + index % 7;
  const facts = [
    ['꼭짓점', n, '개', countHint],
    ['둘레', n * length, 'cm', '모든 변의 길이를 더하면 둘레가 돼요.'],
    ['한 꼭짓점에서 그을 수 있는 대각선', n - 3, '개', '자기 자신과 양옆 꼭짓점을 제외해요.'],
    ['전체 대각선', diagonals(n), '개', '양쪽 끝에서 같은 대각선을 두 번 세지 않아요.'],
    ['한 꼭짓점에서 대각선을 모두 그어 나눈 삼각형', n - 2, '개', '한 꼭짓점에서 그은 대각선보다 삼각형이 하나 더 많아요.'],
  ] as const;
  const error = (2 * index + Math.floor(index / 3)) % 3;
  const selected = [index % 5, (index + 2) % 5, (index + 3) % 5].map(i => facts[i]);
  return {
    kind: 'audit', figure: activityFigure(recruitPolygon(n), 0), error,
    prompt: `한 변이 ${length}cm인 정다각형이에요. 틀린 기록 하나를 찾아요.`,
    choices: selected.map(([label, value, unit], i) => `${label} ${value + (i === error ? (index % 2 ? 1 : -1) : 0)}${unit}`),
    hint: selected[error][3],
  };
}

export const questionLabels: Record<BattlePolygonTile['kind'], string> = {
  split: '분할', order: '순서', mosaic: '울타리', mirror: '거울', audit: '오류', pair: '조합',
  sort: '분류', outline: '그리기', match: '연결', quiz: '단답', shape: '찾기', diagonal: '대각선', fan: '한 점',
};

const RECURRING_KINDS = ['split','sort','order','outline','diagonal','audit','mosaic','match','shape','mirror','fan','pair','quiz'] as const;

export function createRecruitQuestion(unitClass: UnitClass, generation = 0, start = 0): BattlePolygonTile {
  const classIndex = POLY_SPECS.findIndex(spec => spec.unitClass === unitClass);
  const base = { ...POLY_SPECS[classIndex], id: `${unitClass}-${generation}` };
  const cycle = Math.floor(generation / RECURRING_KINDS.length);
  // Each stride visits all 13 types before repeating. Change both the starting
  // position and the order each match, without changing the six class offsets.
  const strides = [1, 5, 9, 3, 8, 11, 4];
  const stride = strides[start % strides.length];
  const position = start + (generation - start) * stride + classIndex * 2;
  const kind = RECURRING_KINDS[position % RECURRING_KINDS.length];
  const index = cycle + classIndex;
  switch (kind) {
    case 'split': return { ...base, kind, name: '도형 나누기', activity: createSplit(index) };
    case 'order': return { ...base, kind, name: '순서 맞추기', activity: createOrder(index) };
    case 'mosaic': return { ...base, kind, name: '울타리 만들기', activity: createMosaic(index) };
    case 'mirror': return { ...base, kind, name: '거울 무늬', activity: createMirror(index) };
    case 'audit': return { ...base, kind, name: '오류 찾기', activity: createAudit(index) };
    case 'pair': return { ...base, kind, name: '끈 나누기', activity: createPair(index) };
    case 'sort': return { ...base, kind, name: '도형 분류', activity: createSort(index) };
    case 'outline': {
      const activity = createOutline(index);
      return { ...base, kind, name: '도형 만들기', sides: activity.sides, activity };
    }
    case 'match': return { ...base, kind, name: '특징 연결', activity: createMatch(index) };
    case 'quiz': return quizQuestion(base, index);
    case 'diagonal': {
      const sides = 4 + (base.sides - 4 + cycle) % 3;
      return { ...base, kind, name: names[sides], sides, diagonalsTotal: diagonals(sides) };
    }
    case 'shape': return shapeQuestion(base, index);
    case 'fan': return fanQuestion(base, 5 + (index % 3));
  }
}
