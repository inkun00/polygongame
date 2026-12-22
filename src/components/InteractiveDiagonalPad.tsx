import React, { useEffect, useRef, useState } from 'react';
import { sound } from '../game/audio';

export interface ScratchPolygonSpec {
  id: string;
  label: string;
  sides: number;
  stroke?: string;
}

interface InteractiveDiagonalPadProps {
  polygons: ScratchPolygonSpec[];
  showSum?: boolean;
}

function getPolyVertices(sides: number, cx: number, cy: number, r: number): Array<{ x: number; y: number }> {
  const rotDeg = sides === 4 ? -45 : -90;
  const verts: Array<{ x: number; y: number }> = [];
  for (let i = 0; i < sides; i++) {
    const a = ((rotDeg + (360 / sides) * i) * Math.PI) / 180;
    verts.push({ x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r });
  }
  return verts;
}

function isAdjacent(a: number, b: number, sides: number): boolean {
  const diff = Math.abs(a - b);
  return diff === 1 || diff === sides - 1;
}

function edgeKey(a: number, b: number): string {
  return a < b ? `${a}-${b}` : `${b}-${a}`;
}

/**
 * Hands-on interactive diagonal drawing scratchpad!
 * Students click or drag between non-adjacent vertices to draw diagonals directly
 * and count them live (supports 1 polygon or multiple polygons summed together).
 */
