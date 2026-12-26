export const CANNON_SHOT_DURATION = 0.9;
export const CANNON_IMPACT_DURATION = 1.18;

interface CannonEvent {
  x: number;
  y: number;
  angle: number;
  age: number;
  seed: number;
  reducedMotion: boolean;
}

interface CannonImpact extends CannonEvent {
  wall: boolean;
}

interface CannonFlight {
  startX: number;
  startY: number;
  targetX: number;
  targetY: number;
  arcHeight: number;
  progress: number;
}

const TAU = Math.PI * 2;
const SMOKE = ['#d5c9b4', '#8d8271', '#51483d00'] as const;
const EARTH = ['#d1b28a', '#997552', '#76573e00'] as const;
const STONE = ['#ddd0b8', '#989484', '#77716400'] as const;

function clamp01(value: number) {
  return Math.max(0, Math.min(1, value));
}

function sample(seed: number, index: number) {
  let bits = (seed + Math.imul(index + 1, 0x9e3779b9)) | 0;
  bits = Math.imul(bits ^ (bits >>> 16), 0x21f0aaad);
  bits = Math.imul(bits ^ (bits >>> 15), 0x735a2d97);
  return ((bits ^ (bits >>> 15)) >>> 0) / 0x100000000;
}

function ellipse(ctx: CanvasRenderingContext2D, x: number, y: number, rx: number, ry: number) {
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, 0, 0, TAU);
}

function cloud(
  ctx: CanvasRenderingContext2D, x: number, y: number, radius: number, heightRatio: number,
  opacity: number, palette: readonly [string, string, string],
) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(1, heightRatio);
  ctx.globalAlpha *= opacity;
  const gradient = ctx.createRadialGradient(-radius * 0.22, -radius * 0.19, radius * 0.06, 0, 0, radius);
  gradient.addColorStop(0, palette[0]);
  gradient.addColorStop(0.43, palette[1]);
  gradient.addColorStop(1, palette[2]);
  ctx.fillStyle = gradient;
  ellipse(ctx, 0, 0, radius, radius);
  ctx.fill();
  ctx.restore();
}

function muzzleFire(ctx: CanvasRenderingContext2D, event: CannonEvent) {
  const flameLife = event.reducedMotion ? 0.085 : 0.115;
  if (event.age >= flameLife) return;
  const phase = event.age / flameLife;
  const length = (event.reducedMotion ? 26 : 37) + phase * 11;
  const breadth = (event.reducedMotion ? 5 : 8) * (1 - phase * 0.34);

  ctx.save();
  ctx.translate(event.x, event.y);
  ctx.rotate(event.angle);
  ctx.globalAlpha *= (1 - phase) ** 0.8;
  if (!event.reducedMotion) {
    const halo = ctx.createRadialGradient(10, 0, 2, 10, 0, 25);
    halo.addColorStop(0, '#ffd48bab');
    halo.addColorStop(0.42, '#ee923f55');
    halo.addColorStop(1, '#e27d3300');
    ctx.fillStyle = halo;
    ellipse(ctx, 10, 0, 25, 25);
    ctx.fill();
  }

  const flame = ctx.createLinearGradient(-7, 0, length, 0);
  flame.addColorStop(0, '#ed7739');
  flame.addColorStop(0.24, '#fff3bc');
  flame.addColorStop(0.57, '#ffd37b');
  flame.addColorStop(1, '#e78533');
  ctx.fillStyle = flame;
  ctx.beginPath();
  ctx.moveTo(-6, 0);
  ctx.lineTo(6, -breadth);
  ctx.lineTo(length * 0.46, -breadth * (0.55 + sample(event.seed, 200) * 0.55));
  ctx.lineTo(length * 0.73, -breadth * 0.32);
  ctx.lineTo(length, -breadth * 0.10);
  ctx.lineTo(length * 0.66, breadth * 0.42);
  ctx.lineTo(length * 0.50, breadth * (0.57 + sample(event.seed, 201) * 0.42));
  ctx.lineTo(5, breadth * 0.77);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = '#fff8dc';
  ellipse(ctx, length * 0.26, 0, length * 0.30, breadth * 0.37);
  ctx.fill();
  ctx.restore();
}

