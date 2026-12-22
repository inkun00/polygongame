/**
 * Smooth 2D Liquid Surface & Metaball Renderer (ZERO polka-dot particle centers).
 * Uses a flat-topped thresholded union mask (for seamless continuous silhouette)
 * overlaid with a real depth-based vertical liquid gradient, glowing animated
 * flow ribbons, and a crisp wet specular surface edge — looking like genuine
 * flowing water, molten lava, or glowing acid/slime.
 */

export type FluidPalette = 'lava' | 'slime' | 'water';

interface FluidBody {
  x: number;
  y: number;
  r: number;
}

const PALETTES: Record<
  FluidPalette,
  {
    topRim: string;
    shallow: string;
    mid: string;
    deep: string;
    ribbon: string;
    outline: [number, number, number];
  }
> = {
  lava: {
    topRim: '#fef08a',
    shallow: '#fb923c',
    mid: '#ea580c',
    deep: '#7f1d1d',
    ribbon: 'rgba(254, 240, 138, 0.36)',
    outline: [120, 20, 8],
  },
  slime: {
    topRim: '#d9f99d',
    shallow: '#4ade80',
    mid: '#16a34a',
    deep: '#14532d',
    ribbon: 'rgba(217, 249, 157, 0.34)',
    outline: [10, 72, 28],
  },
  water: {
    topRim: '#e0f2fe',
    shallow: '#38bdf8',
    mid: '#0284c7',
    deep: '#0c4a6e',
    ribbon: 'rgba(224, 242, 254, 0.42)',
    outline: [12, 74, 110],
  },
};

export class MetaballFluidRenderer {
  private off: HTMLCanvasElement;
  private offCtx: CanvasRenderingContext2D;
  private tintCanvas: HTMLCanvasElement;
  private tintCtx: CanvasRenderingContext2D;
  private scale = 0.5;
  private w = 0;
  private h = 0;

  constructor(width: number, height: number) {
    this.w = Math.max(1, Math.round(width * this.scale));
    this.h = Math.max(1, Math.round(height * this.scale));
    this.off = document.createElement('canvas');
    this.off.width = this.w;
    this.off.height = this.h;
    this.offCtx = this.off.getContext('2d', { willReadFrequently: true })!;

    this.tintCanvas = document.createElement('canvas');
    this.tintCanvas.width = this.w;
    this.tintCanvas.height = this.h;
    this.tintCtx = this.tintCanvas.getContext('2d')!;
  }

