import { useGamePaused } from '../game/useGamePaused';
import React, { useEffect, useRef, useState } from 'react';
import { sound } from '../game/audio';
import { buildComboPopup, computeComboBonus, type ComboPopupState } from '../game/combo';
import { applySlopeAndLeveling, relaxCircles, resolveGridColumns } from '../game/physics2d';
import type { ShapeItem } from '../game/types';
import { WebGLStagePresenter } from '../game/webglRenderer';
import { ComboHitOverlay } from './ComboHitOverlay';
import { KingSprite } from './KingSprite';
import { MissionChangePopup } from './MissionChangePopup';
import { ShapeSvg } from './ShapeSvg';

interface MonsterMission {
  id: string;
  badge: string;
  shapeName: string;
  shortTitle: string;
  prompt: string;
  wrongHint: string;
  filter: (s: ShapeItem) => boolean;
}

interface DoorTile {
  id: string;
  shape: ShapeItem;
  theme: 'red' | 'gold' | 'green';
  isTarget: boolean;
  row: number;
  col: number;
  y: number;
  vy: number;
}

interface TanRock {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  escaped: boolean;
}

const COLS = 7;
const ROWS = 5;
const BOARD_W = 472;
const STAGE_H = 240;
const MAX_CLAW_OFFSET = 92;
const TILE_GAP = 4;
const TILE_SIZE = Math.floor((BOARD_W - 18 - (COLS - 1) * TILE_GAP) / COLS);
const CELL_STEP = TILE_SIZE + TILE_GAP;
const GRID_LEFT = Math.floor((BOARD_W - (COLS * TILE_SIZE + (COLS - 1) * TILE_GAP)) / 2);
const GRID_TOP = STAGE_H;
const TOTAL_H = STAGE_H + ROWS * TILE_SIZE + (ROWS - 1) * TILE_GAP + 18;

const POOL: Array<{ shape: Omit<ShapeItem, 'id' | 'label'>; theme: DoorTile['theme'] }> = [
  { shape: { svgType: 'regular-pent', isPolygon: true, isRegular: true, sides: 5, color: '#ef4444' }, theme: 'red' },
  { shape: { svgType: 'irregular-pent', isPolygon: true, isRegular: false, sides: 5, color: '#22c55e' }, theme: 'green' },
  { shape: { svgType: 'regular-hex', isPolygon: true, isRegular: true, sides: 6, color: '#eab308' }, theme: 'gold' },
  { shape: { svgType: 'irregular-hex', isPolygon: true, isRegular: false, sides: 6, color: '#22c55e' }, theme: 'green' },
  { shape: { svgType: 'rect', isPolygon: true, isRegular: false, sides: 4, color: '#eab308' }, theme: 'gold' },
  { shape: { svgType: 'regular-oct', isPolygon: true, isRegular: true, sides: 8, color: '#ef4444' }, theme: 'red' },
  { shape: { svgType: 'regular-tri', isPolygon: true, isRegular: true, sides: 3, color: '#22c55e' }, theme: 'green' },
];

