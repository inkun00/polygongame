import { useGamePaused } from '../game/useGamePaused';
import React, { useEffect, useRef, useState } from 'react';
import { sound } from '../game/audio';
import { buildComboPopup, computeComboBonus, type ComboPopupState } from '../game/combo';
import { MetaballFluidRenderer } from '../game/fluidRenderer';
import { applySlopeAndLeveling, relaxCircles, resolveCircleAABB, resolveGridColumns } from '../game/physics2d';
import type { ShapeItem } from '../game/types';
import { WebGLStagePresenter } from '../game/webglRenderer';
import { ComboHitOverlay } from './ComboHitOverlay';
import { KingSprite } from './KingSprite';
import { MissionChangePopup } from './MissionChangePopup';
import { ShapeSvg } from './ShapeSvg';

interface AcidMission {
  id: string;
  badge: string;
  shapeName: string;
  shortTitle: string;
  prompt: string;
  wrongHint: string;
  filter: (s: ShapeItem) => boolean;
}

interface AcidTile {
  id: string;
  shape: ShapeItem;
  theme: 'red' | 'blue' | 'gold' | 'purple';
  isTarget: boolean;
  row: number;
  col: number;
  y: number;
  vy: number;
}

interface SlimeDrop {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  baseR: number;
  phase: number;
  escaped: boolean;
}

const COLS = 7;
const ROWS = 5;
const BOARD_W = 472;
const BASIN_H = 228;
const TILE_GAP = 4;
const TILE_SIZE = Math.floor((BOARD_W - 18 - (COLS - 1) * TILE_GAP) / COLS);
const CELL_STEP = TILE_SIZE + TILE_GAP;
const GRID_LEFT = Math.floor((BOARD_W - (COLS * TILE_SIZE + (COLS - 1) * TILE_GAP)) / 2);
const GRID_TOP = BASIN_H;
const TOTAL_H = BASIN_H + ROWS * TILE_SIZE + (ROWS - 1) * TILE_GAP + 44;

const POOL: Array<{ shape: Omit<ShapeItem, 'id' | 'label'>; theme: AcidTile['theme'] }> = [
  { shape: { svgType: 'triangle', isPolygon: true, isRegular: false, sides: 3, color: '#fde047' }, theme: 'gold' },
  { shape: { svgType: 'rect', isPolygon: true, isRegular: false, sides: 4, color: '#60a5fa' }, theme: 'blue' },
  { shape: { svgType: 'regular-pent', isPolygon: true, isRegular: true, sides: 5, color: '#f87171' }, theme: 'red' },
  { shape: { svgType: 'regular-hex', isPolygon: true, isRegular: true, sides: 6, color: '#c084fc' }, theme: 'purple' },
  { shape: { svgType: 'curved-rect', isPolygon: false, isRegular: false, sides: 0, color: '#fb7185' }, theme: 'red' },
  { shape: { svgType: 'heart', isPolygon: false, isRegular: false, sides: 0, color: '#f472b6' }, theme: 'purple' },
  { shape: { svgType: 'd-shape', isPolygon: false, isRegular: false, sides: 0, color: '#fbbf24' }, theme: 'gold' },
  { shape: { svgType: 'oval', isPolygon: false, isRegular: false, sides: 0, color: '#38bdf8' }, theme: 'blue' },
];

