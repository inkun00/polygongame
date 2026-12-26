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
import { createGateRenderer, guardPost } from '../game/castleGate';
import { drawSiegeWallFire } from '../game/siegeWallFire';
import {
  CANNON_IMPACT_DURATION, CANNON_SHOT_DURATION, drawCannonImpact, drawCannonProjectile, drawCannonShot,
} from '../game/siegeCannonEffects';
import { BattleTimeline, moveGuestUnit, shotProgress, visibleStrip } from '../game/battleNet';
import { WebGLStagePresenter } from '../game/webglRenderer';
import { ComboHitOverlay } from './ComboHitOverlay';
import { GameIcon } from './GameIcon';
import { KingSprite } from './KingSprite';
import { BattleRecruitActivity } from './BattleRecruitActivity';

import {
  CLASS_STATS, FIELD_W, FIELD_CENTER, KING_LINE_X, ENEMY_GOAL_X, createGuards,
  ARTILLERY_MIN_RANGE, GUARD_DAMAGE, guardTarget, type WallGuard, getCounterMultiplier, isBow, formationCoverMultiplier, FORMATION_DAMAGE_REDUCTION, type UnitClass,
} from '../game/battleRules';
import { createRecruitQuestion, diagonalError, edgeKey, gradeRecruitActivity, questionLabels, recruitHint, type BattlePolygonTile } from '../game/battleCards';
import { SOLO_OPENING, soloDifficulty, soloMarchSpeed, soloReinforcements } from '../game/soloBattle';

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
  guardSlot?: number;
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

// Render from the local parapet, even when the other device shows a different crop.
function guardOrigin(team: Projectile['team'], slot: number, cannon: boolean, crop: number) {
  const dark = team === 'enemy';
  const post = guardPost(dark, slot, crop);
  const x = post.inward + post.size * (cannon ? 0.38 : 0.21);
  return { startX: dark ? FIELD_W - x : x, startY: post.y - post.size * (cannon ? 0.4 : 0.54) };
}

interface CannonEffect {
  guard?: Pick<Projectile, 'team' | 'guardSlot'>;
  kind: 'shot' | 'impact';
  x: number;
  y: number;
  angle: number;
  age: number;
  seed: number;
  wall: boolean;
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

const FIELD_H = 440;
const LANE_MIN_Y = 150;
const LANE_MAX_Y = 314;
const DEATH_DURATION = 1.1;
const ARTILLERY_DEPLOY_TIME = 1.45; // Seconds to unpack & aim cannon after moving!
const CANNON_RECOIL_TIME = 0.72;
const MAX_CANNON_EFFECTS = 40;
const WALL_TARGET_RIGHT = -1; // Enemy / Guest fortress wall at x = ENEMY_GOAL_X
const WALL_TARGET_LEFT = -2;  // Ally / Host royal castle wall at x = KING_LINE_X
const SOLO_ALLY_WALL_HP = 120;
const PVP_WALL_HP = 160;
const WALL_COLLAPSE_SECONDS = 1.45;
const getSoloEnemyWallMaxHp = (stageNum: number) => 120 + (stageNum - 1) * 45;

function cannonHitsWall(projectile: Projectile) {
  return projectile.targetId === WALL_TARGET_LEFT || projectile.targetId === WALL_TARGET_RIGHT;
}

/**
 * Walkable vertical corridor [minY, maxY] across the horizontal cobblestone causeway:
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

let unitUid = 0;
let projUid = 0;

function regularPolyVertices(sides: number, cx: number, cy: number, r: number, diamond = false): Array<{ x: number; y: number }> {
  const rotDeg = sides === 4 ? (diamond ? -90 : -45) : -90;
  const verts: Array<{ x: number; y: number }> = [];
  for (let i = 0; i < sides; i++) {
    const a = ((rotDeg + (360 / sides) * i) * Math.PI) / 180;
    verts.push({ x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r });
  }
  return verts;
}

interface RoyalArmyBattleProps {
  balance: number;
  onNeedCoins: () => void;
  onStorageError: () => void;
  onComplete: (score: number, mistakes: number) => void;
  onDefeat: (score: number, mistakes: number) => void;
  onMistake: (msg: string, feedback?: 'toast' | 'inline') => void;
}

const UNIT_CLASSES = Object.keys(CLASS_STATS) as UnitClass[];
const PVP_BREAKTHROUGH_GOAL = 5;

interface RecruitmentSlot {
  question: BattlePolygonTile;
  generation: number;
  nextQuestionAt: number | null;
}

// Advance only on admission. A cancelled lobby and an unpaid attempt don't
// consume a starting set. Each new game rotates five places in the 13 types.
const questionKey = 'royal-battle-question-start-v1';
let nextStart = 0;
function beginQuestionSet(shared?: number) {
  let start = shared;
  if (start === undefined) {
    try { start = Number(localStorage.getItem(questionKey) ?? nextStart); }
    catch { start = nextStart; }
  }
  if (!Number.isSafeInteger(start) || start < 0 || start > 1_000_000_000) start = 0;
  nextStart = start + 18;
  try { localStorage.setItem(questionKey, String(nextStart)); } catch { /* In-memory rotation still works. */ }
  return start;
}

function freshRecruitment(previous: RecruitmentSlot[] = [], start = 0): RecruitmentSlot[] {
  return UNIT_CLASSES.map((unitClass, index) => {
    const slot = previous[index];
    if (slot?.nextQuestionAt === null) return { ...slot, question: { ...slot.question } };
    const generation = slot ? slot.generation + 1 : start;
    return { question: createRecruitQuestion(unitClass, generation, start), generation, nextQuestionAt: null };
  });
}

