import { CLASS_STATS, type UnitClass } from './battleRules.ts';

// Three files per rank. The cavalry in the rear catches the slower infantry.
export const SOLO_OPENING: UnitClass[] = [
  'spearman', 'cavalry', 'swordsman',
  'archer', 'spearman', 'cavalry',
  'longbow', 'artillery', 'longbow',
  'cavalry', 'cavalry', 'swordsman',
  'cavalry', 'archer', 'cavalry',
];

// Limit concurrent troops and movement speed on long campaigns. Fortress
// durability continues to rise even after the field army reaches its cap.
const stages = Array.from({ length: 9 }, (_, level) => ({
  reserves: 42 + 6 * level,
  capacity: Math.min(36, 26 + 2 * level),
  interval: 3 - 0.12 * level,
  batch: level < 3 ? 3 : 4,
  hpScale: Math.min(1.4, 1.1 + 0.04 * level),
  speedScale: Math.min(1, 0.92 + 0.02 * level),
  drawingSpeed: Math.min(0.86, 0.72 + 0.04 * level),
}));

export function soloDifficulty(stage: number) {
  return stages[Math.min(stages.length - 1, Math.max(0, stage - 1))];
}

export function soloMarchSpeed(stats: { allySpeed: number }, stage: number) {
  return Math.round(stats.allySpeed * soloDifficulty(stage).speedScale);
}

const frontline: UnitClass[] = ['spearman', 'swordsman', 'cavalry'];
const support: UnitClass[] = ['archer', 'longbow', 'artillery'];
const roster = [...frontline, ...support];
const pick = (pool: UnitClass[]) => pool[Math.floor(Math.random() * pool.length)];

// Keep reserves varied. One slot responds to a single class making up a
// majority of the active royal army.
export function soloReinforcements(
  troops: ReadonlyArray<{ team: 'ally' | 'enemy'; unitClass: UnitClass; dying: boolean }>,
  count: number
): UnitClass[] {
  const totals = new Map<UnitClass, number>();
  let dominant: UnitClass | undefined;
  let largest = 0;
  let active = 0;
  for (const unit of troops) {
    if (unit.team !== 'ally' || unit.dying) continue;
    active++;
    const total = (totals.get(unit.unitClass) ?? 0) + 1;
    totals.set(unit.unitClass, total);
    if (total > largest) {
      largest = total;
      dominant = unit.unitClass;
    }
  }
  const counters = dominant && largest > active / 2
    ? roster.filter(type => CLASS_STATS[type].strongVs.includes(dominant))
    : [];
  const pools = [counters.length ? counters : roster, frontline, support, roster];
  const used = new Set<UnitClass>();
  return Array.from({ length: count }, (_, i) => {
    const pool = pools[i] ?? roster;
    const available = pool.filter(type => !used.has(type));
    const type = pick(available.length ? available : pool);
    used.add(type);
    return type;
  });
}
