interface WallFireOptions {
  time: number;
  damage: number;
  collapse: number;
  dark: boolean;
  reducedMotion: boolean;
}

const wallFaces = {
  ally: [[4, -262], [-45, -110], [12, -6], [45, -158]],
  enemy: [[18, -262], [66, -118], [8, -13], [-24, -157]],
} as const;

const flameSources = [
  { x: -10, y: -6, width: 5.6, height: 27, phase: 0.4 },
  { x: 3, y: 2, width: 8.2, height: 38, phase: 2.7 },
  { x: 14, y: -10, width: 5.8, height: 28, phase: 4.9 },
  { x: -6, y: -20, width: 4.2, height: 21, phase: 1.5 },
] as const;

const smokeOffsets = [0, 0.16, 0.29, 0.43, 0.58, 0.74, 0.89];
const turn = Math.PI * 2;

function smooth(start: number, end: number, value: number) {
  const fraction = Math.max(0, Math.min(1, (value - start) / (end - start)));
  return fraction * fraction * (3 - 2 * fraction);
}

function cycle(value: number) {
  return value - Math.floor(value);
}

function drawMasonryLight(ctx: CanvasRenderingContext2D, x: number, y: number, heat: number, dark: boolean, settled: number) {
  ctx.save();
  ctx.beginPath();
  for (const [px, py] of dark ? wallFaces.enemy : wallFaces.ally) ctx.lineTo(px, py);
  ctx.closePath();
  ctx.clip();
  ctx.globalCompositeOperation = 'screen';
  ctx.globalAlpha *= heat * (0.82 - settled * 0.2);
  const radius = 48 + settled * 6;
  const light = ctx.createRadialGradient(x, y - 8, 2, x, y - 8, radius);
  light.addColorStop(0, '#efaa535f');
  light.addColorStop(0.48, '#de713430');
  light.addColorStop(1, '#de713400');
  ctx.fillStyle = light;
  ctx.fillRect(x - radius, y - 8 - radius, radius * 2, radius * 2);
  ctx.restore();
}

function drawSmoke(ctx: CanvasRenderingContext2D, x: number, y: number, time: number, density: number, reducedMotion: boolean) {
  if (density <= 0) return;
  const opacity = ctx.globalAlpha;
  const stride = reducedMotion ? 2 : 1;
  for (let i = smokeOffsets.length - 1; i >= 0; i -= stride) {
    const offset = smokeOffsets[i];
    const age = cycle(time * 0.42 + offset);
    const rising = age * (0.37 + 0.63 * age);
    const drift = (6 + 25 * age) * Math.sin(time * 1.6 + offset * turn);
    const px = x + 26 * age * age + drift * (0.30 + 0.35 * age);
    const py = y - 11 - rising * (77 + 43 * density);
    const radius = (10 + age * 24) * (0.67 + density * 0.33);
    const ease = Math.sin(Math.PI * age) * (1 - 0.45 * age);
    ctx.globalAlpha = opacity * density * ease * (reducedMotion ? 0.42 : 0.59);
    // The warmer underside is visible around the opening before the plume cools.
    const smoke = ctx.createRadialGradient(px - radius * 0.18, py + radius * 0.15, 1, px, py, radius);
    smoke.addColorStop(0, age < 0.32 ? '#4b3a2deb' : '#37383be0');
    smoke.addColorStop(0.57, '#49464291');
    smoke.addColorStop(1, '#55504b00');
    ctx.fillStyle = smoke;
    ctx.fillRect(px - radius, py - radius, radius * 2, radius * 2);
  }
  ctx.globalAlpha = opacity;
}

function traceFlame(ctx: CanvasRenderingContext2D, x: number, y: number, width: number, height: number, bend: number) {
  ctx.beginPath();
  ctx.moveTo(x - width * 0.70, y);
  ctx.bezierCurveTo(x - width * 1.13, y - height * 0.34, x + bend * 0.44, y - height * 0.57, x + bend, y - height);
  ctx.bezierCurveTo(x + bend + width * 0.49, y - height * 0.63, x + width * 1.16, y - height * 0.31, x + width * 0.63, y);
  ctx.quadraticCurveTo(x, y + width * 0.38, x - width * 0.70, y);
  ctx.closePath();
  ctx.fill();
}

