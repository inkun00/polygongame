import React, { useCallback, useEffect, useRef, useState } from 'react';
import { sound } from '../game/audio';
import { buildComboPopup, computeComboBonus, type ComboPopupState } from '../game/combo';
import { MetaballFluidRenderer } from '../game/fluidRenderer';
import { applySlopeAndLeveling, relaxCircles, resolveGridColumns } from '../game/physics2d';
import type { DifficultyMode, ShapeItem } from '../game/types';
import { WebGLStagePresenter } from '../game/webglRenderer';
import { ComboHitOverlay } from './ComboHitOverlay';
import { KingSprite } from './KingSprite';
import { MissionChangePopup } from './MissionChangePopup';
import { ShapeSvg } from './ShapeSvg';

export type MineHazardKind = 'rocks' | 'lava' | 'water' | 'bugs';

export interface GridTile {
  id: string;
  shape: ShapeItem;
  theme: 'gold' | 'red' | 'blue' | 'green' | 'purple';
  isTarget: boolean;
  row: number;
  col: number;
  y: number;
  vy: number;
  squash: number;
}

interface HazardBody {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  shade: number;
  rot: number;
  vrot: number;
  escaped: boolean;
}

interface DustParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  r: number;
  color: string;
}

export interface MineMission {
  id: string;
  badge: string;
  title: string;
  hazard: MineHazardKind;
  hazardLabel: string;
  hazardIcon: string;
  bgSrc: string;
  tint: string;
  wrongHint: string;
  filter: (s: ShapeItem) => boolean;
}

const COLS = 7;
const ROWS = 5;
const BOARD_W = 472;
const STAGE_H = 236;
const TILE_GAP = 4;
const TILE_SIZE = Math.floor((BOARD_W - 16 - (COLS - 1) * TILE_GAP) / COLS);
const CELL_STEP = TILE_SIZE + TILE_GAP;
const GRID_LEFT = Math.floor((BOARD_W - (COLS * TILE_SIZE + (COLS - 1) * TILE_GAP)) / 2);
const GRID_TOP = STAGE_H;
const TOTAL_H = STAGE_H + ROWS * TILE_SIZE + (ROWS - 1) * TILE_GAP + 14;

const POLYGON_POOL: Array<{ shape: Omit<ShapeItem, 'id' | 'label'>; theme: GridTile['theme'] }> = [
  { shape: { svgType: 'triangle', isPolygon: true, isRegular: true, sides: 3, color: '#fde047' }, theme: 'gold' },
  { shape: { svgType: 'rect', isPolygon: true, isRegular: false, sides: 4, color: '#60a5fa' }, theme: 'blue' },
  { shape: { svgType: 'regular-pent', isPolygon: true, isRegular: true, sides: 5, color: '#f87171' }, theme: 'red' },
  { shape: { svgType: 'regular-hex', isPolygon: true, isRegular: true, sides: 6, color: '#4ade80' }, theme: 'green' },
  { shape: { svgType: 'regular-oct', isPolygon: true, isRegular: true, sides: 8, color: '#c084fc' }, theme: 'purple' },
  { shape: { svgType: 'curved-rect', isPolygon: false, isRegular: false, sides: 0, color: '#fb7185' }, theme: 'red' },
  { shape: { svgType: 'd-shape', isPolygon: false, isRegular: false, sides: 0, color: '#fbbf24' }, theme: 'gold' },
  { shape: { svgType: 'heart', isPolygon: false, isRegular: false, sides: 0, color: '#f472b6' }, theme: 'purple' },
  { shape: { svgType: 'oval', isPolygon: false, isRegular: false, sides: 0, color: '#38bdf8' }, theme: 'blue' },
  { shape: { svgType: 'irregular-pent', isPolygon: true, isRegular: false, sides: 5, color: '#34d399' }, theme: 'green' },
  { shape: { svgType: 'irregular-hex', isPolygon: true, isRegular: false, sides: 6, color: '#60a5fa' }, theme: 'blue' },
];

interface ShapeTargetRule {
  id: string;
  shapeName: string;
  title: string;
  wrongHint: string;
  filter: (s: ShapeItem) => boolean;
}

