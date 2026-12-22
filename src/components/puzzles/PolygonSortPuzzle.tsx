import React, { useState } from 'react';
import { sound } from '../../game/audio';
import type { PolygonSortPuzzle as PolygonSortData } from '../../game/types';
import { ShapeSvg } from '../ShapeSvg';
import { TileAnswerBuilder } from '../TileAnswerBuilder';

interface Props {
  puzzle: PolygonSortData;
  onSuccess: (originEl?: HTMLElement | null) => void;
  onMistake: (reason: string) => void;
  onMiniProgress?: (amount: number) => void;
}

const DrainGrateSvg: React.FC<{ hazard: PolygonSortData['hazard'] }> = ({ hazard }) => {
  const accent = hazard === 'lava' ? '#fb923c' : hazard === 'bugs' ? '#a3e635' : '#38bdf8';
  return (
    <svg viewBox="0 0 80 68" className="drain-grate-svg" aria-hidden="true">
      <rect x="4" y="4" width="72" height="60" rx="10" fill="#090d16" stroke={accent} strokeWidth="2.5" />
      <g className="grate-stream">
        <rect x="16" y="8" width="10" height="52" rx="4" fill={accent} opacity="0.65" />
        <rect x="35" y="8" width="10" height="52" rx="4" fill={accent} opacity="0.8" />
        <rect x="54" y="8" width="10" height="52" rx="4" fill={accent} opacity="0.65" />
      </g>
      {/* Iron grate bars */}
      <g stroke="#334155" strokeWidth="4" strokeLinecap="round">
        <line x1="8" y1="22" x2="72" y2="22" />
        <line x1="8" y1="36" x2="72" y2="36" />
        <line x1="8" y1="50" x2="72" y2="50" />
      </g>
    </svg>
  );
};

