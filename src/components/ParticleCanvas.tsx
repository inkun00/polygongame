import React, { useEffect, useImperativeHandle, useRef } from 'react';
import { WebGLParticleBatch } from '../game/webglRenderer';

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  rgb: [number, number, number];
  gravity: number;
}

interface FlyingOrb {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  t: number;
  duration: number;
  rgb: [number, number, number];
  onArrive?: () => void;
}

export interface ParticleCanvasHandle {
  burst: (x: number, y: number, count?: number, colors?: string[]) => void;
  launchRescueOrb: (fromX: number, fromY: number, toX: number, toY: number, onArrive?: () => void) => void;
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  if (clean.length === 6) {
    return [
      parseInt(clean.slice(0, 2), 16) / 255,
      parseInt(clean.slice(2, 4), 16) / 255,
      parseInt(clean.slice(4, 6), 16) / 255,
    ];
  }
  return [1, 0.85, 0.2];
}

/**
 * Pure Native WebGL GPU Point-Sprite Celebration & Rescue Orb Overlay (ZERO Canvas2D).
 */
export const ParticleCanvas = React.forwardRef<ParticleCanvasHandle, { reduceMotion?: boolean }>(
  ({ reduceMotion = false }, ref) => {
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const particlesRef = useRef<Particle[]>([]);
    const orbsRef = useRef<FlyingOrb[]>([]);

    useImperativeHandle(ref, () => ({
      burst(x, y, count = 24, colors = ['#facc15', '#38bdf8', '#4ade80', '#f472b6', '#ffffff']) {
        if (reduceMotion) count = Math.min(count, 6);
        for (let i = 0; i < count; i++) {
          const angle = Math.random() * Math.PI * 2;
          const speed = 110 + Math.random() * 240;
          particlesRef.current.push({
            x,
            y,
            vx: Math.cos(angle) * speed,
            vy: Math.sin(angle) * speed - 90,
            life: 0,
            maxLife: 0.45 + Math.random() * 0.45,
            size: 10 + Math.random() * 12,
            rgb: hexToRgb(colors[i % colors.length]),
            gravity: 460,
          });
        }
      },
      launchRescueOrb(fromX, fromY, toX, toY, onArrive) {
        if (reduceMotion) {
          onArrive?.();
          return;
        }
        orbsRef.current.push({
          x0: fromX,
          y0: fromY,
          x1: toX,
          y1: toY,
          t: 0,
          duration: 0.48,
          rgb: [0.99, 0.88, 0.28],
          onArrive,
        });
      },
    }));

    useEffect(() => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const batch = new WebGLParticleBatch(canvas);
      if (!batch.gl) return;

      const resize = () => {
        const dpr = window.devicePixelRatio || 1;
        canvas.width = Math.max(1, Math.round(window.innerWidth * dpr));
        canvas.height = Math.max(1, Math.round(window.innerHeight * dpr));
        canvas.style.width = `${window.innerWidth}px`;
        canvas.style.height = `${window.innerHeight}px`;
      };
      resize();
      window.addEventListener('resize', resize);

      let rafId = 0;
      let lastTime = performance.now();

      const frame = (now: number) => {
        const dt = Math.min((now - lastTime) / 1000, 0.05);
        lastTime = now;
        const dpr = window.devicePixelRatio || 1;

        batch.begin();

        const nextP: Particle[] = [];
        for (const p of particlesRef.current) {
          p.life += dt;
          if (p.life >= p.maxLife) continue;
          p.vy += p.gravity * dt;
          p.x += p.vx * dt;
          p.y += p.vy * dt;
          const alpha = Math.max(0, 1 - p.life / p.maxLife);
          batch.push(p.x, p.y, p.size * dpr * (0.6 + 0.4 * alpha), p.rgb[0], p.rgb[1], p.rgb[2], alpha);
          nextP.push(p);
        }
        particlesRef.current = nextP;

        const nextO: FlyingOrb[] = [];
        for (const o of orbsRef.current) {
          o.t += dt / o.duration;
          if (o.t >= 1) {
            o.onArrive?.();
            continue;
          }
          const e = o.t < 0.5 ? 2 * o.t * o.t : 1 - Math.pow(-2 * o.t + 2, 2) / 2;
          const arc = -Math.sin(o.t * Math.PI) * 60;
          const ox = o.x0 + (o.x1 - o.x0) * e;
          const oy = o.y0 + (o.y1 - o.y0) * e + arc;
          batch.push(ox, oy, 22 * dpr, o.rgb[0], o.rgb[1], o.rgb[2], 0.95);
          batch.push(ox, oy, 36 * dpr, o.rgb[0], o.rgb[1], o.rgb[2], 0.35);
          nextO.push(o);
        }
        orbsRef.current = nextO;

        batch.flush(window.innerWidth, window.innerHeight);
        rafId = requestAnimationFrame(frame);
      };

      rafId = requestAnimationFrame(frame);
      return () => {
        cancelAnimationFrame(rafId);
        window.removeEventListener('resize', resize);
        batch.dispose();
      };
    }, []);

    return <canvas ref={canvasRef} className="particle-canvas" aria-hidden="true" />;
  }
);

ParticleCanvas.displayName = 'ParticleCanvas';