export const InteractiveDiagonalPad: React.FC<InteractiveDiagonalPadProps> = ({ polygons, showSum = false }) => {
  const [edgesMap, setEdgesMap] = useState<Record<string, string[]>>({});
  const [selected, setSelected] = useState<{ polyId: string; idx: number } | null>(null);
  const [dragPt, setDragPt] = useState<{ polyId: string; x: number; y: number } | null>(null);
  const [note, setNote] = useState<string>('꼭짓점 두 개를 이어 대각선을 직접 그어 보세요!');
  const svgRefs = useRef<Record<string, SVGSVGElement | null>>({});

  // Reset drawings when the polygon set changes
  const sig = polygons.map((p) => `${p.id}:${p.sides}`).join('|');
  useEffect(() => {
    setEdgesMap({});
    setSelected(null);
    setDragPt(null);
    setNote('꼭짓점 두 개를 이어 대각선을 직접 그어 보세요!');
  }, [sig]);

  const tryConnect = (poly: ScratchPolygonSpec, fromIdx: number, toIdx: number) => {
    if (fromIdx === toIdx) return;
    if (isAdjacent(fromIdx, toIdx, poly.sides)) {
      sound.playError();
      setNote('이웃한 꼭짓점은 변이에요! 건너뛴 꼭짓점을 이어 보세요.');
      return;
    }
    const key = edgeKey(fromIdx, toIdx);
    const cur = edgesMap[poly.id] ?? [];
    if (cur.includes(key)) {
      sound.playClick();
      setNote('이미 그은 대각선이에요!');
      return;
    }
    sound.playSnap();
    const next = [...cur, key];
    setEdgesMap((prev) => ({ ...prev, [poly.id]: next }));
    const maxDiag = Math.max(0, (poly.sides * (poly.sides - 3)) / 2);
    if (next.length >= maxDiag && maxDiag > 0) {
      sound.playLaser();
      setNote(`✨ ${poly.label} 대각선 ${maxDiag}개 모두 완성!`);
    } else {
      setNote(`${poly.label} 대각선 ${next.length}개 그음!`);
    }
  };

  const totalDrawn = polygons.reduce((acc, p) => acc + (edgesMap[p.id]?.length ?? 0), 0);

  return (
    <div className="diag-scratchpad">
      <div className={`diag-scratch-grid ${polygons.length > 1 ? 'is-multi' : ''}`}>
        {polygons.map((poly) => {
          const vb = polygons.length > 1 ? 124 : 188;
          const cx = vb / 2;
          const cy = vb / 2;
          const rad = polygons.length > 1 ? 42 : 68;
          const verts = getPolyVertices(poly.sides, cx, cy, rad);
          const edges = edgesMap[poly.id] ?? [];
          const stroke = poly.stroke ?? '#38bdf8';

          const toSvgPt = (e: React.PointerEvent<SVGSVGElement>) => {
            const el = svgRefs.current[poly.id];
            if (!el) return null;
            const rect = el.getBoundingClientRect();
            return {
              x: ((e.clientX - rect.left) / rect.width) * vb,
              y: ((e.clientY - rect.top) / rect.height) * vb,
            };
          };

          return (
            <div key={poly.id} className="diag-scratch-cell">
              <svg
                ref={(el) => { svgRefs.current[poly.id] = el; }}
                viewBox={`0 0 ${vb} ${vb}`}
                className="diag-scratch-svg"
                onPointerMove={(e) => {
                  if (selected?.polyId !== poly.id) return;
                  const pt = toSvgPt(e);
                  if (pt) setDragPt({ polyId: poly.id, x: pt.x, y: pt.y });
                }}
                onPointerUp={(e) => {
                  if (selected?.polyId !== poly.id) return;
                  const pt = toSvgPt(e);
                  if (pt) {
                    for (let i = 0; i < verts.length; i++) {
                      if (i === selected.idx) continue;
                      if (Math.hypot(pt.x - verts[i].x, pt.y - verts[i].y) <= 18) {
                        tryConnect(poly, selected.idx, i);
                        setSelected(null);
                        setDragPt(null);
                        return;
                      }
                    }
                  }
                  setDragPt(null);
                }}
              >
                <polygon
                  points={verts.map((v) => `${v.x.toFixed(1)},${v.y.toFixed(1)}`).join(' ')}
                  fill="rgba(15, 23, 42, 0.85)"
                  stroke={stroke}
                  strokeWidth="3"
                  strokeLinejoin="round"
                />

                {/* Drawn diagonals */}
                {edges.map((k) => {
                  const [a, b] = k.split('-').map(Number);
                  return (
                    <line
                      key={k}
                      x1={verts[a].x}
                      y1={verts[a].y}
                      x2={verts[b].x}
                      y2={verts[b].y}
                      stroke="#fde047"
                      strokeWidth="3"
                      strokeLinecap="round"
                    />
                  );
                })}

                {/* Live preview drag line */}
                {selected?.polyId === poly.id && dragPt?.polyId === poly.id && (
                  <line
                    x1={verts[selected.idx].x}
                    y1={verts[selected.idx].y}
                    x2={dragPt.x}
                    y2={dragPt.y}
                    stroke="#38bdf8"
                    strokeWidth="2.5"
                    strokeDasharray="5 4"
                    strokeLinecap="round"
                  />
                )}

                {/* Clickable / draggable vertices */}
                {verts.map((v, idx) => {
                  const isSel = selected?.polyId === poly.id && selected.idx === idx;
                  return (
                    <g
                      key={idx}
                      style={{ cursor: 'pointer' }}
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        if (!selected || selected.polyId !== poly.id) {
                          sound.playClick();
                          setSelected({ polyId: poly.id, idx });
                        } else if (selected.idx === idx) {
                          setSelected(null);
                          setDragPt(null);
                        } else {
                          tryConnect(poly, selected.idx, idx);
                          setSelected(null);
                          setDragPt(null);
                        }
                      }}
                    >
                      <circle cx={v.x} cy={v.y} r={polygons.length > 1 ? 11 : 14} fill="transparent" />
                      <circle
                        cx={v.x}
                        cy={v.y}
                        r={isSel ? 7.5 : 5.5}
                        fill={isSel ? '#38bdf8' : '#fef08a'}
                        stroke="#0f172a"
                        strokeWidth="2"
                      />
                    </g>
                  );
                })}
              </svg>
              <div className="diag-scratch-label">
                {poly.label}: <strong>{edges.length}개</strong>
              </div>
            </div>
          );
        })}
      </div>

      {showSum && polygons.length > 1 && (
        <div className="diag-scratch-sum">
          합계: {polygons.map((p) => `${edgesMap[p.id]?.length ?? 0}`).join(' + ')} = <strong>{totalDrawn}개</strong>
        </div>
      )}

      <div className="diag-scratch-footer">
        <span className="diag-scratch-note">{note}</span>
        <button
          type="button"
          className="diag-scratch-reset"
          onClick={() => {
            sound.playClick();
            setEdgesMap({});
            setSelected(null);
            setDragPt(null);
            setNote('선분을 지웠어요. 다시 그어 보세요!');
          }}
        >
          지우기
        </button>
      </div>
    </div>
  );
};
