import React, { useMemo, useRef, useState } from 'react';
import { sound } from '../../game/audio';
import type { DiagonalLaserPuzzle as DiagonalLaserData } from '../../game/types';
import { regularPolygonPoints, regularPolygonVertices } from '../ShapeSvg';

interface Props {
  puzzle: DiagonalLaserData;
  onSuccess: (originEl?: HTMLElement | null) => void;
  onMistake: (reason: string) => void;
  onMiniProgress?: (amount: number) => void;
}

function edgeKey(a: number, b: number) {
  return a < b ? `${a}-${b}` : `${b}-${a}`;
}

export const DiagonalLaserPuzzle: React.FC<Props> = ({
  puzzle,
  onSuccess,
  onMistake,
  onMiniProgress,
}) => {
  const [selectedVertex, setSelectedVertex] = useState<number | null>(null);
  const [dragPos, setDragPos] = useState<{ x: number; y: number } | null>(null);
  const [drawnEdges, setDrawnEdges] = useState<string[]>([]);
  const [badFlash, setBadFlash] = useState<string | null>(null);
  const [orderPicked, setOrderPicked] = useState<string[]>([]);
  const svgRef = useRef<SVGSVGElement | null>(null);

  const sides = puzzle.sides ?? 5;
  const vertices = useMemo(() => regularPolygonVertices(sides, 130, 108, 76), [sides]);

  if (puzzle.subType === 'order-by-diagonals') {
    const items = puzzle.orderItems ?? [];
    const expectedOrder = [...items].sort((a, b) => b.diagonals - a.diagonals).map((i) => i.id);

    const handlePick = (id: string, e: React.MouseEvent<HTMLButtonElement>) => {
      if (orderPicked.includes(id)) return;
      const expectedNext = expectedOrder[orderPicked.length];
      if (id === expectedNext) {
        sound.playLaser();
        const next = [...orderPicked, id];
        setOrderPicked(next);
        onMiniProgress?.(5);
        if (next.length === expectedOrder.length) {
          onSuccess(e.currentTarget);
        }
      } else {
        sound.playError();
        setBadFlash(id);
        onMistake('대각선 수가 가장 많은 도형부터 차례대로 눌러 보세요!');
        setTimeout(() => setBadFlash(null), 400);
      }
    };

    return (
      <div className="puzzle-inner">
        <div className="order-slots">
          {[0, 1, 2].map((rank) => {
            const picked = items.find((i) => i.id === orderPicked[rank]);
            return (
              <div key={rank} className={`order-slot ${picked ? 'is-filled' : ''}`}>
                <span className="order-rank">{rank + 1}등</span>
                <strong>{picked ? `${picked.label} (${picked.diagonals}개)` : '?'}</strong>
              </div>
            );
          })}
        </div>
        <div className="shape-grid shape-grid--3">
          {items.map((item) => {
            const done = orderPicked.includes(item.id);
            return (
              <button
                key={item.id}
                type="button"
                className={`shape-card ${done ? 'is-picked' : ''} ${badFlash === item.id ? 'is-wrong' : ''}`}
                onClick={(e) => handlePick(item.id, e)}
                disabled={done}
              >
                <span className="shape-badge">{item.label}</span>
                <svg width="72" height="72" viewBox="0 0 100 100">
                  <polygon
                    points={regularPolygonPoints(item.sides, 50, 50, 36)}
                    fill={item.color}
                    stroke="#0f172a"
                    strokeWidth="4"
                    strokeLinejoin="round"
                  />
                </svg>
                <span className="shape-sub">{item.name}</span>
              </button>
            );
          })}
        </div>
      </div>
    );
  }

  const targetCount = puzzle.targetDiagonals ?? (sides * (sides - 3)) / 2;

  const isAdjacent = (a: number, b: number) => {
    const diff = Math.abs(a - b);
    return diff === 1 || diff === sides - 1;
  };

  const toSvgCoords = (clientX: number, clientY: number) => {
    const svg = svgRef.current;
    if (!svg) return null;
    const rect = svg.getBoundingClientRect();
    return {
      x: ((clientX - rect.left) / rect.width) * 260,
      y: ((clientY - rect.top) / rect.height) * 216,
    };
  };

  const findNearestVertex = (x: number, y: number, radius = 26) => {
    for (let i = 0; i < vertices.length; i++) {
      const dx = vertices[i].x - x;
      const dy = vertices[i].y - y;
      if (dx * dx + dy * dy <= radius * radius) return i;
    }
    return null;
  };

  const commitEdge = (a: number, b: number) => {
    if (a === b) return;
    if (isAdjacent(a, b)) {
      sound.playError();
      setBadFlash(edgeKey(a, b));
      onMistake('이웃한 꼭짓점을 이은 것은 "변"이에요! 대각선이 아닙니다.');
      setTimeout(() => setBadFlash(null), 450);
      return;
    }
    const key = edgeKey(a, b);
    if (drawnEdges.includes(key)) {
      sound.playClick();
      onMistake('이미 연결한 대각선이에요! 다른 꼭짓점을 이어 보세요.');
      return;
    }
    sound.playLaser();
    const next = [...drawnEdges, key];
    setDrawnEdges(next);
    onMiniProgress?.(2.5);
    if (next.length === targetCount) {
      onSuccess(svgRef.current as unknown as HTMLElement);
    }
  };

  const clearSelection = () => {
    setSelectedVertex(null);
    setDragPos(null);
  };

  const handleVertexPointerDown = (idx: number, e: React.PointerEvent<SVGGElement>) => {
    e.stopPropagation();
    if (selectedVertex === idx) {
      sound.playClick();
      clearSelection();
      return;
    }
    if (selectedVertex !== null) {
      commitEdge(selectedVertex, idx);
      clearSelection();
      return;
    }
    sound.playClick();
    setSelectedVertex(idx);
    const pt = toSvgCoords(e.clientX, e.clientY);
    setDragPos(pt);
    svgRef.current?.setPointerCapture?.(e.pointerId);
  };

  const handleBgPointerDown = () => {
    if (selectedVertex !== null) clearSelection();
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (selectedVertex === null || !dragPos) return;
    const pt = toSvgCoords(e.clientX, e.clientY);
    if (pt) setDragPos(pt);
  };

  const handlePointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    if (selectedVertex === null) return;
    const pt = toSvgCoords(e.clientX, e.clientY);
    if (pt) {
      const target = findNearestVertex(pt.x, pt.y, 26);
      if (target !== null && target !== selectedVertex) {
        commitEdge(selectedVertex, target);
        clearSelection();
        return;
      }
    }
    setDragPos(null);
  };

  return (
    <div className="puzzle-inner diagonal-puzzle">
      <svg
        ref={svgRef}
        viewBox="0 0 260 216"
        className="diagonal-svg"
        onPointerDown={handleBgPointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={clearSelection}
      >
        <polygon
          points={regularPolygonPoints(sides, 130, 108, 76)}
          fill="rgba(56,189,248,0.12)"
          stroke="#94a3b8"
          strokeWidth="5"
          strokeLinejoin="round"
        />

        {drawnEdges.map((k) => {
          const [a, b] = k.split('-').map(Number);
          return (
            <g key={k}>
              <line x1={vertices[a].x} y1={vertices[a].y} x2={vertices[b].x} y2={vertices[b].y} stroke="#facc15" strokeWidth="4.5" strokeLinecap="round" opacity="0.9" />
              <line x1={vertices[a].x} y1={vertices[a].y} x2={vertices[b].x} y2={vertices[b].y} stroke="#fef9c3" strokeWidth="1.8" strokeLinecap="round" />
            </g>
          );
        })}

        {selectedVertex !== null && dragPos && (
          <line
            x1={vertices[selectedVertex].x}
            y1={vertices[selectedVertex].y}
            x2={dragPos.x}
            y2={dragPos.y}
            stroke="#38bdf8"
            strokeWidth="4"
            strokeDasharray="6 4"
            strokeLinecap="round"
          />
        )}

        {badFlash && (() => {
          const [a, b] = badFlash.split('-').map(Number);
          if (isNaN(a) || isNaN(b)) return null;
          return (
            <line x1={vertices[a].x} y1={vertices[a].y} x2={vertices[b].x} y2={vertices[b].y} stroke="#ef4444" strokeWidth="6" strokeDasharray="6 4" />
          );
        })()}

        {vertices.map((v, i) => {
          const isActive = selectedVertex === i;
          const dx = v.x - 130;
          const dy = v.y - 108;
          const dist = Math.hypot(dx, dy) || 1;
          const lx = v.x + (dx / dist) * 20;
          const ly = v.y + (dy / dist) * 20 + 4;
          return (
            <g
              key={i}
              className="vertex-btn"
              onPointerDown={(e) => handleVertexPointerDown(i, e)}
              role="button"
              aria-label={`꼭짓점 ${i + 1}`}
            >
              <circle cx={v.x} cy={v.y} r="20" fill="transparent" />
              <circle
                cx={v.x}
                cy={v.y}
                r={isActive ? 12 : 9}
                fill={isActive ? '#fde047' : '#38bdf8'}
                stroke="#0f172a"
                strokeWidth="2.5"
              />
              <circle cx={v.x} cy={v.y} r={isActive ? 5 : 3} fill="#ffffff" />
              <text x={lx} y={ly} textAnchor="middle" fontSize="11.5" fontWeight="800" fill="#cbd5e1">
                {i + 1}
              </text>
            </g>
          );
        })}
      </svg>

      <div className="puzzle-status">
        연결한 대각선: <strong>{drawnEdges.length}</strong> / {targetCount} 개
      </div>
    </div>
  );
};
