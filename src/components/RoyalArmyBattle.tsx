import { useGamePaused } from '../game/useGamePaused';
import { BattleResult } from './BattleResult';
import { spend } from '../charge/wallet';
import React, { useEffect, useRef, useState } from 'react';
import { sound } from '../game/audio';
import {
  BattleP2PSession,
  generateRoomCode,
  normalizeRoomCode,
  type BattleNetSnapshot,
  type BattleP2PMessage,
  type P2PConnectionState,
} from '../game/battleP2P';
import { buildComboPopup, computeComboBonus, type ComboPopupState } from '../game/combo';
import { createGateRenderer } from '../game/castleGate';
import { WebGLStagePresenter } from '../game/webglRenderer';
import { ComboHitOverlay } from './ComboHitOverlay';
import { GameIcon } from './GameIcon';
import { KingSprite } from './KingSprite';

export type UnitClass = 'spearman' | 'archer' | 'cavalry' | 'artillery';

interface ShortQuizSpec {
  prompt: string;
  answer: string[]; // ordered character/digit tokens
  unitSuffix?: string;
  choices: string[]; // 8 clickable chips including answer tokens
  hint: string;
}

interface BattlePolygonTile {
  id: string;
  kind: 'diagonal' | 'quiz';
  sides: 4 | 5 | 6;
  unitClass: UnitClass;
  name: string;
  diagonalsTotal: number;
  summonCount: number;
  theme: 'blue' | 'green' | 'purple' | 'gold';
  cleared: boolean;
  quiz?: ShortQuizSpec;
}

interface Soldier {
  id: number;
  team: 'ally' | 'enemy';
  unitClass: UnitClass;
  x: number;
  y: number;
  vx: number;
  vy: number;
  kbVx: number;
  kbVy: number;
  hp: number;
  displayHp: number;
  maxHp: number;
  attackCd: number;
  windupTimer: number;
  strikeTimer: number;
  recoilTimer: number;
  deployed: boolean;      // Artillery must set up before firing after moving!
  deployTimer: number;    // Remaining setup time (seconds)
  inCombat: boolean;
  aimX: number;
  aimY: number;
  pendingTargetId: number | null;
  hitFlash: number;
  squash: number;
  stridePhase: number;
  dying: boolean;
  deathTimer: number;
  deathDir: number;
  deathDustSpawned: boolean;
}

interface Projectile {
  id: number;
  team: 'ally' | 'enemy';
  kind: 'arrow' | 'cannonball';
  sourceClass: UnitClass;
  startX: number;
  startY: number;
  targetX: number;
  targetY: number;
  targetId: number | null;
  t: number;
  duration: number;
  arcHeight: number;
  baseDmg: number;
  aoeRadius: number;
}

interface SlashArc {
  x: number;
  y: number;
  angle: number;
  color: string;
  life: number;
  maxLife: number;
  radius: number;
  thick: number;
}

interface ShockRing {
  x: number;
  y: number;
  life: number;
  maxLife: number;
  maxR: number;
  color: string;
}

interface ClashSpark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  r: number;
  color: string;
}

interface DustPuff {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  r: number;
  tint: string;
}

interface FloatingDmg {
  x: number;
  y: number;
  vy: number;
  text: string;
  color: string;
  crit: boolean;
  life: number;
  maxLife: number;
}

interface WallDebris {
  x: number;
  y: number;
  vx: number;
  vy: number;
  w: number;
  h: number;
  rot: number;
  vrot: number;
  groundY: number;
  color: string;
  stroke: string;
  life: number;
  maxLife: number;
}

// 2x Wide Horizontal Scrollable Medieval Battlefield (2800 x 440, Left Royal Castle <-> Right Enemy Fortress!)
const FIELD_W = 2800;
const FIELD_H = 440;
const KING_LINE_X = 212;
const ENEMY_GOAL_X = FIELD_W - 212;
const LANE_MIN_Y = 150;
const LANE_MAX_Y = 314;
const DEATH_DURATION = 1.1;
const ARTILLERY_DEPLOY_TIME = 1.45; // Seconds to unpack & aim cannon after moving!
const ARTILLERY_MIN_RANGE = 115; // Minimum firing range: artillery cannot attack close-range enemies!
const WALL_TARGET_RIGHT = -1; // Enemy / Guest fortress wall at x = ENEMY_GOAL_X
const WALL_TARGET_LEFT = -2;  // Ally / Host royal castle wall at x = KING_LINE_X
const SOLO_ALLY_WALL_HP = 120;
const PVP_WALL_HP = 160;
const WALL_COLLAPSE_SECONDS = 1.45;
const getSoloEnemyWallMaxHp = (stageNum: number) => 120 + (stageNum - 1) * 45;

// Real Age of Empires II / Total War inspired 4-class stats & counter matrix!
const CLASS_STATS: Record<
  UnitClass,
  {
    label: string;
    icon: string;
    speedLabel: string;
    maxHp: number;
    allySpeed: number;
    enemySpeed: number;
    range: number;
    cdAlly: number;
    cdEnemy: number;
    windup: number;
    baseDmg: number;
    drawSize: number;
    strongVs: UnitClass[];
    counterMult: number;
  }
> = {
  spearman: {
    label: '창병',
    icon: '🛡️',
    speedLabel: '이속 보통',
    maxHp: 20,
    allySpeed: 46,
    enemySpeed: 26,
    range: 48,
    cdAlly: 1.2,
    cdEnemy: 1.45,
    windup: 0.28,
    baseDmg: 1.5,
    drawSize: 58,
    strongVs: ['cavalry'],
    counterMult: 2.2,
  },
  archer: {
    label: '궁병',
    icon: '🏹',
    speedLabel: '이속 빠름',
    maxHp: 12,
    allySpeed: 70,
    enemySpeed: 38,
    range: 215,
    cdAlly: 1.35,
    cdEnemy: 1.65,
    windup: 0.34,
    baseDmg: 1.4,
    drawSize: 56,
    strongVs: ['spearman'],
    counterMult: 1.75,
  },
  cavalry: {
    label: '기병',
    icon: '🐎',
    speedLabel: '이속 최속',
    maxHp: 24,
    allySpeed: 112,
    enemySpeed: 58,
    range: 50,
    cdAlly: 1.15,
    cdEnemy: 1.4,
    windup: 0.24,
    baseDmg: 1.8,
    drawSize: 68,
    strongVs: ['archer', 'artillery'],
    counterMult: 2.0,
  },
  artillery: {
    label: '포병',
    icon: '💣',
    speedLabel: '이속 느림',
    maxHp: 16,
    allySpeed: 24,
    enemySpeed: 16,
    range: 280,
    cdAlly: 3.8,   // Longer siege reload interval!
    cdEnemy: 4.2,  // Longer enemy siege reload interval!
    windup: 0.55,
    baseDmg: 2.6,
    drawSize: 68,
    strongVs: ['spearman', 'archer'],
    counterMult: 1.85,
  },
};

function getCounterMultiplier(attacker: UnitClass, defender: UnitClass): number {
  const st = CLASS_STATS[attacker];
  return st.strongVs.includes(defender) ? st.counterMult : 1.0;
}

/**
 * Walkable vertical corridor [minY, maxY] across the 2x wide 2800x440 horizontal cobblestone causeway:
 * - Left Royal Castle Gate opening (x < 245): y in [176, 286]
 * - Right Dark Fortress Gate opening (x > FIELD_W - 245): y in [176, 286]
 * - Main cobblestone battle road & arched stone bridges elsewhere: y in [150, 314]
 */
function getWalkableYBounds(x: number): [number, number] {
  if (x < 245) {
    const t = Math.max(0, Math.min(1, (245 - x) / 45));
    return [150 + t * 26, 314 - t * 28];
  }
  if (x > FIELD_W - 245) {
    const t = Math.max(0, Math.min(1, (x - (FIELD_W - 245)) / 45));
    return [150 + t * 26, 314 - t * 28];
  }
  return [LANE_MIN_Y, LANE_MAX_Y];
}

let tileUid = 0;
let unitUid = 0;
let projUid = 0;

// Polygon problem type directly determines which of the 4 military classes spawns!
const POLY_SPECS: Array<{
  sides: 4 | 5 | 6;
  unitClass: UnitClass;
  name: string;
  diagonalsTotal: number;
  summonCount: number;
  theme: BattlePolygonTile['theme'];
}> = [
  { sides: 4, unitClass: 'spearman', name: '사각형', diagonalsTotal: 2, summonCount: 4, theme: 'blue' },
  { sides: 5, unitClass: 'archer', name: '오각형', diagonalsTotal: 5, summonCount: 5, theme: 'green' },
  { sides: 6, unitClass: 'cavalry', name: '육각형', diagonalsTotal: 9, summonCount: 6, theme: 'purple' },
  { sides: 4, unitClass: 'artillery', name: '정사각형 포대', diagonalsTotal: 2, summonCount: 4, theme: 'gold' },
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

function createBattleTiles(): BattlePolygonTile[] {
  // 4 diagonal-drawing polygon cards + 4 short-answer polygon quiz cards!
  const quizPool = [...SHORT_QUIZ_BANK];
  for (let i = quizPool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [quizPool[i], quizPool[j]] = [quizPool[j], quizPool[i]];
  }
  const items: BattlePolygonTile[] = [];
  for (let i = 0; i < 4; i++) {
    const sp = POLY_SPECS[i];
    items.push({
      id: `bp-${++tileUid}`,
      kind: 'diagonal',
      sides: sp.sides,
      unitClass: sp.unitClass,
      name: sp.name,
      diagonalsTotal: sp.diagonalsTotal,
      summonCount: sp.summonCount,
      theme: sp.theme,
      cleared: false,
    });
    const q = quizPool[i % quizPool.length];
    const shuffledChoices = [...q.choices];
    for (let k = shuffledChoices.length - 1; k > 0; k--) {
      const m = Math.floor(Math.random() * (k + 1));
      [shuffledChoices[k], shuffledChoices[m]] = [shuffledChoices[m], shuffledChoices[k]];
    }
    items.push({
      id: `bp-${++tileUid}`,
      kind: 'quiz',
      sides: sp.sides,
      unitClass: sp.unitClass,
      name: '단답 퀴즈',
      diagonalsTotal: q.answer.length,
      summonCount: sp.summonCount,
      theme: sp.theme,
      cleared: false,
      quiz: { ...q, choices: shuffledChoices },
    });
  }
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [items[i], items[j]] = [items[j], items[i]];
  }
  return items;
}

function regularPolyVertices(sides: number, cx: number, cy: number, r: number, diamond = false): Array<{ x: number; y: number }> {
  const rotDeg = sides === 4 ? (diamond ? -90 : -45) : -90;
  const verts: Array<{ x: number; y: number }> = [];
  for (let i = 0; i < sides; i++) {
    const a = ((rotDeg + (360 / sides) * i) * Math.PI) / 180;
    verts.push({ x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r });
  }
  return verts;
}

function isAdjacentVertex(a: number, b: number, sides: number): boolean {
  const diff = Math.abs(a - b);
  return diff === 1 || diff === sides - 1;
}

function edgeKey(a: number, b: number): string {
  return a < b ? `${a}-${b}` : `${b}-${a}`;
}

interface RoyalArmyBattleProps {
  balance: number;
  onNeedCoins: () => void;
  onStorageError: () => void;
  onComplete: (score: number, mistakes: number) => void;
  onDefeat: (score: number, mistakes: number) => void;
  onMistake: (msg: string) => void;
}

const STAGE_ENEMY_WAVES = [14, 18, 22, 26, 30];
const PVP_BREAKTHROUGH_GOAL = 5;

type BattleMatchMode = 'lobby' | 'solo' | 'pvp_host' | 'pvp_guest';

