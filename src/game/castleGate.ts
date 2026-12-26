// Pixel coordinates on battlefield-kingdom.webp, measured inward from
// each edge. The two towers have different parapets and taper toward the back.
type Point = [number, number];
const gates = {
  ally: {
    x: 216, y: 54, span: 152, drop: 104, parapet: 0.323,
    farLean: 0.396, nearLean: 0.549,
    texture: { left: 68, top: 114, width: 162, height: 184, rise: 0.34 },
  },
  enemy: {
    x: 194, y: 54, span: 144, drop: 105, parapet: 0.33,
    farLean: 0.396, nearLean: 0.545,
    texture: { left: 68, top: 127, width: 166, height: 169, rise: 0.275 },
  },
};

const scale = 3;
const originX = 99;
const originY = 26;
const width = 224;
const frameHeight = 338;

// Longbows stand on the parapet and gun crews use the walkway behind them.
// Both ranks follow the slope of their own gate as the question panel opens.
export function guardPost(dark: boolean, slot: number, crop: number) {
  const gate = dark ? gates.enemy : gates.ally;
  const cannon = slot >= 3;
  const bottom = Math.max(gate.y + gate.span - 6, Math.min(242, crop + 97));
  const step = Math.min(44, (bottom - crop - 5) / 3);
  const size = cannon ? step : step + 3;
  const rear = bottom - 2 * step;
  const y = cannon ? Math.max(crop + size + 2, rear - 19) + (slot - 3) * step : rear + slot * step;
  const inward = gate.x - gate.parapet * (Math.min(y, gate.y + gate.span) - gate.y) + 1;
  return { inward: inward - (cannon ? step * 0.96 : 0), y, size };
}