const ALL_BASE_RULES: Record<string, ShapeTargetRule> = {
  // Basic side-count & non-polygon rules
  nonpoly: {
    id: 'nonpoly',
    shapeName: '비다각형',
    title: '곡선이 섞인 비다각형 타일을 모두 부수세요!',
    wrongHint: '곡선이 섞인 비다각형만 부수세요!',
    filter: (s) => !s.isPolygon,
  },
  tri: {
    id: 'tri',
    shapeName: '삼각형',
    title: '변이 3개인 삼각형을 모두 부수세요!',
    wrongHint: '변이 3개인 삼각형만 부수세요!',
    filter: (s) => s.sides === 3,
  },
  quad: {
    id: 'quad',
    shapeName: '사각형',
    title: '변이 4개인 사각형을 모두 부수세요!',
    wrongHint: '변이 4개인 사각형만 부수세요!',
    filter: (s) => s.sides === 4,
  },
  pent: {
    id: 'pent',
    shapeName: '오각형',
    title: '변이 5개인 오각형을 모두 부수세요!',
    wrongHint: '변이 5개인 오각형만 부수세요!',
    filter: (s) => s.sides === 5,
  },
  hex: {
    id: 'hex',
    shapeName: '육각형',
    title: '변이 6개인 육각형을 모두 부수세요!',
    wrongHint: '변이 6개인 육각형만 부수세요!',
    filter: (s) => s.sides === 6,
  },
  oct: {
    id: 'oct',
    shapeName: '팔각형',
    title: '변이 8개인 팔각형을 모두 부수세요!',
    wrongHint: '변이 8개인 팔각형만 부수세요!',
    filter: (s) => s.sides === 8,
  },
  regular: {
    id: 'regular',
    shapeName: '정다각형',
    title: '변과 각이 모두 같은 정다각형을 부수세요!',
    wrongHint: '변과 각이 모두 같은 정다각형만 부수세요!',
    filter: (s) => s.isRegular,
  },
  irregular: {
    id: 'irregular',
    shapeName: '정다각형 아닌 다각형',
    title: '정다각형이 아닌 다각형을 모두 부수세요!',
    wrongHint: '변이나 각이 서로 다른 다각형만 부수세요!',
    filter: (s) => s.isPolygon && !s.isRegular,
  },

  // Diagonal-count rules (대각선 문제)
  diag0: {
    id: 'diag0',
    shapeName: '대각선 0개 (삼각형)',
    title: '대각선을 하나도 그을 수 없는(0개) 도형을 부수세요!',
    wrongHint: '대각선이 0개인 도형은 삼각형이에요!',
    filter: (s) => s.sides === 3,
  },
  diag2: {
    id: 'diag2',
    shapeName: '대각선 2개 (사각형)',
    title: '대각선이 모두 2개인 도형을 부수세요!',
    wrongHint: '대각선이 2개인 도형은 사각형이에요!',
    filter: (s) => s.sides === 4,
  },
  diag5: {
    id: 'diag5',
    shapeName: '대각선 5개 (오각형)',
    title: '대각선이 모두 5개인 도형을 부수세요!',
    wrongHint: '대각선이 5개인 도형은 오각형이에요!',
    filter: (s) => s.sides === 5,
  },
  diag9: {
    id: 'diag9',
    shapeName: '대각선 9개 (육각형)',
    title: '대각선이 모두 9개인 도형을 부수세요!',
    wrongHint: '대각선이 9개인 도형은 육각형이에요!',
    filter: (s) => s.sides === 6,
  },
  diag20: {
    id: 'diag20',
    shapeName: '대각선 20개 (팔각형)',
    title: '대각선이 모두 20개인 도형을 부수세요!',
    wrongHint: '대각선이 20개인 도형은 팔각형이에요!',
    filter: (s) => s.sides === 8,
  },
  vdiag1: {
    id: 'vdiag1',
    shapeName: '한 꼭짓점 대각선 1개',
    title: '한 꼭짓점에서 그을 수 있는 대각선이 1개인 도형은?',
    wrongHint: '한 꼭짓점에서 대각선이 1개인 도형은 사각형(4-3=1)이에요!',
    filter: (s) => s.sides === 4,
  },
  vdiag2: {
    id: 'vdiag2',
    shapeName: '한 꼭짓점 대각선 2개',
    title: '한 꼭짓점에서 그을 수 있는 대각선이 2개인 도형은?',
    wrongHint: '한 꼭짓점에서 대각선이 2개인 도형은 오각형(5-3=2)이에요!',
    filter: (s) => s.sides === 5,
  },
  vdiag3: {
    id: 'vdiag3',
    shapeName: '한 꼭짓점 대각선 3개',
    title: '한 꼭짓점에서 그을 수 있는 대각선이 3개인 도형은?',
    wrongHint: '한 꼭짓점에서 대각선이 3개인 도형은 육각형(6-3=3)이에요!',
    filter: (s) => s.sides === 6,
  },

  // Angle rules (각도 문제)
  angle90: {
    id: 'angle90',
    shapeName: '한 각이 90°인 도형',
    title: '한 각이 90°(직각)인 도형을 모두 부수세요!',
    wrongHint: '네 각이 모두 직각(90°)인 직사각형을 찾으세요!',
    filter: (s) => s.svgType === 'rect',
  },
  angle60: {
    id: 'angle60',
    shapeName: '한 각이 60°인 정다각형',
    title: '한 각의 크기가 60°인 정다각형을 부수세요!',
    wrongHint: '한 각이 60°인 정다각형은 정삼각형이에요!',
    filter: (s) => s.svgType === 'triangle',
  },
  angle108: {
    id: 'angle108',
    shapeName: '한 각이 108°인 정다각형',
    title: '한 각의 크기가 108°인 정다각형을 부수세요!',
    wrongHint: '한 각이 108°(540°÷5)인 정다각형은 정오각형이에요!',
    filter: (s) => s.svgType === 'regular-pent',
  },
  angle120: {
    id: 'angle120',
    shapeName: '한 각이 120°인 정다각형',
    title: '한 각의 크기가 120°인 정다각형을 부수세요!',
    wrongHint: '한 각이 120°(720°÷6)인 정다각형은 정육각형이에요!',
    filter: (s) => s.svgType === 'regular-hex',
  },
  angle135: {
    id: 'angle135',
    shapeName: '한 각이 135°인 정다각형',
    title: '한 각의 크기가 135°인 정다각형을 부수세요!',
    wrongHint: '한 각이 135°(1080°÷8)인 정다각형은 정팔각형이에요!',
    filter: (s) => s.svgType === 'regular-oct',
  },
  sum180: {
    id: 'sum180',
    shapeName: '각의 합 180°',
    title: '모든 각의 합이 180°인 다각형을 부수세요!',
    wrongHint: '세 각의 합이 180°인 다각형은 삼각형이에요!',
    filter: (s) => s.sides === 3,
  },
  sum360: {
    id: 'sum360',
    shapeName: '각의 합 360°',
    title: '모든 각의 합이 360°인 다각형을 부수세요!',
    wrongHint: '네 각의 합이 360°인 다각형은 사각형이에요!',
    filter: (s) => s.sides === 4,
  },
};

// Stage-escalating rule decks: basic -> diagonals & 90° -> interior angles & 1-vertex diagonals -> full advanced mix!
const STAGE_RULE_ORDERS: string[][] = [
  ['nonpoly', 'tri', 'quad', 'pent', 'hex', 'oct'],
  ['diag2', 'angle90', 'diag0', 'pent', 'hex', 'nonpoly', 'oct'],
  ['diag5', 'angle60', 'vdiag1', 'angle108', 'diag9', 'nonpoly', 'regular'],
  ['angle120', 'vdiag2', 'sum360', 'diag2', 'angle135', 'irregular', 'nonpoly'],
  ['angle108', 'vdiag3', 'diag9', 'angle90', 'sum180', 'diag20', 'regular', 'nonpoly'],
  ['diag5', 'angle120', 'vdiag1', 'angle135', 'diag0', 'vdiag2', 'angle90', 'irregular', 'nonpoly'],
];

/**
 * How many matching tiles to clear before switching to a new question on this stage:
 * - Stage 1~2 (idx 0..1): Infinity -> clear ALL matching tiles of the current shape before switching!
 * - Stage 3~4 (idx 2..3): switch every 3 tiles cleared!
 * - Stage 5~6 (idx 4..5): switch every 2 tiles cleared!
 * - Stage 7+  (idx 6+):   switch every 1 tile cleared!
 */
function getRuleSwitchQuota(stageIdx: number): number {
  if (stageIdx <= 1) return Infinity;
  if (stageIdx <= 3) return 3;
  if (stageIdx <= 5) return 2;
  return 1;
}

function getStageRuleQueue(stageIdx: number): ShapeTargetRule[] {
  const order = STAGE_RULE_ORDERS[stageIdx % STAGE_RULE_ORDERS.length];
  return order.map((id) => ALL_BASE_RULES[id]);
}

function findNextRuleForGrid(
  grid: (GridTile | null)[][],
  stageIdx: number,
  currentRuleId?: string
): ShapeTargetRule | null {
  const queue = getStageRuleQueue(stageIdx);
  const flat = grid.flat().filter((t): t is GridTile => Boolean(t));
  if (flat.length === 0) return null;

  // Prefer the next rule in this stage's order that matches at least 1 remaining tile
  const startIdx = currentRuleId ? queue.findIndex((r) => r.id === currentRuleId) + 1 : 0;
  for (let offset = 0; offset < queue.length; offset++) {
    const rule = queue[(Math.max(0, startIdx) + offset) % queue.length];
    if (flat.some((t) => rule.filter(t.shape))) {
      return rule;
    }
  }
  // Exhaustive fallback across all base shape partitions
  for (const rule of Object.values(ALL_BASE_RULES)) {
    if (flat.some((t) => rule.filter(t.shape))) {
      return rule;
    }
  }
  return null;
}