const DOOR_MISSIONS: MonsterMission[] = [
  // STAGE 1~5: Simple side count only! (Grade 4-2 uses '변', never '모서리')
  {
    id: 'md-tri',
    badge: 'STAGE 1',
    shapeName: '삼각형 (변 3개)',
    shortTitle: '변 3개 · 삼각형',
    prompt: '변이 3개인 삼각형을 모두 부수세요!',
    wrongHint: '변이 3개인 삼각형만 찾아 부수세요!',
    filter: (s) => s.sides === 3,
  },
  {
    id: 'md-quad',
    badge: 'STAGE 2',
    shapeName: '사각형 (변 4개)',
    shortTitle: '변 4개 · 사각형',
    prompt: '변이 4개인 사각형을 모두 부수세요!',
    wrongHint: '변이 4개인 사각형만 찾아 부수세요!',
    filter: (s) => s.sides === 4,
  },
  {
    id: 'md-pent',
    badge: 'STAGE 3',
    shapeName: '오각형 (변 5개)',
    shortTitle: '변 5개 · 오각형',
    prompt: '변이 5개인 오각형을 모두 부수세요!',
    wrongHint: '변이 5개인 오각형만 찾아 부수세요!',
    filter: (s) => s.sides === 5,
  },
  {
    id: 'md-hex',
    badge: 'STAGE 4',
    shapeName: '육각형 (변 6개)',
    shortTitle: '변 6개 · 육각형',
    prompt: '변이 6개인 육각형을 모두 부수세요!',
    wrongHint: '변이 6개인 육각형만 찾아 부수세요!',
    filter: (s) => s.sides === 6,
  },
  {
    id: 'md-oct',
    badge: 'STAGE 5',
    shapeName: '팔각형 (변 8개)',
    shortTitle: '변 8개 · 팔각형',
    prompt: '변이 8개인 팔각형을 모두 부수세요!',
    wrongHint: '변이 8개인 팔각형만 찾아 부수세요!',
    filter: (s) => s.sides === 8,
  },

  // STAGE 6~10: Regular polygons & basic diagonal counts
  {
    id: 'md-reg',
    badge: 'STAGE 6',
    shapeName: '정다각형',
    shortTitle: '정다각형 부수기',
    prompt: '변과 각이 모두 같은 정다각형만 골라 부수세요!',
    wrongHint: '모든 변의 길이와 각의 크기가 같은 정다각형만 부수세요!',
    filter: (s) => s.isRegular,
  },
  {
    id: 'md-irreg',
    badge: 'STAGE 7',
    shapeName: '정다각형이 아닌 도형',
    shortTitle: '정다각형 아닌 도형',
    prompt: '정다각형이 아닌 다각형만 골라 부수세요!',
    wrongHint: '변이나 각의 크기가 서로 다른 다각형만 부수세요!',
    filter: (s) => s.isPolygon && !s.isRegular,
  },
  {
    id: 'md-diag0',
    badge: 'STAGE 8',
    shapeName: '대각선 0개 도형',
    shortTitle: '대각선 0개 도형',
    prompt: '대각선을 하나도 그을 수 없는(0개) 도형을 부수세요!',
    wrongHint: '대각선이 0개인 도형은 삼각형이에요!',
    filter: (s) => s.sides === 3,
  },
  {
    id: 'md-diag2',
    badge: 'STAGE 9',
    shapeName: '대각선 2개 도형',
    shortTitle: '대각선 2개 도형',
    prompt: '대각선이 모두 2개인 도형을 부수세요!',
    wrongHint: '대각선이 2개인 도형은 사각형이에요!',
    filter: (s) => s.sides === 4,
  },
  {
    id: 'md-diag5',
    badge: 'STAGE 10',
    shapeName: '대각선 5개 도형',
    shortTitle: '대각선 5개 도형',
    prompt: '대각선이 모두 5개인 도형을 부수세요!',
    wrongHint: '대각선이 5개인 도형은 오각형이에요!',
    filter: (s) => s.sides === 5,
  },

  // STAGE 11~15: Angles & advanced diagonals
  {
    id: 'md-angle90',
    badge: 'STAGE 11',
    shapeName: '네 각 모두 90° 도형',
    shortTitle: '네 각 모두 90° 도형',
    prompt: '네 각이 모두 직각(90°)인 도형을 모두 부수세요!',
    wrongHint: '네 각이 모두 직각(90°)인 직사각형을 찾으세요!',
    filter: (s) => s.svgType === 'rect',
  },
  {
    id: 'md-diag9',
    badge: 'STAGE 12',
    shapeName: '대각선 9개 도형',
    shortTitle: '대각선 9개 도형',
    prompt: '대각선이 모두 9개인 도형을 부수세요!',
    wrongHint: '대각선이 9개인 도형은 육각형이에요!',
    filter: (s) => s.sides === 6,
  },
  {
    id: 'md-angle60',
    badge: 'STAGE 13',
    shapeName: '한 각 60° 정다각형',
    shortTitle: '한 각 60° 정다각형',
    prompt: '한 각이 60°인 정다각형을 부수세요!',
    wrongHint: '세 각이 모두 60°인 정삼각형을 찾으세요!',
    filter: (s) => s.svgType === 'regular-tri',
  },
  {
    id: 'md-angle108',
    badge: 'STAGE 14',
    shapeName: '한 각 108° 정다각형',
    shortTitle: '한 각 108° 정다각형',
    prompt: '한 각의 크기가 108°인 정다각형을 부수세요!',
    wrongHint: '한 각이 108°(540°÷5)인 정오각형을 찾으세요!',
    filter: (s) => s.svgType === 'regular-pent',
  },
  {
    id: 'md-vdiag3',
    badge: 'STAGE 15',
    shapeName: '한 꼭짓점 대각선 3개',
    shortTitle: '한 꼭짓점 대각선 3개',
    prompt: '한 꼭짓점에서 대각선을 3개 그을 수 있는 도형은?',
    wrongHint: '한 꼭짓점 대각선이 3개인 도형은 육각형(6-3=3)이에요!',
    filter: (s) => s.sides === 6,
  },

  // STAGE 16~20+: Master angles, angle sums & high-order diagonals
  {
    id: 'md-angle120',
    badge: 'STAGE 16',
    shapeName: '한 각 120° 정다각형',
    shortTitle: '한 각 120° 정다각형',
    prompt: '한 각의 크기가 120°인 정다각형을 부수세요!',
    wrongHint: '한 각이 120°(720°÷6)인 정육각형을 찾으세요!',
    filter: (s) => s.svgType === 'regular-hex',
  },
  {
    id: 'md-angle135',
    badge: 'STAGE 17',
    shapeName: '한 각 135° 정다각형',
    shortTitle: '한 각 135° 정다각형',
    prompt: '한 각의 크기가 135°인 정다각형을 부수세요!',
    wrongHint: '한 각이 135°(1080°÷8)인 정팔각형을 찾으세요!',
    filter: (s) => s.svgType === 'regular-oct',
  },
  {
    id: 'md-diag20',
    badge: 'STAGE 18',
    shapeName: '대각선 20개 도형',
    shortTitle: '대각선 20개 도형',
    prompt: '대각선이 모두 20개인 도형을 부수세요!',
    wrongHint: '대각선이 20개인 도형은 팔각형이에요!',
    filter: (s) => s.sides === 8,
  },
  {
    id: 'md-sum180',
    badge: 'STAGE 19',
    shapeName: '각의 합 180° 다각형',
    shortTitle: '각의 합 180° 다각형',
    prompt: '모든 각의 합이 180°인 다각형을 부수세요!',
    wrongHint: '세 각의 합이 180°인 다각형은 삼각형이에요!',
    filter: (s) => s.sides === 3,
  },
  {
    id: 'md-sum360',
    badge: 'STAGE 20',
    shapeName: '각의 합 360° 다각형',
    shortTitle: '각의 합 360° 다각형',
    prompt: '모든 각의 합이 360°인 다각형을 부수세요!',
    wrongHint: '네 각의 합이 360°인 다각형은 사각형이에요!',
    filter: (s) => s.sides === 4,
  },
];

