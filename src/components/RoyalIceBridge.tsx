import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { sound } from '../game/audio';
import { buildComboPopup, computeComboBonus, type ComboPopupState } from '../game/combo';
import { ColumnLiquidFlow, SmoothLiquidPool } from '../game/fluidRenderer';
import { WebGLStagePresenter } from '../game/webglRenderer';
import { ComboHitOverlay } from './ComboHitOverlay';
import { InteractiveDiagonalPad } from './InteractiveDiagonalPad';
import { KingSprite } from './KingSprite';

interface PairDef {
  pairId: string;
  shapeLabel: string;
  sides?: number;
  clue: string;
  hint: string;
}

interface IceTile {
  id: string;
  pairId: string;
  kind: 'shape' | 'clue';
  label: string;
  sides?: number;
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

const PAIR_POOL: PairDef[] = [
  { pairId: 'tri', shapeLabel: '삼각형', sides: 3, clue: '대각선\n0개', hint: '삼각형은 모든 꼭짓점이 이웃해 대각선이 0개예요!' },
  { pairId: 'quad', shapeLabel: '사각형', sides: 4, clue: '대각선\n2개', hint: '사각형은 마주 보는 꼭짓점을 이어 대각선이 2개예요!' },
  { pairId: 'pent', shapeLabel: '오각형', sides: 5, clue: '대각선\n5개', hint: '오각형은 별 모양처럼 대각선이 모두 5개예요!' },
  { pairId: 'hex', shapeLabel: '육각형', sides: 6, clue: '대각선\n9개', hint: '육각형은 6×3÷2 = 대각선이 9개예요!' },
  { pairId: 'hept', shapeLabel: '칠각형', sides: 7, clue: '변 7개\n꼭짓점 7', hint: '칠각형은 선분 7개와 꼭짓점 7개로 이루어져요!' },
  { pairId: 'oct', shapeLabel: '정팔각형', sides: 8, clue: '같은 변\n8개', hint: '정팔각형은 길이와 각이 모두 같은 변 8개 도형이에요!' },
  { pairId: 'dec', shapeLabel: '정십각형', sides: 10, clue: '같은 변\n10개', hint: '정십각형은 선분 10개의 길이가 모두 같아요!' },
  { pairId: 'diag', shapeLabel: '대각선', clue: '이웃 않은\n꼭짓점 선', hint: '대각선은 이웃하지 않은 두 꼭짓점을 이은 선분이에요!' },
  { pairId: 'poly', shapeLabel: '다각형', clue: '선분으로만\n둘러싼 도형', hint: '곡선 없이 곧은 선분으로만 둘러싸인 도형이 다각형이에요!' },
  { pairId: 'reg', shapeLabel: '정다각형', clue: '모든 변·각\n모두 같음', hint: '모든 변의 길이와 모든 각의 크기가 같은 도형이에요!' },
];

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

const EXTRA_STAGE_PAIRS: PairDef[] = [
  { pairId: 'sq-diag', shapeLabel: '정사각형', sides: 4, clue: '대각선 같음\n서로 수직', hint: '정사각형은 두 대각선의 길이가 같고 서로 수직으로 만나요!' },
  { pairId: 'rhomb', shapeLabel: '마름모', sides: 4, clue: '두 대각선\n서로 수직', hint: '마름모는 두 대각선이 서로 수직(90°)으로 만나요!' },
  { pairId: 'rect-d', shapeLabel: '직사각형', sides: 4, clue: '두 대각선\n길이 같음', hint: '직사각형은 두 대각선의 길이가 서로 같아요!' },
  { pairId: 'ang-5', shapeLabel: '정오각형', sides: 5, clue: '한 각 크기\n108°', hint: '정오각형은 540° ÷ 5 = 한 각이 108°예요!' },
  { pairId: 'ang-6', shapeLabel: '정육각형', sides: 6, clue: '한 각 크기\n120°', hint: '정육각형은 720° ÷ 6 = 한 각이 120°예요!' },
  { pairId: 'vtx-6', shapeLabel: '육각형\n한 꼭짓점', sides: 6, clue: '대각선\n3개 긋기', hint: '육각형의 한 꼭짓점에서는 대각선을 6 - 3 = 3개 그을 수 있어요!' },
];

function buildIceGrid(stageNum: number): (IceTile | null)[][] {
  // Stage 1 uses core 10 pairs; Stages 2..5 blend in quadrilateral-diagonal & polygon-angle pairs from 기본1·2·3!
  const activePairs =
    stageNum <= 1
      ? PAIR_POOL
      : [...PAIR_POOL.slice(0, 6), ...shuffle(EXTRA_STAGE_PAIRS).slice(0, 4)];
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
  const [gameStage, setGameStage] = useState(1);
  const [grid, setGrid] = useState<(IceTile | null)[][]>(() => buildIceGrid(1));
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [inspectPoly, setInspectPoly] = useState<{ label: string; sides: number } | null>(null);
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

  const speedMult = 1 + (gameStage - 1) * 0.18;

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
    const webgl = new WebGLStagePresenter(canvas, BOARD_W, TOTAL_H, 'water', dpr, '/assets/castle-bg.jpg');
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
      const timeSec = now * 0.001;
      const mult = 1 + (stageRef.current - 1) * 0.18;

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

    // Open interactive left-side diagonal drawing scratchpad whenever a polygon card is clicked!
    if (tile.kind === 'shape' && tile.sides && tile.sides >= 3) {
      setInspectPoly({ label: tile.label, sides: tile.sides });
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
        <span className="mine-mission-title">도형을 눌러 대각선을 직접 긋고 짝을 맞추세요!</span>
        <span className="mine-mission-count">⭐ {score}</span>
      </div>

      {/* Left-side Interactive Enlarged Polygon Diagonal Scratchpad Popup */}
      {inspectPoly &&
        createPortal(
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
                polygons={[{ id: `ice-${inspectPoly.label}`, label: inspectPoly.label, sides: inspectPoly.sides, stroke: '#38bdf8' }]}
              />
            </div>
          </aside>,
          document.body
        )}

      <div className="acid-stage unified-liquid-stage" style={{ height: `${TOTAL_H}px` }}>
        <img src="/assets/castle-bg.jpg" alt="" className="unified-stage-bg" draggable={false} />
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
                        points={regularPolyPoints(tile.sides)}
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