export function createGateRenderer(dark: boolean, anchorX: number, anchorY: number) {
  const gate = dark ? gates.enemy : gates.ally;
  const { x, y, span, drop, parapet, farLean, nearLean, texture } = gate;
  const lean = (u: number) => farLean + (nearLean - farLean) * u / span;
  // u follows the parapet. v descends to the street along the local pier.
  const point = (u: number, v: number, offset = 0): Point =>
    [x - parapet * u + lean(u) * v + offset, y + u + v];

  const frames = new Map<number, HTMLCanvasElement>();
  function bake(sheet: HTMLImageElement, tier: number) {
    const c = document.createElement('canvas');
    c.width = width * scale;
    c.height = frameHeight * scale;
    const g = c.getContext('2d')!;
    g.scale(scale, scale);
    g.translate(-originX, -originY);
    g.lineJoin = 'round';
    const path = (points: Point[]) => {
      g.beginPath();
      points.forEach(([px, py]) => g.lineTo(px, py));
      g.closePath();
    };
    const fill = (points: Point[], color: string | CanvasGradient) => {
      path(points);
      g.fillStyle = color;
      g.fill();
    };
    const fw = sheet.naturalWidth / 4;
    const fh = sheet.naturalHeight;
    const stoneTop = dark ? '#82756e' : '#e7c491';
    const stoneFace = dark ? '#524749' : '#d1a469';
    const joint = dark ? '#241e22' : '#906033';
    function gradient(start: Point, end: Point, ...colors: string[]) {
      const grad = g.createLinearGradient(...start, ...end);
      colors.forEach((col, i) => grad.addColorStop(i / (colors.length - 1), col));
      return grad;
    }
    if (tier < 3) {
      // Recess the skin directly beneath the existing walkway and its merlons.
      const plane = [point(0, 0), point(span, 0), point(span, drop), point(0, drop)];
      g.save();
      g.shadowBlur = 5 * scale;
      g.shadowOffsetX = 2 * scale;
      g.shadowOffsetY = 2 * scale;
      g.shadowColor = '#1b0b0470';
      fill(plane, dark ? '#1c1720' : '#563019');
      g.restore();
      g.save();
      path(plane);
      g.clip();

      // Canvas drawImage is affine. Use narrow strips to match both inclinations
      // while rectifying the angle already in the painted sprite. Cache per tier.
      const strips = 32;
      const step = span / strips;
      for (let i = 0; i < strips; i++) {
        const u = i * step;
        const mid = u + step / 2;
        const slope = lean(mid);
        g.save();
        path([point(u - 0.65, 0), point(u + step + 0.65, 0),
              point(u + step + 0.65, drop), point(u - 0.65, drop)]);
        g.clip();
        g.translate(...point(span, 0));
        g.transform(parapet, -1, slope, 1, 0, 0);
        g.scale(span / texture.width, drop / texture.height);
        g.transform(1, texture.rise, 0, 1, 0, 0);
        g.translate(-texture.left, -texture.top);
        if (dark) {
          g.translate(fw, 0);
          g.scale(-1, 1);
        }
        g.drawImage(sheet, tier * fw, 0, fw, fh, 0, 0, fw, fh);
        g.restore();
      }

      const normal = (v: number): Point => [x - parapet * span / 2 + v, y + span / 2 + v * parapet];
      const shade = g.createLinearGradient(...normal(0), ...normal(74));
      shade.addColorStop(0, '#27140599');
      shade.addColorStop(0.25, dark ? '#552f1d33' : '#d499511f');
      shade.addColorStop(0.72, dark ? '#602b0f27' : '#b1754318');
      shade.addColorStop(1, '#260e097a');
      fill(plane, shade);
      g.restore();

      // Return stones join the gate to the tower in the foreground.
      for (let i = 0; i < 7; i++) {
        const v = i * drop / 7;
        const end = (i + 1) * drop / 7;
        const depth = dark ? 5 : 7;
        const a = point(span, v);
        const b = point(span, end);
        fill([a, b, point(span, end, -depth), point(span, v, -depth)],
          gradient(a, [a[0] - depth, a[1] + 3], stoneFace, stoneFace, joint));
        fill([point(span - 6, v), a, b, point(span - 6, end)],
          gradient(a, [a[0] + 4, a[1] + 1], stoneTop, stoneFace, joint));
      }

      // Continue the existing parapet with a narrow row of coping stones.
      for (let i = 0; i < 8; i++) {
        if (tier === 2 && (i === 3 || i === 4)) continue;
        const u = i * span / 8;
        const end = (i + 1) * span / 8;
        const a = point(u, 0, 1);
        const b = point(end, 0, 1);
        fill([point(u, 0, -5), a, b, point(end, 0, -5)],
          gradient(a, b, stoneTop, stoneFace, stoneTop));
        fill([a, b, point(end, 6, 1), point(u, 6, 1)],
          gradient(a, [a[0] + 4, a[1] + 1], stoneTop, stoneFace, joint));
        fill([point(end, 0, -5), b, point(end - 0.5, 0, 1)], joint);
      }
    } else {
      // Place the rubble along the same sloping threshold as the gate.
      g.shadowBlur = 5 * scale;
      g.shadowColor = '#24161497';
      g.shadowOffsetY = 3 * scale;
      const [px, py] = point(span * 0.77, drop);
      g.drawImage(sheet, fw * 3, fh * 0.4, fw, fh * 0.6, px - 43, py - 94, 103, 103);
      for (let i = 0; i < 19; i++) {
        if (i > 5 && i < 13) continue;
        const u = i * span / 19;
        const [cx, cy] = point(u, drop, 7 + Math.sin(i * 3.7) * 12);
        g.save();
        g.translate(cx, cy);
        g.rotate(Math.sin(i * 4.3) * 0.72);
        const w = 4 + (i * 7) % 6;
        fill([[-w, -3], [w, -3], [w, 4], [-w, 3]], gradient([0, -3], [0, 4], stoneFace, joint));
        fill([[-w, -3], [2 - w, -8], [w + 1, -8], [w, -3]], gradient([0, -3], [0, -8], stoneTop, stoneFace));
        fill([[w, -3], [w + 1, -8], [w + 2, 0], [w, 4]], joint);
        g.restore();
      }
    }
    // Filter the fine masonry once at map resolution. Scaling on every draw
    // makes the angled joints flicker when the camera or wall moves.
    const frame = document.createElement('canvas');
    frame.width = width;
    frame.height = frameHeight;
    const paint = frame.getContext('2d')!;
    paint.imageSmoothingQuality = 'high';
    paint.filter = 'blur(0.46px)';
    paint.drawImage(c, 0, 0, width, frameHeight);
    frames.set(tier, frame);
    return frame;
  }

  // Collapse along the piers while keeping the slanted threshold fixed.
  const [baseX, baseY] = point(0, drop);
  const baseSlope = (baseX - point(span, drop)[0]) / span;
  const fallSlope = lean(span / 2);
  return (ctx: CanvasRenderingContext2D, sheet: HTMLImageElement, tier: number, collapse = 0) => {
    const frame = frames.get(tier) ?? bake(sheet, tier);
    ctx.save();
    if (dark) ctx.scale(-1, 1);
    ctx.translate(baseX - anchorX, baseY - anchorY);
    if (collapse > 0) {
      // In the local (threshold, height) basis, only the height changes.
      ctx.transform(-baseSlope, 1, fallSlope, 1, 0, 0);
      ctx.scale(1, 1 - collapse * 0.55);
      const inv = 1 / (baseSlope + fallSlope);
      ctx.transform(-inv, inv, fallSlope * inv, baseSlope * inv, 0, 0);
    }
    ctx.drawImage(frame, originX - baseX, originY - baseY);
    ctx.restore();
  };
}