function applyRuleToGrid(grid: (GridTile | null)[][], rule: ShapeTargetRule): (GridTile | null)[][] {
  return grid.map((row) =>
    row.map((cell) => (cell ? { ...cell, isTarget: rule.filter(cell.shape) } : null))
  );
}

export const MINE_MISSIONS: MineMission[] = [
  {
    id: 'm-nonpoly',
    badge: 'STAGE 1/5 · 광산',
    title: '곡선이 섞인 비다각형 타일을 부수세요!',
    hazard: 'rocks',
    hazardLabel: '돌무더기',
    hazardIcon: '🪨',
    bgSrc: '/assets/mine-bg.webp',
    tint: 'rgba(0, 0, 0, 0.08)',
    wrongHint: '곡선이 섞인 비다각형만 부수세요!',
    filter: (s) => !s.isPolygon,
  },
  {
    id: 'm-tri',
    badge: 'STAGE 2/5 · 용암',
    title: '변이 3개인 삼각형을 부숴 용암을 빼내세요!',
    hazard: 'lava',
    hazardLabel: '용암',
    hazardIcon: '🌋',
    bgSrc: '/assets/mine-bg.webp',
    tint: 'rgba(185, 28, 28, 0.36)',
    wrongHint: '변이 3개인 삼각형만 부수세요!',
    filter: (s) => s.sides === 3,
  },
  {
    id: 'm-quad',
    badge: 'STAGE 3/5 · 홍수',
    title: '변이 4개인 사각형으로 수문을 여세요!',
    hazard: 'water',
    hazardLabel: '홍수',
    hazardIcon: '🌊',
    bgSrc: '/assets/castle-bg.webp',
    tint: 'rgba(14, 116, 144, 0.28)',
    wrongHint: '변이 4개인 사각형만 부수세요!',
    filter: (s) => s.sides === 4,
  },
  {
    id: 'm-pent',
    badge: 'STAGE 4/5 · 벌레',
    title: '변이 5개인 오각형을 깨 벌레떼를 쫓으세요!',
    hazard: 'bugs',
    hazardLabel: '벌레',
    hazardIcon: '🪲',
    bgSrc: '/assets/castle-bg.webp',
    tint: 'rgba(20, 83, 45, 0.38)',
    wrongHint: '변이 5개인 오각형만 부수세요!',
    filter: (s) => s.sides === 5,
  },
  {
    id: 'm-regular',
    badge: 'STAGE 5/5 · 최종',
    title: '최종! 정다각형 타일을 모두 부숴 탈출하세요!',
    hazard: 'lava',
    hazardLabel: '용암',
    hazardIcon: '🌋',
    bgSrc: '/assets/mine-bg.webp',
    tint: 'rgba(185, 28, 28, 0.42)',
    wrongHint: '변과 각이 모두 같은 정다각형만 부수세요!',
    filter: (s) => s.isRegular,
  },
];

let uid = 0;

function generateGrid(mission: MineMission): (GridTile | null)[][] {
  const grid: (GridTile | null)[][] = [];
  let targetCount = 0;

  for (let r = 0; r < ROWS; r++) {
    const row: (GridTile | null)[] = [];
    for (let c = 0; c < COLS; c++) {
      const pick = POLYGON_POOL[Math.floor(Math.random() * POLYGON_POOL.length)];
      const shape: ShapeItem = {
        ...pick.shape,
        id: `t-${++uid}`,
        label: '',
      };
      const isTarget = mission.filter(shape);
      if (isTarget) targetCount++;
      row.push({
        id: shape.id,
        shape,
        theme: pick.theme,
        isTarget,
        row: r,
        col: c,
        y: r * CELL_STEP,
        vy: 0,
        squash: 0,
      });
    }
    grid.push(row);
  }

  // Guarantee at least 7 clearable target tiles spread cleanly across the board
  if (targetCount < 7) {
    const validTemplates = POLYGON_POOL.filter((p) => mission.filter({ ...p.shape, id: '', label: '' }));
    let safety = 0;
    while (targetCount < 8 && safety < 80 && validTemplates.length > 0) {
      safety++;
      const r = Math.floor(Math.random() * ROWS);
      const c = Math.floor(Math.random() * COLS);
      const cur = grid[r][c];
      if (cur && !cur.isTarget) {
        const pick = validTemplates[Math.floor(Math.random() * validTemplates.length)];
        grid[r][c] = {
          id: `t-${++uid}`,
          shape: { ...pick.shape, id: `t-${uid}`, label: '' },
          theme: pick.theme,
          isTarget: true,
          row: r,
          col: c,
          y: r * CELL_STEP,
          vy: 0,
          squash: 0,
        };
        targetCount++;
      }
    }
  }
  return grid;
}

function collapseGridColumns(grid: (GridTile | null)[][]): (GridTile | null)[][] {
  const next: (GridTile | null)[][] = Array.from({ length: ROWS }, () =>
    Array.from({ length: COLS }, () => null)
  );

  for (let c = 0; c < COLS; c++) {
    let writeRow = ROWS - 1;
    for (let r = ROWS - 1; r >= 0; r--) {
      const tile = grid[r][c];
      if (tile) {
        next[writeRow][c] = {
          ...tile,
          row: writeRow,
          col: c,
          vy: tile.row !== writeRow ? Math.max(tile.vy, 60) : tile.vy,
        };
        writeRow--;
      }
    }
  }
  return next;
}

function createInitialBodies(): HazardBody[] {
  const list: HazardBody[] = [];
  for (let i = 0; i < 110; i++) {
    const t = Math.random();
    const x = 198 + t * (BOARD_W - 208);
    const maxHeight = Math.pow(t, 0.72) * 158 + 16;
    const y = STAGE_H - 12 - Math.random() * maxHeight;
    list.push({
      x,
      y,
      vx: (Math.random() - 0.5) * 18,
      vy: 0,
      r: 10.5 + Math.random() * 5.2,
      shade: 0.74 + Math.random() * 0.4,
      rot: Math.random() * Math.PI * 2,
      vrot: (Math.random() - 0.5) * 1.6,
      escaped: false,
    });
  }
  return list;
}

interface RoyalMineBoardProps {
  mode: DifficultyMode;
  missionIndex: number;
  blastTrigger: number;
  onTargetCleared: (remainingTargets: number, clearedTotal: number) => void;
  onMissionComplete: () => void;
  onMistake: (msg: string) => void;
  onKingCrushed: () => void;
  paused: boolean;
  victory: boolean;
}

