import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

// Compile the combat component unchanged up to the render boundary. The harness substitutes
// timing and UI services, then supplies correctly answered questions at controlled intervals.
const root = fileURLToPath(new URL('../', import.meta.url));
const sourcePath = join(root, 'src', 'components', 'RoyalArmyBattle.tsx');
const unitNames = ['spearman', 'archer', 'cavalry', 'artillery', 'swordsman', 'longbow'];
const mixedPolicies = {
  line: ['spearman', 'archer', 'swordsman', 'longbow'],
  siege: ['spearman', 'artillery', 'swordsman', 'archer'],
  combined: ['spearman', 'archer', 'cavalry', 'longbow', 'swordsman', 'artillery'],
};
const policies = { ...Object.fromEntries(unitNames.map(unit => [unit, [unit]])), ...mixedPolicies };

let source = (await readFile(sourcePath, 'utf8')).replaceAll('\r\n', '\n');
function replaceOnce(marker, replacement) {
  const start = source.indexOf(marker);
  if (start === -1 || source.indexOf(marker, start + marker.length) !== -1) {
    throw new Error(`Combat harness could not identify: ${marker}`);
  }
  source = source.slice(0, start) + replacement + source.slice(start + marker.length);
}

replaceOnce("useState<BattleMatchMode>('lobby')", 'useState<BattleMatchMode>(__battleProbe.mode)');
replaceOnce('import { createRecruitQuestion, diagonalError', 'import { createRecruitQuestion as makeRecruitQuestion, diagonalError');
replaceOnce('let unitUid = 0;', `
function createRecruitQuestion(unitClass: UnitClass, generation = 0) {
  const question = makeRecruitQuestion(unitClass, generation);
  const count = __battleProbe.recruitCounts[unitClass];
  return count === undefined ? question : { ...question, summonCount: count };
}
let unitUid = 0;
`);
replaceOnce('createGateRenderer(false, KING_LINE_X, wallBot)', '() => {}');
replaceOnce('createGateRenderer(true, FIELD_W - ENEMY_GOAL_X, wallBot)', '() => {}');
replaceOnce('      // Draw both gates in the same world coordinates as the map.', `
      for (const effects of [sparksRef, slashesRef, ringsRef, dustRef, wallDebrisRef, dmgTextsRef]) effects.current.length = 0;
      rafId = requestAnimationFrame(frame);
      return;
`);
const jsxStart = "  if (matchMode === 'lobby') {";
if (!source.includes(jsxStart)) throw new Error('Combat component render boundary not found');
source = source.slice(0, source.indexOf(jsxStart)) + `
  for (const [unit, patch] of Object.entries(__battleProbe.stats)) Object.assign(CLASS_STATS[unit], patch);
  resetBattlefield(__battleProbe.mode);
  if (__battleProbe.mode === 'solo' && __battleProbe.stage > 1) {
    battleStageRef.current = __battleProbe.stage;
    enemyWallHpRef.current = enemyWallMaxHpRef.current = getSoloEnemyWallMaxHp(__battleProbe.stage);
    enemiesRemainingToSpawnRef.current = soloDifficulty(__battleProbe.stage).reserves;
    unitsRef.current = soloFormation();
  }
  canvasRef.current = {};
  __battleProbe.engine = {
    drawing(value) { drawingRef.current = value; },
    ready(unit) { return recruitmentRef.current.some(slot => slot.question.unitClass === unit && slot.nextQuestionAt === null); },
    answer(unit) {
      const slot = recruitmentRef.current.find(slot => slot.question.unitClass === unit);
      if (!slot || !canAnswer(slot.question)) throw new Error('Question is unavailable: ' + unit);
      gradeChoice(slot.question, true, '');
      return slot.question.summonCount;
    },
    answerGuest(unit) {
      const count = recruitmentRef.current.find(slot => slot.question.unitClass === unit).question.summonCount;
      spawnGuests(unit, count);
      return count;
    },
    clock() { return recruitClockRef.current; },
    cooldown(unit) { return CLASS_STATS[unit].recruitCooldown; },
    outcome() { return wallCollapseRef.current?.side ?? null; },
  };
  return null;
};
`;