  render(
    ctx: CanvasRenderingContext2D,
    bodies: FluidBody[],
    palette: FluidPalette,
    timeSec: number,
    outW: number,
    outH: number
  ): void {
    if (bodies.length === 0) return;
    const { offCtx, tintCtx, w, h, scale } = this;
    const pal = PALETTES[palette];

    // 1. Accumulate smooth metaball density field (no hard particle borders)
    offCtx.clearRect(0, 0, w, h);
    offCtx.globalCompositeOperation = 'lighter';
    const mult = palette === 'lava' ? 1.65 : palette === 'slime' ? 1.6 : 1.58;
    for (let i = 0; i < bodies.length; i++) {
      const b = bodies[i];
      const bx = b.x * scale;
      const by = b.y * scale;
      const br = b.r * scale * mult;
      const grad = offCtx.createRadialGradient(bx, by, 0, bx, by, br);
      grad.addColorStop(0, 'rgba(255,255,255,0.95)');
      grad.addColorStop(0.5, 'rgba(255,255,255,0.52)');
      grad.addColorStop(1, 'rgba(255,255,255,0)');
      offCtx.fillStyle = grad;
      offCtx.beginPath();
      offCtx.arc(bx, by, br, 0, Math.PI * 2);
      offCtx.fill();
    }
    offCtx.globalCompositeOperation = 'source-over';

    // 2. Threshold into a CLEAN flat solid silhouette mask (eliminates polka-dot centers 100%!)
    const img = offCtx.getImageData(0, 0, w, h);
    const data = img.data;
    for (let i = 0; i < data.length; i += 4) {
      const a = data[i + 3];
      if (a < 86) {
        data[i + 3] = 0;
      } else if (a < 118) {
        // Subtle glowing surface rim along the outer meniscus edge only
        data[i] = Math.min(255, pal.outline[0] + 135);
        data[i + 1] = Math.min(255, pal.outline[1] + 125);
        data[i + 2] = Math.min(255, pal.outline[2] + 95);
        data[i + 3] = Math.min(255, Math.round((a - 86) * 7.8));
      } else {
        data[i] = 255;
        data[i + 1] = 255;
        data[i + 2] = 255;
        data[i + 3] = 255;
      }
    }
    offCtx.putImageData(img, 0, 0);

    // 3. Paint continuous vertical liquid depth gradient + flowing convection ribbons INSIDE the mask
    tintCtx.globalCompositeOperation = 'source-over';
    tintCtx.clearRect(0, 0, w, h);
    tintCtx.drawImage(this.off, 0, 0);

    tintCtx.globalCompositeOperation = 'source-atop';
    const bodyGrad = tintCtx.createLinearGradient(0, h * 0.14, 0, h * 0.96);
    bodyGrad.addColorStop(0, pal.topRim);
    bodyGrad.addColorStop(0.14, pal.shallow);
    bodyGrad.addColorStop(0.55, pal.mid);
    bodyGrad.addColorStop(1, pal.deep);
    tintCtx.fillStyle = bodyGrad;
    tintCtx.fillRect(0, 0, w, h);

    // Animated smooth horizontal liquid flow ribbons (gives unmistakable moving-water / magma look)
    tintCtx.strokeStyle = pal.ribbon;
    tintCtx.lineCap = 'round';
    for (let k = 0; k < 5; k++) {
      const baseY = h * (0.2 + k * 0.16);
      tintCtx.lineWidth = palette === 'water' ? 2.2 : 3.2;
      tintCtx.beginPath();
      for (let x = 0; x <= w; x += 6) {
        const wy =
          baseY +
          Math.sin(x * 0.065 + timeSec * (2.1 + k * 0.35) + k * 1.4) * 3.8 +
          Math.cos(x * 0.03 - timeSec * 1.4) * 1.8;
        if (x === 0) tintCtx.moveTo(x, wy);
        else tintCtx.lineTo(x, wy);
      }
      tintCtx.stroke();
    }

    // Crisp bright crest highlights drifting slowly along the surface
    tintCtx.globalCompositeOperation = 'source-over';
    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(this.tintCanvas, 0, 0, outW, outH);
    ctx.restore();
  }
}

/**
 * True 1D spring-coupled Shallow-Water Wave Surface for smooth, realistic rising liquid
 * (zero circles, zero polka-dots — real continuous waves, splashes, and smooth depth shader!).
 */
export class SmoothLiquidPool {
  readonly cols: number;
  readonly heights: Float32Array;
  readonly vels: Float32Array;
  public levelY: number; // Current calm surface Y in pixels (smaller = higher up!)
  private targetLevelY: number;

  constructor(cols: number, initialLevelY: number) {
    this.cols = cols;
    this.heights = new Float32Array(cols);
    this.vels = new Float32Array(cols);
    this.levelY = initialLevelY;
    this.targetLevelY = initialLevelY;
  }

  reset(initialLevelY: number) {
    this.heights.fill(0);
    this.vels.fill(0);
    this.levelY = initialLevelY;
    this.targetLevelY = initialLevelY;
  }

  /** Raise (negative delta) or drain (positive delta) the liquid volume smoothly. */
  shiftLevel(deltaY: number, minY: number, maxY: number) {
    this.targetLevelY = Math.max(minY, Math.min(maxY, this.targetLevelY + deltaY));
  }

  setTargetLevel(y: number) {
    this.targetLevelY = y;
  }

  getTargetLevel(): number {
    return this.targetLevelY;
  }

  /** Inject a real traveling splash wave at normalized x in [0, 1]. */
  splash(normX: number, impulse: number) {
    const idx = Math.max(1, Math.min(this.cols - 2, Math.floor(normX * (this.cols - 1))));
    this.vels[idx] += impulse;
    this.vels[idx - 1] += impulse * 0.45;
    this.vels[idx + 1] += impulse * 0.45;
  }

  /** Height (pixel Y) at a given screen X coordinate. */
  getSurfaceY(x: number, width: number): number {
    const t = Math.max(0, Math.min(1, x / Math.max(1, width)));
    const f = t * (this.cols - 1);
    const i = Math.min(this.cols - 2, Math.floor(f));
    const frac = f - i;
    const h = this.heights[i] * (1 - frac) + this.heights[i + 1] * frac;
    return this.levelY + h;
  }