function secondsRemaining(slot: RecruitmentSlot, clock: number) {
  return slot.nextQuestionAt === null ? 0 : Math.max(0, Math.ceil((slot.nextQuestionAt - clock) / 1000));
}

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

  const [showStats, setShowStats] = useState(false);
  const [recruitment, setRecruitment] = useState(freshRecruitment);
  const recruitmentRef = useRef(recruitment);
  const questionStart = useRef(0);
  const recruitClockRef = useRef(0);
  const [recruitClock, setRecruitClock] = useState(0);
  const [selectedClass, setSelectedClass] = useState<UnitClass | null>(null);
  const [drawnEdges, setDrawnEdges] = useState<string[]>([]);
  const [quizPicked, setQuizPicked] = useState<string[]>([]);
  const [activityStatus, setActivityStatus] = useState('');
  const [selectedVertex, setSelectedVertex] = useState<number | null>(null);
  const dragStart = useRef<number | null>(null);
  const [dragPos, setDragPos] = useState<{ x: number; y: number } | null>(null);

  const [score, setScore] = useState(0);
  const [mistakes, setMistakes] = useState(0);
  const [battleStage, setBattleStage] = useState(1);
  const [allyCount, setAllyCount] = useState(4);
  const [enemyCount, setEnemyCount] = useState(SOLO_OPENING.length + soloDifficulty(1).reserves);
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
  const recruitButtonsRef = useRef<HTMLDivElement | null>(null);
  const scrollWrapRef = useRef<HTMLDivElement | null>(null);
  const fieldWrapRef = useRef<HTMLDivElement | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const p2pRef = useRef<BattleP2PSession | null>(null);
  const matchModeRef = useRef<BattleMatchMode>('lobby');
  const unitsRef = useRef<Soldier[]>([]);
  const projectilesRef = useRef<Projectile[]>([]);
  const cannonEffectsRef = useRef<CannonEffect[]>([]);
  const guardsRef = useRef(createGuards());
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
  const enemiesRemainingToSpawnRef = useRef(soloDifficulty(1).reserves);
  const allyWallHpRef = useRef(SOLO_ALLY_WALL_HP);
  const allyWallMaxHpRef = useRef(SOLO_ALLY_WALL_HP);
  const enemyWallHpRef = useRef(getSoloEnemyWallMaxHp(1));
  const enemyWallMaxHpRef = useRef(getSoloEnemyWallMaxHp(1));
  const leftWallFlashRef = useRef(0);
  const rightWallFlashRef = useRef(0);
  const snapSeqRef = useRef(0);
  const timelineRef = useRef(new BattleTimeline());
  const simulationMs = useRef(0);
  const latestBannerRef = useRef<string | null>(null);
  const cheerTimerRef = useRef<number | null>(null);
  const bannerTimerRef = useRef<number | null>(null);
  const comboTimerRef = useRef<number | null>(null);
  const selectedSlot = recruitment.find(slot => slot.question.unitClass === selectedClass);
  const activeTile = selectedSlot?.nextQuestionAt === null ? selectedSlot.question : null;

  const updateRecruitment = (slots: RecruitmentSlot[]) => {
    recruitmentRef.current = slots;
    setRecruitment(slots);
  };

  const clearQuestionInput = () => {
    dragStart.current = null;
    setDrawnEdges([]);
    setQuizPicked([]);
    setActivityStatus('');
    setSelectedVertex(null);
    setDragPos(null);
  };

  const resetRecruitment = (continueQuestions = false) => {
    recruitClockRef.current = 0;
    setRecruitClock(0);
    setSelectedClass(null);
    clearQuestionInput();
    setShowStats(false);
    updateRecruitment(freshRecruitment(continueQuestions ? recruitmentRef.current : [], questionStart.current));
  };

  useEffect(() => { matchModeRef.current = matchMode; }, [matchMode]);
  useEffect(() => { drawingRef.current = Boolean(activeTile) && !showStats; }, [activeTile, showStats]);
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
    };
  }, []);

  useEffect(() => {
    if (matchMode === 'lobby') return;
    let lastTick = performance.now();
    const timer = window.setInterval(() => {
      const now = performance.now();
      const elapsed = now - lastTick;
      lastTick = now;
      if (doneRef.current || stagePaused.current || (matchMode === 'solo' && rankingOpen.current)) return;

      const before = recruitClockRef.current;
      const clock = before + elapsed;
      recruitClockRef.current = clock;
      const slots = recruitmentRef.current;
      if (!slots.some(slot => slot.nextQuestionAt !== null)) return;

      const next = slots.map(slot => {
        if (slot.nextQuestionAt === null || slot.nextQuestionAt > clock) return slot;
        const generation = slot.generation + 1;
        return { question: createRecruitQuestion(slot.question.unitClass, generation, questionStart.current), generation, nextQuestionAt: null };
      });
      if (next.some((slot, index) => slot !== slots[index])) updateRecruitment(next);
      if (slots.some(slot => secondsRemaining(slot, before) !== secondsRemaining(slot, clock))) setRecruitClock(clock);
    }, 125);
    return () => window.clearInterval(timer);
  }, [matchMode, rankingOpen]);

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
    const soloEnemy = !pvpFair && team === 'enemy';
    const stage = battleStageRef.current;
    const hp = soloEnemy ? Math.round(st.maxHp * soloDifficulty(stage).hpScale) : st.maxHp;
    const moveSpd = soloEnemy ? soloMarchSpeed(st, stage) : st.allySpeed;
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
    const sxBase = FIELD_W - 238;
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

  const queueCannonEffect = (projectile: Projectile, kind: CannonEffect['kind'], age = 0) => {
    if (age >= (kind === 'shot' ? CANNON_SHOT_DURATION : CANNON_IMPACT_DURATION)) return;
    const shot = kind === 'shot';
    const dx = projectile.targetX - projectile.startX;
    const dy = projectile.targetY - projectile.startY;
    const effects = cannonEffectsRef.current;
    if (effects.length >= MAX_CANNON_EFFECTS) effects.shift();
    effects.push({
      kind, age, seed: projectile.id, wall: cannonHitsWall(projectile),
      guard: shot && projectile.guardSlot != null ? {team:projectile.team, guardSlot:projectile.guardSlot} : undefined,
      x: shot ? projectile.startX : projectile.targetX,
      y: shot ? projectile.startY : projectile.targetY,
      // The flash follows the painted barrel; the arriving ball follows the arc's tangent.
      angle: shot ? Math.atan2(-0.18, dx < 0 ? -1 : 1) : Math.atan2(dy + projectile.arcHeight * Math.PI, dx),
    });
  };

  // Keep the opening skirmish near the camera as the road grows.
  const soloFormation = (): Soldier[] => {
    const troops = SOLO_OPENING.map((type, i) => makeSoldier(
      'enemy', type, FIELD_CENTER + 40 + Math.floor(i / 3) * 110 + (Math.random() - 0.5) * 28,
      175 + (i % 3) * 56 + (Math.random() - 0.5) * 14
    ));
    troops.push(
      makeSoldier('ally', 'spearman', FIELD_CENTER - 240, 188),
      makeSoldier('ally', 'swordsman', FIELD_CENTER - 240, 268),
      makeSoldier('ally', 'archer', FIELD_CENTER - 320, 228),
      makeSoldier('ally', 'cavalry', FIELD_CENTER - 160, 228)
    );
    return troops;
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
    timelineRef.current = new BattleTimeline();
    simulationMs.current = 0;
    hitstopRef.current = 0;
    setScore(0);
    setMistakes(0);
    setBattleStage(1);
    setAllyWallHp(initAllyMax);
    setAllyWallMaxHp(initAllyMax);
    setEnemyWallHp(initEnemyMax);
    setEnemyWallMaxHp(initEnemyMax);
    setPushPct(0);
    resetRecruitment();
    projectilesRef.current = [];
    cannonEffectsRef.current = [];
    guardsRef.current = createGuards();
    sparksRef.current = [];
    slashesRef.current = [];
    ringsRef.current = [];
    dustRef.current = [];
    wallDebrisRef.current = [];
    wallCollapseRef.current = null;
    dmgTextsRef.current = [];

    if (nextMode === 'solo') {
      unitsRef.current = soloFormation();
      enemiesRemainingToSpawnRef.current = soloDifficulty(1).reserves;
      setAllyCount(4);
      setEnemyCount(SOLO_OPENING.length + enemiesRemainingToSpawnRef.current);
    } else if (nextMode === 'pvp_host') {
      // Symmetrical 1:1 PvP opening vanguard around the central road
      const initial: Soldier[] = [
        makeSoldier('ally', 'spearman', FIELD_CENTER - 260, 188, true),
        makeSoldier('ally', 'spearman', FIELD_CENTER - 260, 268, true),
        makeSoldier('ally', 'archer', FIELD_CENTER - 350, 228, true),
        makeSoldier('enemy', 'spearman', FIELD_CENTER + 260, 188, true),
        makeSoldier('enemy', 'spearman', FIELD_CENTER + 260, 268, true),
        makeSoldier('enemy', 'archer', FIELD_CENTER + 350, 228, true),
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
    if (snap.seq <= snapSeqRef.current) return;
    snapSeqRef.current = snap.seq;
    const prevById = new Map(unitsRef.current.map((u) => [u.id, u]));
    unitsRef.current = snap.units.map((nu) => {
      const prev = prevById.get(nu.id);
      return {
        id: nu.id,
        team: nu.team,
        unitClass: nu.unitClass,
        x: prev?.x ?? nu.x,
        y: prev?.y ?? nu.y,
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
    const previousProjectiles = new Map(projectilesRef.current.map(projectile => [projectile.id, projectile]));
    projectilesRef.current = snap.projectiles.map(np => {
      const previous = previousProjectiles.get(np.id);
      previousProjectiles.delete(np.id);
      const targetId = np.targetId ?? (np.targetX === KING_LINE_X ? WALL_TARGET_LEFT :
        np.targetX === ENEMY_GOAL_X ? WALL_TARGET_RIGHT : null);
      const projectile = {
        ...np, t: Math.max(np.t, previous?.t ?? 0),
        targetId, duration: np.duration ?? 1, baseDmg: 0, aoeRadius: 0,
      };
      if (projectile.kind === 'cannonball' && !previous) queueCannonEffect(projectile, 'shot', np.t * projectile.duration);
      return projectile;
    });
    for (const projectile of previousProjectiles.values()) {
      if (projectile.kind === 'cannonball') queueCannonEffect(projectile, 'impact');
    }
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
      questionStart.current = beginQuestionSet();
      session.send({ type: 'start_match', goalBreak: PVP_BREAKTHROUGH_GOAL, questionStart: questionStart.current });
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
      if (ready.current) questionStart.current = beginQuestionSet(msg.questionStart);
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
      timelineRef.current.push(msg.data, performance.now());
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
    questionStart.current = beginQuestionSet();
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
        : allies.length ? Math.max(...allies.map(a => a.x))
        : enemies.length ? Math.min(...enemies.map(e => e.x)) : FIELD_CENTER;
    scrollToX(avgX);
  };

  // Scroll to active frontline when entering a match
  useEffect(() => {
    if (matchMode === 'lobby') return;
    const el = scrollWrapRef.current;
    if (!el) return;
    let width = el.clientWidth;
    el.scrollLeft = FIELD_CENTER - width / 2;
    const observer = new ResizeObserver(() => {
      if (width === el.clientWidth) return;
      const atRight = el.scrollLeft + width >= FIELD_W - 1;
      if (el.scrollLeft > 0) el.scrollLeft = atRight ? FIELD_W : el.scrollLeft + (width - el.clientWidth) / 2;
      width = el.clientWidth;
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [matchMode]);

  // 60 FPS WebGL2 Horizontal Left <-> Right Battle Engine!
  useEffect(() => {
    if (matchMode === 'lobby') return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = 1; // Keep the battlefield texture below 4096 pixels.
    const multiplayer = matchMode === 'pvp_host' || matchMode === 'pvp_guest';
    const stripAt = (x: number) => visibleStrip(FIELD_W,
      multiplayer ? scrollWrapRef.current?.clientWidth || FIELD_W : FIELD_W, x);
    const webgl = new WebGLStagePresenter(canvas, stripAt(0).width, FIELD_H, 'battle', dpr);
    const ctx = webgl.drawCtx;
    const motionPreference = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    let reducedMotion = motionPreference?.matches ?? false;

    const loadSheets = (action: 'move' | 'combat') => {
      const images = {} as Record<UnitClass, HTMLImageElement>;
      for (const unit of UNIT_CLASSES) {
        const img = new Image();
        img.src = `/assets/unit-${unit}-${action}-sheet.webp`;
        images[unit] = img;
      }
      return images;
    };
    const moveSheets = loadSheets('move');
    const combatSheets = loadSheets('combat');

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
    let visualTime = 0;

    const launchProjectile = (unit: Soldier | WallGuard, targetX: number, targetY: number, targetId: number, distance: number, crop = 0) => {
      const isCannon = unit.unitClass === 'artillery';
      const stationary = 'slot' in unit;
      const facing = !stationary && Math.abs(unit.aimX) > 0.25 ? Math.sign(unit.aimX) : unit.team === 'ally' ? 1 : -1;
      const projectile: Projectile = {
        id: ++projUid,
        team: unit.team,
        kind: isCannon ? 'cannonball' : 'arrow',
        sourceClass: unit.unitClass,
        ...(stationary ? { guardSlot: unit.slot, ...guardOrigin(unit.team, unit.slot, isCannon, crop) } : {
          startX: unit.x + (isCannon ? facing * 27 : unit.aimX * 16),
          startY: unit.y + (isCannon ? 2 : -10),
        }),
        targetX, targetY, targetId, t: 0,
        duration: isCannon ? Math.max(0.45, distance / 270) : Math.max(0.26, distance / 390),
        arcHeight: isCannon ? 68 : unit.unitClass === 'longbow' ? 58 : 34,
        baseDmg: stationary ? GUARD_DAMAGE[unit.unitClass] : CLASS_STATS[unit.unitClass].baseDmg,
        aoeRadius: isCannon ? 70 : 0,
      };
      projectilesRef.current.push(projectile);
      if (isCannon) {
        queueCannonEffect(projectile, 'shot');
        spawnDust(projectile.startX, projectile.startY, 5, 'rgba(158, 145, 125, 0.24)');
        spawnSparks(projectile.startX, projectile.startY, '#df9b62', 7);
      }
    };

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
      const cover = formationCoverMultiplier(target, unitsRef.current);
      const rawDmg = baseDmg * mult * cover * (isCrit ? 1.5 : 1);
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
        text: `${cover < 1 ? '엄호 ' : ''}${isCounter ? '상성! ' : isCrit ? '치명! ' : ''}-${Math.round(dmg)}`,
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
        if (!multiplayer) hitstopRef.current = Math.max(hitstopRef.current, 0.036);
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
      const isCavalry = s.unitClass === 'cavalry';
      const isCannon = s.unitClass === 'artillery';
      const spriteSize = isCavalry ? 84 : drawSize;
      // The mounted sheets share a hoof line at y=248 within each 256px frame.
      const spriteTop = -drawSize / 2 - 4 - (spriteSize - drawSize) * (248 / 256);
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
          if (s.unitClass === 'spearman' || s.unitClass === 'cavalry' || s.unitClass === 'swordsman') {
            lungeX = -s.aimX * 4 * p;
            lungeY = -s.aimY * 4 * p;
          }
        } else if (s.strikeTimer > 0) {
          const dur = s.unitClass === 'artillery' ? 0.36 : 0.28;
          const p = 1 - Math.max(0, Math.min(1, s.strikeTimer / dur));
          frameIdx = p < 0.68 ? 2 : 3;
          const surge = Math.sin(p * Math.PI);
          if (isBow(s.unitClass)) {
            lungeX = -s.aimX * 3 * (1 - p);
            lungeY = -s.aimY * 3 * (1 - p);
          } else if (!isCannon) {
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
            : isBow(s.unitClass)
              ? 0.0096
              : s.unitClass !== 'artillery'
                ? 0.0068
                : 0.0046;
        const bounce =
          s.unitClass === 'cavalry'
            ? 3.8
            : isBow(s.unitClass)
              ? 2.2
              : s.unitClass !== 'artillery'
                ? 1.6
                : 0.9;
        frameIdx = Math.floor(now * fps + s.stridePhase) % 4;
        bobY = -Math.abs(Math.sin(now * fps * Math.PI + s.stridePhase)) * bounce;
      } else {
        frameIdx = 0;
        bobY = Math.sin(now * 0.004 + s.stridePhase) * 0.6;
      }

      if (isCannon && !s.dying && s.recoilTimer > 0) {
        const age = CANNON_RECOIL_TIME - s.recoilTimer;
        const kick = age < 0.065 ? age / 0.065 : Math.max(0, 1 - (age - 0.065) / 0.5) ** 2;
        // Keep the baked flash/smoke poses brief while the world-space smoke continues to drift.
        frameIdx = !reducedMotion && age < 0.05 ? 2 : age < 0.24 ? 3 : 0;
        lungeX -= faceSign * kick * (reducedMotion ? 3 : 9);
        if (!reducedMotion) {
          bobY -= kick * 1.8;
          rotRad = -faceSign * kick * 0.045;
        }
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
          -spriteSize / 2,
          spriteTop,
          spriteSize,
          spriteSize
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
        const by = isCavalry ? spriteTop - 8 : -drawSize * 0.52;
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
      const rawDt = Math.max(0, Math.min((now - last) / 1000, multiplayer ? 0.05 : 0.035));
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
      const difficulty = soloDifficulty(battleStageRef.current);
      const timeScale = !isPvpHost && !isPvpGuest && drawingRef.current ? difficulty.drawingSpeed : 1;
      const dt = rawDt * timeScale;
      const dt60 = rawDt * 60;
      visualTime += rawDt;
      reducedMotion = motionPreference?.matches ?? false;
      const viewport = scrollWrapRef.current;
      const viewportH = viewport?.clientHeight ?? FIELD_H;
      const crop = Math.max(0, (FIELD_H - viewportH) / 2);
      const viewportLeft = viewport?.scrollLeft ?? 0;
      const viewportRight = viewportLeft + (viewport?.clientWidth ?? FIELD_W);
      const inView = (x: number, margin: number) => x >= viewportLeft - margin && x <= viewportRight + margin;

      if (fieldWrapRef.current) {
        if (shakeRef.current > 0) {
          shakeRef.current = Math.max(0, shakeRef.current - rawDt * 1.6);
          const mag = shakeRef.current * shakeRef.current * 7;
          fieldWrapRef.current.style.transform = reducedMotion ? '' : `translate(${(Math.sin(now * 0.06) * mag).toFixed(1)}px, ${(Math.cos(now * 0.07) * mag).toFixed(1)}px)`;
        } else {
          fieldWrapRef.current.style.transform = '';
        }
      }

      if (leftWallFlashRef.current > 0) leftWallFlashRef.current = Math.max(0, leftWallFlashRef.current - rawDt);
      if (rightWallFlashRef.current > 0) rightWallFlashRef.current = Math.max(0, rightWallFlashRef.current - rawDt);

      if (isPvpGuest) {
        if (wallCollapseRef.current) wallCollapseRef.current.timer += rawDt;
        const playback = timelineRef.current.sample(now);
        if (playback) {
          const { current } = playback;
          if (current.seq > snapSeqRef.current) applyGuestSnapshot(current);
          // applyGuestSnapshot preserves the ordering of the current snapshot.
          for (const [i, projectile] of projectilesRef.current.entries()) {
            projectile.t = shotProgress(projectile.t, current.projectiles[i], playback);
          }
          for (const [i, u] of unitsRef.current.entries()) {
            moveGuestUnit(u, current.units[i], playback, rawDt);
            if (u.displayHp > u.hp) u.displayHp = Math.max(u.hp, u.displayHp - rawDt * 3.8);
            if (u.hitFlash > 0) u.hitFlash = Math.max(0, u.hitFlash - rawDt);
            if (u.recoilTimer > 0) u.recoilTimer = Math.max(0, u.recoilTimer - rawDt);
          }
        }
      } else {
      // Spawn enemy reinforcements from the RIGHT dark fortress gate (Solo mode only!)
      if (!isPvpHost && !doneRef.current && enemiesRemainingToSpawnRef.current > 0) {
        enemySpawnTick += dt;
        const activeEnemies = unitsRef.current.filter((u) => u.team === 'enemy' && !u.dying).length;
        if (enemySpawnTick >= difficulty.interval && activeEnemies < difficulty.capacity) {
          enemySpawnTick = 0;
          const batch = Math.min(difficulty.batch, difficulty.capacity - activeEnemies, enemiesRemainingToSpawnRef.current);
          enemiesRemainingToSpawnRef.current -= batch;
          for (const cls of soloReinforcements(unitsRef.current, batch)) {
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
              if (u.unitClass === 'artillery') u.recoilTimer = CANNON_RECOIL_TIME;

              if (isBow(u.unitClass) || u.unitClass === 'artillery') {
                const dist = Math.max(40, Math.abs(wallX - u.x));
                launchProjectile(u, wallX, u.y, wallTargetId, dist);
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
            if (u.unitClass === 'artillery') u.recoilTimer = CANNON_RECOIL_TIME;

            if (isBow(u.unitClass) || u.unitClass === 'artillery') {
              const dist = Math.hypot(target.x - u.x, target.y - u.y);
              launchProjectile(u, target.x, target.y, target.id, dist);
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
          const spd = isPvpHost || u.team === 'ally' ? st.allySpeed : soloMarchSpeed(st, battleStageRef.current);
          u.vx = ((target.x - u.x) / bestDist) * spd;
          u.vy = ((target.y - u.y) / bestDist) * spd;
        } else {
          u.inCombat = false;
          if (u.unitClass === 'artillery') u.deployed = false;
          const spd = isPvpHost || u.team === 'ally' ? st.allySpeed : soloMarchSpeed(st, battleStageRef.current);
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
          u.unitClass === 'cavalry' ? 0.58 : isBow(u.unitClass) ? 0.34 : u.unitClass !== 'artillery' ? 0.24 : 0.14;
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

      // Wall defenders are already deployed. Guests render the host's shots.
      for (const guard of guardsRef.current) {
        const dark = guard.team === 'enemy';
        const hp = dark ? enemyWallHpRef.current : allyWallHpRef.current;
        guard.cooldown -= dt;
        if (guard.cooldown > 0 || wallCollapseRef.current) continue;
        const target = guardTarget(guard, hp, units);
        if (!target) continue;
        const st = CLASS_STATS[guard.unitClass];
        guard.cooldown = dark && !isPvpHost ? st.cdEnemy : st.cdAlly;
        const distance = Math.abs(target.x - (dark ? ENEMY_GOAL_X : KING_LINE_X));
        launchProjectile(guard, target.x, target.y, target.id, distance, crop);
      }

      // Step arcing projectiles (Arrows & AoE Cannonballs)
      const nextProjs: Projectile[] = [];
      for (const pr of projectilesRef.current) {
        pr.t += dt / pr.duration;
        if (pr.t >= 1) {
          if (pr.kind === 'cannonball') queueCannonEffect(pr, 'impact');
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
            ringsRef.current.push({ x: pr.targetX, y: pr.targetY, life: 0, maxLife: 0.38, maxR: pr.aoeRadius, color: 'rgba(207, 171, 127, 0.27)' });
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
              // Wall knockback must not depend on the host's viewport crop.
              const origin = pr.guardSlot == null ? pr : guardOrigin(pr.team, pr.guardSlot, false, 0);
              applyDamage(pr.sourceClass, pr.team, origin.startX, origin.startY, hit, pr.baseDmg, 38);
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

              unitsRef.current = soloFormation();
              projectilesRef.current = [];
              cannonEffectsRef.current = [];
              guardsRef.current = createGuards();
              wallDebrisRef.current = [];
              enemySpawnTick = 0;
              enemiesRemainingToSpawnRef.current = soloDifficulty(nextSt).reserves;
              setAllyCount(4);
              setEnemyCount(SOLO_OPENING.length + enemiesRemainingToSpawnRef.current);
              setPushPct(0);
              resetRecruitment(true);
              if (scrollWrapRef.current) {
                const el = scrollWrapRef.current;
                el.scrollLeft = Math.max(0, FIELD_CENTER - el.clientWidth * 0.5);
              }
            }
          }
        }

        uiTick += rawDt;
        if (uiTick >= 0.2 && !stagePaused.current) {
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
        if (isPvpHost && !doneRef.current) {
          simulationMs.current += rawDt * 1000;
          snapTick += rawDt;
          if (snapTick >= 0.05 && p2pRef.current?.canSendSnapshot) {
            snapTick %= 0.05;
            const snap: BattleNetSnapshot = {
              timeMs: Math.round(simulationMs.current),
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
                sourceClass: p.sourceClass,
                guardSlot: p.guardSlot,
                startX: Math.round(p.startX),
                startY: Math.round(p.startY),
                targetX: Math.round(p.targetX),
                targetY: Math.round(p.targetY),
                t: Math.round(p.t * 100) / 100,
                arcHeight: p.arcHeight,
                targetId: p.targetId,
                duration: Math.round(p.duration * 1000) / 1000,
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
      const strip = stripAt(viewportLeft);
      webgl.resizeWidth(strip.width);
      if (canvas.style.width !== strip.width + 'px') canvas.style.width = strip.width + 'px';
      if (canvas.style.left !== strip.left + 'px') canvas.style.left = strip.left + 'px';
      ctx.setTransform(1, 0, 0, 1, -strip.left, 0);
      ctx.clearRect(strip.left, 0, strip.width, FIELD_H);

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
        if (multiplayer && !inView(wx, 250)) return;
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
            const flashStrength = impact * (reducedMotion ? 0.28 : 0.75);
            flashGrad.addColorStop(0, `rgba(254, 240, 138, ${flashStrength * 0.62})`);
            flashGrad.addColorStop(0.5, `rgba(251, 146, 60, ${flashStrength * 0.32})`);
            flashGrad.addColorStop(1, 'rgba(251, 146, 60, 0)');
            ctx.fillStyle = flashGrad;
            ctx.beginPath();
            ctx.arc(isDark ? -12 : 12, -drawH * 0.48, drawW * 0.56, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
          }
        }

        if (inView(wx, 180)) {
          drawSiegeWallFire(ctx, { time: visualTime, damage: dmg, collapse: collapseT, dark: isDark, reducedMotion });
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

      for (const guard of guardsRef.current) {
        const dark = guard.team === 'enemy';
        if ((dark ? enemyWallHpRef.current : allyWallHpRef.current) <= 0) continue;
        const sheet = combatSheets[guard.unitClass];
        if (!sheet.complete || !sheet.naturalWidth) continue;
        const post = guardPost(dark, guard.slot, crop);
        const x = dark ? FIELD_W - post.inward : post.inward;
        if (multiplayer && !inView(x, 160)) continue;
        const shot = projectilesRef.current.find(p => p.team === guard.team && p.guardSlot === guard.slot);
        const cannon = guard.unitClass === 'artillery';
        const age = shot ? shot.t * shot.duration : Infinity;
        const frame = cannon ? (age < 0.055 && !reducedMotion ? 2 : age < 0.25 ? 3 : 0)
          : age < 0.13 ? 2 : age < 0.34 ? 3 : 0;
        ctx.save();
        ctx.translate(x, post.y);
        if (dark) {
          ctx.scale(-1, 1);
          ctx.filter = 'sepia(0.55) hue-rotate(-52deg) saturate(2.5) brightness(0.86) contrast(1.12)';
        }
        ctx.fillStyle = '#24141088';
        ctx.beginPath();
        ctx.ellipse(0, -2, post.size * (cannon ? 0.39 : 0.25), 3, 0, 0, Math.PI * 2);
        ctx.fill();
        if (cannon && !reducedMotion) ctx.translate(-4 * Math.max(0, 1 - age / 0.35), 0);
        ctx.drawImage(sheet, frame * 256, 0, 256, 256, -post.size / 2, -post.size, post.size, post.size);
        ctx.restore();
      }

      const drawWallHpBar = (wx: number, hp: number, maxHp: number, label: string, color: string, flash: number) => {
        if (multiplayer && !inView(wx, 250)) return;
        const bw = 116;
        const bh = 12;
        // Move to the tower, below the king's feet on the shortest screens.
        const by = crop > 66 ? Math.min(249, FIELD_H - crop - 16) : Math.round(24 + crop);
        if (crop > 6) wx = wx < FIELD_W / 2 ? 72 : FIELD_W - 72;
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
      const sorted = multiplayer ? unitsRef.current.filter(u => inView(u.x, 160)) : [...unitsRef.current];
      sorted.sort((a, b) => a.y - b.y);
      for (const s of sorted) {
        drawSoldierSprite(s, now);
      }

      // Projectiles (Arcing Arrows & Explosive Cannonballs)
      for (const pr of projectilesRef.current) {
        const { startX, startY } = pr.guardSlot == null ? pr :
          guardOrigin(pr.team, pr.guardSlot, pr.kind === 'cannonball', crop);
        if (pr.kind === 'cannonball') {
          const x = startX + (pr.targetX - startX) * pr.t;
          if (inView(x, 55)) drawCannonProjectile(ctx, { ...pr, startX, startY, progress: pr.t }, reducedMotion);
          continue;
        }
        const t = Math.max(0, Math.min(1, pr.t));
        const px = startX + (pr.targetX - startX) * t;
        const groundY = startY + (pr.targetY - startY) * t;
        const arc = Math.sin(t * Math.PI) * pr.arcHeight;
        const py = groundY - arc;

        ctx.save();
        const prevT = Math.max(0, t - 0.08);
        const prevX = startX + (pr.targetX - startX) * prevT;
        const prevY = startY + (pr.targetY - startY) * prevT - Math.sin(prevT * Math.PI) * pr.arcHeight;
        const ang = Math.atan2(py - prevY, px - prevX);
        ctx.translate(px, py);
        ctx.rotate(ang);
        ctx.strokeStyle = pr.team === 'ally' ? '#fef08a' : '#fda4af';
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.moveTo(pr.sourceClass === 'longbow' ? -19 : -11, 0);
        ctx.lineTo(7, 0);
        ctx.stroke();
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.moveTo(10, 0);
        ctx.lineTo(4, -3);
        ctx.lineTo(4, 3);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }

      const activeCannonEffects: CannonEffect[] = [];
      for (const effect of cannonEffectsRef.current) {
        const shot = effect.kind === 'shot';
        if (effect.guard?.guardSlot != null) {
          const muzzle = guardOrigin(effect.guard.team, effect.guard.guardSlot, true, crop);
          effect.x = muzzle.startX;
          effect.y = muzzle.startY;
        }
        if (inView(effect.x, shot ? 110 : 135)) {
          if (shot) drawCannonShot(ctx, { ...effect, reducedMotion });
          else drawCannonImpact(ctx, { ...effect, reducedMotion });
        }
        effect.age += rawDt;
        if (effect.age < (shot ? CANNON_SHOT_DURATION : CANNON_IMPACT_DURATION)) activeCannonEffects.push(effect);
      }
      cannonEffectsRef.current = activeCannonEffects;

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

      drawWallHpBar(KING_LINE_X, allyWallHpRef.current, allyWallMaxHpRef.current, isPvpHost || isPvpGuest ? '호스트 성벽' : '왕의 성벽', '#38bdf8', leftWallFlashRef.current);
      drawWallHpBar(ENEMY_GOAL_X, enemyWallHpRef.current, enemyWallMaxHpRef.current, isPvpHost || isPvpGuest ? '게스트 성벽' : '적군 성벽', '#ef4444', rightWallFlashRef.current);

      webgl.present(now * 0.001);
      rafId = requestAnimationFrame(frame);
    };

    rafId = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(rafId);
      webgl.dispose();
    };
  }, [matchMode, onComplete, onDefeat]);

  const selectRecruitClass = (unitClass: UnitClass) => {
    if (doneRef.current || stagePaused.current) return;
    if (showGuide) setShowGuide(false);
    sound.playClick();
    setShowStats(false);
    if (selectedClass === unitClass) return;
    clearQuestionInput();
    setSelectedClass(unitClass);
  };

  const canAnswer = (question: BattlePolygonTile) => (
    matchModeRef.current !== 'lobby' && !doneRef.current && !stagePaused.current &&
    !(matchModeRef.current === 'solo' && rankingOpen.current) &&
    recruitmentRef.current.some(slot => slot.question === question && slot.nextQuestionAt === null)
  );

  const completeTileSummon = (tile: BattlePolygonTile) => {
    if (!canAnswer(tile)) return;
    const cls = tile.unitClass;
    const st = CLASS_STATS[cls];
    const clock = recruitClockRef.current;
    const nextQuestionAt = clock + st.recruitCooldown * 1000;
    updateRecruitment(recruitmentRef.current.map(slot => slot.question === tile ? { ...slot, nextQuestionAt } : slot));
    setRecruitClock(clock);
    clearQuestionInput();
    recruitButtonsRef.current?.querySelector<HTMLButtonElement>(`[data-unit="${cls}"]`)?.focus({ preventScroll: true });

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
    const gain = summoned * 35 + bonus;
    if (matchModeRef.current !== 'pvp_guest') setScore((s) => s + gain);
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

  };

  const gradeChoice = (tile: BattlePolygonTile, correct: boolean, hint: string) => {
    if (!canAnswer(tile)) return;
    if (correct) {
      completeTileSummon(tile);
      return;
    }
    streakRef.current = 0;
    setComboPopup(null);
    sound.playError();
    setMistakes((m) => m + 1);
    setQuizPicked([]);
    const message = `다시 풀어 보세요. ${hint}`;
    if (tile.activity) setActivityStatus(message);
    onMistake(message, tile.activity ? 'inline' : 'toast');
  };

  const submitRecruitActivity = (tile: BattlePolygonTile, answer: number[]) => {
    const activity = tile.activity;
    if (!activity) return;
    const correct = gradeRecruitActivity(activity, answer);
    gradeChoice(tile, correct, correct ? '' : recruitHint(activity, answer));
  };

  const handleQuizChipClick = (chip: string) => {
    if (!activeTile?.quiz) return;
    const q = activeTile.quiz;
    const next = [...quizPicked, chip];
    if (next.length < q.answer.length) {
      sound.playSnap();
      setQuizPicked(next);
      return;
    }
    gradeChoice(activeTile, next.join('') === q.answer.join(''), q.hint);
  };

  const tryConnectVertex = (fromIdx: number, toIdx: number) => {
    if (!activeTile || !canAnswer(activeTile) || fromIdx === toIdx) return;
    const error = diagonalError(activeTile, fromIdx, toIdx, drawnEdges);
    if (error) {
      streakRef.current = 0;
      setComboPopup(null);
      sound.playError();
      setMistakes((m) => m + 1);
      onMistake(error);
      return;
    }
    const key = edgeKey(fromIdx, toIdx);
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
  const previewVertex = activeVerts[dragStart.current ?? selectedVertex ?? -1];

  // Finish taps on click, after touch release, so a newly revealed card
  // cannot receive the synthetic click from the final vertex.
  const handleVertexClick = (idx: number) => {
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
    if (!e.buttons) dragStart.current = null;
    if (selectedVertex === null && dragStart.current === null) return;
    const pt = getSvgCoords(e);
    if (pt) setDragPos(pt);
  };

  const handleSvgPointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    const start = dragStart.current;
    dragStart.current = null;
    if (start === null || !activeTile) return;
    const pt = getSvgCoords(e);
    if (pt) {
      for (let i = 0; i < activeVerts.length; i++) {
        if (i === start) continue;
        if (Math.hypot(pt.x - activeVerts[i].x, pt.y - activeVerts[i].y) <= 24) {
          tryConnectVertex(start, i);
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
                    <small>자주 쓰는 병종을 노리는 적 증원군</small>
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

      {/* TOP: Wide Horizontally Scrollable Medieval Battlefield */}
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
            <img src="/assets/battlefield-kingdom.webp" alt="" className="battle-map-img" draggable={false} />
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

      {/* Recruitment controls stay visible while a question is open. */}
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
          <button type="button" className="battle-counter-pill" aria-expanded={showStats}
            onClick={() => { sound.playClick(); setShowStats(!showStats); }}>
            <GameIcon name="battle" size={15} /> {showStats ? '문제로 돌아가기' : '병종 상성 · 능력치'}
          </button>
        </div>

        <div className="battle-recruit-grid" ref={recruitButtonsRef} role="group" aria-label="출병 병종">
          {recruitment.map(slot => {
            const tile = slot.question;
            const unitClass = tile.unitClass;
            const st = CLASS_STATS[unitClass];
            const cooling = slot.nextQuestionAt !== null;
            const remaining = secondsRemaining(slot, recruitClock);
            const selected = selectedClass === unitClass && !showStats;
            return (
              <button key={unitClass} type="button" data-unit={unitClass} data-kind={tile.kind}
                aria-pressed={selected} aria-controls="battle-recruit-question"
                onClick={() => selectRecruitClass(unitClass)}
                className={`battle-recruit-btn theme-${tile.theme}${selected ? ' is-selected' : ''}${cooling ? ' is-cooling' : ''}`}>
                <GameIcon name={unitClass} size={28} />
                <span className="battle-recruit-meta">
                  <strong className="battle-recruit-name">{st.label}</strong>
                  <span className="battle-recruit-role">{st.strongVs.map(type => CLASS_STATS[type].label).join('·')}에 강함</span>
                </span>
                <span className="battle-recruit-time">{cooling ? `남은 ${remaining}초` : `${questionLabels[tile.kind]} ${st.recruitCooldown}초`}</span>
                {cooling && <span className="battle-recruit-progress" aria-hidden="true" style={{ width: `${100 * remaining / st.recruitCooldown}%` }} />}
              </button>
            );
          })}
        </div>

        <div id="battle-recruit-question">
        {showStats ? (
          <div className="battle-unit-guide">
            {UNIT_CLASSES.map(type => {
              const st = CLASS_STATS[type];
              return (
                <div key={type} className="battle-unit-row">
                  <strong><GameIcon name={type} size={22} />{st.label}</strong>
                  <span>체력 {st.maxHp} · 공격 {st.baseDmg} · 사거리 {st.range}</span>
                  <span>속도 {st.allySpeed} · 공격 간격 {st.cdAlly}초 · 출병 대기 {st.recruitCooldown}초</span>
                  <b>강점 {st.strongVs.map(t => CLASS_STATS[t].label).join('·')} ×{st.counterMult}</b>
                  <span>{st.formationRole}</span>
                </div>
              );
            })}
            <p>성벽 수비대 · 장궁병 3명(공격력 {GUARD_DAMAGE.longbow})과 포병 2명(공격력 {GUARD_DAMAGE.artillery})이 성벽을 지켜요.</p>
            <p>창병이나 검병이 가까운 앞줄에 있으면 뒤의 궁병·장궁병·포병이 받는 피해가 {FORMATION_DAMAGE_REDUCTION}% 줄어요.</p>
          </div>
        ) : !activeTile ? (
          selectedSlot && <div className="battle-recruit-wait" role="status">
            <strong>{CLASS_STATS[selectedSlot.question.unitClass].label} 다음 문제까지 {secondsRemaining(selectedSlot, recruitClock)}초</strong>
            <span>기다리는 동안 다른 병종을 출병시킬 수 있어요.</span>
          </div>
        ) : activeTile.activity ? (
          <BattleRecruitActivity key={activeTile.id} activity={activeTile.activity} unitClass={activeTile.unitClass}
            summonCount={activeTile.summonCount} status={activityStatus}
            onEdit={() => setActivityStatus('')} onSubmit={answer => submitRecruitActivity(activeTile, answer)} />
        ) : activeTile.kind === 'shape' ? (
          <div className="battle-quiz-pad battle-shape-pad">
            <div className="battle-quiz-qcol">
              <p className="battle-quiz-prompt">{activeTile.prompt}</p>
              <span className="battle-quiz-unit">
                <GameIcon name={activeTile.unitClass} size={18} /> {CLASS_STATS[activeTile.unitClass].label} +{activeTile.summonCount}
              </span>
            </div>
            <div className="battle-shape-options">
              {activeTile.options?.map((sides, index) => (
                <button key={sides} type="button" aria-label={`보기 ${index + 1}, ${sides}각형`}
                  onClick={() => gradeChoice(activeTile, sides === activeTile.sides,
                    `정답은 변이 ${activeTile.sides}개인 도형이에요.`)}>
                  <svg viewBox="0 0 80 80" aria-hidden="true">
                    <polygon points={regularPolyVertices(sides, 40, 40, 33).map(p => `${p.x},${p.y}`).join(' ')}
                      fill="#155e75" stroke="#a5f3fc" strokeWidth="3" strokeLinejoin="round" />
                  </svg>
                </button>
              ))}
            </div>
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
              <p>{activeTile.anchor !== undefined
                ? `빨간 ${activeTile.anchor + 1}번 꼭짓점에서 그을 수 있는 대각선을 모두 그으세요.`
                : '이웃하지 않은 두 꼭짓점을 이어 대각선을 모두 그으세요!'}</p>
            </div>

            <svg
              ref={svgRef}
              viewBox="0 0 260 200"
              className="battle-draw-svg--bottom"
              onPointerCancel={() => { dragStart.current = null; setSelectedVertex(null); setDragPos(null); }}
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
              {previewVertex && dragPos && (
                <line
                  x1={previewVertex.x}
                  y1={previewVertex.y}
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
                const anchor = activeTile.anchor === idx;
                return (
                  <g key={idx} onPointerDown={() => { dragStart.current = idx; }}
                    onClick={() => handleVertexClick(idx)} style={{ cursor: 'pointer' }}>
                    <circle cx={v.x} cy={v.y} r="23" fill="transparent" />
                    {anchor && <circle cx={v.x} cy={v.y} r="17" fill="#e11d48" stroke="#fff" strokeWidth="2" />}
                    <circle cx={v.x} cy={v.y} r={isSel ? 13 : 11.5} fill={isSel ? '#38bdf8' : '#fef08a'} stroke="#0f172a" strokeWidth="2.5" />
                    <text x={v.x} y={v.y + 3.5} textAnchor="middle" fontSize="12" fontWeight="900" fill="#0f172a" pointerEvents="none">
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
    </div>
  );
};