const stubs = new Map([
  ['react', `export default {}; export const useEffect = effect => __battleProbe.effects.push(effect);
    export const useRef = current => ({ current });
    export const useState = initial => [typeof initial === 'function' ? initial() : initial, () => {}];`],
  ['../game/useGamePaused', 'export const useGamePaused = () => ({current: false});'],
  ['../charge/wallet', 'export const spend = () => true;'],
  ['../game/audio', 'export const sound = new Proxy({}, {get: () => () => {}});'],
  ['../game/webglRenderer', 'export class WebGLStagePresenter { drawCtx = {}; dispose() {} }'],
  ['../game/battleP2P', 'export class BattleP2PSession {} export const generateRoomCode = () => "test"; export const normalizeRoomCode = code => code;'],
]);

const bundle = await build({
  stdin: { contents: source, loader: 'tsx', resolveDir: dirname(sourcePath) },
  platform: 'node', format: 'cjs', bundle: true, write: false,
  plugins: [{ name: 'battle-headless-services', setup(plugin) {
    plugin.onResolve({ filter: /.*/ }, args => stubs.has(args.path) ? { path: args.path, namespace: 'battle-stub' } : undefined);
    plugin.onLoad({ filter: /.*/, namespace: 'battle-stub' }, args => ({ contents: stubs.get(args.path) }));
  } }],
});
const loadBattle = new Function('module', 'Math', 'performance', 'window', 'Image', 'requestAnimationFrame', 'cancelAnimationFrame', '__battleProbe', bundle.outputFiles[0].text);

function seededRandom(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let bits = Math.imul(state ^ (state >>> 15), state | 1);
    bits ^= bits + Math.imul(bits ^ (bits >>> 7), bits | 61);
    return ((bits ^ (bits >>> 14)) >>> 0) / 2 ** 32;
  };
}

function createPolicy(units, answerMs, attemptSpacing) {
  return { units, answerMs, attemptSpacing, cursor: 0, pending: null, recruits: 0, soldiers: 0, nextAttempt: 0 };
}

function advancePolicy(policy, now, ready, answer) {
  if (policy.pending && policy.pending.at <= now) {
    policy.soldiers += answer(policy.pending.unit);
    policy.recruits++;
    policy.pending = null;
  }
  if (policy.pending || now < policy.nextAttempt) return;
  for (let offset = 0; offset < policy.units.length; offset++) {
    const index = (policy.cursor + offset) % policy.units.length;
    const unit = policy.units[index];
    if (!ready(unit)) continue;
    policy.cursor = (index + 1) % policy.units.length;
    policy.pending = { unit, at: now + policy.answerMs };
    policy.nextAttempt = now + policy.attemptSpacing;
    return;
  }
}

function runBattle({ stage, seed, seconds, length, left, right, spacing = 0 }) {
  let clock = 0;
  let frame;
  const timers = [];
  const math = Object.create(Math);
  math.random = seededRandom(seed);
  const probe = { mode: right ? 'pvp_host' : 'solo', stage, effects: [], stats, recruitCounts };
  const mod = { exports: {} };
  loadBattle(mod, math, { now: () => clock }, {
    setTimeout: () => 0,
    clearTimeout: () => {},
    clearInterval: () => {},
    setInterval(callback, interval) {
      timers.push({ callback, interval, next: clock + interval });
      return timers.length;
    },
  }, class {}, callback => { frame = callback; return 1; }, () => {}, probe);
  mod.exports.RoyalArmyBattle({ onComplete() {}, onDefeat() {}, onMistake() {} });
  for (const effect of probe.effects) effect();
  if (!frame || !probe.engine || timers.length !== 1) throw new Error('Battle failed to start');

  const engine = probe.engine;
  const host = createPolicy(left, seconds * 1000, spacing * 1000);
  const guest = right && createPolicy(right, seconds * 1000, spacing * 1000);
  const guestRecruitment = new Map(unitNames.map(unit => [unit, 0]));
  for (let tick = 0; tick <= length * 30; tick++) {
    clock = tick * 1000 / 30;
    for (const timer of timers) {
      if (clock >= timer.next) {
        timer.next += timer.interval;
        timer.callback();
      }
    }
    advancePolicy(host, clock, engine.ready, engine.answer);
    if (guest) advancePolicy(guest, clock, unit => engine.clock() >= guestRecruitment.get(unit), unit => {
      guestRecruitment.set(unit, engine.clock() + engine.cooldown(unit) * 1000);
      return engine.answerGuest(unit);
    });
    engine.drawing(Boolean(host.pending));
    frame(clock);
    const side = engine.outcome();
    if (side) return { winner: side === 'right' ? 'left' : 'right', host, guest, time: clock / 1000 };
  }
  return { winner: null, host, guest, time: length };
}