  step(dt: number, timeSec: number) {
    // Smooth volume rise/drain
    this.levelY += (this.targetLevelY - this.levelY) * Math.min(1, dt * 2.2);

    // 1D spring-damper wave equation
    const k = 115;
    const damping = 3.6;
    const spread = 0.24;

    for (let i = 0; i < this.cols; i++) {
      const ambient = Math.sin(i * 0.34 + timeSec * 2.4) * 0.65;
      const force = -k * (this.heights[i] - ambient) - damping * this.vels[i];
      this.vels[i] += force * dt;
      this.heights[i] += this.vels[i] * dt;
    }

    // Propagate waves horizontally to neighbors
    const leftD = new Float32Array(this.cols);
    const rightD = new Float32Array(this.cols);
    for (let pass = 0; pass < 3; pass++) {
      for (let i = 0; i < this.cols; i++) {
        if (i > 0) {
          const d = spread * (this.heights[i] - this.heights[i - 1]);
          leftD[i] = d;
          this.vels[i - 1] += d * 12 * dt;
        }
        if (i < this.cols - 1) {
          const d = spread * (this.heights[i] - this.heights[i + 1]);
          rightD[i] = d;
          this.vels[i + 1] += d * 12 * dt;
        }
      }
      for (let i = 0; i < this.cols; i++) {
        if (i > 0) this.heights[i - 1] += leftD[i];
        if (i < this.cols - 1) this.heights[i + 1] += rightD[i];
      }
    }
  }