function drawFlames(ctx: CanvasRenderingContext2D, x: number, y: number, time: number, heat: number, dark: boolean, reducedMotion: boolean) {
  if (heat <= 0) return;
  const opacity = ctx.globalAlpha;
  const direction = dark ? -1 : 1;
  const count = reducedMotion ? 2 : flameSources.length;
  for (let i = 0; i < count; i++) {
    const source = flameSources[i];
    const sway = Math.sin(time * 6.7 + source.phase);
    const curl = Math.sin(time * 9.1 + source.phase * 1.36);
    const px = x + direction * source.x + sway * 1.3;
    const py = y + source.y;
    const width = source.width * (0.65 + heat * 0.35);
    const height = source.height * (0.50 + heat * 0.50) * (1 + 0.18 * sway + 0.09 * curl);
    const bend = direction * (2.3 + 5.2 * sway + 2.1 * curl);
    const flame = ctx.createLinearGradient(px, py + 3, px, py - height);
    flame.addColorStop(0, '#a2380db5');
    flame.addColorStop(0.23, '#f9a728ec');
    flame.addColorStop(0.53, '#f06b1bd8');
    flame.addColorStop(0.88, '#b9440c6b');
    flame.addColorStop(1, '#992a1000');
    ctx.globalAlpha = opacity * heat;
    ctx.fillStyle = flame;
    traceFlame(ctx, px, py, width, height, bend);
    ctx.globalAlpha *= 0.76;
    ctx.fillStyle = '#ffca66';
    traceFlame(ctx, px + 0.6, py - 1.7, width * 0.44, height * 0.52, bend * 0.52);
  }
  ctx.globalAlpha = opacity;
}

function drawEmbers(ctx: CanvasRenderingContext2D, x: number, y: number, time: number, heat: number) {
  const opacity = ctx.globalAlpha;
  ctx.lineCap = 'round';
  ctx.strokeStyle = '#ffbf62';
  for (let i = 0; i < 8; i++) {
    const offset = i * 0.618;
    const age = cycle(time * (0.67 + (i % 3) * 0.1) + offset);
    const drift = Math.sin(offset * 13.4) * (10 + age * 30);
    const px = x + drift + age * age * 13;
    const py = y - 13 - age * (48 + (i % 4) * 12);
    ctx.globalAlpha = opacity * heat * Math.sin(age * Math.PI) * (0.78 - age * 0.5);
    ctx.lineWidth = 1.0 + (i % 3) * 0.24;
    ctx.beginPath();
    ctx.moveTo(px - drift * 0.032, py + 2 + (i % 3));
    ctx.lineTo(px, py);
    ctx.stroke();
  }
  ctx.globalAlpha = opacity;
}

// The caller places the origin at the gate anchor at street level. Coordinates are game pixels.
export function drawSiegeWallFire(ctx: CanvasRenderingContext2D, { time, damage, collapse, dark, reducedMotion }: WallFireOptions) {
  const settled = smooth(0.05, 0.90, collapse);
  const density = Math.max(smooth(0.28, 0.94, damage), settled * 0.70);
  if (density <= 0) return;
  const heat = Math.max(smooth(0.48, 0.95, damage), settled * 0.55) * (1 - settled * 0.42);
  const phase = (reducedMotion ? 2.35 : time) + (dark ? 1.8 : 0);
  const x = dark ? 13 - 5 * settled : 12 + 6 * settled;
  const y = -88 + 31 * settled;

  ctx.save();
  ctx.globalCompositeOperation = 'source-over';
  if (heat > 0) drawMasonryLight(ctx, x, y, heat, dark, settled);
  drawSmoke(ctx, x, y, phase, density, reducedMotion);
  drawFlames(ctx, x, y, phase, heat, dark, reducedMotion);
  if (!reducedMotion && heat > 0.17) drawEmbers(ctx, x, y, phase, heat);
  ctx.restore();
}
