/**
 * Shared 2D rigid-body & fluid constraint helpers so all 4 game modes share
 * consistent, teleport-free collision resolution with zero over-relaxation.
 */

export interface PhysBody {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  escaped?: boolean;
}

/**
 * Push a circle out of a solid axis-aligned rectangle (e.g., stool, balcony ledge, wall).
 * Returns true if a contact occurred.
 */
export function resolveCircleAABB(
  b: PhysBody,
  left: number,
  top: number,
  right: number,
  bottom: number,
  restitution = 0.16,
  friction = 0.9
): boolean {
  const closestX = Math.max(left, Math.min(b.x, right));
  const closestY = Math.max(top, Math.min(b.y, bottom));
  const dx = b.x - closestX;
  const dy = b.y - closestY;
  const distSq = dx * dx + dy * dy;

  if (distSq >= b.r * b.r) return false;

  if (distSq > 0.0001) {
    const dist = Math.sqrt(distSq);
    const nx = dx / dist;
    const ny = dy / dist;
    const pen = b.r - dist;
    b.x += nx * pen;
    b.y += ny * pen;

    const vn = b.vx * nx + b.vy * ny;
    if (vn < 0) {
      b.vx -= (1 + restitution) * vn * nx;
      b.vy -= (1 + restitution) * vn * ny;
      // Tangent friction
      const tx = -ny;
      const ty = nx;
      const vt = b.vx * tx + b.vy * ty;
      b.vx -= vt * (1 - friction) * tx;
      b.vy -= vt * (1 - friction) * ty;
    }
  } else {
    // Center is strictly inside AABB; eject along shallowest axis
    const dLeft = b.x - left;
    const dRight = right - b.x;
    const dTop = b.y - top;
    const dBot = bottom - b.y;
    const m = Math.min(dLeft, dRight, dTop, dBot);
    if (m === dTop) {
      b.y = top - b.r;
      if (b.vy > 0) b.vy = -b.vy * restitution;
    } else if (m === dBot) {
      b.y = bottom + b.r;
      if (b.vy < 0) b.vy = -b.vy * restitution;
    } else if (m === dLeft) {
      b.x = left - b.r;
      if (b.vx > 0) b.vx = -b.vx * restitution;
    } else {
      b.x = right + b.r;
      if (b.vx < 0) b.vx = -b.vx * restitution;
    }
  }
  return true;
}

/**
 * Resolve particle collision against the grid's column floors AND vertical side walls.
 * Checking adjacent column walls FIRST prevents horizontal pushes from teleporting
 * a particle vertically onto the top of an intact neighboring tile column.
 */
export function resolveGridColumns(
  b: PhysBody,
  gridLeft: number,
  cellStep: number,
  cols: number,
  gridTop: number,
  getColFloorY: (col: number) => number,
  restitution = 0.16,
  friction = 0.9,
  updateVel = true
): number {
  const col = Math.floor((b.x - gridLeft) / cellStep);
  const floorY = col >= 0 && col < cols ? getColFloorY(col) : gridTop;

  // 1. Check horizontal penetration into higher neighboring columns (vertical walls)
  if (col > 0) {
    const leftFloor = getColFloorY(col - 1);
    const leftEdgeX = gridLeft + col * cellStep;
    if (b.y + b.r * 0.6 > leftFloor && b.x - b.r < leftEdgeX) {
      b.x = leftEdgeX + b.r;
      if (updateVel && b.vx < 0) b.vx = -b.vx * restitution;
    }
  }
  if (col < cols - 1) {
    const rightFloor = getColFloorY(col + 1);
    const rightEdgeX = gridLeft + (col + 1) * cellStep;
    if (b.y + b.r * 0.6 > rightFloor && b.x + b.r > rightEdgeX) {
      b.x = rightEdgeX - b.r;
      if (updateVel && b.vx > 0) b.vx = -b.vx * restitution;
    }
  }

  // 2. Floor collision in current column
  if (b.y + b.r > floorY) {
    b.y = floorY - b.r;
    if (updateVel) {
      if (b.vy > 0) b.vy = -b.vy * restitution;
      b.vx *= friction;
    }
  }
  return floorY;
}