export const PolygonSortPuzzle: React.FC<Props> = ({
  puzzle,
  onSuccess,
  onMistake,
  onMiniProgress,
}) => {
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [activeShapeId, setActiveShapeId] = useState<string | null>(null);
  const [bins, setBins] = useState<Record<number, string | null>>({ 3: null, 4: null, 5: null, 6: null });
  const [wrongId, setWrongId] = useState<string | null>(null);

  const triggerWrong = (id: string, msg: string) => {
    sound.playError();
    setWrongId(id);
    onMistake(msg);
    setTimeout(() => setWrongId(null), 420);
  };

  if (puzzle.subType === 'pick-non-polygon' || puzzle.subType === 'pick-regular') {
    const shapes = puzzle.shapes ?? [];
    const targetPredicate = (s: (typeof shapes)[number]) =>
      puzzle.subType === 'pick-non-polygon' ? !s.isPolygon : s.isRegular;
    const totalTargets = shapes.filter(targetPredicate).length;

    const handlePick = (shape: (typeof shapes)[number], e: React.MouseEvent<HTMLButtonElement>) => {
      if (selectedIds.includes(shape.id)) return;
      if (targetPredicate(shape)) {
        sound.playSnap();
        const next = [...selectedIds, shape.id];
        setSelectedIds(next);
        onMiniProgress?.(4);
        if (next.length === totalTargets) {
          onSuccess(e.currentTarget);
        }
      } else {
        const msg =
          puzzle.subType === 'pick-non-polygon'
            ? `${shape.label}은(는) 선분으로만 둘러싸인 다각형이에요!`
            : shape.svgType === 'rect'
              ? '직사각형은 네 변의 길이가 모두 같지 않아 정다각형이 아니에요!'
              : `${shape.label}은(는) 변의 길이나 각의 크기가 같지 않아요!`;
        triggerWrong(shape.id, msg);
      }
    };

    return (
      <div className="puzzle-inner">
        <div className="shape-grid">
          {shapes.map((s) => {
            const done = selectedIds.includes(s.id);
            const isWrong = wrongId === s.id;
            return (
              <button
                key={s.id}
                type="button"
                className={`shape-card ${done ? 'is-picked is-cleared-slot' : ''} ${isWrong ? 'is-wrong' : ''}`}
                onClick={(e) => handlePick(s, e)}
                disabled={done}
              >
                <span className="shape-badge">{s.label}</span>
                {done ? (
                  <DrainGrateSvg hazard={puzzle.hazard} />
                ) : (
                  <ShapeSvg type={s.svgType} fill={s.color} size={64} />
                )}
              </button>
            );
          })}
        </div>
        <div className="puzzle-status">
          열린 배수구: <strong>{selectedIds.length}</strong> / {totalTargets}
        </div>
      </div>
    );
  }

  if (puzzle.subType === 'classify-sides') {
    const shapes = puzzle.shapes ?? [];
    const placedIds = Object.values(bins).filter(Boolean) as string[];
    const remaining = shapes.filter((s) => !placedIds.includes(s.id));

    const handleBinClick = (sides: number, e: React.MouseEvent<HTMLButtonElement>) => {
      if (!activeShapeId) {
        sound.playClick();
        onMistake('먼저 위에서 분류할 도형을 하나 선택해 주세요!');
        return;
      }
      const shape = shapes.find((s) => s.id === activeShapeId);
      if (!shape) return;
      if (shape.sides === sides) {
        sound.playSnap();
        const nextBins = { ...bins, [sides]: shape.id };
        setBins(nextBins);
        setActiveShapeId(null);
        onMiniProgress?.(4);
        const count = Object.values(nextBins).filter(Boolean).length;
        if (count === shapes.length) {
          onSuccess(e.currentTarget);
        }
      } else {
        triggerWrong(activeShapeId, `변의 개수가 맞지 않아요! ${shape.label}의 변을 하나씩 다시 세어 보세요.`);
      }
    };

    return (
      <div className="puzzle-inner">
        <div className="classify-tray">
          {remaining.length === 0 ? (
            <div className="tray-done">모두 분류 완료! 🎉</div>
          ) : (
            remaining.map((s) => (
              <button
                key={s.id}
                type="button"
                className={`tray-shape ${activeShapeId === s.id ? 'is-active' : ''} ${wrongId === s.id ? 'is-wrong' : ''}`}
                onClick={() => {
                  sound.playClick();
                  setActiveShapeId(s.id);
                }}
              >
                <span className="shape-badge">{s.label}</span>
                <ShapeSvg type={s.svgType} fill={s.color} size={48} />
              </button>
            ))
          )}
        </div>
        <div className="classify-prompt">
          {activeShapeId ? '변의 수에 맞는 상자를 누르세요 ↓' : '위에서 도형을 하나 선택하세요 ↑'}
        </div>
        <div className="classify-bins">
          {[3, 4, 5, 6].map((n) => {
            const placed = shapes.find((s) => s.id === bins[n]);
            return (
              <button
                key={n}
                type="button"
                className={`classify-bin ${placed ? 'is-filled' : activeShapeId ? 'is-ready' : ''}`}
                onClick={(e) => handleBinClick(n, e)}
                disabled={Boolean(placed)}
              >
                <span className="bin-title">변 {n}개</span>
                {placed ? (
                  <ShapeSvg type={placed.svgType} fill={placed.color} size={40} />
                ) : (
                  <span className="bin-empty">?</span>
                )}
              </button>
            );
          })}
        </div>
      </div>
    );
  }

  return (
    <div className="puzzle-inner">
      <div className="clue-card">
        {(puzzle.clues ?? []).map((clue, idx) => (
          <div key={idx} className="clue-row">
            <span className="clue-dot">✦</span>
            <span>{clue}</span>
          </div>
        ))}
      </div>
      <TileAnswerBuilder
        answerChars={puzzle.answerChars ?? ['정', '십', '각', '형']}
        charBank={puzzle.charBank ?? ['정', '팔', '십', '구', '각', '형', '변', '사']}
        suffix={puzzle.unitSuffix}
        onComplete={onSuccess}
        onMistake={onMistake}
        wrongHint={(attempt) =>
          puzzle.wrongHintText
            ? puzzle.wrongHintText
            : attempt.includes('십') && !attempt.includes('정')
              ? '모든 변과 각이 같으면 이름 앞에 "정"이 붙어야 해요!'
              : `"${attempt}"이(가) 아니에요. 조건을 다시 확인해 보세요!`
        }
      />
    </div>
  );
};
