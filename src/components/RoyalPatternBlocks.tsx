import React, { useEffect, useMemo, useRef, useState } from 'react';
import { sound } from '../game/audio';
import { buildComboPopup, computeComboBonus, type ComboPopupState } from '../game/combo';
import { BLOCK_META } from '../game/puzzles';
import type { BlockType } from '../game/types';
import { WebGLStagePresenter } from '../game/webglRenderer';
import { ComboHitOverlay } from './ComboHitOverlay';
import { GameIcon } from './GameIcon';
import { KingSprite } from './KingSprite';

interface UnitCell {
  id: string;
  cx: number;
  cy: number;
  up: boolean; // true = pointing up (0°), false = pointing down (180°)
}

interface PlacedPiece {
  uid: number;
  type: BlockType;
  cx: number;
  cy: number;
  rotation: number;
  cellIds: string[];
}

interface ValidPlacement {
  cx: number;
  cy: number;
  cellIds: string[];
}

interface PatternStageDef {
  id: string;
  badge: string;
  title: string;
  hint: string;
  viewBox: string;
  outlinePoints: string;
  palette: BlockType[];
  cells: UnitCell[];
}

interface Spark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  r: number;
  color: string;
}

const H = Math.sqrt(3) / 2;
const S = 34;
const TH = S * H; // 29.44486...

function getBlockPoly(type: BlockType): string {
  const h = TH;
  switch (type) {
    case 'hex':
      return `${-S},0 ${-S / 2},${-h} ${S / 2},${-h} ${S},0 ${S / 2},${h} ${-S / 2},${h}`;
    case 'trapezoid':
      return `${-S},${h / 2} ${-S / 2},${-h / 2} ${S / 2},${-h / 2} ${S},${h / 2}`;
    case 'parallelogram':
      return `${-S * 0.75},${h / 2} ${-S * 0.25},${-h / 2} ${S * 0.75},${-h / 2} ${S * 0.25},${h / 2}`;
    case 'triangle':
      return `0,${(-2 * h) / 3} ${S / 2},${h / 3} ${-S / 2},${h / 3}`;
  }
}

// Local unit-triangle decomposition of each pattern block at rotation 0°
const LOCAL_SUB_CELLS: Record<BlockType, Array<{ dx: number; dy: number; up: boolean }>> = {
  triangle: [{ dx: 0, dy: 0, up: true }],
  parallelogram: [
    { dx: -S * 0.25, dy: TH / 6, up: true },
    { dx: S * 0.25, dy: -TH / 6, up: false },
  ],
  trapezoid: [
    { dx: -S * 0.5, dy: TH / 6, up: true },
    { dx: 0, dy: -TH / 6, up: false },
    { dx: S * 0.5, dy: TH / 6, up: true },
  ],
  hex: [
    { dx: -S * 0.5, dy: -TH / 3, up: true },
    { dx: 0, dy: (-2 * TH) / 3, up: false },
    { dx: S * 0.5, dy: -TH / 3, up: true },
    { dx: -S * 0.5, dy: TH / 3, up: false },
    { dx: 0, dy: (2 * TH) / 3, up: true },
    { dx: S * 0.5, dy: TH / 3, up: false },
  ],
};

function getRotatedSubCells(type: BlockType, rotDeg: number): Array<{ dx: number; dy: number; up: boolean }> {
  const steps = ((Math.round(rotDeg / 60) % 6) + 6) % 6;
  const rad = (steps * 60 * Math.PI) / 180;
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  const flipUp = steps % 2 === 1;
  return LOCAL_SUB_CELLS[type].map((sc) => ({
    dx: sc.dx * c - sc.dy * s,
    dy: sc.dx * s + sc.dy * c,
    up: flipUp ? !sc.up : sc.up,
  }));
}

