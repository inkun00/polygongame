export type DifficultyMode = 'basic' | 'advanced' | 'practice';

export type GamePhase = 'title' | 'playing' | 'victory' | 'defeat';

export type HazardType = 'water' | 'lava' | 'bugs';

export type PuzzleKind =
  | 'polygon-sort'
  | 'wire-bender'
  | 'diagonal-laser'
  | 'pattern-block';

export interface ShapeItem {
  id: string;
  label: string;
  svgType:
    | 'rect'
    | 'heart'
    | 'pentagon'
    | 'hexagon'
    | 'triangle'
    | 'regular-tri'
    | 'd-shape'
    | 'oval'
    | 'trapezoid'
    | 'curved-rect'
    | 'regular-hex'
    | 'regular-oct'
    | 'regular-pent'
    | 'irregular-pent'
    | 'irregular-hex'
    | 'regular-hept'
    | 'irregular-quad';
  isPolygon: boolean;
  isRegular: boolean;
  sides: number;
  color: string;
}

export interface PolygonSortPuzzle {
  id: string;
  kind: 'polygon-sort';
  tier: 'basic' | 'advanced';
  hazard: HazardType;
  badge: string;
  title: string;
  hint: string;
  subType: 'pick-non-polygon' | 'pick-regular' | 'classify-sides' | 'riddle-name';
  shapes?: ShapeItem[];
  clues?: string[];
  answerChars?: string[];
  charBank?: string[];
  correctAnswer?: string;
  unitSuffix?: string;
  wrongHintText?: string;
}

export interface WireBenderPuzzle {
  id: string;
  kind: 'wire-bender';
  tier: 'basic' | 'advanced';
  hazard: HazardType;
  badge: string;
  title: string;
  hint: string;
  sourceSides: number;
  sourceSideLen: number;
  sourceName: string;
  targetCount: number;
  targetSides: number;
  targetName: string;
  answerSideLen: number;
  answerChars: string[];
  charBank: string[];
}

export interface DiagonalLaserPuzzle {
  id: string;
  kind: 'diagonal-laser';
  tier: 'basic' | 'advanced';
  hazard: HazardType;
  badge: string;
  title: string;
  hint: string;
  subType: 'draw-all' | 'order-by-diagonals';
  sides?: number;
  shapeName?: string;
  targetDiagonals?: number;
  orderItems?: {
    id: string;
    label: string;
    name: string;
    sides: number;
    diagonals: number;
    color: string;
  }[];
}

export type BlockType = 'hex' | 'trapezoid' | 'parallelogram' | 'triangle';

export interface BlockSlot {
  id: string;
  type: BlockType;
  cx: number;
  cy: number;
  rotation: number;
}

export interface PatternBlockPuzzle {
  id: string;
  kind: 'pattern-block';
  tier: 'basic' | 'advanced';
  hazard: HazardType;
  badge: string;
  title: string;
  hint: string;
  silhouetteName: string;
  viewBox: string;
  slots: BlockSlot[];
  palette: BlockType[];
  targetCounts: Partial<Record<BlockType, number>>;
}

export type AnyPuzzle =
  | PolygonSortPuzzle
  | WireBenderPuzzle
  | DiagonalLaserPuzzle
  | PatternBlockPuzzle;

export const HAZARD_META: Record<HazardType, { label: string; icon: string; drainText: string }> = {
  water: { label: '수위', icon: '🌊', drainText: '물이 빠져나가는 중!' },
  lava: { label: '용암', icon: '🌋', drainText: '용암이 흘러내리는 중!' },
  bugs: { label: '벌레떼', icon: '🪲', drainText: '벌레가 도망가는 중!' },
};
