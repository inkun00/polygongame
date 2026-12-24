import { useGamePaused } from '../game/useGamePaused';
import React, { useEffect, useRef, useState } from 'react';
import { sound } from '../game/audio';
import { buildComboPopup, computeComboBonus, type ComboPopupState } from '../game/combo';
import { ColumnLiquidFlow, SmoothLiquidPool } from '../game/fluidRenderer';
import { WebGLStagePresenter } from '../game/webglRenderer';
import { ComboHitOverlay } from './ComboHitOverlay';
import { GameIcon } from './GameIcon';
import { InteractiveDiagonalPad } from './InteractiveDiagonalPad';
import { KingSprite } from './KingSprite';

type QuadShapeKind = 'square' | 'rhombus' | 'rect' | 'para' | 'trap';

const QUAD_VERTICES: Record<QuadShapeKind, [number, number][]> = {
  square: [[8, 8], [32, 8], [32, 32], [8, 32]],
  rect: [[4, 11], [36, 11], [36, 29], [4, 29]],
  rhombus: [[20, 9], [36, 20], [20, 31], [4, 20]],
  para: [[11, 10], [35, 10], [29, 30], [5, 30]],
  trap: [[12, 10], [28, 10], [35, 30], [5, 30]],
};

interface PairDef {
  pairId: string;
  shapeLabel: string;
  sides?: number;
  quadShape?: QuadShapeKind;
  clue: string;
  hint: string;
}

interface IceTile {
  id: string;
  pairId: string;
  kind: 'shape' | 'clue';
  label: string;
  sides?: number;
  quadShape?: QuadShapeKind;
  hint: string;
  theme: 'ice' | 'blue' | 'purple' | 'teal';
  row: number;
  col: number;
  y: number;
  vy: number;
}

interface SnowDrop {
  x: number;
  y: number;
  vy: number;
  r: number;
}

interface IceSpark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  r: number;
  color: string;
}