const ACID_MISSIONS: AcidMission[] = [
  {
    id: 'ac-nonpoly',
    badge: 'STAGE 1',
    shapeName: '다각형이 아닌 도형',
    shortTitle: '다각형 아닌 도형',
    prompt: '다각형이 아닌 도형을 부숴 초록 슬라임 배수로를 여세요!',
    wrongHint: '곡선이 섞인 다각형이 아닌 도형만 부수세요!',
    filter: (s) => !s.isPolygon,
  },
  {
    id: 'ac-tri-quad',
    badge: 'STAGE 2',
    shapeName: '삼각형 · 사각형',
    shortTitle: '삼각형·사각형 부수기',
    prompt: '삼각형·사각형을 깨 슬라임을 아래 파이프로 빼세요!',
    wrongHint: '변이 3개 또는 4개인 다각형만 부수세요!',
    filter: (s) => s.sides === 3 || s.sides === 4,
  },
  {
    id: 'ac-regular',
    badge: 'STAGE 3',
    shapeName: '정다각형',
    shortTitle: '정다각형 부수기',
    prompt: '정다각형만 깨 슬라임 배수구를 넓히세요!',
    wrongHint: '모든 변과 각이 같은 정다각형만 부수세요!',
    filter: (s) => s.isRegular,
  },
  {
    id: 'ac-pent-hex',
    badge: 'STAGE 4',
    shapeName: '오각형 · 육각형',
    shortTitle: '오각형·육각형 부수기',
    prompt: '오각형·육각형을 부숴 빠르게 슬라임을 빼내세요!',
    wrongHint: '변이 5개 또는 6개인 다각형만 부수세요!',
    filter: (s) => s.sides === 5 || s.sides === 6,
  },
  {
    id: 'ac-final-poly',
    badge: 'STAGE 5',
    shapeName: '다각형',
    shortTitle: '다각형 모두 부수기',
    prompt: '선분으로만 둘러싼 다각형을 모두 깨세요!',
    wrongHint: '곡선이 없는 다각형만 찾아 부수세요!',
    filter: (s) => s.isPolygon,
  },
];

let uid = 0;

