import type { BattleNetSnapshot, NetProjectileState, NetUnitState } from './battleP2P';

// Avoid repeating field names and sending floating-point values for every
// soldier. Precision matches the host's existing snapshot rounding.
export function packSnapshot({ units, ...state }: BattleNetSnapshot) {
  return {
    ...state,
    units: units.map(u => [
      u.id, u.team, u.unitClass, Math.round(u.x * 10), Math.round(u.y * 10),
      u.vx, u.vy, Math.round(u.hp * 10), u.maxHp, u.inCombat,
      Math.round(u.aimX * 100), Math.round(u.aimY * 100),
      Math.round(u.windupTimer * 100), Math.round(u.strikeTimer * 100),
      Math.round(u.recoilTimer * 100), Math.round(u.deployTimer * 100),
      u.deployed, Math.round(u.hitFlash * 100), u.dying, Math.round(u.deathTimer * 100),
      u.deathDir, Math.round(u.stridePhase * 100),
    ] as const),
  };
}

export function unpackSnapshot({ units, ...state }: ReturnType<typeof packSnapshot>): BattleNetSnapshot {
  return {
    ...state,
    units: units.map(([id, team, unitClass, x, y, vx, vy, hp, maxHp, inCombat,
      aimX, aimY, windup, strike, recoil, deploy, deployed, flash, dying, death, deathDir, stride]) => ({
      id, team, unitClass, x: x / 10, y: y / 10, vx, vy, hp: hp / 10, maxHp, inCombat,
      aimX: aimX / 100, aimY: aimY / 100, windupTimer: windup / 100, strikeTimer: strike / 100,
      recoilTimer: recoil / 100, deployTimer: deploy / 100, deployed, hitFlash: flash / 100,
      dying, deathTimer: death / 100, deathDir, stridePhase: stride / 100,
    })),
  };
}

export function canStream(bufferedBytes: number) {
  return bufferedBytes < 24 * 1024;
}

export function visibleStrip(field: number, viewport: number, scroll: number) {
  const padding = 96;
  const width = Math.min(field, viewport + 2 * padding);
  return { width, left: Math.max(0, Math.min(field - width, Math.round(scroll) - padding)) };
}

function indexSnapshot(snap: BattleNetSnapshot) {
  return {
    snap,
    time: snap.timeMs ?? snap.seq * 50,
    units: new Map(snap.units.map(u => [u.id, u])),
    shots: new Map(snap.projectiles.map(p => [p.id, p])),
  };
}

// Match the next snapshot by id since the arrays can change order on death.
type Playback = NonNullable<ReturnType<BattleTimeline['sample']>>;

export function moveGuestUnit(unit: Pick<NetUnitState, 'x' | 'y'>, from: NetUnitState, frame: Playback, dt: number) {
  const to = frame.next?.units.get(from.id);
  const predict = from.dying || from.inCombat || from.deployTimer > 0 ? 0 : frame.ahead;
  const dx = from.x + (to ? (to.x - from.x) * frame.alpha : from.vx * predict) - unit.x;
  const dy = from.y + (to ? (to.y - from.y) * frame.alpha : from.vy * predict) - unit.y;
  // Cap catch-up after a stall, even if the host is far ahead.
  const scale = Math.min(1, 240 * dt / Math.max(0.001, Math.hypot(dx, dy)));
  unit.x += dx * scale;
  unit.y += dy * scale;
}

export function shotProgress(previous: number, from: NetProjectileState, frame: Playback) {
  const to = frame.next?.shots.get(from.id);
  // When the next snapshot no longer contains this shot, let it reach impact.
  const delta = to ? (to.t - from.t) * frame.alpha : frame.ahead / (from.duration || 1);
  return Math.max(previous, Math.min(1, from.t + delta));
}

// Play just behind the host so a late packet doesn't move a soldier twice.
// Only host simulation time matters. The devices need no shared clock.
export class BattleTimeline {
  private frames: ReturnType<typeof indexSnapshot>[] = [];
  private time = 0;
  private origin = 0;
  private last = 0;

  push(snap: BattleNetSnapshot, now: number) {
    const latest = this.frames[this.frames.length - 1];
    if (latest && snap.seq <= latest.snap.seq) return;
    const frame = indexSnapshot(snap);
    if (latest && frame.time <= latest.time) return;
    const offset = now - frame.time;
    if (!latest || frame.time - this.time > 350 || now - this.last > 400) {
      this.frames.length = 0;
      this.time = frame.time;
      this.last = now;
      this.origin = offset;
    } else {
      // Host simulation time can fall behind real time on a long frame.
      // Keep at least 40ms of the playback delay even after a clock shift,
      // otherwise steady 20Hz packets keep hitting the prediction limit.
      this.origin = Math.min(offset, Math.max(offset - 25, this.origin + 0.1));
    }
    this.frames.push(frame);
  }

  sample(now: number) {
    const latest = this.frames[this.frames.length - 1];
    if (!latest) return;
    const elapsed = Math.max(0, now - this.last);
    this.last = Math.max(this.last, now);
    const target = now - this.origin - 65;
    this.time = Math.max(this.time, Math.min(target, this.time + elapsed * 1.2, latest.time + 80));
    while (this.frames.length > 1 && this.frames[1].time <= this.time) this.frames.shift();
    const [current, next] = this.frames;
    const delta = this.time - current.time;
    return {
      current: current.snap, next, time: this.time,
      alpha: next ? delta / (next.time - current.time) : 0,
      ahead: Math.min(delta, 80) / 1000,
    };
  }
}
