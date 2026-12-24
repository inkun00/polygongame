import { useGamePaused } from '../game/useGamePaused';
import React, { useEffect, useRef, useState } from 'react';
import { sound } from '../game/audio';
import { buildComboPopup, computeComboBonus, type ComboPopupState } from '../game/combo';
import { ColumnLiquidFlow, SmoothLiquidPool } from '../game/fluidRenderer';
import { WebGLStagePresenter } from '../game/webglRenderer';
import { ComboHitOverlay } from './ComboHitOverlay';
import { KingSprite } from './KingSprite';
import { SealDiagramPopup } from './SealDiagramPopup';

interface SealStage {
  id: string;
  badge: string;
  prompt: string;
  hint: string;
  answer: string[];
  unordered?: boolean;
  suffix?: string;
}

interface LetterBlock {
  id: string;
  char: string;
  theme: 'gold' | 'red' | 'blue' | 'purple' | 'green';
  row: number;
  col: number;
  y: number;
  vy: number;
  selected: boolean;
}

interface LavaGlob {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  escaped: boolean;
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

const COLS = 8;
const ROWS = 6;
const BOARD_W = 472;
const STAGE_H = 306;
const TILE_GAP = 4;
const TILE_SIZE = Math.floor((BOARD_W - 20 - (COLS - 1) * TILE_GAP) / COLS);
const CELL_STEP = TILE_SIZE + TILE_GAP;
const GRID_LEFT = Math.floor((BOARD_W - (COLS * TILE_SIZE + (COLS - 1) * TILE_GAP)) / 2);
const GRID_TOP = STAGE_H;
const TOTAL_H = STAGE_H + ROWS * TILE_SIZE + (ROWS - 1) * TILE_GAP + 12;

const SEAL_STAGES: SealStage[] = [
  {
    id: 'f-b1',
    badge: '봉인 1/10',
    prompt: '(  )(으)로만 둘러싸인 도형은 다각형',
    hint: '곧게 그은 선 두 글자를 블록에서 차례로 누르세요!',
    answer: ['선', '분'],
  },
  {
    id: 'f-b9',
    badge: '봉인 2/10',
    prompt: '정육각형 한 변이 6cm → 다른 변은?',
    hint: '정다각형의 모든 변은 길이가 같아요!',
    answer: ['6'],
    suffix: 'cm',
  },
  {
    id: 'f-s9',
    badge: '봉인 3/10',
    prompt: '정팔각형 한 변이 5cm → 다른 변은?',
    hint: '정팔각형도 모든 변의 길이가 같아요!',
    answer: ['5'],
    suffix: 'cm',
  },
  {
    id: 'f-b10',
    badge: '봉인 4/10',
    prompt: '정팔각형 한 변 9cm → 둘레는?',
    hint: '9 × 8의 두 자리 숫자를 차례로 누르세요!',
    answer: ['7', '2'],
    suffix: 'cm',
  },
  {
    id: 'f-b18',
    badge: '봉인 5/10',
    prompt: '변·각이 모두 같은 오각형 이름은?',
    hint: '네 글자 정다각형 이름을 순서대로 누르세요!',
    answer: ['정', '오', '각', '형'],
  },
  {
    id: 'f-s11',
    badge: '봉인 6/10',
    prompt: '이웃하지 않은 두 꼭짓점을 이은 선분',
    hint: '세 글자 용어를 순서대로 누르세요!',
    answer: ['대', '각', '선'],
  },
  {
    id: 'f-b15',
    badge: '봉인 7/10',
    prompt: '사각형+오각형 대각선 수의 합은?',
    hint: '사각형과 오각형 대각선 수를 각각 더해 보세요!',
    answer: ['7'],
    suffix: '개',
  },
  {
    id: 'f-s15',
    badge: '봉인 8/10',
    prompt: '선분 10개 + 변·각 모두 같은 도형',
    hint: '네 글자 정다각형 이름을 순서대로 누르세요!',
    answer: ['정', '십', '각', '형'],
  },
  {
    id: 'f-b16',
    badge: '봉인 9/10',
    prompt: '그림에서 대각선이 아닌 선분 2개는?',
    hint: '이웃한 두 꼭짓점을 이은 변(ㄱ)과 변의 중간을 이은 선(ㄴ)을 순서 상관없이 고르세요!',
    answer: ['ㄱ', 'ㄴ'],
    unordered: true,
  },
  {
    id: 'f-s19',
    badge: '최종 10/10',
    prompt: '60cm 철사→정오각형 2개 한 변은?',
    hint: '60을 2로 나눈 뒤 5로 나누어 보세요!',
    answer: ['6'],
    suffix: 'cm',
  },
  // === 기본1 · 기본2 · 기본3 단원평가 신규 유형 문항 ===
  {
    id: 'f-g1-10',
    badge: '기본1 · 10번',
    prompt: '한 변 3cm·둘레 24cm 정다각형 이름은?',
    hint: '24 ÷ 3 = 8! 변이 8개인 정다각형 이름을 누르세요!',
    answer: ['정', '팔', '각', '형'],
  },
  {
    id: 'f-g1-12',
    badge: '기본1 · 12번',
    prompt: '육각형 한 꼭짓점에서 그을 수 있는 대각선은?',
    hint: '육각형의 한 꼭짓점에서 이웃하지 않은 꼭짓점으로 그어 보세요! (6 - 3)',
    answer: ['3'],
    suffix: '개',
  },
  {
    id: 'f-g1-15',
    badge: '기본1 · 15번',
    prompt: '두 대각선의 길이가 같고 서로 수직인 평행사변형은?',
    hint: '네 변의 길이가 같고 네 각이 모두 직각인 사각형이에요!',
    answer: ['정', '사', '각', '형'],
  },
  {
    id: 'f-g2-10',
    badge: '기본2 · 10번',
    prompt: '정오각형(각의 합 540°) 한 각의 크기는?',
    hint: '540°를 똑같은 5개의 각으로 나누어 보세요! (세 자리 숫자)',
    answer: ['1', '0', '8'],
    suffix: '°',
  },
  {
    id: 'f-g2-16',
    badge: '기본2 · 16번',
    prompt: '육각형 대각선 수 − 사각형 대각선 수는?',
    hint: '두 도형에 대각선을 그어 차이를 구해 보세요! (9 - 2)',
    answer: ['7'],
    suffix: '개',
  },
  {
    id: 'f-g3-4',
    badge: '기본3 · 4번',
    prompt: '칠각형 변의 수 + 팔각형 꼭짓점의 수는?',
    hint: '칠각형 변 7개 + 팔각형 꼭짓점 8개를 더해 보세요!',
    answer: ['1', '5'],
    suffix: '개',
  },
  {
    id: 'f-g3-9',
    badge: '기본3 · 9번',
    prompt: '정육각형(각의 합 720°) 한 각의 크기는?',
    hint: '720°를 6으로 나누어 세 자리 숫자를 차례로 누르세요!',
    answer: ['1', '2', '0'],
    suffix: '°',
  },
  {
    id: 'f-g3-20',
    badge: '기본3 · 20번',
    prompt: '한 변 2cm 정삼각형→6cm 정삼각형 몇 개?',
    hint: '그림의 작은 정삼각형 칸을 세어 보세요! (1 + 3 + 5)',
    answer: ['9'],
    suffix: '개',
  },
];

const DISTRACTOR_CHARS = ['곡', '점', '변', '원', '구', '팔', '육', '4', '8', '9', '3', '0', 'ㄷ', 'ㄹ'];
const THEMES: LetterBlock['theme'][] = ['gold', 'red', 'blue', 'purple', 'green'];
let bUid = 0;

function shuffleStages<T>(list: T[], takeCount = 10): T[] {
  const copy = [...list];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy.slice(0, Math.min(takeCount, copy.length));
}

function generateLetterGrid(stage: SealStage): (LetterBlock | null)[][] {
  const needed = [...stage.answer];
  const cells: string[] = [...needed];
  // Fill remaining slots with distractors (and a couple extra helpful chars)
  while (cells.length < COLS * ROWS) {
    cells.push(DISTRACTOR_CHARS[Math.floor(Math.random() * DISTRACTOR_CHARS.length)]);
  }
  // Shuffle
  for (let i = cells.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [cells[i], cells[j]] = [cells[j], cells[i]];
  }
  const grid: (LetterBlock | null)[][] = [];
  for (let r = 0; r < ROWS; r++) {
    const row: (LetterBlock | null)[] = [];
    for (let c = 0; c < COLS; c++) {
      const ch = cells[r * COLS + c];
      row.push({
        id: `lb-${++bUid}`,
        char: ch,
        theme: THEMES[(r + c + bUid) % THEMES.length],
        row: r,
        col: c,
        y: r * CELL_STEP,
        vy: 0,
        selected: false,
      });
    }
    grid.push(row);
  }
  return grid;
}

function collapseCols(grid: (LetterBlock | null)[][]): (LetterBlock | null)[][] {
  const next: (LetterBlock | null)[][] = Array.from({ length: ROWS }, () => Array(COLS).fill(null));
  for (let c = 0; c < COLS; c++) {
    let w = ROWS - 1;
    for (let r = ROWS - 1; r >= 0; r--) {
      const t = grid[r][c];
      if (t) {
        next[w][c] = { ...t, row: w, col: c, vy: t.row !== w ? Math.max(t.vy, 70) : t.vy };
        w--;
      }
    }
  }
  return next;
}

interface PolygonQuizModeProps {
  onComplete: (score: number, mistakes: number) => void;
  onDefeat: (score: number, mistakes: number) => void;
  onMistake: (msg: string) => void;
}

export const PolygonQuizMode: React.FC<PolygonQuizModeProps> = ({ onComplete: _onComplete, onDefeat, onMistake }) => {
  const rankingOpen = useGamePaused();
  const [stages, setStages] = useState<SealStage[]>(() => shuffleStages(SEAL_STAGES));
  const [gameStage, setGameStage] = useState(1);
  const [stageIdx, setStageIdx] = useState(0);
  const [grid, setGrid] = useState<(LetterBlock | null)[][]>(() => generateLetterGrid(stages[0]));
  const [pickedIds, setPickedIds] = useState<string[]>([]);
  const [numInput, setNumInput] = useState('');
  const [score, setScore] = useState(0);
  const [mistakes, setMistakes] = useState(0);
  const [lavaCount, setLavaCount] = useState(42);
  const [wrongId, setWrongId] = useState<string | null>(null);
  const [blastFlash, setBlastFlash] = useState(false);
  const [lavaDanger, setLavaDanger] = useState(false);
  const [showGuide, setShowGuide] = useState(true);
  const [stageBanner, setStageBanner] = useState<string | null>(null);
  const [comboPopup, setComboPopup] = useState<ComboPopupState | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const gridRef = useRef<(LetterBlock | null)[][]>(grid);
  const stagesRef = useRef<SealStage[]>(stages);
  const tileElsRef = useRef<Map<string, HTMLButtonElement>>(new Map());
  const lavaRef = useRef<LavaGlob[]>([]);
  const poolRef = useRef<SmoothLiquidPool | null>(null);
  const colFlowRef = useRef<ColumnLiquidFlow | null>(null);
  const sparksRef = useRef<Spark[]>([]);
  const doneRef = useRef(false);
  const gameStageRef = useRef(1);
  const stageIdxRef = useRef(0);
  const scoreRef = useRef(0);
  const mistakesRef = useRef(0);
  const streakRef = useRef(0);
  const comboIdRef = useRef(0);
  const contactTimerRef = useRef(0);
  const nextTimerRef = useRef<number | null>(null);
  const wrongTimerRef = useRef<number | null>(null);
  const bannerTimerRef = useRef<number | null>(null);
  const comboTimerRef = useRef<number | null>(null);

  const stage = stages[stageIdx];
  const isNumericStage = stage.answer.every((ch) => /^\d$/.test(ch));
  const badgeLabel = stageIdx === stages.length - 1 ? `최종 ${stageIdx + 1}/${stages.length}` : `봉인 ${stageIdx + 1}/${stages.length}`;
  const speedMult = 1 + (gameStage - 1) * 0.16;

  const seedInitialLava = (count = 10) => {
    const arr: LavaGlob[] = [];
    for (let i = 0; i < count; i++) {
      arr.push({
        x: 24 + Math.random() * (BOARD_W - 48),
        y: -10 - Math.random() * 140,
        vx: (Math.random() - 0.5) * 20,
        vy: 150 + Math.random() * 60,
        r: 4 + Math.random() * 3.5,
        escaped: false,
      });
    }
    lavaRef.current = arr;
    if (poolRef.current) {
      poolRef.current.reset(STAGE_H - 28);
    }
    if (colFlowRef.current) {
      colFlowRef.current.reset(GRID_TOP);
    }
    setLavaCount(19);
  };

  useEffect(() => {
    gridRef.current = grid;
  }, [grid]);

  useEffect(() => {
    stagesRef.current = stages;
  }, [stages]);

  useEffect(() => {
    gameStageRef.current = gameStage;
  }, [gameStage]);

  useEffect(() => {
    stageIdxRef.current = stageIdx;
    setNumInput('');
  }, [stageIdx, gameStage]);

  useEffect(() => {
    scoreRef.current = score;
  }, [score]);

  useEffect(() => {
    mistakesRef.current = mistakes;
  }, [mistakes]);

  // Seed initial falling molten lava globs
  useEffect(() => {
    seedInitialLava(42);
    return () => {
      if (nextTimerRef.current) window.clearTimeout(nextTimerRef.current);
      if (wrongTimerRef.current) window.clearTimeout(wrongTimerRef.current);
      if (bannerTimerRef.current) window.clearTimeout(bannerTimerRef.current);
      if (comboTimerRef.current) window.clearTimeout(comboTimerRef.current);
    };
  }, []);

  const spawnSparks = (x: number, y: number, color: string, count = 16) => {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 70 + Math.random() * 200;
      sparksRef.current.push({
        x,
        y,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd - 60,
        life: 0,
        maxLife: 0.35 + Math.random() * 0.35,
        r: 2.5 + Math.random() * 5,
        color,
      });
    }
  };