// 40 distinct, curriculum-aligned Grade 4-2 Unit 6 polygon matching pairs (4 full non-repeating tiers!)
const ICE_TIERS: PairDef[][] = [
  // Tier 1: Core Polygons & Total Diagonals (10 pairs)
  [
    { pairId: 'tri', shapeLabel: '삼각형', sides: 3, clue: '대각선\n0개', hint: '삼각형은 모든 꼭짓점이 이웃해 대각선이 0개예요!' },
    { pairId: 'quad', shapeLabel: '사각형', sides: 4, clue: '대각선\n2개', hint: '사각형은 마주 보는 꼭짓점을 이어 대각선이 2개예요!' },
    { pairId: 'pent', shapeLabel: '오각형', sides: 5, clue: '대각선\n5개', hint: '오각형은 별 모양처럼 대각선이 모두 5개예요!' },
    { pairId: 'hex', shapeLabel: '육각형', sides: 6, clue: '대각선\n9개', hint: '육각형은 6×3÷2 = 대각선이 9개예요!' },
    { pairId: 'hept', shapeLabel: '칠각형', sides: 7, clue: '대각선\n14개', hint: '칠각형은 7×4÷2 = 대각선이 14개예요!' },
    { pairId: 'oct', shapeLabel: '팔각형', sides: 8, clue: '대각선\n20개', hint: '팔각형은 8×5÷2 = 대각선이 20개예요!' },
    { pairId: 'nona', shapeLabel: '구각형', sides: 9, clue: '변 9개\n꼭짓점 9', hint: '구각형은 변 9개와 꼭짓점 9개로 이루어져요!' },
    { pairId: 'dec', shapeLabel: '정십각형', sides: 10, clue: '같은 변\n10개', hint: '정십각형은 선분 10개의 길이가 모두 같아요!' },
    { pairId: 'diag', shapeLabel: '대각선', clue: '이웃 않은\n꼭짓점 선', hint: '대각선은 이웃하지 않은 두 꼭짓점을 이은 선분이에요!' },
    { pairId: 'poly', shapeLabel: '다각형', clue: '선분으로만\n둘러싼 도형', hint: '곡선 없이 곧은 선분으로만 둘러싸인 도형이 다각형이에요!' },
  ],
  // Tier 2: Mutually-Exclusive Quadrilateral Properties & Regular Polygon Angles (10 pairs)
  [
    { pairId: 'reg', shapeLabel: '정다각형', clue: '변·각이 모두 같은\n도형의 이름', hint: '모든 변의 길이와 모든 각의 크기가 같은 도형을 정다각형이라 해요!' },
    { pairId: 'sq-diag', shapeLabel: '정사각형', sides: 4, quadShape: 'square', clue: '네 변 같고\n네 각 모두 직각', hint: '정사각형은 네 변의 길이가 같고 네 각이 모두 직각(90°)이에요!' },
    { pairId: 'rhomb', shapeLabel: '마름모', sides: 4, quadShape: 'rhombus', clue: '두 대각선 수직\n길이는 다름', hint: '마름모는 두 대각선이 수직으로 만나며 길이가 서로 다를 수 있어요!' },
    { pairId: 'rect-d', shapeLabel: '직사각형', sides: 4, quadShape: 'rect', clue: '두 대각선 같고\n수직은 아님', hint: '직사각형은 두 대각선의 길이가 같지만 정사각형이 아니면 수직이 아니에요!' },
    { pairId: 'para-d', shapeLabel: '평행사변형', sides: 4, quadShape: 'para', clue: '두 쌍 평행\n직각·수직 아님', hint: '이 그림의 평행사변형은 마주 보는 두 쌍의 변이 평행하고 직각이 없으며, 두 대각선은 수직이 아니에요!' },
    { pairId: 'ang-3', shapeLabel: '정삼각형', sides: 3, clue: '한 각 크기\n60°', hint: '정삼각형은 180° ÷ 3 = 한 각이 60°예요!' },
    { pairId: 'ang-5', shapeLabel: '정오각형', sides: 5, clue: '한 각 크기\n108°', hint: '정오각형은 540° ÷ 5 = 한 각이 108°예요!' },
    { pairId: 'ang-6', shapeLabel: '정육각형', sides: 6, clue: '한 각 크기\n120°', hint: '정육각형은 720° ÷ 6 = 한 각이 120°예요!' },
    { pairId: 'ang-8', shapeLabel: '정팔각형', sides: 8, clue: '한 각 크기\n135°', hint: '정팔각형은 1080° ÷ 8 = 한 각이 135°예요!' },
    { pairId: 'trap-p', shapeLabel: '사다리꼴', sides: 4, quadShape: 'trap', clue: '평행한 변이\n딱 한 쌍', hint: '이 그림의 사다리꼴에서 평행한 두 변은 윗변과 아랫변이에요!' },
  ],
  // Tier 3: Single-Vertex Diagonals & Polygon Angle Sums (Grade 4-2 textbook wording, 10 pairs)
  [
    { pairId: 'vtx-4', shapeLabel: '사각형\n한 꼭짓점', sides: 4, clue: '대각선\n1개 긋기', hint: '사각형의 한 꼭짓점에서는 대각선을 4 - 3 = 1개 그을 수 있어요!' },
    { pairId: 'vtx-5', shapeLabel: '오각형\n한 꼭짓점', sides: 5, clue: '대각선\n2개 긋기', hint: '오각형의 한 꼭짓점에서는 대각선을 5 - 3 = 2개 그을 수 있어요!' },
    { pairId: 'vtx-6', shapeLabel: '육각형\n한 꼭짓점', sides: 6, clue: '대각선\n3개 긋기', hint: '육각형의 한 꼭짓점에서는 대각선을 6 - 3 = 3개 그을 수 있어요!' },
    { pairId: 'vtx-7', shapeLabel: '칠각형\n한 꼭짓점', sides: 7, clue: '대각선\n4개 긋기', hint: '칠각형의 한 꼭짓점에서는 대각선을 7 - 3 = 4개 그을 수 있어요!' },
    { pairId: 'vtx-8', shapeLabel: '팔각형\n한 꼭짓점', sides: 8, clue: '대각선\n5개 긋기', hint: '팔각형의 한 꼭짓점에서는 대각선을 8 - 3 = 5개 그을 수 있어요!' },
    { pairId: 'sum-3', shapeLabel: '삼각형\n세 각의 합', sides: 3, clue: '모든 각 합\n180°', hint: '삼각형의 세 각을 모두 더하면 180°예요!' },
    { pairId: 'sum-4', shapeLabel: '사각형\n네 각의 합', sides: 4, clue: '모든 각 합\n360°', hint: '사각형은 삼각형 2개로 나뉘어 180° × 2 = 360°예요!' },
    { pairId: 'sum-5', shapeLabel: '오각형\n모든 각 합', sides: 5, clue: '다섯 각 합\n540°', hint: '오각형은 삼각형 3개로 나뉘어 180° × 3 = 540°예요!' },
    { pairId: 'sum-6', shapeLabel: '육각형\n모든 각 합', sides: 6, clue: '여섯 각 합\n720°', hint: '육각형은 삼각형 4개로 나뉘어 180° × 4 = 720°예요!' },
    { pairId: 'nonpoly', shapeLabel: '다각형이\n아닌 도형', clue: '곡선·열린\n도형 포함', hint: '원이나 부채꼴처럼 곡선이 있거나 열린 도형은 다각형이 아니에요!' },
  ],
  // Tier 4: Regular Polygon Perimeter, Reverse Side Length & Tiling Splits (10 pairs)
  [
    { pairId: 'per-3', shapeLabel: '정삼각형\n한 변 7cm', sides: 3, clue: '둘레 길이\n21cm', hint: '정삼각형은 7cm × 3 = 둘레 21cm예요!' },
    { pairId: 'per-4', shapeLabel: '정사각형\n한 변 6cm', sides: 4, clue: '둘레 길이\n24cm', hint: '정사각형은 6cm × 4 = 둘레 24cm예요!' },
    { pairId: 'per-5', shapeLabel: '정오각형\n한 변 5cm', sides: 5, clue: '둘레 길이\n25cm', hint: '정오각형은 5cm × 5 = 둘레 25cm예요!' },
    { pairId: 'per-6', shapeLabel: '정육각형\n한 변 8cm', sides: 6, clue: '둘레 길이\n48cm', hint: '정육각형은 8cm × 6 = 둘레 48cm예요!' },
    { pairId: 'per-8', shapeLabel: '정팔각형\n한 변 4cm', sides: 8, clue: '둘레 길이\n32cm', hint: '정팔각형은 4cm × 8 = 둘레 32cm예요!' },
    { pairId: 'rev-6', shapeLabel: '정육각형\n둘레 42cm', sides: 6, clue: '한 변 길이\n7cm', hint: '42cm ÷ 6변 = 한 변은 7cm예요!' },
    { pairId: 'rev-5', shapeLabel: '정오각형\n둘레 45cm', sides: 5, clue: '한 변 길이\n9cm', hint: '45cm ÷ 5변 = 한 변은 9cm예요!' },
    { pairId: 'rev-4', shapeLabel: '정사각형\n둘레 44cm', sides: 4, clue: '한 변 길이\n11cm', hint: '44cm ÷ 4변 = 한 변은 11cm예요!' },
    { pairId: 'split-6', shapeLabel: '정육각형\n조각 분할', sides: 6, clue: '정삼각형\n6개 조합', hint: '정육각형은 정삼각형 모양 조각 6개로 빈틈없이 채울 수 있어요!' },
    { pairId: 'split-5', shapeLabel: '오각형\n대각선 분할', sides: 5, clue: '삼각형 3개\n만들기', hint: '오각형 한 꼭짓점에서 대각선 2개를 그으면 삼각형 3개로 나뉘어요!' },
  ],
];

