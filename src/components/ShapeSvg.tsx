import React from 'react';
import type { BlockType, ShapeItem } from '../game/types';

export function regularPolygonPoints(
  sides: number,
  cx: number,
  cy: number,
  r: number,
  startAngleDeg = -90
): string {
  return Array.from({ length: sides }, (_, i) => {
    const a = ((startAngleDeg + (360 / sides) * i) * Math.PI) / 180;
    return `${(cx + r * Math.cos(a)).toFixed(1)},${(cy + r * Math.sin(a)).toFixed(1)}`;
  }).join(' ');
}

export function regularPolygonVertices(
  sides: number,
  cx: number,
  cy: number,
  r: number,
  startAngleDeg = -90
): Array<{ x: number; y: number }> {
  return Array.from({ length: sides }, (_, i) => {
    const a = ((startAngleDeg + (360 / sides) * i) * Math.PI) / 180;
    return {
      x: cx + r * Math.cos(a),
      y: cy + r * Math.sin(a),
    };
  });
}

export const ShapeSvg: React.FC<{
  type: ShapeItem['svgType'];
  fill: string;
  stroke?: string;
  size?: number;
}> = ({ type, fill, stroke = '#1e293b', size = 64 }) => {
  let content: React.ReactNode = null;

  switch (type) {
    case 'rect':
      content = <rect x="14" y="26" width="72" height="48" rx="1" fill={fill} stroke={stroke} strokeWidth="4" />;
      break;
    case 'heart':
      content = (
        <path
          d="M50 84 C20 62, 12 42, 22 26 C30 14, 44 18, 50 30 C56 18, 70 14, 78 26 C88 42, 80 62, 50 84 Z"
          fill={fill}
          stroke={stroke}
          strokeWidth="4"
          strokeLinejoin="round"
        />
      );
      break;
    case 'curved-rect':
      content = (
        <path
          d="M22 24 H76 Q58 50 76 76 H22 Q6 50 22 24 Z"
          fill={fill}
          stroke={stroke}
          strokeWidth="4"
          strokeLinejoin="round"
        />
      );
      break;
    case 'd-shape':
      content = (
        <path
          d="M20 22 H54 A28 28 0 0 1 54 78 H20 Z"
          fill={fill}
          stroke={stroke}
          strokeWidth="4"
          strokeLinejoin="round"
        />
      );
      break;
    case 'oval':
      content = <ellipse cx="50" cy="50" rx="36" ry="26" fill={fill} stroke={stroke} strokeWidth="4" />;
      break;
    case 'triangle':
      content = <polygon points="18,78 82,78 36,20" fill={fill} stroke={stroke} strokeWidth="4" strokeLinejoin="round" />;
      break;
    case 'regular-tri':
      content = <polygon points={regularPolygonPoints(3, 50, 58, 36)} fill={fill} stroke={stroke} strokeWidth="4" strokeLinejoin="round" />;
      break;
    case 'trapezoid':
      content = <polygon points="24,26 72,26 86,74 14,74" fill={fill} stroke={stroke} strokeWidth="4" strokeLinejoin="round" />;
      break;
    case 'pentagon':
    case 'regular-pent':
      content = <polygon points={regularPolygonPoints(5, 50, 52, 36)} fill={fill} stroke={stroke} strokeWidth="4" strokeLinejoin="round" />;
      break;
    case 'hexagon':
    case 'regular-hex':
      content = <polygon points={regularPolygonPoints(6, 50, 50, 36, 0)} fill={fill} stroke={stroke} strokeWidth="4" strokeLinejoin="round" />;
      break;
    case 'regular-hept':
      content = <polygon points={regularPolygonPoints(7, 50, 52, 36)} fill={fill} stroke={stroke} strokeWidth="4" strokeLinejoin="round" />;
      break;
    case 'regular-oct':
      content = <polygon points={regularPolygonPoints(8, 50, 50, 36, 22.5)} fill={fill} stroke={stroke} strokeWidth="4" strokeLinejoin="round" />;
      break;
    case 'irregular-pent':
      content = <polygon points="20,34 52,18 84,52 60,82 22,72" fill={fill} stroke={stroke} strokeWidth="4" strokeLinejoin="round" />;
      break;
    case 'irregular-hex':
      content = <polygon points="14,50 38,20 76,22 86,48 72,78 30,82" fill={fill} stroke={stroke} strokeWidth="4" strokeLinejoin="round" />;
      break;
    case 'irregular-quad':
      content = <polygon points="18,24 78,34 86,78 24,72" fill={fill} stroke={stroke} strokeWidth="4" strokeLinejoin="round" />;
      break;
  }

  return (
    <svg width={size} height={size} viewBox="0 0 100 100" aria-hidden="true">
      {content}
    </svg>
  );
};

/** Exact unit-side (s=36) pattern block geometry centered at (0, 0) in SVG units */
export function patternBlockPoints(type: BlockType, scale = 1): string {
  const s = 36 * scale;
  const h = (s * Math.sqrt(3)) / 2;
  switch (type) {
    case 'hex':
      return regularPolygonPoints(6, 0, 0, s, 0);
    case 'trapezoid':
      // Top width s, bottom width 2s, height h
      return `${(-s / 2).toFixed(2)},${(-h / 2).toFixed(2)} ${(s / 2).toFixed(2)},${(-h / 2).toFixed(2)} ${s.toFixed(2)},${(h / 2).toFixed(2)} ${(-s).toFixed(2)},${(h / 2).toFixed(2)}`;
    case 'parallelogram':
      // Side s, horizontal s, 60-degree slant (dx = -s/2), height h
      return `${(-s / 4).toFixed(2)},${(-h / 2).toFixed(2)} ${((3 * s) / 4).toFixed(2)},${(-h / 2).toFixed(2)} ${(s / 4).toFixed(2)},${(h / 2).toFixed(2)} ${((-3 * s) / 4).toFixed(2)},${(h / 2).toFixed(2)}`;
    case 'triangle':
      // Equilateral side s, height h (bbox centered vertically at 0)
      return `0,${(-h / 2).toFixed(2)} ${(s / 2).toFixed(2)},${(h / 2).toFixed(2)} ${(-s / 2).toFixed(2)},${(h / 2).toFixed(2)}`;
  }
}