  // Unified 60fps WebGL Physics Loop: Falling Molten Lava Globs + Gravity Letter Blocks!
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = window.devicePixelRatio || 1;
    const webgl = new WebGLStagePresenter(canvas, BOARD_W, TOTAL_H, 'lava', dpr, '/assets/mine-bg.webp');
    const ctx = webgl.drawCtx;

    let rafId = 0;
    let last = performance.now();
    let spawnTick = 0;
    let uiTick = 0;
    const pool = new SmoothLiquidPool(64, STAGE_H - 28);
    poolRef.current = pool;
    const colFlow = new ColumnLiquidFlow(COLS, GRID_TOP);
    colFlowRef.current = colFlow;

    const getColFloorY = (col: number) => {
      if (col < 0 || col >= COLS) return STAGE_H;
      for (let r = 0; r < ROWS; r++) {
        const t = gridRef.current[r]?.[col];
        if (t) return GRID_TOP + t.y;
      }
      return TOTAL_H + 14;
    };

    const frame = (now: number) => {
      const dt = Math.min((now - last) / 1000, 0.035);
      last = now;
      if (rankingOpen.current) {
        rafId = requestAnimationFrame(frame);
        return;
      }

      // 1. Gravity collapse physics for all letter blocks
      const gGrid = gridRef.current;
      for (let r = 0; r < ROWS; r++) {
        for (let c = 0; c < COLS; c++) {
          const t = gGrid[r]?.[c];
          if (!t) continue;
          const targetY = t.row * CELL_STEP;
          if (t.y < targetY || t.vy !== 0) {
            t.vy += 2250 * dt;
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

      // 2. Continuously rain smooth glowing molten lava droplets onto the liquid pool surface!
      const stageLvl = gameStageRef.current;
      const curSpeedMult = 1 + (stageLvl - 1) * 0.16;
      const spawnInterval = Math.max(0.16, 0.34 - (stageLvl - 1) * 0.035);
      if (!doneRef.current) {
        // Slowly and steadily raise the lava pool from the bottom up (balanced across Stages 1..5!)
        const riseSpeedPxPerSec = 4.2 * curSpeedMult;
        pool.shiftLevel(-riseSpeedPxPerSec * dt, 70, STAGE_H - 12);

        spawnTick += dt;
        if (spawnTick >= spawnInterval && lavaRef.current.length < 36) {
          spawnTick = 0;
          lavaRef.current.push({
            x: 22 + Math.random() * (BOARD_W - 44),
            y: -14,
            vx: (Math.random() - 0.5) * 16,
            vy: (185 + Math.random() * 55) * curSpeedMult,
            r: 3.8 + Math.random() * 2.8,
            escaped: false,
          });
        }
      }

      // 3. Step smooth 1D shallow-water wave simulation + realistic gravity-driven column pouring!
      const timeSec = now * 0.001;
      pool.step(dt, timeSec);
      colFlow.step(dt, GRID_TOP, GRID_LEFT, CELL_STEP, TILE_SIZE, getColFloorY, pool, BOARD_W);

      const drops = lavaRef.current;
      const lavaGravity = 680 * curSpeedMult;
      for (const b of drops) {
        if (b.escaped) continue;
        b.vy += lavaGravity * dt;
        b.x += b.vx * dt;
        b.y += b.vy * dt;

        const surfaceAtX = pool.getSurfaceY(b.x, BOARD_W);
        if (b.y + b.r >= surfaceAtX) {
          b.escaped = true;
          // Real traveling ripple splash when droplet hits the rising molten pool!
          pool.splash(b.x / BOARD_W, 95 + Math.random() * 65);
          spawnSparks(b.x, surfaceAtX, '#fef08a', 2);
        }
      }
      lavaRef.current = drops.filter((d) => !d.escaped);

      // Render ONE single 100% UNIFIED molten lava body across upper chamber + ALL open cleared spaces!
      ctx.clearRect(0, 0, BOARD_W, TOTAL_H);
      const PAD = 12;
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, BOARD_W, GRID_TOP + PAD);
      for (let c = 0; c < COLS; c++) {
        for (let r = 0; r < ROWS; r++) {
          if (!gridRef.current[r]?.[c]) {
            ctx.rect(
              GRID_LEFT + c * CELL_STEP - PAD,
              GRID_TOP + r * CELL_STEP - PAD,
              TILE_SIZE + PAD * 2,
              TILE_SIZE + PAD * 2
            );
          }
        }
      }
      ctx.clip();
      pool.render(ctx, BOARD_W, TOTAL_H, 'lava', timeSec, TOTAL_H);

      // Draw slender teardrop falling molten lava drips hitting the surface
      for (const b of lavaRef.current) {
        const stretch = Math.min(2.6, 1.3 + Math.abs(b.vy) * 0.004);
        ctx.save();
        ctx.translate(b.x, b.y);
        const dg = ctx.createLinearGradient(0, -b.r * stretch, 0, b.r);
        dg.addColorStop(0, 'rgba(234, 88, 12, 0.15)');
        dg.addColorStop(0.55, '#f97316');
        dg.addColorStop(1, '#fef08a');
        ctx.fillStyle = dg;
        ctx.beginPath();
        ctx.ellipse(0, 0, b.r * 0.72, b.r * stretch, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
      ctx.restore();

      // Sparks
      const nextSparks: Spark[] = [];
      for (const p of sparksRef.current) {
        p.life += dt;
        if (p.life >= p.maxLife) continue;
        p.vy += 340 * dt;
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

      // Check if rising smooth lava surface touches the King's elevated balcony ledge!
      const LEDGE_TOP_Y = STAGE_H - 190; // High balcony inside the tall 306px chamber!
      let minSurfY = STAGE_H;
      for (let x = BOARD_W / 2 - 72; x <= BOARD_W / 2 + 72; x += 18) {
        minSurfY = Math.min(minSurfY, pool.getSurfaceY(x, BOARD_W));
      }
      const touchingLedge = minSurfY <= LEDGE_TOP_Y + 4;
      const nearLedge = !touchingLedge && minSurfY <= LEDGE_TOP_Y + 34;

      if (!doneRef.current) {
        if (touchingLedge) {
          contactTimerRef.current += dt;
          if (contactTimerRef.current >= 0.1) {
            doneRef.current = true;
            if (nextTimerRef.current) window.clearTimeout(nextTimerRef.current);
            sound.playDefeat();
            onDefeat(scoreRef.current, mistakesRef.current);
          }
        } else {
          contactTimerRef.current = Math.max(0, contactTimerRef.current - dt * 0.45);
        }
      }

      uiTick += dt;
      if (uiTick > 0.22) {
        uiTick = 0;
        const pct = Math.max(0, Math.min(100, Math.round(((STAGE_H - pool.levelY) / (STAGE_H - LEDGE_TOP_Y)) * 100)));
        setLavaCount(pct);
        setLavaDanger(touchingLedge || nearLedge);
      }

      webgl.present(timeSec);
      rafId = requestAnimationFrame(frame);
    };

    rafId = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(rafId);
      webgl.dispose();
    };
  }, []);

  const triggerMistakePenalty = (badBlockId: string | null) => {
    streakRef.current = 0;
    setComboPopup(null);
    sound.playError();
    setMistakes((m) => m + 1);
    if (badBlockId) {
      setWrongId(badBlockId);
      if (wrongTimerRef.current) window.clearTimeout(wrongTimerRef.current);
      wrongTimerRef.current = window.setTimeout(() => setWrongId(null), 400);
    }
    // Penalty: spawn 3 extra molten lava globs from the sky!
    for (let i = 0; i < 3 && lavaRef.current.length < 140; i++) {
      lavaRef.current.push({
        x: 60 + Math.random() * (BOARD_W - 120),
        y: -10,
        vx: (Math.random() - 0.5) * 40,
        vy: 140,
        r: 11 + Math.random() * 4,
        escaped: false,
      });
    }
    onMistake(stage.hint);
  };

  const completeSealWithIds = (nextPicked: string[]) => {
    streakRef.current += 1;
    const bonus = computeComboBonus(streakRef.current);
    if (streakRef.current >= 2) {
      sound.playCombo(streakRef.current);
      setComboPopup(buildComboPopup(streakRef.current, ++comboIdRef.current));
      if (comboTimerRef.current) window.clearTimeout(comboTimerRef.current);
      comboTimerRef.current = window.setTimeout(() => setComboPopup(null), 1100);
    } else {
      sound.playRescue(3);
    }
    setScore((s) => s + 100 + bonus);
    setBlastFlash(true);
    setTimeout(() => setBlastFlash(false), 320);

    const working = gridRef.current.map((row) => row.map((c) => (c ? { ...c } : null)));
    const clearedCols = new Set<number>();
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        const cell = working[r][c];
        if (cell && nextPicked.includes(cell.id)) {
          spawnSparks(GRID_LEFT + c * CELL_STEP + TILE_SIZE / 2, GRID_TOP + cell.y + TILE_SIZE / 2, '#fde047', 18);
          working[r][c] = null;
          clearedCols.add(c);
        }
      }
    }
    // Also blast 1 extra block in each cleared column so a dramatic lava trench opens immediately!
    clearedCols.forEach((c) => {
      for (let r = ROWS - 1; r >= 0; r--) {
        if (working[r][c]) {
          const cell = working[r][c]!;
          spawnSparks(GRID_LEFT + c * CELL_STEP + TILE_SIZE / 2, GRID_TOP + cell.y + TILE_SIZE / 2, '#fb923c', 12);
          working[r][c] = null;
          break;
        }
      }
    });

    const collapsed = collapseCols(working);
    gridRef.current = collapsed;
    setGrid(collapsed);
    setPickedIds([]);
    setNumInput('');

    // Trigger realistic gravity-falling molten lava jet down every cleared column + lower the upper pool!
    clearedCols.forEach((c) => {
      let newFloor = TOTAL_H + 14;
      for (let r = 0; r < ROWS; r++) {
        const t = collapsed[r]?.[c];
        if (t) {
          newFloor = GRID_TOP + t.row * CELL_STEP;
          break;
        }
      }
      colFlowRef.current?.triggerColumn(c, GRID_TOP, newFloor);
      if (poolRef.current) {
        poolRef.current.splash((GRID_LEFT + c * CELL_STEP + TILE_SIZE / 2) / BOARD_W, 175);
      }
    });
    if (poolRef.current) {
      poolRef.current.shiftLevel(+36, 52, STAGE_H - 12);
    }

    if (stageIdxRef.current + 1 >= stagesRef.current.length) {
      // Endless stages: advance stage with faster lava & reshuffled deck!
      sound.playVictory();
      const finalScore = scoreRef.current + 100 + bonus + 200 + gameStageRef.current * 40;
      setScore(finalScore);
      nextTimerRef.current = window.setTimeout(() => {
        nextTimerRef.current = null;
        const nextStageNum = gameStageRef.current + 1;
        const nextMult = 1 + (nextStageNum - 1) * 0.16;
        const nextDeck = shuffleStages(SEAL_STAGES);
        stagesRef.current = nextDeck;
        gameStageRef.current = nextStageNum;
        stageIdxRef.current = 0;
        contactTimerRef.current = 0;
        setLavaDanger(false);
        setStages(nextDeck);
        setGameStage(nextStageNum);
        setStageIdx(0);
        setPickedIds([]);
        setNumInput('');

        const freshGrid = generateLetterGrid(nextDeck[0]);
        gridRef.current = freshGrid;
        setGrid(freshGrid);
        poolRef.current?.reset(STAGE_H - 28);
        colFlowRef.current?.reset(GRID_TOP);
        seedInitialLava(42);
        setStageBanner(`STAGE ${nextStageNum} · 문제 셔플 · 용암 속도 ${nextMult.toFixed(1)}x`);
        if (bannerTimerRef.current) window.clearTimeout(bannerTimerRef.current);
        bannerTimerRef.current = window.setTimeout(() => {
          bannerTimerRef.current = null;
          setStageBanner(null);
        }, 2200);
      }, 550);
    } else {
      nextTimerRef.current = window.setTimeout(() => {
        nextTimerRef.current = null;
        const nextIdx = stageIdxRef.current + 1;
        const nextStage = stagesRef.current[nextIdx];
        // Keep ALL surviving blocks, open trenches & falling lava intact!
        // Only ensure the next stage's required answer chars exist on the live board.
        const live = gridRef.current.map((row) => row.map((c) => (c ? { ...c } : null)));
        const existingChars: Record<string, number> = {};
        for (let r = 0; r < ROWS; r++) {
          for (let c = 0; c < COLS; c++) {
            const cell = live[r][c];
            if (cell) existingChars[cell.char] = (existingChars[cell.char] ?? 0) + 1;
          }
        }
        const missing: string[] = [];
        const neededCounts: Record<string, number> = {};
        for (const ch of nextStage.answer) {
          neededCounts[ch] = (neededCounts[ch] ?? 0) + 1;
          if ((existingChars[ch] ?? 0) < neededCounts[ch]) {
            missing.push(ch);
            existingChars[ch] = (existingChars[ch] ?? 0) + 1;
          }
        }
        // Replace non-needed distractor blocks in-place (preserving empty lava trenches!)
        const candidates: Array<{ r: number; c: number }> = [];
        for (let r = 0; r < ROWS; r++) {
          for (let c = 0; c < COLS; c++) {
            const cell = live[r][c];
            if (cell && !nextStage.answer.includes(cell.char)) {
              candidates.push({ r, c });
            }
          }
        }
        for (let i = candidates.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          [candidates[i], candidates[j]] = [candidates[j], candidates[i]];
        }
        missing.forEach((ch, idx) => {
          const slot = candidates[idx];
          if (slot && live[slot.r][slot.c]) {
            live[slot.r][slot.c] = { ...live[slot.r][slot.c]!, char: ch };
          } else {
            // Scan ALL columns so a required answer letter can NEVER be dropped!
            let placed = false;
            for (let offset = 0; offset < COLS && !placed; offset++) {
              const col = (idx + offset) % COLS;
              for (let r = ROWS - 1; r >= 0; r--) {
                if (!live[r][col]) {
                  live[r][col] = {
                    id: `lb-${++bUid}`,
                    char: ch,
                    theme: THEMES[bUid % THEMES.length],
                    row: r,
                    col,
                    y: Math.max(0, (r - 1) * CELL_STEP),
                    vy: 80,
                    selected: false,
                  };
                  placed = true;
                  break;
                }
              }
            }
            // Ultimate safeguard: if all 48 cells are occupied, overwrite a safe top-row cell
            if (!placed && live[0][idx % COLS]) {
              live[0][idx % COLS] = { ...live[0][idx % COLS]!, char: ch };
            }
          }
        });
        gridRef.current = live;
        setStageIdx(nextIdx);
        setGrid(live);
      }, 520);
    }
  };

