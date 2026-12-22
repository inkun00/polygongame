import { grid, satisfies, tiled, type Edge, type Piece, type Rule } from './geometry.ts';

export interface Figure {
  outline: Piece;
  style?: 'open' | 'curve';
  strokes?: Edge[];
  pieces?: Piece[];
}
type Base = { id: string; text: string; figures?: Figure[]; hint: string };
export type Choice = Base & { kind: 'choice'; options: (string | Figure)[]; solution: number[] };
export type Short = Base & {
  kind: 'short';
  fields: string[];
  solution: string[];
  check?: (values: string[]) => boolean;
};
export type Loop = Base & { kind: 'loop'; rule: Rule; anchors: number[]; sides: number; solution: number[] };
export type Links = Base & {
  kind: 'lines' | 'match';
  board: Piece;
  outlines: number[][];
  anchor?: number;
  labels?: string[];
  icons?: Figure[];
  allowed: Edge[];
  solution: Edge[];
};
export type Points = Base & {
  kind: 'points';
  board: Piece;
  outlines: number[][];
  anchor: number;
  solution: number[];
};
export type Tiles = Base & { kind: 'tiles'; pieces: Piece[]; targets: Piece[]; solution: Piece[] };
export type Question = Choice | Short | Loop | Links | Points | Tiles;
export const edgeKey = ([a, b]: Edge) => (a < b ? a + '-' + b : b + '-' + a);
const unique = (a: unknown[]) => new Set(a).size === a.length;
const clean = (s: string) => s.normalize('NFC').replace(/\s/g, '').replace(/[×xX]/g, '*').replace(/÷/g, '/');

export function grade(q: Question, answer: unknown): boolean {
  if (!Array.isArray(answer) || answer.length !== q.solution.length || !answer.length) return false;
  switch (q.kind) {
    case 'choice':
    case 'points':
      return unique(answer) && answer.every((n) => q.solution.includes(n));
    case 'short': {
      if (!answer.every((a) => typeof a === 'string' && a.trim())) return false;
      const values = answer.map(clean);
      return q.check
        ? q.check(values)
        : values.every((v, i) => {
            const expected = clean(q.solution[i]);
            if (/^\d+$/.test(expected)) return /^\d+$/.test(v) && Number(v) === Number(expected);
            if (/^[가나다]{3}$/.test(expected)) return v.replace(/[,→>]/g, '') === expected;
            return v === expected;
          });
    }
    case 'loop':
      return (
        answer.length === q.sides + 1 &&
        answer[0] === answer[answer.length - 1] &&
        answer.every((v) => Number.isInteger(v) && grid[v]) &&
        q.anchors.every((v) => answer.includes(v)) &&
        satisfies(
          answer.slice(0, -1).map((i) => grid[i]),
          q.rule
        )
      );
    case 'lines':
    case 'match': {
      if (!answer.every((e) => Array.isArray(e) && e.length === 2 && e.every(Number.isInteger))) return false;
      const keys = answer.map(edgeKey);
      const valid = q.allowed.map(edgeKey);
      return unique(keys) && keys.every((k) => valid.includes(k));
    }
    case 'tiles':
      return tiled(q.pieces, q.targets, answer);
  }
}
export const names = [
  '',
  '',
  '',
  '삼각형',
  '사각형',
  '오각형',
  '육각형',
  '칠각형',
  '팔각형',
  '구각형',
  '십각형',
  '십일각형',
  '십이각형',
];
export const diagonals = (n: number) => (n * (n - 3)) / 2;
export function polygon(n: number, variant = 0): Figure {
  return {
    outline: Array.from({ length: n }, (_, i) => {
      const t = ((i + variant / 13) * 2 * Math.PI) / n - Math.PI / 2;
      const x = variant ? (variant % 2 ? 2.25 : 1.65) : 2.45;
      const y = variant ? (variant % 2 ? 1.5 : 2.48) : 2.45;
      return [3 + Math.cos(t) * x + (variant ? 0.35 : 0) * Math.sin(t), 3 + Math.sin(t) * y];
    }),
  };
}