function findAllValidPlacements(
  type: BlockType,
  rotDeg: number,
  cells: UnitCell[],
  occupied: Set<string>
): ValidPlacement[] {
  const subs = getRotatedSubCells(type, rotDeg);
  const anchor = subs[0];
  const freeCells = cells.filter((c) => !occupied.has(c.id));
  const results: ValidPlacement[] = [];

  for (const fc of freeCells) {
    if (fc.up !== anchor.up) continue;
    const cx = fc.cx - anchor.dx;
    const cy = fc.cy - anchor.dy;
    const matchedIds: string[] = [];
    let ok = true;

    for (const sc of subs) {
      const tx = cx + sc.dx;
      const ty = cy + sc.dy;
      const found = freeCells.find(
        (cand) => cand.up === sc.up && Math.hypot(cand.cx - tx, cand.cy - ty) <= 3.0 && !matchedIds.includes(cand.id)
      );
      if (!found) {
        ok = false;
        break;
      }
      matchedIds.push(found.id);
    }

    if (ok) {
      results.push({ cx, cy, cellIds: matchedIds });
    }
  }
  return results;
}

// Unit-triangle lattice cell builders
const upCell = (id: string, cx: number, baseY: number): UnitCell => ({
  id,
  cx,
  cy: baseY - TH / 3,
  up: true,
});
const dnCell = (id: string, cx: number, topY: number): UnitCell => ({
  id,
  cx,
  cy: topY + TH / 3,
  up: false,
});

// 5 Free-Form Area-Fill Stages (ANY valid combination of pieces that fills 100% of the area succeeds!)
const PATTERN_STAGES: PatternStageDef[] = [
  {
    id: 'pb-1',
    badge: 'STAGE 1 / 5',
    title: '자유롭게 정육각형 면적 채우기!',
    hint: '사다리꼴 2개, 평행사변형 3개, 삼각형 6개 등 자유롭게 채워 보세요.',
    viewBox: '40 24 160 110',
    outlinePoints: `103,${(78 - TH).toFixed(2)} 137,${(78 - TH).toFixed(2)} 154,78 137,${(78 + TH).toFixed(2)} 103,${(78 + TH).toFixed(2)} 86,78`,
    palette: ['trapezoid', 'parallelogram', 'triangle'],
    cells: [
      upCell('h1', 103, 78),
      dnCell('h2', 120, 78 - TH),
      upCell('h3', 137, 78),
      dnCell('h4', 103, 78),
      upCell('h5', 120, 78 + TH),
      dnCell('h6', 137, 78),
    ],
  },
  {
    id: 'pb-2',
    badge: 'STAGE 2 / 5',
    title: '자유롭게 평행사변형 면적 채우기!',
    hint: '조각을 🔄 회전해 빈틈없이 채우세요! (놓은 조각을 누르면 취소)',
    viewBox: '36 28 168 106',
    outlinePoints: `91,48 159,48 125,${(48 + 2 * TH).toFixed(2)} 57,${(48 + 2 * TH).toFixed(2)}`,
    palette: ['trapezoid', 'parallelogram', 'triangle'],
    cells: [
      // Top band (4 unit triangles)
      upCell('p1', 91, 48 + TH),
      dnCell('p2', 108, 48),
      upCell('p3', 125, 48 + TH),
      dnCell('p4', 142, 48),
      // Bottom band (4 unit triangles)
      upCell('p5', 74, 48 + 2 * TH),
      dnCell('p6', 91, 48 + TH),
      upCell('p7', 108, 48 + 2 * TH),
      dnCell('p8', 125, 48 + TH),
    ],
  },
  {
    id: 'pb-3',
    badge: 'STAGE 3 / 5',
    title: '자유롭게 조각을 조합해 오각형 면적 채우기!',
    hint: '어떤 조합이든 오각형 면적(7칸)을 겹치지 않게 딱 채우면 성공이에요!',
    viewBox: '40 20 160 116',
    outlinePoints: `103,32 137,32 154,${(32 + TH).toFixed(2)} 120,${(32 + 3 * TH).toFixed(2)} 86,${(32 + TH).toFixed(2)}`,
    palette: ['trapezoid', 'parallelogram', 'triangle'],
    cells: [
      upCell('o1', 103, 32 + TH),
      dnCell('o2', 120, 32),
      upCell('o3', 137, 32 + TH),
      dnCell('o4', 103, 32 + TH),
      upCell('o5', 120, 32 + 2 * TH),
      dnCell('o6', 137, 32 + TH),
      dnCell('o7', 120, 32 + 2 * TH),
    ],
  },
  {
    id: 'pb-4',
    badge: 'STAGE 4 / 5',
    title: '자유롭게 성벽 탑 면적(10칸) 채우기!',
    hint: '사다리꼴·평행사변형·삼각형·정육각형을 자유롭게 조합해 채워 보세요!',
    viewBox: '34 28 172 106',
    outlinePoints: `69,48 171,48 154,${(48 + TH).toFixed(2)} 171,${(48 + 2 * TH).toFixed(2)} 69,${(48 + 2 * TH).toFixed(2)} 86,${(48 + TH).toFixed(2)}`,
    palette: ['hex', 'trapezoid', 'parallelogram', 'triangle'],
    cells: [
      // Top band (5 unit triangles)
      dnCell('t1', 86, 48),
      upCell('t2', 103, 48 + TH),
      dnCell('t3', 120, 48),
      upCell('t4', 137, 48 + TH),
      dnCell('t5', 154, 48),
      // Bottom band (5 unit triangles)
      upCell('t6', 86, 48 + 2 * TH),
      dnCell('t7', 103, 48 + TH),
      upCell('t8', 120, 48 + 2 * TH),
      dnCell('t9', 137, 48 + TH),
      upCell('t10', 154, 48 + 2 * TH),
    ],
  },
  {
    id: 'pb-5',
    badge: 'STAGE 5 / 5',
    title: '최종! 큰 정삼각형 면적(9칸) 자유롭게 채우기!',
    hint: '정삼각형·사다리꼴·평행사변형을 자유롭게 조합해 큰 삼각형을 빈틈없이 채우세요!',
    viewBox: '36 16 168 118',
    outlinePoints: `120,26 171,${(26 + 3 * TH).toFixed(2)} 69,${(26 + 3 * TH).toFixed(2)}`,
    palette: ['trapezoid', 'parallelogram', 'triangle'],
    cells: [
      upCell('b1', 120, 26 + TH),
      upCell('b2', 103, 26 + 2 * TH),
      dnCell('b3', 120, 26 + TH),
      upCell('b4', 137, 26 + 2 * TH),
      upCell('b5', 86, 26 + 3 * TH),
      dnCell('b6', 103, 26 + 2 * TH),
      upCell('b7', 120, 26 + 3 * TH),
      dnCell('b8', 137, 26 + 2 * TH),
      upCell('b9', 154, 26 + 3 * TH),
    ],
  },
];