function getDoorMission(stageIdx: number): MonsterMission {
  if (stageIdx < DOOR_MISSIONS.length) return DOOR_MISSIONS[stageIdx];
  // STAGE 21+: Endless cycle through advanced missions (index 5..19, never drops back to trivial early stages!)
  const advPool = DOOR_MISSIONS.slice(5);
  return advPool[(stageIdx - DOOR_MISSIONS.length) % advPool.length];
}

function getDoorSwitchQuota(stageIdx: number): number {
  if (stageIdx <= 2) return Infinity; // Stage 1~3: clear ALL matching tiles
  if (stageIdx <= 5) return 4;        // Stage 4~6: switch every 4 tiles
  if (stageIdx <= 8) return 3;        // Stage 7~9: switch every 3 tiles
  if (stageIdx <= 12) return 2;       // Stage 10~13: switch every 2 tiles
  return 1;                           // Stage 14+: switch every 1 tile!
}

let uid = 0;

function makeGrid(mission: MonsterMission): (DoorTile | null)[][] {
  const g: (DoorTile | null)[][] = [];
  let count = 0;
  for (let r = 0; r < ROWS; r++) {
    const row: (DoorTile | null)[] = [];
    for (let c = 0; c < COLS; c++) {
      const pick = POOL[Math.floor(Math.random() * POOL.length)];
      const shape: ShapeItem = { ...pick.shape, id: `md-${++uid}`, label: '' };
      const isTarget = mission.filter(shape);
      if (isTarget) count++;
      row.push({ id: shape.id, shape, theme: pick.theme, isTarget, row: r, col: c, y: r * CELL_STEP, vy: 0 });
    }
    g.push(row);
  }
  if (count < 7) {
    const valids = POOL.filter((p) => mission.filter({ ...p.shape, id: '', label: '' }));
    let safety = 0;
    while (count < 8 && safety < 60 && valids.length > 0) {
      safety++;
      const r = Math.floor(Math.random() * ROWS);
      const c = Math.floor(Math.random() * COLS);
      const cur = g[r][c];
      if (cur && !cur.isTarget) {
        const pick = valids[Math.floor(Math.random() * valids.length)];
        g[r][c] = {
          id: `md-${++uid}`,
          shape: { ...pick.shape, id: `md-${uid}`, label: '' },
          theme: pick.theme,
          isTarget: true,
          row: r,
          col: c,
          y: r * CELL_STEP,
          vy: 0,
        };
        count++;
      }
    }
  }
  return g;
}

