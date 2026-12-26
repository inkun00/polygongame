export type UnitClass = 'spearman' | 'archer' | 'cavalry' | 'artillery' | 'swordsman' | 'longbow';

export const FIELD_W = 3640;
export const FIELD_CENTER = FIELD_W / 2;
export const KING_LINE_X = 212;
export const ENEMY_GOAL_X = FIELD_W - KING_LINE_X;
export const isBow = (type: UnitClass) => type === 'archer' || type === 'longbow';

export const CLASS_STATS: Record<
  UnitClass,
  {
    label: string;
    icon: string;
    speedLabel: string;
    maxHp: number;
    allySpeed: number;
    range: number;
    cdAlly: number;
    cdEnemy: number;
    recruitCooldown: number;
    formationRole: string;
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
    range: 48,
    cdAlly: 1.2,
    cdEnemy: 1.45,
    recruitCooldown: 8,
    formationRole: '기병을 막고 뒤의 원거리 병력을 엄호해요.',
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
    range: 215,
    cdAlly: 1.35,
    cdEnemy: 1.65,
    recruitCooldown: 10,
    formationRole: '창병과 검병을 멀리서 공격해요.',
    windup: 0.34,
    baseDmg: 1.4,
    drawSize: 56,
    strongVs: ['spearman', 'swordsman'],
    counterMult: 1.75,
  },
  cavalry: {
    label: '기병',
    icon: '🐎',
    speedLabel: '이속 최속',
    maxHp: 21,
    allySpeed: 112,
    range: 50,
    cdAlly: 1.15,
    cdEnemy: 1.4,
    recruitCooldown: 19,
    formationRole: '빠르게 접근해 적의 원거리 병력을 쓰러뜨려요.',
    windup: 0.24,
    baseDmg: 1.8,
    drawSize: 68,
    strongVs: ['archer', 'longbow', 'artillery'],
    counterMult: 2.0,
  },
  swordsman: {
    label: '검병',
    icon: '⚔️',
    speedLabel: '이속 빠름',
    maxHp: 22,
    allySpeed: 62,
    range: 38,
    cdAlly: 1,
    cdEnemy: 1.25,
    recruitCooldown: 7,
    formationRole: '빠르게 출병해 전선을 메우고 뒤의 원거리 병력을 엄호해요.',
    windup: 0.2,
    baseDmg: 1.6,
    drawSize: 58,
    strongVs: ['spearman', 'artillery'],
    counterMult: 1.65,
  },
  longbow: {
    label: '장궁병',
    icon: '🏹',
    speedLabel: '이속 보통',
    maxHp: 10,
    allySpeed: 48,
    range: 355,
    cdAlly: 2.1,
    cdEnemy: 2.5,
    recruitCooldown: 12,
    formationRole: '가장 먼 거리에서 적 궁병을 견제해요.',
    windup: 0.48,
    baseDmg: 2.1,
    drawSize: 60,
    strongVs: ['archer', 'swordsman'],
    counterMult: 1.8,
  },
  artillery: {
    label: '포병',
    icon: '💣',
    speedLabel: '이속 느림',
    maxHp: 16,
    allySpeed: 24,
    range: 336,
    cdAlly: 4.56,
    cdEnemy: 5.04,
    recruitCooldown: 18,
    formationRole: '모여 있는 적과 성벽에 강해요. 가까운 적은 전열이 막아 줘야 해요.',
    windup: 0.55,
    baseDmg: 2.6,
    drawSize: 68,
    strongVs: ['spearman', 'archer'],
    counterMult: 1.85,
  },
};

export function getCounterMultiplier(attacker: UnitClass, defender: UnitClass): number {
  const st = CLASS_STATS[attacker];
  return st.strongVs.includes(defender) ? st.counterMult : 1.0;
}

type Team = 'ally' | 'enemy';

interface FormationUnit {
  team: Team;
  unitClass: UnitClass;
  x: number;
  y: number;
  dying: boolean;
}

const COVER_FORWARD_RANGE = 320;
const COVER_LANE_RANGE = 58;
export const FORMATION_DAMAGE_REDUCTION = 20;

export function formationCoverMultiplier(target: FormationUnit, troops: readonly FormationUnit[]): number {
  if (!isBow(target.unitClass) && target.unitClass !== 'artillery') return 1;
  const forward = target.team === 'ally' ? 1 : -1;
  const covered = troops.some(unit => {
    if (unit.dying || unit.team !== target.team || (unit.unitClass !== 'spearman' && unit.unitClass !== 'swordsman')) return false;
    const relativeX = (unit.x - target.x) * forward;
    return relativeX > 0 && relativeX <= COVER_FORWARD_RANGE && Math.abs(unit.y - target.y) <= COVER_LANE_RANGE;
  });
  return covered ? (100 - FORMATION_DAMAGE_REDUCTION) / 100 : 1;
}

// Guards share the wall's health. They never join the marching army.
export const ARTILLERY_MIN_RANGE = 115;
export const GUARD_DAMAGE = {
  longbow: CLASS_STATS.longbow.baseDmg * 2,
  artillery: CLASS_STATS.artillery.baseDmg,
};
export interface WallGuard {
  team: Team;
  slot: number;
  unitClass: keyof typeof GUARD_DAMAGE;
  cooldown: number;
}

export function createGuards(): WallGuard[] {
  const defenders = ['longbow', 'longbow', 'longbow', 'artillery', 'artillery'] as const;
  return (['ally', 'enemy'] as const).flatMap(team =>
    defenders.map((unitClass, slot) => ({ team, slot, unitClass, cooldown: 0 }))
  );
}

export function guardTarget<T extends { team: Team; x: number; dying: boolean }>(
  { team, unitClass }: WallGuard, hp: number, troops: T[]
): T | undefined {
  if (hp <= 0) return;
  const wall = team === 'ally' ? KING_LINE_X : ENEMY_GOAL_X;
  const minRange = unitClass === 'artillery' ? ARTILLERY_MIN_RANGE : 0;
  let nearest: T | undefined;
  let distance = CLASS_STATS[unitClass].range;
  for (const troop of troops) {
    if (troop.team === team || troop.dying) continue;
    const gap = Math.abs(troop.x - wall);
    if (gap >= minRange && gap <= distance) {
      distance = gap;
      nearest = troop;
    }
  }
  return nearest;
}