export const RoyalArmyBattle: React.FC<RoyalArmyBattleProps> = ({ onComplete, onDefeat, onMistake, balance, onNeedCoins, onStorageError }) => {
  const soloPending=useRef(false);
  const ready=useRef<((start:boolean)=>void)|null>(null);
  const admitting=useRef<BattleP2PSession|null>(null);
  const rankingOpen = useGamePaused();
  const [clearedStage, setClearedStage] = useState<number | null>(null);
  const stagePaused = useRef(false);
  useEffect(() => {
    for (const result of ['victory', 'defeat']) {
      const artwork = new Image();
      artwork.src = `/assets/battle-${result}.webp`;
    }
  }, []);
  const [matchMode, setMatchMode] = useState<BattleMatchMode>('lobby');
  const [lobbyPanel, setLobbyPanel] = useState<'menu' | 'host_wait' | 'guest_join'>('menu');
  const [roomCode, setRoomCode] = useState('');
  const [joinCodeInput, setJoinCodeInput] = useState('');
  const [p2pState, setP2pState] = useState<P2PConnectionState>('idle');
  const [p2pDetail, setP2pDetail] = useState('');
  const [codeCopied, setCodeCopied] = useState(false);

  const [tiles, setTiles] = useState<BattlePolygonTile[]>(() => createBattleTiles());
  const [activeTileId, setActiveTileId] = useState<string | null>(null);
  const [drawnEdges, setDrawnEdges] = useState<string[]>([]);
  const [quizPicked, setQuizPicked] = useState<string[]>([]);
  const [refillSec, setRefillSec] = useState(0);
  const [selectedVertex, setSelectedVertex] = useState<number | null>(null);
  const [dragPos, setDragPos] = useState<{ x: number; y: number } | null>(null);

  const [score, setScore] = useState(0);
  const [mistakes, setMistakes] = useState(0);
  const [battleStage, setBattleStage] = useState(1);
  const [allyCount, setAllyCount] = useState(4);
  const [enemyCount, setEnemyCount] = useState(8 + STAGE_ENEMY_WAVES[0]);
  const [allyWallHp, setAllyWallHp] = useState(SOLO_ALLY_WALL_HP);
  const [allyWallMaxHp, setAllyWallMaxHp] = useState(SOLO_ALLY_WALL_HP);
  const [enemyWallHp, setEnemyWallHp] = useState(getSoloEnemyWallMaxHp(1));
  const [enemyWallMaxHp, setEnemyWallMaxHp] = useState(getSoloEnemyWallMaxHp(1));
  const [pushPct, setPushPct] = useState(0);
  const [danger, setDanger] = useState(false);
  const [cheer, setCheer] = useState(false);
  const [showGuide, setShowGuide] = useState(true);
  const [summonBanner, setSummonBanner] = useState<string | null>(null);
  const [comboPopup, setComboPopup] = useState<ComboPopupState | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const scrollWrapRef = useRef<HTMLDivElement | null>(null);
  const fieldWrapRef = useRef<HTMLDivElement | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const p2pRef = useRef<BattleP2PSession | null>(null);
  const matchModeRef = useRef<BattleMatchMode>('lobby');
  const unitsRef = useRef<Soldier[]>([]);
  const projectilesRef = useRef<Projectile[]>([]);
  const sparksRef = useRef<ClashSpark[]>([]);
  const slashesRef = useRef<SlashArc[]>([]);
  const ringsRef = useRef<ShockRing[]>([]);
  const dustRef = useRef<DustPuff[]>([]);
  const wallDebrisRef = useRef<WallDebris[]>([]);
  const wallCollapseRef = useRef<{
    side: 'left' | 'right';
    timer: number;
    duration: number;
    burstIdx: number;
  } | null>(null);
  const dmgTextsRef = useRef<FloatingDmg[]>([]);
  const hitstopRef = useRef(0);
  const shakeRef = useRef(0);
  const doneRef = useRef(false);
  const drawingRef = useRef(false);
  const dangerRef = useRef(false);
  const battleStageRef = useRef(1);
  const scoreRef = useRef(0);
  const guestScoreRef = useRef(0);
  const mistakesRef = useRef(0);
  const streakRef = useRef(0);
  const comboIdRef = useRef(0);
  const enemiesRemainingToSpawnRef = useRef(STAGE_ENEMY_WAVES[0]);
  const allyWallHpRef = useRef(SOLO_ALLY_WALL_HP);
  const allyWallMaxHpRef = useRef(SOLO_ALLY_WALL_HP);
  const enemyWallHpRef = useRef(getSoloEnemyWallMaxHp(1));
  const enemyWallMaxHpRef = useRef(getSoloEnemyWallMaxHp(1));
  const leftWallFlashRef = useRef(0);
  const rightWallFlashRef = useRef(0);
  const snapSeqRef = useRef(0);
  const latestBannerRef = useRef<string | null>(null);
  const cheerTimerRef = useRef<number | null>(null);
  const bannerTimerRef = useRef<number | null>(null);
  const comboTimerRef = useRef<number | null>(null);
  const refillTimerRef = useRef<number | null>(null);

  const activeTile = activeTileId ? tiles.find((t) => t.id === activeTileId && !t.cleared) ?? null : null;

  useEffect(() => { matchModeRef.current = matchMode; }, [matchMode]);
  useEffect(() => { drawingRef.current = Boolean(activeTile); }, [activeTile]);
  useEffect(() => { scoreRef.current = score; }, [score]);
  useEffect(() => { mistakesRef.current = mistakes; }, [mistakes]);

  useEffect(() => {
    return () => {
      soloPending.current=false;
      ready.current?.(false);
      p2pRef.current?.destroy();
      p2pRef.current = null;
      if (cheerTimerRef.current) window.clearTimeout(cheerTimerRef.current);
      if (bannerTimerRef.current) window.clearTimeout(bannerTimerRef.current);
      if (comboTimerRef.current) window.clearTimeout(comboTimerRef.current);
      if (refillTimerRef.current) window.clearInterval(refillTimerRef.current);
    };
  }, []);

  const spawnSparks = (x: number, y: number, color: string, count = 10) => {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 55 + Math.random() * 165;
      sparksRef.current.push({
        x,
        y,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd - 24,
        life: 0,
        maxLife: 0.3 + Math.random() * 0.24,
        r: 2.2 + Math.random() * 3.4,
        color,
      });
    }
  };

  const spawnDust = (x: number, y: number, count = 3, tint = 'rgba(214, 200, 174, 0.55)') => {
    for (let i = 0; i < count; i++) {
      dustRef.current.push({
        x: x + (Math.random() - 0.5) * 14,
        y: y + 12 + (Math.random() - 0.5) * 6,
        vx: (Math.random() - 0.5) * 24,
        vy: -8 - Math.random() * 16,
        life: 0,
        maxLife: 0.42 + Math.random() * 0.28,
        r: 4 + Math.random() * 4.5,
        tint,
      });
    }
  };

  const spawnWallDebris = (
    x: number,
    y: number,
    dirX: number,
    isDarkFortress: boolean,
    count = 6,
    big = false
  ) => {
    const stoneColors = isDarkFortress
      ? ['#615755', '#453e45', '#766966', '#332e32', '#745244']
      : ['#deb987', '#bf9058', '#d6ad78', '#efce98', '#b57c46'];
    for (let i = 0; i < count; i++) {
      const spread = (Math.random() - 0.5) * 2;
      const vx = dirX * (45 + Math.random() * (big ? 165 : 95)) + spread * (big ? 65 : 34);
      const vy = -(big ? 115 + Math.random() * 175 : 65 + Math.random() * 110);
      const w = big ? 5 + Math.random() * 8 : 3 + Math.random() * 4;
      const h = big ? 4 + Math.random() * 6 : 2.5 + Math.random() * 3;
      const color = stoneColors[Math.floor(Math.random() * stoneColors.length)];
      wallDebrisRef.current.push({
        x: x + (Math.random() - 0.5) * 18,
        y: y + (Math.random() - 0.5) * (big ? 58 : 26),
        vx,
        vy,
        w,
        h,
        rot: Math.random() * Math.PI * 2,
        vrot: (Math.random() - 0.5) * 11,
        groundY: Math.min(LANE_MAX_Y + 26, Math.max(LANE_MIN_Y + 20, y + 18 + Math.random() * 64)),
        color,
        stroke: isDarkFortress ? '#271d22' : '#754524',
        life: 0,
        maxLife: big ? 1.15 + Math.random() * 0.65 : 0.72 + Math.random() * 0.42,
      });
    }
  };

  const makeSoldier = (team: 'ally' | 'enemy', unitClass: UnitClass, x: number, y: number, pvpFair = false): Soldier => {
    const st = CLASS_STATS[unitClass];
    const hp = pvpFair || team === 'ally' ? st.maxHp : Math.round(st.maxHp * 0.82);
    const moveSpd = pvpFair ? st.allySpeed : team === 'ally' ? st.allySpeed : st.enemySpeed;
    const [minY, maxY] = getWalkableYBounds(x);
    return {
      id: ++unitUid,
      team,
      unitClass,
      x,
      y: Math.max(minY + 6, Math.min(maxY - 6, y)),
      vx: team === 'ally' ? moveSpd : -moveSpd,
      vy: 0,
      kbVx: 0,
      kbVy: 0,
      hp,
      displayHp: hp,
      maxHp: hp,
      attackCd: 0.3 + Math.random() * 0.3,
      windupTimer: 0,
      strikeTimer: 0,
      recoilTimer: 0,
      deployed: unitClass !== 'artillery', // Artillery starts packed and must set up before first shot!
      deployTimer: 0,
      inCombat: false,
      aimX: team === 'ally' ? 1 : -1,
      aimY: 0,
      pendingTargetId: null,
      hitFlash: 0,
      squash: 0,
      stridePhase: Math.random() * 6.28,
      dying: false,
      deathTimer: 0,
      deathDir: team === 'ally' ? -1 : 1,
      deathDustSpawned: false,
    };
  };

  const flashBanner = (text: string, ms = 2000) => {
    latestBannerRef.current = text;
    setSummonBanner(text);
    if (bannerTimerRef.current) window.clearTimeout(bannerTimerRef.current);
    bannerTimerRef.current = window.setTimeout(() => {
      latestBannerRef.current = null;
      setSummonBanner(null);
    }, ms);
  };

  const spawnAllies = (unitClass: UnitClass, count: number) => {
    const sxBase = 238;
    const pvpFair = matchModeRef.current === 'pvp_host';
    const [minY, maxY] = getWalkableYBounds(sxBase);
    const span = maxY - minY - 36;
    for (let i = 0; i < count; i++) {
      const frac = count === 1 ? 0.5 : i / (count - 1);
      const sy = minY + 18 + frac * span + (Math.random() - 0.5) * 14;
      const sx = sxBase + Math.floor(i / 3) * 34 + (Math.random() - 0.5) * 14;
      unitsRef.current.push(makeSoldier('ally', unitClass, sx, sy, pvpFair));
      spawnSparks(sx, sy, '#fde047', 8);
      ringsRef.current.push({ x: sx, y: sy, life: 0, maxLife: 0.42, maxR: 36, color: '#fde047' });
    }
    shakeRef.current = 0.22;
  };

  const spawnGuests = (unitClass: UnitClass, count: number) => {
    const sxBase = ENEMY_GOAL_X - 38;
    const [minY, maxY] = getWalkableYBounds(sxBase);
    const span = maxY - minY - 36;
    for (let i = 0; i < count; i++) {
      const frac = count === 1 ? 0.5 : i / (count - 1);
      const sy = minY + 18 + frac * span + (Math.random() - 0.5) * 14;
      const sx = sxBase - Math.floor(i / 3) * 34 + (Math.random() - 0.5) * 14;
      unitsRef.current.push(makeSoldier('enemy', unitClass, sx, sy, true));
      spawnSparks(sx, sy, '#fb7185', 8);
      ringsRef.current.push({ x: sx, y: sy, life: 0, maxLife: 0.42, maxR: 36, color: '#fb7185' });
    }
    shakeRef.current = 0.18;
  };

  const resetBattlefield = (nextMode: Exclude<BattleMatchMode, 'lobby'>) => {
    matchModeRef.current = nextMode;
    setComboPopup(null);
    setCheer(false);
    setSummonBanner(null);
    setDanger(false);
    dangerRef.current = false;
    setShowGuide(true);
    doneRef.current = false;
    scoreRef.current = 0;
    guestScoreRef.current = 0;
    mistakesRef.current = 0;
    streakRef.current = 0;
    battleStageRef.current = 1;
    const isPvpInit = nextMode !== 'solo';
    const initAllyMax = isPvpInit ? PVP_WALL_HP : SOLO_ALLY_WALL_HP;
    const initEnemyMax = isPvpInit ? PVP_WALL_HP : getSoloEnemyWallMaxHp(1);
    allyWallHpRef.current = initAllyMax;
    allyWallMaxHpRef.current = initAllyMax;
    enemyWallHpRef.current = initEnemyMax;
    enemyWallMaxHpRef.current = initEnemyMax;
    leftWallFlashRef.current = 0;
    rightWallFlashRef.current = 0;
    snapSeqRef.current = 0;
    setScore(0);
    setMistakes(0);
    setBattleStage(1);
    setAllyWallHp(initAllyMax);
    setAllyWallMaxHp(initAllyMax);
    setEnemyWallHp(initEnemyMax);
    setEnemyWallMaxHp(initEnemyMax);
    setPushPct(0);
    if (refillTimerRef.current) {
      window.clearInterval(refillTimerRef.current);
      refillTimerRef.current = null;
    }
    setRefillSec(0);
    setActiveTileId(null);
    setDrawnEdges([]);
    setQuizPicked([]);
    setSelectedVertex(null);
    setDragPos(null);
    setTiles(createBattleTiles());
    projectilesRef.current = [];
    sparksRef.current = [];
    slashesRef.current = [];
    ringsRef.current = [];
    dustRef.current = [];
    wallDebrisRef.current = [];
    wallCollapseRef.current = null;
    dmgTextsRef.current = [];

    if (nextMode === 'solo') {
      const initial: Soldier[] = [];
      const enemyClasses: UnitClass[] = ['spearman', 'cavalry', 'spearman', 'archer', 'archer', 'spearman', 'cavalry', 'artillery'];
      for (let i = 0; i < enemyClasses.length; i++) {
        const ex = 1460 + Math.floor(i / 3) * 110 + (Math.random() - 0.5) * 28;
        const ey = 175 + (i % 3) * 56 + (Math.random() - 0.5) * 14;
        initial.push(makeSoldier('enemy', enemyClasses[i], ex, ey, false));
      }
      initial.push(makeSoldier('ally', 'spearman', 1160, 188, false));
      initial.push(makeSoldier('ally', 'spearman', 1160, 268, false));
      initial.push(makeSoldier('ally', 'archer', 1080, 228, false));
      initial.push(makeSoldier('ally', 'cavalry', 1240, 228, false));
      unitsRef.current = initial;
      enemiesRemainingToSpawnRef.current = STAGE_ENEMY_WAVES[0];
      setAllyCount(4);
      setEnemyCount(8 + STAGE_ENEMY_WAVES[0]);
    } else if (nextMode === 'pvp_host') {
      // Symmetrical 1:1 PvP opening vanguard across the 2800px battlefield
      const initial: Soldier[] = [
        makeSoldier('ally', 'spearman', 1140, 188, true),
        makeSoldier('ally', 'spearman', 1140, 268, true),
        makeSoldier('ally', 'archer', 1050, 228, true),
        makeSoldier('enemy', 'spearman', FIELD_W - 1140, 188, true),
        makeSoldier('enemy', 'spearman', FIELD_W - 1140, 268, true),
        makeSoldier('enemy', 'archer', FIELD_W - 1050, 228, true),
      ];
      unitsRef.current = initial;
      enemiesRemainingToSpawnRef.current = 0;
      setAllyCount(3);
      setEnemyCount(3);
      flashBanner('1:1 대결 시작! 상대 성벽 내구도를 먼저 0으로 무너뜨리면 승리!', 2600);
    } else {
      unitsRef.current = [];
      enemiesRemainingToSpawnRef.current = 0;
      setAllyCount(3);
      setEnemyCount(3);
      flashBanner('⚔️ 호스트 서버 접속 완료! 우측 진영으로 출격하세요!', 2600);
    }
  };

  const applyGuestSnapshot = (snap: BattleNetSnapshot) => {
    const prevById = new Map(unitsRef.current.map((u) => [u.id, u]));
    unitsRef.current = snap.units.map((nu) => {
      const prev = prevById.get(nu.id);
      return {
        id: nu.id,
        team: nu.team,
        unitClass: nu.unitClass,
        x: prev ? prev.x + (nu.x - prev.x) * 0.65 : nu.x,
        y: prev ? prev.y + (nu.y - prev.y) * 0.65 : nu.y,
        vx: nu.vx,
        vy: nu.vy,
        kbVx: 0,
        kbVy: 0,
        hp: nu.hp,
        displayHp: prev ? Math.max(nu.hp, prev.displayHp) : nu.hp,
        maxHp: nu.maxHp,
        attackCd: 0,
        windupTimer: nu.windupTimer,
        strikeTimer: nu.strikeTimer,
        recoilTimer: nu.recoilTimer,
        deployed: nu.deployed,
        deployTimer: nu.deployTimer,
        inCombat: nu.inCombat,
        aimX: nu.aimX,
        aimY: nu.aimY,
        pendingTargetId: null,
        hitFlash: nu.hitFlash,
        squash: nu.hitFlash > 0 ? 0.3 : 0,
        stridePhase: nu.stridePhase,
        dying: nu.dying,
        deathTimer: nu.deathTimer,
        deathDir: nu.deathDir,
        deathDustSpawned: false,
      };
    });
    projectilesRef.current = snap.projectiles.map((np) => ({
      id: np.id,
      team: np.team,
      kind: np.kind,
      sourceClass: np.kind === 'cannonball' ? 'artillery' : 'archer',
      startX: np.startX,
      startY: np.startY,
      targetX: np.targetX,
      targetY: np.targetY,
      targetId: null,
      t: np.t,
      duration: 1,
      arcHeight: np.arcHeight,
      baseDmg: 0,
      aoeRadius: 0,
    }));
    // Only the host awards combat points. Mirror its result and siege feedback.
    setScore(snap.guestScore);
    if (snap.hostWallHp < allyWallHpRef.current) leftWallFlashRef.current = 0.24;
    if (snap.guestWallHp < enemyWallHpRef.current) rightWallFlashRef.current = 0.24;
    if (!wallCollapseRef.current && (!snap.hostWallHp || !snap.guestWallHp)) {
      const side = snap.guestWallHp === 0 ? 'right' : 'left';
      wallCollapseRef.current = { side, timer: 0, duration: WALL_COLLAPSE_SECONDS, burstIdx: 0 };
      scrollToX(side === 'right' ? ENEMY_GOAL_X : KING_LINE_X);
    }
    setDanger(snap.guestWallHp < snap.guestWallMaxHp * 0.45);
    allyWallHpRef.current = snap.hostWallHp;
    allyWallMaxHpRef.current = snap.hostWallMaxHp;
    enemyWallHpRef.current = snap.guestWallHp;
    enemyWallMaxHpRef.current = snap.guestWallMaxHp;
    setAllyWallHp(snap.hostWallHp);
    setAllyWallMaxHp(snap.hostWallMaxHp);
    setEnemyWallHp(snap.guestWallHp);
    setEnemyWallMaxHp(snap.guestWallMaxHp);
    setAllyCount(snap.hostCount);
    setEnemyCount(snap.guestCount);
    if (snap.banner && snap.banner !== latestBannerRef.current) {
      flashBanner(snap.banner, 1800);
    }
  };

  const admit = async (session:BattleP2PSession) => {
    const active=()=>p2pRef.current===session&&session.connected&&matchModeRef.current==='lobby';
    if(!active()||admitting.current===session)return;
    admitting.current=session;
    const host=session.role==='host';
    // Two tabs share one wallet. The host pays both entries atomically.
    // A remote guest holds its own wallet lock until the host commits.
    const waitForHost=()=>new Promise<boolean>(resolve=>{
      const timer=window.setTimeout(()=>finish(false),10000);
      const finish=(start:boolean)=>{
        window.clearTimeout(timer);
        if(ready.current===finish)ready.current=null;
        resolve(start);
      };
      ready.current=finish;
      session.send({type:'guest_ready'});
    });
    let paid=false;
    try{
      paid=host?await spend(session.local?2:1,active)
        :session.local?await waitForHost():await spend(1,active,waitForHost);
    }catch{onStorageError();}
    if(!active())return;
    if(!paid){
      session.destroy();
      handleConnectionState('closed',session.local?'같은 기기에서 두 명이 대결하려면 2코인이 필요해요.':'대결을 시작하지 못했어요. 코인과 연결을 확인하세요.');
      onNeedCoins();
      return;
    }
    if(host){
      session.send({ type: 'start_match', goalBreak: PVP_BREAKTHROUGH_GOAL });
      sound.playVictory();
      resetBattlefield('pvp_host');
      setMatchMode('pvp_host');
    }else{
      resetBattlefield('pvp_guest');
      setMatchMode('pvp_guest');
      window.setTimeout(() => {
        if (scrollWrapRef.current) {
          scrollWrapRef.current.scrollLeft = scrollWrapRef.current.scrollWidth;
        }
      }, 60);
    }
  };

  const handleP2PMessage = (msg: BattleP2PMessage) => {
    const session=p2pRef.current;
    if(!session)return;
    if(msg.type==='guest_ready'&&session.role==='host'){
      void admit(session);
      return;
    }
    if(msg.type==='start_match'&&session.role==='guest'){
      ready.current?.(true);
      return;
    }
    if (msg.type === 'guest_summon' && matchModeRef.current === 'pvp_host' && !doneRef.current) {
      spawnGuests(msg.unitClass, msg.count);
      guestScoreRef.current += msg.scoreGain;
      const st = CLASS_STATS[msg.unitClass];
      flashBanner(`😈 게스트: ${msg.tileName} 완성! ${st.icon} ${st.label} +${msg.count} 출격!`, 1800);
      return;
    }
    if (msg.type === 'snapshot' && matchModeRef.current === 'pvp_guest') {
      applyGuestSnapshot(msg.data);
      return;
    }
    if (msg.type === 'match_over' && matchModeRef.current === 'pvp_guest' && !doneRef.current) {
      doneRef.current = true;
      const guestWon = msg.winner === 'guest';
      // Both scores in match_over already include the winner's bonus.
      const finalScore = msg.guestScore;
      if (guestWon) {
        sound.playVictory();
        onComplete(finalScore, mistakesRef.current);
      } else {
        sound.playDefeat();
        onDefeat(finalScore, mistakesRef.current);
      }
    }
  };

  const startSoloCampaign = async () => {
    if(soloPending.current||matchModeRef.current!=='lobby')return;
    soloPending.current=true;
    try{
      const paid=await spend(1,()=>soloPending.current&&matchModeRef.current==='lobby');
      if(!soloPending.current)return;
      if(!paid){onNeedCoins();return;}
    }catch{onStorageError();return;}
    finally{soloPending.current=false;}
    sound.playClick();
    p2pRef.current?.destroy();
    p2pRef.current = null;
    resetBattlefield('solo');
    setMatchMode('solo');
  };

  const handleConnectionState = (state: P2PConnectionState, detail?: string) => {
    setP2pState(state);
    setP2pDetail(detail ?? '');
    if (state === 'closed' && !doneRef.current) {
      ready.current?.(false);
      p2pRef.current = null;
      matchModeRef.current = 'lobby';
      setLobbyPanel('menu');
      setMatchMode('lobby');
      if (refillTimerRef.current) window.clearInterval(refillTimerRef.current);
    }
  };

  const startHostingRoom = () => {
    if(soloPending.current)return;
    if(!balance){onNeedCoins();return;}
    sound.playClick();
    p2pRef.current?.destroy();
    const code = generateRoomCode();
    setRoomCode(code);
    setCodeCopied(false);
    setLobbyPanel('host_wait');
    const session = new BattleP2PSession(
      'host',
      code,
      handleP2PMessage,
      handleConnectionState
    );
    p2pRef.current = session;
    session.start();
  };

  const startJoiningRoom = () => {
    if (p2pState === 'connecting' || p2pState === 'connected') return;
    if(!balance){onNeedCoins();return;}
    const clean = normalizeRoomCode(joinCodeInput);
    if (clean.length !== 6) {
      sound.playError();
      setP2pState('error');
      setP2pDetail('호스트가 알려준 6자리 입장코드를 입력해 주세요.');
      return;
    }
    sound.playClick();
    p2pRef.current?.destroy();
    setRoomCode(clean);
    const session = new BattleP2PSession(
      'guest',
      clean,
      handleP2PMessage,
      (state,detail)=>{
        handleConnectionState(state,detail);
        if(state==='connected')void admit(session);
      }
    );
    p2pRef.current = session;
    session.start();
  };

  const copyRoomCode = async () => {
    if (!roomCode) return;
    try {
      await navigator.clipboard.writeText(roomCode);
    } catch {
      setP2pDetail('복사할 수 없어요. 화면의 6자리 코드를 직접 알려 주세요.');
      return;
    }
    setCodeCopied(true);
    sound.playClick();
    window.setTimeout(() => setCodeCopied(false), 1800);
  };

  const scrollToX = (targetX: number) => {
    const el = scrollWrapRef.current;
    if (!el) return;
    el.scrollTo({ left: Math.max(0, targetX - el.clientWidth * 0.5), behavior: 'smooth' });
  };

  const scrollToFrontline = () => {
    const allies = unitsRef.current.filter((u) => u.team === 'ally' && !u.dying);
    const enemies = unitsRef.current.filter((u) => u.team === 'enemy' && !u.dying);
    const avgX =
      allies.length && enemies.length
        ? (Math.max(...allies.map((a) => a.x)) + Math.min(...enemies.map((e) => e.x))) * 0.5
        : FIELD_W * 0.42;
    scrollToX(avgX);
  };

  // Scroll to active frontline when entering a match on the 4x 5600px battlefield
  useEffect(() => {
    if (matchMode === 'lobby') return;
    if (scrollWrapRef.current) {
      const el = scrollWrapRef.current;
      el.scrollLeft = Math.max(0, FIELD_W * 0.48 - el.clientWidth * 0.5);
    }
  }, [matchMode]);

  // 60 FPS WebGL2 4x Ultra-Wide Horizontal Left <-> Right Battle Engine!
  useEffect(() => {
    if (matchMode === 'lobby') return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = 1; // Keep 5600px within GPU MAX_TEXTURE_SIZE cleanly on all devices
    const webgl = new WebGLStagePresenter(canvas, FIELD_W, FIELD_H, 'battle', dpr);
    const ctx = webgl.drawCtx;

    const moveSheets: Record<UnitClass, HTMLImageElement> = {
      spearman: new Image(),
      archer: new Image(),
      cavalry: new Image(),
      artillery: new Image(),
    };
    const combatSheets: Record<UnitClass, HTMLImageElement> = {
      spearman: new Image(),
      archer: new Image(),
      cavalry: new Image(),
      artillery: new Image(),
    };
    moveSheets.spearman.src = '/assets/unit-spearman-move-sheet.webp';
    moveSheets.archer.src = '/assets/unit-archer-move-sheet.webp';
    moveSheets.cavalry.src = '/assets/unit-cavalry-move-sheet.webp';
    moveSheets.artillery.src = '/assets/unit-artillery-move-sheet.webp';

    combatSheets.spearman.src = '/assets/unit-spearman-combat-sheet.webp';
    combatSheets.archer.src = '/assets/unit-archer-combat-sheet.webp';
    combatSheets.cavalry.src = '/assets/unit-cavalry-combat-sheet.webp';
    combatSheets.artillery.src = '/assets/unit-artillery-combat-sheet.webp';

    const wallBot = 316;
    const drawAllyGate = createGateRenderer(false, KING_LINE_X, wallBot);
    const drawEnemyGate = createGateRenderer(true, FIELD_W - ENEMY_GOAL_X, wallBot);
    const wallAllyImg = new Image();
    const wallEnemyImg = new Image();
    wallAllyImg.src = '/assets/wall-ally-sheet.webp';
    wallEnemyImg.src = '/assets/wall-enemy-sheet.webp';
    let prevLeftWallTier = 0;
    let prevRightWallTier = 0;

    let rafId = 0;
    let last = performance.now();
    let enemySpawnTick = 0;
    let dustTick = 0;
    let uiTick = 0;
    let snapTick = 0;

    const applyWallDamage = (
      attackerClass: UnitClass,
      attackerTeam: 'ally' | 'enemy',
      hitY: number,
      baseDmg: number
    ) => {
      const isRightWall = attackerTeam === 'ally';
      const siegeMult = attackerClass === 'artillery' ? 2.5 : attackerClass === 'cavalry' ? 1.25 : 1.0;
      const wallHp = isRightWall ? enemyWallHpRef.current : allyWallHpRef.current;
      if (wallHp <= 0) return;
      const dmg = Math.min(wallHp, Math.max(1, Math.round(baseDmg * siegeMult)));
      const wx = isRightWall ? ENEMY_GOAL_X : KING_LINE_X;

      if (isRightWall) {
        enemyWallHpRef.current = Math.max(0, enemyWallHpRef.current - dmg);
        rightWallFlashRef.current = 0.24;
        setScore((s) => s + dmg * 4);
      } else {
        allyWallHpRef.current = Math.max(0, allyWallHpRef.current - dmg);
        leftWallFlashRef.current = 0.24;
        if (matchMode === 'pvp_host') guestScoreRef.current += dmg * 4;
      }

      spawnSparks(wx, hitY, isRightWall ? '#fde047' : '#fb7185', attackerClass === 'artillery' ? 14 : 8);
      spawnDust(wx, hitY + 8, attackerClass === 'artillery' ? 7 : 3, isRightWall ? 'rgba(100, 116, 139, 0.72)' : 'rgba(203, 213, 225, 0.72)');
      spawnWallDebris(
        wx,
        hitY,
        isRightWall ? -1 : 1,
        isRightWall,
        attackerClass === 'artillery' ? 12 : 4,
        attackerClass === 'artillery'
      );
      ringsRef.current.push({
        x: wx,
        y: hitY,
        life: 0,
        maxLife: 0.34,
        maxR: attackerClass === 'artillery' ? 48 : 26,
        color: isRightWall ? '#fb923c' : '#ef4444',
      });
      shakeRef.current = Math.max(shakeRef.current, attackerClass === 'artillery' ? 0.34 : 0.08);
      dmgTextsRef.current.push({
        x: wx + (isRightWall ? -18 : 18),
        y: hitY - 18,
        vy: -42,
        text: attackerClass === 'artillery' ? `공성! -${dmg}` : `성벽 -${dmg}`,
        color: isRightWall ? '#fde047' : '#fda4af',
        crit: attackerClass === 'artillery',
        life: 0,
        maxLife: 0.95,
      });
    };

    const applyDamage = (
      attackerClass: UnitClass,
      attackerTeam: 'ally' | 'enemy',
      attackerX: number,
      attackerY: number,
      target: Soldier,
      baseDmg: number,
      kbPower: number
    ) => {
      const mult = getCounterMultiplier(attackerClass, target.unitClass);
      const isCounter = mult > 1.01;
      const isCrit = !isCounter && (attackerTeam === 'ally' || matchMode === 'pvp_host') && Math.random() < 0.14;
      const rawDmg = baseDmg * mult * (isCrit ? 1.5 : 1);
      const dmg = Math.max(1, Math.round(rawDmg * 10) / 10);

      target.hp = Math.max(0, target.hp - dmg);
      target.hitFlash = 0.14;
      target.squash = 0.28;

      const dx = target.x - attackerX;
      const dy = target.y - attackerY;
      const dist = Math.max(1, Math.hypot(dx, dy));
      target.kbVx += (dx / dist) * kbPower;
      target.kbVy += (dy / dist) * kbPower;

      dmgTextsRef.current.push({
        x: target.x + (Math.random() - 0.5) * 14,
        y: target.y - 26,
        vy: -32,
        text: isCounter ? `상성! -${Math.round(dmg)}` : isCrit ? `치명! -${Math.round(dmg)}` : `-${Math.round(dmg)}`,
        color: isCounter ? '#fde047' : isCrit ? '#fb923c' : attackerTeam === 'ally' ? '#e0f2fe' : '#fecaca',
        crit: isCounter || isCrit,
        life: 0,
        maxLife: 0.72,
      });

      if (target.hp <= 0 && !target.dying) {
        target.dying = true;
        target.deathTimer = 0;
        target.deathDir = dx >= 0 ? 1 : -1;
        target.kbVx = (dx / dist) * 110;
        target.kbVy = (dy / dist) * 110;
        hitstopRef.current = Math.max(hitstopRef.current, 0.036);
        shakeRef.current = Math.max(shakeRef.current, 0.14);
        spawnSparks(target.x, target.y, target.team === 'enemy' ? '#fb923c' : '#93c5fd', 14);
        if (target.team === 'enemy') {
          setScore((sc) => sc + 45);
        } else if (matchMode === 'pvp_host') {
          guestScoreRef.current += 45;
        }
      }
    };

    const drawSoldierSprite = (s: Soldier, now: number) => {
      const isAlly = s.team === 'ally';
      const st = CLASS_STATS[s.unitClass];

      const speed = Math.hypot(s.vx, s.vy);
      const isDeploying = s.unitClass === 'artillery' && s.deployTimer > 0;
      const isFighting = s.inCombat || isDeploying || s.windupTimer > 0 || s.strikeTimer > 0 || s.recoilTimer > 0;
      const isMoving = !isFighting && speed > 5;
      const img = isFighting || s.dying ? combatSheets[s.unitClass] : moveSheets[s.unitClass];

      let frameIdx = 0;
      const drawSize = st.drawSize;
      let bobY = 0;
      let lungeX = 0;
      let lungeY = 0;
      let rotRad = 0;
      let alpha = 1;
      let sx = 1 + s.squash * 0.22;
      let sy = 1 - s.squash * 0.2;

      // Natural LEFT <-> RIGHT facing! Allies face RIGHT (+1), Enemies face LEFT (-1)!
      let faceSign = isAlly ? 1 : -1;
      if (isFighting && Math.abs(s.aimX) > 0.25) {
        faceSign = s.aimX >= 0 ? 1 : -1;
      }

      if (s.dying) {
        frameIdx = 3;
        const p = Math.min(1, s.deathTimer / DEATH_DURATION);
        if (p < 0.24) {
          const t = p / 0.24;
          rotRad = s.deathDir * t * 0.28;
          bobY = -t * 6;
        } else if (p < 0.62) {
          const t = (p - 0.24) / 0.38;
          const ease = t * t;
          rotRad = s.deathDir * (0.28 + ease * (Math.PI * 0.5 - 0.28));
          bobY = -6 + ease * 18;
        } else {
          const t = (p - 0.62) / 0.38;
          rotRad = s.deathDir * (Math.PI * 0.5);
          bobY = 12;
          alpha = Math.max(0, 1 - t);
        }
      } else if (isDeploying) {
        // Artillery unpacking / bracing wheels before first shot!
        frameIdx = 0;
        bobY = Math.sin(now * 0.025) * 1.4;
      } else if (isFighting) {
        if (s.windupTimer > 0) {
          const p = 1 - Math.max(0, Math.min(1, s.windupTimer / st.windup));
          frameIdx = p < 0.45 ? 0 : 1;
          if (s.unitClass === 'spearman' || s.unitClass === 'cavalry') {
            lungeX = -s.aimX * 4 * p;
            lungeY = -s.aimY * 4 * p;
          }
        } else if (s.strikeTimer > 0) {
          const dur = s.unitClass === 'artillery' ? 0.36 : 0.28;
          const p = 1 - Math.max(0, Math.min(1, s.strikeTimer / dur));
          frameIdx = p < 0.68 ? 2 : 3;
          const surge = Math.sin(p * Math.PI);
          if (s.unitClass === 'artillery') {
            lungeX = -s.aimX * 9 * surge;
            lungeY = -s.aimY * 9 * surge;
          } else if (s.unitClass === 'archer') {
            lungeX = -s.aimX * 3 * (1 - p);
            lungeY = -s.aimY * 3 * (1 - p);
          } else {
            const reach = s.unitClass === 'cavalry' ? 14 : 10;
            lungeX = s.aimX * reach * surge;
            lungeY = s.aimY * reach * surge;
          }
        } else if (s.recoilTimer > 0) {
          frameIdx = 3;
        } else {
          frameIdx = 0;
          bobY = Math.sin(now * 0.005 + s.stridePhase) * 0.9;
        }
      } else if (isMoving) {
        const fps =
          s.unitClass === 'cavalry'
            ? 0.0125
            : s.unitClass === 'archer'
              ? 0.0096
              : s.unitClass === 'spearman'
                ? 0.0068
                : 0.0046;
        const bounce =
          s.unitClass === 'cavalry'
            ? 3.8
            : s.unitClass === 'archer'
              ? 2.2
              : s.unitClass === 'spearman'
                ? 1.6
                : 0.9;
        frameIdx = Math.floor(now * fps + s.stridePhase) % 4;
        bobY = -Math.abs(Math.sin(now * fps * Math.PI + s.stridePhase)) * bounce;
      } else {
        frameIdx = 0;
        bobY = Math.sin(now * 0.004 + s.stridePhase) * 0.6;
      }

      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(s.x + lungeX, s.y + bobY + lungeY);

      // Ground shadow + team/combat indicator ring
      ctx.fillStyle = 'rgba(0, 0, 0, 0.42)';
      ctx.beginPath();
      ctx.ellipse(-lungeX * 0.35, 18 - bobY * 0.45, drawSize * 0.32, 7, 0, 0, Math.PI * 2);
      ctx.fill();

      if (!s.dying) {
        ctx.strokeStyle = isDeploying
          ? 'rgba(251, 191, 36, 0.95)'
          : isFighting
            ? isAlly
              ? 'rgba(250, 204, 21, 0.92)'
              : 'rgba(251, 113, 133, 0.95)'
            : isAlly
              ? 'rgba(56, 189, 248, 0.85)'
              : 'rgba(239, 68, 68, 0.9)';
        ctx.lineWidth = isFighting ? 2.6 : 2.1;
        ctx.beginPath();
        ctx.ellipse(-lungeX * 0.35, 18 - bobY * 0.45, drawSize * 0.32, 7, 0, 0, Math.PI * 2);
        ctx.stroke();
      }

      ctx.save();
      ctx.rotate(rotRad);
      ctx.scale(faceSign * sx, sy);

      if (img.complete && img.naturalWidth >= 1024) {
        if (s.dying) {
          ctx.filter = s.deathTimer < 0.18 ? 'brightness(1.8) saturate(0.4)' : 'grayscale(0.7) brightness(0.75)';
        } else if (s.hitFlash > 0) {
          ctx.filter = 'brightness(2.3)';
        } else if (!isAlly) {
          ctx.filter = 'sepia(0.55) hue-rotate(-52deg) saturate(2.5) brightness(0.86) contrast(1.12)';
        }
        ctx.drawImage(
          img,
          frameIdx * 256,
          0,
          256,
          256,
          -drawSize / 2,
          -drawSize / 2 - 4,
          drawSize,
          drawSize
        );
        ctx.filter = 'none';
      }
      ctx.restore();

      // Artillery Setup / Deployment Progress Bar ("⚙️ 설치 중")
      if (!s.dying && isDeploying) {
        const pct = 1 - Math.max(0, Math.min(1, s.deployTimer / ARTILLERY_DEPLOY_TIME));
        const bw = 42;
        const bh = 6;
        const bx = -bw / 2;
        const by = -drawSize * 0.62;
        ctx.fillStyle = 'rgba(15, 23, 42, 0.92)';
        ctx.fillRect(bx - 1, by - 1, bw + 2, bh + 2);
        ctx.fillStyle = '#fbbf24';
        ctx.fillRect(bx, by, bw * pct, bh);
        ctx.font = '800 10px sans-serif';
        ctx.textAlign = 'center';
        ctx.lineWidth = 2.8;
        ctx.strokeStyle = 'rgba(15, 23, 42, 0.95)';
        ctx.strokeText('⚙️ 설치', 0, by - 4);
        ctx.fillStyle = '#fef08a';
        ctx.fillText('⚙️ 설치', 0, by - 4);
      }

      // Delayed-drain HP bar when damaged
      if (!s.dying && (s.hp < s.maxHp || s.displayHp > s.hp + 0.05)) {
        const barW = 34;
        const barH = 5.5;
        const bx = -barW / 2;
        const by = -drawSize * 0.52;
        ctx.fillStyle = 'rgba(15, 23, 42, 0.9)';
        ctx.fillRect(bx - 1, by - 1, barW + 2, barH + 2);
        const lagPct = Math.max(0, Math.min(1, s.displayHp / s.maxHp));
        ctx.fillStyle = '#fef08a';
        ctx.fillRect(bx, by, barW * lagPct, barH);
        const curPct = Math.max(0, Math.min(1, s.hp / s.maxHp));
        ctx.fillStyle = isAlly ? '#22c55e' : '#ef4444';
        ctx.fillRect(bx, by, barW * curPct, barH);
      }

      ctx.restore();
    };

    const frame = (now: number) => {
      const rawDt = Math.min((now - last) / 1000, 0.035);
      last = now;
      if (stagePaused.current || (rankingOpen.current && matchModeRef.current === 'solo')) {
        rafId = requestAnimationFrame(frame);
        return;
      }

      if (hitstopRef.current > 0) {
        hitstopRef.current = Math.max(0, hitstopRef.current - rawDt);
        rafId = requestAnimationFrame(frame);
        return;
      }

      const isPvpHost = matchModeRef.current === 'pvp_host';
      const isPvpGuest = matchModeRef.current === 'pvp_guest';
      const timeScale = isPvpHost || isPvpGuest ? 1 : drawingRef.current ? 0.3 : 1;
      const dt = rawDt * timeScale;
      const dt60 = rawDt * 60;

      if (fieldWrapRef.current) {
        if (shakeRef.current > 0) {
          shakeRef.current = Math.max(0, shakeRef.current - rawDt * 1.6);
          const mag = shakeRef.current * shakeRef.current * 7;
          fieldWrapRef.current.style.transform = `translate(${(Math.sin(now * 0.06) * mag).toFixed(1)}px, ${(Math.cos(now * 0.07) * mag).toFixed(1)}px)`;
        } else {
          fieldWrapRef.current.style.transform = '';
        }
      }

      if (leftWallFlashRef.current > 0) leftWallFlashRef.current = Math.max(0, leftWallFlashRef.current - rawDt);
      if (rightWallFlashRef.current > 0) rightWallFlashRef.current = Math.max(0, rightWallFlashRef.current - rawDt);

      if (isPvpGuest) {
        if (wallCollapseRef.current) wallCollapseRef.current.timer += rawDt;
        // Guest smoothly extrapolates unit positions between 20Hz Host snapshots
        for (const u of unitsRef.current) {
          if (u.displayHp > u.hp) u.displayHp = Math.max(u.hp, u.displayHp - rawDt * 3.8);
          if (u.hitFlash > 0) u.hitFlash = Math.max(0, u.hitFlash - rawDt);
          if (!u.dying && !u.inCombat && u.deployTimer <= 0) {
            u.x += u.vx * rawDt * 0.55;
            u.y += u.vy * rawDt * 0.55;
          }
        }
      } else {
      // Spawn enemy reinforcements from the RIGHT dark fortress gate (Solo mode only!)
      if (!isPvpHost && !doneRef.current && enemiesRemainingToSpawnRef.current > 0) {
        enemySpawnTick += dt;
        const activeEnemies = unitsRef.current.filter((u) => u.team === 'enemy' && !u.dying).length;
        const spawnCadence = Math.max(2.8, 3.8 - (battleStageRef.current - 1) * 0.25);
        if (enemySpawnTick >= spawnCadence && activeEnemies < 12 + battleStageRef.current) {
          enemySpawnTick = 0;
          const batch = Math.min(2, enemiesRemainingToSpawnRef.current);
          enemiesRemainingToSpawnRef.current -= batch;
          const pool: UnitClass[] = ['spearman', 'archer', 'cavalry', 'spearman', 'artillery'];
          for (let i = 0; i < batch; i++) {
            const cls = pool[Math.floor(Math.random() * pool.length)];
            const sy = FIELD_H * 0.5 + (Math.random() - 0.5) * 76;
            unitsRef.current.push(makeSoldier('enemy', cls, ENEMY_GOAL_X - 12, sy));
            spawnDust(ENEMY_GOAL_X - 14, sy, 2);
          }
        }
      }

      dustTick += dt;
      const emitMarchDust = dustTick >= 0.36;
      if (emitMarchDust) dustTick = 0;

      const units = unitsRef.current;

      for (let i = 0; i < units.length; i++) {
        const u = units[i];
        const st = CLASS_STATS[u.unitClass];

        if (u.displayHp > u.hp) u.displayHp = Math.max(u.hp, u.displayHp - rawDt * 3.8);
        if (u.hitFlash > 0) u.hitFlash = Math.max(0, u.hitFlash - rawDt);
        if (Math.abs(u.squash) > 0.005) u.squash *= Math.pow(0.84, dt60);
        else u.squash = 0;

        const isArtilleryDeploying = u.unitClass === 'artillery' && u.deployTimer > 0;
        if (isArtilleryDeploying) {
          u.kbVx = 0;
          u.kbVy = 0;
        } else {
          u.x += u.kbVx * rawDt;
          u.y += u.kbVy * rawDt;
          const kbDecay = Math.pow(0.82, dt60);
          u.kbVx *= kbDecay;
          u.kbVy *= kbDecay;
        }

        const [kbMinY, kbMaxY] = getWalkableYBounds(u.x);
        if (u.y < kbMinY) u.y = kbMinY;
        if (u.y > kbMaxY) u.y = kbMaxY;
        if (u.team === 'enemy' && u.x > ENEMY_GOAL_X + 6) u.x = ENEMY_GOAL_X + 6;
        if (u.x < 72) u.x = 72;

        if (u.dying) {
          u.deathTimer += rawDt;
          if (!u.deathDustSpawned && u.deathTimer >= 0.52) {
            u.deathDustSpawned = true;
            spawnDust(u.x, u.y + 8, 6, 'rgba(214, 200, 180, 0.58)');
          }
          continue;
        }

        if (u.attackCd > 0) u.attackCd -= dt;
        if (u.strikeTimer > 0) u.strikeTimer = Math.max(0, u.strikeTimer - rawDt);
        if (u.recoilTimer > 0) u.recoilTimer = Math.max(0, u.recoilTimer - rawDt);

        // Artillery setup/deployment countdown before firing — completely immobilized!
        if (u.unitClass === 'artillery' && u.deployTimer > 0) {
          u.vx = 0;
          u.vy = 0;
          u.kbVx = 0;
          u.kbVy = 0;
          u.deployTimer -= dt;
          if (u.deployTimer <= 0) {
            u.deployTimer = 0;
            u.deployed = true;
            spawnDust(u.x, u.y + 4, 4, 'rgba(226, 232, 240, 0.6)');
          }
          continue;
        }

        // Execute pending wind-up attack (unit OR opponent castle wall!)
        if (u.windupTimer > 0) {
          u.windupTimer -= dt;
          if (u.windupTimer <= 0) {
            const wallTargetId = u.team === 'ally' ? WALL_TARGET_RIGHT : WALL_TARGET_LEFT;
            const wallX = u.team === 'ally' ? ENEMY_GOAL_X : KING_LINE_X;
            const minRange = u.unitClass === 'artillery' ? ARTILLERY_MIN_RANGE : 0;
            const wallDist = Math.abs(wallX - u.x);
            const attackingWall = u.pendingTargetId === wallTargetId && wallDist >= minRange && wallDist <= st.range + 34;

            if (attackingWall) {
              u.pendingTargetId = null;
              u.aimX = u.team === 'ally' ? 1 : -1;
              u.aimY = 0;
              u.inCombat = true;
              u.strikeTimer = u.unitClass === 'artillery' ? 0.36 : 0.28;
              if (u.unitClass === 'artillery') u.recoilTimer = 0.72;

              if (u.unitClass === 'archer' || u.unitClass === 'artillery') {
                const isCannon = u.unitClass === 'artillery';
                const dist = Math.max(40, Math.abs(wallX - u.x));
                projectilesRef.current.push({
                  id: ++projUid,
                  team: u.team,
                  kind: isCannon ? 'cannonball' : 'arrow',
                  sourceClass: u.unitClass,
                  startX: u.x + u.aimX * 16,
                  startY: u.y - 10,
                  targetX: wallX,
                  targetY: u.y,
                  targetId: wallTargetId,
                  t: 0,
                  duration: isCannon ? Math.max(0.45, dist / 270) : Math.max(0.26, dist / 390),
                  arcHeight: isCannon ? 68 : 34,
                  baseDmg: st.baseDmg,
                  aoeRadius: isCannon ? 70 : 0,
                });
                if (isCannon) {
                  spawnDust(u.x + u.aimX * 18, u.y - 10, 5, 'rgba(241, 245, 249, 0.75)');
                  spawnSparks(u.x + u.aimX * 18, u.y - 10, '#fde047', 7);
                }
              } else {
                const mx = (u.x + wallX) * 0.5;
                slashesRef.current.push({
                  x: mx,
                  y: u.y - 4,
                  angle: u.team === 'ally' ? 0 : Math.PI,
                  color: u.team === 'ally' ? '#fef08a' : '#fb7185',
                  life: 0,
                  maxLife: 0.24,
                  radius: u.unitClass === 'cavalry' ? 32 : 26,
                  thick: u.unitClass === 'cavalry' ? 7 : 5.5,
                });
                applyWallDamage(u.unitClass, u.team, u.y, st.baseDmg);
              }
              continue;
            }

            const reach = st.range + 22;
            let target = units.find((t) => {
              if (t.id !== u.pendingTargetId || t.dying) return false;
              const td = Math.hypot(t.x - u.x, t.y - u.y);
              return td >= minRange && td <= reach;
            });
            if (!target) {
              let bestD = reach;
              for (const cand of units) {
                if (cand.dying || cand.team === u.team) continue;
                const cd = Math.hypot(cand.x - u.x, cand.y - u.y);
                if (cd >= minRange && cd < bestD) {
                  bestD = cd;
                  target = cand;
                }
              }
            }
            u.pendingTargetId = null;
            if (!target) {
              u.attackCd = 0.15;
              u.inCombat = false;
              continue;
            }
            const tDist = Math.max(1, Math.hypot(target.x - u.x, target.y - u.y));
            u.aimX = (target.x - u.x) / tDist;
            u.aimY = (target.y - u.y) / tDist;
            u.inCombat = true;
            u.strikeTimer = u.unitClass === 'artillery' ? 0.36 : 0.28;
            if (u.unitClass === 'artillery') {
              u.recoilTimer = 0.72;
            }

            if (u.unitClass === 'archer' || u.unitClass === 'artillery') {
              const isCannon = u.unitClass === 'artillery';
              const dist = Math.hypot(target.x - u.x, target.y - u.y);
              projectilesRef.current.push({
                id: ++projUid,
                team: u.team,
                kind: isCannon ? 'cannonball' : 'arrow',
                sourceClass: u.unitClass,
                startX: u.x + u.aimX * 16,
                startY: u.y - 10,
                targetX: target.x,
                targetY: target.y,
                targetId: target.id,
                t: 0,
                duration: isCannon ? Math.max(0.45, dist / 270) : Math.max(0.26, dist / 390),
                arcHeight: isCannon ? 68 : 34,
                baseDmg: st.baseDmg,
                aoeRadius: isCannon ? 70 : 0,
              });
              if (isCannon) {
                spawnDust(u.x + u.aimX * 18, u.y - 10, 5, 'rgba(241, 245, 249, 0.75)');
                spawnSparks(u.x + u.aimX * 18, u.y - 10, '#fde047', 7);
              }
            } else {
              const mx = (u.x + target.x) * 0.5;
              const my = (u.y + target.y) * 0.5;
              const angle = Math.atan2(target.y - u.y, target.x - u.x);
              slashesRef.current.push({
                x: mx,
                y: my - 4,
                angle,
                color: u.team === 'ally' ? '#fef08a' : '#fb7185',
                life: 0,
                maxLife: 0.24,
                radius: u.unitClass === 'cavalry' ? 32 : 26,
                thick: u.unitClass === 'cavalry' ? 7 : 5.5,
              });
              ringsRef.current.push({
                x: mx,
                y: my,
                life: 0,
                maxLife: 0.26,
                maxR: 24,
                color: u.team === 'ally' ? '#fde047' : '#f87171',
              });
              spawnSparks(mx, my, u.team === 'ally' ? '#fde047' : '#f87171', 8);
              const kb = u.unitClass === 'cavalry' ? 115 : 70;
              applyDamage(u.unitClass, u.team, u.x, u.y, target, st.baseDmg, kb);
            }
          }
          continue;
        }

        // Target acquisition (strictly prioritize in-range targets; artillery ignores close-range dead-zone!)
        const minRange = u.unitClass === 'artillery' ? ARTILLERY_MIN_RANGE : 0;
        let hasCloseThreat = false;
        let target: Soldier | null = null;
        let bestScore = Infinity;
        let bestDist = Infinity;
        for (let j = 0; j < units.length; j++) {
          const other = units[j];
          if (other.dying || other.team === u.team) continue;
          const d = Math.hypot(other.x - u.x, other.y - u.y);
          if (minRange > 0 && d < minRange) {
            hasCloseThreat = true;
            continue; // Artillery cannot target or attack close-range enemies!
          }
          const inRange = d <= st.range;
          const bonus = st.strongVs.includes(other.unitClass) ? 0.78 : 1.0;
          const sc = (inRange ? 0 : 10000) + d * bonus;
          if (sc < bestScore) {
            bestScore = sc;
            bestDist = d;
            target = other;
          }
        }

        const wallX = u.team === 'ally' ? ENEMY_GOAL_X : KING_LINE_X;
        const distToWall = Math.abs(wallX - u.x);
        const wallTargetId = u.team === 'ally' ? WALL_TARGET_RIGHT : WALL_TARGET_LEFT;

        if (target && bestDist <= st.range) {
          u.inCombat = true;
          const dNorm = Math.max(1, bestDist);
          u.aimX = (target.x - u.x) / dNorm;
          u.aimY = (target.y - u.y) / dNorm;
          u.vx *= 0.72;
          u.vy *= 0.72;

          // Artillery MUST complete setup/deployment before firing after moving (immobilized while setting up)!
          if (u.unitClass === 'artillery' && !u.deployed) {
            u.deployTimer = ARTILLERY_DEPLOY_TIME;
            u.vx = 0;
            u.vy = 0;
            u.kbVx = 0;
            u.kbVy = 0;
            continue;
          }

          if (u.attackCd <= 0) {
            u.attackCd = isPvpHost || u.team === 'ally' ? st.cdAlly : st.cdEnemy;
            u.windupTimer = st.windup;
            u.pendingTargetId = target.id;
          }
        } else if (distToWall <= st.range + 22 && distToWall >= minRange) {
          // Attack the opponent's castle wall!
          u.inCombat = true;
          u.aimX = u.team === 'ally' ? 1 : -1;
          u.aimY = 0;
          u.vx *= 0.7;
          u.vy *= 0.7;

          if (u.unitClass === 'artillery' && !u.deployed) {
            u.deployTimer = ARTILLERY_DEPLOY_TIME;
            u.vx = 0;
            u.vy = 0;
            u.kbVx = 0;
            u.kbVy = 0;
            continue;
          }

          if (u.attackCd <= 0) {
            u.attackCd = isPvpHost || u.team === 'ally' ? st.cdAlly : st.cdEnemy;
            u.windupTimer = st.windup;
            u.pendingTargetId = wallTargetId;
          }
        } else if (u.unitClass === 'artillery' && hasCloseThreat) {
          // Enemy is inside artillery's minimum firing range — cannot attack close enemies!
          u.inCombat = false;
          u.vx = 0;
          u.vy = 0;
        } else if (target && bestDist < 280) {
          u.inCombat = false;
          if (u.unitClass === 'artillery') u.deployed = false; // Must re-deploy after rolling forward!
          const spd = isPvpHost || u.team === 'ally' ? st.allySpeed : st.enemySpeed;
          u.vx = ((target.x - u.x) / bestDist) * spd;
          u.vy = ((target.y - u.y) / bestDist) * spd;
        } else {
          u.inCombat = false;
          if (u.unitClass === 'artillery') u.deployed = false;
          const spd = isPvpHost || u.team === 'ally' ? st.allySpeed : st.enemySpeed;
          u.vx = u.team === 'ally' ? spd : -spd;
          u.vy *= 0.88;
        }

        // Physical bridge parapet & moat obstacle avoidance steering along horizontal road!
        const lookX = u.x + Math.sign(u.vx || (u.team === 'ally' ? 1 : -1)) * 38;
        const [aheadMinY, aheadMaxY] = getWalkableYBounds(lookX);
        const margin = 16;
        if (u.y < aheadMinY + margin) {
          u.vy += (aheadMinY + margin - u.y) * 2.6;
        } else if (u.y > aheadMaxY - margin) {
          u.vy -= (u.y - (aheadMaxY - margin)) * 2.6;
        }

        u.x += u.vx * dt;
        u.y += u.vy * dt;

        const [curMinY, curMaxY] = getWalkableYBounds(u.x);
        if (u.y < curMinY) {
          u.y = curMinY;
          if (u.vy < 0) u.vy = 0;
        } else if (u.y > curMaxY) {
          u.y = curMaxY;
          if (u.vy > 0) u.vy = 0;
        }

        const dustChance =
          u.unitClass === 'cavalry' ? 0.58 : u.unitClass === 'archer' ? 0.34 : u.unitClass === 'spearman' ? 0.24 : 0.14;
        if (emitMarchDust && Math.hypot(u.vx, u.vy) > 10 && Math.random() < dustChance) {
          spawnDust(u.x, u.y, u.unitClass === 'cavalry' ? 2 : 1);
        }

        // Keep soldiers physically in front of both castle walls while besieging them!
        if (u.team === 'ally' && u.x > ENEMY_GOAL_X - 18) {
          u.x = ENEMY_GOAL_X - 18;
          if (u.vx > 0) u.vx = 0;
        }
        if (u.team === 'enemy' && u.x < KING_LINE_X + 18) {
          u.x = KING_LINE_X + 18;
          if (u.vx < 0) u.vx = 0;
        }
      }

      // Soft unit separation (deploying artillery stays completely locked in place!)
      for (let i = 0; i < units.length; i++) {
        const a = units[i];
        if (a.dying) continue;
        const aLocked = a.unitClass === 'artillery' && a.deployTimer > 0;
        for (let j = i + 1; j < units.length; j++) {
          const b = units[j];
          if (b.dying) continue;
          const bLocked = b.unitClass === 'artillery' && b.deployTimer > 0;
          if (aLocked && bLocked) continue;
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const d = Math.hypot(dx, dy);
          const minD = a.team === b.team ? 30 : 28;
          if (d > 0.01 && d < minD) {
            const push = (minD - d) * 0.25;
            const nx = dx / d;
            const ny = dy / d;
            if (!aLocked) {
              const aPush = bLocked ? push * 2 : push;
              a.x -= nx * aPush;
              a.y -= ny * aPush;
              const [aMin, aMax] = getWalkableYBounds(a.x);
              a.y = Math.max(aMin, Math.min(aMax, a.y));
            }
            if (!bLocked) {
              const bPush = aLocked ? push * 2 : push;
              b.x += nx * bPush;
              b.y += ny * bPush;
              const [bMin, bMax] = getWalkableYBounds(b.x);
              b.y = Math.max(bMin, Math.min(bMax, b.y));
            }
          }
        }
      }

      // Step arcing projectiles (Arrows & AoE Cannonballs)
      const nextProjs: Projectile[] = [];
      for (const pr of projectilesRef.current) {
        pr.t += dt / pr.duration;
        if (pr.t >= 1) {
          if (pr.targetId === WALL_TARGET_RIGHT || pr.targetId === WALL_TARGET_LEFT) {
            applyWallDamage(pr.sourceClass, pr.team, pr.targetY, pr.baseDmg);
            if (pr.kind === 'cannonball') {
              for (const cand of units) {
                if (cand.dying || cand.team === pr.team) continue;
                if (Math.hypot(cand.x - pr.targetX, cand.y - pr.targetY) <= pr.aoeRadius) {
                  applyDamage(pr.sourceClass, pr.team, pr.targetX, pr.targetY, cand, pr.baseDmg, 110);
                }
              }
            }
          } else if (pr.kind === 'cannonball') {
            ringsRef.current.push({ x: pr.targetX, y: pr.targetY, life: 0, maxLife: 0.38, maxR: pr.aoeRadius, color: '#fb923c' });
            spawnSparks(pr.targetX, pr.targetY, '#fb923c', 18);
            spawnDust(pr.targetX, pr.targetY, 6, 'rgba(71, 85, 105, 0.65)');
            shakeRef.current = Math.max(shakeRef.current, 0.22);
            for (const cand of units) {
              if (cand.dying || cand.team === pr.team) continue;
              if (Math.hypot(cand.x - pr.targetX, cand.y - pr.targetY) <= pr.aoeRadius) {
                applyDamage(pr.sourceClass, pr.team, pr.targetX, pr.targetY, cand, pr.baseDmg, 110);
              }
            }
          } else {
            const hit =
              units.find((c) => c.id === pr.targetId && !c.dying) ??
              units.find((c) => !c.dying && c.team !== pr.team && Math.hypot(c.x - pr.targetX, c.y - pr.targetY) < 32);
            if (hit) {
              spawnSparks(hit.x, hit.y, pr.team === 'ally' ? '#fde047' : '#f87171', 6);
              applyDamage(pr.sourceClass, pr.team, pr.startX, pr.startY, hit, pr.baseDmg, 38);
            }
          }
          continue;
        }
        nextProjs.push(pr);
      }
      projectilesRef.current = nextProjs;

      unitsRef.current = units.filter((u) => !(u.dying && u.deathTimer >= DEATH_DURATION));

      // Victory & Defeat Checks (Left <-> Right)
      if (!doneRef.current) {
        let closestEnemyX = FIELD_W;
        let curEnemies = 0;
        let curAllies = 0;
        for (const u of unitsRef.current) {
          if (u.dying) continue;
          if (u.team === 'enemy') {
            curEnemies++;
            if (u.x < closestEnemyX) closestEnemyX = u.x;
          } else {
            curAllies++;
          }
        }

        const startWallCollapse = (side: 'left' | 'right') => {
          if (wallCollapseRef.current) return;
          wallCollapseRef.current = { side, timer: 0, duration: WALL_COLLAPSE_SECONDS, burstIdx: 0 };
          const wx = side === 'right' ? ENEMY_GOAL_X : KING_LINE_X;
          const isDark = side === 'right';
          shakeRef.current = Math.max(shakeRef.current, 0.78);
          spawnWallDebris(wx, 225, isDark ? -1 : 1, isDark, 32, true);
          spawnDust(wx, 240, 14, isDark ? 'rgba(71, 85, 105, 0.82)' : 'rgba(203, 213, 225, 0.82)');
          spawnSparks(wx, 215, '#fb923c', 26);
          ringsRef.current.push({ x: wx, y: 225, life: 0, maxLife: 0.58, maxR: 96, color: '#f97316' });
          ringsRef.current.push({ x: wx, y: 205, life: 0, maxLife: 0.44, maxR: 64, color: '#fde047' });
          scrollToX(wx);
          if (side === 'right') sound.playVictory();
          else sound.playDefeat();
        };

        if (!wallCollapseRef.current) {
          if (enemyWallHpRef.current <= 0) {
            startWallCollapse('right');
          } else if (allyWallHpRef.current <= 0) {
            startWallCollapse('left');
          }
        }

        if (wallCollapseRef.current) {
          const col = wallCollapseRef.current;
          col.timer += rawDt;
          const wx = col.side === 'right' ? ENEMY_GOAL_X : KING_LINE_X;
          const isDark = col.side === 'right';
          const nextBurstAt = (col.burstIdx + 1) * 0.28;
          if (col.burstIdx < 4 && col.timer >= nextBurstAt) {
            col.burstIdx++;
            shakeRef.current = Math.max(shakeRef.current, 0.35);
            spawnWallDebris(wx, 185 + col.burstIdx * 24, isDark ? -1 : 1, isDark, 14, true);
            spawnDust(wx, 250, 9, isDark ? 'rgba(51, 65, 85, 0.8)' : 'rgba(186, 178, 160, 0.8)');
            spawnSparks(wx, 200 + col.burstIdx * 16, '#fde047', 12);
          }

          if (col.timer >= col.duration) {
            const collapsedSide = col.side;
            wallCollapseRef.current = null;
            if (isPvpHost) {
              if (collapsedSide === 'right') {
                doneRef.current = true;
                const winScore = scoreRef.current + 300;
                p2pRef.current?.send({
                  type: 'match_over',
                  winner: 'host',
                  hostScore: winScore,
                  guestScore: guestScoreRef.current,
                  hostBreak: 1,
                  guestBreak: 0,
                });
                onComplete(winScore, mistakesRef.current);
              } else {
                doneRef.current = true;
                p2pRef.current?.send({
                  type: 'match_over',
                  winner: 'guest',
                  hostScore: scoreRef.current,
                  guestScore: guestScoreRef.current + 300,
                  hostBreak: 0,
                  guestBreak: 1,
                });
                onDefeat(scoreRef.current, mistakesRef.current);
              }
            } else if (collapsedSide === 'left') {
              doneRef.current = true;
              onDefeat(scoreRef.current, mistakesRef.current);
            } else {
              // Prepare the next wave, but wait for the player before running it.
              stagePaused.current = true;
              setClearedStage(battleStageRef.current);
              setActiveTileId(null);
              const nextSt = battleStageRef.current + 1;
              battleStageRef.current = nextSt;
              setBattleStage(nextSt);
              setScore((s) => s + 350 + (nextSt - 1) * 80);
              const nextEnemyMax = getSoloEnemyWallMaxHp(nextSt);
              allyWallHpRef.current = SOLO_ALLY_WALL_HP;
              allyWallMaxHpRef.current = SOLO_ALLY_WALL_HP;
              enemyWallHpRef.current = nextEnemyMax;
              enemyWallMaxHpRef.current = nextEnemyMax;
              setAllyWallHp(SOLO_ALLY_WALL_HP);
              setEnemyWallHp(nextEnemyMax);
              setEnemyWallMaxHp(nextEnemyMax);

              const nextWave: Soldier[] = [];
              const enemyClasses: UnitClass[] = ['spearman', 'cavalry', 'spearman', 'archer', 'archer', 'spearman', 'cavalry', 'artillery'];
              for (let k = 0; k < enemyClasses.length; k++) {
                const ex = 1540 + Math.floor(k / 3) * 110 + (Math.random() - 0.5) * 28;
                const ey = 175 + (k % 3) * 56 + (Math.random() - 0.5) * 12;
                nextWave.push(makeSoldier('enemy', enemyClasses[k], ex, ey));
              }
              nextWave.push(makeSoldier('ally', 'spearman', 1160, 188));
              nextWave.push(makeSoldier('ally', 'spearman', 1160, 268));
              nextWave.push(makeSoldier('ally', 'archer', 1080, 228));
              nextWave.push(makeSoldier('ally', 'cavalry', 1240, 228));
              unitsRef.current = nextWave;
              projectilesRef.current = [];
              wallDebrisRef.current = [];
              enemiesRemainingToSpawnRef.current = 14 + (nextSt - 1) * 4;
              if (refillTimerRef.current) {
                window.clearInterval(refillTimerRef.current);
                refillTimerRef.current = null;
              }
              setRefillSec(0);
              setTiles(createBattleTiles());
              if (scrollWrapRef.current) {
                const el = scrollWrapRef.current;
                el.scrollLeft = Math.max(0, FIELD_W * 0.48 - el.clientWidth * 0.5);
              }
            }
          }
        }

        uiTick += rawDt;
        if (uiTick >= 0.2) {
          uiTick = 0;
          const totalEnemiesLeft = curEnemies + enemiesRemainingToSpawnRef.current;
          setAllyCount(curAllies);
          setEnemyCount(totalEnemiesLeft);
          setAllyWallHp(Math.round(allyWallHpRef.current));
          setEnemyWallHp(Math.round(enemyWallHpRef.current));
          const isDangerNow = closestEnemyX <= KING_LINE_X + 180 || allyWallHpRef.current < allyWallMaxHpRef.current * 0.45;
          dangerRef.current = isDangerNow;
          setDanger(isDangerNow);
          const dmgPct = Math.round(((enemyWallMaxHpRef.current - enemyWallHpRef.current) / Math.max(1, enemyWallMaxHpRef.current)) * 100);
          setPushPct(Math.max(0, Math.min(100, dmgPct)));
        }

        // Host streams 20Hz authoritative battle snapshots to Guest over P2P!
        if (isPvpHost) {
          snapTick += rawDt;
          if (snapTick >= 0.05) {
            snapTick = 0;
            const snap: BattleNetSnapshot = {
              seq: ++snapSeqRef.current,
              units: unitsRef.current.map((u) => ({
                id: u.id,
                team: u.team,
                unitClass: u.unitClass,
                x: Math.round(u.x * 10) / 10,
                y: Math.round(u.y * 10) / 10,
                vx: Math.round(u.vx),
                vy: Math.round(u.vy),
                hp: Math.round(u.hp * 10) / 10,
                maxHp: u.maxHp,
                inCombat: u.inCombat,
                aimX: Math.round(u.aimX * 100) / 100,
                aimY: Math.round(u.aimY * 100) / 100,
                windupTimer: Math.round(u.windupTimer * 100) / 100,
                strikeTimer: Math.round(u.strikeTimer * 100) / 100,
                recoilTimer: Math.round(u.recoilTimer * 100) / 100,
                deployTimer: Math.round(u.deployTimer * 100) / 100,
                deployed: u.deployed,
                hitFlash: Math.round(u.hitFlash * 100) / 100,
                dying: u.dying,
                deathTimer: Math.round(u.deathTimer * 100) / 100,
                deathDir: u.deathDir,
                stridePhase: Math.round(u.stridePhase * 100) / 100,
              })),
              projectiles: projectilesRef.current.map((p) => ({
                id: p.id,
                team: p.team,
                kind: p.kind,
                startX: Math.round(p.startX),
                startY: Math.round(p.startY),
                targetX: Math.round(p.targetX),
                targetY: Math.round(p.targetY),
                t: Math.round(p.t * 100) / 100,
                arcHeight: p.arcHeight,
              })),
              hostBreak: 0,
              guestBreak: 0,
              goalBreak: PVP_BREAKTHROUGH_GOAL,
              hostWallHp: Math.round(allyWallHpRef.current),
              hostWallMaxHp: allyWallMaxHpRef.current,
              guestWallHp: Math.round(enemyWallHpRef.current),
              guestWallMaxHp: enemyWallMaxHpRef.current,
              hostScore: scoreRef.current,
              guestScore: guestScoreRef.current,
              hostCount: curAllies,
              guestCount: curEnemies,
              banner: latestBannerRef.current,
            };
            p2pRef.current?.send({ type: 'snapshot', data: snap });
          }
        }
      }
      } // end !isPvpGuest authoritative sim block

      // Draw both gates in the same world coordinates as the map.
      ctx.clearRect(0, 0, FIELD_W, FIELD_H);

      // 3D Sprite-Sheet Fortified Castle Gatehouse Wall with 4 Progressive Destruction Stages, Impact Recoil, Smoke & Collapse!
      const getWallDamageTier = (hp: number, maxHp: number, collapseT: number) => {
        if (hp <= 0 || collapseT > 0.35) return 3;
        const pct = hp / Math.max(1, maxHp);
        if (pct <= 0.36) return 2;
        if (pct <= 0.68) return 1;
        return 0;
      };

      const drawCastleWallStructure = (
        wx: number,
        hp: number,
        maxHp: number,
        isDark: boolean,
        flash: number,
        collapseT: number
      ) => {
        const sheet = isDark ? wallEnemyImg : wallAllyImg;
        const pct = Math.max(0, Math.min(1, hp / Math.max(1, maxHp)));
        const dmg = 1 - pct;
        const drawGate = isDark ? drawEnemyGate : drawAllyGate;
        const drawW = 122;
        const drawH = 184;
        const impact = Math.min(1, flash / 0.24);
        const collapseShake = collapseT > 0 && collapseT < 0.65 ? Math.sin(now * 0.14) * 3 * (1 - collapseT) : 0;
        const shudderX = Math.sin(now * 0.11) * 1.2 * impact + collapseShake;
        const recoilPush = (isDark ? 1 : -1) * impact;

        ctx.save();
        ctx.translate(wx + shudderX + recoilPush, wallBot);

        if (sheet.complete && sheet.naturalWidth > 0) {
          const tier = getWallDamageTier(hp, maxHp, collapseT);

          if (collapseT > 0 && collapseT < 0.65) {
            // Smooth dramatic crumble transition from Frame 2 (Breached) into Frame 3 (Collapsed Rubble)!
            const blend = Math.max(0, Math.min(1, (collapseT - 0.12) / 0.48));
            ctx.save();
            ctx.globalAlpha = 1 - blend;
            drawGate(ctx, sheet, 2, blend);
            ctx.restore();

            ctx.save();
            ctx.globalAlpha = blend;
            drawGate(ctx, sheet, 3);
            ctx.restore();
          } else {
            drawGate(ctx, sheet, tier);
          }

          // Directional impact shock flash glow on hit!
          if (impact > 0.02) {
            ctx.save();
            ctx.globalCompositeOperation = 'lighter';
            const flashGrad = ctx.createRadialGradient(
              isDark ? -26 : 26,
              -drawH * 0.48,
              6,
              isDark ? -10 : 10,
              -drawH * 0.48,
              drawW * 0.56
            );
            flashGrad.addColorStop(0, `rgba(254, 240, 138, ${impact * 0.62})`);
            flashGrad.addColorStop(0.5, `rgba(251, 146, 60, ${impact * 0.32})`);
            flashGrad.addColorStop(1, 'rgba(251, 146, 60, 0)');
            ctx.fillStyle = flashGrad;
            ctx.beginPath();
            ctx.arc(isDark ? -12 : 12, -drawH * 0.48, drawW * 0.56, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
          }
        }

        ctx.translate(isDark ? 13 : 9, -29);
        // Flickering fire & glowing embers inside breached gatehouse (< 45% HP or collapsing)
        if (dmg > 0.55 || collapseT > 0) {
          const flick = Math.sin(now * 0.024 + wx) * 5;
          const fireAlpha = collapseT > 0 ? Math.max(0.25, 1 - collapseT * 0.55) : Math.min(1, (dmg - 0.52) * 2.2);
          const flames = [
            { fx: -14, fy: -62, r: 16 + dmg * 10 },
            { fx: 12, fy: -50, r: 14 + dmg * 9 },
            { fx: 0, fy: collapseT > 0.35 ? -44 : -108, r: 13 + dmg * 8 },
          ];
          ctx.save();
          ctx.globalAlpha = fireAlpha;
          for (const fl of flames) {
            const fg = ctx.createRadialGradient(fl.fx, fl.fy, 2, fl.fx, fl.fy - 8 + flick * 0.4, fl.r + 8);
            fg.addColorStop(0, 'rgba(254, 249, 195, 0.92)');
            fg.addColorStop(0.45, 'rgba(249, 115, 22, 0.72)');
            fg.addColorStop(1, 'rgba(220, 38, 38, 0)');
            ctx.fillStyle = fg;
            ctx.beginPath();
            ctx.arc(fl.fx, fl.fy - 6 + flick * 0.3, fl.r + 7, 0, Math.PI * 2);
            ctx.fill();
          }
          ctx.restore();
        }
        ctx.restore();
      };

      const leftCollapseT =
        wallCollapseRef.current?.side === 'left'
          ? Math.min(1, wallCollapseRef.current.timer / wallCollapseRef.current.duration)
          : 0;
      const rightCollapseT =
        wallCollapseRef.current?.side === 'right'
          ? Math.min(1, wallCollapseRef.current.timer / wallCollapseRef.current.duration)
          : 0;

      // Trigger dramatic masonry collapse bursts whenever a wall crosses a damage tier (Intact -> Cracked -> Breached -> Ruins)!
      const curLeftTier = getWallDamageTier(allyWallHpRef.current, allyWallMaxHpRef.current, leftCollapseT);
      const curRightTier = getWallDamageTier(enemyWallHpRef.current, enemyWallMaxHpRef.current, rightCollapseT);
      if (curLeftTier > prevLeftWallTier) {
        spawnWallDebris(KING_LINE_X, 225, 1, false, 18, true);
        spawnDust(KING_LINE_X, 240, 10, 'rgba(148, 163, 184, 0.78)');
        spawnSparks(KING_LINE_X, 220, '#fb923c', 16);
        ringsRef.current.push({ x: KING_LINE_X, y: 230, life: 0, maxLife: 0.46, maxR: 74, color: '#f97316' });
        shakeRef.current = Math.max(shakeRef.current, 0.42);
      }
      prevLeftWallTier = curLeftTier;

      if (curRightTier > prevRightWallTier) {
        spawnWallDebris(ENEMY_GOAL_X, 225, -1, true, 18, true);
        spawnDust(ENEMY_GOAL_X, 240, 10, 'rgba(51, 65, 85, 0.82)');
        spawnSparks(ENEMY_GOAL_X, 220, '#fde047', 16);
        ringsRef.current.push({ x: ENEMY_GOAL_X, y: 230, life: 0, maxLife: 0.46, maxR: 74, color: '#fb923c' });
        shakeRef.current = Math.max(shakeRef.current, 0.42);
      }
      prevRightWallTier = curRightTier;

      // Continuous rising smoke plumes & glowing embers scaling with wall destruction!
      const allyDmg = 1 - allyWallHpRef.current / Math.max(1, allyWallMaxHpRef.current);
      if (allyDmg > 0.28 && Math.random() < 0.14 + allyDmg * 0.28) {
        dustRef.current.push({
          x: KING_LINE_X + (Math.random() - 0.5) * 68,
          y: 195 + Math.random() * 88,
          vx: (Math.random() - 0.5) * 18,
          vy: -26 - Math.random() * 28,
          life: 0,
          maxLife: 0.95 + Math.random() * 0.65,
          r: 8 + allyDmg * 10 + Math.random() * 6,
          tint: allyDmg > 0.6 ? 'rgba(30, 41, 59, 0.68)' : 'rgba(100, 116, 139, 0.52)',
        });
        if (allyDmg > 0.55 && Math.random() < 0.45) {
          spawnSparks(KING_LINE_X + (Math.random() - 0.5) * 52, 230 + Math.random() * 55, '#fb923c', 2);
        }
      }
      const enemyDmg = 1 - enemyWallHpRef.current / Math.max(1, enemyWallMaxHpRef.current);
      if (enemyDmg > 0.28 && Math.random() < 0.14 + enemyDmg * 0.28) {
        dustRef.current.push({
          x: ENEMY_GOAL_X + (Math.random() - 0.5) * 68,
          y: 195 + Math.random() * 88,
          vx: (Math.random() - 0.5) * 18,
          vy: -26 - Math.random() * 28,
          life: 0,
          maxLife: 0.95 + Math.random() * 0.65,
          r: 8 + enemyDmg * 10 + Math.random() * 6,
          tint: enemyDmg > 0.6 ? 'rgba(15, 23, 42, 0.74)' : 'rgba(71, 85, 105, 0.56)',
        });
        if (enemyDmg > 0.55 && Math.random() < 0.45) {
          spawnSparks(ENEMY_GOAL_X + (Math.random() - 0.5) * 52, 230 + Math.random() * 55, '#fde047', 2);
        }
      }

      drawCastleWallStructure(
        KING_LINE_X,
        allyWallHpRef.current,
        allyWallMaxHpRef.current,
        false,
        leftWallFlashRef.current,
        leftCollapseT
      );
      drawCastleWallStructure(
        ENEMY_GOAL_X,
        enemyWallHpRef.current,
        enemyWallMaxHpRef.current,
        true,
        rightWallFlashRef.current,
        rightCollapseT
      );

      // The centered battlefield is cropped vertically on shorter displays.
      const viewportH = scrollWrapRef.current?.clientHeight ?? FIELD_H;
      const crop = Math.max(0, (FIELD_H - viewportH) / 2);
      const drawWallHpBar = (wx: number, hp: number, maxHp: number, label: string, color: string, flash: number) => {
        const bw = 116;
        const bh = 12;
        // Move to the tower, below the king's feet on the shortest screens.
        const by = crop > 100 ? 249 : Math.round(24 + crop);
        if (crop > 6) wx += wx < FIELD_W / 2 ? -110 : 110;
        const bx = wx - bw / 2;
        ctx.save();
        ctx.fillStyle = flash > 0 ? 'rgba(254, 240, 138, 0.95)' : 'rgba(15, 23, 42, 0.92)';
        ctx.fillRect(bx - 2, by - 2, bw + 4, bh + 4);
        ctx.strokeStyle = '#facc15';
        ctx.lineWidth = 1.6;
        ctx.strokeRect(bx - 2, by - 2, bw + 4, bh + 4);
        const pct = Math.max(0, Math.min(1, hp / Math.max(1, maxHp)));
        ctx.fillStyle = color;
        ctx.fillRect(bx, by, bw * pct, bh);
        ctx.font = '900 11.5px sans-serif';
        ctx.textAlign = 'center';
        ctx.lineWidth = 3;
        ctx.strokeStyle = 'rgba(15, 23, 42, 0.95)';
        const txt = `${label} ${Math.round(hp)}/${maxHp}`;
        ctx.strokeText(txt, wx, by - 6);
        ctx.fillStyle = '#fef08a';
        ctx.fillText(txt, wx, by - 6);
        ctx.restore();
      };

      drawWallHpBar(KING_LINE_X, allyWallHpRef.current, allyWallMaxHpRef.current, isPvpHost || isPvpGuest ? '호스트 성벽' : '왕의 성벽', '#38bdf8', leftWallFlashRef.current);
      drawWallHpBar(ENEMY_GOAL_X, enemyWallHpRef.current, enemyWallMaxHpRef.current, isPvpHost || isPvpGuest ? '게스트 성벽' : '적군 성벽', '#ef4444', rightWallFlashRef.current);

      // Dust puffs
      const nextDust: DustPuff[] = [];
      for (const dp of dustRef.current) {
        dp.life += rawDt;
        if (dp.life >= dp.maxLife) continue;
        dp.x += dp.vx * rawDt;
        dp.y += dp.vy * rawDt;
        const t = dp.life / dp.maxLife;
        ctx.save();
        ctx.globalAlpha = (1 - t) * 0.7;
        ctx.fillStyle = dp.tint;
        ctx.beginPath();
        ctx.arc(dp.x, dp.y, dp.r * (0.7 + t * 0.9), 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
        nextDust.push(dp);
      }
      dustRef.current = nextDust;

      // Shockwave rings
      const nextRings: ShockRing[] = [];
      for (const rg of ringsRef.current) {
        rg.life += rawDt;
        if (rg.life >= rg.maxLife) continue;
        const t = rg.life / rg.maxLife;
        ctx.save();
        ctx.globalAlpha = (1 - t) * 0.85;
        ctx.strokeStyle = rg.color;
        ctx.lineWidth = 4 * (1 - t) + 1;
        ctx.beginPath();
        ctx.arc(rg.x, rg.y, rg.maxR * t, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
        nextRings.push(rg);
      }
      ringsRef.current = nextRings;

      // Y-sorted 3D units for clean horizontal depth overlap!
      const sorted = [...unitsRef.current].sort((a, b) => a.y - b.y);
      for (const s of sorted) {
        drawSoldierSprite(s, now);
      }

      // Projectiles (Arcing Arrows & Explosive Cannonballs)
      for (const pr of projectilesRef.current) {
        const t = Math.max(0, Math.min(1, pr.t));
        const px = pr.startX + (pr.targetX - pr.startX) * t;
        const groundY = pr.startY + (pr.targetY - pr.startY) * t;
        const arc = Math.sin(t * Math.PI) * pr.arcHeight;
        const py = groundY - arc;

        ctx.save();
        if (pr.kind === 'cannonball') {
          ctx.fillStyle = 'rgba(0,0,0,0.28)';
          ctx.beginPath();
          ctx.ellipse(px, groundY + 12, 7, 3.5, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#1e293b';
          ctx.strokeStyle = '#fde047';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(px, py, 7.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        } else {
          const prevT = Math.max(0, t - 0.08);
          const prevX = pr.startX + (pr.targetX - pr.startX) * prevT;
          const prevY = pr.startY + (pr.targetY - pr.startY) * prevT - Math.sin(prevT * Math.PI) * pr.arcHeight;
          const ang = Math.atan2(py - prevY, px - prevX);
          ctx.translate(px, py);
          ctx.rotate(ang);
          ctx.strokeStyle = pr.team === 'ally' ? '#fef08a' : '#fda4af';
          ctx.lineWidth = 2.6;
          ctx.beginPath();
          ctx.moveTo(-11, 0);
          ctx.lineTo(7, 0);
          ctx.stroke();
          ctx.fillStyle = '#ffffff';
          ctx.beginPath();
          ctx.moveTo(10, 0);
          ctx.lineTo(4, -3);
          ctx.lineTo(4, 3);
          ctx.closePath();
          ctx.fill();
        }
        ctx.restore();
      }

      // Slash arcs
      const nextSlashes: SlashArc[] = [];
      for (const sl of slashesRef.current) {
        sl.life += rawDt;
        if (sl.life >= sl.maxLife) continue;
        const t = sl.life / sl.maxLife;
        ctx.save();
        ctx.translate(sl.x, sl.y);
        ctx.rotate(sl.angle);
        ctx.globalAlpha = 1 - t;
        ctx.strokeStyle = sl.color;
        ctx.lineWidth = sl.thick * (1 - t * 0.5);
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.arc(0, 0, sl.radius * (0.75 + t * 0.35), -0.95, 0.95);
        ctx.stroke();
        ctx.restore();
        nextSlashes.push(sl);
      }
      slashesRef.current = nextSlashes;

      // Clash sparks
      const nextSparks: ClashSpark[] = [];
      for (const sp of sparksRef.current) {
        sp.life += rawDt;
        if (sp.life >= sp.maxLife) continue;
        sp.vy += 260 * rawDt;
        sp.x += sp.vx * rawDt;
        sp.y += sp.vy * rawDt;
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

      // Physical bouncing stone masonry & timber wall debris!
      const nextDebris: WallDebris[] = [];
      for (const db of wallDebrisRef.current) {
        db.life += rawDt;
        if (db.life >= db.maxLife) continue;
        db.vy += 540 * rawDt;
        db.x += db.vx * rawDt;
        db.y += db.vy * rawDt;
        db.rot += db.vrot * rawDt;
        if (db.y >= db.groundY) {
          db.y = db.groundY;
          db.vy = -Math.abs(db.vy) * 0.36;
          db.vx *= 0.62;
          db.vrot *= 0.55;
        }
        const fade = db.life > db.maxLife * 0.7 ? 1 - (db.life - db.maxLife * 0.7) / (db.maxLife * 0.3) : 1;
        ctx.save();
        ctx.translate(db.x, db.y);
        ctx.rotate(db.rot);
        ctx.globalAlpha = Math.max(0, Math.min(1, fade));
        ctx.fillStyle = db.color;
        ctx.strokeStyle = db.stroke;
        ctx.lineWidth = 0.8;
        const w = db.w / 2;
        const h = db.h / 2;
        ctx.beginPath();
        ctx.moveTo(-w, -h * 0.45);
        ctx.lineTo(-w * 0.3, -h);
        ctx.lineTo(w, -h * 0.8);
        ctx.lineTo(w * 0.76, h);
        ctx.lineTo(-w * 0.85, h * 0.7);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#fff3d26b';
        ctx.beginPath();
        ctx.moveTo(-w, -h * 0.45);
        ctx.lineTo(-w * 0.3, -h);
        ctx.lineTo(w, -h * 0.8);
        ctx.lineTo(w * 0.42, -h * 0.1);
        ctx.fill();
        ctx.restore();
        nextDebris.push(db);
      }
      wallDebrisRef.current = nextDebris;

      // Floating damage & counter callouts
      const nextDmgs: FloatingDmg[] = [];
      for (const ft of dmgTextsRef.current) {
        ft.life += rawDt;
        if (ft.life >= ft.maxLife) continue;
        ft.y += ft.vy * rawDt;
        const t = ft.life / ft.maxLife;
        const scale = t < 0.2 ? 0.7 + (t / 0.2) * 0.5 : 1.2 - t * 0.2;
        ctx.save();
        ctx.globalAlpha = Math.max(0, 1 - t * t);
        ctx.translate(ft.x, ft.y);
        ctx.scale(scale, scale);
        ctx.font = ft.crit ? '900 14.5px sans-serif' : '800 12.5px sans-serif';
        ctx.textAlign = 'center';
        ctx.lineWidth = 3.5;
        ctx.strokeStyle = 'rgba(15, 23, 42, 0.92)';
        ctx.strokeText(ft.text, 0, 0);
        ctx.fillStyle = ft.color;
        ctx.fillText(ft.text, 0, 0);
        ctx.restore();
        nextDmgs.push(ft);
      }
      dmgTextsRef.current = nextDmgs;

      webgl.present(now * 0.001);
      rafId = requestAnimationFrame(frame);
    };

    rafId = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(rafId);
      webgl.dispose();
    };
  }, [matchMode, onComplete, onDefeat]);

  // Diagonal & Short-Answer Quiz Handlers
  const openPolygonTile = (tile: BattlePolygonTile) => {
    if (doneRef.current || tile.cleared) return;
    if (showGuide) setShowGuide(false);
    sound.playClick();
    setActiveTileId(tile.id);
    setDrawnEdges([]);
    setQuizPicked([]);
    setSelectedVertex(null);
    setDragPos(null);
  };

  const consumeTileAndScheduleRefill = (clearedId: string) => {
    setTiles((prev) => {
      const updated = prev.map((t) => (t.id === clearedId ? { ...t, cleared: true } : t));
      if (updated.every((t) => t.cleared) && !refillTimerRef.current) {
        let left = 5;
        setRefillSec(left);
        refillTimerRef.current = window.setInterval(() => {
          if (rankingOpen.current && matchModeRef.current === 'solo') return;
          left -= 1;
          if (left <= 0) {
            if (refillTimerRef.current) {
              window.clearInterval(refillTimerRef.current);
              refillTimerRef.current = null;
            }
            setRefillSec(0);
            setTiles(createBattleTiles());
          } else {
            setRefillSec(left);
          }
        }, 1000);
      }
      return updated;
    });
  };

  const completeTileSummon = (tile: BattlePolygonTile) => {
    streakRef.current += 1;
    const bonus = computeComboBonus(streakRef.current);
    if (streakRef.current >= 2) {
      sound.playCombo(streakRef.current);
      setComboPopup(buildComboPopup(streakRef.current, ++comboIdRef.current));
      if (comboTimerRef.current) window.clearTimeout(comboTimerRef.current);
      comboTimerRef.current = window.setTimeout(() => setComboPopup(null), 1200);
    } else {
      sound.playRescue(3);
    }
    const summoned = tile.summonCount;
    const cls = tile.unitClass;
    const st = CLASS_STATS[cls];
    const clearedId = tile.id;
    const gain = summoned * 35 + bonus;
    if (matchModeRef.current !== 'pvp_guest') setScore((s) => s + gain);
    setActiveTileId(null);
    setDrawnEdges([]);
    setQuizPicked([]);
    setSelectedVertex(null);
    setDragPos(null);
    setCheer(true);
    if (cheerTimerRef.current) window.clearTimeout(cheerTimerRef.current);
    cheerTimerRef.current = window.setTimeout(() => setCheer(false), 750);

    if (matchModeRef.current === 'pvp_guest') {
      p2pRef.current?.send({
        type: 'guest_summon',
        unitClass: cls,
        count: summoned,
        tileName: tile.name,
        scoreGain: gain,
      });
      flashBanner(`${tile.name} 정답! 우측 성문에서 ${st.label} +${summoned} 출격!`, 1800);
    } else {
      spawnAllies(cls, summoned);
      flashBanner(
        matchModeRef.current === 'pvp_host'
          ? `호스트: ${tile.name} 완성! ${st.label} +${summoned} 출격!`
          : `${tile.name} 완성! ${st.label} +${summoned} 출격!`,
        1900
      );
    }

    consumeTileAndScheduleRefill(clearedId);
  };

  const handleQuizChipClick = (chip: string) => {
    if (!activeTile || activeTile.kind !== 'quiz' || !activeTile.quiz) return;
    const q = activeTile.quiz;
    const next = [...quizPicked, chip];
    if (next.length < q.answer.length) {
      sound.playSnap();
      setQuizPicked(next);
      return;
    }
    const isCorrect = next.join('') === q.answer.join('');
    if (isCorrect) {
      completeTileSummon(activeTile);
    } else {
      // No second chance on wrong short-answer: immediately remove this tile!
      streakRef.current = 0;
      setComboPopup(null);
      sound.playError();
      setMistakes((m) => m + 1);
      const failedId = activeTile.id;
      setActiveTileId(null);
      setQuizPicked([]);
      onMistake(`오답! 문항이 사라졌습니다. (${q.hint})`);
      consumeTileAndScheduleRefill(failedId);
    }
  };

  const tryConnectVertex = (fromIdx: number, toIdx: number) => {
    if (!activeTile || fromIdx === toIdx) return;
    if (isAdjacentVertex(fromIdx, toIdx, activeTile.sides)) {
      streakRef.current = 0;
      setComboPopup(null);
      sound.playError();
      setMistakes((m) => m + 1);
      onMistake('이웃한 꼭짓점은 변이에요! 이웃하지 않은 두 꼭짓점을 이어 보세요.');
      return;
    }
    const key = edgeKey(fromIdx, toIdx);
    if (drawnEdges.includes(key)) {
      streakRef.current = 0;
      setComboPopup(null);
      sound.playError();
      setMistakes((m) => m + 1);
      onMistake('이미 그은 대각선이에요! 다른 꼭짓점을 이어 보세요.');
      return;
    }
    sound.playSnap();
    const nextEdges = [...drawnEdges, key];
    setDrawnEdges(nextEdges);

    if (nextEdges.length >= activeTile.diagonalsTotal) {
      completeTileSummon(activeTile);
    }
  };

  const getSvgCoords = (e: React.PointerEvent<SVGSVGElement>) => {
    const svg = svgRef.current;
    if (!svg) return null;
    const matrix = svg.getScreenCTM();
    return matrix ? new DOMPoint(e.clientX, e.clientY).matrixTransform(matrix.inverse()) : null;
  };

  const activeVerts = activeTile
    ? regularPolyVertices(activeTile.sides, 130, 100, 74, activeTile.unitClass === 'artillery')
    : [];

  const handleVertexDown = (idx: number, e: React.PointerEvent) => {
    e.stopPropagation();
    if (!activeTile) return;
    if (selectedVertex === null) {
      sound.playClick();
      setSelectedVertex(idx);
    } else if (selectedVertex === idx) {
      setSelectedVertex(null);
      setDragPos(null);
    } else {
      tryConnectVertex(selectedVertex, idx);
      setSelectedVertex(null);
      setDragPos(null);
    }
  };

  const handleSvgPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (selectedVertex === null) return;
    const pt = getSvgCoords(e);
    if (pt) setDragPos(pt);
  };

  const handleSvgPointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    if (selectedVertex === null || !activeTile) return;
    const pt = getSvgCoords(e);
    if (pt) {
      for (let i = 0; i < activeVerts.length; i++) {
        if (i === selectedVertex) continue;
        if (Math.hypot(pt.x - activeVerts[i].x, pt.y - activeVerts[i].y) <= 24) {
          tryConnectVertex(selectedVertex, i);
          setSelectedVertex(null);
          setDragPos(null);
          return;
        }
      }
    }
    setDragPos(null);
  };

  if (matchMode === 'lobby') {
    return (
      <div className="battle-lobby-root">
        <div className="mine-mission-bar battle-top-bar">
          <span className="mine-mission-badge"><GameIcon name="battle" size={16} /> 왕국 대결전</span>
          <span className="mine-mission-title">솔로 무한 스테이지 또는 1:1 P2P 대결(호스트가 서버 역할)을 선택하세요!</span>
          <span className="mine-mission-count">{balance}코인</span>
        </div>

        <div className="battle-lobby-stage">
          <img src="/assets/battlefield-horiz-bg.webp" alt="" className="battle-lobby-bg" draggable={false} />
          <div className="battle-lobby-overlay">
            {lobbyPanel === 'menu' && (
              <div className="battle-lobby-card">
                <h2><GameIcon name="battle" size={24} /> 왕국 대결전 모드 선택</h2>
                <p className="battle-lobby-sub" role="status">
                  {p2pState === 'closed' ? p2pDetail : '경기 시작 시 한 명당 1코인 · 같은 기기 두 탭은 총 2코인'}
                </p>
                <div className="battle-lobby-grid">
                  <button type="button" className="battle-lobby-opt is-solo" onClick={startSoloCampaign}>
                    <GameIcon name="castle" size={38} />
                    <strong>솔로 무한 캠페인</strong>
                    <small>AI 대군과 무한 스테이지</small>
                  </button>
                  <button type="button" className="battle-lobby-opt is-host" onClick={startHostingRoom}>
                    <GameIcon name="crown" size={38} />
                    <strong>1:1 방 만들기 (호스트)</strong>
                    <small>입장코드 생성 · 내가 서버</small>
                  </button>
                  <button
                    type="button"
                    className="battle-lobby-opt is-guest"
                    onClick={() => {
                      if(soloPending.current)return;
                      if(!balance){onNeedCoins();return;}
                      sound.playClick();
                      setP2pState('idle');
                      setP2pDetail('');
                      setLobbyPanel('guest_join');
                    }}
                  >
                    <GameIcon name="spearman" size={38} />
                    <strong>1:1 방 참가 (게스트)</strong>
                    <small>입장코드 입력 후 접속</small>
                  </button>
                </div>
              </div>
            )}

            {lobbyPanel === 'host_wait' && (
              <div className="battle-lobby-card is-compact">
                <h2><GameIcon name="crown" size={24} /> 호스트 방 개설 완료 (서버 활성)</h2>
                <p className="battle-lobby-sub">아래 입장코드를 친구(게스트)에게 알려주세요. 게스트가 입장하면 즉시 1:1 대결이 시작됩니다!</p>
                <div className="battle-code-box">
                  <span className="battle-code-value" data-testid="host-room-code">{roomCode}</span>
                  <button type="button" className="battle-code-copy-btn" onClick={copyRoomCode}>
                    {codeCopied ? '복사 완료!' : '코드 복사'}
                  </button>
                </div>
                <div className="battle-p2p-status">
                  <span className="battle-p2p-dot" />
                  <span>{p2pDetail || `입장코드 ${roomCode} 게스트 대기 중...`}</span>
                </div>
                <button
                  type="button"
                  className="battle-lobby-back"
                  onClick={() => {
                    ready.current?.(false);
                    sound.playClick();
                    p2pRef.current?.destroy();
                    p2pRef.current = null;
                    setLobbyPanel('menu');
                  }}
                >
                  ← 모드 선택으로 돌아가기
                </button>
              </div>
            )}

            {lobbyPanel === 'guest_join' && (
              <div className="battle-lobby-card is-compact">
                <h2><GameIcon name="spearman" size={24} /> 1:1 게스트 입장</h2>
                <p className="battle-lobby-sub">호스트 화면에 표시된 6자리 입장코드를 입력하세요. (우측 붉은 요새 진영으로 참전합니다)</p>
                <div className="battle-join-row">
                  <input
                    type="text"
                    className="battle-code-input"
                    value={joinCodeInput}
                    onChange={(e) => setJoinCodeInput(normalizeRoomCode(e.target.value))}
                    placeholder="예: K7M4P2"
                    maxLength={6}
                    aria-label="입장코드"
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') startJoiningRoom();
                    }}
                  />
                  <button
                    type="button"
                    className="battle-join-submit"
                    onClick={startJoiningRoom}
                    disabled={p2pState === 'connecting'}
                  >
                    {p2pState === 'connecting' ? '접속 중...' : '입장하기'}
                  </button>
                </div>
                {p2pDetail && (
                  <div className={`battle-p2p-status ${p2pState === 'error' ? 'is-error' : ''}`}>
                    <span>{p2pDetail}</span>
                  </div>
                )}
                <button
                  type="button"
                  className="battle-lobby-back"
                  onClick={() => {
                    ready.current?.(false);
                    sound.playClick();
                    p2pRef.current?.destroy();
                    p2pRef.current = null;
                    setLobbyPanel('menu');
                  }}
                >
                  ← 모드 선택으로 돌아가기
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  const isPvp = matchMode === 'pvp_host' || matchMode === 'pvp_guest';
  const isGuest = matchMode === 'pvp_guest';

  return (
    <div className="battle-horiz-root">
      {clearedStage !== null && (
        <BattleResult
          outcome="stage"
          cleared={clearedStage}
          score={score}
          mistakes={mistakes}
          onContinue={() => {
            setClearedStage(null);
            stagePaused.current = false;
            flashBanner(`STAGE ${battleStage} 돌입! 적 성벽 내구도 ${enemyWallMaxHp}`, 2800);
          }}
        />
      )}
      {/* Top Bar */}
      <div className="mine-mission-bar battle-top-bar">
        <span className="mine-mission-badge">
          {isPvp ? (
            <>
              <GameIcon name={isGuest ? 'battle' : 'crown'} size={16} />
              {isGuest ? '1:1 게스트' : '1:1 호스트'} · 방 {roomCode}
            </>
          ) : (
            <>
              <GameIcon name="battle" size={16} />
              STAGE {battleStage} · 동진 {pushPct}%
            </>
          )}
        </span>
        <span className="mine-mission-title">
          {isPvp
            ? `상대 성벽을 무너뜨리세요! (호스트 성벽 ${allyWallHp}/${allyWallMaxHp} vs 게스트 성벽 ${enemyWallHp}/${enemyWallMaxHp})`
            : `적군 성벽을 공격해 무너뜨리세요! (아군 성벽 ${allyWallHp}/${allyWallMaxHp} · 적 성벽 ${enemyWallHp}/${enemyWallMaxHp})`}
        </span>
        <span className="mine-mission-count"><GameIcon name="star" size={16} /> {score}</span>
      </div>

      {/* TOP: Wide Horizontally Scrollable Medieval Battlefield (1400 x 440) */}
      <div className={`battle-h-shell ${danger ? 'is-danger' : ''}`}>
        <div className="battle-cam-bar">
          <button type="button" className="battle-cam-btn" onClick={() => scrollToX(160)}>
            <GameIcon name="castle" size={15} /> {isPvp ? '호스트 성벽 (좌)' : '왕의 성벽'}
          </button>
          <button type="button" className="battle-cam-btn is-mid" onClick={scrollToFrontline}>
            <GameIcon name="battle" size={15} /> 전선 보기
          </button>
          <button type="button" className="battle-cam-btn" onClick={() => scrollToX(FIELD_W - 160)}>
            <GameIcon name="quiz" size={15} /> {isPvp ? '게스트 요새 (우)' : '적군 요새'}
          </button>
        </div>

        {summonBanner && (
          <div className="battle-summon-banner" role="status">
            {summonBanner}
          </div>
        )}
        <ComboHitOverlay combo={comboPopup} />

        <div ref={scrollWrapRef} className="battle-h-viewport">
          <div
            ref={fieldWrapRef}
            className="battle-h-world"
            style={{ width: `${FIELD_W}px`, height: `${FIELD_H}px` }}
          >
            <img src="/assets/battlefield-horiz-2x-bg.webp" alt="" className="battle-map-img" draggable={false} />
            <canvas
              ref={canvasRef}
              className="battle-canvas"
              style={{ width: `${FIELD_W}px`, height: `${FIELD_H}px` }}
              aria-hidden="true"
            />
            {/* Royal King commanding rightward from top of the LEFT golden castle battlement! */}
            <KingSprite
              mood={cheer ? 'victory' : danger ? 'panic' : 'idle'}
              height={76}
              className="battle-king-left-pos"
            />
            <div
              className="king-full-sprite battle-king-right-pos"
              role="img"
              aria-label={isPvp ? '게스트 요새의 오크 왕' : '적군 요새의 오크 왕'}
            />
          </div>
        </div>
      </div>

      {/* BOTTOM: Compact Status + Counter Matrix + 4x2 Polygon/Quiz Summon Dock */}
      <div className="battle-bottom-dock">
        <div className="battle-bottom-status">
          <span className="battle-stat-ally">
            <GameIcon name={isPvp ? 'crown' : 'spearman'} size={15} />
            {isPvp ? `호스트 ${allyCount}명 · 성벽 ${allyWallHp}` : `아군 ${allyCount}명 · 성벽 ${allyWallHp}`}
          </span>
          <div className="battle-progress-track battle-progress-track--inline">
            <div
              className="battle-progress-fill"
              style={{ width: `${Math.round(100 * (1 - (isGuest ? allyWallHp / allyWallMaxHp : enemyWallHp / enemyWallMaxHp)))}%` }}
            />
          </div>
          <span className="battle-stat-enemy">
            <GameIcon name={isPvp ? 'battle' : 'monster'} size={15} />
            {isPvp ? `게스트 ${enemyCount}명 · 성벽 ${enemyWallHp}` : `적군 ${enemyCount}명 · 성벽 ${enemyWallHp}`}
          </span>
          <span className="battle-counter-pill">
            <GameIcon name="spearman" size={14} />창→기 · <GameIcon name="cavalry" size={14} />기→궁·포 · <GameIcon name="archer" size={14} />궁→창 · <GameIcon name="artillery" size={14} />포 설치 광역
          </span>
        </div>

        {!activeTile && refillSec > 0 ? (
          <div className="battle-refill-wait" role="status">
            <GameIcon name="scroll" size={30} />
            <div>
              <strong>모든 소환 문항 소진! 새 문항 보급까지 {refillSec}초...</strong>
              <div className="battle-refill-track">
                <div className="battle-refill-fill" style={{ width: `${((5 - refillSec) / 5) * 100}%` }} />
              </div>
            </div>
          </div>
        ) : !activeTile ? (
          <div className="battle-poly-grid--bottom">
            {tiles.map((tile) => {
              const st = CLASS_STATS[tile.unitClass];
              const verts = regularPolyVertices(tile.sides, 24, 24, 17, tile.unitClass === 'artillery');
              const ptsStr = verts.map((v) => `${v.x.toFixed(1)},${v.y.toFixed(1)}`).join(' ');
              return (
                <button
                  key={tile.id}
                  type="button"
                  disabled={tile.cleared}
                  onClick={() => openPolygonTile(tile)}
                  className={`battle-poly-card battle-poly-card--sm rm-tile--${tile.theme} ${tile.cleared ? 'is-cleared' : ''}`}
                >
                  {!tile.cleared && (
                    <>
                      <span className="rm-tile-gloss" />
                      {tile.kind === 'quiz' ? (
                        <GameIcon name="scroll" size={34} />
                      ) : (
                        <svg viewBox="0 0 48 48" className="battle-poly-svg--sm" aria-hidden="true">
                          <polygon points={ptsStr} fill="rgba(255,255,255,0.22)" stroke="#ffffff" strokeWidth="3" strokeLinejoin="round" />
                        </svg>
                      )}
                      <div className="battle-poly-meta">
                        <span className="battle-poly-name">{tile.name}</span>
                        <span className="battle-poly-summon">
                          <GameIcon name={tile.unitClass} size={15} /> {st.label} +{tile.summonCount} · {st.speedLabel}
                        </span>
                      </div>
                    </>
                  )}
                </button>
              );
            })}
          </div>
        ) : activeTile.kind === 'quiz' && activeTile.quiz ? (
          <div className="battle-quiz-pad">
            <div className="battle-quiz-qcol">
              <p className="battle-quiz-prompt">
                <GameIcon name="scroll" size={18} /> {activeTile.quiz.prompt}
              </p>
              <div className="battle-quiz-slots">
                {activeTile.quiz.answer.map((_, idx) => (
                  <span
                    key={idx}
                    className={`battle-quiz-slot ${quizPicked[idx] ? 'is-filled' : ''}`}
                  >
                    {quizPicked[idx] ?? '?'}
                  </span>
                ))}
                {activeTile.quiz.unitSuffix && (
                  <span className="battle-quiz-unit">{activeTile.quiz.unitSuffix}</span>
                )}
                <span className="battle-quiz-unit">
                  → <GameIcon name={activeTile.unitClass} size={16} /> {CLASS_STATS[activeTile.unitClass].label} +{activeTile.summonCount}
                </span>
              </div>
              <div className="battle-quiz-actions">
                <button
                  type="button"
                  className="battle-back-btn"
                  onClick={() => {
                    sound.playClick();
                    setQuizPicked((prev) => prev.slice(0, -1));
                  }}
                >
                  지우기
                </button>
                <button
                  type="button"
                  className="battle-back-btn"
                  onClick={() => {
                    sound.playClick();
                    setActiveTileId(null);
                    setQuizPicked([]);
                  }}
                >
                  ← 다른 카드 고르기
                </button>
              </div>
            </div>
            <div className="battle-quiz-tiles">
              {activeTile.quiz.choices.map((ch, i) => (
                <button
                  key={`${ch}-${i}`}
                  type="button"
                  className="battle-quiz-chip"
                  onClick={() => handleQuizChipClick(ch)}
                >
                  {ch}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="battle-draw-pad--bottom">
            <div className="battle-draw-left-info">
              <strong>
                {activeTile.name} 대각선 ({drawnEdges.length}/{activeTile.diagonalsTotal})
              </strong>
              <span>
                → <GameIcon name={activeTile.unitClass} size={16} /> {CLASS_STATS[activeTile.unitClass].label} +{activeTile.summonCount} 출격!
              </span>
              <p>이웃하지 않은 두 꼭짓점을 이어 대각선을 모두 그으세요!</p>
              <button
                type="button"
                className="battle-back-btn"
                onClick={() => {
                  sound.playClick();
                  setActiveTileId(null);
                  setDrawnEdges([]);
                  setSelectedVertex(null);
                  setDragPos(null);
                }}
              >
                ← 다른 도형 고르기
              </button>
            </div>

            <svg
              ref={svgRef}
              viewBox="0 0 260 200"
              className="battle-draw-svg--bottom"
              onPointerMove={handleSvgPointerMove}
              onPointerUp={handleSvgPointerUp}
            >
              <polygon
                points={activeVerts.map((v) => `${v.x.toFixed(1)},${v.y.toFixed(1)}`).join(' ')}
                fill="rgba(30, 41, 59, 0.85)"
                stroke="#38bdf8"
                strokeWidth="3.5"
                strokeLinejoin="round"
              />
              {drawnEdges.map((k) => {
                const [a, b] = k.split('-').map(Number);
                return (
                  <line
                    key={k}
                    x1={activeVerts[a].x}
                    y1={activeVerts[a].y}
                    x2={activeVerts[b].x}
                    y2={activeVerts[b].y}
                    stroke="#fde047"
                    strokeWidth="4"
                    strokeLinecap="round"
                  />
                );
              })}
              {selectedVertex !== null && dragPos && (
                <line
                  x1={activeVerts[selectedVertex].x}
                  y1={activeVerts[selectedVertex].y}
                  x2={dragPos.x}
                  y2={dragPos.y}
                  stroke="#38bdf8"
                  strokeWidth="3"
                  strokeDasharray="6 4"
                  strokeLinecap="round"
                />
              )}
              {activeVerts.map((v, idx) => {
                const isSel = selectedVertex === idx;
                return (
                  <g key={idx} onPointerDown={(e) => handleVertexDown(idx, e)} style={{ cursor: 'pointer' }}>
                    <circle cx={v.x} cy={v.y} r="17" fill="transparent" />
                    <circle cx={v.x} cy={v.y} r={isSel ? 11.5 : 8.5} fill={isSel ? '#38bdf8' : '#fef08a'} stroke="#0f172a" strokeWidth="2.5" />
                    <text x={v.x} y={v.y + 3.5} textAnchor="middle" fontSize="9.5" fontWeight="900" fill="#0f172a" pointerEvents="none">
                      {idx + 1}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>
        )}
      </div>
    </div>
  );
};