export function drawCannonShot(ctx: CanvasRenderingContext2D, event: CannonEvent) {
  const { x, y, angle, age, seed, reducedMotion } = event;
  if (age < 0 || age >= CANNON_SHOT_DURATION) return;
  const forwardX = Math.cos(angle), forwardY = Math.sin(angle);
  const puffCount = reducedMotion ? 3 : 7;

  // The first wisps follow the flash; the broad lobes roll back and rise in world space.
  for (let i = puffCount - 1; i >= 0; i--) {
    const spread = sample(seed, i * 5);
    const rise = sample(seed, i * 5 + 1);
    const delay = i * 0.012;
    const life = Math.max(0.62, CANNON_SHOT_DURATION - delay);
    const puffAge = age - delay;
    if (puffAge < 0 || puffAge >= life) continue;
    const phase = puffAge / life;
    const movement = reducedMotion ? 0.38 : 1;
    const surge = 1 - Math.exp(-puffAge * 13);
    const curl = Math.sin(phase * 2.5 + rise) * phase * (spread - 0.44) * 24;
    const along = (surge * (9 + spread * 26) - phase * phase * (18 + rise * 23)) * movement;
    const across = (spread - 0.5) * (4 + phase * 15) * movement;
    const px = x + forwardX * along - forwardY * across + curl * movement;
    const py = y + forwardY * along + forwardX * across - (5 + rise * 22) * phase * movement;
    const radius = 3.5 + sample(seed, i * 5 + 2) * 3.2 + (9 + spread * 9) * Math.sqrt(phase);
    const opacity = Math.min(1, puffAge * 32) * (1 - phase) ** 1.18 * (reducedMotion ? 0.40 : 0.52);
    cloud(ctx, px, py, radius, 0.72 + rise * 0.24, opacity, SMOKE);
  }

  muzzleFire(ctx, event);
  if (reducedMotion || age >= 0.30) return;
  ctx.save();
  ctx.globalAlpha *= (1 - age / 0.30) ** 1.4;
  ctx.lineCap = 'round';
  for (let i = 0; i < 9; i++) {
    const ray = angle + (sample(seed, 34 + i * 3) - 0.5) * 0.96;
    const travel = (60 + sample(seed, 35 + i * 3) * 88) * (1 - Math.exp(-age * 5)) / 5;
    const tipX = x + Math.cos(ray) * (10 + travel);
    const tipY = y + Math.sin(ray) * (10 + travel) + age * age * 23;
    const tail = 2 + sample(seed, 36 + i * 3) * 4;
    ctx.strokeStyle = i % 3 === 0 ? '#f9d793' : '#d38242';
    ctx.lineWidth = i % 3 === 0 ? 1.5 : 1;
    ctx.beginPath();
    ctx.moveTo(tipX - Math.cos(ray) * tail, tipY - Math.sin(ray) * tail);
    ctx.lineTo(tipX, tipY);
    ctx.stroke();
  }
  ctx.restore();
}

function impactBurst(ctx: CanvasRenderingContext2D, event: CannonImpact) {
  const { x, y, age, wall, reducedMotion } = event;
  const life = reducedMotion ? 0.14 : 0.25;
  if (age >= life) return;
  const phase = age / life;
  const pulse = 1 - (1 - phase) ** 2;
  const size = 7 + pulse * (reducedMotion ? 13 : wall ? 25 : 35);

  ctx.save();
  ctx.globalAlpha *= (1 - phase) ** 1.5;
  const glow = ctx.createRadialGradient(x, y, 0, x, y, size);
  glow.addColorStop(0, '#fff2cb');
  glow.addColorStop(0.42, wall ? '#f2c385aa' : '#e5a459bb');
  glow.addColorStop(1, '#c37a3f00');
  ctx.fillStyle = glow;
  ellipse(ctx, x, y, size, size);
  ctx.fill();

  if (!reducedMotion && !wall && phase > 0.06) {
    ctx.strokeStyle = '#b09771';
    ctx.lineWidth = 1.5;
    ellipse(ctx, x, y + 4, size * 1.45, size * 0.34);
    ctx.stroke();
  }
  ctx.restore();
}