  render(
    ctx: CanvasRenderingContext2D,
    width: number,
    bottomY: number,
    palette: FluidPalette,
    timeSec: number,
    unifiedBotY?: number
  ) {
    const pal = PALETTES[palette];
    const stepX = width / (this.cols - 1);

    // Build smooth quadratic wave curve
    const traceSurface = () => {
      ctx.moveTo(0, this.levelY + this.heights[0]);
      for (let i = 0; i < this.cols - 1; i++) {
        const x0 = i * stepX;
        const y0 = this.levelY + this.heights[i];
        const x1 = (i + 1) * stepX;
        const y1 = this.levelY + this.heights[i + 1];
        const mx = (x0 + x1) * 0.5;
        const my = (y0 + y1) * 0.5;
        ctx.quadraticCurveTo(x0, y0, mx, my);
      }
      ctx.lineTo(width, this.levelY + this.heights[this.cols - 1]);
    };

    ctx.save();
    ctx.beginPath();
    traceSurface();
    ctx.lineTo(width, bottomY);
    ctx.lineTo(0, bottomY);
    ctx.closePath();

    // Translucent, depth-graded liquid body (shallow crystal turquoise -> deep sapphire for water!)
    const bodyTop = Math.max(0, this.levelY - 10);
    const gradEnd = unifiedBotY ?? Math.max(bodyTop + 60, bottomY);
    const bodyGrad = ctx.createLinearGradient(0, bodyTop, 0, Math.max(bodyTop + 140, gradEnd));
    if (palette === 'water') {
      bodyGrad.addColorStop(0, 'rgba(125, 211, 252, 0.56)');
      bodyGrad.addColorStop(0.14, 'rgba(34, 184, 238, 0.72)');
      bodyGrad.addColorStop(0.45, 'rgba(2, 132, 199, 0.82)');
      bodyGrad.addColorStop(1, 'rgba(12, 68, 110, 0.90)');
    } else if (palette === 'lava') {
      bodyGrad.addColorStop(0, 'rgba(253, 186, 116, 0.88)');
      bodyGrad.addColorStop(0.22, 'rgba(234, 88, 12, 0.94)');
      bodyGrad.addColorStop(1, 'rgba(127, 29, 29, 0.98)');
    } else {
      bodyGrad.addColorStop(0, 'rgba(134, 239, 172, 0.72)');
      bodyGrad.addColorStop(0.32, 'rgba(22, 163, 74, 0.86)');
      bodyGrad.addColorStop(1, 'rgba(20, 83, 45, 0.94)');
    }
    ctx.fillStyle = bodyGrad;
    ctx.fill();

    // Clip organic depth swells, rising air bubbles & surface light-rays inside the liquid body!
    ctx.save();
    ctx.clip();

    // Soft submerged light rays (water) / heat glow bands (lava) — zero stiff cartoon horizontal lines!
    if (palette === 'water') {
      for (let r = 0; r < 4; r++) {
        const rx = ((r * 137 + timeSec * 14) % (width + 120)) - 60;
        const rayGrad = ctx.createLinearGradient(rx, this.levelY, rx + 42, this.levelY + 180);
        rayGrad.addColorStop(0, 'rgba(224, 242, 254, 0.22)');
        rayGrad.addColorStop(1, 'rgba(56, 189, 248, 0)');
        ctx.fillStyle = rayGrad;
        ctx.beginPath();
        ctx.moveTo(rx, this.levelY - 6);
        ctx.lineTo(rx + 28, this.levelY - 6);
        ctx.lineTo(rx + 68, Math.min(bottomY, this.levelY + 190));
        ctx.lineTo(rx + 22, Math.min(bottomY, this.levelY + 190));
        ctx.closePath();
        ctx.fill();
      }
    }

    // Organic buoyant rising bubbles drifting from deep water/slime/lava up to the wave surface!
    const depthSpan = Math.max(40, bottomY - this.levelY);
    const bubbleCount = palette === 'water' ? 22 : 14;
    for (let b = 0; b < bubbleCount; b++) {
      const seed = b * 73.13;
      const speed = 22 + (b % 5) * 9;
      const cycle = ((timeSec * speed + seed * 11) % depthSpan);
      const by = bottomY - cycle;
      if (by < this.levelY + 4) continue;
      const bx = ((seed * 41.7) % (width - 28)) + 14 + Math.sin(timeSec * 2.4 + seed) * 7;
      const br = 2.0 + (b % 4) * 1.15;
      ctx.beginPath();
      ctx.arc(bx, by, br, 0, Math.PI * 2);
      ctx.fillStyle =
        palette === 'water'
          ? 'rgba(224, 242, 254, 0.24)'
          : palette === 'lava'
            ? 'rgba(254, 240, 138, 0.34)'
            : 'rgba(217, 249, 157, 0.32)';
      ctx.fill();
      ctx.strokeStyle =
        palette === 'water'
          ? 'rgba(240, 249, 255, 0.62)'
          : palette === 'lava'
            ? 'rgba(254, 240, 138, 0.7)'
            : 'rgba(236, 252, 203, 0.65)';
      ctx.lineWidth = 1.1;
      ctx.stroke();
      // Tiny white specular dot on upper-left of each bubble
      ctx.beginPath();
      ctx.arc(bx - br * 0.32, by - br * 0.32, Math.max(0.7, br * 0.28), 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
      ctx.fill();
    }

    // Subtle frothy foam band right beneath the surface wave crest
    ctx.beginPath();
    traceSurface();
    ctx.strokeStyle = palette === 'water' ? 'rgba(224, 242, 254, 0.55)' : pal.ribbon;
    ctx.lineWidth = 10;
    ctx.lineCap = 'round';
    ctx.stroke();
    ctx.restore();

    // Crisp bright wet specular meniscus rim right along the wave crest
    ctx.beginPath();
    traceSurface();
    ctx.strokeStyle = palette === 'water' ? 'rgba(248, 253, 255, 0.94)' : pal.topRim;
    ctx.lineWidth = 3.6;
    ctx.lineCap = 'round';
    ctx.shadowColor = pal.topRim;
    ctx.shadowBlur = 12;
    ctx.stroke();
    ctx.restore();
  }
}

interface ColFlowState {
  open: boolean;
  streamY: number;     // Falling jet leading edge Y (accelerates from gridTop down to poolY!)
  streamVy: number;    // Falling jet velocity (real gravity)
  poolY: number;       // Rising cavity pool surface Y (starts at floorY, fills upward smoothly)
  floorY: number;      // Current solid floor Y in this column
  flowTimer: number;   // Active pouring surge timer
  splashPhase: number;
}

interface SplashBead {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  life: number;
  maxLife: number;
}

/**
 * Realistic 2D Gravity-Driven Downward Liquid Flow for cleared puzzle cavities:
 * 1) Creates a visible funnel dip in the upper SmoothLiquidPool above open columns.
 * 2) Launches a tapered, gravity-accelerated pouring jet from GRID_TOP down to floorY.
 * 3) Erupts splash droplets & glowing foam where the falling jet strikes the cavity floor/pool.
 * 4) Smoothly fills the cavity from the bottom UP with a wavy curved meniscus and equalizes
 *    adjacent open columns hydrostatically — zero instant flat rectangular blocks!
 */
export class ColumnLiquidFlow {
  private cols: number;
  private states: ColFlowState[];
  private splashes: SplashBead[] = [];