const ALL_ICE_PAIRS: PairDef[] = ICE_TIERS.flat();

// Denser 5x4 = 20 compact ice crystal cards + TALL 306px rising-water chamber!
const COLS = 5;
const ROWS = 4;
const BOARD_W = 472;
const STAGE_H = 306;
const TILE_GAP = 6;
const TILE_W = Math.floor((BOARD_W - 22 - (COLS - 1) * TILE_GAP) / COLS);
const TILE_H = 74;
const CELL_STEP_X = TILE_W + TILE_GAP;
const CELL_STEP_Y = TILE_H + TILE_GAP;
const GRID_LEFT = Math.floor((BOARD_W - (COLS * TILE_W + (COLS - 1) * TILE_GAP)) / 2);
const GRID_TOP = STAGE_H;
const TOTAL_H = STAGE_H + ROWS * TILE_H + (ROWS - 1) * TILE_GAP + 16;

const THEMES: IceTile['theme'][] = ['ice', 'blue', 'purple', 'teal'];

function shuffle<T>(arr: T[]): T[] {
  const c = [...arr];
  for (let i = c.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [c[i], c[j]] = [c[j], c[i]];
  }
  return c;
}

function buildIceGrid(stageNum: number): (IceTile | null)[][] {
  // Stages 1..4 walk through all 4 distinct 10-pair tiers (40 unique pairs, zero repeats!);
  // Stage 5+ shuffles across all 40 pairs while guaranteeing unique shape labels & unique clues on the board!
  let activePairs: PairDef[];
  if (stageNum >= 1 && stageNum <= ICE_TIERS.length) {
    activePairs = ICE_TIERS[stageNum - 1];
  } else {
    const picked: PairDef[] = [];
    const usedShapes = new Set<string>();
    const usedClues = new Set<string>();
    for (const cand of shuffle(ALL_ICE_PAIRS)) {
      if (usedShapes.has(cand.shapeLabel) || usedClues.has(cand.clue)) continue;
      picked.push(cand);
      usedShapes.add(cand.shapeLabel);
      usedClues.add(cand.clue);
      if (picked.length >= 10) break;
    }
    activePairs = picked;
  }
  const raw: Omit<IceTile, 'row' | 'col' | 'y' | 'vy'>[] = [];
  activePairs.forEach((p, idx) => {
    const shapeTheme = THEMES[idx % THEMES.length];
    const clueTheme = THEMES[(idx + 1 + (idx % 2)) % THEMES.length];
    raw.push({
      id: `s${stageNum}-${p.pairId}-a`,
      pairId: p.pairId,
      kind: 'shape',
      label: p.shapeLabel,
      sides: p.sides,
      quadShape: p.quadShape,
      hint: p.hint,
      theme: shapeTheme,
    });
    raw.push({
      id: `s${stageNum}-${p.pairId}-b`,
      pairId: p.pairId,
      kind: 'clue',
      label: p.clue,
      hint: p.hint,
      theme: clueTheme,
    });
  });

  const shuffled = shuffle(raw);
  const grid: (IceTile | null)[][] = [];
  for (let r = 0; r < ROWS; r++) {
    const row: (IceTile | null)[] = [];
    for (let c = 0; c < COLS; c++) {
      const item = shuffled[r * COLS + c];
      row.push({
        ...item,
        row: r,
        col: c,
        y: r * CELL_STEP_Y,
        vy: 0,
      });
    }
    grid.push(row);
  }
  return grid;
}