function tally(results) {
  const sum = (property) => results.reduce((total, result) => total + result[property], 0);
  return {
    win: sum('win'), loss: sum('loss'), open: sum('open'),
    sorties: Math.round(sum('sorties') / results.length * 10) / 10,
    troops: Math.round(sum('troops') / results.length * 10) / 10,
    time: Math.round(sum('time') / results.length),
  };
}

function measure(result, side) {
  const army = side === 'left' ? result.host : result.guest;
  return { win: Number(result.winner === side), loss: Number(Boolean(result.winner) && result.winner !== side), open: Number(!result.winner),
    sorties: army.recruits, troops: army.soldiers, time: result.time };
}

const seedCount = Number(process.env.BATTLE_SEEDS ?? 20);
const seedOffset = Number(process.env.BATTLE_SEED_OFFSET ?? 0);
const seeds = Array.from({ length: seedCount }, (_, i) => 101 + (seedOffset + i) * 127);
const stats = JSON.parse(process.env.BATTLE_STAT_OVERRIDES ?? '{}');
const recruitCounts = JSON.parse(process.env.BATTLE_RECRUIT_OVERRIDES ?? '{}');
const targets = (process.env.BATTLE_TARGETS ?? 'solo,pvp').split(',');
const selected = (process.env.BATTLE_POLICIES ?? Object.keys(policies).join(',')).split(',');
const conditions = (process.env.BATTLE_CONDITIONS ?? '1:6,3:6,3:9').split(',').map(value => value.split(':').map(Number));
const length = Number(process.env.BATTLE_LIMIT ?? 210);
const spacing = Number(process.env.BATTLE_SPACING ?? 0);
const pvpSeconds = Number(process.env.BATTLE_PVP_SECONDS ?? 6);

if (targets.includes('solo')) {
  for (const [stage, seconds] of conditions) {
    const rows = {};
    for (const name of selected) {
      rows[name] = tally(seeds.map(seed => measure(runBattle({ stage, seed, seconds, length, left: policies[name], spacing }), 'left')));
    }
    console.log(JSON.stringify({ mode: 'solo', stage, seconds, spacing, seeds: seedCount, seedOffset, length, stats, recruitCounts, rows }));
  }
}
if (targets.includes('pvp')) {
  for (const [mix, units] of Object.entries(mixedPolicies)) {
    if (!selected.includes(mix)) continue;
    const rows = {};
    for (const single of unitNames.filter(name => selected.includes(name))) {
      const bySeed = seeds.flatMap(seed => [
        measure(runBattle({ seed, seconds: pvpSeconds, length, left: units, right: policies[single], spacing }), 'left'),
        measure(runBattle({ seed, seconds: pvpSeconds, length, left: policies[single], right: units, spacing }), 'right'),
      ]);
      rows[single] = tally(bySeed);
    }
    console.log(JSON.stringify({ mode: 'pvp', perspective: mix, seconds: pvpSeconds, spacing, seeds: seedCount, seedOffset, length, stats, recruitCounts, rows }));
  }
}