  constructor(cols: number, gridTop: number) {
    this.cols = cols;
    this.states = Array.from({ length: cols }, () => ({
      open: false,
      streamY: gridTop,
      streamVy: 0,
      poolY: gridTop,
      floorY: gridTop,
      flowTimer: 0,
      splashPhase: Math.random() * 6.28,
    }));
  }

  reset(gridTop: number) {
    this.splashes = [];
    for (const s of this.states) {
      s.open = false;
      s.streamY = gridTop;
      s.streamVy = 0;
      s.poolY = gridTop;
      s.floorY = gridTop;
      s.flowTimer = 0;
    }
  }

  /** Notify that column `c` just had blocks cleared so a fresh pouring jet starts from GRID_TOP. */
  triggerColumn(col: number, gridTop: number, newFloorY: number) {
    const s = this.states[col];
    if (!s) return;
    if (!s.open) {
      s.open = true;
      s.streamY = gridTop;
      s.streamVy = 90;
      s.poolY = newFloorY;
    } else if (newFloorY > s.floorY + 2) {
      // Floor dropped deeper — liquid in cavity falls under gravity to the new deeper floor!
      s.streamY = Math.min(s.streamY, s.poolY);
      s.streamVy = Math.max(s.streamVy, 120);
      s.poolY = newFloorY;
    }
    s.floorY = newFloorY;
    s.flowTimer = Math.max(s.flowTimer, 2.6);
  }

  step(
    dt: number,
    gridTop: number,
    gridLeft: number,
    cellStep: number,
    tileSize: number,
    getColFloorY: (col: number) => number,
    upperPool: SmoothLiquidPool | null,
    boardW: number
  ) {
    const gravity = 980;

    for (let c = 0; c < this.cols; c++) {
      const s = this.states[c];
      const floorY = getColFloorY(c);
      const isOpen = floorY > gridTop + 4;

      if (!isOpen) {
        s.open = false;
        s.streamY = gridTop;
        s.streamVy = 0;
        s.poolY = gridTop;
        s.floorY = gridTop;
        s.flowTimer = 0;
        continue;
      }

      if (!s.open) {
        s.open = true;
        s.streamY = gridTop;
        s.streamVy = 95;
        s.poolY = floorY;
        s.flowTimer = 2.4;
      }

      // If floor dropped deeper (block below cleared), let existing pool fall down!
      if (floorY > s.floorY + 2) {
        s.flowTimer = Math.max(s.flowTimer, 2.2);
      }
      s.floorY = floorY;
      if (s.poolY > floorY) s.poolY = floorY;

      const colCenterX = gridLeft + c * cellStep + tileSize * 0.5;

      // 1. Accelerate falling pouring jet under real gravity until it hits poolY!
      if (s.streamY < s.poolY) {
        s.streamVy += gravity * dt;
        s.streamY = Math.min(s.poolY, s.streamY + s.streamVy * dt);
      } else {
        s.streamY = s.poolY;
        // Jet is striking the cavity pool! Fill upward smoothly from the bottom + emit splash beads!
        const colDepth = floorY - gridTop;
        const targetFillY =
          colDepth <= 88
            ? gridTop - 1
            : Math.max(gridTop - 1, floorY - Math.min(colDepth + 1, 56 + colDepth * 0.68));
        if (s.flowTimer > 0) {
          s.flowTimer = Math.max(0, s.flowTimer - dt);
          const fillRate = 58 * dt;
          if (s.poolY > targetFillY) {
            s.poolY = Math.max(targetFillY, s.poolY - fillRate);
          }
          // Subtle vortex dip in upper SmoothLiquidPool right above this draining column!
          if (upperPool && Math.random() < dt * 16) {
            upperPool.splash(colCenterX / boardW, 24);
          }
          // Emit lively splash droplets where the jet hits the pool surface!
          if (Math.random() < dt * 22 && this.splashes.length < 48) {
            const dir = Math.random() < 0.5 ? -1 : 1;
            this.splashes.push({
              x: colCenterX + (Math.random() - 0.5) * 10,
              y: s.poolY - 1,
              vx: dir * (22 + Math.random() * 48),
              vy: -(55 + Math.random() * 85),
              r: 2.2 + Math.random() * 2.6,
              life: 0,
              maxLife: 0.34 + Math.random() * 0.22,
            });
          }
        }
      }
    }

    // 2. Hydrostatic equalization between adjacent open columns so neighboring pools level smoothly
    for (let c = 0; c < this.cols - 1; c++) {
      const a = this.states[c];
      const b = this.states[c + 1];
      if (!a.open || !b.open) continue;
      // Only equalize if their shared open depth overlaps
      const sharedBottom = Math.min(a.floorY, b.floorY);
      if (a.poolY < sharedBottom && b.poolY < sharedBottom) {
        const diff = a.poolY - b.poolY;
        const delta = diff * Math.min(0.4, dt * 3.5);
        a.poolY -= delta;
        b.poolY += delta;
      }
    }

    // 3. Step splash beads under gravity
    const nextSplashes: SplashBead[] = [];
    for (const p of this.splashes) {
      p.life += dt;
      if (p.life >= p.maxLife) continue;
      p.vy += 420 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      nextSplashes.push(p);
    }
    this.splashes = nextSplashes;
  }

