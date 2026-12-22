import React from 'react';
import { InteractiveDiagonalPad } from './InteractiveDiagonalPad';

interface SealDiagramPopupProps {
  stageId: string;
  badge: string;
  prompt: string;
  caption?: string;
}

function regularPolyPoints(cx: number, cy: number, r: number, sides: number, rotDeg = -90): Array<[number, number]> {
  const pts: Array<[number, number]> = [];
  for (let i = 0; i < sides; i++) {
    const a = ((rotDeg + (360 / sides) * i) * Math.PI) / 180;
    pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
  }
  return pts;
}

function toPointsStr(pts: Array<[number, number]>): string {
  return pts.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
}

const DIAGRAM_IDS = new Set([
  'f-b9',
  'f-s9',
  'f-b10',
  'f-b15',
  'f-b16',
  'f-s11',
  'f-s19',
  'f-g1-10',
  'f-g1-12',
  'f-g1-15',
  'f-g2-10',
  'f-g2-16',
  'f-g3-9',
  'f-g3-20',
]);

export const hasSealDiagram = (stageId: string): boolean => DIAGRAM_IDS.has(stageId);

/**
 * Floating textbook-style SVG diagram popup rendered outside the left edge
 * of the centered game shell for visual polygon problems.
 */
export const SealDiagramPopup: React.FC<SealDiagramPopupProps> = ({ stageId, badge, prompt, caption }) => {
  let title = hasSealDiagram(stageId) ? '참고 그림' : '봉인 문제';
  let body: React.ReactNode = null;

  if (stageId === 'f-b9') {
    title = '정육각형';
    const pts = regularPolyPoints(105, 92, 62, 6, -90);
    body = (
      <svg viewBox="0 0 210 184" className="diagram-svg" aria-label="한 변이 6cm인 정육각형">
        <polygon points={toPointsStr(pts)} fill="#1e293b" stroke="#facc15" strokeWidth="3.5" strokeLinejoin="round" />
        {/* Highlighted known side */}
        <line x1={pts[0][0]} y1={pts[0][1]} x2={pts[1][0]} y2={pts[1][1]} stroke="#38bdf8" strokeWidth="5" strokeLinecap="round" />
        {/* Question side */}
        <line x1={pts[3][0]} y1={pts[3][1]} x2={pts[4][0]} y2={pts[4][1]} stroke="#fb7185" strokeWidth="5" strokeLinecap="round" strokeDasharray="6 4" />
        {pts.map(([x, y], i) => (
          <circle key={i} cx={x} cy={y} r="4" fill="#fef08a" stroke="#713f12" strokeWidth="1.5" />
        ))}
        <text x="160" y="42" fill="#7dd3fc" fontSize="14" fontWeight="800" textAnchor="middle">6 cm</text>
        <text x="49" y="148" fill="#fda4af" fontSize="15" fontWeight="800" textAnchor="middle">? cm</text>
        <text x="105" y="97" fill="#cbd5e1" fontSize="12" fontWeight="700" textAnchor="middle">변이 6개</text>
      </svg>
    );
  } else if (stageId === 'f-s9') {
    title = '정팔각형';
    const pts = regularPolyPoints(105, 92, 62, 8, -90 + 22.5);
    body = (
      <svg viewBox="0 0 210 184" className="diagram-svg" aria-label="한 변이 5cm인 정팔각형">
        <polygon points={toPointsStr(pts)} fill="#1e293b" stroke="#facc15" strokeWidth="3.5" strokeLinejoin="round" />
        <line x1={pts[7][0]} y1={pts[7][1]} x2={pts[0][0]} y2={pts[0][1]} stroke="#38bdf8" strokeWidth="5" strokeLinecap="round" />
        <line x1={pts[3][0]} y1={pts[3][1]} x2={pts[4][0]} y2={pts[4][1]} stroke="#fb7185" strokeWidth="5" strokeLinecap="round" strokeDasharray="6 4" />
        {pts.map(([x, y], i) => (
          <circle key={i} cx={x} cy={y} r="3.6" fill="#fef08a" stroke="#713f12" strokeWidth="1.4" />
        ))}
        <text x="105" y="21" fill="#7dd3fc" fontSize="14" fontWeight="800" textAnchor="middle">5 cm</text>
        <text x="105" y="172" fill="#fda4af" fontSize="15" fontWeight="800" textAnchor="middle">? cm</text>
        <text x="105" y="97" fill="#cbd5e1" fontSize="12" fontWeight="700" textAnchor="middle">변이 8개</text>
      </svg>
    );
  } else if (stageId === 'f-b10') {
    title = '정팔각형 둘레';
    const pts = regularPolyPoints(105, 92, 62, 8, -90 + 22.5);
    body = (
      <svg viewBox="0 0 210 184" className="diagram-svg" aria-label="한 변이 9cm인 정팔각형 둘레">
        <polygon points={toPointsStr(pts)} fill="#1e293b" stroke="#facc15" strokeWidth="3.5" strokeLinejoin="round" strokeDasharray="7 4" />
        <line x1={pts[7][0]} y1={pts[7][1]} x2={pts[0][0]} y2={pts[0][1]} stroke="#38bdf8" strokeWidth="5.5" strokeLinecap="round" />
        {pts.map(([x, y], i) => (
          <circle key={i} cx={x} cy={y} r="3.6" fill="#fef08a" stroke="#713f12" strokeWidth="1.4" />
        ))}
        <text x="105" y="21" fill="#7dd3fc" fontSize="14" fontWeight="800" textAnchor="middle">9 cm</text>
        <text x="105" y="88" fill="#fef08a" fontSize="13" fontWeight="800" textAnchor="middle">모든 변의 합</text>
        <text x="105" y="106" fill="#fda4af" fontSize="14" fontWeight="800" textAnchor="middle">= ? cm</text>
      </svg>
    );
  } else if (stageId === 'f-b15') {
    title = '대각선 그어 더하기';
    body = (
      <InteractiveDiagonalPad
        showSum
        defaultNote="대각선을 그어 보거나, 바로 숫자만 입력해도 정답!"
        polygons={[
          { id: 'f-b15-quad', label: '사각형', sides: 4, stroke: '#60a5fa' },
          { id: 'f-b15-pent', label: '오각형', sides: 5, stroke: '#a78bfa' },
        ]}
      />
    );
  } else if (stageId === 'f-s11') {
    title = '대각선 그어보기';
    body = (
      <InteractiveDiagonalPad
        defaultNote="꼭짓점 두 개를 이어 선을 그어 보고, 용어를 블록에서 고르세요!"
        polygons={[{ id: 'f-s11-pent', label: '오각형', sides: 5, stroke: '#38bdf8' }]}
      />
    );
  } else if (stageId === 'f-b16') {
    title = '대각선이 아닌 선 찾기';
    // Pentagon vertices (0: top, 1: upper-right, 2: lower-right, 3: lower-left, 4: upper-left)
    const p = regularPolyPoints(105, 96, 68, 5, -90);
    // Midpoints for invalid line ㄴ
    const midRight: [number, number] = [(p[1][0] + p[2][0]) / 2, (p[1][1] + p[2][1]) / 2];
    const midLeft: [number, number] = [(p[3][0] + p[4][0]) / 2, (p[3][1] + p[4][1]) / 2];

    // ALL 4 candidate lines use the exact same neutral yellow color so no color telegraphing!
    body = (
      <svg viewBox="0 0 210 190" className="diagram-svg" aria-label="오각형 안의 선분 ㄱ, ㄴ, ㄷ, ㄹ">
        <polygon points={toPointsStr(p)} fill="#1e293b" stroke="#94a3b8" strokeWidth="3" strokeLinejoin="round" />

        {/* ㄱ: Outer side p[0]-p[1] (NOT a diagonal!) */}
        <line x1={p[0][0]} y1={p[0][1]} x2={p[1][0]} y2={p[1][1]} stroke="#fde047" strokeWidth="4" strokeLinecap="round" />
        <g transform={`translate(${(p[0][0] + p[1][0]) / 2 + 13}, ${(p[0][1] + p[1][1]) / 2 - 6})`}>
          <circle r="11" fill="#0f172a" stroke="#fde047" strokeWidth="2" />
          <text y="4.5" fill="#fef08a" fontSize="13" fontWeight="900" textAnchor="middle">ㄱ</text>
        </g>

        {/* ㄴ: Midpoint to midpoint (NOT a diagonal!) */}
        <line x1={midLeft[0]} y1={midLeft[1]} x2={midRight[0]} y2={midRight[1]} stroke="#fde047" strokeWidth="4" strokeLinecap="round" />
        <circle cx={midLeft[0]} cy={midLeft[1]} r="3.5" fill="#f8fafc" stroke="#0f172a" strokeWidth="1.2" />
        <circle cx={midRight[0]} cy={midRight[1]} r="3.5" fill="#f8fafc" stroke="#0f172a" strokeWidth="1.2" />
        <g transform={`translate(${midRight[0] - 24}, ${midRight[1] - 13})`}>
          <circle r="11" fill="#0f172a" stroke="#fde047" strokeWidth="2" />
          <text y="4.5" fill="#fef08a" fontSize="13" fontWeight="900" textAnchor="middle">ㄴ</text>
        </g>

        {/* ㄷ: Valid diagonal p[0]-p[3] */}
        <line x1={p[0][0]} y1={p[0][1]} x2={p[3][0]} y2={p[3][1]} stroke="#fde047" strokeWidth="3.5" strokeLinecap="round" />
        <g transform={`translate(${(p[0][0] + p[3][0]) / 2 - 8}, ${(p[0][1] + p[3][1]) / 2 - 10})`}>
          <circle r="11" fill="#0f172a" stroke="#fde047" strokeWidth="2" />
          <text y="4.5" fill="#fef08a" fontSize="13" fontWeight="900" textAnchor="middle">ㄷ</text>
        </g>

        {/* ㄹ: Valid diagonal p[4]-p[2] */}
        <line x1={p[4][0]} y1={p[4][1]} x2={p[2][0]} y2={p[2][1]} stroke="#fde047" strokeWidth="3.5" strokeLinecap="round" />
        <g transform={`translate(${(p[4][0] + p[2][0]) / 2 + 24}, ${(p[4][1] + p[2][1]) / 2 + 22})`}>
          <circle r="11" fill="#0f172a" stroke="#fde047" strokeWidth="2" />
          <text y="4.5" fill="#fef08a" fontSize="13" fontWeight="900" textAnchor="middle">ㄹ</text>
        </g>

        {/* Vertices on top */}
        {p.map(([x, y], i) => (
          <circle key={i} cx={x} cy={y} r="4.2" fill="#f8fafc" stroke="#0f172a" strokeWidth="1.5" />
        ))}
      </svg>
    );
  } else if (stageId === 'f-g1-10') {
    title = '둘레 24cm 정다각형';
    const pts = regularPolyPoints(105, 92, 60, 8, -90 + 22.5);
    body = (
      <svg viewBox="0 0 210 184" className="diagram-svg" aria-label="한 변이 3cm이고 둘레가 24cm인 정다각형">
        <polygon points={toPointsStr(pts)} fill="#1e293b" stroke="#facc15" strokeWidth="3.2" strokeLinejoin="round" />
        <line x1={pts[7][0]} y1={pts[7][1]} x2={pts[0][0]} y2={pts[0][1]} stroke="#38bdf8" strokeWidth="5" strokeLinecap="round" />
        <text x="105" y="21" fill="#7dd3fc" fontSize="14" fontWeight="800" textAnchor="middle">한 변 3 cm</text>
        <text x="105" y="90" fill="#fef08a" fontSize="13" fontWeight="800" textAnchor="middle">모든 변의 합</text>
        <text x="105" y="109" fill="#fda4af" fontSize="15" fontWeight="900" textAnchor="middle">24 cm (변 ?개)</text>
      </svg>
    );
  } else if (stageId === 'f-g1-12') {
    title = '한 꼭짓점 대각선';
    body = (
      <InteractiveDiagonalPad
        singleVertexMode
        defaultNote="한 꼭짓점에서 대각선을 그어 보거나, 바로 숫자만 입력해도 정답!"
        polygons={[{ id: 'f-g1-12-hex', label: '육각형 (한 꼭짓점)', sides: 6, stroke: '#38bdf8' }]}
      />
    );
  } else if (stageId === 'f-g2-16') {
    title = '육각형 − 사각형 대각선';
    body = (
      <InteractiveDiagonalPad
        defaultNote="대각선을 그어 차이를 구하거나, 바로 숫자만 입력해도 정답!"
        polygons={[
          { id: 'f-g2-16-hex', label: '육각형', sides: 6, stroke: '#c084fc' },
          { id: 'f-g2-16-quad', label: '사각형', sides: 4, stroke: '#60a5fa' },
        ]}
      />
    );
  } else if (stageId === 'f-g1-15') {
    title = '사각형의 두 대각선';
    body = (
      <svg viewBox="0 0 210 184" className="diagram-svg" aria-label="두 대각선의 길이가 같고 수직으로 만나는 사각형">
        <rect x="47" y="34" width="116" height="116" fill="#1e293b" stroke="#facc15" strokeWidth="3.5" rx="3" />
        <line x1="47" y1="34" x2="163" y2="150" stroke="#38bdf8" strokeWidth="3.5" strokeLinecap="round" />
        <line x1="163" y1="34" x2="47" y2="150" stroke="#38bdf8" strokeWidth="3.5" strokeLinecap="round" />
        {/* Right-angle marker at center */}
        <path d="M105 82 L115 92 L105 102" fill="none" stroke="#fb7185" strokeWidth="2.8" />
        <text x="105" y="22" fill="#7dd3fc" fontSize="12.5" fontWeight="800" textAnchor="middle">두 대각선 길이 같음</text>
        <text x="105" y="170" fill="#fda4af" fontSize="12.5" fontWeight="800" textAnchor="middle">서로 수직(90°)으로 만남!</text>
      </svg>
    );
  } else if (stageId === 'f-g2-10') {
    title = '정오각형 한 각의 크기';
    const pts = regularPolyPoints(105, 96, 60, 5, -90);
    body = (
      <svg viewBox="0 0 210 184" className="diagram-svg" aria-label="정오각형의 한 각의 크기">
        <polygon points={toPointsStr(pts)} fill="#1e293b" stroke="#a78bfa" strokeWidth="3.4" strokeLinejoin="round" />
        <path d={`M ${pts[0][0] - 12} ${pts[0][1] + 10} Q ${pts[0][0]} ${pts[0][1] + 20} ${pts[0][0] + 12} ${pts[0][1] + 10}`} fill="none" stroke="#fb7185" strokeWidth="3.2" />
        <text x="105" y="68" fill="#fda4af" fontSize="14" fontWeight="900" textAnchor="middle">㉠ = ?°</text>
        <text x="105" y="106" fill="#fef08a" fontSize="12.5" fontWeight="800" textAnchor="middle">5개 각의 합 = 540°</text>
        <text x="105" y="125" fill="#cbd5e1" fontSize="11.5" fontWeight="700" textAnchor="middle">540° ÷ 5 = ?</text>
      </svg>
    );
  } else if (stageId === 'f-g3-9') {
    title = '정육각형 한 각의 크기';
    const pts = regularPolyPoints(105, 94, 60, 6, -90);
    body = (
      <svg viewBox="0 0 210 184" className="diagram-svg" aria-label="정육각형의 한 각의 크기">
        <polygon points={toPointsStr(pts)} fill="#1e293b" stroke="#4ade80" strokeWidth="3.4" strokeLinejoin="round" />
        <path d={`M ${pts[0][0] - 13} ${pts[0][1] + 9} Q ${pts[0][0]} ${pts[0][1] + 20} ${pts[0][0] + 13} ${pts[0][1] + 9}`} fill="none" stroke="#fb7185" strokeWidth="3.2" />
        <text x="105" y="68" fill="#fda4af" fontSize="14" fontWeight="900" textAnchor="middle">한 각 = ?°</text>
        <text x="105" y="102" fill="#fef08a" fontSize="12.5" fontWeight="800" textAnchor="middle">6개 각의 합 = 720°</text>
        <text x="105" y="121" fill="#cbd5e1" fontSize="11.5" fontWeight="700" textAnchor="middle">720° ÷ 6 = ?</text>
      </svg>
    );
  } else if (stageId === 'f-g3-20') {
    title = '정삼각형 조각 채우기';
    body = (
      <svg viewBox="0 0 210 184" className="diagram-svg" aria-label="한 변 2cm 정삼각형으로 한 변 6cm 정삼각형 채우기">
        <polygon points="105,24 33,150 177,150" fill="#1e293b" stroke="#4ade80" strokeWidth="3.4" strokeLinejoin="round" />
        {/* 3x3 triangular subdivision grid */}
        <line x1="81" y1="66" x2="129" y2="66" stroke="#38bdf8" strokeWidth="2" strokeDasharray="4 3" />
        <line x1="57" y1="108" x2="153" y2="108" stroke="#38bdf8" strokeWidth="2" strokeDasharray="4 3" />
        <line x1="81" y1="66" x2="129" y2="150" stroke="#38bdf8" strokeWidth="2" strokeDasharray="4 3" />
        <line x1="129" y1="66" x2="81" y2="150" stroke="#38bdf8" strokeWidth="2" strokeDasharray="4 3" />
        <line x1="57" y1="108" x2="81" y2="150" stroke="#38bdf8" strokeWidth="2" strokeDasharray="4 3" />
        <line x1="153" y1="108" x2="129" y2="150" stroke="#38bdf8" strokeWidth="2" strokeDasharray="4 3" />
        <text x="105" y="170" fill="#fef08a" fontSize="12.5" fontWeight="800" textAnchor="middle">한 변 2cm 조각 → 큰 변 6cm (몇 개?)</text>
      </svg>
    );
  } else if (stageId === 'f-s19') {
    title = '60cm 철사 나누기';
    const p1 = regularPolyPoints(56, 120, 36, 5, -90);
    const p2 = regularPolyPoints(154, 120, 36, 5, -90);
    body = (
      <svg viewBox="0 0 210 184" className="diagram-svg" aria-label="60cm 철사로 만든 정오각형 2개">
        {/* Straight wire bar at top */}
        <line x1="20" y1="34" x2="190" y2="34" stroke="#94a3b8" strokeWidth="7" strokeLinecap="round" />
        <line x1="20" y1="34" x2="190" y2="34" stroke="#e2e8f0" strokeWidth="2.5" strokeLinecap="round" />
        <text x="105" y="21" fill="#fde047" fontSize="14" fontWeight="800" textAnchor="middle">철사 60 cm</text>

        {/* Split arrows */}
        <path d="M84 44 L60 72" stroke="#38bdf8" strokeWidth="2.5" strokeDasharray="4 3" fill="none" />
        <path d="M126 44 L150 72" stroke="#38bdf8" strokeWidth="2.5" strokeDasharray="4 3" fill="none" />
        <text x="105" y="64" fill="#7dd3fc" fontSize="11" fontWeight="700" textAnchor="middle">똑같이 2개</text>

        <polygon points={toPointsStr(p1)} fill="#1e293b" stroke="#facc15" strokeWidth="3" strokeLinejoin="round" />
        <polygon points={toPointsStr(p2)} fill="#1e293b" stroke="#facc15" strokeWidth="3" strokeLinejoin="round" />
        <line x1={p1[2][0]} y1={p1[2][1]} x2={p1[3][0]} y2={p1[3][1]} stroke="#fb7185" strokeWidth="4.5" strokeLinecap="round" />
        <text x="56" y="170" fill="#fda4af" fontSize="13" fontWeight="800" textAnchor="middle">한 변 ? cm</text>
        <text x="154" y="170" fill="#cbd5e1" fontSize="12" fontWeight="700" textAnchor="middle">정오각형</text>
      </svg>
    );
  }

  return (
    <aside className="fire-diagram-popup" role="dialog" aria-label={`${badge} ${title}`}>
      <div className="fire-diagram-header">
        <span className="fire-diagram-badge">{badge}</span>
        <span className="fire-diagram-title">{title}</span>
      </div>
      <div className="fire-left-prompt">{prompt}</div>
      {body && <div className="fire-diagram-body">{body}</div>}
      {caption && <div className="fire-diagram-caption">{caption}</div>}
    </aside>
  );
};