  const handleDirectNumericSubmit = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (doneRef.current || nextTimerRef.current || !isNumericStage) return;
    const cleaned = numInput.replace(/\D/g, '');
    if (!cleaned) return;
    if (cleaned === stage.answer.join('')) {
      if (showGuide) setShowGuide(false);
      // Match required digit blocks on the board so lava drains identically!
      const flat = gridRef.current.flat().filter((b): b is LetterBlock => Boolean(b));
      const matchedIds: string[] = [];
      for (const ch of stage.answer) {
        const found = flat.find((b) => b.char === ch && !matchedIds.includes(b.id));
        if (found) matchedIds.push(found.id);
      }
      completeSealWithIds(matchedIds);
    } else {
      setNumInput('');
      triggerMistakePenalty(null);
    }
  };

  const handleBlockClick = (block: LetterBlock) => {
    if (doneRef.current || nextTimerRef.current) return;
    if (pickedIds.includes(block.id)) {
      sound.playClick();
      // Ordered answers must always be a valid prefix, even after undo.
      setPickedIds((prev) => stage.unordered
        ? prev.filter((id) => id !== block.id)
        : prev.slice(0, prev.indexOf(block.id)));
      return;
    }

    let isMatch = false;
    if (stage.unordered) {
      const flat = gridRef.current.flat().filter((b): b is LetterBlock => Boolean(b));
      const remaining = [...stage.answer];
      for (const pid of pickedIds) {
        const pb = flat.find((b) => b.id === pid);
        if (pb) {
          const rmIdx = remaining.indexOf(pb.char);
          if (rmIdx !== -1) remaining.splice(rmIdx, 1);
        }
      }
      isMatch = remaining.includes(block.char);
    } else {
      const expectedChar = stage.answer[pickedIds.length];
      isMatch = block.char === expectedChar;
    }

    if (isMatch) {
      if (showGuide) setShowGuide(false);
      sound.playSnap();
      const nextPicked = [...pickedIds, block.id];
      setPickedIds(nextPicked);

      // Completed the full answer! Shatter ALL picked blocks (plus adjacent decoy) so lava pours down!
      if (nextPicked.length === stage.answer.length) {
        completeSealWithIds(nextPicked);
      }
    } else {
      triggerMistakePenalty(block.id);
    }
  };

  // Allow typing digits directly on keyboard (without drawing diagonals!) on numeric seals
  useEffect(() => {
    const onKeyDown = (ev: KeyboardEvent) => {
      if (rankingOpen.current) return;
      if (doneRef.current || nextTimerRef.current) return;
      const tag = (ev.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (!/^[0-9]$/.test(ev.key)) return;
      if (!isNumericStage) return;
      const flat = gridRef.current.flat().filter((b): b is LetterBlock => Boolean(b));
      const match = flat.find((b) => b.char === ev.key && !pickedIds.includes(b.id));
      if (match) {
        handleBlockClick(match);
      } else {
        triggerMistakePenalty(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  return (
    <div className="fire-game-root">
      {/* Top HUD */}
      <div className="mine-mission-bar">
        <span className="mine-mission-badge">STAGE {gameStage} · {badgeLabel}</span>
        <span className="mine-mission-title" title={stage.prompt}>봉인 문제 풀기</span>
        <span className="mine-mission-count">⭐ {score}</span>
      </div>

      {/* Unified Single-Chamber Physics Stage: Falling Lava + Gravity Letter-Block Pile */}
      <div className="acid-stage unified-liquid-stage" style={{ height: `${TOTAL_H}px` }}>
        <img src="/assets/mine-bg.webp" alt="" className="unified-stage-bg" draggable={false} />
        <div className="fire-stage-tint unified-stage-tint" />

        <div className={`fire-shaft-bg is-seamless ${blastFlash ? 'is-cooled' : ''}`} style={{ height: `${STAGE_H}px` }}>
          <ComboHitOverlay combo={comboPopup} />

          {/* Elevated Floating Stone Balcony / Ledge supporting the King above the lava */}
          <div className={`fire-king-ledge ice-tall-ledge-pos ${lavaDanger ? 'is-danger' : ''}`} />
          <KingSprite
            mood={blastFlash ? 'victory' : 'panic'}
            height={112}
            className="fire-shaft-king ice-tall-king-pos"
          />

          {/* Stage-Up Announcement Banner */}
          {stageBanner && (
            <div className="fire-stage-banner" role="status">
              🔥 {stageBanner}
            </div>
          )}

          {/* Compact Assembled Answer Slots floating right above the letter pile */}
          <div className="fire-answer-strip">
            {stage.answer.map((_, i) => {
              const id = pickedIds[i];
              const found = id ? grid.flat().find((b) => b?.id === id) : null;
              return (
                <div key={i} className={`fire-ans-slot ${found ? 'is-filled' : ''}`}>
                  {found ? found.char : '?'}
                </div>
              );
            })}
            {stage.suffix && <span className="tile-suffix">{stage.suffix}</span>}
            {isNumericStage && (
              <form className="fire-num-form" onSubmit={handleDirectNumericSubmit}>
                <input
                  type="text"
                  inputMode="numeric"
                  className="fire-num-input"
                  value={numInput}
                  onChange={(e) => setNumInput(e.target.value.replace(/\D/g, '').slice(0, 4))}
                  placeholder="숫자 입력"
                  aria-label="정답 숫자 직접 입력"
                />
                <button type="submit" className="fire-num-btn">
                  확인
                </button>
              </form>
            )}
          </div>
        </div>

        {/* Gravity Letter-Block Pile */}
        <div className="fire-block-grid" style={{ top: `${GRID_TOP}px`, height: `${TOTAL_H - GRID_TOP}px` }}>
          {Array.from({ length: ROWS }, (_, r) =>
            Array.from({ length: COLS }, (_, c) => (
              <div
                key={`fs-${r}-${c}`}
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

          {grid.flat().filter((b): b is LetterBlock => Boolean(b)).map((block) => {
            const isPicked = pickedIds.includes(block.id);
            const isWrong = wrongId === block.id;
            const isGuideTarget =
              showGuide &&
              stageIdx === 0 &&
              grid.flat().find((b): b is LetterBlock => Boolean(b && b.char === stage.answer[0]))?.id === block.id;
            const touchesLava =
              block.row === 0 ||
              !grid[block.row - 1]?.[block.col] ||
              (block.col > 0 && !grid[block.row]?.[block.col - 1]) ||
              (block.col < COLS - 1 && !grid[block.row]?.[block.col + 1]);
            return (
              <button
                key={block.id}
                ref={(el) => {
                  if (el) tileElsRef.current.set(block.id, el);
                  else tileElsRef.current.delete(block.id);
                }}
                type="button"
                onClick={() => handleBlockClick(block)}
                style={{
                  left: `${GRID_LEFT + block.col * CELL_STEP}px`,
                  top: '0px',
                  width: `${TILE_SIZE}px`,
                  height: `${TILE_SIZE}px`,
                  transform: `translate3d(0, ${block.y.toFixed(1)}px, 0)`,
                }}
                className={`rm-tile rm-tile--${block.theme} fire-letter-tile ${isPicked ? 'is-picked-letter' : ''} ${
                  isWrong ? 'is-wrong' : ''
                } ${touchesLava ? 'is-lava-contact' : ''}`}
              >
                <span className="rm-tile-gloss" />
                <span className="fire-letter-char">{block.char}</span>
                {isGuideTarget && <span className="guide-hand" aria-hidden="true">👆</span>}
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

      {/* Footer */}
      <div className="mine-footer-bar">
        <div className="mine-stat-pill">🌋 용암 수위 {lavaCount}% · 속도 {speedMult.toFixed(1)}x</div>
        <div className="mine-stat-pill" style={{ color: '#fef08a', borderColor: '#facc15' }}>
          🔥 STAGE {gameStage} · 블록을 눌러 배출!
        </div>
      </div>
      {/* Always-visible Left Question & Diagram Panel outside the LEFT side of the game screen */}
      <SealDiagramPopup
        stageId={stage.id}
        badge={`STAGE ${gameStage} · ${badgeLabel}`}
        prompt={stage.prompt}
        caption={
          stage.id === 'f-b16'
            ? '대각선 = 이웃하지 않은 두 꼭짓점을 이은 선분'
            : undefined
        }
      />
    </div>
  );
};