export const RoyalMineBoard: React.FC<RoyalMineBoardProps> = ({
  mode,
  missionIndex,
  blastTrigger,
  onTargetCleared,
  onMissionComplete,
  onMistake,
  onKingCrushed,
  paused,
  victory,
}) => {
  const mission = MINE_MISSIONS[missionIndex % MINE_MISSIONS.length];
  const initialRule = getStageRuleQueue(missionIndex)[0];
  const [activeRule, setActiveRule] = useState<ShapeTargetRule>(initialRule);
  const [grid, setGrid] = useState<(GridTile | null)[][]>(() => generateGrid({ ...mission, filter: initialRule.filter }));
  const [wrongTileId, setWrongTileId] = useState<string | null>(null);
  const [drillPct, setDrillPct] = useState(0);
  const [bodiesLeft, setBodiesLeft] = useState(110);
  const [showGuide, setShowGuide] = useState(true);
  const [missionPopupOpen, setMissionPopupOpen] = useState(false);
  const [comboPopup, setComboPopup] = useState<ComboPopupState | null>(null);
  const missionPopupRef = useRef(false);
  const prevMissionIdxRef = useRef(missionIndex);
  const clearedInCurrentRuleRef = useRef(0);
  const activeRuleRef = useRef<ShapeTargetRule>(initialRule);
  const streakRef = useRef(0);
  const comboIdRef = useRef(0);
  const comboTimerRef = useRef<number | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const kingElRef = useRef<HTMLDivElement | null>(null);
  const wallElRef = useRef<HTMLDivElement | null>(null);
  const wallXRef = useRef(268);
  const lavaWallDangerRef = useRef(false);
  const [wallDanger, setWallDanger] = useState(false);
  const kingPhysRef = useRef({
    x: 130,
    y: STAGE_H - 6, // feet Y in stage coordinates
    vx: 0,
    vy: 0,
    angle: 0,
    vAngle: 0,
    squash: 0,
  });
  const tileElsRef = useRef<Map<string, HTMLButtonElement>>(new Map());
  const bodiesRef = useRef<HazardBody[] | null>(null);
  if (bodiesRef.current === null) {
    bodiesRef.current = createInitialBodies();
  }
  const dustRef = useRef<DustParticle[]>([]);
  const gridRef = useRef<(GridTile | null)[][]>(grid);
  const missionRef = useRef<MineMission>(mission);
  const drillRef = useRef(0);
  const lastBlastRef = useRef(0);
  const shakeRef = useRef(0);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const clearedTotalRef = useRef(0);
  const missionDoneRef = useRef(false);
  const crushedRef = useRef(false);
  const initializedRef = useRef(false);
  const missionCompleteTimerRef = useRef<number | null>(null);
  const wrongTimerRef = useRef<number | null>(null);

  useEffect(() => {
    gridRef.current = grid;
  }, [grid]);

  useEffect(() => {
    return () => {
      if (missionCompleteTimerRef.current) window.clearTimeout(missionCompleteTimerRef.current);
      if (wrongTimerRef.current) window.clearTimeout(wrongTimerRef.current);
      if (comboTimerRef.current) window.clearTimeout(comboTimerRef.current);
    };
  }, []);

  useEffect(() => {
    missionRef.current = mission;
    if (!initializedRef.current) {
      initializedRef.current = true;
      return;
    }
    if (missionCompleteTimerRef.current) {
      window.clearTimeout(missionCompleteTimerRef.current);
      missionCompleteTimerRef.current = null;
    }
    missionDoneRef.current = false;
    crushedRef.current = false;
    clearedInCurrentRuleRef.current = 0;
    tileElsRef.current.clear();
    const firstRule = getStageRuleQueue(missionIndex)[0];
    activeRuleRef.current = firstRule;
    setActiveRule(firstRule);
    const fresh = generateGrid({ ...mission, filter: firstRule.filter });
    setGrid(fresh);
    gridRef.current = fresh;
    bodiesRef.current = createInitialBodies();
    dustRef.current = [];
    wallXRef.current = 268;
    if (wallElRef.current) {
      wallElRef.current.style.transform = 'translate3d(268px, 0, 0)';
    }
    lavaWallDangerRef.current = false;
    setWallDanger(false);
    drillRef.current = Math.max(0, drillRef.current - 50);
    setDrillPct(drillRef.current);
    if (missionIndex !== prevMissionIdxRef.current) {
      prevMissionIdxRef.current = missionIndex;
      missionPopupRef.current = true;
      setMissionPopupOpen(true);
    }
  }, [missionIndex, mission]);

  // After clearing tiles (click or TNT): switch to the next remaining shape type WITHOUT resetting the board;
  // only advance to the next stage when EVERY tile on the board has been cleared!
  const evaluateBoardProgress = useCallback(
    (collapsed: (GridTile | null)[][], delayStageFinish = false) => {
      const totalLeft = collapsed.flat().filter(Boolean).length;
      if (totalLeft === 0) {
        gridRef.current = collapsed;
        setGrid(collapsed);
        onTargetCleared(0, clearedTotalRef.current);
        if (!missionDoneRef.current) {
          missionDoneRef.current = true;
          if (delayStageFinish) {
            missionCompleteTimerRef.current = window.setTimeout(() => {
              onMissionComplete();
            }, 380);
          } else {
            onMissionComplete();
          }
        }
        return;
      }

      const remTargets = collapsed.flat().filter((t): t is GridTile => Boolean(t && t.isTarget)).length;
      clearedInCurrentRuleRef.current += 1;
      const switchQuota = getRuleSwitchQuota(prevMissionIdxRef.current);
      const shouldSwitchEarly = remTargets > 0 && clearedInCurrentRuleRef.current >= switchQuota;

      if (remTargets > 0 && !shouldSwitchEarly) {
        gridRef.current = collapsed;
        setGrid(collapsed);
        onTargetCleared(remTargets, clearedTotalRef.current);
        return;
      }

      // Switch to a fresh question rule (either current shape type is 100% cleared,
      // OR on higher stages the rapid-switch quota was reached!)
      const nextRule = findNextRuleForGrid(collapsed, prevMissionIdxRef.current, activeRuleRef.current.id);
      if (nextRule && (nextRule.id !== activeRuleRef.current.id || remTargets === 0)) {
        clearedInCurrentRuleRef.current = 0;
        sound.playRescue(2);
        const retagged = applyRuleToGrid(collapsed, nextRule);
        activeRuleRef.current = nextRule;
        setActiveRule(nextRule);
        gridRef.current = retagged;
        setGrid(retagged);
        const nextRem = retagged.flat().filter((t): t is GridTile => Boolean(t && t.isTarget)).length;
        onTargetCleared(nextRem, clearedTotalRef.current);
        missionPopupRef.current = true;
        setMissionPopupOpen(true);
      } else {
        gridRef.current = collapsed;
        setGrid(collapsed);
        onTargetCleared(remTargets, clearedTotalRef.current);
      }
    },
    [onMissionComplete, onTargetCleared]
  );

  const spawnDust = useCallback((cx: number, cy: number, color = '#9ca3af', count = 12) => {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 60 + Math.random() * 190;
      dustRef.current.push({
        x: cx,
        y: cy,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd - 70,
        life: 0,
        maxLife: 0.35 + Math.random() * 0.4,
        r: 2.5 + Math.random() * 5,
        color,
      });
    }
  }, []);

  // TNT Row Blast: compute next state & side-effects strictly outside React state updaters
  useEffect(() => {
    if (blastTrigger <= lastBlastRef.current) return;
    lastBlastRef.current = blastTrigger;
    if (missionDoneRef.current) return;

    sound.playRescue(3);
    shakeRef.current = 0.85;
    drillRef.current = Math.max(0, drillRef.current - 34);
    setDrillPct(drillRef.current);

    const working = gridRef.current.map((row) => row.map((cell) => (cell ? { ...cell } : null)));
    let rowsBlasted = 0;
    let blastedCount = 0;
    for (let r = ROWS - 1; r >= 0 && rowsBlasted < 2; r--) {
      if (working[r].some(Boolean)) {
        for (let c = 0; c < COLS; c++) {
          const t = working[r][c];
          if (t) {
            spawnDust(GRID_LEFT + c * CELL_STEP + TILE_SIZE / 2, GRID_TOP + t.y + TILE_SIZE / 2, '#fde047', 10);
            working[r][c] = null;
            blastedCount++;
          }
        }
        rowsBlasted++;
      }
    }

    const collapsed = collapseGridColumns(working);

    if (blastedCount > 0) {
      clearedTotalRef.current += blastedCount;
    }

    for (const b of bodiesRef.current ?? []) {
      b.vy += 45 + Math.random() * 55;
      b.vx += (Math.random() - 0.5) * 90;
    }

    // King does a crisp lively hop when TNT detonates!
    const kp = kingPhysRef.current;
    kp.vy = Math.min(kp.vy, -175);
    kp.vx -= 25;
    kp.vAngle += 1.6;
    kp.squash = -0.12;

    evaluateBoardProgress(collapsed, true);
  }, [blastTrigger, spawnDust, evaluateBoardProgress]);

  // Unified 60fps WebGL Physics Loop (Tile Gravity + 4 Distinct Hazard Physics Renderers)
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = window.devicePixelRatio || 1;
    const webgl = new WebGLStagePresenter(canvas, BOARD_W, TOTAL_H, 'mine', dpr);
    const ctx = webgl.drawCtx;

    let rafId = 0;
    let last = performance.now();
    let countTick = 0;
    let sparkTick = 0;
    let drillUiAccum = 0;
    let hazardSpawnTick = 0;
    const fluid = new MetaballFluidRenderer(BOARD_W, TOTAL_H);

    const getColumnFloorY = (col: number): number => {
      if (col < 0 || col >= COLS) return TOTAL_H;
      for (let r = 0; r < ROWS; r++) {
        const tile = gridRef.current[r]?.[col];
        if (tile) return GRID_TOP + tile.y;
      }
      return TOTAL_H - 10;
    };

    const drawHazardBody = (b: HazardBody, kind: MineHazardKind, now: number) => {
      ctx.save();
      ctx.translate(b.x, b.y);

      if (kind === 'rocks') {
        ctx.rotate(b.rot);
        const grad = ctx.createRadialGradient(-b.r * 0.3, -b.r * 0.32, b.r * 0.15, 0, 0, b.r * 1.15);
        const hi = Math.round(118 * b.shade);
        const mid = Math.round(74 * b.shade);
        const dark = Math.round(36 * b.shade);
        grad.addColorStop(0, `rgb(${hi}, ${hi - 4}, ${hi - 8})`);
        grad.addColorStop(0.65, `rgb(${mid}, ${mid - 3}, ${mid - 5})`);
        grad.addColorStop(1, `rgb(${dark}, ${dark - 2}, ${dark - 2})`);
        ctx.fillStyle = grad;
        ctx.beginPath();
        for (let k = 0; k < 7; k++) {
          const ang = (k / 7) * Math.PI * 2;
          const rad = b.r * (k % 2 === 0 ? 1.02 : 0.9);
          if (k === 0) ctx.moveTo(Math.cos(ang) * rad, Math.sin(ang) * rad);
          else ctx.lineTo(Math.cos(ang) * rad, Math.sin(ang) * rad);
        }
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = 'rgba(18, 16, 16, 0.72)';
        ctx.lineWidth = 1.4;
        ctx.stroke();
      } else if (kind === 'lava') {
        const grad = ctx.createRadialGradient(-b.r * 0.25, -b.r * 0.3, b.r * 0.1, 0, 0, b.r * 1.15);
        grad.addColorStop(0, '#fef08a');
        grad.addColorStop(0.45, '#f97316');
        grad.addColorStop(1, '#991b1b');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(0, 0, b.r * 1.02, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = 'rgba(69, 10, 10, 0.65)';
        ctx.lineWidth = 1.2;
        ctx.stroke();
      } else if (kind === 'water') {
        const grad = ctx.createRadialGradient(-b.r * 0.3, -b.r * 0.32, b.r * 0.12, 0, 0, b.r * 1.1);
        grad.addColorStop(0, 'rgba(224, 242, 254, 0.95)');
        grad.addColorStop(0.4, 'rgba(56, 189, 248, 0.88)');
        grad.addColorStop(1, 'rgba(3, 105, 161, 0.92)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(0, 0, b.r * 1.02, 0, Math.PI * 2);
        ctx.fill();
        // Glossy specular water drop highlight
        ctx.fillStyle = 'rgba(255,255,255,0.65)';
        ctx.beginPath();
        ctx.arc(-b.r * 0.32, -b.r * 0.32, b.r * 0.26, 0, Math.PI * 2);
        ctx.fill();
      } else {
        // Scurrying beetle swarm
        const wiggle = Math.sin(now * 0.015 + b.rot) * 0.18;
        ctx.rotate(wiggle);
        ctx.fillStyle = '#14532d';
        ctx.strokeStyle = '#bef264';
        ctx.lineWidth = 1.3;
        ctx.beginPath();
        ctx.ellipse(0, 0, b.r * 0.96, b.r * 0.72, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        // Red eyes
        ctx.fillStyle = '#ef4444';
        ctx.beginPath();
        ctx.arc(b.r * 0.52, -b.r * 0.22, 1.8, 0, Math.PI * 2);
        ctx.arc(b.r * 0.52, b.r * 0.22, 1.8, 0, Math.PI * 2);
        ctx.fill();
        // Tiny legs
        ctx.strokeStyle = '#a3e635';
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        ctx.moveTo(-4, -b.r * 0.72);
        ctx.lineTo(-6, -b.r * 1.05);
        ctx.moveTo(2, -b.r * 0.72);
        ctx.lineTo(4, -b.r * 1.05);
        ctx.moveTo(-4, b.r * 0.72);
        ctx.lineTo(-6, b.r * 1.05);
        ctx.moveTo(2, b.r * 0.72);
        ctx.lineTo(4, b.r * 1.05);
        ctx.stroke();
      }
      ctx.restore();
    };

    const frame = (now: number) => {
      const dt = Math.min((now - last) / 1000, 0.035);
      last = now;
      const curHazard = missionRef.current.hazard;

      if (containerRef.current) {
        if (shakeRef.current > 0) {
          shakeRef.current = Math.max(0, shakeRef.current - 2.2 * dt);
          const s = shakeRef.current * shakeRef.current;
          containerRef.current.style.transform = `translate(${(8 * s * Math.sin(now * 0.05)).toFixed(1)}px, ${(6 * s * Math.cos(now * 0.06)).toFixed(1)}px)`;
        } else {
          containerRef.current.style.transform = '';
        }
      }

      // === 1. REAL GRAVITY + BOUNCE PHYSICS FOR EVERY POLYGON TILE ===
      if (paused || missionPopupRef.current) {
        rafId = requestAnimationFrame(frame);
        return;
      }
      const tileGravity = 2300;
      const gGrid = gridRef.current;
      for (let r = 0; r < ROWS; r++) {
        for (let c = 0; c < COLS; c++) {
          const tile = gGrid[r]?.[c];
          if (!tile) continue;
          const targetY = tile.row * CELL_STEP;
          if (tile.y < targetY || tile.vy !== 0) {
            tile.vy += tileGravity * dt;
            tile.y += tile.vy * dt;
            if (tile.y >= targetY) {
              tile.y = targetY;
              if (tile.vy > 180) {
                tile.vy = -tile.vy * 0.22;
                tile.squash = 0.14;
                dustRef.current.push({
                  x: GRID_LEFT + c * CELL_STEP + TILE_SIZE / 2 + (Math.random() - 0.5) * 20,
                  y: GRID_TOP + tile.y + TILE_SIZE - 2,
                  vx: (Math.random() - 0.5) * 70,
                  vy: -30 - Math.random() * 40,
                  life: 0,
                  maxLife: 0.25,
                  r: 3 + Math.random() * 3,
                  color: 'rgba(255,255,255,0.55)',
                });
              } else {
                tile.vy = 0;
              }
            }
          }
          if (tile.squash > 0) tile.squash = Math.max(0, tile.squash - dt * 1.1);

          const el = tileElsRef.current.get(tile.id);
          if (el) {
            const sy = 1 - tile.squash;
            const sx = 1 + tile.squash * 0.65;
            el.style.transform = `translate3d(0, ${tile.y.toFixed(1)}px, 0) scale(${sx.toFixed(3)}, ${sy.toFixed(3)})`;
          }
        }
      }

      // === 2. ADVANCE DRILL WALL ===
      if (!paused && !victory && !missionDoneRef.current && mode !== 'practice') {
        const speed = mode === 'advanced' ? 2.3 : 1.65;
        drillRef.current = Math.min(100, drillRef.current + speed * dt);
        drillUiAccum += dt;
        if (drillUiAccum >= 0.05) {
          drillUiAccum = 0;
          setDrillPct(drillRef.current);
        }
        if (drillRef.current >= 100 && !crushedRef.current) {
          crushedRef.current = true;
          onKingCrushed();
        }
      }
      const drillWallRightX = 78 + (drillRef.current / 100) * 145;

      // === 2.4 MOVABLE CONTAINMENT BARRIER WALL (pushes LEFT as hazard volume grows on ALL mine missions!) ===
      const bodies = bodiesRef.current ?? [];
      const aliveCount = bodies.reduce((acc, b) => acc + (b.escaped ? 0 : 1), 0);
      const hasBarrierWall = true;
      if (hasBarrierWall) {
        const targetWallX = Math.max(
          drillWallRightX + 60,
          Math.min(278, 274 - Math.max(0, aliveCount - 108) * 0.85 - (drillRef.current / 100) * 14)
        );
        wallXRef.current += (targetWallX - wallXRef.current) * Math.min(1, dt * 6.5);
        if (wallElRef.current) {
          wallElRef.current.style.transform = `translate3d(${wallXRef.current.toFixed(1)}px, 0, 0)`;
        }
        const nearPinch = wallXRef.current <= drillWallRightX + 118;
        if (nearPinch !== lavaWallDangerRef.current) {
          lavaWallDangerRef.current = nearPinch;
          setWallDanger(nearPinch);
        }
        // King DIES if rocks/lava squeeze the barrier wall against the left drill wall!
        if (!paused && !victory && !missionDoneRef.current && !crushedRef.current) {
          if (wallXRef.current <= drillWallRightX + 88 && mode !== 'practice') {
            crushedRef.current = true;
            sound.playDefeat();
            onKingCrushed();
          }
        }
      }

      // === 2.5 REAL-TIME 2D PHYSICS FOR THE KING (grounded spring bounce, drill push, wall push) ===
      const kp = kingPhysRef.current;
      const kingG = 1150;
      const kingFloorY = STAGE_H; // Boots rest solidly on the tunnel edge

      // Gravity + integration
      kp.vy += kingG * dt;
      kp.x += kp.vx * dt;
      kp.y += kp.vy * dt;

      // Clamp max hop height so the bust stays grounded while the hop is visibly lively
      if (kp.y < STAGE_H - 22) {
        kp.y = STAGE_H - 22;
        if (kp.vy < 0) kp.vy = 0;
      }

      // Landing collision with bounce & squash/stretch
      if (kp.y >= kingFloorY) {
        kp.y = kingFloorY;
        if (kp.vy > 110) {
          kp.vy = -kp.vy * 0.28;
          kp.squash = Math.min(0.16, kp.vy / -650);
          dustRef.current.push({
            x: kp.x + (Math.random() - 0.5) * 24,
            y: STAGE_H - 4,
            vx: (Math.random() - 0.5) * 60,
            vy: -35 - Math.random() * 35,
            life: 0,
            maxLife: 0.28,
            r: 3.5 + Math.random() * 3,
            color: 'rgba(226,232,240,0.6)',
          });
        } else {
          kp.vy = 0;
        }
        kp.vx *= 0.86;
      } else {
        kp.vx *= 0.96;
      }

      // Physical push from the spinning Drill Wall on the left, + gentle spring return when drill retreats!
      const minKingX = drillWallRightX + 58;
      if (kp.x < minKingX) {
        kp.x = minKingX;
        kp.vx = Math.max(kp.vx, 85);
        kp.vy = Math.min(kp.vy, -75);
        kp.vAngle += 1.2;
      } else if (kp.x > minKingX + 4) {
        kp.vx += (minKingX - kp.x) * 4.2 * dt;
      }
      // Keep King right against the left face of the barrier wall when pushing rocks/lava, else clear of right hazard mound
      if (hasBarrierWall) {
        const pushTargetX = wallXRef.current - 58;
        kp.x += (pushTargetX - kp.x) * Math.min(1, dt * 10);
        if (kp.x < minKingX) kp.x = minKingX;
      } else {
        const maxKingX = 216;
        if (kp.x > maxKingX) {
          kp.x = maxKingX;
          kp.vx = -Math.abs(kp.vx) * 0.3;
        }
      }

      // Smooth spring-damped panic tilt (keep upright/determined lean when pushing wall)
      const targetAngle = hasBarrierWall
        ? Math.sin(now * 0.01) * 1.4
        : Math.max(-10, Math.min(10, kp.vx * 0.06 + Math.sin(now * 0.008) * 3));
      kp.vAngle += (targetAngle - kp.angle) * 22 * dt;
      kp.vAngle *= 0.84;
      kp.angle += kp.vAngle * dt;
      kp.squash *= 0.86;

      if (kingElRef.current) {
        const sx = 1 + kp.squash * 0.55;
        const sy = 1 - kp.squash;
        kingElRef.current.style.transform = `translate3d(${(kp.x - 63).toFixed(1)}px, ${(kp.y - 134).toFixed(1)}px, 0) rotate(${kp.angle.toFixed(1)}deg) scale(${sx.toFixed(3)}, ${sy.toFixed(3)})`;
      }

      // Ambient sparks/embers/bubbles/dust per hazard
      sparkTick += dt;
      if (sparkTick > 0.09 && !victory) {
        sparkTick = 0;
        const pColor =
          curHazard === 'lava'
            ? '#fef08a'
            : curHazard === 'water'
              ? '#bae6fd'
              : curHazard === 'bugs'
                ? '#bef264'
                : '#d6d3d1';
        for (let i = 0; i < 4; i++) {
          dustRef.current.push({
            x: drillWallRightX - 2,
            y: 48 + i * 44 + (Math.random() - 0.5) * 14,
            vx: 40 + Math.random() * 85,
            vy: -40 + Math.random() * 80,
            life: 0,
            maxLife: 0.28 + Math.random() * 0.25,
            r: 2 + Math.random() * 3.5,
            color: pColor,
          });
        }
      }

      // Escalating hazard spawning across Stages 1..5: faster pour on higher stages!
      if (!paused && !victory && !missionDoneRef.current) {
        hazardSpawnTick += dt;
        const stageFactor = 1 + prevMissionIdxRef.current * 0.16;
        const baseInterval = mode === 'advanced' ? 0.95 : mode === 'basic' ? 1.45 : 3.2;
        const spawnInterval = Math.max(0.55, baseInterval / stageFactor);
        const cap = mode === 'practice' ? 115 : 165;
        const activeBodies = bodiesRef.current ?? [];
        if (hazardSpawnTick >= spawnInterval && activeBodies.filter((b) => !b.escaped).length < cap) {
          hazardSpawnTick = 0;
          const batch = mode === 'advanced' ? 3 : 2;
          for (let i = 0; i < batch; i++) {
            activeBodies.push({
              x: 245 + Math.random() * (BOARD_W - 265),
              y: -8 - Math.random() * 18,
              vx: -20 - Math.random() * 35,
              vy: 90 + Math.random() * 40,
              r: 10.5 + Math.random() * 5,
              shade: 0.72 + Math.random() * 0.42,
              rot: Math.random() * Math.PI * 2,
              vrot: (Math.random() - 0.5) * 2.4,
              escaped: false,
            });
          }
        }
      }

      // === 3. PHYSICS FOR ROCKS / LAVA / WATER / BUGS ===
      const g = curHazard === 'water' ? 520 : curHazard === 'bugs' ? 580 : 650;
      const restitution = curHazard === 'water' ? 0.2 : 0.14;
      // As particle volume grows, the pile expands visibly leftward toward the King!
      const volumeSpread = Math.max(0, aliveCount - 90) * 0.65;
      const kingBlockX = hasBarrierWall
        ? wallXRef.current + 24
        : Math.max(176, 268 - (drillRef.current / 100) * 42 - volumeSpread);

      // Inter-particle slope rolling (solids) / hydrostatic leveling (fluids)
      const slopeStrength =
        curHazard === 'water' ? 240 : curHazard === 'lava' ? 190 : 120;
      applySlopeAndLeveling(bodies, dt, slopeStrength, 32, kingBlockX, BOARD_W - 6);

      const enforceMineBounds = (b: HazardBody, updateVel: boolean) => {
        if (b.x + b.r > BOARD_W - 6) {
          b.x = BOARD_W - 6 - b.r;
          if (updateVel && b.vx > 0) b.vx = -b.vx * 0.35;
        }
        // Keep left wall constraint continuous across GRID_TOP so no horizontal/vertical teleport seam!
        if (b.y < GRID_TOP + b.r && b.x - b.r < kingBlockX) {
          if (b.x < kingBlockX) {
            b.y = GRID_TOP + b.r;
            if (updateVel && b.vy < 0) b.vy = 0;
          } else {
            b.x = kingBlockX + b.r;
            if (updateVel && b.vx < 0) b.vx = -b.vx * 0.35;
          }
        } else if (b.y >= GRID_TOP && b.x - b.r < GRID_LEFT + 2) {
          b.x = GRID_LEFT + 2 + b.r;
          if (updateVel && b.vx < 0) b.vx = -b.vx * 0.35;
        }
        resolveGridColumns(
          b,
          GRID_LEFT,
          CELL_STEP,
          COLS,
          GRID_TOP,
          getColumnFloorY,
          restitution,
          0.9,
          updateVel
        );
      };

      for (const b of bodies) {
        if (b.escaped) continue;
        b.vy += g * dt;
        if (curHazard === 'bugs') {
          b.vx += (Math.random() - 0.5) * 180 * dt;
        }
        b.x += b.vx * dt;
        b.y += b.vy * dt;
        b.rot += b.vrot * dt;

        enforceMineBounds(b, true);
        if (b.y > TOTAL_H + 24) b.escaped = true;
      }

      // Exact symmetric volume separation (0.5 split, full radius) + final de-overlap pass
      relaxCircles(bodies, 4, (p) => enforceMineBounds(p as HazardBody, false));

      ctx.clearRect(0, 0, BOARD_W, TOTAL_H);
      ctx.save();
      ctx.beginPath();
      const clipLeft = hasBarrierWall ? wallXRef.current + 24 : 0;
      ctx.rect(clipLeft, 0, BOARD_W - clipLeft, GRID_TOP);
      for (let r = 0; r < ROWS; r++) {
        for (let c = 0; c < COLS; c++) {
          if (!gridRef.current[r]?.[c]) {
            ctx.rect(
              GRID_LEFT + c * CELL_STEP - TILE_GAP / 2,
              GRID_TOP + r * CELL_STEP - TILE_GAP / 2,
              CELL_STEP + 1,
              CELL_STEP + 1
            );
          }
        }
      }
      ctx.clip();
      if (curHazard === 'lava' || curHazard === 'water') {
        const alive = bodies.filter((b) => !b.escaped);
        fluid.render(ctx, alive, curHazard, now * 0.001, BOARD_W, TOTAL_H);
      } else {
        for (const b of bodies) {
          if (!b.escaped) drawHazardBody(b, curHazard, now);
        }
      }
      ctx.restore();

      const nextDust: DustParticle[] = [];
      for (const p of dustRef.current) {
        p.life += dt;
        if (p.life >= p.maxLife) continue;
        p.vy += 320 * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        ctx.save();
        ctx.globalAlpha = 1 - p.life / p.maxLife;
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
        nextDust.push(p);
      }
      dustRef.current = nextDust;

      countTick += dt;
      if (countTick > 0.25) {
        countTick = 0;
        setBodiesLeft(bodies.filter((b) => !b.escaped).length);
      }

      webgl.present(now * 0.001);
      rafId = requestAnimationFrame(frame);
    };

    rafId = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(rafId);
      webgl.dispose();
    };
  }, [mode, paused, victory, onKingCrushed]);

  const handleTileClick = (tile: GridTile) => {
    if (paused || victory || missionDoneRef.current) return;

    if (tile.isTarget) {
      if (showGuide) setShowGuide(false);
      streakRef.current += 1;
      const bonus = computeComboBonus(streakRef.current);
      if (streakRef.current >= 2) {
        sound.playCombo(streakRef.current);
        setComboPopup(buildComboPopup(streakRef.current, ++comboIdRef.current));
        if (comboTimerRef.current) window.clearTimeout(comboTimerRef.current);
        comboTimerRef.current = window.setTimeout(() => setComboPopup(null), 1000);
      } else {
        sound.playSnap();
      }
      shakeRef.current = 0.28;
      spawnDust(GRID_LEFT + tile.col * CELL_STEP + TILE_SIZE / 2, GRID_TOP + tile.y + TILE_SIZE / 2, tile.shape.color, 18);

      drillRef.current = Math.max(0, drillRef.current - 4.5);
      setDrillPct(drillRef.current);

      const working = gridRef.current.map((row) => row.map((cell) => (cell ? { ...cell } : null)));
      working[tile.row][tile.col] = null;
      const collapsed = collapseGridColumns(working);

      clearedTotalRef.current += 1 + Math.floor(bonus / 25);
      evaluateBoardProgress(collapsed, false);
    } else {
      streakRef.current = 0;
      setComboPopup(null);
      sound.playError();
      setWrongTileId(tile.id);
      drillRef.current = Math.min(96, drillRef.current + 5);
      setDrillPct(drillRef.current);
      shakeRef.current = 0.35;
      onMistake(activeRuleRef.current.wrongHint);
      if (wrongTimerRef.current) window.clearTimeout(wrongTimerRef.current);
      wrongTimerRef.current = window.setTimeout(() => setWrongTileId(null), 400);
      // Startled King physics hop on wrong tile!
      kingPhysRef.current.vy = Math.min(kingPhysRef.current.vy, -135);
      kingPhysRef.current.vAngle -= 2.2;
      kingPhysRef.current.squash = -0.1;
    }
  };

  const remainingTargets = grid.flat().filter((t): t is GridTile => Boolean(t && t.isTarget)).length;
  const totalRemaining = grid.flat().filter(Boolean).length;
  const drillLeftOffset = -68 + (drillPct / 100) * 145;

  return (
    <div className="mine-game-root" ref={containerRef}>
      <div className="mine-mission-bar">
        <span className="mine-mission-badge">STAGE {missionIndex + 1}</span>
        <span className="mine-mission-title">{activeRule.title}</span>
        <span className="mine-mission-count">남음 {remainingTargets} · 전체 {totalRemaining}</span>
      </div>

      <div className="mine-stage-wrap" style={{ height: `${TOTAL_H}px` }}>
        <div className="mine-cave-bg" style={{ height: `${STAGE_H}px` }}>
          <img src={mission.bgSrc} alt="" className="mine-bg-img" draggable={false} />
          <div className="mine-tint-layer" style={{ background: mission.tint }} />
          <div className="drill-wall-wrap" style={{ left: `${drillLeftOffset}px` }}>
            <img
              src="/assets/drill-wall.webp"
              alt="드릴 벽"
              className={`drill-wall-img ${victory ? '' : 'is-vibrating'}`}
              draggable={false}
            />
          </div>
          <div
            ref={wallElRef}
            className={`mine-lava-wall is-${mission.hazard} ${wallDanger ? 'is-danger' : ''}`}
            style={{ transform: 'translate3d(268px, 0, 0)' }}
            aria-hidden="true"
          />
          <KingSprite
            ref={kingElRef}
            mood={victory ? 'victory' : 'push'}
            height={138}
            className="mine-king-sprite"
            style={{ left: '0px', top: '0px', transform: 'translate3d(68px, 60px, 0)' }}
          />
          <div className="mine-exit-sign">출구 →</div>
          <ComboHitOverlay combo={comboPopup} />
        </div>

        <div
          className="mine-grid-bg"
          style={{
            top: `${GRID_TOP}px`,
            height: `${TOTAL_H - GRID_TOP}px`,
          }}
        >
          {Array.from({ length: ROWS }, (_, r) =>
            Array.from({ length: COLS }, (_, c) => (
              <div
                key={`slot-${r}-${c}`}
                className="rm-slot-bg"
                style={{
                  left: `${GRID_LEFT + c * CELL_STEP}px`,
                  top: `${r * CELL_STEP}px`,
                  width: `${TILE_SIZE}px`,
                  height: `${TILE_SIZE}px`,
                }}
              />
            ))
          )}

          {grid.flat().filter((t): t is GridTile => Boolean(t)).map((tile) => {
            const x = GRID_LEFT + tile.col * CELL_STEP;
            const isWrong = wrongTileId === tile.id;
            const isGuideTarget =
              showGuide &&
              missionIndex === 0 &&
              grid.flat().find((t): t is GridTile => Boolean(t && t.isTarget))?.id === tile.id;
            return (
              <button
                key={tile.id}
                ref={(el) => {
                  if (el) tileElsRef.current.set(tile.id, el);
                  else tileElsRef.current.delete(tile.id);
                }}
                type="button"
                onClick={() => handleTileClick(tile)}
                style={{
                  left: `${x}px`,
                  top: '0px',
                  width: `${TILE_SIZE}px`,
                  height: `${TILE_SIZE}px`,
                  transform: `translate3d(0, ${tile.y.toFixed(1)}px, 0)`,
                }}
                className={`rm-tile rm-tile--${tile.theme} ${isWrong ? 'is-wrong' : ''}`}
                aria-label={`타일 ${tile.row + 1}-${tile.col + 1}`}
              >
                <span className="rm-tile-gloss" />
                <ShapeSvg
                  type={tile.shape.svgType}
                  fill="rgba(255,255,255,0.94)"
                  stroke="rgba(15,23,42,0.55)"
                  size={Math.floor(TILE_SIZE * 0.68)}
                />
                {isGuideTarget && <span className="guide-hand" aria-hidden="true">👆</span>}
              </button>
            );
          })}
        </div>

        <canvas ref={canvasRef} className="mine-physics-canvas" aria-hidden="true" />

        {missionPopupOpen && (
          <MissionChangePopup
            badge={mission.badge}
            shapeName={activeRule.shapeName}
            prompt={activeRule.title}
            onConfirm={() => {
              sound.playClick();
              missionPopupRef.current = false;
              setMissionPopupOpen(false);
            }}
          />
        )}
      </div>

      <div className="mine-footer-bar">
        <div className="mine-stat-pill">
          {mission.hazardIcon} {mission.hazardLabel} {bodiesLeft}
        </div>
        <div className="mine-stat-pill" style={{ color: '#fde047', borderColor: 'rgba(250, 204, 21, 0.5)' }}>
          🎯 목표: {activeRule.shapeName} ({remainingTargets}개)
        </div>
      </div>
    </div>
  );
};