  isColumnMerged(col: number, gridTop: number): boolean {
    const s = this.states[col];
    return Boolean(s && s.open && s.poolY <= gridTop + 4);
  }

  render(
    ctx: CanvasRenderingContext2D,
    gridTop: number,
    gridLeft: number,
    cellStep: number,
    tileSize: number,
    palette: FluidPalette,
    timeSec: number,
    unifiedTopY?: number,
    unifiedBotY?: number
  ) {
    const pal = PALETTES[palette];
    const gradTop = unifiedTopY ?? gridTop - 4;
    const gradBot = unifiedBotY ?? gridTop + 320;

    // 1. Draw smooth wavy bottom-up cavity pools ONLY while still rising below GRID_TOP
    //    (Once merged with upper pool, the unified pool.render draws them in a single seamless call!)
    for (let c = 0; c < this.cols; c++) {
      const s = this.states[c];
      if (!s.open || s.poolY <= gridTop + 4) continue;
      const depth = s.floorY - s.poolY;
      if (depth <= 1.5) continue;

      const gapHalf = Math.ceil((cellStep - tileSize) / 2) + 1;
      const x0 = gridLeft + c * cellStep - gapHalf;
      const w = tileSize + gapHalf * 2;
      const topY = s.poolY;
      const botY = s.floorY + 2;

      ctx.save();
      ctx.beginPath();
      const leftOpen = c > 0 && this.states[c - 1].open && this.states[c - 1].floorY > topY + 2;
      const rightOpen = c < this.cols - 1 && this.states[c + 1].open && this.states[c + 1].floorY > topY + 2;
      const isMergedWithUpper = topY <= gridTop + 2;
      const leftY = isMergedWithUpper ? gridTop - 2 : leftOpen ? (topY + this.states[c - 1].poolY) * 0.5 : topY + 2;
      const rightY = isMergedWithUpper ? gridTop - 2 : rightOpen ? (topY + this.states[c + 1].poolY) * 0.5 : topY + 2;
      const waveMid = isMergedWithUpper ? 0 : Math.sin(timeSec * 5.2 + c * 1.4 + s.splashPhase) * 2.8;

      ctx.moveTo(x0, leftY);
      if (isMergedWithUpper) {
        ctx.lineTo(x0 + w, rightY);
      } else {
        ctx.quadraticCurveTo(x0 + w * 0.5, topY + waveMid - 2, x0 + w, rightY);
      }
      ctx.lineTo(x0 + w, botY);
      ctx.lineTo(x0, botY);
      ctx.closePath();

      // Unified single-tank depth gradient — ZERO color seam across GRID_TOP!
      const pGrad = ctx.createLinearGradient(0, gradTop, 0, Math.max(gradBot, gradTop + 120));
      pGrad.addColorStop(0, pal.shallow);
      pGrad.addColorStop(0.28, pal.mid);
      pGrad.addColorStop(1, pal.deep);
      ctx.fillStyle = pGrad;
      ctx.fill();

      // Continuous flowing internal ribbons inside the cavity matching the upper pool
      ctx.save();
      ctx.clip();
      ctx.strokeStyle = pal.ribbon;
      ctx.lineWidth = 3;
      ctx.lineCap = 'round';
      for (let ry = gridTop + 22; ry < botY; ry += 32) {
        ctx.beginPath();
        for (let x = x0; x <= x0 + w; x += 8) {
          const wy = ry + Math.sin(x * 0.032 + timeSec * 2.4 + ry * 0.05) * 3.5;
          if (x === x0) ctx.moveTo(x, wy);
          else ctx.lineTo(x, wy);
        }
        ctx.stroke();
      }
      ctx.restore();

      // Only draw meniscus rim while pool surface is still BELOW GRID_TOP (once merged, NO artificial seam!)
      if (!isMergedWithUpper) {
        ctx.beginPath();
        ctx.moveTo(x0, leftY);
        ctx.quadraticCurveTo(x0 + w * 0.5, topY + waveMid - 2, x0 + w, rightY);
        ctx.strokeStyle = pal.topRim;
        ctx.lineWidth = 3;
        ctx.lineCap = 'round';
        ctx.stroke();
      }
      ctx.restore();
    }

    // 2. Draw realistic tapered gravity-falling pouring jets from GRID_TOP down to streamY!
    for (let c = 0; c < this.cols; c++) {
      const s = this.states[c];
      if (!s.open) continue;
      const activePour = s.streamY < s.poolY - 1 || s.flowTimer > 0.05;
      if (!activePour) continue;

      const colX = gridLeft + c * cellStep + tileSize * 0.5;
      const topY = gridTop - 4;
      const botY = Math.min(s.floorY, s.streamY + 2);
      const len = botY - topY;
      if (len <= 2) continue;

      const fade = s.streamY < s.poolY - 1 ? 1 : Math.min(1, s.flowTimer * 0.9);
      const topHalfW = (13 + Math.sin(timeSec * 10 + c) * 1.8) * fade;
      const botHalfW = Math.max(4.5, topHalfW * 0.46); // Real gravity-accelerated liquid narrows as it falls!

      ctx.save();
      ctx.globalAlpha = 0.94 * fade;
      ctx.beginPath();
      ctx.moveTo(colX - topHalfW, topY);
      ctx.bezierCurveTo(
        colX - topHalfW * 0.65,
        topY + len * 0.35,
        colX - botHalfW * 1.15,
        topY + len * 0.72,
        colX - botHalfW,
        botY
      );
      ctx.lineTo(colX + botHalfW, botY);
      ctx.bezierCurveTo(
        colX + botHalfW * 1.15,
        topY + len * 0.72,
        colX + topHalfW * 0.65,
        topY + len * 0.35,
        colX + topHalfW,
        topY
      );
      ctx.closePath();

      const jGrad = ctx.createLinearGradient(colX - topHalfW, 0, colX + topHalfW, 0);
      jGrad.addColorStop(0, pal.deep);
      jGrad.addColorStop(0.28, pal.mid);
      jGrad.addColorStop(0.5, pal.topRim);
      jGrad.addColorStop(0.72, pal.mid);
      jGrad.addColorStop(1, pal.deep);
      ctx.fillStyle = jGrad;
      ctx.fill();

      // Animated bright falling sheen streaks inside the jet
      ctx.strokeStyle = pal.topRim;
      ctx.lineWidth = 2;
      ctx.lineCap = 'round';
      const streakOff = (timeSec * 140 + c * 23) % 24;
      for (let sy = topY + streakOff; sy < botY - 8; sy += 24) {
        ctx.beginPath();
        ctx.moveTo(colX, sy);
        ctx.lineTo(colX, Math.min(botY, sy + 11));
        ctx.stroke();
      }

      // Glowing splash foam crown where the jet impacts the cavity pool!
      if (s.streamY >= s.poolY - 2) {
        const crownR = 9 + Math.sin(timeSec * 16 + c) * 2.5;
        ctx.fillStyle = pal.topRim;
        ctx.globalAlpha = 0.78 * fade;
        ctx.beginPath();
        ctx.ellipse(colX, s.poolY, crownR, 3.8, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // 3. Draw lively splash droplets arcing up from impact points
    ctx.save();
    for (const p of this.splashes) {
      const a = Math.max(0, 1 - p.life / p.maxLife);
      ctx.globalAlpha = a * 0.9;
      ctx.fillStyle = pal.topRim;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }
}