function collapseCols(grid: (IceTile | null)[][]): (IceTile | null)[][] {
  const next: (IceTile | null)[][] = Array.from({ length: ROWS }, () => Array(COLS).fill(null));
  for (let c = 0; c < COLS; c++) {
    let writeRow = ROWS - 1;
    for (let r = ROWS - 1; r >= 0; r--) {
      const cell = grid[r][c];
      if (cell) {
        next[writeRow][c] = { ...cell, row: writeRow, col: c };
        writeRow--;
      }
    }
  }
  return next;
}

function regularPolyPoints(sides: number, cx = 20, cy = 20, r = 15): string {
  const pts: string[] = [];
  for (let i = 0; i < sides; i++) {
    const a = ((-90 + (360 / sides) * i) * Math.PI) / 180;
    pts.push(`${(cx + Math.cos(a) * r).toFixed(1)},${(cy + Math.sin(a) * r).toFixed(1)}`);
  }
  return pts.join(' ');
}

// Endless ascending stages!

interface RoyalIceBridgeProps {
  onComplete: (score: number, mistakes: number) => void;
  onDefeat: (score: number, mistakes: number) => void;
  onMistake: (msg: string) => void;
}

export const RoyalIceBridge: React.FC<RoyalIceBridgeProps> = ({ onComplete: _onComplete, onDefeat, onMistake }) => {
  const rankingOpen = useGamePaused();
  const [gameStage, setGameStage] = useState(1);
  const [grid, setGrid] = useState<(IceTile | null)[][]>(() => buildIceGrid(1));
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [inspectPoly, setInspectPoly] = useState<{ label: string; sides: number; quadShape?: QuadShapeKind; singleVertex: boolean } | null>(null);
  const [wrongIds, setWrongIds] = useState<string[]>([]);
  const [score, setScore] = useState(0);
  const [mistakes, setMistakes] = useState(0);
  const [waterPct, setWaterPct] = useState(34);
  const [danger, setDanger] = useState(false);
  const [cheer, setCheer] = useState(false);
  const [showGuide, setShowGuide] = useState(true);
  const [stageBanner, setStageBanner] = useState<string | null>(null);
  const [comboPopup, setComboPopup] = useState<ComboPopupState | null>(null);
  const [drainFlash, setDrainFlash] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const gridRef = useRef<(IceTile | null)[][]>(grid);
  const tileElsRef = useRef<Map<string, HTMLButtonElement>>(new Map());
  const poolRef = useRef<SmoothLiquidPool | null>(null);
  const colFlowRef = useRef<ColumnLiquidFlow | null>(null);
  const snowRef = useRef<SnowDrop[]>([]);
  const sparksRef = useRef<IceSpark[]>([]);
  const doneRef = useRef(false);
  const stageRef = useRef(1);
  const scoreRef = useRef(0);
  const mistakesRef = useRef(0);
  const streakRef = useRef(0);
  const comboIdRef = useRef(0);
  const contactRef = useRef(0);
  const wrongTimerRef = useRef<number | null>(null);
  const cheerTimerRef = useRef<number | null>(null);
  const nextTimerRef = useRef<number | null>(null);
  const bannerTimerRef = useRef<number | null>(null);
  const comboTimerRef = useRef<number | null>(null);
  const drainTimerRef = useRef<number | null>(null);

  const speedMult = 1 + (gameStage - 1) * 0.16;

  useEffect(() => { gridRef.current = grid; }, [grid]);
  useEffect(() => { stageRef.current = gameStage; }, [gameStage]);
  useEffect(() => { scoreRef.current = score; }, [score]);
  useEffect(() => { mistakesRef.current = mistakes; }, [mistakes]);

  useEffect(() => {
    const arr: SnowDrop[] = [];
    for (let i = 0; i < 18; i++) {
      arr.push({
        x: Math.random() * BOARD_W,
        y: Math.random() * STAGE_H,
        vy: 55 + Math.random() * 65,
        r: 2 + Math.random() * 2.5,
      });
    }
    snowRef.current = arr;
    return () => {
      if (wrongTimerRef.current) window.clearTimeout(wrongTimerRef.current);
      if (cheerTimerRef.current) window.clearTimeout(cheerTimerRef.current);
      if (nextTimerRef.current) window.clearTimeout(nextTimerRef.current);
      if (bannerTimerRef.current) window.clearTimeout(bannerTimerRef.current);
      if (comboTimerRef.current) window.clearTimeout(comboTimerRef.current);
      if (drainTimerRef.current) window.clearTimeout(drainTimerRef.current);
    };
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = window.devicePixelRatio || 1;
    const webgl = new WebGLStagePresenter(canvas, BOARD_W, TOTAL_H, 'water', dpr, '/assets/castle-bg.webp');
    const ctx = webgl.drawCtx;

    // Start with a clearly visible icy pool (~34%) so every match drain is unmistakable!
    const pool = new SmoothLiquidPool(64, STAGE_H - 64);
    poolRef.current = pool;
    const colFlow = new ColumnLiquidFlow(COLS, GRID_TOP);
    colFlowRef.current = colFlow;
    const LEDGE_TOP_Y = STAGE_H - 190; // High balcony inside the tall 306px chamber!

    const getColFloorY = (col: number) => {
      if (col < 0 || col >= COLS) return STAGE_H;
      for (let r = 0; r < ROWS; r++) {
        const t = gridRef.current[r]?.[col];
        if (t) return GRID_TOP + t.y + 6;
      }
      return TOTAL_H - 4;
    };

    let rafId = 0;
    let last = performance.now();
    let uiTick = 0;

    const frame = (now: number) => {
      const dt = Math.min((now - last) / 1000, 0.035);
      last = now;
      if (rankingOpen.current) {
        rafId = requestAnimationFrame(frame);
        return;
      }
      const timeSec = now * 0.001;
      const mult = 1 + (stageRef.current - 1) * 0.16;

      // 1. Real gravity collapse physics for all crystal cards!
      const gGrid = gridRef.current;
      for (let r = 0; r < ROWS; r++) {
        for (let c = 0; c < COLS; c++) {
          const t = gGrid[r]?.[c];
          if (!t) continue;
          const targetY = t.row * CELL_STEP_Y;
          if (t.y < targetY || t.vy !== 0) {
            t.vy += 2250 * dt;
            t.y += t.vy * dt;
            if (t.y >= targetY) {
              t.y = targetY;
              t.vy = t.vy > 180 ? -t.vy * 0.18 : 0;
            }
          }
          const el = tileElsRef.current.get(t.id);
          if (el) el.style.transform = `translate3d(0, ${t.y.toFixed(1)}px, 0)`;
        }
      }

      if (!doneRef.current) {
        pool.shiftLevel(-3.4 * mult * dt, 56, STAGE_H - 4);
      }
      pool.step(dt, timeSec);
      colFlow.step(dt, GRID_TOP, GRID_LEFT, CELL_STEP_X, TILE_W, getColFloorY, pool, BOARD_W);

      for (const s of snowRef.current) {
        s.y += s.vy * mult * dt;
        s.x += Math.sin(timeSec * 2 + s.r) * 14 * dt;
        if (s.y >= pool.getSurfaceY(s.x, BOARD_W)) {
          pool.splash(s.x / BOARD_W, 42);
          s.y = -6;
          s.x = Math.random() * BOARD_W;
        }
      }

      ctx.clearRect(0, 0, BOARD_W, TOTAL_H);

      // Single 100% UNIFIED continuous WebGL2 water body spanning upper chamber + ALL open cleared spaces!
      // (Zero dry air gaps under water, zero mismatched secondary column renderer, zero horizontal seams!)
      const PAD = 14;
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, BOARD_W, GRID_TOP + PAD);
      for (let c = 0; c < COLS; c++) {
        for (let r = 0; r < ROWS; r++) {
          if (!gridRef.current[r]?.[c]) {
            ctx.rect(
              GRID_LEFT + c * CELL_STEP_X - PAD,
              GRID_TOP + r * CELL_STEP_Y + 6 - PAD,
              TILE_W + PAD * 2,
              TILE_H + PAD * 2
            );
          }
        }
      }
      ctx.clip();
      pool.render(ctx, BOARD_W, TOTAL_H, 'water', timeSec, TOTAL_H);

      ctx.fillStyle = 'rgba(224, 242, 254, 0.88)';
      for (const s of snowRef.current) {
        if (s.y < GRID_TOP) {
          ctx.beginPath();
          ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.restore();

      // Ice shatter sparks
      const nextSparks: IceSpark[] = [];
      for (const p of sparksRef.current) {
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
        nextSparks.push(p);
      }
      sparksRef.current = nextSparks;

      // Check rising icy water reaching the floating stone balcony ledge
      let minSurfY = STAGE_H;
      for (let x = BOARD_W / 2 - 72; x <= BOARD_W / 2 + 72; x += 18) {
        minSurfY = Math.min(minSurfY, pool.getSurfaceY(x, BOARD_W));
      }
      const touching = minSurfY <= LEDGE_TOP_Y + 4;
      const near = !touching && minSurfY <= LEDGE_TOP_Y + 32;

      if (!doneRef.current) {
        if (touching) {
          contactRef.current += dt;
          if (contactRef.current >= 0.12) {
            doneRef.current = true;
            if (nextTimerRef.current) window.clearTimeout(nextTimerRef.current);
            sound.playDefeat();
            onDefeat(scoreRef.current, mistakesRef.current);
          }
        } else {
          contactRef.current = Math.max(0, contactRef.current - dt * 0.45);
        }
      }

      uiTick += dt;
      if (uiTick > 0.22) {
        uiTick = 0;
        const pct = Math.max(0, Math.min(100, Math.round(((STAGE_H - pool.levelY) / (STAGE_H - LEDGE_TOP_Y)) * 100)));
        setWaterPct(pct);
        setDanger(touching || near);
      }

      webgl.present(timeSec);
      rafId = requestAnimationFrame(frame);
    };

    rafId = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(rafId);
      webgl.dispose();
    };
  }, [onDefeat]);

  const spawnIceBurst = (x: number, y: number) => {
    for (let i = 0; i < 12; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 65 + Math.random() * 160;
      sparksRef.current.push({
        x,
        y,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd - 45,
        life: 0,
        maxLife: 0.4 + Math.random() * 0.28,
        r: 2.5 + Math.random() * 3.5,
        color: i % 2 === 0 ? '#bae6fd' : '#ffffff',
      });
    }
  };

  const handleTileClick = (tile: IceTile) => {
    if (doneRef.current || wrongIds.length > 0 || nextTimerRef.current) return;
    if (showGuide) setShowGuide(false);

    // Open interactive left-side diagonal drawing scratchpad when clicking a 4+ side polygon card!
    if (tile.kind === 'shape' && tile.sides && tile.sides >= 4) {
      setInspectPoly({ label: tile.label, sides: tile.sides, quadShape: tile.quadShape, singleVertex: tile.pairId.startsWith('vtx-') });
    }

    if (selectedId === tile.id) {
      sound.playClick();
      setSelectedId(null);
      return;
    }

    if (!selectedId) {
      sound.playClick();
      setSelectedId(tile.id);
      return;
    }

    const flat = gridRef.current.flat().filter((t): t is IceTile => Boolean(t));
    const first = flat.find((t) => t.id === selectedId);
    if (!first) {
      setSelectedId(tile.id);
      return;
    }

    if (first.pairId === tile.pairId && first.id !== tile.id) {
      streakRef.current += 1;
      const bonus = computeComboBonus(streakRef.current);
      if (streakRef.current >= 2) {
        sound.playCombo(streakRef.current);
        const pop = buildComboPopup(streakRef.current, ++comboIdRef.current);
        setComboPopup(pop);
        if (comboTimerRef.current) window.clearTimeout(comboTimerRef.current);
        comboTimerRef.current = window.setTimeout(() => setComboPopup(null), 1100);
      } else {
        sound.playRescue(2);
      }
      setScore((s) => s + 120 + bonus);
      setSelectedId(null);
      setCheer(true);
      if (cheerTimerRef.current) window.clearTimeout(cheerTimerRef.current);
      cheerTimerRef.current = window.setTimeout(() => setCheer(false), 650);

      const working = gridRef.current.map((row) => row.map((c) => (c ? { ...c } : null)));
      const clearedCols = new Set<number>();
      for (let r = 0; r < ROWS; r++) {
        for (let c = 0; c < COLS; c++) {
          const cell = working[r][c];
          if (cell && (cell.id === first.id || cell.id === tile.id)) {
            spawnIceBurst(GRID_LEFT + c * CELL_STEP_X + TILE_W / 2, GRID_TOP + cell.y + TILE_H / 2);
            working[r][c] = null;
            clearedCols.add(c);
          }
        }
      }

      const collapsed = collapseCols(working);
      gridRef.current = collapsed;
      setGrid(collapsed);

      // Launch realistic gravity-falling icy water stream down each cleared column + DRAMATIC visible upper pool drain!
      clearedCols.forEach((c) => {
        let newFloor = TOTAL_H - 4;
        for (let r = 0; r < ROWS; r++) {
          const t = collapsed[r]?.[c];
          if (t) {
            newFloor = GRID_TOP + t.row * CELL_STEP_Y + 6;
            break;
          }
        }
        colFlowRef.current?.triggerColumn(c, GRID_TOP, newFloor);
        if (poolRef.current) {
          poolRef.current.splash((GRID_LEFT + c * CELL_STEP_X + TILE_W / 2) / BOARD_W, 185);
        }
      });
      if (poolRef.current) {
        poolRef.current.shiftLevel(+46, 52, STAGE_H - 4);
        poolRef.current.levelY = Math.min(STAGE_H - 4, poolRef.current.levelY + 16);
        const LEDGE_TOP_Y = STAGE_H - 190;
        const nextPct = Math.max(0, Math.min(100, Math.round(((STAGE_H - poolRef.current.levelY) / (STAGE_H - LEDGE_TOP_Y)) * 100)));
        setWaterPct(nextPct);
        setDrainFlash(true);
        if (drainTimerRef.current) window.clearTimeout(drainTimerRef.current);
        drainTimerRef.current = window.setTimeout(() => setDrainFlash(false), 750);
      }

      const remaining = collapsed.flat().filter(Boolean).length;
      if (remaining === 0) {
        sound.playVictory();
        const finalScore = scoreRef.current + 120 + bonus + 250 + stageRef.current * 45;
        setScore(finalScore);
        setInspectPoly(null);
        nextTimerRef.current = window.setTimeout(() => {
          nextTimerRef.current = null;
          const nextStage = stageRef.current + 1;
          stageRef.current = nextStage;
          setGameStage(nextStage);
          const fresh = buildIceGrid(nextStage);
          gridRef.current = fresh;
          setGrid(fresh);
          setSelectedId(null);
          contactRef.current = 0;
          setDanger(false);
          poolRef.current?.reset(STAGE_H - 64);
          colFlowRef.current?.reset(GRID_TOP);
          setStageBanner(`STAGE ${nextStage} · 수위 속도 ${(1 + (nextStage - 1) * 0.16).toFixed(1)}x`);
          if (bannerTimerRef.current) window.clearTimeout(bannerTimerRef.current);
          bannerTimerRef.current = window.setTimeout(() => {
            bannerTimerRef.current = null;
            setStageBanner(null);
          }, 2200);
        }, 550);
      }
    } else {
      streakRef.current = 0;
      setComboPopup(null);
      sound.playError();
      setMistakes((m) => m + 1);
      setWrongIds([first.id, tile.id]);
      setSelectedId(null);
      poolRef.current?.shiftLevel(-8, 52, STAGE_H - 4);
      onMistake(first.hint);
      if (wrongTimerRef.current) window.clearTimeout(wrongTimerRef.current);
      wrongTimerRef.current = window.setTimeout(() => setWrongIds([]), 450);
    }
  };

  const liveTiles = grid.flat().filter((t): t is IceTile => Boolean(t));
  const pairsLeft = Math.ceil(liveTiles.length / 2);

  return (
    <div className="ice-game-root">
      <div className="mine-mission-bar">
        <span className="mine-mission-badge">STAGE {gameStage} · 짝 {pairsLeft}/10</span>
        <span className="mine-mission-title">도형과 성질 짝 맞추기!</span>
        <span className="mine-mission-count"><GameIcon name="star" size={16} /> {score}</span>
      </div>

      {/* Keep the scratchpad anchored to the board on phones. */}
      {inspectPoly && (
        <aside className="fire-diagram-popup ice-diag-popup" role="dialog" aria-label={`${inspectPoly.label} 대각선 그어보기`}>
          <div className="fire-diagram-header">
            <span className="fire-diagram-badge">직접 그어보기</span>
            <span className="fire-diagram-title">{inspectPoly.label}</span>
            <button
              type="button"
              className="diag-popup-close"
              onClick={() => setInspectPoly(null)}
              aria-label="닫기"
            >
              ✕
            </button>
          </div>
          <div className="fire-diagram-body">
            <InteractiveDiagonalPad
              defaultNote={inspectPoly.singleVertex ? '한 꼭짓점에서만 대각선을 그어 보세요!' : '꼭짓점을 이어 대각선을 확인하고 알맞은 짝을 찾으세요!'}
              singleVertexMode={inspectPoly.singleVertex}
              polygons={[{
                id: `ice-${inspectPoly.label}`,
                label: inspectPoly.label,
                sides: inspectPoly.sides,
                cardVertices: inspectPoly.quadShape && QUAD_VERTICES[inspectPoly.quadShape],
                stroke: '#38bdf8',
              }]}
            />
          </div>
        </aside>
      )}

      <div className="acid-stage unified-liquid-stage" style={{ height: `${TOTAL_H}px` }}>
        <img src="/assets/castle-bg.webp" alt="" className="unified-stage-bg" draggable={false} />
        <div className="ice-stage-tint unified-stage-tint" />

        <div className="ice-shaft-bg is-seamless" style={{ height: `${STAGE_H}px` }}>
          <div className={`fire-king-ledge ice-tall-ledge-pos ${danger ? 'is-danger' : ''}`} />
          <KingSprite
            mood={cheer ? 'victory' : 'panic'}
            height={112}
            className="fire-shaft-king ice-tall-king-pos"
          />

          {stageBanner && (
            <div className="ice-stage-banner" role="status">
              ❄️ {stageBanner}
            </div>
          )}
          <ComboHitOverlay combo={comboPopup} />
        </div>

        {/* Denser 5x4 = 20 Gravity-Collapsing Ice Crystal Cards */}
        <div className="ice-board-abs" style={{ top: `${GRID_TOP}px`, height: `${TOTAL_H - GRID_TOP}px` }}>
          {Array.from({ length: ROWS }, (_, r) =>
            Array.from({ length: COLS }, (_, c) => (
              <div
                key={`is-${r}-${c}`}
                className="rm-slot-bg"
                style={{
                  left: `${GRID_LEFT + c * CELL_STEP_X}px`,
                  top: `${r * CELL_STEP_Y + 6}px`,
                  width: `${TILE_W}px`,
                  height: `${TILE_H}px`,
                }}
              />
            ))
          )}

          {liveTiles.map((tile, idx) => {
            const isSel = selectedId === tile.id;
            const isWrong = wrongIds.includes(tile.id);
            const isGuide = showGuide && idx === 0;
            const touchesWater =
              tile.row === 0 ||
              !grid[tile.row - 1]?.[tile.col] ||
              (tile.col > 0 && !grid[tile.row]?.[tile.col - 1]) ||
              (tile.col < COLS - 1 && !grid[tile.row]?.[tile.col + 1]);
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
                  left: `${GRID_LEFT + tile.col * CELL_STEP_X}px`,
                  top: '6px',
                  width: `${TILE_W}px`,
                  height: `${TILE_H}px`,
                  transform: `translate3d(0, ${tile.y.toFixed(1)}px, 0)`,
                }}
                className={`ice-card ice-card-abs ice-card--${tile.theme} ${isSel ? 'is-selected' : ''} ${
                  isWrong ? 'is-wrong' : ''
                } ${touchesWater ? 'is-wet-contact' : ''}`}
              >
                <span className="rm-tile-gloss" />
                {tile.kind === 'shape' && tile.sides ? (
                  <div className="ice-card-inner">
                    <svg viewBox="0 0 40 40" className="ice-poly-svg ice-poly-svg--sm" aria-hidden="true">
                      <polygon
                        points={
                          tile.quadShape ? QUAD_VERTICES[tile.quadShape].join(' ') : regularPolyPoints(tile.sides)
                        }
                        fill="rgba(255,255,255,0.22)"
                        stroke="#ffffff"
                        strokeWidth="3"
                        strokeLinejoin="round"
                      />
                    </svg>
                    <span className="ice-card-label ice-card-label--sm">{tile.label}</span>
                  </div>
                ) : (
                  <span className="ice-card-text ice-card-text--sm">{tile.label}</span>
                )}
                {isGuide && <span className="guide-hand" aria-hidden="true">👆</span>}
              </button>
            );
          })}
        </div>

        <canvas
          ref={canvasRef}
          className="mine-physics-canvas"
          style={{ width: `${BOARD_W}px`, height: `${TOTAL_H}px` }}
          aria-hidden="true"
        />
      </div>

      <div className="mine-footer-bar">
        <div className={`mine-stat-pill ${drainFlash ? 'is-draining' : ''}`}>
          ❄️ 수위 {waterPct}% {drainFlash ? '▼ 배출!' : `· ${speedMult.toFixed(1)}x`}
        </div>
        <div className="mine-stat-pill" style={{ color: '#bae6fd', borderColor: '#38bdf8' }}>
          💎 짝 맞추면 수위 급감!
        </div>
      </div>
    </div>
  );
};
