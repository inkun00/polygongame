import type { UnitClass } from './battleRules';

interface ShortQuizSpec {
  prompt: string;
  answer: string[]; // ordered character/digit tokens
  unitSuffix?: string;
  choices: string[]; // 8 clickable chips including answer tokens
  hint: string;
}

export interface BattlePolygonTile {
  id: string;
  kind: 'diagonal' | 'quiz' | 'fan' | 'shape';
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

export function createRecruitQuestion(unitClass: UnitClass, generation = 0): BattlePolygonTile {
  const classIndex = POLY_SPECS.findIndex(spec => spec.unitClass === unitClass);
  const base = { ...POLY_SPECS[classIndex], id: `${unitClass}-${generation}` };
  const variant = generation % 3;
  const cycle = Math.floor(generation / 3);

  if (variant === 1) {
    // Cover the whole existing short-answer bank in each class without repeating the previous question.
    const quiz = SHORT_QUIZ_BANK[(classIndex * 2 + cycle) % SHORT_QUIZ_BANK.length];
    return { ...base, kind: 'quiz', name: '단답 퀴즈', quiz: { ...quiz, choices: shuffle(quiz.choices) } };
  }

  if (unitClass === 'swordsman') {
    const options = shuffle([3, 4, 5, 6, 7, 8]).slice(0, 4);
    const sides = options[Math.floor(Math.random() * options.length)];
    const prompts = [
      `변이 ${sides}개인 도형을 찾으세요.`,
      `꼭짓점이 ${sides}개인 도형을 찾으세요.`,
      `한 꼭짓점에서 대각선을 ${sides - 3}개 그을 수 있는 도형은?`,
      `한 변이 2cm일 때 둘레가 ${sides * 2}cm인 정다각형은?`,
    ];
    return { ...base, kind: 'shape', sides, options, prompt: prompts[(cycle * 2 + Number(variant === 2)) % prompts.length] };
  }

  if (unitClass === 'longbow' && variant === 0) {
    const sides = 5 + cycle % 3;
    return { ...base, kind: 'fan', sides, anchor: Math.floor(Math.random() * sides), diagonalsTotal: sides - 3 };
  }

  if (variant === 2 && unitClass !== 'longbow') {
    const anchor = Math.floor(Math.random() * base.sides);
    return { ...base, kind: 'fan', anchor, diagonalsTotal: base.sides - 3 };
  }

  if (unitClass === 'longbow') return { ...base, kind: 'diagonal', name: '오각형', sides: 5, diagonalsTotal: 5 };
  return { ...base, kind: 'diagonal' };
}