function impactChips(ctx: CanvasRenderingContext2D, event: CannonImpact) {
  const { x, y, angle, seed, wall, age } = event;
  const count = wall ? 12 : 9;
  const againstShot = Math.cos(angle) < 0 ? 1 : -1;
  const coarse = wall ? '#989386' : '#7c5639';
  const lit = wall ? '#ded0ae' : '#c19869';
  for (let i = 0; i < count; i++) {
    const index = 80 + i * 6;
    const side = sample(seed, index) * 2 - 1;
    const speed = 36 + sample(seed, index + 1) * 86;
    const lift = 28 + sample(seed, index + 2) * 84;
    const life = 0.39 + sample(seed, index + 3) * 0.34;
    if (age >= life) continue;
    const gravity = age * age * (wall ? 112 : 140);
    const rise = lift * age - gravity;
    if (!wall && rise < -3) continue;

    const spread = wall ? againstShot * speed * (0.62 + side * 0.22) : speed * side;
    const size = 1.4 + sample(seed, index + 4) * (wall ? 3.3 : 2.6);
    ctx.save();
    ctx.globalAlpha *= (1 - age / life) ** 0.68;
    ctx.translate(x + spread * age, y - rise);
    ctx.rotate(sample(seed, index + 5) * TAU + side * age * 14);
    ctx.fillStyle = coarse;
    ctx.beginPath();
    ctx.moveTo(-size, -size * 0.38);
    ctx.lineTo(size * 0.36, -size * 0.74);
    ctx.lineTo(size, size * 0.25);
    ctx.lineTo(-size * 0.17, size * 0.82);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = lit;
    ctx.beginPath();
    ctx.moveTo(-size, -size * 0.38);
    ctx.lineTo(size * 0.36, -size * 0.74);
    ctx.lineTo(size * 0.15, size * 0.12);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
}

export function drawCannonImpact(ctx: CanvasRenderingContext2D, event: CannonImpact) {
  const { x, y, age, wall, angle, seed, reducedMotion } = event;
  if (age < 0 || age >= CANNON_IMPACT_DURATION) return;
  const puffCount = reducedMotion ? 3 : wall ? 8 : 7;
  const againstShot = Math.cos(angle) < 0 ? 1 : -1;
  const movement = reducedMotion ? 0.35 : 1;

  for (let i = 0; i < puffCount; i++) {
    const delay = 0.025 + i * 0.014;
    if (age < delay) continue;
    const phase = (age - delay) / (CANNON_IMPACT_DURATION - delay);
    const spread = sample(seed, i * 4);
    const buoyancy = sample(seed, i * 4 + 1);
    const surge = 1 - Math.exp(-phase * 3.2);
    const across = wall ? againstShot * (8 + spread * 46) : (spread - 0.5) * 108;
    const px = x + across * surge * movement;
    const py = y - (wall ? 34 : 22) * buoyancy * Math.sqrt(phase) * movement + (wall ? -2 : 2);
    const radius = 4 + Math.sqrt(phase) * (10 + sample(seed, i * 4 + 2) * 13);
    const opacity = Math.min(1, (age - delay) * 20) * (1 - phase) ** 1.21 * (reducedMotion ? 0.32 : 0.52);
    cloud(ctx, px, py, radius, wall ? 0.87 : 0.63, opacity, wall ? STONE : EARTH);
  }

  impactBurst(ctx, event);
  if (!reducedMotion) impactChips(ctx, event);
}

export function drawCannonProjectile(ctx: CanvasRenderingContext2D, flight: CannonFlight, reducedMotion: boolean) {
  const { startX, startY, targetX, targetY, arcHeight } = flight;
  const progress = clamp01(flight.progress);
  const dx = targetX - startX, dy = targetY - startY;
  const x = startX + dx * progress;
  const groundY = startY + dy * progress;
  const loft = Math.sin(progress * Math.PI);
  const y = groundY - loft * arcHeight;
  const radius = 7;

  ctx.save();
  ctx.fillStyle = `rgba(35, 26, 24, ${0.25 - loft * 0.17})`;
  ellipse(ctx, x, groundY + 12, 7 + loft * 4, 2.8 + loft * 0.6);
  ctx.fill();
  if (!reducedMotion && progress > 0.012) {
    const tail = Math.max(0, progress - 0.07);
    const tailX = startX + dx * tail;
    const tailY = startY + dy * tail - Math.sin(tail * Math.PI) * arcHeight;
    const trail = ctx.createLinearGradient(tailX, tailY, x, y);
    trail.addColorStop(0, '#98725300');
    trail.addColorStop(0.75, '#b98250a0');
    trail.addColorStop(1, '#efd09da8');
    ctx.strokeStyle = trail;
    ctx.lineWidth = 4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(tailX, tailY);
    ctx.lineTo(x, y);
    ctx.stroke();
  }

  const iron = ctx.createRadialGradient(x - 2.2, y - 3, 0.5, x, y, radius);
  iron.addColorStop(0, '#a5a5a0');
  iron.addColorStop(0.33, '#6a6a68');
  iron.addColorStop(0.75, '#3b3c3c');
  iron.addColorStop(1, '#202122');
  ctx.fillStyle = iron;
  ctx.strokeStyle = '#272326';
  ctx.lineWidth = 1.3;
  ellipse(ctx, x, y, radius, radius);
  ctx.fill();
  ctx.stroke();
  ctx.strokeStyle = '#d8b18293';
  ctx.lineWidth = 1.15;
  ctx.beginPath();
  ctx.arc(x, y, radius - 0.7, 0.09, 1.98);
  ctx.stroke();
  ctx.restore();
}