function makeGrid(mission: AcidMission): (AcidTile | null)[][] {
  const g: (AcidTile | null)[][] = [];
  let count = 0;
  for (let r = 0; r < ROWS; r++) {
    const row: (AcidTile | null)[] = [];
    for (let c = 0; c < COLS; c++) {
      const pick = POOL[Math.floor(Math.random() * POOL.length)];
      const shape: ShapeItem = { ...pick.shape, id: `ac-${++uid}`, label: '' };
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
          id: `ac-${++uid}`,
          shape: { ...pick.shape, id: `ac-${uid}`, label: '' },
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

function collapseCols(grid: (AcidTile | null)[][]): (AcidTile | null)[][] {
  const next: (AcidTile | null)[][] = Array.from({ length: ROWS }, () => Array(COLS).fill(null));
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

interface RoyalAcidDrainProps {
  onComplete: (score: number, mistakes: number) => void;
  onDefeat?: (score: number, mistakes: number) => void;
  onMistake: (msg: string) => void;
}

export const RoyalAcidDrain: React.FC<RoyalAcidDrainProps> = ({ onComplete: _onComplete, onDefeat, onMistake }) => {
  const rankingOpen = useGamePaused();
  const [mIdx, setMIdx] = useState(0);
  const [grid, setGrid] = useState<(AcidTile | null)[][]>(() => makeGrid(ACID_MISSIONS[0]));
  const [wrongId, setWrongId] = useState<string | null>(null);
  const [drained, setDrained] = useState(0);
  const [showGuide, setShowGuide] = useState(true);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const gridRef = useRef<(AcidTile | null)[][]>(grid);
  const tileElsRef = useRef<Map<string, HTMLButtonElement>>(new Map());
  const dropsRef = useRef<SlimeDrop[]>([]);
  const scoreRef = useRef(0);
  const mistakesRef = useRef(0);
  const drainedRef = useRef(0);
  const doneRef = useRef(false);
  const contactTimerRef = useRef(0);
  const stageElapsedRef = useRef(0);
  const dangerRef = useRef(false);
  const [acidDanger, setAcidDanger] = useState(false);
  const [missionPopupOpen, setMissionPopupOpen] = useState(true);
  const [comboPopup, setComboPopup] = useState<ComboPopupState | null>(null);
  const pausedRef = useRef(true);
  const mIdxRef = useRef(0);
  const streakRef = useRef(0);
  const comboIdRef = useRef(0);
  const wrongTimerRef = useRef<number | null>(null);
  const nextTimerRef = useRef<number | null>(null);
  const comboTimerRef = useRef<number | null>(null);
  const mission = ACID_MISSIONS[mIdx % ACID_MISSIONS.length];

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

  // Pre-seed a fair, shallow glowing neon-green slime pool well below the stool top once on mount
  useEffect(() => {
    const arr: SlimeDrop[] = [];
    for (let i = 0; i < 28; i++) {
      const br = 8 + Math.random() * 4;
      arr.push({
        x: 24 + Math.random() * (BOARD_W - 185),
        y: 202 + Math.random() * 18,
        vx: (Math.random() - 0.5) * 20,
        vy: 0,
        r: br,
        baseR: br,
        phase: Math.random() * Math.PI * 2,
        escaped: false,
      });
    }
    dropsRef.current = arr;
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = window.devicePixelRatio || 1;
    const webgl = new WebGLStagePresenter(canvas, BOARD_W, TOTAL_H, 'slime', dpr);
    const ctx = webgl.drawCtx;

    let rafId = 0;
    let last = performance.now();
    let pourTick = 0;
    let uiTick = 0;
    const fluid = new MetaballFluidRenderer(BOARD_W, TOTAL_H);

    const getColFloorY = (col: number) => {
      if (col < 0 || col >= COLS) return BASIN_H;
      for (let r = 0; r < ROWS; r++) {
        const t = gridRef.current[r]?.[col];
        if (t) return GRID_TOP + t.y;
      }
      return TOTAL_H + 10;
    };

    const frame = (now: number) => {
      const dt = Math.min((now - last) / 1000, 0.035);
      last = now;
      if (pausedRef.current || rankingOpen.current) {
        rafId = requestAnimationFrame(frame);
        return;
      }

      // 1. Tile gravity physics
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

      // 2. Fair, steadily escalating neon-green acid pour (faster on higher stages!)
      if (!doneRef.current) {
        stageElapsedRef.current += dt;
        pourTick += dt;
        const elapsedSec = Math.min(35, stageElapsedRef.current);
        const stageFactor = 1 + mIdxRef.current * 0.14;
        const pourInterval = Math.max(0.24, (0.76 - elapsedSec * 0.011) / stageFactor);
        if (pourTick >= pourInterval && dropsRef.current.length < 165) {
          pourTick = 0;
          const br = 8 + Math.random() * 4;
          dropsRef.current.push({
            x: 68 + (Math.random() - 0.5) * 14,
            y: 70,
            vx: 20 + Math.random() * 34,
            vy: 140 + Math.random() * 35,
            r: br,
            baseR: br,
            phase: Math.random() * Math.PI * 2,
            escaped: false,
          });
        }
      }

      // 3. Slime fluid particle physics pouring straight into open grid channels (solid stool AABB + hydrostatic leveling)
      const drops = dropsRef.current;
      const STOOL_L = BOARD_W - 36 - 96; // 340
      const STOOL_R = BOARD_W - 36;      // 436
      const STOOL_T = BASIN_H - 56;      // 172
      const STOOL_B = BASIN_H;           // 228

      applySlopeAndLeveling(drops, dt, 240, 32, 10, BOARD_W - 10);

      const enforceAcidBounds = (d: typeof drops[number], updateVel: boolean) => {
        if (d.x - d.r < 10) {
          d.x = 10 + d.r;
          if (updateVel && d.vx < 0) d.vx = -d.vx * 0.4;
        }
        if (d.x + d.r > BOARD_W - 10) {
          d.x = BOARD_W - 10 - d.r;
          if (updateVel && d.vx > 0) d.vx = -d.vx * 0.4;
        }
        resolveCircleAABB(d, STOOL_L, STOOL_T, STOOL_R, STOOL_B, 0.15, 0.92);
        resolveGridColumns(d, GRID_LEFT, CELL_STEP, COLS, GRID_TOP, getColFloorY, 0.15, 0.92, updateVel);
      };

      const tSec = now * 0.001;
      for (const d of drops) {
        if (d.escaped) continue;
        // Organic living-slime squirm & breathing wiggle while resting or oozing
        d.vx += Math.sin(tSec * 3.9 + d.phase) * 32 * dt;
        if (Math.abs(d.vy) < 22) {
          d.vy -= Math.max(0, Math.sin(tSec * 5.1 + d.phase * 1.7)) * 24 * dt;
        }
        d.r = d.baseR * (1 + 0.12 * Math.sin(tSec * 4.6 + d.phase));

        d.vy += 580 * dt;
        d.x += d.vx * dt;
        d.y += d.vy * dt;

        enforceAcidBounds(d, true);

        if (d.y > TOTAL_H - 10) {
          d.escaped = true;
          drainedRef.current += 1;
        }
      }

      // Exact symmetric liquid-volume relaxation (0.5 split, full radius) + final de-overlap pass
      relaxCircles(drops, 4, (p) => enforceAcidBounds(p as typeof drops[number], false));
      dropsRef.current = drops.filter((d) => !d.escaped);

      // Render glowing neon-green acid/slime strictly clipped to upper basin + cleared empty grid cavities!
      ctx.clearRect(0, 0, BOARD_W, TOTAL_H);
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, BOARD_W, GRID_TOP);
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
      ctx.rect(0, GRID_TOP + ROWS * CELL_STEP, BOARD_W, TOTAL_H);
      ctx.clip();
      const squirmDrops = dropsRef.current.map((d) => ({
        x: d.x + Math.sin(tSec * 5.2 + d.phase) * 1.7,
        y: d.y + Math.cos(tSec * 4.3 + d.phase * 1.3) * 1.2,
        r: d.baseR * (1 + 0.14 * Math.sin(tSec * 4.8 + d.phase)),
      }));
      fluid.render(ctx, squirmDrops, 'slime', tSec, BOARD_W, TOTAL_H);
      ctx.restore();

      // 4. Real defeat condition when rising slime actually reaches the King on top of the grey stool!
      // Include a 2.2s stage-start grace period after closing the stage mission popup so new stages never insta-kill!
      if (!doneRef.current && stageElapsedRef.current > 2.2) {
        let touchingKing = false;
        let nearKing = false;
        for (let i = 0; i < dropsRef.current.length; i++) {
          const d = dropsRef.current[i];
          if (d.x >= STOOL_L - 8 && d.x <= STOOL_R + 8 && d.y > 100 && d.vy < 120) {
            const surfaceY = d.y - d.r;
            if (surfaceY <= STOOL_T - 4) touchingKing = true;
            else if (surfaceY <= STOOL_T + 14) nearKing = true;
          }
        }
        // Also trigger if basin fills dangerously high (overflowing clearly above stool top y=172)
        const basinHigh = dropsRef.current.filter((d) => d.y < STOOL_T - 12 && d.vy < 100).length >= 18;
        if (basinHigh) touchingKing = true;

        const nextDanger = touchingKing || nearKing;
        if (nextDanger !== dangerRef.current) {
          dangerRef.current = nextDanger;
          setAcidDanger(nextDanger);
        }

        if (touchingKing) {
          contactTimerRef.current += dt;
          if (contactTimerRef.current >= 0.45) {
            doneRef.current = true;
            if (nextTimerRef.current) window.clearTimeout(nextTimerRef.current);
            sound.playDefeat();
            onDefeat?.(scoreRef.current, mistakesRef.current);
          }
        } else {
          contactTimerRef.current = Math.max(0, contactTimerRef.current - dt * 0.4);
        }
      }

      uiTick += dt;
      if (uiTick > 0.2) {
        uiTick = 0;
        setDrained(drainedRef.current);
      }

      webgl.present(now * 0.001);
      rafId = requestAnimationFrame(frame);
    };

    rafId = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(rafId);
      webgl.dispose();
    };
  }, []);

  const handleTileClick = (tile: AcidTile) => {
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
      scoreRef.current += 50 + bonus;
      const working = gridRef.current.map((row) => row.map((c) => (c ? { ...c } : null)));
      working[tile.row][tile.col] = null;
      const collapsed = collapseCols(working);
      gridRef.current = collapsed;
      setGrid(collapsed);

      const rem = collapsed.flat().filter((t): t is AcidTile => Boolean(t && t.isTarget)).length;
      if (rem === 0) {
        sound.playRescue(2);
        nextTimerRef.current = window.setTimeout(() => {
          nextTimerRef.current = null;
          const nextIdx = mIdx + 1;
          const nextMission = ACID_MISSIONS[nextIdx % ACID_MISSIONS.length];
          scoreRef.current += 200 + nextIdx * 40;
          // Keep carved trenches while tiles remain, OR refill cleanly when board is nearly empty so endless stages never softlock!
          const surviving = gridRef.current.flat().filter(Boolean).length;
          let live: (AcidTile | null)[][];
          if (surviving < 10) {
            live = makeGrid(nextMission);
          } else {
            live = gridRef.current.map((row) =>
              row.map((cell) => (cell ? { ...cell, isTarget: nextMission.filter(cell.shape) } : null))
            );
            let targetCnt = live.flat().filter((t): t is AcidTile => Boolean(t && t.isTarget)).length;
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
          // Drain excess slime cleanly into a safe shallow left-basin pool on every new stage so Stage 2+ never insta-kills!
          const freshPool: SlimeDrop[] = [];
          for (let i = 0; i < 24; i++) {
            const br = 8 + Math.random() * 4;
            freshPool.push({
              x: 24 + Math.random() * (BOARD_W - 195),
              y: 204 + Math.random() * 16,
              vx: (Math.random() - 0.5) * 18,
              vy: 0,
              r: br,
              baseR: br,
              phase: Math.random() * Math.PI * 2,
              escaped: false,
            });
          }
          dropsRef.current = freshPool;
          contactTimerRef.current = 0;
          stageElapsedRef.current = 0;
          dangerRef.current = false;
          setAcidDanger(false);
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
      setWrongId(tile.id);
      onMistake(mission.wrongHint);
      if (wrongTimerRef.current) window.clearTimeout(wrongTimerRef.current);
      wrongTimerRef.current = window.setTimeout(() => setWrongId(null), 400);
    }
  };

  const remaining = grid.flat().filter((t): t is AcidTile => Boolean(t && t.isTarget)).length;

  return (
    <div className="acid-root">
      <div className="mine-mission-bar">
        <span className="mine-mission-badge">STAGE {mIdx + 1}</span>
        <span className="mine-mission-title" title={mission.prompt}>{mission.shortTitle}</span>
        <span className="mine-mission-count">남음 {remaining}</span>
      </div>

      <div className="acid-stage" style={{ height: `${TOTAL_H}px` }}>
        {/* Terracotta-orange brick chamber inspired by Bp1Q0aoHcmE */}
        <div className="acid-basin" style={{ height: `${BASIN_H}px` }}>
          <div className="acid-pipe-in">🧪</div>
          <div className="acid-pour-stream" aria-hidden="true" />
          <div className={`acid-stool ${acidDanger ? 'is-danger' : ''}`} />
          <KingSprite mood="panic" height={124} className="acid-king" />
          <ComboHitOverlay combo={comboPopup} />
        </div>

        {/* Wall-mounted physics polygon tile grid */}
        <div className="acid-grid" style={{ top: `${GRID_TOP}px`, height: `${TOTAL_H - GRID_TOP}px` }}>
          {Array.from({ length: ROWS }, (_, r) =>
            Array.from({ length: COLS }, (_, c) => (
              <div
                key={`as-${r}-${c}`}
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
          {grid.flat().filter((t): t is AcidTile => Boolean(t)).map((tile) => {
            const isGuideTarget =
              showGuide &&
              mIdx === 0 &&
              grid.flat().find((t): t is AcidTile => Boolean(t && t.isTarget))?.id === tile.id;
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

          {/* Bottom bar */}
        </div>

        <canvas ref={canvasRef} className="mine-physics-canvas" aria-hidden="true" />

        {missionPopupOpen && (
          <MissionChangePopup
            badge={`STAGE ${mIdx + 1}`}
            shapeName={mission.shapeName}
            prompt={mission.prompt}
            onConfirm={() => {
              sound.playClick();
              pausedRef.current = false;
              setMissionPopupOpen(false);
            }}
          />
        )}
      </div>

      <div className="mine-footer-bar">
        <div className="mine-stat-pill">🧪 배출된 슬라임 {drained}</div>
        <div className="mine-stat-pill" style={{ color: '#86efac', borderColor: '#4ade80' }}>
          ⬇ 하단 배수구 열림
        </div>
      </div>
    </div>
  );
};