function collapseCols(grid: (DoorTile | null)[][]): (DoorTile | null)[][] {
  const next: (DoorTile | null)[][] = Array.from({ length: ROWS }, () => Array(COLS).fill(null));
  for (let c = 0; c < COLS; c++) {
    let w = ROWS - 1;
    for (let r = ROWS - 1; r >= 0; r--) {
      const t = grid[r][c];
      if (t) {
        next[w][c] = { ...t, row: w, col: c, vy: t.row !== w ? Math.max(t.vy, 60) : t.vy };
        w--;
      }
    }
  }
  return next;
}

interface RoyalMonsterDoorProps {
  onComplete: (score: number, mistakes: number) => void;
  onDefeat?: (score: number, mistakes: number) => void;
  onMistake: (msg: string) => void;
}

export const RoyalMonsterDoor: React.FC<RoyalMonsterDoorProps> = ({ onComplete: _onComplete, onDefeat, onMistake }) => {
  const rankingOpen = useGamePaused();
  const [mIdx, setMIdx] = useState(0);
  const [grid, setGrid] = useState<(DoorTile | null)[][]>(() => makeGrid(DOOR_MISSIONS[0]));
  const [wrongId, setWrongId] = useState<string | null>(null);
  const [clawOffset, setClawOffset] = useState(0); // 0 = far right, 85 = grabbing King (ONLY advances, never retreats!)
  const [doorX, setDoorX] = useState(146); // Movable retaining wall position (pushed right by rocks, pushed LEFT by clearing tiles!)
  const [wallDanger, setWallDanger] = useState(false);
  const [missionPopupOpen, setMissionPopupOpen] = useState(true);
  const pausedRef = useRef(true);
  const clearedInMissionRef = useRef(0);
  const [showGuide, setShowGuide] = useState(true);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const gridRef = useRef<(DoorTile | null)[][]>(grid);
  const tileElsRef = useRef<Map<string, HTMLButtonElement>>(new Map());
  const rocksRef = useRef<TanRock[]>([]);
  const clawRef = useRef(8);
  const doorXRef = useRef(146);
  const scoreRef = useRef(0);
  const mistakesRef = useRef(0);
  const doneRef = useRef(false);
  const dangerRef = useRef(false);
  const grabTimerRef = useRef(0);
  const [comboPopup, setComboPopup] = useState<ComboPopupState | null>(null);
  const mIdxRef = useRef(0);
  const streakRef = useRef(0);
  const comboIdRef = useRef(0);
  const wrongTimerRef = useRef<number | null>(null);
  const nextTimerRef = useRef<number | null>(null);
  const comboTimerRef = useRef<number | null>(null);
  const mission = getDoorMission(mIdx);

  useEffect(() => {
    gridRef.current = grid;
  }, [grid]);

  useEffect(() => {
    mIdxRef.current = mIdx;
  }, [mIdx]);

  useEffect(() => {
    return () => {
      if (wrongTimerRef.current) window.clearTimeout(wrongTimerRef.current);
      if (nextTimerRef.current) window.clearTimeout(nextTimerRef.current);
      if (comboTimerRef.current) window.clearTimeout(comboTimerRef.current);
    };
  }, []);

  // Pre-seed tan/brown boulder wall once on mount (keep door, boulders & advancing monster hand continuous!)
  useEffect(() => {
    const arr: TanRock[] = [];
    for (let i = 0; i < 85; i++) {
      const t = Math.random();
      arr.push({
        x: 16 + t * 145,
        y: STAGE_H - 14 - Math.pow(1 - t, 0.7) * Math.random() * 155,
        vx: (Math.random() - 0.5) * 16,
        vy: 0,
        r: 10.5 + Math.random() * 4.5,
        escaped: false,
      });
    }
    rocksRef.current = arr;
    clawRef.current = 8;
    doorXRef.current = 146;
    setClawOffset(8);
    setDoorX(146);
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = window.devicePixelRatio || 1;
    const webgl = new WebGLStagePresenter(canvas, BOARD_W, TOTAL_H, 'door', dpr);
    const ctx = webgl.drawCtx;

    let rafId = 0;
    let last = performance.now();
    let uiAccum = 0;
    let rockSpawnTick = 0;
    let handEl = document.querySelector<HTMLImageElement>('.door-monster-hand');

    const getColFloorY = (col: number) => {
      if (col < 0 || col >= COLS) return STAGE_H;
      for (let r = 0; r < ROWS; r++) {
        const t = gridRef.current[r]?.[col];
        if (t) return GRID_TOP + t.y;
      }
      return TOTAL_H - 8;
    };

    const frame = (now: number) => {
      const dt = Math.min((now - last) / 1000, 0.035);
      last = now;
      if (pausedRef.current || rankingOpen.current) {
        rafId = requestAnimationFrame(frame);
        return;
      }

      // Tile gravity physics
      const gGrid = gridRef.current;
      for (let r = 0; r < ROWS; r++) {
        for (let c = 0; c < COLS; c++) {
          const t = gGrid[r]?.[c];
          if (!t) continue;
          const targetY = t.row * CELL_STEP;
          if (t.y < targetY || t.vy !== 0) {
            t.vy += 2200 * dt;
            t.y += t.vy * dt;
            if (t.y >= targetY) {
              t.y = targetY;
              t.vy = t.vy > 180 ? -t.vy * 0.2 : 0;
            }
          }
          const el = tileElsRef.current.get(t.id);
          if (el) el.style.transform = `translate3d(0, ${t.y.toFixed(1)}px, 0)`;
        }
      }

      // Monster hand ONLY advances leftward — never retreats! Speed escalates with every endless stage!
      if (!doneRef.current) {
        const stageMult = 1 + mIdxRef.current * 0.16;
        clawRef.current = Math.min(MAX_CLAW_OFFSET, clawRef.current + 0.85 * stageMult * dt);
        doorXRef.current = Math.min(248, doorXRef.current + 2.4 * stageMult * dt);
        uiAccum += dt;
        if (uiAccum >= 0.06) {
          uiAccum = 0;
          setClawOffset(clawRef.current);
          setDoorX(doorXRef.current);
        }
        // Shift monster hand vertically to actively menace the King
        if (!handEl) handEl = document.querySelector<HTMLImageElement>('.door-monster-hand');
        if (handEl) {
          const bobY = Math.sin(now * 0.0032) * 16;
          handEl.style.transform = `translateY(${bobY.toFixed(1)}px)`;
        }

        // Check real visible contact between the monster claw fingertip and the King's back/cape
        const kingEl = document.querySelector<HTMLElement>('.door-king');
        if (handEl && kingEl) {
          const hRect = handEl.getBoundingClientRect();
          const kRect = kingEl.getBoundingClientRect();
          // Account for transparent sprite padding (~16px left of claw tip, ~32px right of king's cape)
          // The board scales on small screens. Compare offsets in board coordinates.
          const scale = kRect.width / kingEl.offsetWidth || 1;
          const gap = (hRect.left - kRect.right) / scale + 16 + 32;
          const isNear = gap <= 26;
          if (isNear !== dangerRef.current) {
            dangerRef.current = isNear;
            setWallDanger(isNear);
          }
          if (gap <= 0) {
            grabTimerRef.current += dt;
            if (grabTimerRef.current >= 0.16) {
              doneRef.current = true;
              if (nextTimerRef.current) window.clearTimeout(nextTimerRef.current);
              sound.playDefeat();
              onDefeat?.(scoreRef.current, mistakesRef.current);
            }
          } else {
            grabTimerRef.current = Math.max(0, grabTimerRef.current - dt * 0.5);
          }
        }

        // Drop new tan boulders from the upper-left ceiling over time!
        rockSpawnTick += dt;
        const aliveRocks = rocksRef.current.filter((r) => !r.escaped).length;
        if (rockSpawnTick >= 1.5 && aliveRocks < 135) {
          rockSpawnTick = 0;
          for (let i = 0; i < 2; i++) {
            rocksRef.current.push({
              x: 24 + Math.random() * 125,
              y: -10 - Math.random() * 16,
              vx: (Math.random() - 0.5) * 28,
              vy: 95 + Math.random() * 35,
              r: 10.5 + Math.random() * 4.5,
              escaped: false,
            });
          }
        }
      }

      // Tan boulder physics pouring in from the LEFT up to the full-height retaining wall!
      const rocks = rocksRef.current;
      const wallRightBound = Math.max(84, doorXRef.current);
      const DOOR_TOP_Y = 0;
      let wallPressCount = 0;

      applySlopeAndLeveling(rocks, dt, 130, 32, 10, wallRightBound);

      const enforceDoorBounds = (b: typeof rocks[number], updateVel: boolean, countPress: boolean) => {
        if (b.x - b.r < 10) {
          b.x = 10 + b.r;
          if (updateVel && b.vx < 0) b.vx = -b.vx * 0.3;
        }
        // Only collide with the actual wooden door vertical face (y in [DOOR_TOP_Y, STAGE_H])
        if (b.y < STAGE_H && b.y + b.r > DOOR_TOP_Y && b.x + b.r >= wallRightBound - 1) {
          if (countPress) wallPressCount++;
          b.x = wallRightBound - b.r;
          if (updateVel && b.vx > 0) b.vx = -b.vx * 0.3;
        }
        resolveGridColumns(b, GRID_LEFT, CELL_STEP, COLS, GRID_TOP, getColFloorY, 0.14, 0.9, updateVel);
      };

      for (const b of rocks) {
        if (b.escaped) continue;
        b.vy += 600 * dt;
        b.x += b.vx * dt;
        b.y += b.vy * dt;
        enforceDoorBounds(b, true, true);
        if (b.y > TOTAL_H + 18) b.escaped = true;
      }

      // Exact symmetric solid-volume relaxation (0.5 split, full radius) + final de-overlap pass
      relaxCircles(rocks, 4, (p) => enforceDoorBounds(p as typeof rocks[number], false, false));

      // Extra boulder pressure physically accelerates the wooden wall rightward!
      if (!doneRef.current && wallPressCount > 0) {
        doorXRef.current = Math.min(248, doorXRef.current + Math.min(18, wallPressCount * 0.9) * dt);
      }

      // Render tan boulders strictly clipped to LEFT of the full-height retaining wall + cleared empty grid cavities!
      ctx.clearRect(0, 0, BOARD_W, TOTAL_H);
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, wallRightBound, GRID_TOP);
      for (let r = 0; r < ROWS; r++) {
        for (let c = 0; c < COLS; c++) {
          if (!gridRef.current[r]?.[c]) {
            ctx.rect(
              GRID_LEFT + c * CELL_STEP - 2,
              GRID_TOP + r * CELL_STEP - 2,
              TILE_SIZE + 4,
              TILE_SIZE + 4
            );
          }
        }
      }
      ctx.clip();
      for (const b of rocks) {
        if (b.escaped) continue;
        const grad = ctx.createRadialGradient(b.x - b.r * 0.3, b.y - b.r * 0.3, b.r * 0.1, b.x, b.y, b.r * 1.15);
        grad.addColorStop(0, '#d6a97a');
        grad.addColorStop(0.6, '#92623a');
        grad.addColorStop(1, '#4e311a');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = 'rgba(40, 22, 10, 0.72)';
        ctx.lineWidth = 1.4;
        ctx.stroke();
      }
      ctx.restore();

      webgl.present(now * 0.001);
      rafId = requestAnimationFrame(frame);
    };

    rafId = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(rafId);
      webgl.dispose();
    };
  }, []);

  const handleTileClick = (tile: DoorTile) => {
    if (pausedRef.current || doneRef.current || nextTimerRef.current) return;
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
      scoreRef.current += 80 + bonus;
      // Clearing a puzzle tile pushes the wooden wall & King LEFT away from the monster hand!
      // Monster hand NEVER moves backward!
      doorXRef.current = Math.max(84, doorXRef.current - 22);
      setDoorX(doorXRef.current);

      const working = gridRef.current.map((row) => row.map((c) => (c ? { ...c } : null)));
      working[tile.row][tile.col] = null;
      const collapsed = collapseCols(working);
      gridRef.current = collapsed;
      setGrid(collapsed);

      const rem = collapsed.flat().filter((t): t is DoorTile => Boolean(t && t.isTarget)).length;
      clearedInMissionRef.current += 1;
      const shouldSwitchEarly = rem > 0 && clearedInMissionRef.current >= getDoorSwitchQuota(mIdx);

      if (rem === 0 || shouldSwitchEarly) {
        clearedInMissionRef.current = 0;
        sound.playRescue(2);
        nextTimerRef.current = window.setTimeout(() => {
          nextTimerRef.current = null;
          const nextIdx = mIdx + 1;
          const nextMission = getDoorMission(nextIdx);
          scoreRef.current += 200 + nextIdx * 40;
          // Keep existing board while enough tiles remain, OR refill cleanly when board is nearly empty so endless stages never softlock!
          const surviving = gridRef.current.flat().filter(Boolean).length;
          let live: (DoorTile | null)[][];
          if (surviving < 10) {
            live = makeGrid(nextMission);
          } else {
            live = gridRef.current.map((row) =>
              row.map((cell) => (cell ? { ...cell, isTarget: nextMission.filter(cell.shape) } : null))
            );
            let targetCnt = live.flat().filter((t): t is DoorTile => Boolean(t && t.isTarget)).length;
            const valids = POOL.filter((p) => nextMission.filter({ ...p.shape, id: '', label: '' }));
            if (targetCnt < 4 && valids.length > 0) {
              for (let r = 0; r < ROWS && targetCnt < 5; r++) {
                for (let c = 0; c < COLS && targetCnt < 5; c++) {
                  const cur = live[r][c];
                  if (cur && !cur.isTarget) {
                    const pick = valids[targetCnt % valids.length];
                    live[r][c] = {
                      ...cur,
                      shape: { ...pick.shape, id: cur.id, label: '' },
                      theme: pick.theme,
                      isTarget: true,
                    };
                    targetCnt++;
                  }
                }
              }
            }
            if (targetCnt === 0) {
              live = makeGrid(nextMission);
            }
          }
          // Reward clearing a stage by pushing the retaining wall solidly leftward (monster hand still never retreats!)
          doorXRef.current = Math.max(84, doorXRef.current - 34);
          setDoorX(doorXRef.current);
          grabTimerRef.current = 0;
          dangerRef.current = false;
          setWallDanger(false);
          gridRef.current = live;
          setMIdx(nextIdx);
          setGrid(live);
          pausedRef.current = true;
          setMissionPopupOpen(true);
        }, 450);
      }
    } else {
      streakRef.current = 0;
      setComboPopup(null);
      sound.playError();
      mistakesRef.current += 1;
      // On wrong tile, rocks surge right & monster hand lunges closer!
      doorXRef.current = Math.min(248, doorXRef.current + 12);
      setDoorX(doorXRef.current);
      clawRef.current = Math.min(MAX_CLAW_OFFSET, clawRef.current + 8);
      setClawOffset(clawRef.current);
      setWrongId(tile.id);
      onMistake(mission.wrongHint);
      if (wrongTimerRef.current) window.clearTimeout(wrongTimerRef.current);
      wrongTimerRef.current = window.setTimeout(() => setWrongId(null), 400);
    }
  };

  const remaining = grid.flat().filter((t): t is DoorTile => Boolean(t && t.isTarget)).length;
  const switchQuota = getDoorSwitchQuota(mIdx);
  const displayRemaining = Number.isFinite(switchQuota)
    ? Math.min(remaining, Math.max(0, switchQuota - clearedInMissionRef.current))
    : remaining;

  return (
    <div className="door-root">
      <div className="mine-mission-bar">
        <span className="mine-mission-badge">STAGE {mIdx + 1}</span>
        <span className="mine-mission-title" title={mission.prompt}>{mission.shortTitle}</span>
        <span className="mine-mission-count">남음 {displayRemaining}</span>
      </div>

      <div className="door-stage" style={{ height: `${TOTAL_H}px` }}>
        <div className="door-dungeon" style={{ height: `${STAGE_H}px` }}>
          <img src="/assets/castle-bg.webp" alt="" className="mine-bg-img" draggable={false} />
          <div className="door-dungeon-tint" />
          <div className={`door-wood-door ${wallDanger ? 'is-danger' : ''}`} style={{ left: `${doorX}px` }} />
          <KingSprite
            mood="push"
            height={134}
            className="door-king is-flip-x"
            style={{ left: `${doorX + 24}px` }}
          />
          <img
            src="/assets/monster-hand.webp"
            alt="괴물 손"
            className="door-monster-hand"
            style={{ right: `${-78 + clawOffset * 1.15}px` }}
            draggable={false}
          />
          <ComboHitOverlay combo={comboPopup} />
        </div>

        {/* Cream tile grid matching vzHk7GitEOc! */}
        <div className="door-grid" style={{ top: `${GRID_TOP}px`, height: `${TOTAL_H - GRID_TOP}px` }}>
          {Array.from({ length: ROWS }, (_, r) =>
            Array.from({ length: COLS }, (_, c) => (
              <div
                key={`ds-${r}-${c}`}
                className="rm-slot-cream"
                style={{
                  left: `${GRID_LEFT + c * CELL_STEP}px`,
                  top: `${r * CELL_STEP}px`,
                  width: `${TILE_SIZE}px`,
                  height: `${TILE_SIZE}px`,
                }}
              />
            ))
          )}
          {grid.flat().filter((t): t is DoorTile => Boolean(t)).map((tile) => {
            const isGuideTarget =
              showGuide &&
              mIdx === 0 &&
              grid.flat().find((t): t is DoorTile => Boolean(t && t.isTarget))?.id === tile.id;
            return (
              <button
                key={tile.id}
                ref={(el) => {
                  if (el) tileElsRef.current.set(tile.id, el);
                  else tileElsRef.current.delete(tile.id);
                }}
                type="button"
                disabled={missionPopupOpen}
                onClick={() => handleTileClick(tile)}
                style={{
                  left: `${GRID_LEFT + tile.col * CELL_STEP}px`,
                  top: '0px',
                  width: `${TILE_SIZE}px`,
                  height: `${TILE_SIZE}px`,
                  transform: `translate3d(0, ${tile.y.toFixed(1)}px, 0)`,
                }}
                className={`rm-tile rm-tile--${tile.theme} ${wrongId === tile.id ? 'is-wrong' : ''}`}
              >
                <span className="rm-tile-gloss" />
                <ShapeSvg type={tile.shape.svgType} fill="rgba(255,255,255,0.95)" stroke="rgba(15,23,42,0.55)" size={Math.floor(TILE_SIZE * 0.68)} />
                {isGuideTarget && <span className="guide-hand" aria-hidden="true">👆</span>}
              </button>
            );
          })}
        </div>

        <canvas ref={canvasRef} className="mine-physics-canvas" aria-hidden="true" />

        {missionPopupOpen && (
          <MissionChangePopup
            badge={`STAGE ${mIdx + 1}`}
            shapeName={mission.shapeName}
            prompt={Number.isFinite(switchQuota)
              ? `${mission.shapeName} 타일을 ${displayRemaining}개 골라 부수세요!`
              : mission.prompt}
            onConfirm={() => {
              sound.playClick();
              pausedRef.current = false;
              setMissionPopupOpen(false);
            }}
          />
        )}
      </div>

      <div className="mine-footer-bar">
        <div className="mine-stat-pill">👹 괴물 위험도 {Math.round((clawOffset / MAX_CLAW_OFFSET) * 100)}%</div>
        <div className="mine-stat-pill" style={{ color: '#fde047', borderColor: '#facc15' }}>
          🚪 문지기 방어 중
        </div>
      </div>
    </div>
  );
};
