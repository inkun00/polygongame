import { useGamePaused } from '../game/useGamePaused';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { sound } from '../game/audio';
import { buildComboPopup, computeComboBonus, type ComboPopupState } from '../game/combo';
import { WebGLStagePresenter } from '../game/webglRenderer';
import { ComboHitOverlay } from './ComboHitOverlay';
import { GameIcon } from './GameIcon';
import { KingSprite } from './KingSprite';

type PatternPieceType =
  | 'triangle'
  | 'parallelogram'
  | 'trapezoid'
  | 'bigTriangle'
  | 'longPara'
  | 'wideTrapezoid'
  | 'hex';

const PIECE_META: Record<PatternPieceType, { label: string; color: string; stroke: string; cells: number }> = {
  triangle: { label: '정삼각형', color: '#22c55e', stroke: '#bbf7d0', cells: 1 },
  parallelogram: { label: '평행사변형', color: '#3b82f6', stroke: '#bfdbfe', cells: 2 },
  trapezoid: { label: '사다리꼴', color: '#ec4899', stroke: '#fbcfe8', cells: 3 },
  bigTriangle: { label: '큰 삼각형', color: '#14b8a6', stroke: '#99f6e4', cells: 4 },
  longPara: { label: '긴 평행사변형', color: '#f97316', stroke: '#fed7aa', cells: 4 },
  wideTrapezoid: { label: '긴 사다리꼴', color: '#a855f7', stroke: '#e9d5ff', cells: 5 },
  hex: { label: '정육각형', color: '#eab308', stroke: '#fef08a', cells: 6 },
};

interface UnitCell {
  id: string;
  cx: number;
  cy: number;
  up: boolean; // true = pointing up (0°), false = pointing down (180°)
}