const CANVAS_W = 472;
const CANVAS_H = 196;
let pieceUid = 0;

interface RoyalPatternBlocksProps {
  onComplete: (score: number, mistakes: number) => void;
  onDefeat: (score: number, mistakes: number) => void;
  onMistake: (msg: string) => void;
}

/**
 * 7th Game Mode: Free-Form Area-Exact Pattern Block Tiling (WebGL2 + 5 Stages + Combo HIT!)
 * Zero hardcoded solutions — ANY combination of pieces & rotations that fills 100% of the
 * polygon's area with zero overhang and zero overlap clears the stage!
 */
export const RoyalPatternBlocks: React.FC<RoyalPatternBlocksProps> = ({ onComplete: _onComplete, onDefeat, onMistake }) => {
  const [stageIdx, setStageIdx] = useState(0);
  const [selectedTool, setSelectedTool] = useState<BlockType>(PATTERN_STAGES[0].palette[0]);
  const [toolRotation, setToolRotation] = useState(0);
  const [hoverPos, setHoverPos] = useState<{ x: number; y: number } | null>(null);
  const [placed, setPlaced] = useState<PlacedPiece[]>([]);
  const [wrongPulse, setWrongPulse] = useState<{ x: number; y: number } | null>(null);
  const [score, setScore] = useState(0);
  const [threatPct, setThreatPct] = useState(12);
  const [cheer, setCheer] = useState(false);
  const [comboPopup, setComboPopup] = useState<ComboPopupState | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const sparksRef = useRef<Spark[]>([]);
  const threatRef = useRef(12);
  const stageIdxRef = useRef(0);
  const scoreRef = useRef(0);
  const mistakesRef = useRef(0);
  const streakRef = useRef(0);
  const comboIdRef = useRef(0);
  const doneRef = useRef(false);
  const nextTimerRef = useRef<number | null>(null);
  const cheerTimerRef = useRef<number | null>(null);
  const comboTimerRef = useRef<number | null>(null);
  const wrongTimerRef = useRef<number | null>(null);

  const stage = PATTERN_STAGES[stageIdx % PATTERN_STAGES.length];

  const occupiedSet = useMemo(() => {
    const s = new Set<string>();
    for (const p of placed) {
      for (const cid of p.cellIds) s.add(cid);
    }
    return s;
  }, [placed]);

  const validPlacements = useMemo(
    () => findAllValidPlacements(selectedTool, toolRotation, stage.cells, occupiedSet),
    [selectedTool, toolRotation, stage.cells, occupiedSet]
  );

  // Magnetic snap preview to the nearest valid exact-lattice placement!
  const snappedPreview = useMemo(() => {
    if (!hoverPos || validPlacements.length === 0) return null;
    let best: ValidPlacement | null = null;
    let bestD = 46;
    for (const vp of validPlacements) {
      const d = Math.hypot(vp.cx - hoverPos.x, vp.cy - hoverPos.y);
      if (d < bestD) {
        bestD = d;
        best = vp;
      }
    }
    return best;
  }, [hoverPos, validPlacements]);

  useEffect(() => { stageIdxRef.current = stageIdx; }, [stageIdx]);
  useEffect(() => { scoreRef.current = score; }, [score]);

  const rotateTool = (delta = 60) => {
    sound.playClick();
    setToolRotation((r) => (r + delta + 360) % 360);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'r' || e.key === 'R' || e.key === ' ') {
        e.preventDefault();
        setToolRotation((r) => (r + 60) % 360);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      if (nextTimerRef.current) window.clearTimeout(nextTimerRef.current);
      if (cheerTimerRef.current) window.clearTimeout(cheerTimerRef.current);
      if (comboTimerRef.current) window.clearTimeout(comboTimerRef.current);
      if (wrongTimerRef.current) window.clearTimeout(wrongTimerRef.current);
    };
  }, []);

  // WebGL2 Siege Ram Pressure Canvas
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = window.devicePixelRatio || 1;
    const webgl = new WebGLStagePresenter(canvas, CANVAS_W, CANVAS_H, 'door', dpr);
    const ctx = webgl.drawCtx;

    const ramImg = new Image();
    ramImg.src = '/assets/siege-ram-pillar.png';

    let rafId = 0;
    let last = performance.now();
    let uiTick = 0;

    const frame = (now: number) => {
      const dt = Math.min((now - last) / 1000, 0.035);
      last = now;
      const timeSec = now * 0.001;

      if (!doneRef.current) {
        const rate = 1.85 + stageIdxRef.current * 0.36;
        threatRef.current = Math.min(100, threatRef.current + rate * dt);
        if (threatRef.current >= 100) {
          doneRef.current = true;
          sound.playDefeat();
          onDefeat(scoreRef.current, mistakesRef.current);
        }
      }

      ctx.clearRect(0, 0, CANVAS_W, CANVAS_H);

      // Huge Medieval Iron-Clad Siege Ram Pillar swinging from ceiling chains toward the King!
      const ramX = CANVAS_W - 24 - (threatRef.current / 100) * 195;
      const swingX = Math.sin(timeSec * 4.2) * 7;
      const swingY = Math.abs(Math.cos(timeSec * 4.2)) * 2.5;
      const ramW = 285;
      const ramH = ramImg.complete && ramImg.naturalWidth > 0
        ? ramW * (ramImg.naturalHeight / ramImg.naturalWidth)
        : 98;
      const ramCenterY = 124 + swingY;

      // Twin forged iron ceiling chains attached to the pillar's two suspension rings
      const ring1X = ramX + swingX + ramW * 0.45;
      const ring2X = ramX + swingX + ramW * 0.78;
      const ringY = ramCenterY - ramH * 0.31;
      ctx.save();
      for (const rx of [ring1X, ring2X]) {
        ctx.strokeStyle = '#1e293b';
        ctx.lineWidth = 7;
        ctx.beginPath();
        ctx.moveTo(rx + swingX * 0.35, 0);
        ctx.lineTo(rx, ringY);
        ctx.stroke();
        ctx.strokeStyle = '#94a3b8';
        ctx.lineWidth = 3.2;
        ctx.setLineDash([7, 5]);
        ctx.beginPath();
        ctx.moveTo(rx + swingX * 0.35, 0);
        ctx.lineTo(rx, ringY);
        ctx.stroke();
        ctx.setLineDash([]);
      }

      // Menacing crimson heat glow when close to the King
      if (threatRef.current > 55) {
        const intensity = (threatRef.current - 55) / 45;
        const glow = ctx.createRadialGradient(ramX + swingX + 20, ramCenterY, 6, ramX + swingX + 20, ramCenterY, 64);
        glow.addColorStop(0, `rgba(239, 68, 68, ${(0.45 * intensity).toFixed(2)})`);
        glow.addColorStop(1, 'rgba(239, 68, 68, 0)');
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(ramX + swingX + 20, ramCenterY, 64, 0, Math.PI * 2);
        ctx.fill();
      }

      if (ramImg.complete && ramImg.naturalWidth > 0) {
        ctx.save();
        ctx.shadowColor = 'rgba(0, 0, 0, 0.72)';
        ctx.shadowBlur = 14;
        ctx.shadowOffsetY = 8;
        ctx.drawImage(ramImg, ramX + swingX, ramCenterY - ramH * 0.5, ramW, ramH);
        ctx.restore();
      }
      ctx.restore();

      const nextSparks: Spark[] = [];
      for (const sp of sparksRef.current) {
        sp.life += dt;
        if (sp.life >= sp.maxLife) continue;
        sp.vy += 280 * dt;
        sp.x += sp.vx * dt;
        sp.y += sp.vy * dt;
        ctx.save();
        ctx.globalAlpha = 1 - sp.life / sp.maxLife;
        ctx.fillStyle = sp.color;
        ctx.beginPath();
        ctx.arc(sp.x, sp.y, sp.r, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
        nextSparks.push(sp);
      }
      sparksRef.current = nextSparks;

      uiTick += dt;
      if (uiTick >= 0.16) {
        uiTick = 0;
        setThreatPct(Math.round(threatRef.current));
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

  const spawnBurst = (x: number, y: number, color: string) => {
    for (let i = 0; i < 14; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 60 + Math.random() * 140;
      sparksRef.current.push({
        x,
        y,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd - 40,
        life: 0,
        maxLife: 0.4 + Math.random() * 0.25,
        r: 2.5 + Math.random() * 3.5,
        color,
      });
    }
  };

  const toSvgPoint = (e: React.PointerEvent<SVGSVGElement>) => {
    const svg = svgRef.current;
    if (!svg) return null;
    const rect = svg.getBoundingClientRect();
    const [vx, vy, vw, vh] = stage.viewBox.split(' ').map(Number);
    return {
      x: vx + ((e.clientX - rect.left) / rect.width) * vw,
      y: vy + ((e.clientY - rect.top) / rect.height) * vh,
    };
  };

  const handleRemovePiece = (uid: number, e: React.PointerEvent) => {
    e.stopPropagation();
    if (doneRef.current || nextTimerRef.current) return;
    sound.playClick();
    setPlaced((prev) => prev.filter((p) => p.uid !== uid));
  };

  const handleSvgClick = (e: React.PointerEvent<SVGSVGElement>) => {
    if (doneRef.current || nextTimerRef.current) return;
    const pt = toSvgPoint(e);
    if (!pt) return;

    // Find nearest valid free-form lattice placement for the current shape & rotation
    let best: ValidPlacement | null = null;
    let bestD = 46;
    for (const vp of validPlacements) {
      const d = Math.hypot(vp.cx - pt.x, vp.cy - pt.y);
      if (d < bestD) {
        bestD = d;
        best = vp;
      }
    }

    if (best) {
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

      const newPiece: PlacedPiece = {
        uid: ++pieceUid,
        type: selectedTool,
        cx: best.cx,
        cy: best.cy,
        rotation: toolRotation,
        cellIds: best.cellIds,
      };
      const nextPlaced = [...placed, newPiece];
      setPlaced(nextPlaced);

      const areaGain = best.cellIds.length;
      const nextScore = scoreRef.current + areaGain * 60 + bonus;
      setScore(nextScore);
      threatRef.current = Math.max(4, threatRef.current - areaGain * 7);
      setThreatPct(Math.round(threatRef.current));
      spawnBurst(236, 110, BLOCK_META[selectedTool].color);

      setCheer(true);
      if (cheerTimerRef.current) window.clearTimeout(cheerTimerRef.current);
      cheerTimerRef.current = window.setTimeout(() => setCheer(false), 550);

      // WIN CHECK: 100% of polygon area filled with ZERO overhang & ZERO overlap!
      const newFilledCells = occupiedSet.size + areaGain;
      if (newFilledCells >= stage.cells.length) {
        sound.playRescue(3);
        const stageClearScore = nextScore + 250 + stageIdxRef.current * 50;
        setScore(stageClearScore);
        nextTimerRef.current = window.setTimeout(() => {
          nextTimerRef.current = null;
          const nextIdx = stageIdxRef.current + 1;
          setStageIdx(nextIdx);
          setPlaced([]);
          setSelectedTool(PATTERN_STAGES[nextIdx % PATTERN_STAGES.length].palette[0]);
          setToolRotation(0);
          threatRef.current = 12;
          setThreatPct(12);
        }, 550);
      }
    } else {
      mistakesRef.current += 1;
      sound.playError();
      setWrongPulse(pt);
      onMistake('도형 밖으로 삐져나가거나 겹쳐요! 🔄 회전하거나 빈 공간을 눌러 맞춰 보세요.');
      if (wrongTimerRef.current) window.clearTimeout(wrongTimerRef.current);
      wrongTimerRef.current = window.setTimeout(() => setWrongPulse(null), 420);
    }
  };

  const filledAreaPct = Math.round((occupiedSet.size / Math.max(1, stage.cells.length)) * 100);

  return (
    <div className="pattern-mode-root">
      <div className="mine-mission-bar">
        <span className="mine-mission-badge">STAGE {stageIdx + 1}</span>
        <span className="mine-mission-title">{stage.title}</span>
        <span className="mine-mission-count"><GameIcon name="star" size={16} /> {score}</span>
      </div>

      {/* Top Royal Siege Wall Chamber (WebGL2) */}
      <div className="pattern-siege-stage" style={{ height: `${CANVAS_H}px` }}>
        <img src="/assets/castle-bg.jpg" alt="" className="mine-bg-img" draggable={false} />
        <div className="door-dungeon-tint" />
        <KingSprite
          mood={cheer ? 'victory' : threatPct > 70 ? 'panic' : 'idle'}
          height={118}
          className="pattern-king"
        />
        <canvas ref={canvasRef} className="mine-physics-canvas" aria-hidden="true" />
        <ComboHitOverlay combo={comboPopup} />
      </div>

      {/* Free-Form Area-Exact Silhouette Tiling Board */}
      <div className="pattern-board-wrap">
        <p className="pattern-hint-line">💡 {stage.hint}</p>

        <svg
          ref={svgRef}
          viewBox={stage.viewBox}
          className="pattern-svg-board"
          aria-label="모양 조각 자유 채우기 성벽"
          onPointerMove={(e) => setHoverPos(toSvgPoint(e))}
          onPointerLeave={() => setHoverPos(null)}
          onPointerDown={handleSvgClick}
          onContextMenu={(e) => {
            e.preventDefault();
            rotateTool(60);
          }}
        >
          {/* Pure Outer Polygon Silhouette ONLY */}
          <polygon
            points={stage.outlinePoints}
            fill="rgba(15, 23, 42, 0.85)"
            stroke="#facc15"
            strokeWidth="3.2"
            strokeLinejoin="round"
          />

          {/* Freely Placed Pattern Pieces (click any placed piece to remove/undo!) */}
          {placed.map((piece) => {
            const meta = BLOCK_META[piece.type];
            return (
              <g
                key={piece.uid}
                transform={`translate(${piece.cx.toFixed(2)}, ${piece.cy.toFixed(2)}) rotate(${piece.rotation})`}
                onPointerDown={(e) => handleRemovePiece(piece.uid, e)}
                style={{ cursor: 'pointer' }}
              >
                <polygon
                  points={getBlockPoly(piece.type)}
                  fill={meta.color}
                  stroke={meta.stroke}
                  strokeWidth="2.4"
                  strokeLinejoin="round"
                />
              </g>
            );
          })}

          {/* Magnetic-Snapped Ghost Preview (bright green/white when valid fit, translucent red when invalid!) */}
          {hoverPos && (
            <g
              transform={`translate(${(snappedPreview ? snappedPreview.cx : hoverPos.x).toFixed(1)}, ${(
                snappedPreview ? snappedPreview.cy : hoverPos.y
              ).toFixed(1)}) rotate(${toolRotation})`}
              style={{ pointerEvents: 'none' }}
            >
              <polygon
                points={getBlockPoly(selectedTool)}
                fill={snappedPreview ? BLOCK_META[selectedTool].color : '#ef4444'}
                fillOpacity={snappedPreview ? 0.62 : 0.28}
                stroke={snappedPreview ? '#ffffff' : '#fca5a5'}
                strokeWidth="2.2"
                strokeDasharray="4 2"
                strokeLinejoin="round"
              />
            </g>
          )}

          {wrongPulse && (
            <circle
              cx={wrongPulse.x}
              cy={wrongPulse.y}
              r="14"
              fill="rgba(239, 68, 68, 0.35)"
              stroke="#f87171"
              strokeWidth="2.5"
              style={{ pointerEvents: 'none' }}
            />
          )}
        </svg>

        {/* Bottom Shape Palette + 60° Rotate Button */}
        <div className="pattern-palette-row">
          {stage.palette.map((bType) => {
            const meta = BLOCK_META[bType];
            const isSel = selectedTool === bType;
            return (
              <button
                key={bType}
                type="button"
                className={`pattern-tool-btn ${isSel ? 'is-active' : ''}`}
                onClick={() => {
                  if (isSel) {
                    rotateTool(60);
                  } else {
                    sound.playClick();
                    setSelectedTool(bType);
                  }
                }}
              >
                <svg viewBox="-42 -36 84 72" width="44" height="36" aria-hidden="true">
                  <g transform={`rotate(${isSel ? toolRotation : 0})`}>
                    <polygon points={getBlockPoly(bType)} fill={meta.color} stroke={meta.stroke} strokeWidth="3" />
                  </g>
                </svg>
                <span>{meta.label}</span>
              </button>
            );
          })}
          <button
            type="button"
            className="pattern-rotate-btn"
            onClick={() => rotateTool(60)}
            title="조각 60° 회전 (단축키 R 또는 우클릭)"
          >
            <strong>🔄 회전</strong>
            <span>{toolRotation}°</span>
          </button>
        </div>
      </div>

      <div className="mine-footer-bar">
        <div className="mine-stat-pill">🏰 공성 위협 {threatPct}%</div>
        <div className="mine-stat-pill" style={{ color: '#fde047', borderColor: 'rgba(250, 204, 21, 0.5)' }}>
          🧩 채운 면적 {filledAreaPct}% ({occupiedSet.size}/{stage.cells.length})
        </div>
      </div>
    </div>
  );
};