/**
 * Inter-particle angle-of-repose rolling (solids) and hydrostatic leveling (fluids).
 * Checks local neighbor height/occupancy left vs right so stacked particles flow
 * naturally down slopes instead of forming impossible sheer vertical cliffs.
 */
export function applySlopeAndLeveling(
  bodies: PhysBody[],
  dt: number,
  lateralStrength: number,
  searchRadius: number,
  minX: number,
  maxX: number
): void {
  const n = bodies.length;
  for (let i = 0; i < n; i++) {
    const a = bodies[i];
    if (a.escaped) continue;
    let supported = false;
    let leftCount = 0;
    let rightCount = 0;

    for (let j = 0; j < n; j++) {
      if (i === j) continue;
      const b = bodies[j];
      if (b.escaped) continue;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      if (Math.abs(dx) > searchRadius || Math.abs(dy) > searchRadius) continue;

      if (dy > a.r * 0.35 && Math.abs(dx) < a.r + b.r) {
        supported = true;
      }
      // Count side occupancy at or slightly below a's level
      if (dy > -a.r * 0.8 && dy < searchRadius) {
        if (dx < -a.r * 0.3) leftCount++;
        else if (dx > a.r * 0.3) rightCount++;
      }
    }

    // Also treat tight walls as occupied so particles don't push into them endlessly
    if (a.x - minX < searchRadius * 0.65) leftCount += 3;
    if (maxX - a.x < searchRadius * 0.65) rightCount += 3;

    if (supported) {
      const diff = leftCount - rightCount;
      if (diff !== 0) {
        a.vx += Math.sign(diff) * Math.min(3, Math.abs(diff)) * lateralStrength * dt;
      }
    }
  }
}

/**
 * Exact symmetric pairwise volume separation (0.5 split, full minD = a.r + b.r)
 * followed by boundary constraints. After the final pass, performs one extra
 * lightweight pairwise separation pass so clamped particles do not stay overlapped.
 */
export function relaxCircles(
  bodies: PhysBody[],
  passes: number,
  enforceBounds: (b: PhysBody) => void
): void {
  const n = bodies.length;
  for (let pass = 0; pass < passes; pass++) {
    for (let i = 0; i < n; i++) {
      const a = bodies[i];
      if (a.escaped) continue;
      for (let j = i + 1; j < n; j++) {
        const b = bodies[j];
        if (b.escaped) continue;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const minD = a.r + b.r;
        const d2 = dx * dx + dy * dy;
        if (d2 > 0.0001 && d2 < minD * minD) {
          const dist = Math.sqrt(d2);
          const ov = (minD - dist) * 0.5;
          const nx = dx / dist;
          const ny = dy / dist;
          a.x -= nx * ov;
          a.y -= ny * ov;
          b.x += nx * ov;
          b.y += ny * ov;
          if (ny < -0.25) {
            a.vy *= 0.9;
            b.vy *= 0.9;
          }
        }
      }
    }
    // Enforce walls/floors symmetrically on EVERY body after pairwise push
    for (let i = 0; i < n; i++) {
      if (!bodies[i].escaped) enforceBounds(bodies[i]);
    }
  }

  // Final light de-overlap pass so boundary clamping doesn't leave stacked circles overlapping
  for (let i = 0; i < n; i++) {
    const a = bodies[i];
    if (a.escaped) continue;
    for (let j = i + 1; j < n; j++) {
      const b = bodies[j];
      if (b.escaped) continue;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const minD = a.r + b.r;
      const d2 = dx * dx + dy * dy;
      if (d2 > 0.0001 && d2 < minD * minD) {
        const dist = Math.sqrt(d2);
        const ov = (minD - dist) * 0.5;
        const nx = dx / dist;
        const ny = dy / dist;
        a.x -= nx * ov;
        a.y -= ny * ov;
        b.x += nx * ov;
        b.y += ny * ov;
      }
    }
  }
  // Closing boundary clamp so the final de-overlap pass never pushes particles inside solid walls/floors
  for (let i = 0; i < n; i++) {
    if (!bodies[i].escaped) enforceBounds(bodies[i]);
  }
}