interface PlacedPiece {
  uid: number;
  points: number;
  threatRelief: number;
  type: PatternPieceType;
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
  title: string;
  hint: string;
  viewBox: string;
  outlinePoints: string;
  palette: PatternPieceType[];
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

function getBlockPoly(type: PatternPieceType): string {
  const h = TH;
  switch (type) {
    case 'hex':
      return `${-S},0 ${-S / 2},${-h} ${S / 2},${-h} ${S},0 ${S / 2},${h} ${-S / 2},${h}`;
    case 'wideTrapezoid':
      return `${-S * 1.5},${h / 2} ${-S},${-h / 2} ${S},${-h / 2} ${S * 1.5},${h / 2}`;
    case 'longPara':
      return `${-S * 1.25},${h / 2} ${-S * 0.75},${-h / 2} ${S * 1.25},${-h / 2} ${S * 0.75},${h / 2}`;
    case 'bigTriangle':
      return `0,${(-4 * h) / 3} ${S},${(2 * h) / 3} ${-S},${(2 * h) / 3}`;
    case 'trapezoid':
      return `${-S},${h / 2} ${-S / 2},${-h / 2} ${S / 2},${-h / 2} ${S},${h / 2}`;
    case 'parallelogram':
      return `${-S * 0.75},${h / 2} ${-S * 0.25},${-h / 2} ${S * 0.75},${-h / 2} ${S * 0.25},${h / 2}`;
    case 'triangle':
      return `0,${(-2 * h) / 3} ${S / 2},${h / 3} ${-S / 2},${h / 3}`;
  }
}

// Local unit-triangle decomposition of all 7 pattern block types at rotation 0°
const LOCAL_SUB_CELLS: Record<PatternPieceType, Array<{ dx: number; dy: number; up: boolean }>> = {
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
  bigTriangle: [
    { dx: 0, dy: (-2 * TH) / 3, up: true },
    { dx: -S * 0.5, dy: TH / 3, up: true },
    { dx: 0, dy: 0, up: false },
    { dx: S * 0.5, dy: TH / 3, up: true },
  ],
  longPara: [
    { dx: -S * 0.75, dy: TH / 6, up: true },
    { dx: -S * 0.25, dy: -TH / 6, up: false },
    { dx: S * 0.25, dy: TH / 6, up: true },
    { dx: S * 0.75, dy: -TH / 6, up: false },
  ],
  wideTrapezoid: [
    { dx: -S, dy: TH / 6, up: true },
    { dx: -S * 0.5, dy: -TH / 6, up: false },
    { dx: 0, dy: TH / 6, up: true },
    { dx: S * 0.5, dy: -TH / 6, up: false },
    { dx: S, dy: TH / 6, up: true },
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

function getRotatedSubCells(type: PatternPieceType, rotDeg: number): Array<{ dx: number; dy: number; up: boolean }> {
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
  type: PatternPieceType,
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

// Exact triangular-lattice cell geometry & automatic outer-boundary extractor!
type LatticeCoord = [number, number, boolean];

function latPt(r: number, c: number): [number, number] {
  return [(c + r * 0.5) * S, r * TH];
}

function triVerts(r: number, c: number, up: boolean): [[number, number], [number, number], [number, number]] {
  if (up) {
    return [
      [r, c + 1],
      [r + 1, c + 1],
      [r + 1, c],
    ];
  }
  return [
    [r, c],
    [r, c + 1],
    [r + 1, c],
  ];
}

function buildLatticeStage(
  id: string,
  title: string,
  hint: string,
  palette: PatternPieceType[],
  rawCoords: LatticeCoord[]
): PatternStageDef {
  const seen = new Set<string>();
  const coords: LatticeCoord[] = [];
  for (const co of rawCoords) {
    const k = `${co[0]},${co[1]},${co[2] ? 1 : 0}`;
    if (!seen.has(k)) {
      seen.add(k);
      coords.push(co);
    }
  }

  const edgeMap = new Map<string, { from: [number, number]; to: [number, number] }>();
  const cells: UnitCell[] = [];
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;

  coords.forEach(([r, c, up], idx) => {
    const vs = triVerts(r, c, up);
    const pts = vs.map(([vr, vc]) => latPt(vr, vc));
    let cx = 0;
    let cy = 0;
    for (const [px, py] of pts) {
      cx += px;
      cy += py;
      if (px < minX) minX = px;
      if (px > maxX) maxX = px;
      if (py < minY) minY = py;
      if (py > maxY) maxY = py;
    }
    cells.push({ id: `${id}-c${idx}`, cx: cx / 3, cy: cy / 3, up });

    for (let e = 0; e < 3; e++) {
      const a = vs[e];
      const b = vs[(e + 1) % 3];
      const revKey = `${b[0]},${b[1]}->${a[0]},${a[1]}`;
      if (edgeMap.has(revKey)) {
        edgeMap.delete(revKey);
      } else {
        edgeMap.set(`${a[0]},${a[1]}->${b[0]},${b[1]}`, { from: a, to: b });
      }
    }
  });

  const nextByFrom = new Map<string, [number, number][]>();
  for (const { from, to } of edgeMap.values()) {
    const fk = `${from[0]},${from[1]}`;
    const arr = nextByFrom.get(fk) ?? [];
    arr.push(to);
    nextByFrom.set(fk, arr);
  }

  const startEdge = edgeMap.values().next().value;
  const loopPts: [number, number][] = [];
  if (startEdge) {
    let cur = startEdge.from;
    const startKey = `${cur[0]},${cur[1]}`;
    const used = new Set<string>();
    for (let guard = 0; guard < 120; guard++) {
      loopPts.push(latPt(cur[0], cur[1]));
      const fk = `${cur[0]},${cur[1]}`;
      const cands = nextByFrom.get(fk) ?? [];
      const next = cands.find((t) => !used.has(`${fk}->${t[0]},${t[1]}`));
      if (!next) break;
      used.add(`${fk}->${next[0]},${next[1]}`);
      cur = next;
      if (`${cur[0]},${cur[1]}` === startKey) break;
    }
  }

  const padX = Math.max(24, (maxX - minX) * 0.18);
  const padY = Math.max(18, (maxY - minY) * 0.2);
  const vw = maxX - minX + padX * 2;
  const vh = maxY - minY + padY * 2;
  const targetW = Math.max(vw, vh * 1.48);
  const vx = minX - (targetW - (maxX - minX)) / 2;
  const vy = minY - padY;

  return {
    id,
    title,
    hint,
    viewBox: `${vx.toFixed(1)} ${vy.toFixed(1)} ${targetW.toFixed(1)} ${vh.toFixed(1)}`,
    outlinePoints: loopPts.map(([x, y]) => `${x.toFixed(2)},${y.toFixed(2)}`).join(' '),
    palette,
    cells,
  };
}

function paraCoords(rows: number, cols: number): LatticeCoord[] {
  const out: LatticeCoord[] = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      out.push([r, c, true], [r, c + 1, false]);
    }
  }
  return out;
}

function bigTriCoords(sideN: number): LatticeCoord[] {
  const out: LatticeCoord[] = [];
  for (let r = 0; r < sideN; r++) {
    for (let k = 0; k <= r; k++) {
      out.push([r, -r + k, true]);
      if (k < r) out.push([r, -r + k + 1, false]);
    }
  }
  return out;
}

function hexCoords(radius: number): LatticeCoord[] {
  const out: LatticeCoord[] = [];
  // Top half (r = 0 .. radius-1): (radius + 1 + r) up triangles + (radius + r) down triangles
  for (let r = 0; r < radius; r++) {
    const upCount = radius + 1 + r;
    const cStart = -r;
    for (let k = 0; k < upCount; k++) {
      out.push([r, cStart + k, true]);
      if (k < upCount - 1) out.push([r, cStart + k + 1, false]);
    }
  }
  // Bottom half (i = 0 .. radius-1, r = radius + i): (2*radius - i) down triangles + (2*radius - 1 - i) up triangles
  for (let i = 0; i < radius; i++) {
    const r = radius + i;
    const dnCount = 2 * radius - i;
    const cStart = -radius + 1;
    for (let k = 0; k < dnCount; k++) {
      out.push([r, cStart + k, false]);
      if (k < dnCount - 1) out.push([r, cStart + k, true]);
    }
  }
  return out;
}

function trapCoords(topW: number, hRows: number): LatticeCoord[] {
  const out: LatticeCoord[] = [];
  for (let r = 0; r < hRows; r++) {
    const upCount = topW + 1 + r;
    const cStart = -r;
    for (let k = 0; k < upCount; k++) {
      out.push([r, cStart + k, true]);
      if (k < upCount - 1) out.push([r, cStart + k + 1, false]);
    }
  }
  return out;
}

const ALL_7_PIECES: PatternPieceType[] = [
  'hex',
  'wideTrapezoid',
  'longPara',
  'bigTriangle',
  'trapezoid',
  'parallelogram',
  'triangle',
];

// 16 Escalating Hand-Crafted Polygon Stages (6 cells -> 24 cells) using 7 polygon block types!
const HANDCRAFTED_STAGES: PatternStageDef[] = [
  buildLatticeStage(
    'pb-1',
    '정육각형 성벽(6칸) 채우기!',
    '사다리꼴 2개, 평행사변형 3개, 삼각형 6개 등 자유롭게 채워 보세요.',
    ['trapezoid', 'parallelogram', 'triangle'],
    hexCoords(1)
  ),
  buildLatticeStage(
    'pb-2',
    '오각형 방패(7칸) 채우기!',
    '조각을 회전해 오각형 방패 면적을 빈틈없이 채워 보세요!',
    ['trapezoid', 'parallelogram', 'triangle'],
    [...hexCoords(1), [2, 0, false]]
  ),
  buildLatticeStage(
    'pb-3',
    '평행사변형 성문(8칸) 채우기!',
    '긴 평행사변형(4칸)·사다리꼴(3칸)·삼각형(1칸)을 자유롭게 조합하세요!',
    ['longPara', 'trapezoid', 'parallelogram', 'triangle'],
    paraCoords(2, 2)
  ),
  buildLatticeStage(
    'pb-4',
    '큰 정삼각형 성벽(9칸) 채우기!',
    '큰 삼각형(4칸)·긴 사다리꼴(5칸)을 회전해 맞춰 보세요!',
    ['wideTrapezoid', 'bigTriangle', 'trapezoid', 'parallelogram', 'triangle'],
    bigTriCoords(3)
  ),
  buildLatticeStage(
    'pb-5',
    '쌍둥이 성벽 탑(10칸) 채우기!',
    '정육각형(6칸)·긴 평행사변형(4칸) 등 다양한 다각형을 활용하세요!',
    ['hex', 'longPara', 'trapezoid', 'parallelogram', 'triangle'],
    [
      [0, 0, false], [0, 0, true], [0, 1, false], [0, 1, true], [0, 2, false],
      [1, -1, true], [1, 0, false], [1, 0, true], [1, 1, false], [1, 1, true],
    ]
  ),
  buildLatticeStage(
    'pb-6',
    '넓은 사다리꼴 성문(12칸) 채우기!',
    '긴 사다리꼴(5칸)·큰 삼각형(4칸)·사다리꼴(3칸) 조합을 시험해 보세요!',
    ['wideTrapezoid', 'bigTriangle', 'trapezoid', 'parallelogram', 'triangle'],
    trapCoords(2, 2)
  ),
  buildLatticeStage(
    'pb-7',
    '긴 육각 성벽(12칸) 채우기!',
    '정육각형·사다리꼴·평행사변형을 자유롭게 회전해 빈틈없이 채우세요!',
    ['hex', 'wideTrapezoid', 'longPara', 'trapezoid', 'parallelogram', 'triangle'],
    [
      [0, 0, true], [0, 1, false], [0, 1, true], [0, 2, false], [0, 2, true], [0, 3, false], [0, 3, true],
      [1, 0, false], [1, 0, true], [1, 1, false], [1, 1, true], [1, 2, false],
    ]
  ),
  buildLatticeStage(
    'pb-8',
    '대형 평행사변형 성벽(12칸) 채우기!',
    '긴 평행사변형(4칸) 3개나 다양한 조각으로 채워 보세요!',
    ['longPara', 'wideTrapezoid', 'trapezoid', 'parallelogram', 'triangle'],
    paraCoords(2, 3)
  ),
  buildLatticeStage(
    'pb-9',
    '왕관 다각형 성채(13칸) 채우기!',
    '정육각형·큰 삼각형·사다리꼴을 조합해 왕관 성채를 완성하세요!',
    ['hex', 'bigTriangle', 'trapezoid', 'parallelogram', 'triangle'],
    [
      ...hexCoords(1),
      [0, 2, false], [0, 2, true], [0, 3, false], [0, 3, true],
      [1, 1, true], [1, 2, false], [1, 2, true],
    ]
  ),
  buildLatticeStage(
    'pb-10',
    '다이아몬드 요새(14칸) 채우기!',
    '7종 다각형 중 원하는 조각을 회전해 14칸을 정확히 채워 보세요!',
    ALL_7_PIECES,
    [
      [0, 0, true], [0, 1, false], [0, 1, true], [0, 2, false], [0, 2, true],
      [1, -1, true], [1, 0, false], [1, 0, true], [1, 1, false], [1, 1, true], [1, 2, false],
      [2, -1, false], [2, -1, true], [2, 0, false],
    ]
  ),
  buildLatticeStage(
    'pb-11',
    '별빛 사다리꼴 탑(15칸) 채우기!',
    '긴 사다리꼴(5칸)과 큰 삼각형(4칸)을 활용하면 빠르게 채울 수 있어요!',
    ALL_7_PIECES,
    trapCoords(1, 3)
  ),
  buildLatticeStage(
    'pb-12',
    '거대 정삼각형 성벽(16칸) 채우기!',
    '큰 삼각형(4칸) 4개나 7종 다각형 조합으로 거대 삼각형을 완성하세요!',
    ALL_7_PIECES,
    bigTriCoords(4)
  ),
  buildLatticeStage(
    'pb-13',
    '거대 평행사변형 요새(16칸) 채우기!',
    '긴 평행사변형·정육각형·긴 사다리꼴로 16칸 성벽을 세우세요!',
    ALL_7_PIECES,
    paraCoords(2, 4)
  ),
  buildLatticeStage(
    'pb-14',
    '삼중 육각 방벽(18칸) 채우기!',
    '넓게 이어진 18칸 다각형 성벽을 7종 다각형으로 빈틈없이 채워 보세요!',
    ALL_7_PIECES,
    [
      [0, 0, true], [0, 1, false], [0, 1, true], [0, 2, false], [0, 2, true], [0, 3, false], [0, 3, true],
      [1, -1, true], [1, 0, false], [1, 0, true], [1, 1, false], [1, 1, true], [1, 2, false], [1, 2, true], [1, 3, false],
      [2, 0, false], [2, 0, true], [2, 1, false],
    ]
  ),
  buildLatticeStage(
    'pb-15',
    '황금 대평행사변형(18칸) 채우기!',
    '넓은 18칸 성벽을 큰 조각과 작은 조각을 섞어 빠르게 채우세요!',
    ALL_7_PIECES,
    paraCoords(3, 3)
  ),
  buildLatticeStage(
    'pb-16',
    '대육각형 왕성(24칸) 채우기!',
    '거대한 24칸 정육각형 왕성을 7종 다각형으로 빈틈없이 완성하세요!',
    ALL_7_PIECES,
    hexCoords(2)
  ),
];

function getStageForIndex(stageIdx: number): PatternStageDef {
  if (stageIdx < HANDCRAFTED_STAGES.length) {
    return HANDCRAFTED_STAGES[stageIdx];
  }
  const seed = stageIdx + 1;
  const templates: LatticeCoord[][] = [
    [...hexCoords(2)],
    [...paraCoords(2, 5)],
    [...trapCoords(3, 3)],
    [...trapCoords(4, 2)],
    [
      [0, 0, true], [0, 1, false], [0, 1, true], [0, 2, false], [0, 2, true], [0, 3, false], [0, 3, true],
      [1, -1, true], [1, 0, false], [1, 0, true], [1, 1, false], [1, 1, true], [1, 2, false], [1, 2, true], [1, 3, false],
      [2, -1, false], [2, -1, true], [2, 0, false], [2, 0, true], [2, 1, false], [2, 1, true], [2, 2, false],
    ],
  ];
  const base = templates[seed % templates.length];
  return buildLatticeStage(
    `pb-endless-${seed}`,
    `심화 왕성 방벽(${base.length}칸) 채우기!`,
    '7종 다각형 조각을 자유롭게 회전·조합해 100% 빈틈없이 채우세요!',
    ALL_7_PIECES,
    base
  );
}

const CANVAS_W = 472;
const CANVAS_H = 196;
let pieceUid = 0;

interface RoyalPatternBlocksProps {
  onComplete: (score: number, mistakes: number) => void;
  onDefeat: (score: number, mistakes: number) => void;
  onMistake: (msg: string) => void;
}

/**
 * 7th Game Mode: Free-Form Area-Exact Pattern Block Tiling (WebGL2 + Endless Escalating Stages + 7 Polygons!)
 * Zero hardcoded solutions — ANY combination of pieces & rotations that fills 100% of the
 * polygon's area with zero overhang and zero overlap clears the stage!
 */
export const RoyalPatternBlocks: React.FC<RoyalPatternBlocksProps> = ({ onComplete: _onComplete, onDefeat, onMistake }) => {
  const rankingOpen = useGamePaused();
  const [stageIdx, setStageIdx] = useState(0);
  const stage = useMemo(() => getStageForIndex(stageIdx), [stageIdx]);
  const [selectedTool, setSelectedTool] = useState<PatternPieceType>(HANDCRAFTED_STAGES[0].palette[0]);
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
      if (rankingOpen.current) return;
      if (e.code === 'KeyT' || e.key === 't' || e.key === 'T' || e.code === 'KeyR' || e.key === 'r' || e.key === 'R' || e.key === ' ') {
        e.preventDefault();
        sound.playClick();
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
    ramImg.src = '/assets/siege-ram-pillar.webp';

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

      if (!doneRef.current && !nextTimerRef.current) {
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
    const matrix = svg.getScreenCTM();
    return matrix ? new DOMPoint(e.clientX, e.clientY).matrixTransform(matrix.inverse()) : null;
  };

  const handleRemovePiece = (uid: number, e: React.PointerEvent) => {
    e.stopPropagation();
    if (e.button !== 0 || doneRef.current || nextTimerRef.current) return;
    const piece = placed.find((p) => p.uid === uid);
    if (!piece) return;
    sound.playClick();
    // Undo only the rewards actually applied, preserving elapsed siege time.
    setScore((total) => total - piece.points);
    threatRef.current = Math.min(100, threatRef.current + piece.threatRelief);
    setThreatPct(Math.round(threatRef.current));
    streakRef.current = 0;
    setComboPopup(null);
    setCheer(false);
    setPlaced((prev) => prev.filter((p) => p.uid !== uid));
  };

  const handleSvgClick = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.button !== 0 || doneRef.current || nextTimerRef.current) return;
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

      const areaGain = best.cellIds.length;
      const newPiece: PlacedPiece = {
        uid: ++pieceUid,
        points: areaGain * 60 + bonus,
        threatRelief: Math.min(threatRef.current - 4, areaGain * 7),
        type: selectedTool,
        cx: best.cx,
        cy: best.cy,
        rotation: toolRotation,
        cellIds: best.cellIds,
      };
      const nextPlaced = [...placed, newPiece];
      setPlaced(nextPlaced);

      const nextScore = scoreRef.current + newPiece.points;
      setScore(nextScore);
      threatRef.current -= newPiece.threatRelief;
      setThreatPct(Math.round(threatRef.current));
      spawnBurst(236, 110, PIECE_META[selectedTool].color);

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
          setSelectedTool(getStageForIndex(nextIdx).palette[0]);
          setToolRotation(0);
          threatRef.current = 12;
          setThreatPct(12);
        }, 550);
      }
    } else {
      mistakesRef.current += 1;
      streakRef.current = 0;
      setComboPopup(null);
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
        <img src="/assets/castle-bg.webp" alt="" className="mine-bg-img" draggable={false} />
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
        <p className="pattern-hint-line">💡 {stage.hint} (키보드 T키로 회전!)</p>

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
            const meta = PIECE_META[piece.type];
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
                fill={snappedPreview ? PIECE_META[selectedTool].color : '#ef4444'}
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
        <div className="pattern-palette-row pattern-palette-bar">
          {stage.palette.map((bType) => {
            const meta = PIECE_META[bType];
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
                <svg viewBox="-64 -48 128 96" width="44" height="34" aria-hidden="true">
                  <g transform={`rotate(${isSel ? toolRotation : 0})`}>
                    <polygon points={getBlockPoly(bType)} fill={meta.color} stroke={meta.stroke} strokeWidth="3.2" />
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
            title="조각 60° 회전 (키보드 T키 또는 우클릭)"
          >
            <strong>🔄 회전 (T)</strong>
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
